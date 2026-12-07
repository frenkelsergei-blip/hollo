import type { MicVAD } from '@ricky0123/vad-web';

/**
 * Silero voice-activity detection for voice calls.
 *
 * Listens on the stream the call already opened (no second mic prompt) and only reports when
 * speech starts and when it has really ended. The model, worklet and ONNX runtime are served
 * from ./vad/ next to index.html (copied there by scripts/copy-vad-assets.mjs), because the
 * packaged app loads the renderer from file:// and must not fetch them from a CDN.
 */
export interface CallVad {
  destroy: () => void;
}

export interface CallVadEvents {
  /** Speech lasted long enough to count (not a cough or a click) */
  onSpeech: () => void;
  /** Speech stopped and stayed stopped for the redemption time */
  onSpeechEnd: () => void;
}

// A mid-sentence thinking pause is often a full second; the energy detector ended turns at 1.4 s
const REDEMPTION_MS = 1400;

let modulePromise: Promise<typeof import('@ricky0123/vad-web')> | null = null;

function assetBase(): string {
  return new URL('./vad/', window.location.href).href;
}

export interface CallVadTuning {
  /** Speech shorter than this is a misfire (a cough, a click, Hollo's own echo) */
  minSpeechMs?: number;
  /** How sure the model must be that a frame is speech */
  positiveSpeechThreshold?: number;
}

export async function startCallVad(stream: MediaStream, events: CallVadEvents, tuning: CallVadTuning = {}): Promise<CallVad> {
  // Loaded on first use so the ONNX runtime isn't parsed for people who never start a call
  modulePromise ??= import('@ricky0123/vad-web');
  const { MicVAD } = await modulePromise;
  const base = assetBase();
  let destroyed = false;
  const vad: MicVAD = await MicVAD.new({
    model: 'v5',
    baseAssetPath: base,
    onnxWASMBasePath: base,
    // Threads need cross-origin isolation, which the file:// renderer doesn't have
    ortConfig: (ort) => {
      ort.env.logLevel = 'error';
      ort.env.wasm.numThreads = 1;
    },
    positiveSpeechThreshold: tuning.positiveSpeechThreshold ?? 0.5,
    negativeSpeechThreshold: (tuning.positiveSpeechThreshold ?? 0.5) - 0.15,
    redemptionMs: REDEMPTION_MS,
    preSpeechPadMs: 300,
    minSpeechMs: tuning.minSpeechMs ?? 250,
    // The call owns the stream: the VAD must neither open another mic nor stop this one
    getStream: async () => stream,
    pauseStream: async () => undefined,
    resumeStream: async () => stream,
    startOnLoad: true,
    onSpeechRealStart: () => { if (!destroyed) events.onSpeech(); },
    onSpeechEnd: () => { if (!destroyed) events.onSpeechEnd(); },
  });
  if (vad.errored) {
    void vad.destroy();
    throw new Error(vad.errored);
  }
  return {
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      void vad.destroy().catch(() => undefined);
    },
  };
}
