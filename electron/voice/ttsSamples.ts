/**
 * Voice comparison: the same neutral sentences spoken by every engine that is set up, saved as
 * files to listen to side by side. Run only when Orion starts with ORION_TTS_SAMPLES_DIR set
 * (a developer check); the API keys stay inside the app and are never written anywhere.
 */
import fs from 'fs';
import path from 'path';
import { HolloAppState, SpeechLang, TtsProviderId } from '../types';
import { runProvider } from './tts';
import { voiceStudioBase } from './ttsFormats';

const SENTENCES: Array<{ id: string; lang: SpeechLang; text: string }> = [
  { id: 'he1', lang: 'he', text: 'שלום! מחר צפוי יום שמשי ונעים, עם טמפרטורות של עשרים ושתיים מעלות.' },
  { id: 'he2', lang: 'he', text: 'קבעתי לך תזכורת לשש בערב. רוצה שאוסיף גם משהו לרשימת הקניות?' },
  { id: 'en1', lang: 'en', text: 'Hey! Tomorrow looks sunny and mild, around twenty-two degrees. Want me to set a reminder for the morning?' },
];

type Provider = Exclude<TtsProviderId, 'auto' | 'system'>;
interface Variant {
  name: string;
  provider: Provider;
  voice: Partial<HolloAppState['voice']>;
  needs?: () => string | null;
}

async function voiceStudioFirstVoice(state: HolloAppState): Promise<string | null> {
  if (state.voice.voiceStudioVoiceId) return state.voice.voiceStudioVoiceId;
  try {
    const res = await fetch(`${voiceStudioBase(state.voice.voiceStudioUrl)}/health`, { signal: AbortSignal.timeout(3000) });
    return res.ok ? 'default' : null;
  } catch {
    return null;
  }
}

export async function writeTtsSamples(state: HolloAppState, dir: string): Promise<string[]> {
  fs.mkdirSync(dir, { recursive: true });
  const c = state.credentials;
  const vsVoice = await voiceStudioFirstVoice(state);
  const variants: Variant[] = [
    { name: 'azure-avri', provider: 'azure', voice: { voiceHe: 'he-IL-AvriNeural', voiceEn: 'en-US-AndrewMultilingualNeural' }, needs: () => (c.azureSpeechKey && c.azureSpeechRegion ? null : 'no Azure key') },
    { name: 'azure-hila', provider: 'azure', voice: { voiceHe: 'he-IL-HilaNeural', voiceEn: 'en-US-AvaMultilingualNeural' }, needs: () => (c.azureSpeechKey && c.azureSpeechRegion ? null : 'no Azure key') },
    { name: 'edge-avri', provider: 'edge', voice: { voiceHe: 'he-IL-AvriNeural', voiceEn: 'en-US-AndrewMultilingualNeural' } },
    { name: 'edge-hila', provider: 'edge', voice: { voiceHe: 'he-IL-HilaNeural', voiceEn: 'en-US-AvaMultilingualNeural' } },
    { name: 'elevenlabs', provider: 'elevenlabs', voice: {}, needs: () => (c.elevenLabsApiKey ? null : 'no ElevenLabs key') },
    { name: 'openai-coral', provider: 'openai', voice: { openaiTtsVoice: 'coral' }, needs: () => (c.openaiApiKey ? null : 'no OpenAI key') },
    { name: 'openai-ash', provider: 'openai', voice: { openaiTtsVoice: 'ash' }, needs: () => (c.openaiApiKey ? null : 'no OpenAI key') },
    { name: 'gemini-kore', provider: 'gemini', voice: { geminiTtsVoice: 'Kore' }, needs: () => (c.geminiApiKey ? null : 'no Gemini key') },
    { name: 'gemini-puck', provider: 'gemini', voice: { geminiTtsVoice: 'Puck' }, needs: () => (c.geminiApiKey ? null : 'no Gemini key') },
    { name: 'voicestudio', provider: 'voicestudio', voice: { voiceStudioVoiceId: vsVoice || '' }, needs: () => (vsVoice ? null : 'VoiceStudio not running on this computer') },
  ];
  const report: string[] = [];
  for (const v of variants) {
    const missing = v.needs?.();
    if (missing) {
      report.push(`${v.name}: skipped (${missing})`);
      continue;
    }
    const s: HolloAppState = { ...state, voice: { ...state.voice, rate: 1, pitch: 1, ...v.voice } };
    for (const line of SENTENCES) {
      const started = Date.now();
      try {
        const { audio, voice, mime } = await runProvider(s, v.provider, line.text, line.lang);
        const ext = mime === 'audio/wav' ? 'wav' : 'mp3';
        const file = `${v.name}-${line.id}.${ext}`;
        fs.writeFileSync(path.join(dir, file), audio);
        report.push(`${file}: ${voice} · ${Date.now() - started} ms to the whole clip`);
      } catch (err) {
        report.push(`${v.name}-${line.id}: failed (${(err instanceof Error ? err.message : String(err)).slice(0, 120)})`);
      }
    }
  }
  const index = ['Voice comparison — the same neutral sentences per engine', '', ...SENTENCES.map((l) => `${l.id}: ${l.text}`), '', ...report, ''].join('\n');
  fs.writeFileSync(path.join(dir, 'INDEX.txt'), index);
  return report;
}
