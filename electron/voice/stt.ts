import { extensions } from '../extensions';
import { app } from 'electron';
import fs from 'fs';
import { fixHebrewSoundAlikes, pickAzure, speakingLanguage, type SttPrior } from '../engine/sttPrior';
import path from 'path';
import { HolloAppState } from '../types';
import { localWhisperInstalled, transcribeLocal, type LocalSttResult } from './localWhisper';
import { sherpaWhisperInstalled, transcribeSherpa } from './sherpaWhisper';
import { recordUsage } from '../engine/usageLog';

/** Usage log: one line per piece of audio heard (seconds, engine, time), never the words. */
function noteSpeechHeard(wav: Buffer, engine: string, ms: number, ok: boolean, error?: string, feature?: 'stt' | 'meetings'): void {
  const provider = engine === 'local Whisper' ? 'whisper' : engine === 'your speech server' ? 'server' : engine === 'Azure Speech' ? 'azure' : engine === 'OpenAI' ? 'openai' : engine;
  recordUsage({ at: Date.now(), provider, model: provider, kind: 'stt', feature: feature ?? 'stt', tokensIn: 0, tokensOut: 0, latencyMs: ms, ok, error,
    audioSec: Math.max(0, (wav.length - 44) / 32000) });
}

export interface SttResult {
  ok: boolean;
  text?: string;
  lang?: 'he-IL' | 'en-US';
  confidence?: number;
  error?: string;
}

interface AzureDetailed {
  RecognitionStatus?: string;
  DisplayText?: string;
  NBest?: Array<{ Confidence?: number; Display?: string }>;
}

/** The recognizer sometimes mishears the assistant's name at the start of a request: fix it there. */
function normalizeAssistantName(text: string): string {
  // Fixes extensions bring (another name for the assistant, a product name heard as two words)
  for (const ext of extensions()) for (const [from, to] of ext.sttFixes || []) text = text.replace(from, to);
  return fixHebrewSoundAlikes(text)
    .replace(/^(הולו|הלו|חולו)(?=[\s,.!?]|$)[,]?/u, 'הולו,')
    .replace(/^(Hollo|Holo)(?=[\s,.!?]|$)[,]?/i, 'Hollo,');
}

async function recognizeAzure(state: HolloAppState, wav: Buffer, lang: 'he-IL' | 'en-US'): Promise<SttResult> {
  const key = state.credentials.azureSpeechKey?.trim();
  const region = state.credentials.azureSpeechRegion?.trim();
  const url = `https://${region}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=${lang}&format=detailed&profanity=raw`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Ocp-Apim-Subscription-Key': key!,
      'Content-Type': 'audio/wav; codecs=audio/pcm; samplerate=16000',
      Accept: 'application/json',
    },
    body: new Uint8Array(wav),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    return { ok: false, error: `Azure STT HTTP ${res.status}${body ? `: ${body.slice(0, 120)}` : ''}` };
  }
  const data = (await res.json()) as AzureDetailed;
  if (data.RecognitionStatus !== 'Success') {
    return { ok: false, lang, error: data.RecognitionStatus === 'NoMatch' || data.RecognitionStatus === 'InitialSilenceTimeout' ? 'no-speech' : data.RecognitionStatus };
  }
  const best = data.NBest?.[0];
  const text = normalizeAssistantName((best?.Display || data.DisplayText || '').trim());
  return { ok: true, lang, text, confidence: best?.Confidence ?? 0 };
}

async function transcribeAzure(state: HolloAppState, wav: Buffer, prior: SttPrior = ''): Promise<SttResult> {
  if (!state.credentials.azureSpeechKey || !state.credentials.azureSpeechRegion) {
    return { ok: false, error: 'Voice input needs Azure Speech — connect it in Settings → Voice.' };
  }
  const mode = state.voice.sttLang || 'auto';
  if (mode !== 'auto') return recognizeAzure(state, wav, mode);
  const [he, en] = await Promise.all([recognizeAzure(state, wav, 'he-IL'), recognizeAzure(state, wav, 'en-US')]);
  return pickAzure(he, en, prior);
}

/** Per-utterance diagnostics on this computer only: voice.log in the app's logs folder */
function logUtterance(wav: Buffer, engine: string, ms: number, res: SttResult, note = ''): void {
  noteSpeechHeard(wav, engine, ms, res.ok || res.error === 'no-speech', res.ok || res.error === 'no-speech' ? undefined : res.error);
  try {
    const pcm = new Int16Array(wav.buffer, wav.byteOffset + 44, Math.floor((wav.length - 44) / 2));
    const secs = pcm.length / 16000;
    const rms = (from: number, to: number) => {
      let sum = 0;
      const a = Math.max(0, Math.floor(from * 16000));
      const b = Math.min(pcm.length, Math.floor(to * 16000));
      for (let i = a; i < b; i++) sum += (pcm[i] / 32768) ** 2;
      return b > a ? Math.sqrt(sum / (b - a)) : 0;
    };
    const line = [
      new Date().toISOString(),
      engine,
      `${secs.toFixed(1)}s audio`,
      `${ms}ms`,
      `level=${rms(0, secs).toFixed(3)}`,
      // Loud last 300ms = the recording probably stopped mid-word
      `tail=${rms(secs - 0.3, secs).toFixed(3)}`,
      // Never the words themselves: this can hear private conversations in the room
      res.ok ? `${res.lang} ${(res.text || '').split(/\s+/).filter(Boolean).length} words` : `ERROR ${res.error}`,
      note,
    ].join(' | ');
    const dir = app.getPath('logs');
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, 'voice.log'), line + '\n');
  } catch {
    /* diagnostics only */
  }
}

/** Whisper on this computer: MLX on Apple silicon, otherwise the sherpa-onnx one when downloaded */
function transcribeOnComputer(wav: Buffer, mode: 'auto' | 'he-IL' | 'en-US', prior: SttPrior, timeoutMs?: number): Promise<LocalSttResult> {
  if (!localWhisperInstalled() && sherpaWhisperInstalled()) return transcribeSherpa(wav, mode, prior);
  return transcribeLocal(wav, mode, prior, timeoutMs);
}

/**
 * Transcribe a 16 kHz mono WAV: local Whisper first (free, private, best Hebrew), Azure Speech
 * as the backup when Whisper isn't installed or fails.
 */
export async function transcribeSpeech(state: HolloAppState, wav: Buffer): Promise<SttResult> {
  const mode = state.voice.sttLang || 'auto';
  const t0 = Date.now();
  // The language you're speaking: the one Hollo just answered in, else yours lately. English audio in
  // the recording mustn't flip a Hebrew talk, and an English answer mustn't come out in Hebrew letters
  const prior = mode === 'auto' ? speakingLanguage(state.conversations || [], Date.now()) : '';
  const local = await transcribeOnComputer(wav, mode, prior);
  if (local.ok) {
    const res: SttResult = local.text
      ? { ok: true, text: normalizeAssistantName(local.text), lang: local.lang, confidence: 1 }
      : { ok: false, error: 'no-speech' };
    const why = local.pEnglish === undefined ? '' : `pEn=${local.pEnglish} prior=${prior || '-'}${local.decodes === 2 ? ' both' : ''}`;
    logUtterance(wav, 'whisper', Date.now() - t0, res, why);
    return res;
  }
  // Next: a speech server you run (any OpenAI-compatible one),
  // then Azure Speech, then OpenAI with your key
  const t1 = Date.now();
  const tried: string[] = [`local: ${local.error}`];
  const server = state.voice.sttServerUrl?.trim();
  if (server) {
    const res = await transcribeOpenAiCompatible(server, '', state.voice.sttServerModel?.trim() || 'whisper-1', wav, mode);
    logUtterance(wav, 'server', Date.now() - t1, res, tried.join('; '));
    if (res.ok || res.error === 'no-speech') return res;
    tried.push(`server: ${res.error}`);
  }
  const azureReady = Boolean(state.credentials.azureSpeechKey && state.credentials.azureSpeechRegion);
  const openaiKey = state.credentials.openaiApiKey?.trim();
  if (azureReady || !openaiKey) {
    try {
      const res = await transcribeAzure(state, wav, prior);
      logUtterance(wav, 'azure', Date.now() - t1, res, [`prior=${prior || '-'}`, ...tried].join('; '));
      if (res.ok || !openaiKey) return res;
      tried.push(`azure: ${res.error}`);
    } catch (err) {
      const res = { ok: false, error: err instanceof Error ? err.message : String(err) };
      logUtterance(wav, 'azure', Date.now() - t1, res, tried.join('; '));
      if (!openaiKey) return res;
    }
  }
  const res = await transcribeOpenAiCompatible('https://api.openai.com', openaiKey!, OPENAI_STT_MODEL, wav, mode);
  logUtterance(wav, 'openai', Date.now() - t1, res, tried.join('; '));
  return res;
}

/** POST /v1/audio/transcriptions (OpenAI, or a local server with the same API) */
/** OpenAI's replacement for gpt-4o-mini-transcribe, which shuts down on 26 February 2027 */
const OPENAI_STT_MODEL = 'gpt-transcribe';

async function transcribeOpenAiCompatible(baseUrl: string, key: string, model: string, wav: Buffer, mode: 'auto' | 'he-IL' | 'en-US', timeoutMs = 30000): Promise<SttResult> {
  try {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'speech.wav');
    form.append('model', model);
    form.append('response_format', 'json');
    // gpt-transcribe takes no `language` field (it detects the language itself); other servers do
    if (mode !== 'auto' && model !== OPENAI_STT_MODEL) form.append('language', mode.slice(0, 2));
    const url = `${baseUrl.replace(/\/+$/, '').replace(/\/v1$/, '')}/v1/audio/transcriptions`;
    const res = await fetch(url, { method: 'POST', body: form, headers: key ? { Authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return { ok: false, error: `Speech recognition failed (HTTP ${res.status})` };
    const data = (await res.json()) as { text?: string; language?: string };
    const text = (data.text || '').trim();
    if (!text) return { ok: false, error: 'no-speech' };
    const lang = /[\u0590-\u05FF]/.test(text) || /^he/i.test(data.language || '') ? 'he-IL' : 'en-US';
    return { ok: true, text: normalizeAssistantName(text), lang, confidence: 1 };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Speech recognition for a piece of a meeting (up to ~30 s). Private by default: local Whisper,
 * then a speech server you run yourself. The audio goes to a cloud recognizer (Azure Speech, then
 * OpenAI) only when you allowed it for meetings. No name fixes and no voice.log line: a meeting is
 * not a question to Hollo.
 */
export async function transcribeMeetingAudio(state: HolloAppState, wav: Buffer, allowCloud: boolean, prior: '' | 'he' | 'en' = ''): Promise<SttResult & { engine?: string }> {
  const t0 = Date.now();
  const res = await transcribeMeetingAudioInner(state, wav, allowCloud, prior);
  if (res.engine) noteSpeechHeard(wav, res.engine, Date.now() - t0, res.ok || res.error === 'no-speech', res.ok || res.error === 'no-speech' ? undefined : res.error, 'meetings');
  return res;
}

async function transcribeMeetingAudioInner(state: HolloAppState, wav: Buffer, allowCloud: boolean, prior: '' | 'he' | 'en' = ''): Promise<SttResult & { engine?: string }> {
  const mode = state.voice.sttLang || 'auto';
  const tried: string[] = [];
  const local = await transcribeOnComputer(wav, mode, prior, 90000);
  if (local.ok) return local.text ? { ok: true, text: local.text, lang: local.lang, confidence: 1, engine: 'local Whisper' } : { ok: false, error: 'no-speech', engine: 'local Whisper' };
  tried.push(`local Whisper: ${local.error}`);
  const server = state.voice.sttServerUrl?.trim();
  if (server) {
    const res = await transcribeOpenAiCompatible(server, '', state.voice.sttServerModel?.trim() || 'whisper-1', wav, mode, 120000);
    if (res.ok || res.error === 'no-speech') return { ...res, engine: 'your speech server' };
    tried.push(`your speech server: ${res.error}`);
  }
  if (allowCloud) {
    if (state.credentials.azureSpeechKey && state.credentials.azureSpeechRegion) {
      try {
        const res = await transcribeAzure(state, wav);
        if (res.ok || res.error === 'no-speech') return { ...res, engine: 'Azure Speech' };
        tried.push(`Azure: ${res.error}`);
      } catch (err) {
        tried.push(`Azure: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    const openaiKey = state.credentials.openaiApiKey?.trim();
    if (openaiKey) {
      const res = await transcribeOpenAiCompatible('https://api.openai.com', openaiKey, OPENAI_STT_MODEL, wav, mode, 120000);
      if (res.ok || res.error === 'no-speech') return { ...res, engine: 'OpenAI' };
      tried.push(`OpenAI: ${res.error}`);
    }
  }
  return {
    ok: false,
    error: `No speech recognition for meetings. ${tried.join('; ')}.${allowCloud ? '' : ' Download local Whisper or add your own speech server in Settings → Voice, or allow cloud recognition for meetings.'}`,
  };
}
