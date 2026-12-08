/**
 * "Hey Hollo": an offline wake word. The renderer streams 16 kHz microphone audio here while the app
 * is idle; a tiny streaming keyword spotter (sherpa-onnx, 3.3M parameters, ~2% of one CPU core) listens
 * for the phrase. Nothing is recorded or sent anywhere: audio is dropped as soon as it's been checked.
 *
 * Any phrase works without training: it's turned into the model's word pieces (wakeTokens.ts).
 */
import fs from 'fs';
import path from 'path';
import { loadSherpa, modelDir, modelInstalled, MODELS_HOME } from './localModels';
import { defaultWakePhrase, keywordLines, parseSentencePieceModel, type BpeVocab } from './wakeTokens';

export type WakeSensitivity = 'strict' | 'normal' | 'easy';

// Measured on synthetic speech (6 Kokoro voices; macOS Samantha and Daniel on a Mac). A false start
// costs only a chime and a short listen that closes by itself, while a miss makes you repeat, so
// "normal" leans a little towards hearing: 17/18 Kokoro phrases, no false start on 42 ordinary
// sentences, and "Hey, hello!" in 1 of 6 voices. "easy" hears more (18/18, and the Mac voices) but fires
// on "Hey, hello!" in every voice. "hey hollow" always fires: it sounds the same.
const TUNING: Record<WakeSensitivity, { threshold: number; score: number }> = {
  strict: { threshold: 0.3, score: 1.0 },
  normal: { threshold: 0.25, score: 1.25 },
  easy: { threshold: 0.2, score: 1.5 },
};

interface OnlineStream {
  acceptWaveform: (wave: { sampleRate: number; samples: Float32Array }) => void;
}
interface KeywordSpotter {
  createStream: () => OnlineStream;
  isReady: (s: OnlineStream) => boolean;
  decode: (s: OnlineStream) => void;
  reset: (s: OnlineStream) => void;
  getResult: (s: OnlineStream) => { keyword?: string };
}

let vocab: BpeVocab | null = null;
let spotter: { key: string; kws: KeywordSpotter; stream: OnlineStream } | null = null;

export interface WakeStartResult {
  ok: boolean;
  /** The phrases it listens for, as typed */
  phrases?: string[];
  /** Phrases it can't listen for (too short, or letters the model doesn't know) */
  rejected?: string[];
  error?: string;
}

/** The phrases to listen for: the setting, or "Hey <assistant name>". */
export function wakePhrases(setting: string | undefined, assistantName: string): string {
  return setting?.trim() || defaultWakePhrase(assistantName);
}

/** (Re)build the spotter for these phrases. Cheap when nothing changed. */
export function startWakeWord(phrasesSetting: string, sensitivity: WakeSensitivity = 'normal'): WakeStartResult {
  if (!modelInstalled('wakeword')) return { ok: false, error: 'not-installed' };
  try {
    const dir = modelDir('wakeword');
    vocab ??= parseSentencePieceModel(fs.readFileSync(path.join(dir, 'bpe.model')));
    const { lines, rejected } = keywordLines(phrasesSetting, vocab);
    const phrases = phrasesSetting.split(/[,;\n]/).map((p) => p.trim()).filter((p) => p && !rejected.includes(p));
    if (lines.length === 0) {
      return { ok: false, rejected, error: 'Use a phrase of two or more English words, like "Hey Hollo".' };
    }
    const tuning = TUNING[sensitivity] || TUNING.normal;
    const key = `${lines.join('\n')}|${sensitivity}`;
    if (spotter?.key === key) return { ok: true, phrases, rejected };
    const keywordsFile = path.join(MODELS_HOME, 'wake-keywords.txt');
    fs.writeFileSync(keywordsFile, `${lines.join('\n')}\n`);
    const sherpa = loadSherpa();
    const model = (f: string) => path.join(dir, f);
    const kws = new sherpa.KeywordSpotter({
      featConfig: { sampleRate: 16000, featureDim: 80 },
      modelConfig: {
        transducer: {
          encoder: model('encoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx'),
          decoder: model('decoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx'),
          joiner: model('joiner-epoch-12-avg-2-chunk-16-left-64.int8.onnx'),
        },
        tokens: model('tokens.txt'),
        numThreads: 1,
        provider: 'cpu',
        debug: 0,
      },
      keywordsFile,
      keywordsThreshold: tuning.threshold,
      keywordsScore: tuning.score,
    }) as KeywordSpotter;
    spotter = { key, kws, stream: kws.createStream() };
    return { ok: true, phrases, rejected };
  } catch (err) {
    spotter = null;
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Check the next piece of 16 kHz mono audio. Returns the phrase heard, if any. */
export function feedWakeAudio(samples: Float32Array): string | null {
  if (!spotter || samples.length === 0) return null;
  const { kws, stream } = spotter;
  stream.acceptWaveform({ sampleRate: 16000, samples });
  let heard: string | null = null;
  while (kws.isReady(stream)) {
    kws.decode(stream);
    const keyword = kws.getResult(stream).keyword;
    if (keyword) {
      heard = keyword.replace(/_/g, ' ');
      kws.reset(stream);
    }
  }
  return heard;
}

/** Forget the audio heard so far (after a wake, or when listening pauses). */
export function resetWakeWord(): void {
  if (spotter) spotter.stream = spotter.kws.createStream();
}

export function stopWakeWord(): void {
  spotter = null;
}
