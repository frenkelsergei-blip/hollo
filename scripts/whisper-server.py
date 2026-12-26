"""
Hollo local speech recognition: Whisper on the Mac's GPU (MLX), free and private.

- Hebrew: ivrit-ai's Hebrew-tuned Whisper large-v3-turbo (far better Hebrew than generic models)
- English (and language detection): OpenAI Whisper large-v3-turbo
Both stay loaded (see _get_model), so a short question transcribes in about a second. After
--idle-minutes without voice (default 10, 0 = never) they are unloaded to give the memory back
(about 3.8 GB) and loaded again on the next request, which then takes a couple of seconds longer.

Run by Hollo (electron/voice/localWhisper.ts):
  ~/.hollo/whisper/.venv/bin/python scripts/whisper-server.py --port 8765 --models ~/.hollo/whisper/models
API (localhost only):
  GET  /health              -> {"ok": true}
  POST /transcribe?lang=auto|he|en[&prior=he|en]   body: 16 kHz mono 16-bit WAV  -> {"ok", "text", "lang", "ms"}
"""
import argparse
import gc
import io
import json
import sys
import time
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Lock, Thread
from urllib.parse import parse_qs, urlparse

import mlx.core as mx
import numpy as np
from mlx_whisper import transcribe
from mlx_whisper.audio import N_FRAMES, log_mel_spectrogram, pad_or_trim
from mlx_whisper.decoding import detect_language
from mlx_whisper.transcribe import ModelHolder

try:
    from mlx_whisper.load_models import load_model
except ImportError:  # older mlx_whisper
    load_model = None

# mlx_whisper's ModelHolder keeps ONE model: detecting the language with turbo and then transcribing
# Hebrew with ivrit-turbo reloaded a model from disk on every utterance (seconds each time).
# Keep every model that was loaded in memory instead.
_MODELS: dict = {}


def _get_model(cls, model_path, dtype=mx.float32):
    key = (model_path, dtype)
    if key not in _MODELS:
        _MODELS[key] = load_model(model_path, dtype=dtype)
    return _MODELS[key]


if load_model is not None:
    ModelHolder.get_model = classmethod(_get_model)

# Phrases Whisper invents on silence or noise ("thanks for watching" etc.). Some are also real
# replies ("תודה", "bye"), so they are dropped only when the audio looks like silence or noise.
HALLUCINATIONS = {
    "תודה רבה", "תודה רבה.", "תודה.", "תודה", "תודה רבה לכם", "תודה שצפיתם", "שלום", "...",
    "thank you.", "thank you", "thanks for watching!", "thanks for watching.", "you", "bye.", "bye",
}

LOCK = Lock()  # one GPU job at a time


# --- idle unload ---
class IdleUnloader:
    """Unloads the models after `idle_s` seconds without a request; the next request loads them again."""

    def __init__(self, idle_s, unload, clock=time.monotonic):
        self.idle_s = idle_s
        self.unload = unload
        self.clock = clock
        self.last = clock()
        self.loaded = True

    def used(self):
        """Call after a request: models are in memory again and the idle time starts over."""
        self.last = self.clock()
        self.loaded = True

    def tick(self):
        """Call now and then (under the GPU lock). True when it unloaded the models just now."""
        if self.idle_s <= 0 or not self.loaded or self.clock() - self.last < self.idle_s:
            return False
        self.unload()
        self.loaded = False
        return True
# --- end idle unload ---


def read_wav(data: bytes) -> np.ndarray:
    with wave.open(io.BytesIO(data)) as w:
        if w.getsampwidth() != 2:
            raise ValueError("expected 16-bit PCM")
        rate = w.getframerate()
        pcm = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16)
        if w.getnchannels() > 1:
            pcm = pcm.reshape(-1, w.getnchannels()).mean(axis=1)
    audio = pcm.astype(np.float32) / 32768.0
    if rate != 16000:
        idx = np.arange(0, len(audio), rate / 16000.0)
        audio = np.interp(idx, np.arange(len(audio)), audio).astype(np.float32)
    return audio


class Engine:
    def __init__(self, models_dir: str, preload: bool = True):
        self.general = f"{models_dir}/turbo"
        self.hebrew = f"{models_dir}/ivrit-turbo"
        if not preload:
            return  # loaded by the first request (about a second longer)
        # Load both now so the first question is fast
        silence = np.zeros(16000, dtype=np.float32)
        for path in (self.general, self.hebrew):
            transcribe(silence, path_or_hf_repo=path, language="he", verbose=None)

    @staticmethod
    def unload():
        """Give the models' memory back; _get_model loads them again when a request needs them."""
        _MODELS.clear()
        gc.collect()
        clear = getattr(mx, "clear_cache", None) or getattr(getattr(mx, "metal", None), "clear_cache", None)
        if clear:
            clear()

    def detect(self, audio: np.ndarray) -> float:
        """How sure Whisper is that this is English rather than Hebrew (0..1)."""
        model = ModelHolder.get_model(self.general, mx.float16)
        mel = log_mel_spectrogram(audio, n_mels=model.dims.n_mels, padding=N_FRAMES)
        mel = pad_or_trim(mel, N_FRAMES, axis=-2).astype(mx.float16)
        _, probs = detect_language(model, mel)
        he, en = probs.get("he", 0.0), probs.get("en", 0.0)
        # Only Hebrew or English are expected: compare those two
        return en / max(he + en, 1e-9)

    def decode(self, audio: np.ndarray, lang: str) -> tuple[str, float, list]:
        path = self.hebrew if lang == "he" else self.general
        res = transcribe(
            audio,
            path_or_hf_repo=path,
            language=lang,
            task="transcribe",
            temperature=(0.0, 0.2, 0.4),
            condition_on_previous_text=False,
            no_speech_threshold=0.6,
            verbose=None,
        )
        segments = res.get("segments", [])
        kept = [s for s in segments if s.get("no_speech_prob", 0) < 0.8]
        text = " ".join(s["text"].strip() for s in kept).strip()
        # How well the words fit the audio: mean log-probability, weighted by segment length
        tokens = sum(max(1, len(s.get("tokens", []))) for s in kept)
        score = sum(s.get("avg_logprob", -5.0) * max(1, len(s.get("tokens", []))) for s in kept) / tokens if kept else -9.0
        return text, score, segments

    def run(self, audio: np.ndarray, lang: str, prior: str = "") -> dict:
        t0 = time.time()
        p_en = None
        tried = 1
        if lang in ("he", "en"):
            text, _, segments = self.decode(audio, lang)
        else:
            p_en = self.detect(audio)
            # English must be clearly ahead to win, more so when the conversation has been in Hebrew.
            # English audio in the recording (the tail of Hollo's own English reply, a TV) pulls the
            # detector to English, and English decoding of Hebrew speech is an English translation.
            need = 0.85 if prior == "he" else 0.55 if prior == "en" else 0.7
            lang = "en" if p_en >= need else "he"
            text, score, segments = self.decode(audio, lang)
            # Not sure (or a word or two, where detection is a guess): decode the other language too
            # and keep the one whose words fit the audio better
            short = audio.size < 2 * 16000
            if 0.15 < p_en < 0.97 or (short and prior and prior != lang):
                other = "he" if lang == "en" else "en"
                o_text, o_score, o_segments = self.decode(audio, other)
                tried = 2
                bonus = 0.15 if (other == "he") == (prior == "he") and prior else 0.0
                if o_text and o_score + bonus > score:
                    lang, text, segments = other, o_text, o_segments
        if text.lower().strip(" .!?,") in {h.strip(" .!?,") for h in HALLUCINATIONS}:
            no_speech = max((s.get("no_speech_prob", 0) for s in segments), default=1.0)
            rms = float(np.sqrt(np.mean(audio ** 2))) if audio.size else 0.0
            if no_speech >= 0.3 or rms < 0.01:
                text = ""
        out = {"ok": True, "text": text, "lang": lang, "ms": int((time.time() - t0) * 1000), "decodes": tried}
        if p_en is not None:
            out["pEnglish"] = round(p_en, 3)
        return out


def make_handler(engine: Engine, idle: "IdleUnloader | None" = None):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):  # quiet
            pass

        def send(self, code: int, body: dict):
            data = json.dumps(body, ensure_ascii=False).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            if self.path == "/health":
                return self.send(200, {"ok": True})
            self.send(404, {"ok": False, "error": "not found"})

        def do_POST(self):
            url = urlparse(self.path)
            if url.path != "/transcribe":
                return self.send(404, {"ok": False, "error": "not found"})
            n = int(self.headers.get("Content-Length") or 0)
            if n <= 44 or n > 20_000_000:
                return self.send(400, {"ok": False, "error": "bad audio"})
            q = parse_qs(url.query)
            lang = q.get("lang", ["auto"])[0]
            prior = q.get("prior", [""])[0]
            try:
                audio = read_wav(self.rfile.read(n))
                with LOCK:
                    reloaded = idle is not None and not idle.loaded
                    out = engine.run(audio, lang, prior if prior in ("he", "en") else "")
                    if idle is not None:
                        idle.used()
                if reloaded:
                    out["reloaded"] = True
                self.send(200, out)
            except Exception as e:  # noqa: BLE001
                self.send(500, {"ok": False, "error": str(e)[:300]})

    return Handler


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--models", required=True)
    ap.add_argument("--test", nargs="*", help="transcribe these WAV files and exit")
    ap.add_argument("--idle-minutes", type=float, default=10, help="unload the models after this long without voice (0 = never)")
    args = ap.parse_args()
    t0 = time.time()
    # With the idle unload on, don't load at start either: memory stays free until voice is used
    preload = args.test is not None or args.idle_minutes <= 0
    engine = Engine(args.models, preload)
    print(f"[whisper] models {'loaded' if preload else 'load on first use'} in {time.time() - t0:.1f}s", flush=True)
    if args.test is not None:
        for f in args.test:
            with open(f, "rb") as fh:
                audio = read_wav(fh.read())
            print(f, json.dumps(engine.run(audio, "auto"), ensure_ascii=False), flush=True)
        return
    idle = IdleUnloader(args.idle_minutes * 60, engine.unload)
    idle.loaded = preload

    def watch():
        while True:
            time.sleep(30)
            with LOCK:
                if idle.tick():
                    print("[whisper] idle: models unloaded", flush=True)

    Thread(target=watch, daemon=True).start()
    server = ThreadingHTTPServer(("127.0.0.1", args.port), make_handler(engine, idle))
    print(f"[whisper] ready on 127.0.0.1:{args.port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    sys.exit(main())
