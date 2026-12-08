/**
 * Personality settings — persona cards, range fields for tone and a "Try it live" playground
 * that asks the model to answer with the current (even unsaved) personality.
 * Every change saves immediately via `window.hollo.updatePersona(patch)`.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Check, Coffee, Crown, Feather, Loader2, MessageSquare, MessagesSquare, Send, Sparkles, Volume2 } from 'lucide-react';
import { HolloMark } from '../HolloMark';
import { HolloAppState, PersonaSettings, PersonaStyle } from '../../types/hollo';
import { Switch, TextInput } from '../ui';
import { assistantNameOf } from '../../utils/assistantName';
import { hebrewNameOf } from '../../../electron/engine/assistantNames';


type Humor = PersonaSettings['humor'];
type ReplyLength = PersonaSettings['replyLength'];
type AddressForm = PersonaSettings['hebrewAddressForm'];

const STYLES: Array<{
  id: PersonaStyle;
  name: string;
  tagline: string;
  description: string;
  icon: React.FC<{ className?: string; strokeWidth?: number }>;
  example: (name: string) => string;
}> = [
  {
    id: 'companion',
    name: 'Companion',
    tagline: 'Warm · natural · a bit of fun',
    description: 'Talks like a person: short when it’s a fact, chattier when you are, a joke now and then, asks back sometimes.',
    icon: MessagesSquare,
    example: (n) => `Your 9 o’clock moved to 10, ${n} — so, a real breakfast for once?`,
  },
  {
    id: 'jarvis',
    name: 'Butler',
    tagline: 'Composed · dry wit',
    description: 'Jarvis-like. Polished, unflappable, quietly anticipates what you need next.',
    icon: Crown,
    example: (n) => `Good evening, ${n}. Your 9 o’clock has moved to 10 — I took the liberty of keeping the coffee warm.`,
  },
  {
    id: 'friendly',
    name: 'Friendly',
    tagline: 'Warm · casual',
    description: 'Like a helpful friend. Relaxed, encouraging, happy to chat for a moment.',
    icon: Coffee,
    example: (n) => `Hey ${n}! Quick heads-up — your 9 o’clock got pushed to 10, so you’ve got time for a proper breakfast.`,
  },
  {
    id: 'minimal',
    name: 'Minimal',
    tagline: 'Crisp · no small talk',
    description: 'Straight to the point. Facts first, nothing extra.',
    icon: Feather,
    example: () => `9:00 meeting moved to 10:00.`,
  },
];

const HUMOR: Array<{ id: Humor; label: string; description: string }> = [
  { id: 'off', label: 'Off', description: 'Strictly business — no jokes, no asides.' },
  { id: 'light', label: 'Light', description: 'An occasional friendly quip when the moment allows.' },
  { id: 'dry', label: 'Dry', description: 'Understated, deadpan wit — British-butler territory.' },
];

const LENGTH: Array<{ id: ReplyLength; label: string; description: string; bars: number }> = [
  { id: 'brief', label: 'Brief', description: 'One or two sentences. Ideal for voice.', bars: 1 },
  { id: 'balanced', label: 'Balanced', description: 'Short answer first, a little context when useful.', bars: 2 },
  { id: 'detailed', label: 'Detailed', description: 'Thorough explanations with steps and options.', bars: 3 },
];

const SAMPLES: Array<{ text: string; he?: boolean }> = [
  { text: 'Introduce yourself' },
  { text: 'What’s the plan today?' },
  { text: 'Tell me something interesting' },
  { text: 'I’m running late for a meeting' },
  { text: 'בוקר טוב, מה שלומך?', he: true },
  { text: 'מה התוכניות שלי היום?', he: true },
];

// ---------- building blocks ----------

const Row: React.FC<{ title: React.ReactNode; hint?: React.ReactNode; children: React.ReactNode; wide?: boolean }> = ({ title, hint, children, wide }) => (
  <div className={`st-row${wide ? ' st-row--wide' : ''}`}>
    <div className="st-row__copy">
      <strong>{title}</strong>
      {hint && <span>{hint}</span>}
    </div>
    <div className="st-row__end">{children}</div>
  </div>
);

/** A three-stop range field for an ordered choice (e.g. humor off → light → dry). */
function StepRange<T extends string>(props: {
  label: string;
  value: T;
  options: Array<{ id: T; label: string }>;
  ends: [string, string];
  onChange: (v: T) => void;
}) {
  const idx = Math.max(0, props.options.findIndex((o) => o.id === props.value));
  return (
    <>
      <div className="st-range-field">
        <input
          type="range"
          className="st-range"
          aria-label={props.label}
          aria-valuetext={props.options[idx]?.label}
          min={0}
          max={props.options.length - 1}
          step={1}
          value={idx}
          onChange={(e) => props.onChange(props.options[Number(e.target.value)].id)}
        />
        <span className="st-range-field__ends" aria-hidden>
          <span>{props.ends[0]}</span>
          <span>{props.ends[1]}</span>
        </span>
      </div>
      <span className="st-value" style={{ minWidth: 64 }}>
        {props.options[idx]?.label}
      </span>
    </>
  );
}

interface TryResult {
  id: number;
  question: string;
  text?: string;
  model?: string;
  error?: string;
  label: string;
  spoken: boolean;
}

/** "What should your assistant be called?" — a name field with an explicit Save. */
const AssistantNameRow: React.FC<{ state: HolloAppState }> = ({ state }) => {
  const current = assistantNameOf(state);
  const [value, setValue] = useState(current);
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setValue(current);
  }, [current]);
  const clean = value.trim();
  const dirty = clean.length > 0 && clean !== current;
  const submit = async () => {
    if (!dirty || status === 'saving') return;
    setStatus('saving');
    try {
      await window.hollo?.setAssistantName?.(clean);
      setStatus('saved');
    } catch {
      setStatus('error');
    }
  };
  return (
    <Row title="Your companion’s name" hint="The app stays Hollo; your companion can have any name. It answers to it, and you wake it with “Hey” and its name. Leave it as Hollo if you like." wide>
      <form
        className="st-namefield"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <span className="studio-name-mark st-name-mark" dir="auto" aria-hidden>
          {clean || 'Hollo'}
          <span>.</span>
        </span>
        <input
          className="st-input st-input--name"
          dir="auto"
          maxLength={32}
          aria-label="Your companion’s name"
          placeholder="Hollo"
          value={value}
          onFocus={() => (focused.current = true)}
          onBlur={() => (focused.current = false)}
          onChange={(e) => {
            setValue(e.target.value);
            if (status !== 'saving') setStatus('idle');
          }}
        />
        <button type="submit" className="st-btn st-btn--primary" disabled={!dirty || status === 'saving'}>
          {status === 'saving' ? <Loader2 className="animate-spin" strokeWidth={1.8} /> : null}
          Save
        </button>
        {status === 'saved' && !dirty && (
          <span className="st-note st-note--ok">
            <Check strokeWidth={2} /> Saved
          </span>
        )}
        {status === 'error' && <span className="st-note st-note--err">Couldn’t save — try again</span>}
      </form>
    </Row>
  );
};

// ---------- page ----------

export const PersonalitySettings: React.FC<{ state: HolloAppState; onTestVoice: (text: string) => void }> = ({ state, onTestVoice }) => {
  const [draft, setDraft] = useState<PersonaSettings>(state.persona);
  const editing = useRef<{ en: boolean; he: boolean }>({ en: false, he: false });
  const saveTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  // Follow saved settings, but never clobber a name field the user is typing in.
  useEffect(() => {
    setDraft((prev) => ({
      ...state.persona,
      addressAsEn: editing.current.en ? prev.addressAsEn : state.persona.addressAsEn,
      addressAsHe: editing.current.he ? prev.addressAsHe : state.persona.addressAsHe,
    }));
  }, [state.persona]);

  useEffect(() => {
    const timers = saveTimers.current;
    return () => Object.values(timers).forEach(clearTimeout);
  }, []);

  const save = (patch: Partial<PersonaSettings>) => {
    setDraft((d) => ({ ...d, ...patch }));
    void window.hollo?.updatePersona(patch);
  };

  const saveTextSoon = (key: 'addressAsEn' | 'addressAsHe', value: string) => {
    setDraft((d) => ({ ...d, [key]: value }));
    clearTimeout(saveTimers.current[key]);
    saveTimers.current[key] = setTimeout(() => void window.hollo?.updatePersona({ [key]: value.trim() }), 700);
  };

  const saveTextNow = (key: 'addressAsEn' | 'addressAsHe') => {
    clearTimeout(saveTimers.current[key]);
    const value = draft[key].trim();
    if (value !== state.persona[key]) void window.hollo?.updatePersona({ [key]: value });
  };

  const assistant = assistantNameOf(state);
  const assistantHe = hebrewNameOf(assistant);
  const nameEn = draft.addressAsEn.trim() || state.userName || 'sir';
  const nameHe = draft.addressAsHe.trim() || nameEn;
  const styleMeta = STYLES.find((s) => s.id === draft.style) || STYLES[0];
  const humorMeta = HUMOR.find((h) => h.id === draft.humor) || HUMOR[0];
  const lengthMeta = LENGTH.find((l) => l.id === draft.replyLength) || LENGTH[1];

  // ---------- Try it live ----------
  const [question, setQuestion] = useState('');
  const [spoken, setSpoken] = useState(false);
  const [pending, setPending] = useState<{ question: string; startedAt: number } | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [results, setResults] = useState<TryResult[]>([]);
  const seq = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!pending) return;
    setElapsed(0);
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - pending.startedAt) / 1000)), 500);
    return () => clearInterval(t);
  }, [pending]);

  const tryIt = async (q?: string) => {
    const text = (q ?? question).trim();
    if (!text || pending || !window.hollo?.personaPreview) return;
    if (q) setQuestion(q);
    const id = ++seq.current;
    const label = `${styleMeta.name} · humor ${humorMeta.label.toLowerCase()} · ${lengthMeta.label.toLowerCase()}`;
    const persona = { ...draft, addressAsEn: draft.addressAsEn.trim(), addressAsHe: draft.addressAsHe.trim() };
    setPending({ question: text, startedAt: Date.now() });
    try {
      const res = await window.hollo.personaPreview(text, persona, spoken);
      if (!mounted.current) return;
      setResults((r) => [{ id, question: text, text: res.text, model: res.model, label, spoken }, ...r].slice(0, 4));
    } catch (err) {
      if (!mounted.current) return;
      setResults((r) => [{ id, question: text, error: err instanceof Error ? err.message : String(err), label, spoken }, ...r].slice(0, 4));
    } finally {
      if (mounted.current) setPending(null);
    }
  };

  const summary = (() => {
    const tone =
      draft.style === 'companion' ? 'a warm, natural, sometimes funny companion' : draft.style === 'jarvis' ? 'a composed, butler-like assistant' : draft.style === 'friendly' ? 'a warm, casual companion' : 'a crisp, no-nonsense assistant';
    const humor = draft.humor === 'off' ? 'no jokes' : draft.humor === 'light' ? 'a light touch of humor' : 'a dry, understated wit';
    const len = draft.replyLength === 'brief' ? 'keeps replies short' : draft.replyLength === 'balanced' ? 'keeps replies balanced' : 'goes into detail';
    return `${assistant} acts as ${tone} with ${humor}, ${len}, and calls you “${nameEn}” — “${nameHe}” in Hebrew (${
      draft.hebrewAddressForm === 'feminine' ? 'feminine forms' : 'masculine forms'
    }).`;
  })();

  return (
    <div className="st-stack">
      {/* ---------- Name and tone ---------- */}
      <section className="st-panel">
        <div className="st-head">
          <h2>Personality</h2>
        </div>
        <div className="st-list">
          <AssistantNameRow state={state} />
          <Row title="Humor" hint={humorMeta.description}>
            <StepRange<Humor> label="Humor" value={draft.humor} options={HUMOR} ends={['Serious', 'Witty']} onChange={(v) => save({ humor: v })} />
          </Row>
          <Row title="Reply length" hint={lengthMeta.description}>
            <StepRange<ReplyLength>
              label="Reply length"
              value={draft.replyLength}
              options={LENGTH}
              ends={['Brief', 'Thorough']}
              onChange={(v) => save({ replyLength: v })}
            />
          </Row>
        </div>
      </section>

      {/* ---------- Style ---------- */}
      <section className="st-panel">
        <div className="st-head">
          <h2>Style</h2>
          <span className="st-chip st-chip--rose">{styleMeta.name}</span>
        </div>
        <div className="st-summary mt-2">
          <Sparkles className="w-4 h-4 mt-1 shrink-0" strokeWidth={1.6} style={{ color: 'var(--accent-primary)' }} />
          <p dir="auto" className="m-0">
            {summary}
          </p>
        </div>
        <div className="st-personas" role="radiogroup" aria-label="Style">
          {STYLES.map((s) => {
            const active = draft.style === s.id;
            const Icon = s.icon;
            return (
              <button key={s.id} type="button" role="radio" aria-checked={active} aria-pressed={active} onClick={() => save({ style: s.id })} className="st-persona">
                <span className="st-persona__top">
                  <span className={`st-glyph ${active ? 'st-glyph--rose' : ''}`}>
                    <Icon className="w-[19px] h-[19px]" strokeWidth={1.6} />
                  </span>
                  {active && (
                    <span className="st-chip st-chip--rose">
                      <Check className="w-3 h-3" strokeWidth={2.2} /> In use
                    </span>
                  )}
                </span>
                <span>
                  <span className="st-persona__name block">{s.name}</span>
                  <span className="st-persona__tag block">{s.tagline}</span>
                </span>
                <span className="st-persona__desc">{s.description}</span>
                <span className="st-persona__quote" dir="auto">
                  “{s.example(nameEn)}”
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* ---------- How Hollo addresses you ---------- */}
      <section className="st-panel">
        <div className="st-head">
          <h2>How {assistant} addresses you</h2>
        </div>
        <div className="st-list">
          <Row title="Call me" hint="In English and in Hebrew. Leave empty to use your name." wide>
            <div className="st-2col">
              <TextInput
                aria-label="Call me (English)"
                value={draft.addressAsEn}
                onFocus={() => (editing.current.en = true)}
                onBlur={() => {
                  editing.current.en = false;
                  saveTextNow('addressAsEn');
                }}
                onChange={(e) => saveTextSoon('addressAsEn', e.target.value)}
                placeholder={`${state.userName || 'Your name'} · or “sir”`}
              />
              <TextInput
                aria-label="Call me (Hebrew)"
                dir="rtl"
                value={draft.addressAsHe}
                onFocus={() => (editing.current.he = true)}
                onBlur={() => {
                  editing.current.he = false;
                  saveTextNow('addressAsHe');
                }}
                onChange={(e) => saveTextSoon('addressAsHe', e.target.value)}
                placeholder="השם שלך בעברית"
              />
            </div>
          </Row>
          <Row title="Hebrew forms" hint={`Which forms ${assistant} uses when it speaks to you in Hebrew.`}>
            <div className="st-seg" role="radiogroup" aria-label="Hebrew forms">
              {(
                [
                  { id: 'masculine', label: 'Masculine', he: 'אתה' },
                  { id: 'feminine', label: 'Feminine', he: 'את' },
                ] as Array<{ id: AddressForm; label: string; he: string }>
              ).map((o) => (
                <button key={o.id} type="button" role="radio" aria-checked={draft.hebrewAddressForm === o.id} onClick={() => save({ hebrewAddressForm: o.id })}>
                  {o.label} · <span lang="he">{o.he}</span>
                </button>
              ))}
            </div>
          </Row>
          <Row title={`Greet me when ${assistant} starts`} hint="A short spoken hello with the time of day.">
            <Switch checked={draft.greetOnLaunch} onChange={(v) => save({ greetOnLaunch: v })} />
          </Row>
          <Row title="Say “one moment” while thinking" hint="A quick acknowledgement on longer voice requests.">
            <Switch checked={draft.thinkingAcks} onChange={(v) => save({ thinkingAcks: v })} />
          </Row>
          <Row title="Suggestions during the day" hint={`${assistant} brings things up in the chat: someone waiting for a reply, a deal, a game tonight, an event to add. Each comes with a button to do it.`}>
            <div className="st-seg" role="radiogroup" aria-label="Suggestions during the day">
              {([['off', 'Off'], ['few', 'A few'], ['often', 'Often']] as const).map(([id, label]) => (
                <button key={id} type="button" role="radio" aria-checked={(draft.proactive ?? 'often') === id} onClick={() => save({ proactive: id })}>{label}</button>
              ))}
            </div>
          </Row>
        </div>
      </section>

      {/* ---------- Try it live ---------- */}
      <section className="st-panel">
        <div className="st-head">
          <h2>Try it live</h2>
          <Switch checked={spoken} onChange={setSpoken} label="Spoken style" hint="Answer as if replying by voice" />
        </div>
        <p className="st-desc">Ask anything — {assistant} answers with the personality above. Change a setting and try again to compare.</p>

        <div className="st-pills mt-3">
          {SAMPLES.map((s) => (
            <button
              key={s.text}
              type="button"
              dir={s.he ? 'rtl' : 'auto'}
              lang={s.he ? 'he' : undefined}
              disabled={pending !== null}
              aria-pressed={question === s.text}
              onClick={() => void tryIt(s.text)}
              className="st-pill"
            >
              {s.text}
            </button>
          ))}
        </div>

        <form
          className="st-try mt-3"
          onSubmit={(e) => {
            e.preventDefault();
            void tryIt();
          }}
        >
          <input
            className="st-input"
            dir="auto"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={`Ask ${assistant} something… / שאל את ${assistantHe} משהו…`}
            aria-label={`Ask ${assistant} something`}
          />
          <button type="submit" className="st-btn st-btn--primary" disabled={!question.trim() || pending !== null} style={{ minHeight: 40 }}>
            {pending ? <Loader2 className="animate-spin" strokeWidth={1.8} /> : <Send strokeWidth={1.8} />}
            Try
          </button>
        </form>

        {(pending || results.length > 0) && (
          <div className="st-thread mt-4">
            {pending && (
              <div className="st-turn">
                <UserBubble text={pending.question} />
                <div className="st-reply">
                  <HolloAvatar />
                  <div className="st-reply__body">
                    <div className="st-bubble-orion inline-flex items-center gap-3" style={{ color: 'var(--muted, var(--text-secondary))' }}>
                      <span className="st-typing" aria-hidden>
                        <i />
                        <i />
                        <i />
                      </span>
                      <span>
                        Composing as {styleMeta.name}… <span className="tabular-nums">{elapsed}s</span>
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}
            {results.map((r, i) => (
              <div key={r.id} className={`st-turn${i === 0 && !pending ? '' : ' st-turn--old'}`}>
                <UserBubble text={r.question} />
                <div className="st-reply">
                  <HolloAvatar />
                  <div className="st-reply__body">
                    <div className={`st-bubble-orion${r.error ? ' st-bubble-orion--err' : ''}`} dir="auto">
                      {r.error ? `Couldn’t get a preview: ${r.error}` : r.text}
                    </div>
                    <div className="st-reply__meta">
                      {r.model && <span className="st-chip font-mono">{r.model}</span>}
                      <span>
                        {r.label}
                        {r.spoken ? ' · spoken' : ''}
                      </span>
                      {r.text && (
                        <button type="button" className="st-btn st-btn--soft ms-auto" style={{ minHeight: 30 }} onClick={() => onTestVoice(r.text!)}>
                          <Volume2 strokeWidth={1.8} />
                          Hear it
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {!pending && results.length === 0 && (
          <div className="st-note mt-3">
            <MessageSquare strokeWidth={1.6} />
            Pick a sample above or type your own — replies take a few seconds.
          </div>
        )}
      </section>
    </div>
  );
};

const UserBubble: React.FC<{ text: string }> = ({ text }) => (
  <div className="st-bubble-me" dir="auto">
    {text}
  </div>
);

const HolloAvatar: React.FC = () => (
  <span className="st-reply__mark" aria-hidden>
    <HolloMark size={18} />
  </span>
);
