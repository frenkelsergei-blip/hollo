import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, Loader2, Play, Volume2 } from 'lucide-react';
import { LocalModelId, LocalModelStatus, LocalWhisperStatus, HolloAppState, PersonaSettings, TtsProviderId, VoiceSettings } from '../types/hollo';
import { CHARACTER_VOICES, KOKORO_VOICES } from '../../electron/voice/kokoroVoices';
import { Switch } from './ui';
import { assistantNameOf } from '../utils/assistantName';

interface Props {
  state: HolloAppState;
  onTestVoice: (text: string) => void;
  /** Render only the voice engine or only the personality part (Settings shows them separately). */
  part?: 'voice' | 'personality';
}

const HE_VOICES = [
  { id: 'he-IL-AvriNeural', label: 'Avri — male, calm' },
  { id: 'he-IL-HilaNeural', label: 'Hila — female, warm' },
];

const EN_VOICES = [
  { id: 'en-GB-RyanNeural', label: 'Ryan — British male (Jarvis-like)' },
  { id: 'en-GB-ThomasNeural', label: 'Thomas — British male, deeper' },
  { id: 'en-GB-SoniaNeural', label: 'Sonia — British female' },
  { id: 'en-GB-LibbyNeural', label: 'Libby — British female, bright' },
  { id: 'en-US-AndrewNeural', label: 'Andrew — American male, warm' },
  { id: 'en-US-BrianNeural', label: 'Brian — American male, casual' },
  { id: 'en-US-AvaNeural', label: 'Ava — American female' },
  { id: 'en-US-EmmaNeural', label: 'Emma — American female, cheerful' },
];

const PROVIDERS: Array<{ id: TtsProviderId; label: string; hint: string }> = [
  { id: 'auto', label: 'Auto (recommended)', hint: 'English: the local Kokoro voice once it’s downloaded. Hebrew: Azure when connected, otherwise free Edge voices.' },
  { id: 'kokoro', label: 'Kokoro (local, English)', hint: 'Free and offline, a voice for each character. English only: Hebrew replies use Azure or Edge.' },
  { id: 'azure', label: 'Azure Speech', hint: 'Official Microsoft neural voices · free F0 tier' },
  { id: 'edge', label: 'Edge neural voices', hint: 'Same voices, free, no key — unofficial endpoint' },
  { id: 'elevenlabs', label: 'ElevenLabs', hint: 'Most expressive, but the free tier (~10 min/month) runs out fast when every reply uses it. Ignores speed and pitch, and uses one voice for Hebrew and English.' },
  { id: 'openai', label: 'OpenAI voices', hint: 'Natural, steerable tone (gpt-4o-mini-tts). Uses your OpenAI API key; paid per character. OpenAI retires this model on 6 Jan 2027; after that, replies use Azure or the free Edge voices.' },
  { id: 'gemini', label: 'Google Gemini voices', hint: 'Expressive voices that follow a tone instruction. Uses your Gemini API key.' },
  { id: 'voicestudio', label: 'VoiceStudio (local)', hint: 'A VoiceStudio app running on this computer. Free and private, but slower than Azure (3–4 s a sentence) and its Hebrew is less exact. Model licences: personal use.' },
  { id: 'system', label: 'System voice', hint: 'The computer’s built-in voice. Offline, robotic — last resort' },
];

/** The main speech recognizer: local Whisper. Azure Speech is only its backup. */
const ListeningEngine: React.FC<{ azureConnected: boolean; onMac: boolean; name: string }> = ({ azureConnected, onMac, name }) => {
  const [status, setStatus] = useState<LocalWhisperStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = () => window.hollo?.sttStatus?.().then((s) => { if (alive) setStatus(s); }).catch(() => undefined);
    void load();
    // Every second while downloading, so the percentage moves
    const t = window.setInterval(load, downloading ? 1000 : 10_000);
    return () => { alive = false; window.clearInterval(t); };
  }, [downloading]);
  const install = async () => {
    setDownloading(true);
    try {
      const s = await window.hollo?.sttInstall?.();
      if (s) setStatus(s);
    } finally {
      setDownloading(false);
    }
  };
  // The download installs on the computer, so the paired phone has no button for it
  const onPhone = Boolean((window as unknown as { __ORION_REMOTE__?: boolean }).__ORION_REMOTE__);
  // Also true when the download was started before this screen was opened
  const inProgress = downloading || Boolean(status?.installing);
  const restart = async () => {
    setBusy(true);
    try {
      const s = await window.hollo?.sttRestart?.();
      if (s) setStatus(s);
    } finally {
      setBusy(false);
    }
  };
  const backup = azureConnected ? 'Azure Speech takes over meanwhile.' : 'Azure Speech isn’t connected either, so voice input won’t work.';
  // Windows and Intel Macs run Whisper another way
  if (!onMac || (status && status.supported === false && !status.installed && !status.running)) {
    return <PortableListening name={name} onPhone={onPhone} />;
  }
  let chip = 'Checking…';
  let tone = '';
  let hint = 'Whisper on this computer: free, private, and the best Hebrew.';
  if (status) {
    if (status.running) {
      chip = 'Running';
      tone = 'st-chip--sage';
    } else if (inProgress) {
      chip = status.installing?.step === 'models' ? `Downloading ${Math.round(status.installing.progress * 100)}%` : 'Setting up…';
      hint = 'This takes a few minutes. You can keep using Hollo meanwhile.';
    } else if (!status.installed) {
      chip = 'Not installed';
      hint = status.installError
        ? `Download failed: ${status.installError}. ${backup}`
        : `Free, private speech recognition on this Mac. A one-time download of about 3.5 GB; needs Python 3. ${backup}`;
    } else {
      chip = 'Stopped';
      hint = `${status.lastError ? `${status.lastError}. ` : ''}${backup}`;
    }
  }
  return (
    <Row
      title={<span className="inline-flex items-center gap-2 flex-wrap">Listening engine<span className={`st-chip ${tone}`}>{chip}</span></span>}
      hint={hint}
    >
      {!onPhone && status && !status.running && !status.installed && (
        <button type="button" className="st-btn" onClick={() => void install()} disabled={inProgress}>
          {inProgress ? <Loader2 className="animate-spin" strokeWidth={1.8} /> : null}
          Download (3.5 GB)
        </button>
      )}
      {status && !status.running && status.installed && (
        <button type="button" className="st-btn" onClick={() => void restart()} disabled={busy}>
          {busy ? 'Starting…' : 'Restart'}
        </button>
      )}
    </Row>
  );
};

/** Speech recognition where MLX Whisper can't run: one model to download, no setup */
const PortableListening: React.FC<{ name: string; onPhone: boolean }> = ({ name, onPhone }) => {
  const { models, download, remove } = useLocalModels();
  const model = models.whisper;
  const chip = modelChip(model);
  const busy = model?.progress !== undefined;
  const hint = model?.installed
    ? `${name} listens with Whisper on this computer: free, private, Hebrew and English.`
    : `${model?.error ? `Download failed: ${model.error}. ` : ''}Free, private speech recognition on this computer, in Hebrew and English. A one-time download of about ${model?.sizeMb || 538} MB.`;
  return (
    <Row title={<span className="inline-flex items-center gap-2 flex-wrap">Listening engine<span className={`st-chip ${chip.tone}`}>{chip.text}</span></span>} hint={hint}>
      {!onPhone && model && !model.installed && (
        <button type="button" className="st-btn" onClick={() => void download('whisper')} disabled={busy}>
          {busy ? <Loader2 className="animate-spin" strokeWidth={1.8} /> : null}
          Download ({model.sizeMb} MB)
        </button>
      )}
      {!onPhone && model?.installed && (
        <button type="button" className="st-btn" onClick={() => void remove('whisper')}>Remove</button>
      )}
    </Row>
  );
};

/** Download state of the offline models (Kokoro voice, wake word), refreshed while one downloads */
function useLocalModels() {
  const [models, setModels] = useState<Partial<Record<LocalModelId, LocalModelStatus>>>({});
  useEffect(() => {
    let alive = true;
    void window.hollo?.localModelsStatus?.().then((m) => { if (alive) setModels(m); }).catch(() => undefined);
    const off = window.hollo?.onLocalModelProgress?.((st) => setModels((cur) => ({ ...cur, [st.id]: st })));
    return () => { alive = false; off?.(); };
  }, []);
  const download = async (id: LocalModelId) => {
    setModels((cur) => ({ ...cur, [id]: { ...(cur[id] || { id, installed: false, sizeMb: 0 }), progress: 0, error: undefined } }));
    const st = await window.hollo?.localModelDownload?.(id).catch((err: unknown) => ({ id, installed: false, sizeMb: 0, error: String(err) }));
    if (st) setModels((cur) => ({ ...cur, [id]: st }));
    return st;
  };
  const remove = async (id: LocalModelId) => {
    const st = await window.hollo?.localModelRemove?.(id);
    if (st) setModels((cur) => ({ ...cur, [id]: st }));
  };
  return { models, download, remove };
}

function modelChip(st: LocalModelStatus | undefined): { text: string; tone: string } {
  if (!st) return { text: 'Checking…', tone: '' };
  if (st.progress !== undefined) return { text: `Downloading ${Math.round(st.progress * 100)}%`, tone: '' };
  if (st.installed) return { text: 'Ready', tone: 'st-chip--sage' };
  return { text: 'Not downloaded', tone: '' };
}

/** Kokoro (offline English voice) and "Hey Hollo" (offline wake word) */
const OnThisComputer: React.FC<{ state: HolloAppState; name: string; onTry: () => void; setVoice: (patch: Partial<VoiceSettings>) => void }> = ({ state, name, onTry, setVoice }) => {
  const voice = state.voice;
  const { models, download, remove } = useLocalModels();
  const kokoro = models.kokoro;
  const wakeModel = models.wakeword;
  const preset = state.appearance?.companion?.preset || 'Hollo';
  const own = CHARACTER_VOICES[preset] || CHARACTER_VOICES.Hollo;
  const ownLabel = KOKORO_VOICES.find((v) => v.id === own.voice)?.label.split(' (')[0] || own.voice;
  const [phrase, setPhrase] = useState(voice.wakePhrase || '');
  useEffect(() => setPhrase(voice.wakePhrase || ''), [voice.wakePhrase]);
  const defaultPhrase = /[a-z]/i.test(name) ? `Hey ${name}` : 'Hey Hollo';
  const remote = Boolean((window as unknown as { __ORION_REMOTE__?: boolean }).__ORION_REMOTE__);
  const kChip = modelChip(kokoro);
  const wChip = modelChip(wakeModel);

  // The phone's settings: these models live on the computer and are managed there
  if (remote) return null;

  const toggleWake = async (on: boolean) => {
    setVoice({ wakeWord: on });
    // The spotter is small (17 MB): fetch it right away rather than asking for a second click
    if (on && wakeModel && !wakeModel.installed && wakeModel.progress === undefined) await download('wakeword');
  };

  return (
    <section className="st-panel">
      <div className="st-head">
        <h2>On this computer</h2>
      </div>
      <p className="st-desc">Free voice features that run offline. Nothing you say leaves this computer.</p>
      <div className="st-list mt-1">
        <Row
          title={<span className="inline-flex items-center gap-2 flex-wrap">Local English voice<span className={`st-chip ${kChip.tone}`}>{kChip.text}</span></span>}
          hint={
            kokoro?.error
              ? `Download failed: ${kokoro.error}`
              : `Kokoro, an open voice model. Each character speaks with its own voice, like on the website. Hebrew replies keep using ${voice.ttsProvider === 'azure' || state.credentials.azureSpeechKey ? 'Azure' : 'the Edge voices'}.`
          }
        >
          {kokoro?.installed ? (
            <div className="flex flex-wrap gap-2">
              <button type="button" className="st-btn st-btn--quiet" onClick={onTry}>
                <Volume2 strokeWidth={1.6} />
                Try
              </button>
              <button type="button" className="st-btn st-btn--quiet" onClick={() => void remove('kokoro')}>
                Remove
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="st-btn"
              disabled={kokoro?.progress !== undefined}
              onClick={() =>
                void download('kokoro').then((st) => {
                  // Downloading it means "use it": English goes to Kokoro, Hebrew stays on Azure/Edge
                  if (st?.installed && (voice.ttsProvider === 'azure' || voice.ttsProvider === 'edge')) setVoice({ ttsProvider: 'auto' });
                })
              }
            >
              {kokoro?.progress !== undefined ? <Loader2 className="animate-spin" strokeWidth={1.8} /> : null}
              Download ({kokoro?.sizeMb || 334} MB)
            </button>
          )}
        </Row>
        {kokoro?.installed && (
          <Row title="Kokoro voice" hint={`${preset} speaks as ${ownLabel}. Pick another voice to use it for every character.`}>
            <Select
              label="Kokoro voice"
              value={voice.kokoroVoice || ''}
              options={[{ id: '', label: `${preset}’s own (${ownLabel})` }, ...KOKORO_VOICES.map((v) => ({ id: v.id, label: v.label }))]}
              onChange={(v) => setVoice({ kokoroVoice: v })}
            />
          </Row>
        )}
        {(
          <>
            <Row
              title={<span className="inline-flex items-center gap-2 flex-wrap">“{phrase.trim() || defaultPhrase}”{voice.wakeWord && <span className={`st-chip ${wChip.tone}`}>{wChip.text}</span>}</span>}
              hint={
                wakeModel?.error
                  ? `Download failed: ${wakeModel.error}`
                  : `Say it to start talking, no click needed. ${name} listens only for this phrase, on this computer, and keeps no recording. Your microphone stays on while ${name} is open, so the system shows its mic indicator.`
              }
            >
              <Switch checked={Boolean(voice.wakeWord)} onChange={(v) => void toggleWake(v)} />
            </Row>
            {voice.wakeWord && (
              <>
                <Row title="Wake phrase" hint="Two or more English words. Separate several phrases with commas.">
                  <input
                    className="st-input"
                    value={phrase}
                    placeholder={defaultPhrase}
                    onChange={(e) => setPhrase(e.target.value)}
                    onBlur={() => phrase.trim() !== (voice.wakePhrase || '') && setVoice({ wakePhrase: phrase.trim() })}
                    aria-label="Wake phrase"
                  />
                </Row>
                <Row title="Sensitivity" hint="Strict starts by mistake less often. Easy hears quieter or faster speech, but may also react to similar words.">
                  <div className="st-seg" role="radiogroup" aria-label="Wake phrase sensitivity">
                    {(
                      [
                        { id: 'strict', label: 'Strict' },
                        { id: 'normal', label: 'Normal' },
                        { id: 'easy', label: 'Easy' },
                      ] as const
                    ).map((o) => (
                      <button key={o.id} type="button" role="radio" aria-checked={(voice.wakeSensitivity || 'normal') === o.id} onClick={() => setVoice({ wakeSensitivity: o.id })}>
                        {o.label}
                      </button>
                    ))}
                  </div>
                </Row>
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
};

/** An OpenAI-compatible speech server (faster-whisper, whisper.cpp, Speaches…), e.g. on Windows */
const SttServerRow: React.FC<{ url: string; model: string; onSave: (patch: Partial<VoiceSettings>) => void }> = ({ url, model, onSave }) => {
  const [u, setU] = useState(url);
  const [m, setM] = useState(model);
  useEffect(() => setU(url), [url]);
  useEffect(() => setM(model), [model]);
  return (
    <Row title="Speech server (optional)" hint="Any server with the OpenAI transcription API, such as faster-whisper or whisper.cpp on this computer. Used when local Whisper isn’t running.">
      <div className="st-2col">
        <input className="st-input" value={u} placeholder="http://127.0.0.1:8000" onChange={(e) => setU(e.target.value)} onBlur={() => u !== url && onSave({ sttServerUrl: u.trim() })} aria-label="Speech server address" />
        <input className="st-input" value={m} placeholder="Model (whisper-1)" onChange={(e) => setM(e.target.value)} onBlur={() => m !== model && onSave({ sttServerModel: m.trim() })} aria-label="Speech server model" />
      </div>
    </Row>
  );
};

const splitLabel = (label: string) => {
  const [name, ...rest] = label.split(' — ');
  return { name, detail: rest.join(' — ') };
};

function Select<T extends string>(props: { label: string; value: T; options: Array<{ id: T; label: string }>; onChange: (v: T) => void }) {
  return (
    <select className="st-select" aria-label={props.label} value={props.value} onChange={(e) => props.onChange(e.target.value as T)}>
      {props.options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

const Row: React.FC<{ title: React.ReactNode; hint?: React.ReactNode; children: React.ReactNode; wide?: boolean }> = ({ title, hint, children, wide }) => (
  <div className={`st-row${wide ? ' st-row--wide' : ''}`}>
    <div className="st-row__copy">
      <strong>{title}</strong>
      {hint && <span>{hint}</span>}
    </div>
    <div className="st-row__end">{children}</div>
  </div>
);

/** A selectable voice with a sample button (choosing a sample also selects that voice). */
const VoiceCard: React.FC<{ label: string; on: boolean; onPick: () => void; onSample: () => void }> = ({ label, on, onPick, onSample }) => {
  const { name, detail } = splitLabel(label);
  return (
    <div className="st-voice" data-on={on}>
      <button type="button" className="st-play" onClick={onSample} title={`Use ${name} and play a sample`} aria-label={`Play a sample of ${name}`}>
        <Play strokeWidth={1.8} />
      </button>
      <button type="button" className="st-voice__pick" aria-pressed={on} onClick={onPick}>
        <strong>{name}</strong>
        <span>{detail}</span>
      </button>
    </div>
  );
};

export const VoicePersonaSettings: React.FC<Props> = ({ state, onTestVoice, part }) => {
  const name = assistantNameOf(state);
  const showVoice = part !== 'personality';
  const showPersona = part !== 'voice';
  const voice = state.voice;
  const persona = state.persona;
  const creds = state.credentials;

  const [azureKey, setAzureKey] = useState('');
  const [azureRegion, setAzureRegion] = useState(creds.azureSpeechRegion || '');
  const [elevenKey, setElevenKey] = useState('');
  const [voiceStudioKey, setVoiceStudioKey] = useState('');
  const [addrEn, setAddrEn] = useState(persona.addressAsEn);
  const [addrHe, setAddrHe] = useState(persona.addressAsHe);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => setAzureRegion(creds.azureSpeechRegion || ''), [creds.azureSpeechRegion]);

  const setVoice = (patch: Partial<VoiceSettings>) => window.hollo?.updateVoice(patch);
  const setPersona = (patch: Partial<PersonaSettings>) => window.hollo?.updatePersona(patch);

  const run = async (label: string, fn: () => Promise<{ ok: boolean; detail: string } | undefined>) => {
    setBusy(label);
    setStatus(null);
    try {
      const res = await fn();
      if (res) setStatus({ ok: res.ok, text: res.detail });
    } catch (err) {
      setStatus({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
    }
  };

  const azureConnected = Boolean(creds.azureSpeechKey && creds.azureSpeechRegion);
  const elevenConnected = Boolean(creds.elevenLabsApiKey);
  const nameEn = persona.addressAsEn || state.userName;
  const nameHe = persona.addressAsHe || nameEn;
  const sampleEn = `Good evening, ${nameEn}. All systems are running smoothly — and I took the liberty of tidying up the forecast. Clear skies, twenty-three degrees.`;
  const sampleHe = `ערב טוב, ${nameHe}. כל המערכות פועלות כרגיל. מחר צפויים שמיים בהירים ו-23 מעלות, אז אפשר להשאיר את המטרייה בבית.`;

  const sample = async (patch: Partial<VoiceSettings>, text: string) => {
    try {
      await setVoice(patch);
    } finally {
      onTestVoice(text);
    }
  };

  const tryButtons = (
    <div className="st-head__end">
      <button type="button" className="st-btn st-btn--quiet" onClick={() => onTestVoice(sampleEn)}>
        <Volume2 strokeWidth={1.6} />
        Try voice
      </button>
      <button type="button" className="st-btn st-btn--quiet" onClick={() => onTestVoice(sampleHe)} lang="he" dir="rtl">
        <Volume2 strokeWidth={1.6} />
        בדיקה בעברית
      </button>
    </div>
  );

  return (
    <div className="st-stack">
      {showVoice && (
        <>
          {/* ---------- Voices ---------- */}
          <section className="st-panel">
            <div className="st-head">
              <h2>Voices</h2>
              {tryButtons}
            </div>
            <p className="st-desc">{name} detects the language of each reply and speaks it in the matching voice. Play a sample to hear one.</p>
            <div className="st-list mt-1">
              <Row title="Hebrew" hint="For replies in Hebrew." wide>
                <div className="st-voices">
                  {HE_VOICES.map((v) => (
                    <VoiceCard
                      key={v.id}
                      label={v.label}
                      on={voice.voiceHe === v.id}
                      onPick={() => setVoice({ voiceHe: v.id })}
                      onSample={() => void sample({ voiceHe: v.id }, sampleHe)}
                    />
                  ))}
                </div>
              </Row>
              <Row title="English" hint="For replies in English." wide>
                <div className="st-voices">
                  {EN_VOICES.map((v) => (
                    <VoiceCard
                      key={v.id}
                      label={v.label}
                      on={voice.voiceEn === v.id}
                      onPick={() => setVoice({ voiceEn: v.id })}
                      onSample={() => void sample({ voiceEn: v.id }, sampleEn)}
                    />
                  ))}
                </div>
              </Row>
            </div>
          </section>

          {/* ---------- Speaking & listening ---------- */}
          <section className="st-panel">
            <div className="st-head">
              <h2>Speaking & listening</h2>
            </div>
            <div className="st-list">
              <ListeningEngine azureConnected={azureConnected} name={name} onMac={!state.hostPlatform || state.hostPlatform === 'darwin'} />
              <SttServerRow url={voice.sttServerUrl || ''} model={voice.sttServerModel || ''} onSave={(patch) => void setVoice(patch)} />
              <Row title="Voice engine" hint={PROVIDERS.find((p) => p.id === (voice.ttsProvider || 'auto'))?.hint}>
                <Select
                  label="Voice engine"
                  value={voice.ttsProvider || 'auto'}
                  options={PROVIDERS.map((p) => ({ id: p.id, label: p.label }))}
                  onChange={(v) => setVoice({ ttsProvider: v })}
                />
              </Row>
              <Row title="Voice replies" hint={`Let ${name} speak its replies and briefs.`}>
                <Switch checked={voice.ttsEnabled} onChange={(v) => setVoice({ ttsEnabled: v })} />
              </Row>
              <Row title="Speak every reply" hint="Read replies aloud automatically, not only voice requests.">
                <Switch checked={voice.autoSpeakReplies} onChange={(v) => setVoice({ autoSpeakReplies: v })} />
              </Row>
              <Row title="Speaking speed" hint="Applies to replies and briefs.">
                <div className="st-range-field">
                  <input
                    type="range"
                    className="st-range"
                    aria-label="Speaking speed"
                    min="0.8"
                    max="1.3"
                    step="0.02"
                    value={voice.rate}
                    onChange={(e) => setVoice({ rate: parseFloat(e.target.value) })}
                  />
                  <span className="st-range-field__ends" aria-hidden>
                    <span>Slower</span>
                    <span>Faster</span>
                  </span>
                </div>
                <span className="st-value">{voice.rate.toFixed(2)}×</span>
              </Row>
              <Row title="Pitch" hint="A touch lower or higher.">
                <div className="st-range-field">
                  <input
                    type="range"
                    className="st-range"
                    aria-label="Pitch"
                    min="0.8"
                    max="1.2"
                    step="0.02"
                    value={voice.pitch}
                    onChange={(e) => setVoice({ pitch: parseFloat(e.target.value) })}
                  />
                  <span className="st-range-field__ends" aria-hidden>
                    <span>Lower</span>
                    <span>Higher</span>
                  </span>
                </div>
                <span className="st-value">{voice.pitch.toFixed(2)}</span>
              </Row>
              <Row title="Speech recognition" hint={`The language ${name} listens for.`}>
                <div className="st-seg" role="radiogroup" aria-label="Speech recognition language">
                  {(
                    [
                      { id: 'auto', label: 'Auto' },
                      { id: 'he-IL', label: 'עברית' },
                      { id: 'en-US', label: 'English' },
                    ] as const
                  ).map((o) => (
                    <button key={o.id} type="button" role="radio" aria-checked={voice.sttLang === o.id} onClick={() => setVoice({ sttLang: o.id })}>
                      {o.label}
                    </button>
                  ))}
                </div>
              </Row>
              <Row
                title="End of speech in calls"
                hint="Smart notices when you've finished a sentence and waits through short pauses. Basic only listens for loudness."
              >
                <div className="st-seg" role="radiogroup" aria-label="End of speech detection in calls">
                  {(
                    [
                      { id: 'silero', label: 'Smart' },
                      { id: 'energy', label: 'Basic' },
                    ] as const
                  ).map((o) => (
                    <button key={o.id} type="button" role="radio" aria-checked={(voice.vadEngine || 'silero') === o.id} onClick={() => setVoice({ vadEngine: o.id })}>
                      {o.label}
                    </button>
                  ))}
                </div>
              </Row>
              <Row
                title="Talk over to interrupt"
                hint={`In a call, start talking while ${name} speaks and it stops to listen. Best with headphones: from the speakers, ${name} could hear itself.`}
              >
                <Switch checked={Boolean(voice.bargeIn)} onChange={(v) => setVoice({ bargeIn: v })} />
              </Row>
              <Row title="Listen again after an answer" hint={`For the orb and the widget: the mic opens once more after ${name} answers. For a hands-free back-and-forth, start a voice call instead.`}>
                <Switch checked={voice.sttContinuous} onChange={(v) => setVoice({ sttContinuous: v })} />
              </Row>
            </div>
          </section>

          <OnThisComputer state={state} name={name} onTry={() => onTestVoice(sampleEn)} setVoice={(patch) => void setVoice(patch)} />

          {/* ---------- Cloud voices ---------- */}
          <section className="st-panel">
            <div className="st-head">
              <h2>Cloud voices</h2>
            </div>
            <p className="st-desc">Optional. Keys stay on this computer.</p>
            <div className="st-list mt-1">
              <Row
                title={
                  <span className="inline-flex items-center gap-2 flex-wrap">
                    Azure Speech
                    <span className={`st-chip ${azureConnected ? 'st-chip--sage' : ''}`}>
                      {azureConnected ? `Connected · ${creds.azureSpeechResource || creds.azureSpeechRegion}` : 'Not connected'}
                    </span>
                  </span>
                }
                hint="Official Microsoft neural voices, free F0 tier."
                wide
              >
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="st-btn st-btn--soft" onClick={() => run('azure-cli', () => window.hollo!.azureConnect())} disabled={busy !== null}>
                    {busy === 'azure-cli' ? 'Connecting…' : 'Connect via Azure CLI'}
                  </button>
                  <button type="button" className="st-btn" onClick={() => run('azure-test', () => window.hollo!.ttsTest('azure'))} disabled={busy !== null || !azureConnected}>
                    Test
                  </button>
                </div>
                <div className="st-keyrow">
                  <input
                    type="password"
                    className="st-input"
                    value={azureKey}
                    onChange={(e) => setAzureKey(e.target.value)}
                    placeholder={azureConnected ? 'Key saved — paste a new one to replace' : 'Or paste a Speech key manually'}
                  />
                  <input className="st-input" value={azureRegion} onChange={(e) => setAzureRegion(e.target.value)} placeholder="Region (e.g. westeurope)" />
                  <button
                    type="button"
                    className="st-btn"
                    onClick={() =>
                      run('azure-save', async () => {
                        await window.hollo?.updateCredentials({
                          ...(azureKey ? { azureSpeechKey: azureKey.trim() } : {}),
                          azureSpeechRegion: azureRegion.trim(),
                        });
                        setAzureKey('');
                        return { ok: true, detail: 'Azure settings saved' };
                      })
                    }
                    disabled={busy !== null}
                  >
                    Save
                  </button>
                </div>
              </Row>
              <Row
                title={
                  <span className="inline-flex items-center gap-2 flex-wrap">
                    ElevenLabs
                    <span className={`st-chip ${elevenConnected ? 'st-chip--sage' : ''}`}>{elevenConnected ? 'Key saved' : 'Not connected'}</span>
                  </span>
                }
                hint="A premium voice for greetings and short phrases. Cached, so it barely uses credits."
                wide
              >
                <div className="st-keyrow">
                  <input
                    type="password"
                    className="st-input"
                    value={elevenKey}
                    onChange={(e) => setElevenKey(e.target.value)}
                    placeholder={elevenConnected ? 'Key saved — paste a new one to replace' : 'ElevenLabs API key (optional)'}
                  />
                  <input
                    className="st-input font-mono"
                    key={voice.elevenVoiceId}
                    defaultValue={voice.elevenVoiceId}
                    onBlur={(e) => setVoice({ elevenVoiceId: e.target.value.trim() })}
                    placeholder="Voice ID"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className="st-btn"
                      onClick={() =>
                        run('eleven-save', async () => {
                          if (elevenKey) await window.hollo?.updateCredentials({ elevenLabsApiKey: elevenKey.trim() });
                          setElevenKey('');
                          return { ok: true, detail: 'ElevenLabs settings saved' };
                        })
                      }
                      disabled={busy !== null}
                    >
                      Save
                    </button>
                    <button type="button" className="st-btn" onClick={() => run('eleven-test', () => window.hollo!.ttsTest('elevenlabs'))} disabled={busy !== null || !elevenConnected}>
                      Test
                    </button>
                  </div>
                </div>
                <Switch
                  checked={voice.signatureWithEleven}
                  label="Use ElevenLabs for greetings and acknowledgements when a key is set"
                  onChange={(v) => setVoice({ signatureWithEleven: v })}
                />
              </Row>
              <Row
                title="OpenAI and Gemini voices"
                hint="Used when the voice engine above is OpenAI or Gemini. They use the API keys from Settings → Models."
                wide
              >
                <div className="st-keyrow">
                  <Select
                    label="OpenAI voice"
                    value={voice.openaiTtsVoice || 'coral'}
                    options={['coral', 'sage', 'ash', 'alloy', 'ballad', 'verse', 'shimmer', 'nova', 'onyx', 'echo', 'fable', 'marin', 'cedar'].map((v) => ({ id: v, label: `OpenAI · ${v}` }))}
                    onChange={(v) => setVoice({ openaiTtsVoice: v })}
                  />
                  <Select
                    label="Gemini voice"
                    value={voice.geminiTtsVoice || 'Kore'}
                    options={['Kore', 'Puck', 'Charon', 'Aoede', 'Leda', 'Orus', 'Zephyr', 'Fenrir', 'Sulafat', 'Achird'].map((v) => ({ id: v, label: `Gemini · ${v}` }))}
                    onChange={(v) => setVoice({ geminiTtsVoice: v })}
                  />
                  <div className="flex gap-2">
                    <button type="button" className="st-btn" onClick={() => run('openai-test', () => window.hollo!.ttsTest('openai'))} disabled={busy !== null || !creds.openaiApiKey}>
                      Test OpenAI
                    </button>
                    <button type="button" className="st-btn" onClick={() => run('gemini-test', () => window.hollo!.ttsTest('gemini'))} disabled={busy !== null || !creds.geminiApiKey}>
                      Test Gemini
                    </button>
                  </div>
                </div>
              </Row>
              <Row
                title="VoiceStudio (local)"
                hint="Optional. Hollo sends the text to VoiceStudio on this computer (its OpenAI-compatible /v1/audio/speech). Leave the voice empty for VoiceStudio's default, or paste a profile ID or name from its Voices page. Off unless chosen as the voice engine."
                wide
              >
                <div className="st-keyrow">
                  <input
                    className="st-input font-mono"
                    key={`vs-url-${voice.voiceStudioUrl || ''}`}
                    defaultValue={voice.voiceStudioUrl || ''}
                    onBlur={(e) => setVoice({ voiceStudioUrl: e.target.value.trim() })}
                    placeholder="http://127.0.0.1:3900"
                    aria-label="VoiceStudio address"
                  />
                  <input
                    className="st-input font-mono"
                    key={`vs-voice-${voice.voiceStudioVoiceId || ''}`}
                    defaultValue={voice.voiceStudioVoiceId || ''}
                    onBlur={(e) => setVoice({ voiceStudioVoiceId: e.target.value.trim() })}
                    placeholder="Voice profile (empty = default)"
                    aria-label="VoiceStudio voice ID"
                  />
                  <input
                    type="password"
                    className="st-input"
                    value={voiceStudioKey}
                    onChange={(e) => setVoiceStudioKey(e.target.value)}
                    placeholder={creds.voiceStudioApiKey ? 'Key saved — paste a new one to replace' : 'API key (if set in VoiceStudio)'}
                    aria-label="VoiceStudio API key"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className="st-btn"
                      onClick={() =>
                        run('vs-test', async () => {
                          if (voiceStudioKey) await window.hollo?.updateCredentials({ voiceStudioApiKey: voiceStudioKey.trim() });
                          setVoiceStudioKey('');
                          return window.hollo!.ttsTest('voicestudio');
                        })
                      }
                      disabled={busy !== null}
                    >
                      Save & test
                    </button>
                  </div>
                </div>
              </Row>
            </div>

            {status && (
              <div className={`st-note mt-3 ${status.ok ? 'st-note--ok' : 'st-note--err'}`}>
                {status.ok ? <CheckCircle2 strokeWidth={1.8} /> : <AlertCircle strokeWidth={1.8} />}
                <span>{status.text}</span>
              </div>
            )}
            {busy && (
              <div className="st-note mt-3">
                <Loader2 className="animate-spin" strokeWidth={1.8} /> Working…
              </div>
            )}
          </section>
        </>
      )}

      {/* ---------- Personality (shown here only outside Settings' own Personality tab) ---------- */}
      {showPersona && (
        <section className="st-panel">
          <div className="st-head">
            <h2>Personality</h2>
            {!showVoice && tryButtons}
          </div>
          <div className="st-list">
            <Row title="Style">
              <Select
                label="Style"
                value={persona.style}
                options={[
                  { id: 'companion', label: 'Companion — warm, natural, a bit of fun' },
                  { id: 'jarvis', label: 'Butler — composed, dry wit' },
                  { id: 'friendly', label: 'Friendly — warm and casual' },
                  { id: 'minimal', label: 'Minimal — crisp, no small talk' },
                ]}
                onChange={(v) => setPersona({ style: v })}
              />
            </Row>
            <Row title="Humor">
              <Select
                label="Humor"
                value={persona.humor}
                options={[
                  { id: 'dry', label: 'Dry & understated' },
                  { id: 'light', label: 'Light' },
                  { id: 'off', label: 'Off' },
                ]}
                onChange={(v) => setPersona({ humor: v })}
              />
            </Row>
            <Row title="Reply length">
              <Select
                label="Reply length"
                value={persona.replyLength}
                options={[
                  { id: 'brief', label: 'Brief' },
                  { id: 'balanced', label: 'Balanced' },
                  { id: 'detailed', label: 'Detailed' },
                ]}
                onChange={(v) => setPersona({ replyLength: v })}
              />
            </Row>
            <Row title="Call me" hint="In English and in Hebrew." wide>
              <div className="st-2col">
                <input
                  className="st-input"
                  value={addrEn}
                  onChange={(e) => setAddrEn(e.target.value)}
                  onBlur={() => setPersona({ addressAsEn: addrEn.trim() })}
                  placeholder={`${state.userName} · or "sir"`}
                  aria-label="Call me (English)"
                />
                <input
                  className="st-input"
                  dir="rtl"
                  value={addrHe}
                  onChange={(e) => setAddrHe(e.target.value)}
                  onBlur={() => setPersona({ addressAsHe: addrHe.trim() })}
                  placeholder="השם שלך בעברית"
                  aria-label="Call me (Hebrew)"
                />
              </div>
            </Row>
            <Row title="Hebrew forms" hint={`When ${name} addresses you in Hebrew.`}>
              <Select
                label="Hebrew forms when addressing me"
                value={persona.hebrewAddressForm}
                options={[
                  { id: 'masculine', label: 'Masculine (אתה)' },
                  { id: 'feminine', label: 'Feminine (את)' },
                ]}
                onChange={(v) => setPersona({ hebrewAddressForm: v })}
              />
            </Row>
            <Row title={`Greet me when ${name} starts`}>
              <Switch checked={persona.greetOnLaunch} onChange={(v) => setPersona({ greetOnLaunch: v })} />
            </Row>
            <Row title="Say “one moment” while thinking" hint="On longer voice requests.">
              <Switch checked={persona.thinkingAcks} onChange={(v) => setPersona({ thinkingAcks: v })} />
            </Row>
          </div>
        </section>
      )}
    </div>
  );
};
