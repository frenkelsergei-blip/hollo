/**
 * Local speech recognition: Whisper on this computer's GPU (scripts/whisper-server.py), free and private.
 * Hebrew uses ivrit-ai's Hebrew-tuned model, English the standard one; language is detected per
 * utterance. Installed in ~/.hollo/whisper (venv + models). When it is missing or fails, Hollo falls
 * back to Azure Speech.
 *
 * The server starts with Hollo (models load in a few seconds), listens on 127.0.0.1 only, and is
 * restarted if it dies.
 */
import { app } from 'electron';
import { ChildProcess, execFile, spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import { APP_HOME } from '../platform';
import path from 'path';
import { installWhisper, MAC_PYTHONS, type WhisperInstallProgress } from './whisperInstall';

const HOME = path.join(APP_HOME, 'whisper');
const PYTHON = path.join(HOME, '.venv', 'bin', 'python');
const MODELS = path.join(HOME, 'models');
const PORT = 8765;

let proc: ChildProcess | null = null;
let ready = false;
let starting: Promise<boolean> | null = null;
let restarts = 0;
let quitting = false;
let lastError = '';
let installing: WhisperInstallProgress | null = null;
let installRun: Promise<LocalWhisperStatus> | null = null;
let installError = '';

export interface LocalWhisperStatus {
  installed: boolean;
  running: boolean;
  /** Automatic restarts used since launch (it stops restarting after 5) */
  restarts: number;
  lastError?: string;
  home: string;
  /** This computer can run it (an Apple silicon Mac) */
  supported: boolean;
  /** While Download is running */
  installing?: WhisperInstallProgress;
  installError?: string;
}

/** For Settings: is the main speech recognizer installed and answering? */
export async function localWhisperStatus(): Promise<LocalWhisperStatus> {
  const running = await healthy();
  if (running) ready = true;
  return {
    installed: localWhisperInstalled(),
    running,
    restarts,
    lastError: lastError || undefined,
    home: HOME,
    supported: process.platform === 'darwin' && process.arch === 'arm64',
    installing: installing || undefined,
    installError: installError || undefined,
  };
}

/** Download in Settings: set up Python and the models, then start. A second press joins the first. */
export function installLocalWhisper(): Promise<LocalWhisperStatus> {
  if (installRun) return installRun;
  installRun = (async () => {
    installError = '';
    installing = { step: 'python', progress: 0 };
    try {
      if (process.platform !== 'darwin' || process.arch !== 'arm64') throw new Error('Local Whisper needs an Apple silicon Mac');
      // Electron's net.fetch follows the system proxy settings
      const { net } = require('electron') as typeof import('electron');
      await installWhisper(
        {
          home: HOME,
          fetcher: net.fetch as unknown as typeof fetch,
          run: (file, args) =>
            new Promise((resolve, reject) => {
              execFile(file, args, { timeout: 15 * 60_000, maxBuffer: 20 * 1024 * 1024 }, (err, _out, stderr) => {
                if (!err) return resolve();
                reject(new Error(String(stderr).trim().split('\n').pop()?.slice(0, 200) || err.message));
              });
            }),
          pythons: MAC_PYTHONS,
        },
        (p) => { installing = p; },
      );
    } catch (err) {
      installError = err instanceof Error ? err.message : String(err);
    }
    installing = null;
    return installError ? localWhisperStatus() : restartLocalWhisper();
  })().finally(() => {
    installRun = null;
  });
  return installRun;
}

/** Start again from Settings, also after the automatic restarts ran out. */
export async function restartLocalWhisper(): Promise<LocalWhisperStatus> {
  restarts = 0;
  lastError = '';
  quitting = false;
  if (!(await healthy())) await startLocalWhisper();
  return localWhisperStatus();
}

export function localWhisperInstalled(): boolean {
  // MLX Whisper runs on Apple silicon only
  if (process.platform !== 'darwin') return false;
  return (
    fs.existsSync(PYTHON) &&
    fs.existsSync(path.join(MODELS, 'turbo', 'weights.safetensors')) &&
    fs.existsSync(path.join(MODELS, 'ivrit-turbo', 'weights.safetensors'))
  );
}

function scriptPath(): string {
  // Packaged, the script is unpacked next to the archive (python can't read inside app.asar)
  return path.join(app.getAppPath().replace(/app\.asar$/, 'app.asar.unpacked'), 'scripts', 'whisper-server.py');
}

async function healthy(): Promise<boolean> {
  try {
    const res = await fetch(`http://127.0.0.1:${PORT}/health`, { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch {
    return false;
  }
}

/** Start the server (if installed and not running). Resolves true once it answers. */
export function startLocalWhisper(): Promise<boolean> {
  if (ready) return Promise.resolve(true);
  if (starting) return starting;
  starting = (async () => {
    // Already running (e.g. left over from a previous Hollo run)? Use it.
    if (await healthy()) {
      ready = true;
      return true;
    }
    if (!localWhisperInstalled() || !fs.existsSync(scriptPath())) return false;
    proc = spawn(PYTHON, [scriptPath(), '--port', String(PORT), '--models', MODELS], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, HF_HUB_OFFLINE: '1', HF_HUB_DISABLE_TELEMETRY: '1', PYTHONUNBUFFERED: '1' },
    });
    proc.stdout?.on('data', (d) => process.stdout.write(`[whisper] ${d}`));
    proc.stderr?.on('data', (d) => {
      const line = String(d);
      if (!/warn/i.test(line)) {
        process.stderr.write(`[whisper] ${line}`);
        if (/error|exception|traceback/i.test(line)) lastError = line.trim().split('\n').pop()!.slice(0, 200);
      }
    });
    proc.on('exit', (code) => {
      proc = null;
      ready = false;
      if (!quitting && code) lastError = lastError || `Stopped with exit code ${code}`;
      if (!quitting && restarts < 5) {
        restarts += 1;
        console.warn(`[whisper] exited (${code}); restarting`);
        setTimeout(() => void startLocalWhisper(), 2000);
      }
    });
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 500));
      if (!proc) return false;
      if (await healthy()) {
        ready = true;
        return true;
      }
    }
    return false;
  })().finally(() => {
    starting = null;
  });
  return starting;
}

export function stopLocalWhisper(): void {
  quitting = true;
  proc?.kill('SIGTERM');
  proc = null;
  ready = false;
}

export interface LocalSttResult {
  ok: boolean;
  text?: string;
  lang?: 'he-IL' | 'en-US';
  ms?: number;
  error?: string;
  /** Auto mode: how English the detector thought it was (0..1) */
  pEnglish?: number;
  /** 2: both languages were decoded and the better fit kept */
  decodes?: number;
}

/** Transcribe a 16 kHz mono WAV. lang: 'auto' detects Hebrew vs English. */
export async function transcribeLocal(wav: Buffer, lang: 'auto' | 'he-IL' | 'en-US', prior: '' | 'he' | 'en' = '', timeoutMs = 30000): Promise<LocalSttResult> {
  if (!ready && !(await startLocalWhisper())) return { ok: false, error: 'Local Whisper is not available' };
  const q = lang === 'he-IL' ? 'he' : lang === 'en-US' ? 'en' : 'auto';
  try {
    const res = await fetch(`http://127.0.0.1:${PORT}/transcribe?lang=${q}${q === 'auto' && prior ? `&prior=${prior}` : ''}`, {
      method: 'POST',
      headers: { 'Content-Type': 'audio/wav' },
      body: new Uint8Array(wav),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data = (await res.json()) as { ok: boolean; text?: string; lang?: string; ms?: number; error?: string; pEnglish?: number; decodes?: number };
    if (!data.ok) return { ok: false, error: data.error || `HTTP ${res.status}` };
    return { ok: true, text: data.text || '', lang: data.lang === 'he' ? 'he-IL' : 'en-US', ms: data.ms, pEnglish: data.pEnglish, decodes: data.decodes };
  } catch (err) {
    ready = await healthy();
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
