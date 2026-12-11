/**
 * Offline voice models, downloaded once on request into ~/.hollo/models:
 * - kokoro: Kokoro-82M v1.0 (Apache-2.0), the local English voice, packaged for sherpa-onnx
 * - wakeword: a 3.3M-parameter keyword spotter (Apache-2.0) that hears "Hey Hollo" with any phrase,
 *   no training needed
 * - whisper: Whisper large-v3-turbo (MIT), speech recognition where MLX Whisper can't run (Windows,
 *   Intel Macs)
 * All come from the sherpa-onnx GitHub releases as .tar.bz2 and are unpacked with the system `tar`
 * (built into macOS and into Windows 10 and later).
 */
import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import { APP_HOME, isWindows } from '../platform';

const execFileAsync = promisify(execFile);

export type LocalModelId = 'kokoro' | 'wakeword' | 'whisper';

const RELEASES = 'https://github.com/k2-fsa/sherpa-onnx/releases/download';

const MODELS: Record<LocalModelId, { url: string; dir: string; sizeMb: number; files: string[] }> = {
  whisper: {
    url: `${RELEASES}/asr-models/sherpa-onnx-whisper-turbo.tar.bz2`,
    dir: 'sherpa-onnx-whisper-turbo',
    sizeMb: 538,
    files: ['turbo-encoder.int8.onnx', 'turbo-decoder.int8.onnx', 'turbo-tokens.txt'],
  },
  kokoro: {
    url: `${RELEASES}/tts-models/kokoro-multi-lang-v1_0.tar.bz2`,
    dir: 'kokoro-multi-lang-v1_0',
    sizeMb: 334,
    files: ['model.onnx', 'voices.bin', 'tokens.txt', 'lexicon-us-en.txt', 'espeak-ng-data'],
  },
  wakeword: {
    url: `${RELEASES}/kws-models/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01.tar.bz2`,
    dir: 'sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01',
    sizeMb: 17,
    files: [
      'encoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx',
      'decoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx',
      'joiner-epoch-12-avg-2-chunk-16-left-64.int8.onnx',
      'tokens.txt',
      'bpe.model',
    ],
  },
};

export const MODELS_HOME = path.join(APP_HOME, 'models');

export function modelDir(id: LocalModelId): string {
  return path.join(MODELS_HOME, MODELS[id].dir);
}

export function modelInstalled(id: LocalModelId): boolean {
  const dir = modelDir(id);
  return MODELS[id].files.every((f) => fs.existsSync(path.join(dir, f)));
}

export interface LocalModelStatus {
  id: LocalModelId;
  installed: boolean;
  sizeMb: number;
  /** 0..1 while downloading */
  progress?: number;
  error?: string;
}

const downloads = new Map<LocalModelId, { progress: number; promise: Promise<LocalModelStatus> }>();
const lastError = new Map<LocalModelId, string>();

export function localModelStatus(id: LocalModelId): LocalModelStatus {
  const running = downloads.get(id);
  return {
    id,
    installed: modelInstalled(id),
    sizeMb: MODELS[id].sizeMb,
    progress: running?.progress,
    error: running ? undefined : lastError.get(id),
  };
}

/** Windows: its own bsdtar (System32) reads .bz2; a Git-for-Windows `tar` on the PATH can't take C:\ paths */
function tarBin(): string {
  if (isWindows) {
    const system = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
    if (fs.existsSync(system)) return system;
  }
  return 'tar';
}

/**
 * Download and unpack a model (once; a second call joins the running download).
 * onProgress gets 0..1 as the archive arrives.
 */
export function downloadLocalModel(id: LocalModelId, onProgress?: (status: LocalModelStatus) => void): Promise<LocalModelStatus> {
  if (modelInstalled(id)) return Promise.resolve(localModelStatus(id));
  const running = downloads.get(id);
  if (running) return running.promise;
  const spec = MODELS[id];
  const entry = { progress: 0, promise: Promise.resolve(localModelStatus(id)) };
  entry.promise = (async () => {
    fs.mkdirSync(MODELS_HOME, { recursive: true });
    const archive = path.join(MODELS_HOME, `${spec.dir}.tar.bz2.part`);
    const staging = path.join(MODELS_HOME, `.${spec.dir}.unpacking`);
    try {
      lastError.delete(id);
      // Electron's net.fetch follows the system proxy settings; plain fetch outside Electron (tests)
      let fetcher: typeof fetch = fetch;
      try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        fetcher = (require('electron') as typeof import('electron')).net.fetch as unknown as typeof fetch;
      } catch {
        /* not in Electron */
      }
      const res = await fetcher(spec.url, { redirect: 'follow' });
      if (!res.ok || !res.body) throw new Error(`Download failed: HTTP ${res.status}`);
      const total = Number(res.headers.get('content-length')) || spec.sizeMb * 1024 * 1024;
      const out = fs.createWriteStream(archive);
      let received = 0;
      let lastReport = 0;
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.length;
        if (!out.write(value)) await new Promise<void>((r) => out.once('drain', () => r()));
        entry.progress = Math.min(0.99, received / total);
        if (Date.now() - lastReport > 400) {
          lastReport = Date.now();
          onProgress?.(localModelStatus(id));
        }
      }
      await new Promise<void>((resolve, reject) => out.end((err?: Error | null) => (err ? reject(err) : resolve())));
      fs.rmSync(staging, { recursive: true, force: true });
      fs.mkdirSync(staging, { recursive: true });
      await execFileAsync(tarBin(), ['-xjf', archive, '-C', staging], { timeout: 10 * 60_000, windowsHide: true });
      const unpacked = path.join(staging, spec.dir);
      if (!fs.existsSync(unpacked)) throw new Error('The download did not contain the expected model folder');
      fs.rmSync(modelDir(id), { recursive: true, force: true });
      fs.renameSync(unpacked, modelDir(id));
      if (!modelInstalled(id)) throw new Error('Some model files are missing after unpacking');
    } catch (err) {
      lastError.set(id, err instanceof Error ? err.message : String(err));
    } finally {
      fs.rmSync(archive, { force: true });
      fs.rmSync(staging, { recursive: true, force: true });
      downloads.delete(id);
    }
    const status = localModelStatus(id);
    onProgress?.(status);
    return status;
  })();
  downloads.set(id, entry);
  return entry.promise;
}

/** Remove a downloaded model (Settings → "Remove") */
export function removeLocalModel(id: LocalModelId): LocalModelStatus {
  if (!downloads.has(id)) fs.rmSync(modelDir(id), { recursive: true, force: true });
  lastError.delete(id);
  return localModelStatus(id);
}

/** sherpa-onnx's Node addon, loaded on first use (a native module: not every platform may have it). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let sherpaModule: any = null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function loadSherpa(): any {
  if (!sherpaModule) {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    sherpaModule = require('sherpa-onnx-node');
  }
  return sherpaModule;
}
