/**
 * Local speech recognition where MLX Whisper can't run (Windows, Intel Macs, Linux): Whisper
 * large-v3-turbo run by sherpa-onnx on the CPU, downloaded once in Settings → Voice. Free, private,
 * Hebrew and English.
 */
import os from 'os';
import { loadSherpa, modelDir, modelInstalled } from './localModels';
import type { LocalSttResult } from './localWhisper';

const RATE = 16000;
/**
 * sherpa-onnx allows only so many words per second of audio, which cuts Hebrew sentences short.
 * Silence after the speech raises the limit. Whisper hears 30 seconds at a time, so longer audio
 * goes in pieces that leave room for it.
 */
const PAD_SECONDS = 5;
const PIECE_SECONDS = 25;

interface Recognizer {
  createStream: () => { acceptWaveform: (wave: { sampleRate: number; samples: Float32Array }) => void };
  setConfig: (config: unknown) => void;
  decodeAsync: (stream: unknown) => Promise<{ text?: string; lang?: string }>;
}

export function sherpaWhisperInstalled(): boolean {
  return modelInstalled('whisper');
}

function config(language: '' | 'he' | 'en') {
  const dir = modelDir('whisper');
  return {
    featConfig: { sampleRate: RATE, featureDim: 80 },
    modelConfig: {
      // An empty language means: detect it
      whisper: { encoder: `${dir}/turbo-encoder.int8.onnx`, decoder: `${dir}/turbo-decoder.int8.onnx`, language, task: 'transcribe' },
      tokens: `${dir}/turbo-tokens.txt`,
      numThreads: Math.max(1, Math.min(4, os.cpus().length - 1)),
      provider: 'cpu',
    },
  };
}

let loading: Promise<Recognizer> | null = null;
let queue: Promise<unknown> = Promise.resolve();

function recognizer(): Promise<Recognizer> {
  if (!loading) {
    loading = loadSherpa().OfflineRecognizer.createAsync(config('')) as Promise<Recognizer>;
    loading.catch(() => {
      loading = null;
    });
  }
  return loading;
}

/** The samples of a 16 kHz mono 16-bit WAV, in pieces, each followed by silence */
export function wavPieces(wav: Buffer): Float32Array[] {
  const count = Math.max(0, Math.floor((wav.length - 44) / 2));
  const pieces: Float32Array[] = [];
  for (let from = 0; from < count; from += PIECE_SECONDS * RATE) {
    const length = Math.min(PIECE_SECONDS * RATE, count - from);
    const samples = new Float32Array(length + PAD_SECONDS * RATE);
    for (let i = 0; i < length; i++) samples[i] = wav.readInt16LE(44 + (from + i) * 2) / 32768;
    pieces.push(samples);
  }
  return pieces;
}

async function decode(rec: Recognizer, samples: Float32Array, language: '' | 'he' | 'en') {
  rec.setConfig(config(language));
  const stream = rec.createStream();
  stream.acceptWaveform({ sampleRate: RATE, samples });
  return rec.decodeAsync(stream);
}

/** Transcribe a 16 kHz mono WAV. lang: 'auto' detects Hebrew vs English. */
export function transcribeSherpa(wav: Buffer, lang: 'auto' | 'he-IL' | 'en-US', prior: '' | 'he' | 'en' = ''): Promise<LocalSttResult> {
  // One at a time: the language is a setting of the one loaded model
  const job = queue.then(async (): Promise<LocalSttResult> => {
    const t0 = Date.now();
    try {
      const rec = await recognizer();
      let language: '' | 'he' | 'en' = lang === 'he-IL' ? 'he' : lang === 'en-US' ? 'en' : '';
      const texts: string[] = [];
      for (const samples of wavPieces(wav)) {
        let res = await decode(rec, samples, language);
        const heard = (res.lang || '').replace(/[<|>]/g, '');
        // Only Hebrew and English: noise or an accent heard as a third language is decoded again
        if (!language && heard && heard !== 'he' && heard !== 'en') res = await decode(rec, samples, prior || 'en');
        if (res.text?.trim()) texts.push(res.text.trim());
      }
      const text = texts.join(' ');
      return { ok: true, text, lang: /[֐-׿]/.test(text) ? 'he-IL' : 'en-US', ms: Date.now() - t0 };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
  queue = job;
  return job;
}
