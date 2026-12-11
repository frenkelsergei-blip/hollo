/**
 * First-run setup:
 * a single centred card with step bars, an eyebrow, a serif headline and one decision per step.
 * Every step writes a real setting through the bridge, pre-filled from the current state so an
 * existing user can simply click through. The last step marks setup as done.
 */
import { SetupConnections } from './SetupConnections';
import { CompanionNameTag } from '../avatar/companion/CompanionNameTag';
import { HolidayChooser } from './CalendarView';
import { cleanCalendarState } from '../../../electron/engine/calendar';
import { FeaturePicker } from '../settings/FeaturePicker';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BellRing,
  Cloud,
  Cpu,
  Mic,
  Moon,
  Power,
  Scale,
  Send,
  ShieldCheck,
  Sparkles,
  Sun,
  Volume2,
  MessageCircle,
  Check,
  ArrowRight,
} from 'lucide-react';
import type {
  CompanionLook,
  OrbStatus,
  HolloAppState,
  RoutingPolicy,
  SpeechLang,
  VoiceSettings,
} from '../../types/hollo';
import { Character } from '../Character';
import { CompanionPicker } from '../settings/CompanionPicker';
import { HolloMark } from '../HolloMark';
import { paletteStyle } from '../companion/palettes';
import { DEFAULT_COMPANION } from '../avatar/companion/looks';
import { normalizeAppearance, resolveMode } from '../../utils/themeColors';
import { AssistantNameContext, assistantNameOf } from '../../utils/assistantName';
import { useI18n, type UiLang } from '../../i18n';
import { useWakeWord } from '../../hooks/useWakeWord';
import { playEarcon } from '../../hooks/useVoice';

const IC = { size: 18, strokeWidth: 1.6 } as const;

/** A few names that are pleasant to say in English and in Hebrew. */
const NAME_SUGGESTIONS = ['Hollo', 'Nova', 'Atlas', 'Juno', 'Lumi'];

const HE_VOICES = [
  { id: 'he-IL-AvriNeural', label: 'Avri · male, calm' },
  { id: 'he-IL-HilaNeural', label: 'Hila · female, warm' },
];
const EN_VOICES = [
  { id: 'en-GB-RyanNeural', label: 'Ryan · British male' },
  { id: 'en-GB-ThomasNeural', label: 'Thomas · British male, deeper' },
  { id: 'en-GB-SoniaNeural', label: 'Sonia · British female' },
  { id: 'en-GB-LibbyNeural', label: 'Libby · British female, bright' },
  { id: 'en-US-AndrewNeural', label: 'Andrew · American male, warm' },
  { id: 'en-US-BrianNeural', label: 'Brian · American male, casual' },
  { id: 'en-US-AvaNeural', label: 'Ava · American female' },
  { id: 'en-US-EmmaNeural', label: 'Emma · American female, cheerful' },
];
const LANGS: Array<{ id: VoiceSettings['sttLang']; label: string }> = [
  { id: 'auto', label: 'Auto (English + Hebrew)' },
  { id: 'en-US', label: 'English' },
  { id: 'he-IL', label: 'עברית · Hebrew' },
];

const POLICIES: Array<{ id: RoutingPolicy | 'cloud_only'; title: string; detail: string; icon: React.ReactNode; tone: string }> = [
  { id: 'balanced', title: 'Balanced', detail: 'Local for quick or private things, cloud models for deep work.', icon: <Scale {...IC} />, tone: 'rose' },
  { id: 'local_first', title: 'Local first', detail: 'Try the models on this computer first; the cloud only as a fallback.', icon: <Cpu {...IC} />, tone: 'sand' },
  { id: 'privacy_strict', title: 'Local only', detail: 'Use text models running on this computer.', icon: <ShieldCheck {...IC} />, tone: 'sage' },
  { id: 'cloud_only', title: 'Cloud only', detail: 'Use configured cloud text models.', icon: <Cloud {...IC} />, tone: 'lilac' },
  { id: 'frontier_max', title: 'Best quality', detail: 'Prefer the strongest cloud models for the most accurate answers.', icon: <Cloud {...IC} />, tone: 'lilac' },
];

type StepKey = 'welcome' | 'you' | 'name' | 'character' | 'apps' | 'holidays' | 'connect' | 'features' | 'models' | 'voice' | 'wake' | 'ready';
/**
 * Six quick steps plus a live first brief: who you are, a model that works, calendar/services,
 * local apps & startup, voice, and your first real morning brief so Day 1 shows immediate value.
 * Holidays, character look and "Hey Hollo" can be customized later in Calendar and Settings.
 */
const STEPS: StepKey[] = ['welcome', 'you', 'models', 'connect', 'apps', 'voice', 'ready'];
const IS_REMOTE = typeof window !== 'undefined' && Boolean((window as { __ORION_REMOTE__?: boolean }).__ORION_REMOTE__);

/** Cloud keys you can paste here; OpenRouter first, since it has free models */
const KEY_PROVIDERS = [
  { field: 'openrouterApiKey', label: 'OpenRouter (free models available)', placeholder: 'sk-or-v1-…', url: 'https://openrouter.ai/keys' },
  { field: 'anthropicApiKey', label: 'Anthropic (Claude)', placeholder: 'sk-ant-…', url: 'https://console.anthropic.com/settings/keys' },
  { field: 'openaiApiKey', label: 'OpenAI', placeholder: 'sk-…', url: 'https://platform.openai.com/api-keys' },
  { field: 'geminiApiKey', label: 'Google Gemini', placeholder: 'AIza…', url: 'https://aistudio.google.com/apikey' },
] as const;
type KeyField = (typeof KEY_PROVIDERS)[number]['field'];

/**
 * Connect a model and check it with a real question. Hollo is no use until something answers, so this
 * step says plainly whether it works, and how to fix it if not.
 */
/** Is LM Studio or Ollama on this computer, and does it have a model? Says what to do if not. */
const LocalModelFinder: React.FC = () => {
  const { t } = useI18n();
  const bridge = typeof window !== 'undefined' ? window.hollo : undefined;
  const [found, setFound] = useState<{ app: string; ready: boolean } | null | 'checking'>('checking');
  const check = React.useCallback(async () => {
    setFound('checking');
    const health = await bridge?.getProviderHealth?.(true).catch(() => undefined);
    const apps = ([['LM Studio', health?.lmstudio], ['Ollama', health?.ollama]] as const)
      .filter(([, h]) => h?.status === 'online' || h?.status === 'degraded')
      .map(([app, h]) => ({ app, ready: Boolean(h?.discoveredModels?.length) }));
    setFound(apps.find((a) => a.ready) ?? apps[0] ?? null);
  }, [bridge]);
  useEffect(() => void check(), [check]);

  if (found === 'checking') return <p className="ob-note" role="status">{t('Looking for a model on this computer…')}</p>;
  if (found?.ready) return <p className="ob-note ob-note--ok" role="status"><Check size={13} strokeWidth={2.4} /> {t('Found {app} on this computer. Press the test button below.', { app: found.app })}</p>;
  return (
    <div role="status">
      <p className="ob-note">
        {found
          ? t('{app} is running but has no model yet. Download one inside it, then check again.', { app: found.app })
          : t('The easiest free and private way: install LM Studio, download a model in it, then check again.')}
      </p>
      <p className="ob-note">
        <a href="https://lmstudio.ai" target="_blank" rel="noreferrer">{t('Get LM Studio')}</a>
        {' · '}
        <a href="https://ollama.com" target="_blank" rel="noreferrer">{t('Get Ollama')}</a>
        {' · '}
        <button type="button" className="ob-btn ob-btn--ghost" onClick={() => void check()}>{t('Check again')}</button>
      </p>
    </div>
  );
};

const ModelCheck: React.FC<{ self: string; onWorks: (ok: boolean) => void }> = ({ self, onWorks }) => {
  const { t } = useI18n();
  const bridge = typeof window !== 'undefined' ? window.hollo : undefined;
  const [field, setField] = useState<KeyField>('openrouterApiKey');
  const [key, setKey] = useState('');
  const [phase, setPhase] = useState<'idle' | 'testing' | 'ok' | 'fail'>('idle');
  const [result, setResult] = useState('');
  const provider = KEY_PROVIDERS.find((p) => p.field === field)!;
  const test = async () => {
    if (!bridge) return;
    setPhase('testing');
    setResult('');
    try {
      if (key.trim()) {
        await bridge.updateCredentials({ [field]: key.trim() });
        await bridge.getProviderHealth?.(true).catch(() => undefined);
      }
      const res = await bridge.personaPreview('Say hello in one short sentence.');
      const works = Boolean(res?.model) && res.model !== 'No model available' && Boolean(res.text?.trim()) && !/no (local|cloud) model is available|no ai model is connected|didn.t answer in time/i.test(res.text);
      setPhase(works ? 'ok' : 'fail');
      setResult(works ? `${res.model}: “${res.text.trim().slice(0, 140)}”` : (res?.text || '').replace(/\*\*/g, '').split('\n').find((l) => l.trim()) || t('No model answered.'));
      onWorks(works);
    } catch (err) {
      setPhase('fail');
      setResult(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '') : t('No model answered.'));
      onWorks(false);
    }
  };
  return (
    <div className="ob-form ob-modelcheck">
      <label className="ob-field">
        <span>{t('Or use a cloud model')}</span>
        <select className="ob-select" value={field} onChange={(e) => setField(e.target.value as KeyField)} aria-label={t('Model provider')}>
          {KEY_PROVIDERS.map((p) => (
            <option key={p.field} value={p.field}>{t(p.label)}</option>
          ))}
        </select>
      </label>
      <label className="ob-field">
        <span>
          {t('Key')} · <a href={provider.url} target="_blank" rel="noreferrer">{t('get one')}</a>
        </span>
        <input type="password" dir="ltr" value={key} onChange={(e) => setKey(e.target.value)} placeholder={provider.placeholder} autoComplete="off" spellCheck={false} />
      </label>
      <div className="ob-field ob-field--wide">
        <button type="button" className="ob-btn ob-btn--ghost" onClick={() => void test()} disabled={phase === 'testing'}>
          {phase === 'testing' ? t('Asking…') : key.trim() ? t('Save and test') : t('Test that {name} can answer', { name: self })}
        </button>
        {phase === 'ok' && <p className="ob-note ob-note--ok" role="status"><Check size={13} strokeWidth={2.4} /> {t('It works.')} {result}</p>}
        {phase === 'fail' && <p className="ob-note ob-note--warn" role="alert">{t('Not yet:')} {result}</p>}
      </div>
    </div>
  );
};

const Toggle: React.FC<{ on: boolean; label: string; onChange: (v: boolean) => void; disabled?: boolean }> = ({ on, label, onChange, disabled }) => (
  <button type="button" className="ob-switch" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}>
    <span />
  </button>
);

const Row: React.FC<{ icon: React.ReactNode; tone: string; title: string; detail: React.ReactNode; children: React.ReactNode }> = ({ icon, tone, title, detail, children }) => (
  <div className="ob-row">
    <span className={`ob-glyph ob-glyph--${tone}`}>{icon}</span>
    <div className="ob-row__copy">
      <strong>{title}</strong>
      <span>{detail}</span>
    </div>
    <div className="ob-row__end">{children}</div>
  </div>
);

/** Setup's offer of the natural English voice (Kokoro), downloaded once and run on this computer. */
const LocalVoiceOffer: React.FC<{ self: string; voice: VoiceSettings; onReady: (justDownloaded: boolean) => void }> = ({ self, voice, onReady }) => {
  const { t } = useI18n();
  const bridge = window.hollo;
  const [state, setState] = useState<'unknown' | 'missing' | 'downloading' | 'ready'>('unknown');
  const [progress, setProgress] = useState(0);
  const [sizeMb, setSizeMb] = useState(0);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    let alive = true;
    void bridge?.localModelsStatus?.()
      .then((st) => {
        if (!alive || !st) return;
        setSizeMb(st.kokoro.sizeMb);
        setState(st.kokoro.installed ? 'ready' : 'missing');
        if (st.kokoro.installed) onReady(false);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [bridge]);

  useEffect(() => bridge?.onLocalModelProgress?.((st) => {
    if (st.id === 'kokoro' && st.progress !== undefined) setProgress(st.progress);
  }), [bridge]);

  const download = async () => {
    setProblem('');
    setState('downloading');
    const st = await bridge?.localModelDownload?.('kokoro').catch((err: unknown) => ({ installed: false, error: String(err) }));
    if (!st?.installed) {
      setState('missing');
      setProblem(`${t('The download didn’t finish. You can try again later in Settings → Voice.')}${st && 'error' in st && st.error ? ` (${st.error})` : ''}`);
      return;
    }
    // A voice picked by hand before would keep English off the new voice
    if (voice.ttsProvider === 'azure' || voice.ttsProvider === 'edge') await bridge?.updateVoice?.({ ttsProvider: 'auto' });
    setState('ready');
    onReady(true);
  };

  if (state === 'unknown' || !bridge?.localModelDownload) return null;
  return (
    <div className="ob-local-voice">
      <p className="ob-note ob-note--tight">
        {state === 'ready'
          ? t('{name}’s natural voice is on this computer. English replies use it; each character has its own.', { name: self })
          : state === 'downloading'
          ? t('Downloading the natural voice… {percent}%', { percent: Math.round(progress * 100) })
          : problem || t('Want a warmer, more natural English voice? It’s free and runs on this computer (a one-time {size} MB download).', { size: sizeMb || 330 })}
      </p>
      {state === 'missing' && (
        <button type="button" className="ob-btn" onClick={() => void download()}>
          {t('Get the natural voice')}
        </button>
      )}
    </div>
  );
};

/** Setup's "Hey <name>" step: turn the wake phrase on and check that it hears you, right here. */
export type WakePhase = 'off' | 'listening' | 'heard';

const WakeTest: React.FC<{ self: string; voice: VoiceSettings; onPhase?: (p: WakePhase) => void }> = ({ self, voice, onPhase }) => {
  const bridge = window.hollo;
  const phrase = voice.wakePhrase?.trim() || (/[a-z]/i.test(self) ? `Hey ${self}` : 'Hey Hollo');
  const [phase, setPhase] = useState<'idle' | 'downloading' | 'testing'>('idle');
  const [progress, setProgress] = useState(0);
  const [problem, setProblem] = useState('');
  const [heard, setHeard] = useState(0);
  const [waitedLong, setWaitedLong] = useState(false);
  const sensitivity = voice.wakeSensitivity || 'normal';

  const wake = useWakeWord({
    enabled: phase === 'testing' && Boolean(voice.wakeWord),
    busy: false,
    // A new round after each success, so it can be tried again
    configKey: `${self}|${voice.wakePhrase || ''}|${sensitivity}|${heard}`,
    onWake: (take) => {
      take();
      playEarcon('listen');
      setHeard((n) => n + 1);
    },
  });

  // Nothing heard for a while: offer the easier setting
  useEffect(() => {
    setWaitedLong(false);
    if (phase !== 'testing' || wake.state !== 'listening') return;
    const t = window.setTimeout(() => setWaitedLong(true), 12_000);
    return () => window.clearTimeout(t);
  }, [phase, wake.state, heard, sensitivity]);

  useEffect(() => bridge?.onLocalModelProgress?.((st) => {
    if (st.id === 'wakeword' && st.progress !== undefined) setProgress(st.progress);
  }), [bridge]);

  const start = async () => {
    if (!bridge?.updateVoice) return;
    setProblem('');
    await bridge.updateVoice({ wakeWord: true });
    const models = await bridge.localModelsStatus?.().catch(() => null);
    if (models && !models.wakeword.installed) {
      setPhase('downloading');
      const st = await bridge.localModelDownload?.('wakeword').catch((err: unknown) => ({ installed: false, error: String(err) }));
      if (!st?.installed) {
        setPhase('idle');
        setProblem(`The download didn’t finish${st && 'error' in st && st.error ? ` (${st.error})` : ''}. You can try again later in Settings → Voice.`);
        return;
      }
    }
    setPhase('testing');
  };

  // Tell setup what the test is doing, so the companion can listen along and cheer when it hears you
  const shownPhase: WakePhase = heard ? 'heard' : phase === 'testing' && wake.state === 'listening' ? 'listening' : 'off';
  useEffect(() => onPhase?.(shownPhase), [shownPhase, heard, onPhase]);

  if (!voice.wakeWord || phase === 'idle') {
    return (
      <div className="ob-voice">
        <span className="ob-glyph ob-glyph--rose ob-glyph--lg">
          <Mic size={22} strokeWidth={1.6} />
        </span>
        <div className="ob-voice__controls">
          <button type="button" className="ob-btn ob-btn--primary" onClick={() => void start()}>
            Turn on and try it
          </button>
          {voice.wakeWord && (
            <button type="button" className="ob-btn" onClick={() => void bridge?.updateVoice({ wakeWord: false })}>
              Turn off
            </button>
          )}
        </div>
        <p className="ob-note ob-note--tight">
          {problem ||
            `${self} listens only for “${phrase}”, on this computer, and keeps no recording. Your microphone stays on while ${self} is open. You can skip this and turn it on later in Settings → Voice.`}
        </p>
      </div>
    );
  }

  const listening = phase === 'testing' && wake.state === 'listening';
  return (
    <div className="ob-voice">
      <span className="ob-glyph ob-glyph--rose ob-glyph--lg">
        <Mic size={22} strokeWidth={1.6} />
      </span>
      <span className="ob-status" data-tone={heard ? 'speaking' : listening ? 'listening' : 'thinking'} aria-live="polite">
        <i />
        {phase === 'downloading'
          ? `Getting ready… ${Math.round(progress * 100)}%`
          : heard
          ? `Heard you${heard > 1 ? ` (${heard}×)` : ''}! “${phrase}” works.`
          : listening
          ? `Listening… say “${phrase}”`
          : wake.state === 'needs-model'
          ? 'Getting ready…'
          : wake.state === 'error'
          ? `The microphone didn’t open${wake.error ? `: ${wake.error}` : ''}`
          : 'Starting…'}
      </span>
      {!heard && waitedLong && sensitivity !== 'easy' && (
        <div className="ob-voice__controls">
          <p className="ob-note ob-note--tight">Not hearing it? Speak a little closer, or let it react more easily.</p>
          <button type="button" className="ob-btn" onClick={() => void bridge?.updateVoice({ wakeSensitivity: 'easy' })}>
            Hear me more easily
          </button>
        </div>
      )}
      {heard > 0 && (
        <p className="ob-note ob-note--tight">
          From now on, say “{phrase}” and then your request, in one breath if you like. Change the phrase or turn it off in Settings → Voice.
        </p>
      )}
      <div className="ob-voice__controls">
        <button type="button" className="ob-btn" onClick={() => { setPhase('idle'); void bridge?.updateVoice({ wakeWord: false }); }}>
          Turn off
        </button>
      </div>
    </div>
  );
};

/** Setup's closing step: runs a real first morning brief and offers a one-click sample reminder. */
const FirstBriefPreview: React.FC<{ self: string }> = ({ self }) => {
  const { lang, t } = useI18n();
  const isHe = lang === 'he';
  const bridge = typeof window !== 'undefined' ? window.hollo : undefined;
  const [briefText, setBriefText] = useState('');
  const [loading, setLoading] = useState(true);
  const [reminderState, setReminderState] = useState<'idle' | 'saving' | 'done'>('idle');

  useEffect(() => {
    let alive = true;
    void bridge?.morningBrief?.({ force: true })
      .then((res) => {
        if (!alive) return;
        setBriefText(res?.brief?.text?.trim() || '');
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => { alive = false; };
  }, [bridge]);

  const setSampleReminder = async () => {
    if (!bridge?.executeConnector || reminderState !== 'idle') return;
    setReminderState('saving');
    try {
      await bridge.executeConnector('reminders', 'set_reminder', {
        text: isHe ? `לבדוק את תדריך הבוקר של ${self}` : `Check my morning brief with ${self}`,
        when: 'tomorrow 09:00',
      });
      setReminderState('done');
    } catch {
      setReminderState('idle');
    }
  };

  return (
    <div className="ob-list">
      <div className="ob-row" style={{ alignItems: 'flex-start' }}>
        <span className="ob-glyph ob-glyph--sage"><Sparkles {...IC} /></span>
        <div className="ob-row__copy">
          <strong>{t('Your first morning brief')}</strong>
          <span dir="auto" style={{ whiteSpace: 'pre-line', marginTop: 4 }}>
            {loading
              ? t('Putting together your first brief…')
              : briefText || t('Your morning brief will appear on Today every morning with weather, calendar and what needs you.')}
          </span>
        </div>
      </div>
      <div className="ob-row">
        <span className="ob-glyph ob-glyph--sand"><BellRing {...IC} /></span>
        <div className="ob-row__copy">
          <strong>{t('Try your first reminder')}</strong>
          <span>{t('Tomorrow at 09:00 — change or delete it any time in Routines.')}</span>
        </div>
        <div className="ob-row__end">
          <button
            type="button"
            className="ob-btn ob-btn--soft ob-btn--sm"
            disabled={reminderState !== 'idle'}
            onClick={() => void setSampleReminder()}
          >
            {reminderState === 'done' ? t('Reminder set') : reminderState === 'saving' ? t('Setting…') : t('Set reminder')}
          </button>
        </div>
      </div>
    </div>
  );
};

export const OnboardingView: React.FC<{ state: HolloAppState; onDone: () => void }> = ({ state, onDone }) => {
  const { lang, t } = useI18n();
  const isHe = lang === 'he';
  const bridge = typeof window !== 'undefined' ? window.hollo : undefined;
  const pickUiLang = (next: UiLang) => {
    void bridge?.updateAppearance({ uiLanguage: next });
    void bridge?.updateProfile({ newsEdition: next });
    if (next === 'he') void bridge?.updateVoice({ sttLang: 'he-IL' });
  };
  const [step, setStep] = useState(0);
  const [connectPicked, setConnectPicked] = useState(0);
  const [modelWorks, setModelWorks] = useState<boolean | null>(null);
  const key = STEPS[step];
  const last = step === STEPS.length - 1;

  // ---- Drafts for typed fields (saved when you move on) ----
  const [userName, setUserName] = useState(state.userName || '');
  const [city, setCity] = useState(state.profile?.city || '');
  const [assistantName, setAssistantName] = useState(assistantNameOf(state));
  const self = assistantName.trim() || 'Hollo';

  // ---- Companion look (applied live) ----
  const appearance = useMemo(() => normalizeAppearance(state.appearance), [state.appearance]);
  const [look, setLook] = useState<CompanionLook>(() => appearance.companion ?? DEFAULT_COMPANION);
  const pickLook = (next: CompanionLook) => {
    setLook(next);
    void bridge?.updateAppearance({ companion: next });
  };

  // ---- Voice preview ----
  const [status, setStatus] = useState<OrbStatus>('idle');
  const [voiceNote, setVoiceNote] = useState('');
  const audioRef = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => audioRef.current?.pause(), []);

  const voice = state.voice;
  const sttLang = voice.sttLang || 'auto';
  const sample = (lang: SpeechLang) => {
    const nameEn = state.persona?.addressAsEn?.trim() || userName.trim() || state.userName;
    const nameHe = state.persona?.addressAsHe?.trim() || nameEn;
    return lang === 'he'
      ? `היי ${nameHe}, אני ${self}. אני כאן כדי לעזור לך להפיק את המיטב מהיום.`
      : `Hi ${nameEn}, I’m ${self}. I’m here to help you make the most of today.`;
  };
  // The natural voice on this computer speaks English in each character's own voice, so no English voice to pick
  const [localVoice, setLocalVoice] = useState(false);
  const playSample = async (lang: SpeechLang = sttLang === 'he-IL' ? 'he' : 'en') => {
    if (!bridge?.ttsSynthesize) return;
    audioRef.current?.pause();
    setVoiceNote('');
    setStatus('thinking');
    try {
      const res = await bridge.ttsSynthesize(sample(lang), { lang });
      if (!res.ok || !res.audio) throw new Error(res.error || 'no audio');
      const url = URL.createObjectURL(new Blob([new Uint8Array(res.audio)], { type: res.mime || 'audio/mpeg' }));
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => {
        setStatus('idle');
        URL.revokeObjectURL(url);
      };
      setStatus('speaking');
      await audio.play();
    } catch {
      setStatus('idle');
      setVoiceNote(t('The voice preview isn’t available right now. You can try it later in Settings → Voice.'));
    }
  };
  // The companion reacts: a little bounce when you choose something, listening during the "Hey" test
  const [pulse, setPulse] = useState(0);
  const pulseTimer = useRef<number | undefined>(undefined);
  const react = () => {
    window.clearTimeout(pulseTimer.current);
    setPulse((n) => n + 1);
    pulseTimer.current = window.setTimeout(() => setPulse(0), 1100);
  };
  useEffect(() => () => window.clearTimeout(pulseTimer.current), []);
  const [wakePhase, setWakePhase] = useState<WakePhase>('off');
  const charStatus: OrbStatus =
    status !== 'idle' ? status : wakePhase === 'listening' ? 'listening' : pulse ? 'speaking' : 'idle';
  const onWakePhase = React.useCallback((p: WakePhase) => {
    setWakePhase(p);
    if (p === 'heard') react();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const statusLabel =
    status === 'speaking' ? t('{name} is speaking', { name: self }) : status === 'thinking' ? t('{name} is getting ready', { name: self }) : t('Ready to listen');

  // ---- Save + navigate ----
  const commit = () => {
    if (!bridge) return;
    const n = userName.trim();
    if (n && n !== state.userName) void bridge.setUserName(n);
    if (city.trim() !== (state.profile?.city || '')) void bridge.updateProfile({ city: city.trim() });
    if (self !== assistantNameOf(state)) void bridge.setAssistantName(self);
  };
  const go = (to: number) => {
    commit();
    audioRef.current?.pause();
    setStatus('idle');
    setStep(Math.max(0, Math.min(STEPS.length - 1, to)));
  };
  const finish = async () => {
    commit();
    audioRef.current?.pause();
    try {
      await bridge?.completeSetup();
    } finally {
      onDone();
    }
  };

  // Move focus to the new headline so the step change is announced.
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    titleRef.current?.focus({ preventScroll: true });
    titleRef.current?.closest('.ob-sheet__scroll')?.scrollTo({ top: 0 });
  }, [step]);

  // ---- Theme (day / night) ----
  // Same rule as the main window: an explicit choice wins, 'auto'/'system' follow the resolved mode
  const mode = state.appearance?.mode;
  const dark = resolveMode(mode) === 'dark';
  const toggleTheme = () => void bridge?.updateAppearance({ mode: dark ? 'light' : 'dark' });

  // ---- Apps ----
  const privacy = state.privacy;
  const tg = state.inbox?.telegram;
  const tgSignedIn = Boolean(tg?.account) || tg?.status === 'ok';

  // ---- Models ----
  const policies = POLICIES.some((p) => p.id === state.routingPolicy)
    ? POLICIES
    : [...POLICIES, { id: state.routingPolicy, title: 'Cost saver', detail: 'The cheapest model that can do the job, with a cloud safety net.', icon: <Sparkles {...IC} />, tone: 'sand' }];
  const enabledModels = state.models.filter((m) => m.enabled);
  const localCount = enabledModels.filter((m) => m.tier === 'local').length;
  const cloudCount = enabledModels.length - localCount;

  const COPY: Record<StepKey, [string, string, string]> = {
    welcome: isHe
      ? ['הכר את העוזר האישי שלך', 'קצת סדר לימים העמוסים.', `${self} עוקב אחרי הפרטים החשובים ונמצא כאן בכל רגע שתרצה לדבר.`]
      : ['Meet your companion', 'A little help for the full days.', `${self} keeps track of the details and is here when you want to talk.`],
    you: [t('About you'), t('Let’s get acquainted.'), t('Tell me what to call you, what to call me, and where you live (for greetings, weather and anything “near me”). Say “Hey” and my name to wake me later.')],
    name: ['Name your companion', 'What would you like to call me?', 'Pick a name you’ll enjoy saying. Call me by it in English or in Hebrew — I’ll know you mean me. It’s also how you’ll wake me: “Hey” and my name.'],
    character: ['Pick a character', 'Make yourself at home.', 'Choose who you’d like to see when you open Hollo.'],
    holidays: [t('Holidays'), t('Which holidays do you keep?'), t('Pick the ones you follow. {name} marks them in your calendar, in English and Hebrew, and says a word the day before. Change it any time in Calendar.', { name: self })],
    apps: [t('Connect your apps'), t('Give {name} a place to start.', { name: self }), t('Choose what {name} can read on this computer. You can change access in Settings any time.', { name: self })],
    connect: [t('Calendar & services'), t('Connect your calendar and services.'), t('Pick the calendar and services you use so {name} knows your day right away. Nothing here is required — add or change anything later in Connections.', { name: self })],
    features: ['Plugins', 'Pick what you’ll use.', `These plugins come with Hollo. Turn on what fits you; what needs an app from the last step can be switched on once that app is on. More in Settings → Plugins, any time.`],
    models: [t('Connect a model'), t('Let’s make sure I can answer.'), t('I need an AI model to answer. One on this computer keeps everything private; a cloud one helps with hard questions.')],
    voice: [t('Find your voice'), t('Say hello to {name}.', { name: self }), t('Choose a language and a voice, then try a short preview.')],
    wake: ['Hands-free', `Just say “Hey ${/[a-z]/i.test(self) ? self : 'Hollo'}”.`, `Start talking to ${self} without a click. Try it now: turn it on and say the phrase.`],
    ready: [t('All set'), t('Here is your first brief.'), t('{name} is ready. You can open Hollo now or set a first reminder for tomorrow morning.', { name: self })],
  };
  const [eyebrow, title, detail] = COPY[key];

  let content: React.ReactNode = null;
  if (key === 'welcome')
    content = (
      <div className="ob-welcome">
        <div className="ob-field ob-field--wide" style={{ marginBottom: 14 }}>
          <span>{isHe ? 'שפת האפליקציה · App language' : 'App language · שפת האפליקציה'}</span>
          <div className="ob-seg" role="radiogroup" aria-label="App language">
            {([['en', 'English'], ['he', 'עברית']] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={lang === id}
                onClick={() => pickUiLang(id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <ul className="ob-promises">
          <li><span className="ob-glyph ob-glyph--rose"><Sparkles {...IC} /></span>{isHe ? 'עוקב אחרי הפרטים: הודעות, תוכניות, והדברים שחשובים לך.' : 'Keeps track of the details: messages, plans, the things you care about.'}</li>
          <li><span className="ob-glyph ob-glyph--sage"><ShieldCheck {...IC} /></span>{isHe ? 'רץ על המחשב שלך. רק אתה מחליט מה מותר לו לקרוא.' : 'Runs on this computer. You decide what it can read.'}</li>
          <li><span className="ob-glyph ob-glyph--lilac"><Mic {...IC} /></span>{isHe ? 'כתוב או דבר, בעברית או באנגלית.' : 'Type or talk, in English or in Hebrew.'}</li>
        </ul>
        <p className="ob-note">{isHe ? 'בערך שתי דקות. תמיד אפשר לשנות הכל אחר כך בהגדרות.' : 'About two minutes. Everything here can be changed later in Settings.'}</p>
      </div>
    );
  if (key === 'you')
    content = (
      <div className="ob-form">
        <label className="ob-field">
          <span>{t('Your name')}</span>
          <input value={userName} onChange={(e) => setUserName(e.target.value)} placeholder={t('What should I call you?')} dir="auto" autoComplete="given-name" autoFocus />
        </label>
        <label className="ob-field">
          <span>{t('And what should you call me?')}</span>
          <input value={assistantName} maxLength={24} onChange={(e) => setAssistantName(e.target.value)} placeholder="Hollo" dir="auto" aria-label={t('Companion name')} />
        </label>
        <label className="ob-field">
          <span>{t('Your city')}</span>
          <input value={city} onChange={(e) => setCity(e.target.value)} placeholder={t('e.g. Tel Aviv')} dir="auto" autoComplete="address-level2" />
        </label>
        <div className="ob-field ob-field--wide">
          <span>{t('When we speak Hebrew, talk to me in')}</span>
          <div className="ob-seg" role="radiogroup" aria-label={t('Hebrew address form')}>
            {(
              [
                ['masculine', 'Masculine · זכר'],
                ['feminine', 'Feminine · נקבה'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={state.persona.hebrewAddressForm === id}
                onClick={() => void bridge?.updatePersona({ hebrewAddressForm: id })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  if (key === 'name')
    content = (
      <>
        <div className="ob-naming">
          {/* The name set like the board's wordmarks: serif, with the accent full stop */}
          <div className="studio-name-mark ob-name-mark" dir="auto" aria-hidden>
            {self}
            <span>.</span>
          </div>
          <label className="ob-field ob-field--center">
            <span className="ob-sr">Companion name</span>
            <input
              className="ob-name-input"
              value={assistantName}
              maxLength={24}
              onChange={(e) => { setAssistantName(e.target.value); react(); }}
              placeholder="Hollo"
              dir="auto"
              aria-label="Companion name"
              autoFocus
            />
          </label>
          <div className="ob-suggest" role="group" aria-label="Name suggestions">
            {NAME_SUGGESTIONS.map((n) => (
              <button key={n} type="button" aria-pressed={self === n} onClick={() => setAssistantName(n)}>
                {n}
                {n === 'Hollo' && <small>default</small>}
              </button>
            ))}
          </div>
        </div>
      </>
    );
  if (key === 'character')
    content = (
      <div className="ob-picker">
        <CompanionPicker look={look} onChange={pickLook} />
      </div>
    );
  if (key === 'apps')
    content = (
      <div className="ob-list">
        {(!state.hostPlatform || state.hostPlatform === 'darwin') && (
          <Row icon={<MessageCircle {...IC} />} tone="sage" title="WhatsApp" detail={t('Chats and groups you pick · read on this computer')}>
            <Toggle on={privacy.whatsappEnabled} label={t('Read WhatsApp on this computer')} onChange={(v) => void bridge?.updatePrivacy({ whatsappEnabled: v })} />
          </Row>
        )}
        <Row
          icon={<Send {...IC} />}
          tone="lilac"
          title="Telegram"
          detail={tgSignedIn || !privacy.telegramEnabled ? t('Saved channels and groups · read on this computer') : t('Sign in afterwards in Settings → Privacy → Messages privacy')}
        >
          <Toggle on={privacy.telegramEnabled} label={t('Read Telegram')} onChange={(v) => void bridge?.updatePrivacy({ telegramEnabled: v })} />
        </Row>
        <Row icon={<BellRing {...IC} />} tone="sand" title={t('Notifications')} detail={t('Who’s waiting for you, never the message itself')}>
          <Toggle on={privacy.notify} label={t('Notify me on this computer')} onChange={(v) => void bridge?.updatePrivacy({ notify: v })} />
        </Row>
        {!IS_REMOTE && (
          <Row icon={<Power {...IC} />} tone="rose" title={t('Start at login')} detail={t('Keep reminders and your morning brief running after a restart')}>
            <Toggle on={Boolean(state.remote?.openAtLogin)} label={t('Start Hollo when this computer starts')} onChange={(v) => void bridge?.updateRemote?.({ openAtLogin: v })} />
          </Row>
        )}
      </div>
    );
  if (key === 'holidays') {
    const he = /^(he|iw)/i.test(typeof navigator !== 'undefined' ? navigator.language : '') || (state.dailyBrief?.lang ?? '') === 'he';
    const prefs = cleanCalendarState(state.calendar, he ? 'he' : 'en', /^Asia\/(Jerusalem|Tel_Aviv)$/.test(Intl.DateTimeFormat().resolvedOptions().timeZone || '') ? 'IL' : undefined).holidays;
    content = <HolidayChooser prefs={prefs} he={isHe} onChange={(holidays) => void bridge?.calendarSettings?.({ holidays, holidaysChosen: true })} />;
  }
  if (key === 'connect') content = <SetupConnections onPicked={setConnectPicked} />;
  if (key === 'features') content = <FeaturePicker state={state} />;
  if (key === 'models')
    content = (
      <>
        <LocalModelFinder />
        <ModelCheck self={self} onWorks={setModelWorks} />
        {state.modelRoutingMode !== 'local_only' && (
          <label className="ob-inline-switch" style={{ marginTop: 10 }}>
            <Toggle
              on={state.brain?.learningMode === 'local_first'}
              label={t('Allow cloud fallback for Memory learning')}
              onChange={(v) => void bridge?.updateBrain?.({ learningMode: v ? 'local_first' : 'local_only' })}
            />
            {t('Allow cloud fallback for Memory learning (if no local model is running)')}
          </label>
        )}
        <details>
        <summary className="ob-note">{t('Advanced: how I choose between models')}</summary>
        <div className="ob-list" role="radiogroup" aria-label={t('How {name} picks a model', { name: self })}>
          {policies.map((p) => {
            const mode = p.id === 'privacy_strict' ? 'local_only' : p.id === 'cloud_only' ? 'cloud_only' : 'auto';
            const on = state.modelRoutingMode === mode && (mode !== 'auto' || state.routingPolicy === p.id);
            return (
              <button key={p.id} type="button" role="radio" aria-checked={on} className="ob-row ob-row--choice" onClick={async () => {
                if (p.id !== 'privacy_strict' && p.id !== 'cloud_only') await bridge?.updateRoutingPolicy(p.id);
                await bridge?.setModelRoutingMode(mode);
              }}>
                <span className={`ob-glyph ob-glyph--${p.tone}`}>{p.icon}</span>
                <span className="ob-row__copy">
                  <strong>{t(p.title)}</strong>
                  <span>{t(p.detail)}</span>
                </span>
                <span className="ob-radio" aria-hidden>
                  {on && <Check size={13} strokeWidth={2.4} />}
                </span>
              </button>
            );
          })}
        </div>
        <p className="ob-note">
          {t('{local} on this computer · {cloud} in the cloud. More models and keys in Settings → AI models.', { local: localCount, cloud: cloudCount })}
        </p>
        </details>
      </>
    );
  if (key === 'voice')
    content = (
      <div className="ob-voice">
        <span className="ob-glyph ob-glyph--rose ob-glyph--lg">
          <Mic size={22} strokeWidth={1.6} />
        </span>
        <div className="ob-voice__controls">
          <select className="ob-select" aria-label={t('Spoken language')} value={sttLang} onChange={(e) => void bridge?.updateVoice({ sttLang: e.target.value as VoiceSettings['sttLang'] })}>
            {LANGS.map((l) => (
              <option key={l.id} value={l.id}>
                {t(l.label)}
              </option>
            ))}
          </select>
          {sttLang !== 'he-IL' && !localVoice && (
            <select className="ob-select" aria-label={t('English voice')} value={voice.voiceEn} onChange={(e) => void bridge?.updateVoice({ voiceEn: e.target.value })}>
              {!EN_VOICES.some((v) => v.id === voice.voiceEn) && voice.voiceEn && <option value={voice.voiceEn}>{voice.voiceEn}</option>}
              {EN_VOICES.map((v) => (
                <option key={v.id} value={v.id}>
                  {t(v.label)}
                </option>
              ))}
            </select>
          )}
          {sttLang !== 'en-US' && (
            <select className="ob-select" aria-label={t('Hebrew voice')} value={voice.voiceHe} onChange={(e) => void bridge?.updateVoice({ voiceHe: e.target.value })}>
              {!HE_VOICES.some((v) => v.id === voice.voiceHe) && voice.voiceHe && <option value={voice.voiceHe}>{voice.voiceHe}</option>}
              {HE_VOICES.map((v) => (
                <option key={v.id} value={v.id}>
                  {t(v.label)}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="ob-voice__controls">
          <button type="button" className="ob-btn" onClick={() => void playSample()}>
            <Volume2 size={17} strokeWidth={1.6} />
            {t('Play sample')}
          </button>
          {sttLang === 'auto' && (
            <button type="button" className="ob-btn" onClick={() => void playSample('he')} lang="he" dir="rtl">
              <Volume2 size={17} strokeWidth={1.6} />
              דוגמה בעברית
            </button>
          )}
        </div>
        <label className="ob-inline-switch">
          <Toggle on={voice.autoSpeakReplies} label={t('Speak replies aloud')} onChange={(v) => void bridge?.updateVoice({ autoSpeakReplies: v })} />
          {t('Speak replies aloud')}
        </label>
        <span className="ob-status" data-tone={status} aria-live="polite">
          <i />
          {statusLabel}
        </span>
        {voiceNote && <p className="ob-note ob-note--tight">{voiceNote}</p>}
        {!IS_REMOTE && sttLang !== 'he-IL' && <LocalVoiceOffer self={self} voice={voice} onReady={(fresh) => { setLocalVoice(true); if (fresh) void playSample('en'); }} />}
      </div>
    );

  if (key === 'wake') content = <WakeTest self={self} voice={voice} onPhase={onWakePhase} />;
  if (key === 'ready') content = <FirstBriefPreview self={self} />;

  // What the companion says beside the sheet, step by step
  const chosenPolicy = policies.find((p) => {
    const m = p.id === 'privacy_strict' ? 'local_only' : p.id === 'cloud_only' ? 'cloud_only' : 'auto';
    return state.modelRoutingMode === m && (m !== 'auto' || state.routingPolicy === p.id);
  });
  const firstName = userName.trim().split(/\s+/)[0];
  const BUBBLE: Record<StepKey, string> = {
    welcome: t('Hi! I’m {name}. Let’s get you set up.', { name: self }),
    you: firstName ? t('Nice to meet you, {name}!', { name: firstName }) : t('What should I call you?'),
    name: `Hi, I’m ${self}.`,
    character: 'How do I look?',
    apps: t('I only read what you let me.'),
    holidays: t('Any holiday I should know about?'),
    connect: connectPicked ? t('Nice. I’ll keep an ear on those.') : t('Calendar, music, mail… what’s yours?'),
    features: 'Pick what helps. You can change it any time.',
    models: modelWorks ? t('I can hear you loud and clear.') : t('Private, or powerful? Your call.'),
    voice: status === 'speaking' ? '' : t('Tap me to hear my voice.'),
    wake:
      wakePhase === 'heard'
        ? 'I heard you!'
        : wakePhase === 'listening'
        ? `I’m listening. Say “Hey ${/[a-z]/i.test(self) ? self : 'Hollo'}”.`
        : 'Want to try calling me?',
    ready: t('We’re all set. Ready when you are!'),
  };
  const bubble = BUBBLE[key];

  const isMac = typeof navigator !== 'undefined' && !(window as { __ORION_REMOTE__?: boolean }).__ORION_REMOTE__ && /Electron/.test(navigator.userAgent) && /Mac/.test(navigator.platform || navigator.userAgent);

  return (
    <AssistantNameContext.Provider value={self}>
      <main
        className="cmp-app ob-setup"
        id="main-content"
        data-night={dark ? 'true' : undefined}
        data-step={key}
        style={paletteStyle(state.appearance?.canvas, dark)}
      >
        <header className={`ob-top orion-drag${isMac ? ' ob-top--mac' : ''}`}>
          {/* The app is always Hollo; only the companion carries the name you choose */}
          <div className="cmp-brand ob-brand">
            <HolloMark size={30} color="currentColor" />
            <span className="cmp-word">
              Hollo<i>.</i>
            </span>
          </div>
          <div className="ob-top__actions orion-no-drag">
            <button type="button" className="ob-ghost" onClick={() => void finish()}>
              {t('Skip for now')}
            </button>
            <button type="button" className="ob-ghost ob-ghost--icon" aria-label={dark ? t('Switch to day') : t('Switch to night')} title={dark ? t('Switch to day') : t('Switch to night')} onClick={toggleTheme}>
              {dark ? <Sun size={20} strokeWidth={1.6} /> : <Moon size={20} strokeWidth={1.6} />}
            </button>
          </div>
        </header>

        <div className="ob-body">
          {/* The companion stands on its lit floor beside the setup, and reacts to what you pick */}
          <section className="ob-scene">
            {bubble && (
              <p key={bubble} className="ob-say" dir="auto" aria-live="polite">
                {bubble}
              </p>
            )}
            <div className="ob-buddy" title={t('Tap to hear {name}', { name: self })}>
              <Character status={charStatus} companion={look} onClick={() => void playSample()} className="ob-buddy__char" />
              <CompanionNameTag name={self} />
            </div>
          </section>

          <form
            className={`ob-sheet ob-sheet--${key}`}
            onSubmit={(e) => {
              e.preventDefault();
              if (last) void finish();
              else go(step + 1);
            }}
          >
            <div className="ob-sheet__scroll">
              <div className="ob-progress">
                <div className="ob-steps" role="progressbar" aria-label={`Step ${step + 1} of ${STEPS.length}`} aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={step + 1}>
                  {STEPS.map((s, i) => (
                    <i key={s} data-at={i < step ? 'done' : i === step ? 'now' : undefined} />
                  ))}
                </div>
                <span className="ob-progress__count">
                  {t('{step} of {total}', { step: step + 1, total: STEPS.length })}
                </span>
              </div>
              <p className="ob-eyebrow">{eyebrow}</p>
              <h1 ref={titleRef} tabIndex={-1} dir="auto">
                {title}
              </h1>
              <p className="ob-subhead">{detail}</p>
              {/* any choice in the step makes the companion react */}
              <div
                className="ob-content"
                onClickCapture={(e) => {
                  if ((e.target as HTMLElement).closest('button, [role="switch"], [role="radio"], summary')) react();
                }}
              >
                {content}
              </div>
            </div>
            <div className="ob-actions">
              {step > 0 && (
                <button type="button" className="ob-btn ob-btn--soft" onClick={() => go(step - 1)}>
                  {t('Back')}
                </button>
              )}
              <button type="submit" className="ob-btn ob-btn--primary">
                {last ? t('Open Hollo') : key === 'connect' && !connectPicked ? t('Skip this step') : key === 'models' && modelWorks !== true ? t('Continue without testing') : t('Continue')}
                <ArrowRight size={18} strokeWidth={2} />
              </button>
            </div>
          </form>
        </div>
      </main>
    </AssistantNameContext.Provider>
  );
};
