import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import { getStore } from '../store';
import { buildExecEnv, resolveCliBinary } from './providers';
import { transcribeSpeech } from '../voice/stt';

const execFileAsync = promisify(execFile);

/**
 * A voice note from the phone (Telegram or WhatsApp, usually Ogg/Opus) → text, on this computer:
 * ffmpeg turns it into 16 kHz WAV, then Hollo's own speech-to-text reads it.
 * Null when ffmpeg is missing, '' when nothing could be heard.
 */
export async function transcribeVoiceNote(audio: Buffer, ext = 'oga'): Promise<string | null> {
  const ffmpeg = resolveCliBinary('', ['ffmpeg']);
  if (!ffmpeg) return null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hollo-voice-'));
  try {
    const src = path.join(dir, `in.${ext.replace(/[^a-z0-9]/gi, '') || 'oga'}`);
    const wav = path.join(dir, 'out.wav');
    fs.writeFileSync(src, audio);
    await execFileAsync(ffmpeg, ['-y', '-loglevel', 'error', '-i', src, '-ar', '16000', '-ac', '1', wav], { timeout: 30000, env: buildExecEnv() });
    const stt = await transcribeSpeech(getStore().getState(), fs.readFileSync(wav));
    return stt.ok ? stt.text || '' : '';
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
