/**
 * Sets up local Whisper from Settings → Voice: a Python environment with mlx-whisper, then the two
 * models from Hugging Face, pinned to a revision and checked against their SHA-256.
 * Safe to run again: what is already there is kept.
 */
import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';

export interface WhisperModel {
  /** Folder under whisper/models that scripts/whisper-server.py reads */
  dir: string;
  repo: string;
  revision: string;
  weights: { size: number; sha256: string };
}

export const WHISPER_MODELS: WhisperModel[] = [
  {
    dir: 'turbo',
    repo: 'mlx-community/whisper-large-v3-turbo',
    revision: 'a4aaeec0636e6fef84abdcbe3544cb2bf7e9f6fb',
    weights: { size: 1613977612, sha256: '951ed3fc1203e6a62467abb2144a96ce7eafca8fa77e3704fdb8635ff3e7f8a6' },
  },
  {
    dir: 'ivrit-turbo',
    repo: 'mlx-community/ivrit-ai-whisper-large-v3-turbo-mlx',
    revision: '53ad8c6cd8b32eb0303f093a404ae13c1b1d567f',
    weights: { size: 1613977612, sha256: 'f69cfdd61a6169f4b29a7813e32f9d7f128b5bc07f0b6c09dbf2ef44ac3fb13f' },
  },
];

export interface WhisperInstallProgress {
  step: 'python' | 'models';
  /** 0..1 of the model download */
  progress: number;
}

export interface WhisperInstallDeps {
  /** ~/.hollo/whisper */
  home: string;
  fetcher: typeof fetch;
  /** Runs a program; rejects when it fails */
  run: (file: string, args: string[]) => Promise<void>;
  /** Python programs to try, best first */
  pythons: string[];
  models?: WhisperModel[];
}

/** An app started from Finder has a short PATH, so look where installers really put Python. */
export const MAC_PYTHONS = [
  '/opt/homebrew/bin/python3',
  '/usr/local/bin/python3',
  '/Library/Frameworks/Python.framework/Versions/Current/bin/python3',
  '/usr/bin/python3',
];

const works = (p: Promise<void>) => p.then(() => true, () => false);

async function findPython(deps: WhisperInstallDeps): Promise<string> {
  for (const python of deps.pythons) {
    // /usr/bin/python3 without Apple's developer tools only opens an install dialog
    if (python === '/usr/bin/python3' && !(await works(deps.run('/usr/bin/xcode-select', ['-p'])))) continue;
    if (await works(deps.run(python, ['-c', 'import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)']))) return python;
  }
  throw new Error('Python 3.9 or newer is needed. Install it from python.org, then press Download again');
}

async function setUpPython(deps: WhisperInstallDeps): Promise<void> {
  const venv = path.join(deps.home, '.venv');
  const python = path.join(venv, 'bin', 'python');
  const check = () => deps.run(python, ['-c', 'import mlx_whisper, numpy']);
  if (fs.existsSync(python) && (await works(check()))) return;
  if (!fs.existsSync(python)) await deps.run(await findPython(deps), ['-m', 'venv', venv]);
  await deps.run(python, ['-m', 'pip', 'install', 'mlx-whisper', 'numpy']);
  await check();
}

async function download(deps: WhisperInstallDeps, url: string, dest: string, sha256: string | undefined, onBytes: (n: number) => void): Promise<void> {
  const res = await deps.fetcher(url, { redirect: 'follow' });
  if (!res.ok || !res.body) throw new Error(`Download failed: HTTP ${res.status}`);
  const part = `${dest}.part`;
  const hash = createHash('sha256');
  const file = await fs.promises.open(part, 'w');
  try {
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      hash.update(value);
      await file.writeFile(value);
      onBytes(value.length);
    }
    await file.close();
    if (sha256 && hash.digest('hex') !== sha256) throw new Error('The downloaded file is damaged. Press Download to try again');
    fs.renameSync(part, dest);
  } finally {
    await file.close().catch(() => undefined);
    fs.rmSync(part, { force: true });
  }
}

export async function installWhisper(deps: WhisperInstallDeps, onProgress: (p: WhisperInstallProgress) => void): Promise<void> {
  const models = deps.models ?? WHISPER_MODELS;
  onProgress({ step: 'python', progress: 0 });
  fs.mkdirSync(deps.home, { recursive: true });
  await setUpPython(deps);
  const total = models.reduce((sum, m) => sum + m.weights.size, 0);
  let received = 0;
  const report = () => onProgress({ step: 'models', progress: Math.min(0.99, received / total) });
  report();
  for (const model of models) {
    const dir = path.join(deps.home, 'models', model.dir);
    fs.mkdirSync(dir, { recursive: true });
    const url = (file: string) => `https://huggingface.co/${model.repo}/resolve/${model.revision}/${file}`;
    const config = path.join(dir, 'config.json');
    if (!fs.existsSync(config)) await download(deps, url('config.json'), config, undefined, () => undefined);
    const weights = path.join(dir, 'weights.safetensors');
    if (fs.existsSync(weights) && fs.statSync(weights).size === model.weights.size) {
      received += model.weights.size;
      report();
      continue;
    }
    await download(deps, url('weights.safetensors'), weights, model.weights.sha256, (n) => {
      received += n;
      report();
    });
  }
}
