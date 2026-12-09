import { setSpeechAnalyser } from '../components/avatar/speechTap';
import { isDuplicateSubmission, isFillerTranscript, SILENT_MIC_SPEAK_GAP_MS, silentMicMessage } from '../../electron/engine/turnTaking';
import { takeSentences } from '../../electron/engine/speechStream';
import { speakableTimes } from '../../electron/engine/speakTimes';
import { useCallback, useEffect, useRef, useState } from 'react';
import { SignatureKind, SpeechLang, TtsResult, VoiceSettings } from '../types/hollo';
import { connectVoiceInput } from './connectVoiceInput';
import { CallVad, startCallVad } from './sileroVad';

/** Downsample captured audio to 16 kHz mono and wrap it as a 16-bit PCM WAV. */
export function encodeWav16k(chunks: Float32Array[], inputRate: number): Uint8Array {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const merged = new Float32Array(total);
  let off = 0;
  for (const c of chunks) {
    merged.set(c, off);
    off += c.length;
  }
  const ratio = inputRate / 16000;
  const outLen = Math.floor(total / ratio);
  const pcm = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    // average the samples that fall into this output slot (cheap low-pass)
    const start = Math.floor(i * ratio);
    const end = Math.min(total, Math.floor((i + 1) * ratio));
    let acc = 0;
    for (let j = start; j < end; j++) acc += merged[j];
    const v = Math.max(-1, Math.min(1, acc / Math.max(1, end - start)));
    pcm[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
  }
  const buf = new ArrayBuffer(44 + pcm.byteLength);
  const dv = new DataView(buf);
  const w = (o: number, str: string) => [...str].forEach((ch, i) => dv.setUint8(o + i, ch.charCodeAt(0)));
  w(0, 'RIFF');
  dv.setUint32(4, 36 + pcm.byteLength, true);
  w(8, 'WAVE');
  w(12, 'fmt ');
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true);
  dv.setUint32(24, 16000, true);
  dv.setUint32(28, 32000, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  w(36, 'data');
  dv.setUint32(40, pcm.byteLength, true);
  new Uint8Array(buf, 44).set(new Uint8Array(pcm.buffer));
  return new Uint8Array(buf);
}

export function detectLang(text: string): SpeechLang {
  const hebrew = (text.match(/[\u0590-\u05FF]/g) || []).length;
  const latin = (text.match(/[A-Za-z]/g) || []).length;
  return hebrew > 0 && hebrew >= latin * 0.6 ? 'he' : 'en';
}

function normalizeSpeechPunctuation(text: string): string {
  return text
    .replace(/\[[ \t]*\d+(?:[ \t]*[,–-][ \t]*\d+)*[ \t]*\]|\[\^[^\]\r\n]+\]/g, ' ')
    .replace(/([-־])[([{【][ \t]*/g, '$1')
    .replace(/[[\](){}【】]/g, ' ')
    .replace(/["“”„«»״‘׳]|(?<!\p{Script=Latin})['’]|['’](?!\p{Script=Latin})/gu, '')
    .replace(/[ \t]+([,.!?…:;])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

// Keep the brackets so linked source numbers can still be identified before playback.
const MARKDOWN_LINK_LABEL = /(\[[^\]\r\n]+\])\([^\r\n)]*\)/g;

/** Light cleanup for text that is spoken while it streams (voice-mode replies have little markup). */
export function cleanForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(MARKDOWN_LINK_LABEL, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    // Tables are for reading, not hearing (a row being written is dropped too, so offsets stay put)
    .replace(/^[ \t]*\|.*$/gm, '')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/^\s*(?:[-*•]|\d+[.)])\s+/gm, '')
    .replace(/[*_~`>#]/g, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '');
}

/** Turn a chat reply (possibly markdown) into something pleasant to hear. */
export function prepareSpokenText(raw: string, maxChars = 900): { text: string; truncated: boolean } {
  let t = raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(MARKDOWN_LINK_LABEL, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/^\s*\|.*\|\s*$/gm, ' ')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/^\s*(?:[-*•]|\d+[.)])\s+/gm, '')
    .replace(/[*_~>#]/g, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/\s*\n+\s*/g, (m) => (m.includes('\n\n') ? '. ' : ', '))
    .replace(/([.!?])\s*[.,]\s*/g, '$1 ')
    .replace(/,\s*,/g, ',')
    .replace(/\s+/g, ' ')
    .trim();
  t = normalizeSpeechPunctuation(t);
  if (t.length <= maxChars) return { text: t, truncated: false };
  // Long written answers: speak the opening and point to the screen, like a person would
  const sentences = t.match(/[^.!?]+[.!?]+/g) || [t];
  let out = '';
  for (const s of sentences) {
    if ((out + s).length > Math.min(maxChars, 360)) break;
    out += s;
  }
  out = out.trim() || t.slice(0, 300);
  const tail = detectLang(t) === 'he' ? ' הפרטים המלאים על המסך.' : ' The full details are on screen.';
  return { text: out + tail, truncated: true };
}

/** Split into sentence-sized chunks (~ up to 220 chars) so speech starts fast. */
export function splitForSpeech(text: string): string[] {
  const sentences = text.match(/[^.!?…]+[.!?…]+["')\]]*|[^.!?…]+$/g) || [text];
  const chunks: string[] = [];
  let cur = '';
  for (const raw of sentences) {
    const s = raw.trim();
    if (!s) continue;
    // First chunk stays short so the voice starts quickly
    const limit = chunks.length === 0 ? 120 : 220;
    if (cur && (cur + ' ' + s).length > limit) {
      chunks.push(cur);
      cur = s;
    } else {
      cur = cur ? `${cur} ${s}` : s;
    }
  }
  if (cur) chunks.push(cur);
  return chunks.length > 0 ? chunks : [text];
}

/**
 * ONE AudioContext for the whole app — microphone and Hollo's voice alike. iPhone Safari only lets
 * audio run if it was started inside a tap, and a context created later (e.g. when a reply arrives)
 * stays silently paused: replies then never play and the app looks stuck. So every touch primes
 * this one context, and everything reuses it.
 */
let sharedCtx: AudioContext | null = null;
export function primeVoiceAudio(): AudioContext | null {
  unlockSpeechElement();
  try {
    if (!sharedCtx || sharedCtx.state === 'closed') sharedCtx = new AudioContext();
    if (sharedCtx.state !== 'running') void sharedCtx.resume().catch(() => undefined);
    return sharedCtx;
  } catch {
    return null;
  }
}

/**
 * Backup speaker: one <audio> element, unlocked by playing a moment of silence during a tap.
 * iPhone Safari often leaves the Web Audio context paused when a reply arrives seconds after the
 * last touch (or after the mic was used); an element that has played once in a tap may still play
 * later. Used whenever Web Audio can't play.
 */
let speechEl: HTMLAudioElement | null = null;
let speechElUnlocked = false;
let speechElBusy = false;
function getSpeechElement(): HTMLAudioElement | null {
  if (typeof Audio === 'undefined') return null;
  if (!speechEl) {
    speechEl = new Audio();
    speechEl.preload = 'auto';
    (speechEl as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
  }
  return speechEl;
}
function unlockSpeechElement(): void {
  if (speechElUnlocked || speechElBusy) return;
  const el = getSpeechElement();
  if (!el) return;
  try {
    const silence = URL.createObjectURL(new Blob([encodeWav16k([new Float32Array(1600)], 16000).buffer as ArrayBuffer], { type: 'audio/wav' }));
    el.src = silence;
    void el
      .play()
      .then(() => {
        speechElUnlocked = true;
      })
      .catch(() => undefined)
      .finally(() => setTimeout(() => URL.revokeObjectURL(silence), 1000));
  } catch {
    /* not supported */
  }
}

/**
 * Replace the shared context with a new one. iPhone sometimes leaves the old one paused or
 * "interrupted" after playback or an audio-session switch, and then the mic delivers nothing. While
 * the mic is open, Safari lets a new context start without a tap.
 */
function freshVoiceContext(): AudioContext | null {
  try {
    const old = sharedCtx;
    sharedCtx = new AudioContext();
    void sharedCtx.resume().catch(() => undefined);
    if (old && old !== sharedCtx) void old.close().catch(() => undefined);
    return sharedCtx;
  } catch {
    return null;
  }
}

/** Shown under the orb when the device won't let the assistant make a sound */
export const audioBlockedMessage = (assistantName = 'Hollo') =>
  `Your browser is blocking ${assistantName}’s voice — tap anywhere on the page once, then try again.`;

type PlayOutcome = 'played' | 'interrupted' | 'blocked' | 'failed';

/** After Web Audio was caught stalled, go straight to the <audio> element for a while (no 0.6s gap per sentence) */
let preferElementUntil = 0;

/** iPhone: 'playback' lets Hollo be heard even with the silent switch on; recording needs 'play-and-record'. */
function setAudioSession(type: 'playback' | 'play-and-record'): void {
  const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
  if (!session) return;
  try {
    if (session.type !== type) session.type = type;
  } catch {
    /* not supported */
  }
}

/**
 * Short, soft cues: rising = "I'm listening, talk now", falling = "got it, stopped listening".
 * Kept quiet and low (two mellow notes with a slow fade) so it never sounds like a beep or a glitch
 * through a small speaker; instant, no network.
 */
export function playEarcon(kind: 'listen' | 'done'): void {
  const ctx = primeVoiceAudio();
  if (!ctx) return;
  try {
    // A little lead-in so a Bluetooth speaker waking up doesn't clip the start of the cue
    const t = ctx.currentTime + 0.06;
    const notes = kind === 'listen' ? [523.25, 783.99] : [659.25, 440];
    const peak = kind === 'listen' ? 0.055 : 0.04;
    const out = ctx.createGain();
    out.gain.value = 1;
    // Round off the tone so cheap drivers don't add a buzzy edge
    const soften = ctx.createBiquadFilter();
    soften.type = 'lowpass';
    soften.frequency.value = 2200;
    out.connect(soften).connect(ctx.destination);
    notes.forEach((f, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = f;
      const at = t + i * 0.11;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(peak, at + 0.025);
      gain.gain.setTargetAtTime(0, at + 0.03, 0.06);
      osc.connect(gain).connect(out);
      osc.start(at);
      osc.stop(at + 0.4);
    });
  } catch {
    /* sound is a nicety */
  }
}

export interface ListenOptions {
  /** An automatic "your turn" listen: if nobody speaks, stop quietly instead of showing an error */
  auto?: boolean;
  call?: boolean;
  language?: 'en-US';
  onTranscript?: (text: string) => void;
  /** The mic closed without a transcript. 'silence': nobody spoke or nothing was understood;
   *  'error': the mic or the transcription failed. */
  /** 'mic': the microphone sends silence (muted or wrong input): retrying won't help */
  onIdle?: (reason: 'silence' | 'error' | 'mic') => void;
  /** Sound already heard before the mic opened (16 kHz mono): what was said right after "Hey Hollo" */
  preroll?: () => Float32Array;
}

/** 16 kHz samples -> the capture's own rate (linear interpolation; speech only needs it to sound right) */
function resampleFrom16k(input: Float32Array, rate: number): Float32Array {
  if (rate === 16000 || input.length === 0) return input;
  const ratio = 16000 / rate;
  const out = new Float32Array(Math.floor(input.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const pos = i * ratio;
    const j = Math.floor(pos);
    const frac = pos - j;
    out[i] = input[j] * (1 - frac) + (input[Math.min(j + 1, input.length - 1)] ?? 0) * frac;
  }
  return out;
}

export function useVoice(
  voiceSettings: VoiceSettings,
  onFinalTranscript: (text: string) => void,
  /** The assistant's display name, for the messages shown under the orb */
  assistantName = 'Hollo'
) {
  const nameRef = useRef(assistantName);
  nameRef.current = assistantName;
  // Read when a capture starts: startListening is memoized and would otherwise see stale settings
  const vadEngineRef = useRef(voiceSettings.vadEngine);
  vadEngineRef.current = voiceSettings.vadEngine;
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeakingState] = useState(false);
  // "Speaking" means sound is really coming out — never while a voice is still being fetched or
  // while a streamed reply pauses for tools (the orb then showed "speaking" in silence)
  const speakingRef = useRef(false);
  const setIsSpeaking = useCallback((v: boolean) => {
    speakingRef.current = v;
    setIsSpeakingState(v);
  }, []);
  const [interimTranscript, setInterimTranscript] = useState('');
  /** Speech was detected in the current capture (a call shows "you're speaking") */
  const [userSpeaking, setUserSpeaking] = useState(false);
  const transcribingRef = useRef(false);
  /** A finished capture is being transcribed */
  const [isTranscribing, setIsTranscribingState] = useState(false);
  const setTranscribing = useCallback((v: boolean) => {
    transcribingRef.current = v;
    setIsTranscribingState(v);
  }, []);
  const [audioLevel, setAudioLevel] = useState(0);
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [sttError, setSttError] = useState<string | null>(null);
  /** The sentence being spoken right now, for the caption under the character */
  const [spokenLine, setSpokenLine] = useState<{ text: string; lang: SpeechLang } | null>(null);
  /** The language you and Hollo last spoke in (for messages Hollo says on its own) */
  const lastLangRef = useRef<SpeechLang>('en');
  const speakRef = useRef<(text: string, opts?: { force?: boolean }) => Promise<void>>(async () => undefined);
  const silentMicSpokenAt = useRef(0);

  const speakIntervalRef = useRef<number | null>(null);
  const onTranscriptRef = useRef(onFinalTranscript);
  const lastSubmittedRef = useRef<{ text: string; at: number } | null>(null);

  useEffect(() => {
    onTranscriptRef.current = onFinalTranscript;
  }, [onFinalTranscript]);

  // Any touch unlocks audio for later (iPhone), so a reply that arrives seconds after you typed
  // or spoke can still be heard
  useEffect(() => {
    const unlock = () => primeVoiceAudio();
    // iOS counts touchend/click (not always pointerdown) as the gesture that may start audio
    const events = ['pointerdown', 'touchend', 'click', 'keydown'] as const;
    events.forEach((ev) => window.addEventListener(ev, unlock, { passive: true }));
    return () => events.forEach((ev) => window.removeEventListener(ev, unlock));
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const loadVoices = () => {
      const voices = window.speechSynthesis.getVoices();
      if (voices.length > 0) setAvailableVoices(voices);
    };
    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
    return () => {
      window.speechSynthesis.onvoiceschanged = null;
    };
  }, []);

  // ---------- Speech output: neural TTS pipeline ----------
  const playGenRef = useRef(0);
  const outCtxRef = useRef<AudioContext | null>(null);
  const outAnalyserRef = useRef<AnalyserNode | null>(null);
  const currentSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const outRafRef = useRef<number>(0);
  const signaturePlayingRef = useRef<Promise<void> | null>(null);
  const elementPlayingRef = useRef(false);

  const getOutput = useCallback(() => {
    const shared = primeVoiceAudio();
    if (shared && outCtxRef.current !== shared) {
      outCtxRef.current = null;
      outAnalyserRef.current = null;
    }
    if (!outCtxRef.current) {
      const ctx = shared || new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.6;
      analyser.connect(ctx.destination);
      // A second, finer analyser for the avatar's lip-sync (analysers pass audio through)
      const lips = ctx.createAnalyser();
      lips.fftSize = 1024;
      lips.smoothingTimeConstant = 0.3;
      analyser.connect(lips);
      setSpeechAnalyser(lips);
      outCtxRef.current = ctx;
      outAnalyserRef.current = analyser;
    }
    return { ctx: outCtxRef.current, analyser: outAnalyserRef.current! };
  }, []);

  const startOutputMeter = useCallback(() => {
    if (outRafRef.current) return;
    const analyser = outAnalyserRef.current;
    if (!analyser) return;
    const data = new Uint8Array(analyser.fftSize);
    const tick = () => {
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        const v = (data[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / data.length);
      setAudioLevel(Math.min(1, rms * 4.2));
      outRafRef.current = requestAnimationFrame(tick);
    };
    tick();
  }, []);

  const stopOutputMeter = useCallback(() => {
    if (outRafRef.current) cancelAnimationFrame(outRafRef.current);
    outRafRef.current = 0;
    setAudioLevel(0);
  }, []);

  const stopSpeaking = useCallback(() => {
    playGenRef.current += 1;
    setSpokenLine(null);
    queueRef.current?.wake?.();
    queueRef.current = null;
    try {
      currentSourceRef.current?.stop();
    } catch {
      // already stopped
    }
    currentSourceRef.current = null;
    signaturePlayingRef.current = null;
    if (elementPlayingRef.current) {
      try {
        speechEl?.pause();
      } catch {
        // ignore
      }
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (speakIntervalRef.current) {
      window.clearInterval(speakIntervalRef.current);
      speakIntervalRef.current = null;
    }
    stopOutputMeter();
    setIsSpeaking(false);
  }, [stopOutputMeter, setIsSpeaking]);

  /** Fake level meter for voices we can't measure (the <audio> element, the system voice) */
  const startFakeMeter = useCallback(() => {
    if (speakIntervalRef.current) window.clearInterval(speakIntervalRef.current);
    speakIntervalRef.current = window.setInterval(() => setAudioLevel(0.25 + Math.random() * 0.45), 110);
  }, []);
  const stopFakeMeter = useCallback(() => {
    if (speakIntervalRef.current) window.clearInterval(speakIntervalRef.current);
    speakIntervalRef.current = null;
    setAudioLevel(0);
  }, []);

  /** Plays an MP3 through the shared <audio> element (the backup speaker). */
  const playWithElement = useCallback(
    async (bytes: Uint8Array, gen: number): Promise<PlayOutcome> => {
      const el = getSpeechElement();
      if (!el) return 'failed';
      if (gen !== playGenRef.current) return 'interrupted';
      const url = URL.createObjectURL(new Blob([bytes.slice().buffer as ArrayBuffer], { type: 'audio/mpeg' }));
      speechElBusy = true;
      try {
        el.src = url;
        try {
          await el.play();
        } catch (err) {
          const name = (err as DOMException)?.name || '';
          console.warn('[Hollo voice] <audio> playback refused:', name || err);
          return name === 'NotAllowedError' ? 'blocked' : 'failed';
        }
        speechElUnlocked = true;
        if (gen !== playGenRef.current) {
          el.pause();
          return 'interrupted';
        }
        elementPlayingRef.current = true;
        setIsSpeaking(true);
        startFakeMeter();
        await new Promise<void>((resolve) => {
          const finish = () => {
            window.clearTimeout(safety);
            el.onended = null;
            el.onpause = null;
            el.onerror = null;
            resolve();
          };
          const expected = Number.isFinite(el.duration) && el.duration > 0 ? el.duration * 1000 : 30000;
          const safety = window.setTimeout(finish, expected + 2000);
          el.onended = finish;
          el.onpause = finish;
          el.onerror = finish;
        });
        return gen === playGenRef.current ? 'played' : 'interrupted';
      } finally {
        elementPlayingRef.current = false;
        speechElBusy = false;
        stopFakeMeter();
        URL.revokeObjectURL(url);
      }
    },
    [setIsSpeaking, startFakeMeter, stopFakeMeter]
  );

  /**
   * Plays one MP3 through the analyser (so the orb follows the voice). If Web Audio is paused,
   * can't decode, or its clock doesn't move (iPhone after the mic was used), it falls back to the
   * <audio> element instead of "speaking" into silence.
   */
  const playAudio = useCallback(
    async (bytes: Uint8Array, gen: number): Promise<PlayOutcome> => {
      const { ctx, analyser } = getOutput();
      setAudioSession('playback');
      if (ctx.state !== 'running') await Promise.race([ctx.resume().catch(() => undefined), new Promise((r) => setTimeout(r, 800))]);
      if (gen !== playGenRef.current) return 'interrupted';
      if (ctx.state === 'running' && Date.now() >= preferElementUntil) {
        let buffer: AudioBuffer | null = null;
        try {
          buffer = await ctx.decodeAudioData(bytes.slice().buffer as ArrayBuffer);
        } catch (err) {
          console.warn('[Hollo voice] could not decode speech audio, trying the <audio> element', err);
        }
        if (gen !== playGenRef.current) return 'interrupted';
        if (buffer) {
          const decoded = buffer;
          const result = await new Promise<'played' | 'stalled'>((resolve) => {
            const src = ctx.createBufferSource();
            src.buffer = decoded;
            src.connect(analyser);
            let settled = false;
            const settle = (r: 'played' | 'stalled') => {
              if (settled) return;
              settled = true;
              window.clearTimeout(safety);
              window.clearTimeout(stallCheck);
              if (currentSourceRef.current === src) currentSourceRef.current = null;
              resolve(r);
            };
            // If the browser keeps audio paused, "ended" never fires — never let that freeze Hollo
            const safety = window.setTimeout(() => settle('played'), decoded.duration * 1000 + 1500);
            // The context says "running" but its clock doesn't move = no sound is coming out
            const startedAt = ctx.currentTime;
            const stallCheck = window.setTimeout(() => {
              if (settled || decoded.duration < 0.8) return;
              if (ctx.state !== 'running' || ctx.currentTime - startedAt < 0.15) {
                src.onended = null;
                try {
                  src.stop();
                } catch {
                  // ignore
                }
                settle('stalled');
              }
            }, 600);
            src.onended = () => settle('played');
            currentSourceRef.current = src;
            setIsSpeaking(true);
            startOutputMeter();
            src.start();
          });
          if (result === 'played') return gen === playGenRef.current ? 'played' : 'interrupted';
          console.warn('[Hollo voice] Web Audio is stalled, using the <audio> element');
          preferElementUntil = Date.now() + 60_000;
          stopOutputMeter();
        }
      }
      if (gen !== playGenRef.current) return 'interrupted';
      return playWithElement(bytes, gen);
    },
    [getOutput, startOutputMeter, stopOutputMeter, playWithElement, setIsSpeaking]
  );

  /** Last-resort offline voice (the device's built-in voice), language-aware. */
  const speakWithSystemVoice = useCallback(
    (text: string, lang: SpeechLang, gen: number): Promise<PlayOutcome> =>
      new Promise((resolve) => {
        if (gen !== playGenRef.current) return resolve('interrupted');
        if (!('speechSynthesis' in window)) return resolve('failed');
        const utterance = new SpeechSynthesisUtterance(speakableTimes(text, lang));
        utterance.rate = voiceSettings.rate || 1.04;
        utterance.pitch = voiceSettings.pitch || 1.0;
        const voices = window.speechSynthesis.getVoices();
        const preferred =
          lang === 'he'
            ? voices.find((v) => v.lang.startsWith('he'))
            : voices.find((v) => v.name === voiceSettings.voiceName) || voices.find((v) => v.lang.startsWith('en'));
        if (preferred) utterance.voice = preferred;
        utterance.lang = lang === 'he' ? 'he-IL' : 'en-US';
        let started = false;
        let settled = false;
        const done = (outcome: PlayOutcome) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(noStart);
          window.clearTimeout(safety);
          stopFakeMeter();
          resolve(gen === playGenRef.current ? outcome : 'interrupted');
        };
        // Chromium sometimes never starts (or never ends) an utterance — don't hang on it
        const noStart = window.setTimeout(() => {
          if (!started) {
            window.speechSynthesis.cancel();
            done('failed');
          }
        }, 5000);
        const safety = window.setTimeout(() => done('played'), 5000 + (text.length * 110) / (utterance.rate || 1));
        utterance.onstart = () => {
          started = true;
          setIsSpeaking(true);
          startFakeMeter();
        };
        utterance.onend = () => done(started ? 'played' : 'failed');
        utterance.onerror = (e) => {
          const err = (e as SpeechSynthesisErrorEvent).error;
          done(err === 'not-allowed' ? 'blocked' : err === 'interrupted' || err === 'canceled' ? 'interrupted' : 'failed');
        };
        window.speechSynthesis.speak(utterance);
      }),
    [voiceSettings.rate, voiceSettings.pitch, voiceSettings.voiceName, setIsSpeaking, startFakeMeter, stopFakeMeter]
  );

  /**
   * Speak a reply. Text is cleaned for speech, split into sentences, and synthesized one chunk
   * ahead while the previous chunk plays, so the voice starts almost immediately.
   */
  // A speech queue: text is added sentence by sentence (also while a reply is still streaming);
  // each sentence is synthesized as soon as it is queued and played in order.
  type SpeechQueue = {
    gen: number;
    items: string[];
    /** Language of each sentence: a Hebrew reply can quote an English sentence and vice versa */
    langs: SpeechLang[];
    /** Synthesized lazily, a few sentences ahead of playback (a long reply sent every sentence at
     *  once and hit the Azure free tier's rate limit, which switched voices mid-reply) */
    audio: Array<Promise<TtsResult> | undefined>;
    consumed: number;
    /** The cleaned text already queued (to match it against the final reply) */
    consumedText: string;
    /** Characters queued so far, and the most to say before pointing to the screen */
    spokenChars: number;
    maxChars: number;
    ended: boolean;
    lang: SpeechLang;
    wake: (() => void) | null;
    running: boolean;
    /** Index of the sentence being played (or next to play) */
    next: number;
  };
  const queueRef = useRef<SpeechQueue | null>(null);

  const synthesizeItem = useCallback(
    (q: SpeechQueue, i: number): Promise<TtsResult> => {
      const existing = q.audio[i];
      if (existing) return existing;
      const lang = q.langs[i] ?? q.lang;
      const useSystem = voiceSettings.ttsProvider === 'system' || !window.hollo?.ttsSynthesize;
      const job = useSystem
        ? Promise.resolve({ ok: false, lang, error: 'system voice' } as TtsResult)
        : window.hollo!.ttsSynthesize(q.items[i], { lang }).catch(
            (err) => ({ ok: false, lang, error: err instanceof Error ? err.message : String(err) }) as TtsResult
          );
      q.audio[i] = job;
      return job;
    },
    [voiceSettings.ttsProvider]
  );

  /** Keep the sentence being played and the next two synthesized, no more. */
  const prefetch = useCallback(
    (q: SpeechQueue) => {
      for (let i = q.next; i < Math.min(q.items.length, q.next + 3); i++) void synthesizeItem(q, i);
    },
    [synthesizeItem]
  );

  const runQueue = useCallback(
    async (q: SpeechQueue) => {
      if (q.running) return;
      q.running = true;
      // Let a short acknowledgement ("One moment…") finish instead of cutting it off
      if (signaturePlayingRef.current) await signaturePlayingRef.current.catch(() => undefined);
      let idleTimer: number | null = null;
      let reportedFailure = false;
      try {
        for (;;) {
          if (q.gen !== playGenRef.current) return;
          if (q.next < q.items.length) {
            const i = q.next;
            prefetch(q);
            const res = await (q.audio[i] ?? synthesizeItem(q, i));
            if (q.gen !== playGenRef.current) return;
            let outcome: PlayOutcome;
            // The caption shows exactly the sentence that is about to be heard
            setSpokenLine({ text: q.items[i], lang: q.langs[i] ?? q.lang });
            if (res.ok && res.audio) {
              outcome = await playAudio(res.audio, q.gen);
            } else {
              if (voiceSettings.ttsProvider !== 'system') console.warn('[Hollo voice] neural TTS failed, using the system voice:', res.error);
              outcome = 'failed';
            }
            // Neural voice unavailable or undecodable → the device's own voice, so Hollo is never mute
            if (outcome === 'failed') {
              outcome = await speakWithSystemVoice(q.items[i], q.langs[i] ?? q.lang, q.gen);
              if (outcome === 'failed' && !reportedFailure) {
                reportedFailure = true;
                const why = res.ok ? 'the audio could not be played' : res.error || 'the voice service did not answer';
                setSttError(`${nameRef.current} couldn’t speak (${why.slice(0, 140)}). The reply is on screen.`);
              }
            }
            if (outcome === 'blocked') {
              // The browser won't let us make a sound (iPhone without a recent tap): say so, don't
              // pretend to talk. The reply is on screen.
              setSttError(audioBlockedMessage(nameRef.current));
              return;
            }
            q.next = i + 1;
            continue;
          }
          if (q.ended) return;
          // Waiting for more of a reply that is still being written (or for tools to finish):
          // that's not speaking — after a short pause the orb goes back to "thinking"
          if (speakingRef.current) {
            idleTimer = window.setTimeout(() => {
              if (q.gen === playGenRef.current && q.next >= q.items.length) {
                stopOutputMeter();
                setIsSpeaking(false);
              }
            }, 700);
          }
          await new Promise<void>((resolve) => {
            q.wake = resolve;
          });
          q.wake = null;
          if (idleTimer) window.clearTimeout(idleTimer);
          idleTimer = null;
        }
      } catch (err) {
        console.warn('[Hollo voice] playback error', err);
      } finally {
        if (idleTimer) window.clearTimeout(idleTimer);
        q.running = false;
        if (q.gen === playGenRef.current) {
          stopOutputMeter();
          setIsSpeaking(false);
          setSpokenLine(null);
          if (queueRef.current === q) queueRef.current = null;
        }
      }
    },
    [playAudio, speakWithSystemVoice, stopOutputMeter, setIsSpeaking, voiceSettings.ttsProvider, prefetch, synthesizeItem]
  );

  const enqueue = useCallback(
    (q: SpeechQueue, sentences: string[]) => {
      for (const sentence of sentences) {
        // Normalize after consuming the streamed text so punctuation cannot change the stream offset.
        const text = normalizeSpeechPunctuation(sentence);
        if (!text || /^[\p{P}\s]+$/u.test(text)) continue;
        q.items.push(text);
        q.langs.push(/[\p{L}]/u.test(text) ? detectLang(text) : q.lang);
        q.audio.push(undefined);
      }
      prefetch(q);
      q.wake?.();
      void runQueue(q);
    },
    [prefetch, runQueue]
  );

  /** Start speaking a reply that is still being written. Returns false if voice is off. */
  const beginSpeechStream = useCallback((force = false, maxChars = 900) => {
    if (!voiceSettings.ttsEnabled && !force) return false;
    // A short phrase that is playing ("One moment…") finishes first — the queue waits for it.
    // Anything else (an older reply) is cut off now.
    const phrasePlaying = Boolean(signaturePlayingRef.current);
    if (!phrasePlaying) {
      try {
        currentSourceRef.current?.stop();
      } catch {
        // ignore
      }
      currentSourceRef.current = null;
      if (elementPlayingRef.current) speechEl?.pause();
      window.speechSynthesis?.cancel();
    }
    queueRef.current?.wake?.();
    const gen = ++playGenRef.current;
    queueRef.current = { gen, items: [], langs: [], audio: [], consumed: 0, consumedText: '', spokenChars: 0, maxChars, ended: false, lang: 'en', wake: null, running: false, next: 0 };
    if (!phrasePlaying) {
      // Nothing is audible until the first sentence's voice arrives
      stopOutputMeter();
      setIsSpeaking(false);
    }
    return true;
  }, [voiceSettings.ttsEnabled, stopOutputMeter, setIsSpeaking]);

  /**
   * Feed the full text-so-far; complete sentences are queued for speech.
   * mode: false = still being written · true = finished (speak the rest, then stop) ·
   * 'flush' = speak whatever is left of this text but keep the stream open for more.
   */
  const pushSpeechStream = useCallback(
    (fullText: string, final: boolean | 'flush' = false) => {
      const q = queueRef.current;
      if (!q || q.ended || q.gen !== playGenRef.current) return;
      const clean = cleanForSpeech(fullText);
      if (q.consumed === 0 && clean) q.lang = lastLangRef.current = detectLang(clean);
      const pending = clean.slice(q.consumed);
      let sentences: string[] = [];
      let used = 0;
      if (final) {
        if (pending.trim()) sentences.push(...splitForSpeech(pending));
        used = pending.length;
      } else {
        const taken = takeSentences(pending, q.items.length === 0);
        sentences = taken.pieces;
        used = taken.used;
      }
      q.consumedText += clean.slice(q.consumed, q.consumed + used);
      q.consumed += used;
      // A long written answer: say the opening and point to the screen, like a person would
      const capped: string[] = [];
      let overLimit = false;
      for (const sentence of sentences) {
        if (q.spokenChars > 0 && q.spokenChars + sentence.length > q.maxChars) {
          overLimit = true;
          break;
        }
        q.spokenChars += sentence.length;
        capped.push(sentence);
      }
      if (overLimit) {
        capped.push(detectLang(clean) === 'he' ? 'הפרטים המלאים על המסך.' : 'The full details are on screen.');
        q.ended = true;
      }
      if (final === true) q.ended = true;
      if (capped.length > 0 || q.ended) enqueue(q, capped);
    },
    [enqueue]
  );

  /**
   * The reply is complete: speak what's left of it. The finished message can differ from what was
   * streamed (notes added, a tool result written up): if it no longer starts with what was already
   * said, the rest of the stream is dropped rather than read from a wrong offset.
   */
  const finishSpeechStream = useCallback(
    (finalText: string) => {
      const q = queueRef.current;
      if (!q || q.ended || q.gen !== playGenRef.current) return;
      const clean = cleanForSpeech(finalText);
      if (q.consumed === 0 || clean.startsWith(q.consumedText)) {
        q.consumed = q.consumedText.length;
        pushSpeechStream(finalText, true);
        return;
      }
      q.ended = true;
      enqueue(q, []);
    },
    [enqueue, pushSpeechStream]
  );

  /** True while a streamed reply is still being spoken (false once you interrupted it). */
  const hasSpeechStream = useCallback(() => {
    const q = queueRef.current;
    return Boolean(q && !q.ended && q.gen === playGenRef.current);
  }, []);

  /**
   * The text being streamed was replaced by new text: a new phase (the answer written after tools
   * ran) or a retry/fallback that threw the draft away. Without this the new text was read from
   * the old text's offset — the start of the real answer (often all of it) was never spoken.
   * keepOld: speak the rest of the old text first (a "Let me check…" before tools run); otherwise
   * it is dropped and silenced now. Returns false when there is no live stream to continue.
   */
  const restartSpeechStream = useCallback(
    (_oldText: string, keepOld: boolean) => {
      const q = queueRef.current;
      if (!q || q.ended || q.gen !== playGenRef.current) return false;
      if (!keepOld) return beginSpeechStream(true, q.maxChars);
      // Let the sentence being heard finish ("Let me check…"), drop the rest of the old text, and
      // start reading the new text from its beginning
      const keep = Math.min(q.items.length, q.next + (speakingRef.current || q.running ? 1 : 0));
      q.items.length = keep;
      q.langs.length = keep;
      q.audio.length = keep;
      q.consumed = 0;
      q.consumedText = '';
      return true;
    },
    [beginSpeechStream]
  )

  /**
   * Speak a finished reply. Text is cleaned for speech (long written answers are shortened with
   * "details on screen"), split into sentences and played through the speech queue.
   */
  const speak = useCallback(
    async (rawText: string, opts?: { maxChars?: number; force?: boolean }) => {
      if (!voiceSettings.ttsEnabled && !opts?.force) return;
      const prepared = prepareSpokenText(rawText, opts?.maxChars);
      if (!prepared.text) return;
      if (!beginSpeechStream(opts?.force, Infinity)) return;
      pushSpeechStream(prepared.text, true);
    },
    [voiceSettings.ttsEnabled, beginSpeechStream, pushSpeechStream]
  );
  speakRef.current = speak;

  /**
   * Play a short cached phrase: greeting, "one moment", "done"… Resolves true if it was heard.
   * fetchTimeoutMs: give up (and stay quiet) if the phrase isn't ready in time — so a slow voice
   * service never holds up the microphone.
   */
  const playSignature = useCallback(
    async (kind: SignatureKind, lang: SpeechLang, opts?: { fetchTimeoutMs?: number }): Promise<boolean> => {
      if (!voiceSettings.ttsEnabled || !window.hollo?.ttsSignature) return false;
      if (voiceSettings.ttsProvider === 'system') return false;
      const gen = playGenRef.current;
      let heard = false;
      const run = (async () => {
        const fetched = window.hollo!.ttsSignature(kind, lang);
        let timer: ReturnType<typeof setTimeout> | undefined;
        const res = opts?.fetchTimeoutMs
          ? await Promise.race([fetched, new Promise<null>((r) => (timer = setTimeout(() => r(null), opts.fetchTimeoutMs)))])
          : await fetched;
        if (timer) clearTimeout(timer);
        if (!res) {
          console.warn(`[Hollo voice] "${kind}" phrase not ready in ${opts?.fetchTimeoutMs}ms — skipped`);
          return;
        }
        if (!res.ok || !res.audio) {
          console.warn(`[Hollo voice] "${kind}" phrase failed:`, res.error);
          return;
        }
        if (gen !== playGenRef.current) return;
        if (res.text) setSpokenLine({ text: res.text, lang });
        try {
          heard = (await playAudio(res.audio, gen)) === 'played';
        } finally {
          setSpokenLine((line) => (line && line.text === res.text ? null : line));
          if (gen === playGenRef.current) {
            stopOutputMeter();
            setIsSpeaking(false);
          }
        }
      })();
      signaturePlayingRef.current = run;
      await run.catch((err) => console.warn('[Hollo voice] phrase playback error', err));
      if (signaturePlayingRef.current === run) signaturePlayingRef.current = null;
      return heard;
    },
    [voiceSettings.ttsEnabled, voiceSettings.ttsProvider, playAudio, stopOutputMeter, setIsSpeaking]
  );

  // ---------- Speech input: record → detect end of speech → transcribe ----------
  const startingRef = useRef(false);
  const captureGeneration = useRef(0);
  const captureRef = useRef<{
    cancelled: boolean;
    finish: () => void;
    submit: () => void;
    /** Speech was heard in this capture: stopping it would throw words away */
    heard: () => boolean;
  } | null>(null);

  const stopListening = useCallback(() => {
    captureGeneration.current += 1;
    setTranscribing(false);
    const cap = captureRef.current;
    if (cap) {
      cap.cancelled = true;
      cap.finish();
    } else if (startingRef.current) {
      setAudioSession('playback');
    }
    setIsListening(false);
    setUserSpeaking(false);
    setInterimTranscript('');
    setAudioLevel(0);
  }, []);

  const startListening = useCallback(async (opts?: ListenOptions) => {
    // One recording at a time: a second tap while the mic is opening must not start another
    if (startingRef.current || captureRef.current || transcribingRef.current) return;
    startingRef.current = true;
    const generation = ++captureGeneration.current;
    try {
      await startListeningInner(generation, opts);
    } catch (err) {
      if (generation !== captureGeneration.current) return;
      setIsListening(false);
      setInterimTranscript('');
      setSttError(err instanceof Error ? err.message : 'Could not start the microphone.');
      opts?.onIdle?.('error');
    } finally {
      startingRef.current = false;
      if (generation === captureGeneration.current && !captureRef.current) setAudioSession('playback');
    }
  }, [stopSpeaking]); // eslint-disable-line react-hooks/exhaustive-deps

  const startListeningInner = async (generation: number, opts?: ListenOptions) => {
    setSttError(null);
    stopSpeaking(); // barge-in: talking over Hollo stops it
    const bridge = window.hollo;
    if (!bridge?.sttTranscribe) {
      setSttError('Voice input is only available in the Hollo desktop app.');
      opts?.onIdle?.('error');
      return;
    }
    // On the phone, browsers only allow the microphone on a secure (HTTPS) address
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setSttError('MIC_INSECURE');
      opts?.onIdle?.('error');
      return;
    }
    // Set the recording route before resuming the context, while the tap can still unlock audio.
    setAudioSession('play-and-record');
    const ctx = primeVoiceAudio();
    if (!ctx) {
      setSttError('This browser cannot record audio.');
      opts?.onIdle?.('error');
      return;
    }
    const remote = Boolean((window as unknown as { __ORION_REMOTE__?: boolean }).__ORION_REMOTE__);
    setIsListening(true);
    setInterimTranscript('Opening the mic…');
    const fail = (msg: string) => {
      if (generation !== captureGeneration.current) return;
      setIsListening(false);
      setInterimTranscript('');
      setSttError(msg);
      opts?.onIdle?.('error');
    };
    // The phone gets permission directly from its browser. The Mac needs Electron's OS prompt.
    const mic = remote ? undefined : await bridge.ensureMic?.().catch(() => ({ status: 'unknown' }));
    if (generation !== captureGeneration.current) return;
    if (mic && (mic.status === 'denied' || mic.status === 'restricted')) {
      fail('MIC_DENIED');
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });
    } catch (err) {
      const name = (err as DOMException)?.name || '';
      if (name === 'NotFoundError' || name === 'OverconstrainedError') fail(remote ? 'MIC_PHONE_NONE' : 'MIC_NONE');
      else if (name === 'NotReadableError' || name === 'AbortError') fail('MIC_BUSY');
      else fail(remote ? 'MIC_PHONE_DENIED' : 'MIC_DENIED');
      return;
    }
    if (generation !== captureGeneration.current) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    if (ctx.state !== 'running') void ctx.resume().catch(() => undefined);
    let capCtx = ctx;
    let disconnectInput: (() => void) | undefined;
    let rescued = false;
    let attemptStarted = performance.now();
    const contextStartedAt = ctx.currentTime;
    let firstFrameAt: number | undefined;
    let lastFrameAt: number | undefined;
    let sampleRate = 0;
    const chunks: Float32Array[] = [];
    let noiseFloor = 0;
    let recordedMs = 0;
    let heardSpeech = false;
    let energyHeard = false;
    let lastVoiceAt = 0;
    let voicedMs = 0;
    let quietestVoice = Infinity;
    let loudestVoice = 0;
    // The loudest moment of the whole recording: a mic that sends digital silence (muted headset,
    // wrong input) stays near zero, and Whisper then makes up words like "so" from nothing
    let clipPeak = 0;
    let done = false;
    // In a call, Silero decides when a turn ends. Until it has loaded (or if it fails),
    // the loudness detector below does the job, so the call never waits on the model.
    let vad: CallVad | undefined;
    let vadReady = false;
    let vadHeard = false;

    let watchdog: ReturnType<typeof setTimeout> | undefined;
    const finish = (captureFailed = false, submit = false) => {
      if (done) return;
      done = true;
      if (watchdog) clearTimeout(watchdog);
      vad?.destroy();
      disconnectInput?.();
      stream.getTracks().forEach((t) => t.stop());
      setAudioLevel(0);
      setIsListening(false);
      setUserSpeaking(false);
      setAudioSession('playback');
      const cap = captureRef.current;
      captureRef.current = null;
      if (!cap || cap.cancelled) {
        setInterimTranscript('');
        return;
      }
      if (firstFrameAt === undefined || (captureFailed && !heardSpeech)) {
        setInterimTranscript('');
        setSttError(opts?.call ? 'No audio came through. Tap Resume microphone to try again.'
          : `The microphone didn't send any sound. Tap ${nameRef.current} to try again.`);
        opts?.onIdle?.('error');
        return;
      }
      // A mic that sends digital silence is worth a warning, but not when you pressed Stop right away
      // without trying to talk: that's just stopping
      if (clipPeak < 0.003 && !(submit && recordedMs < 3000)) {
        setInterimTranscript('');
        const label = stream.getAudioTracks()[0]?.label || '';
        const said = silentMicMessage(label, lastLangRef.current);
        setSttError(said.screen);
        // Say it, too: a character that just goes quiet after a tap looks broken
        if (Date.now() - silentMicSpokenAt.current > SILENT_MIC_SPEAK_GAP_MS) {
          silentMicSpokenAt.current = Date.now();
          void speakRef.current(said.spoken, { force: true });
        }
        console.warn('[Hollo voice] silent microphone, nothing sent. Peak level', clipPeak.toFixed(4), label);
        opts?.onIdle?.('mic');
        return;
      }
      // Stopped by you before saying anything (the Stop button): end quietly, nothing went wrong
      const stoppedSilent = submit && !heardSpeech && clipPeak < 0.02;
      if (!heardSpeech && (!(submit && chunks.length) || stoppedSilent)) {
        setInterimTranscript('');
        if (!opts?.auto && !submit) setSttError(`I didn't hear anything — tap ${nameRef.current} and try again.`);
        opts?.onIdle?.('silence');
        return;
      }
      if (!opts?.call) playEarcon('done');
      setTranscribing(true);
      void (async () => {
        setInterimTranscript('Transcribing…');
        try {
          const wav = encodeWav16k(chunks, sampleRate);
          const res = await bridge.sttTranscribe(wav, opts?.language);
          if (generation !== captureGeneration.current) return;
          setTranscribing(false);
          setInterimTranscript('');
          const transcript = res.text?.trim();
          // "so", "um", a made-up "Thank you." from room noise, or the same words twice in 3 s
          // are not a request: treated like silence instead of being sent and answered
          const now = Date.now();
          if (res.ok && transcript && (isFillerTranscript(transcript) || isDuplicateSubmission(transcript, lastSubmittedRef.current, now))) {
            console.info('[Hollo voice] dropped transcript:', JSON.stringify(transcript));
            opts?.onIdle?.('silence');
          } else if (res.ok && transcript) {
            lastSubmittedRef.current = { text: transcript, at: now };
            lastLangRef.current = detectLang(transcript);
            (opts?.onTranscript ?? onTranscriptRef.current)(transcript);
          } else if (res.error === 'no-speech' || (res.ok && !transcript)) {
            // No words in it. Only worth a message if you were clearly talking
            if (heardSpeech) setSttError("I couldn't make that out — please try again.");
            opts?.onIdle?.('silence');
          } else {
            setSttError(res.error ? `Couldn't turn your words into text: ${res.error}` : "Couldn't turn your words into text. Please try again.");
            opts?.onIdle?.('error');
          }
        } catch (err) {
          if (generation !== captureGeneration.current) return;
          setTranscribing(false);
          setInterimTranscript('');
          setSttError(err instanceof Error ? err.message : String(err));
          opts?.onIdle?.('error');
        }
      })();
    };

    const onAudio = (input: Float32Array, rate: number) => {
      if (done) return;
      lastFrameAt = performance.now();
      if (firstFrameAt === undefined) {
        firstFrameAt = lastFrameAt;
        sampleRate = rate;
        setInterimTranscript('');
        if (!opts?.call) playEarcon('listen');
        // After "Hey Hollo": the words said before this mic opened come first in the recording
        const pre = opts?.preroll?.();
        if (pre && pre.length) {
          chunks.push(resampleFrom16k(pre, rate));
          let voiced = 0;
          for (let i = 0; i + 320 <= pre.length; i += 320) {
            let e = 0;
            for (let k = i; k < i + 320; k++) e += pre[k] * pre[k];
            const rms = Math.sqrt(e / 320);
            clipPeak = Math.max(clipPeak, rms);
            if (rms > 0.01) voiced += 20;
          }
          // Speech already started: the turn ends after the usual pause, not after waiting for more
          if (voiced >= 160) {
            energyHeard = true;
            heardSpeech = true;
            setUserSpeaking(true);
          }
        }
      }

      // Audio time is independent of delayed or batched worklet messages. Evaluate short
      // frames so a single syllable doesn't make an entire capture buffer sound voiced.
      const cueMs = opts?.call ? 0 : 350;
      const initialMs = recordedMs;
      const frameSize = Math.round(rate * 0.02);
      let peakLevel = 0;
      for (let offset = 0; offset < input.length; offset += frameSize) {
        const end = Math.min(offset + frameSize, input.length);
        let energy = 0;
        for (let i = offset; i < end; i++) energy += input[i] * input[i];
        const rms = Math.sqrt(energy / (end - offset));
        const frameMs = (end - offset) * 1000 / rate;
        recordedMs += frameMs;
        peakLevel = Math.max(peakLevel, rms);
        if (recordedMs <= cueMs) continue;

        // Let steady room noise become the baseline even when it starts during a turn.
        // Use the previous baseline to detect speech and adapt slowly on louder frames.
        const threshold = Math.max(0.004, noiseFloor * 1.9);
        if (rms > threshold) {
          if (recordedMs - lastVoiceAt > 260) {
            voicedMs = loudestVoice = 0;
            quietestVoice = Infinity;
          }
          quietestVoice = Math.min(quietestVoice, rms);
          loudestVoice = Math.max(loudestVoice, rms);
          voicedMs += frameMs;
          lastVoiceAt = recordedMs;
          if (voicedMs >= 120 && loudestVoice >= quietestVoice * 1.25) energyHeard = true;
        }
        const timeConstant = rms > threshold ? 420 : 140;
        noiseFloor += (rms - noiseFloor) * (1 - Math.exp(-frameMs / timeConstant));
      }
      const cueSamples = Math.max(0, Math.ceil((cueMs - initialMs) * rate / 1000));
      if (cueSamples < input.length) chunks.push(input.slice(cueSamples));
      setAudioLevel(Math.min(1, peakLevel * 9));
      clipPeak = Math.max(clipPeak, peakLevel);

      const waitMs = opts?.call ? 8000 : opts?.auto ? 5000 : 8000;
      const maxMs = opts?.auto && !opts.call ? 20000 : 45000;
      // A thinking pause in the middle of a sentence must not end the turn
      const endOfTurnMs = opts?.language ? 1500 : 1400;
      // Silero takes over once loaded, unless the loudness detector already caught speech it missed
      const byVad = vadReady && (vadHeard || !energyHeard);
      if (byVad) {
        // The end of a turn comes from the VAD's speech-end event; here only "nobody spoke" and the cap
        if ((!vadHeard && recordedMs >= waitMs) || recordedMs >= maxMs) finish();
        return;
      }
      if (energyHeard && !heardSpeech) {
        heardSpeech = true;
        setUserSpeaking(true);
      }
      if ((heardSpeech ? recordedMs - lastVoiceAt >= endOfTurnMs : recordedMs >= waitMs) || recordedMs >= maxMs) {
        finish();
      }
    };
    let inputFailed = false;
    const attach = (preferWorklet: boolean) => {
      inputFailed = false;
      try {
        disconnectInput = connectVoiceInput(capCtx, stream, onAudio, () => { inputFailed = true; }, preferWorklet);
      } catch {
        inputFailed = true;
      }
    };
    captureRef.current = { cancelled: false, finish, submit: () => finish(false, true), heard: () => heardSpeech };
    attach(true);
    if (opts?.call && (vadEngineRef.current || 'silero') === 'silero') {
      startCallVad(stream, {
        onSpeech: () => {
          vadHeard = true;
          heardSpeech = true;
          setUserSpeaking(true);
        },
        onSpeechEnd: () => {
          if (vadHeard && !done) finish();
        },
      })
        .then((v) => {
          if (done) {
            v.destroy();
            return;
          }
          vad = v;
          vadReady = true;
        })
        .catch((err) => {
          console.warn('[Hollo voice] Silero VAD unavailable, using the loudness detector:', err instanceof Error ? err.message : err);
        });
    }
    // A context can report "running" while its clock has stalled after iPhone playback.
    // Recover once, and keep any speech already recorded if audio stops mid-turn.
    const check = () => {
      if (done) return;
      const now = performance.now();
      const track = stream.getAudioTracks()[0];
      if (inputFailed || track?.readyState === 'ended' || now - (lastFrameAt ?? attemptStarted) > 1800) {
        if (rescued || heardSpeech || track?.readyState === 'ended') {
          finish(true);
          return;
        }
        rescued = true;
        const clockAdvanced = capCtx.currentTime - contextStartedAt > 0.1;
        disconnectInput?.();
        const fresh = freshVoiceContext();
        if (!fresh) {
          finish(true);
          return;
        }
        capCtx = fresh;
        attemptStarted = now;
        firstFrameAt = lastFrameAt = undefined;
        noiseFloor = recordedMs = voicedMs = lastVoiceAt = loudestVoice = 0;
        quietestVoice = Infinity;
        chunks.length = 0;
        setAudioLevel(0);
        setInterimTranscript('Reconnecting the mic…');
        // If rendering worked but its microphone node delivered nothing, try the other node.
        attach(!clockAdvanced);
      }
      watchdog = setTimeout(check, 250);
    };
    watchdog = setTimeout(check, 250);
  };

  const finishListening = useCallback(() => {
    captureRef.current?.submit();
  }, []);

  const toggleListening = useCallback(() => {
    const cap = captureRef.current;
    if (cap) {
      // Tapping again means "I'm done talking": send what we have
      cap.submit();
    } else if (startingRef.current) {
      // Still opening the mic: cancel
      stopListening();
    } else {
      void startListening();
    }
  }, [startListening, stopListening]);

  /** Live (not render-delayed) state, for tap handlers that must not act on a stale picture */
  const isListeningNow = useCallback(() => Boolean(captureRef.current) || startingRef.current, []);
  // A streamed reply that is waiting for more text (tools running) isn't "speaking": a tap then
  // follows the "still working" rule instead of opening the mic over a pending answer
  const isTranscribingNow = useCallback(() => transcribingRef.current, []);
  const hasHeardSpeechNow = useCallback(() => Boolean(captureRef.current?.heard()), []);
  const isSpeakingNow = useCallback(() => {
    const q = queueRef.current;
    const pending = Boolean(q && q.running && q.gen === playGenRef.current && q.next < q.items.length);
    return speakingRef.current || Boolean(currentSourceRef.current) || elementPlayingRef.current || pending || Boolean(signaturePlayingRef.current);
  }, []);

  useEffect(() => {
    return () => {
      stopListening();
      stopSpeaking();
    };
  }, [stopListening, stopSpeaking]);

  return {
    isListening,
    isSpeaking,
    isListeningNow,
    isTranscribingNow,
    hasHeardSpeechNow,
    isSpeakingNow,
    isTranscribing,
    userSpeaking,
    interimTranscript,
    audioLevel,
    availableVoices,
    sttError,
    spokenLine,
    clearSttError: () => setSttError(null),
    startListening,
    stopListening,
    finishListening,
    toggleListening,
    speak,
    beginSpeechStream,
    pushSpeechStream,
    finishSpeechStream,
    restartSpeechStream,
    hasSpeechStream,
    playSignature,
    stopSpeaking,
  };
}
