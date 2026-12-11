import crypto from 'crypto';
import { recordUsage } from '../engine/usageLog';
import { execCli, executableNames, findExecutable } from '../platform';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { app } from 'electron';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { HolloAppState, SpeechLang, TtsProviderId, TtsResult } from '../types';
import { detectSpeechLang } from '../engine/persona';
import { speakableTimes } from '../engine/speakTimes';
import { elevenBase, pcmToWav, toneInstruction, voiceStudioBase } from './ttsFormats';
import { characterVoice, kokoroInstalled, synthKokoro, warmUpKokoro } from './kokoro';

const execFileAsync = promisify(execFile);

type ConcreteProvider = Exclude<TtsProviderId, 'auto' | 'system'>;

interface SynthOptions {
  lang?: SpeechLang;
  provider?: ConcreteProvider;
  /** Cache the audio on disk (used for short, repeated phrases). */
  cache?: boolean;
}

const MP3 = 'audio/mpeg';

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function prosody(state: HolloAppState): { rate: string; pitch: string } {
  const rate = Math.round(((state.voice.rate || 1) - 1) * 100);
  const pitch = Math.round(((state.voice.pitch || 1) - 1) * 50);
  return { rate: `${rate >= 0 ? '+' : ''}${rate}%`, pitch: `${pitch >= 0 ? '+' : ''}${pitch}%` };
}

function azureVoice(state: HolloAppState, lang: SpeechLang): string {
  return lang === 'he' ? state.voice.voiceHe || 'he-IL-AvriNeural' : state.voice.voiceEn || 'en-GB-RyanNeural';
}

function localeOf(voice: string): string {
  return voice.split('-').slice(0, 2).join('-');
}

// ---------- Disk cache ----------

function cacheDir(): string {
  const dir = path.join(app.getPath('userData'), 'tts-cache');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function cacheKey(parts: string[]): string {
  return crypto.createHash('sha1').update(parts.join('|')).digest('hex');
}

function readCache(key: string): Buffer | null {
  const file = path.join(cacheDir(), `${key}.mp3`);
  try {
    return fs.existsSync(file) ? fs.readFileSync(file) : null;
  } catch {
    return null;
  }
}

function writeCache(key: string, audio: Buffer): void {
  try {
    fs.writeFileSync(path.join(cacheDir(), `${key}.mp3`), audio);
  } catch {
    // cache is best-effort
  }
}

// ---------- Azure Speech (official REST API, F0 free tier) ----------

async function synthAzure(state: HolloAppState, text: string, lang: SpeechLang): Promise<{ audio: Buffer; voice: string }> {
  const key = state.credentials.azureSpeechKey?.trim();
  const region = state.credentials.azureSpeechRegion?.trim();
  if (!key || !region) throw new Error('Azure Speech key/region not configured');
  const voice = azureVoice(state, lang);
  const { rate, pitch } = prosody(state);
  const ssml =
    `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="${localeOf(voice)}">` +
    `<voice name="${voice}"><prosody rate="${rate}" pitch="${pitch}">${escapeXml(text)}</prosody></voice></speak>`;
  const res = await fetch(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: 'POST',
    headers: {
      'Ocp-Apim-Subscription-Key': key,
      'Content-Type': 'application/ssml+xml',
      'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
      'User-Agent': 'Hollo-Assistant',
    },
    body: ssml,
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Azure Speech HTTP ${res.status}${body ? `: ${body.slice(0, 120)}` : ''}`);
  }
  return { audio: Buffer.from(await res.arrayBuffer()), voice };
}

// ---------- Edge neural voices (free, no key; unofficial endpoint) ----------

const edgeClients = new Map<string, Promise<MsEdgeTTS>>();

function getEdgeClient(voice: string): Promise<MsEdgeTTS> {
  let client = edgeClients.get(voice);
  if (!client) {
    client = (async () => {
      const tts = new MsEdgeTTS({ synthesisTimeoutMs: 15000 });
      await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
      return tts;
    })();
    edgeClients.set(voice, client);
    client.catch(() => edgeClients.delete(voice));
  }
  return client;
}

async function edgeOnce(voice: string, text: string, rate: string, pitch: string): Promise<Buffer> {
  const tts = await getEdgeClient(voice);
  const { audioStream } = tts.toStream(escapeXml(text), { rate, pitch });
  const chunks: Buffer[] = [];
  await new Promise<void>((resolve, reject) => {
    audioStream.on('data', (c: Buffer) => chunks.push(c));
    audioStream.on('end', () => resolve());
    audioStream.on('error', reject);
  });
  const audio = Buffer.concat(chunks);
  if (audio.length === 0) throw new Error('Edge TTS returned no audio');
  return audio;
}

async function synthEdge(state: HolloAppState, text: string, lang: SpeechLang): Promise<{ audio: Buffer; voice: string }> {
  const voice = azureVoice(state, lang);
  const { rate, pitch } = prosody(state);
  try {
    return { audio: await edgeOnce(voice, text, rate, pitch), voice };
  } catch {
    // The socket may have gone stale — drop the client and retry once on a fresh connection
    const stale = edgeClients.get(voice);
    edgeClients.delete(voice);
    stale?.then((c) => c.close()).catch(() => undefined);
    return { audio: await edgeOnce(voice, text, rate, pitch), voice };
  }
}

/** Open the Edge voice connections in the background so the first reply speaks without delay. */
export function warmUpTts(state: HolloAppState): void {
  if (resolveTtsProvider(state, 'en') === 'kokoro') warmUpKokoro();
  const voices = [
    ...(resolveTtsProvider(state, 'he') === 'edge' ? [state.voice.voiceHe || 'he-IL-AvriNeural'] : []),
    ...(resolveTtsProvider(state, 'en') === 'edge' ? [state.voice.voiceEn || 'en-GB-RyanNeural'] : []),
  ];
  for (const voice of voices) getEdgeClient(voice).catch(() => undefined);
}

// ---------- ElevenLabs (premium; used for cached signature phrases) ----------

async function synthEleven(state: HolloAppState, text: string): Promise<{ audio: Buffer; voice: string }> {
  const key = state.credentials.elevenLabsApiKey?.trim();
  if (!key) throw new Error('ElevenLabs API key not configured');
  const voiceId = state.voice.elevenVoiceId || 'onwK4e9ZLuTAKqWW03F9';
  const res = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`,
    {
      method: 'POST',
      headers: { 'xi-api-key': key, 'Content-Type': 'application/json', Accept: MP3 },
      body: JSON.stringify({ text, model_id: state.voice.elevenModelId || 'eleven_v3' }),
      signal: AbortSignal.timeout(20000),
    }
  );
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`ElevenLabs HTTP ${res.status}${body ? `: ${body.slice(0, 120)}` : ''}`);
  }
  return { audio: Buffer.from(await res.arrayBuffer()), voice: `elevenlabs:${voiceId}` };
}

// ---------- OpenAI (gpt-4o-mini-tts: steerable tone) ----------

async function synthOpenAI(state: HolloAppState, text: string, lang: SpeechLang): Promise<{ audio: Buffer; voice: string; mime?: string }> {
  const key = state.credentials.openaiApiKey?.trim();
  if (!key) throw new Error('OpenAI API key not configured');
  const voice = state.voice.openaiTtsVoice || 'coral';
  const model = state.voice.openaiTtsModel || 'gpt-4o-mini-tts';
  const res = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, voice, input: text, response_format: 'mp3', ...(/^tts-1/.test(model) ? {} : { instructions: toneInstruction(lang) }) }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`OpenAI HTTP ${res.status}${body ? `: ${body.slice(0, 120)}` : ''}`);
  }
  return { audio: Buffer.from(await res.arrayBuffer()), voice: `openai:${model}:${voice}` };
}

// ---------- Google Gemini TTS (returns 24 kHz PCM, wrapped as WAV) ----------

const GEMINI_TTS_MODELS = ['gemini-3.1-flash-tts-preview', 'gemini-2.5-flash-preview-tts'];

async function synthGemini(state: HolloAppState, text: string, lang: SpeechLang): Promise<{ audio: Buffer; voice: string; mime?: string }> {
  const key = state.credentials.geminiApiKey?.trim();
  if (!key) throw new Error('Gemini API key not configured');
  const voice = state.voice.geminiTtsVoice || 'Kore';
  const models = state.voice.geminiTtsModel ? [state.voice.geminiTtsModel] : GEMINI_TTS_MODELS;
  let last = '';
  for (const model of models) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: `${toneInstruction(lang)}\n\n${text}` }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
        },
      }),
      signal: AbortSignal.timeout(30000),
    });
    if (res.status === 404) {
      last = `Gemini model ${model} not found`;
      continue;
    }
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Gemini HTTP ${res.status}${body ? `: ${body.slice(0, 120)}` : ''}`);
    }
    const data = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }> } }> };
    const part = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
    if (!part?.data) throw new Error('Gemini returned no audio');
    const rate = Number(part.mimeType?.match(/rate=(\d+)/)?.[1]) || 24000;
    return { audio: pcmToWav(Buffer.from(part.data, 'base64'), rate), voice: `gemini:${model}:${voice}`, mime: 'audio/wav' };
  }
  throw new Error(last || 'Gemini TTS unavailable');
}

// ---------- VoiceStudio or any local ElevenLabs-compatible server ----------

async function synthVoiceStudio(state: HolloAppState, text: string, lang: SpeechLang): Promise<{ audio: Buffer; voice: string; mime?: string }> {
  const base = voiceStudioBase(state.voice.voiceStudioUrl);
  if (!/^https?:\/\/[^\s]+$/i.test(base)) throw new Error('VoiceStudio: the address must start with http:// or https://');
  // A profile id or name from VoiceStudio's Voices; "default" is the engine's own voice
  const voiceId = state.voice.voiceStudioVoiceId?.trim() || 'default';
  const key = state.credentials.voiceStudioApiKey?.trim();
  // OpenAI-compatible endpoint. The first request after VoiceStudio starts loads the model (~40 s)
  const res = await fetch(`${base}/v1/audio/speech`, {
    method: 'POST',
    headers: { ...(key ? { Authorization: `Bearer ${key}` } : {}), 'Content-Type': 'application/json', Accept: MP3 },
    body: JSON.stringify({ model: 'omnivoice', input: text, voice: voiceId, response_format: 'mp3', language: lang }),
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`VoiceStudio HTTP ${res.status}${body ? `: ${body.slice(0, 120)}` : ''}`);
  }
  const audio = Buffer.from(await res.arrayBuffer());
  const mime = (res.headers.get('content-type') || '').includes('wav') ? 'audio/wav' : undefined;
  return { audio, voice: `voicestudio:${voiceId}`, mime };
}

// ---------- Public API ----------

/** The engine for a reply in `lang`. Auto: Kokoro for English once it's downloaded (free, offline), else Azure, else Edge. */
export function resolveTtsProvider(state: HolloAppState, lang?: SpeechLang): Exclude<TtsProviderId, 'auto'> {
  // OpenAI shuts its speech voices down on 6 January 2027: whoever chose them gets Auto
  const chosen = state.voice.ttsProvider === 'openai' ? 'auto' : state.voice.ttsProvider || 'auto';
  // Kokoro has no Hebrew: Hebrew replies go to the cloud voices even when Kokoro is chosen
  if (chosen === 'kokoro' && lang === 'he') return resolveTtsProvider({ ...state, voice: { ...state.voice, ttsProvider: 'auto' } }, lang);
  if (chosen !== 'auto') return chosen;
  if (lang !== 'he' && kokoroInstalled()) return 'kokoro';
  if (state.credentials.azureSpeechKey && state.credentials.azureSpeechRegion) return 'azure';
  return 'edge';
}

function kokoroOptions(state: HolloAppState) {
  return {
    preset: state.appearance?.companion?.preset,
    voiceOverride: state.voice.kokoroVoice || undefined,
    rate: state.voice.rate,
    pitch: state.voice.pitch,
  };
}

export async function runProvider(state: HolloAppState, provider: ConcreteProvider, text: string, lang: SpeechLang): Promise<{ audio: Buffer; voice: string; mime?: string }> {
  if (provider === 'kokoro') {
    if (lang === 'he') throw new Error('Kokoro has no Hebrew voice');
    return synthKokoro(text, kokoroOptions(state));
  }
  if (provider === 'azure') return synthAzure(state, text, lang);
  if (provider === 'elevenlabs') return synthEleven(state, text);
  if (provider === 'openai') return synthOpenAI(state, text, lang);
  if (provider === 'gemini') return synthGemini(state, text, lang);
  if (provider === 'voicestudio') return synthVoiceStudio(state, text, lang);
  return synthEdge(state, text, lang);
}

/**
 * Synthesize speech as MP3. Tries the chosen provider, then falls back to Azure (if configured)
 * and Edge. Returns ok:false only when every engine failed — the renderer then uses the
 * built-in macOS voice as a last resort.
 */
export async function synthesizeSpeech(state: HolloAppState, rawText: string, opts: SynthOptions = {}): Promise<TtsResult> {
  const written = rawText.trim().slice(0, 1500);
  const lang = opts.lang || detectSpeechLang(written);
  // "20:00" is said "eight in the evening", not read digit by digit
  const text = speakableTimes(written, lang);
  if (!text) return { ok: false, lang, error: 'Nothing to say' };

  const preferred = opts.provider === 'kokoro' && lang === 'he' ? resolveTtsProvider(state, lang) : opts.provider || resolveTtsProvider(state, lang);
  if (preferred === 'system') return { ok: false, lang, provider: 'system', error: 'System voice selected' };

  const chain: ConcreteProvider[] = [preferred];
  if (state.credentials.azureSpeechKey && state.credentials.azureSpeechRegion) chain.push('azure');
  chain.push('edge');
  const uniqueChain = Array.from(new Set(chain));

  const voiceIdOf = (provider: ConcreteProvider) =>
    provider === 'kokoro'
      ? (() => {
          const v = characterVoice(state.appearance?.companion?.preset, state.voice.kokoroVoice || undefined);
          return `${v.voice}+${v.lift}`;
        })()
      : provider === 'elevenlabs'
      ? `${state.voice.elevenVoiceId}:${state.voice.elevenModelId}`
      : provider === 'openai'
      ? `${state.voice.openaiTtsModel || ''}:${state.voice.openaiTtsVoice || ''}`
      : provider === 'gemini'
      ? `${state.voice.geminiTtsModel || ''}:${state.voice.geminiTtsVoice || ''}`
      : provider === 'voicestudio'
      ? `${state.voice.voiceStudioUrl || ''}:${state.voice.voiceStudioVoiceId || ''}`
      : azureVoice(state, lang);
  const keyOf = (provider: ConcreteProvider) =>
    cacheKey([provider, voiceIdOf(provider), String(state.voice.rate), String(state.voice.pitch), text]);

  // Short phrases: any engine's cached copy beats a network call. (Before, a failing first choice —
  // e.g. ElevenLabs out of quota — was called every time, and the greeting gave up waiting.)
  if (opts.cache) {
    for (const provider of uniqueChain) {
      const hit = readCache(keyOf(provider));
      if (hit) return { ok: true, audio: new Uint8Array(hit), mime: provider === 'kokoro' || isWav(hit) ? 'audio/wav' : MP3, lang, provider, voice: voiceIdOf(provider), cached: true };
    }
  }

  const errors: string[] = [];
  for (const provider of uniqueChain) {
    const cooling = providerCooldown.get(provider);
    if (cooling && cooling.until > Date.now() && provider !== uniqueChain[uniqueChain.length - 1]) {
      errors.push(`${provider}: skipped (${cooling.reason})`);
      continue;
    }
    try {
      const t0 = Date.now();
      const { audio, voice, mime } = await runProvider(state, provider, text, lang);
      if (audio.length === 0) throw new Error('returned no audio');
      // usage log: which voice engine and how many characters, never the words
      recordUsage({ at: Date.now(), provider, model: voice || provider, kind: 'tts', feature: 'tts', tokensIn: 0, tokensOut: 0, latencyMs: Date.now() - t0, ok: true, chars: text.length,
        viaPlan: provider === 'elevenlabs' || undefined });
      providerCooldown.delete(provider);
      if (opts.cache) writeCache(keyOf(provider), audio);
      return { ok: true, audio: new Uint8Array(audio), mime: mime || MP3, lang, provider, voice };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      errors.push(`${provider}: ${message}`);
      // Bad key / out of quota / rate-limited won't fix itself in seconds: skip it for a while so
      // every sentence doesn't wait on it before falling back
      if (/HTTP (401|402|403|429)\b/.test(message)) providerCooldown.set(provider, { until: Date.now() + 10 * 60_000, reason: message.slice(0, 80) });
    }
  }
  console.warn('[Hollo voice] every TTS engine failed:', errors.join(' · '));
  return { ok: false, lang, error: errors.join(' · ') };
}

function isWav(buf: Buffer): boolean {
  return buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE';
}

/** Engines that just failed with an auth/quota error, skipped until the time given. */
const providerCooldown = new Map<ConcreteProvider, { until: number; reason: string }>();

export async function testTtsProvider(state: HolloAppState, provider: Exclude<TtsProviderId, 'auto'>) {
  if (provider === 'system') return { ok: true, detail: 'The system’s built-in voice (offline fallback)' };
  if (provider === 'kokoro') {
    try {
      const started = Date.now();
      const en = await runProvider(state, provider, 'Hollo voice check.', 'en');
      return { ok: true, detail: `Kokoro OK · ${en.voice} · ${Date.now() - started} ms (English only: Hebrew uses Azure or Edge)` };
    } catch (err) {
      return { ok: false, detail: err instanceof Error ? err.message : String(err) };
    }
  }
  try {
    // Both languages: a wrong Hebrew voice name used to pass a test that only spoke English
    const started = Date.now();
    const en = await runProvider(state, provider, 'Hollo voice check.', 'en');
    const he = await runProvider(state, provider, 'בדיקת קול.', 'he');
    providerCooldown.delete(provider);
    return { ok: true, detail: `${provider} OK · ${en.voice} + ${he.voice} · ${Date.now() - started} ms` };
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message : String(err) };
  }
}

// ---------- Azure CLI bridge: fetch the Speech key without copy-pasting it ----------

const AZ_CANDIDATES = [
  path.join(os.homedir(), '.local', 'bin', 'az'),
  path.join(os.homedir(), '.azure-cli-venv', 'bin', 'az'),
  '/opt/homebrew/bin/az',
  '/usr/local/bin/az',
];

function findAz(): string | null {
  return findExecutable('az', AZ_CANDIDATES.flatMap((p) => executableNames(p)));
}

async function az(args: string[]): Promise<string> {
  const bin = findAz();
  if (!bin) throw new Error('Azure CLI not found — install it and run `az login`');
  const { stdout } = await execCli(bin, [...args, '-o', 'json', '--only-show-errors'], {
    timeout: 45000,
    env: { ...process.env, PYTHONWARNINGS: 'ignore' },
  });
  return stdout;
}

/**
 * Finds an Azure "SpeechServices" resource in the signed-in subscription (or the one named in
 * settings) and reads its key + region through the Azure CLI.
 */
export async function connectAzureSpeechViaCli(state: HolloAppState): Promise<{
  ok: boolean;
  detail: string;
  key?: string;
  region?: string;
  resource?: string;
  resourceGroup?: string;
}> {
  try {
    const accounts = JSON.parse(await az(['cognitiveservices', 'account', 'list'])) as Array<{
      name: string;
      kind: string;
      location: string;
      resourceGroup: string;
      sku?: { name?: string };
    }>;
    const speech = accounts.filter((a) => /speech/i.test(a.kind) || a.kind === 'CognitiveServices' || a.kind === 'AIServices');
    const wanted = state.credentials.azureSpeechResource?.trim();
    const target = (wanted && speech.find((a) => a.name === wanted)) || speech.find((a) => a.kind === 'SpeechServices') || speech[0];
    if (!target) {
      return { ok: false, detail: 'No Azure Speech resource found in this subscription. Create one (Free F0 tier) first.' };
    }
    const keys = JSON.parse(
      await az(['cognitiveservices', 'account', 'keys', 'list', '--name', target.name, '--resource-group', target.resourceGroup])
    ) as { key1?: string };
    if (!keys.key1) return { ok: false, detail: `Could not read keys for ${target.name}` };
    return {
      ok: true,
      detail: `Connected to ${target.name} (${target.location}, ${target.sku?.name || 'unknown tier'})`,
      key: keys.key1,
      region: target.location,
      resource: target.name,
      resourceGroup: target.resourceGroup,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/az login|not logged in|Please run/i.test(msg)) {
      return { ok: false, detail: 'Azure CLI is not signed in — run `az login` in a terminal, then try again.' };
    }
    return { ok: false, detail: msg.slice(0, 200) };
  }
}

/**
 * A private reply (about your WhatsApp/Telegram messages) spoken by this Mac's own voice, as a WAV the
 * window or the phone can play. Nothing leaves the computer. Hebrew uses Carmit when it's installed;
 * other languages the Mac's default voice. Null off the Mac or when `say` fails.
 */
export async function synthMacVoice(rawText: string, lang?: SpeechLang): Promise<TtsResult | null> {
  if (process.platform !== 'darwin') return null;
  const l = lang || detectSpeechLang(rawText);
  const text = speakableTimes(rawText.trim().slice(0, 1500), l);
  if (!text) return null;
  const out = path.join(os.tmpdir(), `hollo-say-${crypto.randomBytes(6).toString('hex')}.wav`);
  const run = (args: string[]) => new Promise<void>((resolve, reject) => {
    const p = execFile('/usr/bin/say', [...args, '-o', out, '--file-format=WAVE', '--data-format=LEI16@22050', '-f', '-'], { timeout: 30_000 }, (err) => (err ? reject(err) : resolve()));
    p.stdin?.end(text);
  });
  try {
    try {
      await run(l === 'he' ? ['-v', 'Carmit'] : []);
    } catch {
      if (l !== 'he') throw new Error('say failed');
      await run([]);
    }
    const audio = await fs.promises.readFile(out);
    return audio.length > 44 ? { ok: true, audio: new Uint8Array(audio), mime: 'audio/wav', lang: l, provider: 'system', voice: l === 'he' ? 'Carmit' : 'Mac default' } : null;
  } catch {
    return null;
  } finally {
    fs.promises.unlink(out).catch(() => undefined);
  }
}
