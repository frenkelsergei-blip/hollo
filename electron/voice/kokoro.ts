/**
 * Kokoro: a free, offline English voice (Kokoro-82M v1.0, Apache-2.0) run by sherpa-onnx on the CPU.
 * Each companion character has its own voice, the same ones its lines on the website were recorded
 * with. Hebrew isn't one of Kokoro's languages: Hebrew replies keep going to Azure or Edge.
 */
import { modelDir, modelInstalled, loadSherpa } from './localModels';
import { pcmToWav } from './ttsFormats';
import { characterVoice, KOKORO_VOICES } from './kokoroVoices';

export { KOKORO_VOICES, CHARACTER_VOICES, characterVoice } from './kokoroVoices';
export type { KokoroVoice, CharacterVoice } from './kokoroVoices';

export function kokoroInstalled(): boolean {
  return modelInstalled('kokoro');
}

interface GeneratedAudio {
  samples: Float32Array;
  sampleRate: number;
}
interface SherpaTts {
  sampleRate: number;
  generateAsync: (req: { text: string; sid: number; speed: number; enableExternalBuffer?: boolean }) => Promise<GeneratedAudio>;
}

let ttsPromise: Promise<SherpaTts> | null = null;
let queue: Promise<unknown> = Promise.resolve();

function getTts(): Promise<SherpaTts> {
  if (!ttsPromise) {
    ttsPromise = (async () => {
      if (!kokoroInstalled()) throw new Error('The Kokoro voice is not downloaded (Settings → Voice)');
      const sherpa = loadSherpa();
      const dir = modelDir('kokoro');
      const join = (f: string) => `${dir}/${f}`;
      return (await sherpa.OfflineTts.createAsync({
        model: {
          kokoro: {
            model: join('model.onnx'),
            voices: join('voices.bin'),
            tokens: join('tokens.txt'),
            // Words missing from the lexicon (names, numbers) are spelled by espeak-ng's rules
            lexicon: join('lexicon-us-en.txt'),
            dataDir: join('espeak-ng-data'),
            lang: 'en-us',
          },
          numThreads: 2,
          provider: 'cpu',
        },
      })) as SherpaTts;
    })();
    ttsPromise.catch(() => {
      ttsPromise = null;
    });
  }
  return ttsPromise;
}

/** Load the model in the background so the first spoken reply doesn't wait for it (~2 s). */
export function warmUpKokoro(): void {
  if (kokoroInstalled()) getTts().catch(() => undefined);
}

/** Float samples -> 16-bit PCM */
function toPcm16(samples: Float32Array): Buffer {
  const pcm = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    pcm.writeInt16LE(Math.round(v < 0 ? v * 0x8000 : v * 0x7fff), i * 2);
  }
  return pcm;
}

/**
 * Speak `text` as WAV. rate: the user's speed setting (1 = normal); pitch: their pitch setting.
 * The character's lift is applied by generating a little slower and labelling the WAV with a higher
 * sample rate, so it plays back higher at the intended speed (no resampling needed).
 */
export async function synthKokoro(
  text: string,
  opts: { preset?: string; voiceOverride?: string; rate?: number; pitch?: number }
): Promise<{ audio: Buffer; voice: string; mime: string }> {
  const { voice, lift } = characterVoice(opts.preset, opts.voiceOverride);
  const sid = KOKORO_VOICES.findIndex((v) => v.id === voice);
  const factor = 2 ** (lift / 12) * Math.min(1.25, Math.max(0.8, opts.pitch || 1));
  const speed = Math.min(1.6, Math.max(0.6, opts.rate || 1)) / factor;
  const tts = await getTts();
  // One sentence at a time: the next ones are requested ahead while one plays, and the model
  // shouldn't run several at once on the same instance
  // Electron's main process refuses external buffers ("External buffers are not allowed"), so the samples are copied
  const job = queue.then(() => tts.generateAsync({ text, sid: Math.max(0, sid), speed, enableExternalBuffer: false }));
  queue = job.catch(() => undefined);
  const out = await job;
  if (!out.samples?.length) throw new Error('Kokoro returned no audio');
  const rate = Math.round(out.sampleRate * factor);
  return { audio: pcmToWav(toPcm16(out.samples), rate), voice: `kokoro:${voice}`, mime: 'audio/wav' };
}
