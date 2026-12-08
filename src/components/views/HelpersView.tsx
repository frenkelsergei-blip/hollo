/**
 * Helpers: little assistants with a name, a job and a character that work in the background and report
 * to Hollo. Each card shows what it does, the model it thinks with, what it may read, its last report
 * and its notebook. "New helper" makes one (or just say it in the chat).
 */
import React, { useMemo, useState } from 'react';
import { BookOpen, Clock, Code2, Cpu, Globe, Loader2, Lock, MessagesSquare, Palette, Pause, Pencil, Play, Plus, RefreshCw, Search, Trash2, X } from 'lucide-react';
import type { CompanionLook, Helper, HolloAppState, ModelConfig, PrivateChatInfo, Watch } from '../../types/hollo';
import { Page } from '../ui';
import { HELPER_LOOKS, HelperAvatar, presetParts } from '../helpers/HelperAvatar';
import { CompanionPicker } from '../settings/CompanionPicker';
import '../../styles/helpers.css';

const rtl = (s?: string) => (s && /^[^A-Za-z֐-׿]*[֐-׿]/.test(s) ? 'rtl' : 'auto');

function ago(t?: number): string {
  if (!t) return 'never';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

const EVERY: Array<{ label: string; minutes: number }> = [
  { label: 'Every 30 min', minutes: 30 },
  { label: 'Every hour', minutes: 60 },
  { label: 'Every 3 hours', minutes: 180 },
  { label: 'Every 6 hours', minutes: 360 },
  { label: 'Every 12 hours', minutes: 720 },
  { label: 'Daily', minutes: 1440 },
];
const everyLabel = (m: number) => EVERY.find((x) => x.minutes === m)?.label || (m % 60 === 0 ? `Every ${m / 60} h` : `Every ${m} min`);

const STYLES: Array<{ id: Helper['reportStyle']; label: string; hint: string }> = [
  { id: 'found', label: 'Only when it finds something', hint: 'A notification and a card in the chat when it finds what you asked for.' },
  { id: 'every', label: 'Every time', hint: 'A short update in the chat after every check (a notification only when it finds something).' },
  { id: 'brief', label: 'In the morning brief', hint: 'Quiet: what it found is in your morning brief.' },
];

const EXAMPLES = [
  'Hunt for a round trip to Athens in June under $250',
  'עקוב אחרי מחיר האוזניות Sony WH-1000XM6 ותגיד לי כשהן מתחת ל־1,100 ש״ח',
  'Tell me when a new episode of my favourite podcast is out',
];

const call = (action: string, params: Record<string, unknown>) => window.hollo?.executeConnector('helpers', action, params);

const isLocal = (m: ModelConfig) => m.provider === 'ollama' || m.provider === 'lmstudio';
/** Chats Hollo may read: WhatsApp / Telegram on in Privacy, and the chat not turned Off. Groups and channels first. */
const readableChats = (state: HolloAppState): PrivateChatInfo[] => {
  const p = state.privacy;
  const off = new Set(p?.offChats || []);
  return (state.inbox?.chats || [])
    .filter((c) => !off.has(c.id) && (c.source === 'whatsapp' ? p?.whatsappEnabled : p?.telegramEnabled))
    .sort((a, b) => Number(b.isGroup || Boolean(b.isChannel)) - Number(a.isGroup || Boolean(a.isChannel)) || b.lastAt - a.lastAt);
};
const MAX_CHATS = 5;

const modelName = (models: ModelConfig[], id?: string) => {
  const m = id ? models.find((x) => x.id === id) : undefined;
  return m ? { name: (m.displayName || m.modelName).replace(/\s*\(.*\)\s*$/, ''), local: isLocal(m) } : null;
};

// ---------- A helper's card ----------

function sourceChips(h: Helper, jobs: Watch[], chatNames: Map<string, string>): React.ReactNode[] {
  const chats = [...new Set(jobs.flatMap((w) => w.chats || []))];
  const out: React.ReactNode[] = [];
  if (chats.length) {
    const names = chats.map((c) => chatNames.get(c) || 'a chat');
    out.push(
      <span key="chats" className="hlp-chip hlp-chip--private" title={`${names.join(', ')}. Read on this computer by a local model only.`}>
        <Lock size={12} /><b dir={rtl(names[0])}>{names[0]}</b>{names.length > 1 ? ` +${names.length - 1}` : ''}
      </span>
    );
  }
  if (jobs.some((w) => !w.chats?.length) || (!chats.length && !h.sources.includes('code'))) out.push(<span key="web" className="hlp-chip"><Globe size={12} />Web search</span>);
  if (h.sources.includes('code')) out.push(<span key="code" className="hlp-chip"><Code2 size={12} />Coding jobs</span>);
  return out;
}

const HelperCard: React.FC<{ h: Helper; jobs: Watch[]; models: ModelConfig[]; chatNames: Map<string, string>; onEdit: () => void }> = ({ h, jobs, models, chatNames, onEdit }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const run = async (action: string) => {
    setBusy(action);
    setNote('');
    try {
      const r = await call(action, { id: h.id });
      if (r && !r.ok) setNote(r.summary);
    } finally {
      setBusy(null);
    }
  };
  const fresh = h.lastReport && Date.now() - h.lastReport.at < 24 * 3600_000;
  const failing = jobs.find((w) => w.status === 'active' && w.lastError);
  const lastChecked = Math.max(0, ...jobs.map((w) => w.lastCheckedAt || 0));
  const model = modelName(models, h.modelId);
  const every = jobs.find((w) => w.status === 'active')?.everyMinutes;
  const pill = h.status === 'paused' ? { label: 'Paused', tone: 'off' } : failing ? { label: 'Check failed', tone: 'warn' }
    : fresh ? { label: 'Reported', tone: 'new' } : { label: 'Working', tone: 'ok' };

  return (
    <article className="hlp-card" data-status={h.status}>
      <div className="hlp-card__top">
        <HelperAvatar look={h.look} lookParts={h.lookParts} name={h.name} size={60} stand />
        <div className="hlp-card__who">
          <h3 dir={rtl(h.name)}>{h.name}</h3>
          <p dir={rtl(h.role)}>{h.role}</p>
        </div>
        <span className={`hlp-pill hlp-pill--${pill.tone}`}>{pill.tone === 'ok' && <i />}{pill.label}</span>
      </div>

      <div className="hlp-chips">
        <span className="hlp-chip"><Cpu size={12} />{model ? <><b>{model.name}</b>{model.local ? ' local' : ' cloud'}</> : <b>Automatic</b>}</span>
        {sourceChips(h, jobs, chatNames)}
        {every && <span className="hlp-chip"><Clock size={12} />{everyLabel(every)}</span>}
        {h.reportStyle !== 'found' && <span className="hlp-chip">{h.reportStyle === 'every' ? 'Reports every time' : 'Into the morning brief'}</span>}
      </div>

      {h.lastReport ? (
        <div className="hlp-last">
          <span className="hlp-kicker">Last report · {ago(h.lastReport.at)}</span>
          {h.lastReport.value && <b dir={rtl(h.lastReport.value)}>{h.lastReport.value}</b>}
          <span dir={rtl(h.lastReport.summary)}>{h.lastReport.summary}</span>
        </div>
      ) : (
        <div className="hlp-last hlp-last--empty">
          <span className="hlp-kicker">{lastChecked ? `Checked ${ago(lastChecked)}` : 'First check running'}</span>
          <span dir={rtl(jobs[0]?.lastSummary || h.job)}>{failing?.lastError || jobs[0]?.lastSummary || h.job}</span>
        </div>
      )}

      <div className="hlp-card__foot">
        <button type="button" className="hlp-link" onClick={() => setOpen(!open)} aria-expanded={open}>
          <BookOpen size={13} /> Notebook · {h.notes.length} {h.notes.length === 1 ? 'note' : 'notes'}
        </button>
        <span className="hlp-card__acts">
          {h.status === 'active' && (
            <button type="button" className="hlp-icon" title="Check now" aria-label="Check now" disabled={Boolean(busy)} onClick={() => void run('check_helper')}>
              {busy === 'check_helper' ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
            </button>
          )}
          <button type="button" className="hlp-icon" title={h.status === 'active' ? 'Pause' : 'Resume'} aria-label={h.status === 'active' ? 'Pause' : 'Resume'}
            disabled={Boolean(busy)} onClick={() => void run(h.status === 'active' ? 'pause_helper' : 'resume_helper')}>
            {h.status === 'active' ? <Pause size={15} /> : <Play size={15} />}
          </button>
          <button type="button" className="hlp-icon" title="Edit" aria-label="Edit" onClick={onEdit}><Pencil size={15} /></button>
          <button type="button" className="hlp-icon hlp-icon--danger" title="Delete" aria-label="Delete" disabled={Boolean(busy)} onClick={() => void run('delete_helper')}><Trash2 size={15} /></button>
        </span>
      </div>
      {note && <p className="hlp-note">{note}</p>}

      {open && (
        <div className="hlp-book">
          <p className="hlp-book__job" dir={rtl(h.job)}><span className="hlp-kicker">Its job</span>{h.job}</p>
          {jobs.length > 0 && (
            <ul className="hlp-book__jobs">
              {jobs.map((w) => <li key={w.id} dir={rtl(w.condition)}><b>{w.title}</b> · {w.condition}</li>)}
            </ul>
          )}
          {h.notes.length ? (
            <ol>
              {h.notes.map((n) => (
                <li key={n.at}>
                  <time>{new Date(n.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</time>
                  <span dir={rtl(n.text)}>{n.text}</span>
                </li>
              ))}
            </ol>
          ) : <p className="hlp-muted">Nothing written yet. Each check adds what it found.</p>}
        </div>
      )}
    </article>
  );
};

// ---------- New helper / edit ----------

interface FormValue { name: string; look: string; parts: CompanionLook | null; job: string; modelId: string; every: number; reportStyle: Helper['reportStyle']; reads: 'web' | 'chats'; chats: string[] }

const HelperForm: React.FC<{ state: HolloAppState; editing?: Helper; onDone: () => void }> = ({ state, editing, onDone }) => {
  const taken = (state.helpers || []).filter((h) => h.id !== editing?.id).map((h) => h.look);
  // The job that reads chats, when editing a helper that has one
  const chatJob = editing ? (state.watches || []).find((w) => w.helperId === editing.id && w.chats) : undefined;
  const allChats = useMemo(() => readableChats(state), [state.inbox?.chats, state.privacy]);
  const [chatQuery, setChatQuery] = useState('');
  const [v, setV] = useState<FormValue>(() => ({
    name: editing?.name || '',
    look: editing ? editing.look || '' : HELPER_LOOKS.find((l) => !taken.includes(l)) || HELPER_LOOKS[0],
    parts: editing?.lookParts || null,
    job: editing?.job || '',
    modelId: editing?.modelId || '',
    every: 360,
    reportStyle: editing?.reportStyle || 'found',
    reads: chatJob || (editing && editing.sources.includes('chats')) ? 'chats' : 'web',
    chats: chatJob?.chats || [],
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // The full character editor (shape, colour, ears, eyes, accessories), folded away until you want it
  const [editLook, setEditLook] = useState(Boolean(editing?.lookParts));
  const set = <K extends keyof FormValue>(k: K, value: FormValue[K]) => setV((x) => ({ ...x, [k]: value }));
  // Your chats are read on this computer only: then only local models are offered
  const models = state.models.filter((m) => (m.enabled || m.id === v.modelId) && (v.reads === 'web' || isLocal(m)));
  const shownChats = allChats.filter((c) => !chatQuery.trim() || c.name.toLowerCase().includes(chatQuery.trim().toLowerCase())).slice(0, 40);
  const toggleChat = (id: string) => setV((x) => ({
    ...x,
    chats: x.chats.includes(id) ? x.chats.filter((c) => c !== id) : x.chats.length >= MAX_CHATS ? x.chats : [...x.chats, id],
  }));
  const style = STYLES.find((s) => s.id === v.reportStyle)!;

  const save = async () => {
    if (!v.job.trim()) return setError('Write what it should do.');
    if (v.reads === 'chats' && !v.chats.length) return setError('Pick at least one chat for it to read.');
    setSaving(true);
    setError('');
    try {
      const modelId = v.reads === 'chats' && v.modelId && !models.some((m) => m.id === v.modelId) ? '' : v.modelId;
      const params = { name: v.name.trim(), look: v.look || 'none', lookParts: v.parts, job: v.job.trim(), modelId, reportStyle: v.reportStyle };
      let r = editing
        ? await call('update_helper', { id: editing.id, ...params })
        : await call('create_helper', { ...params, everyMinutes: v.every, ...(v.reads === 'chats' ? { chats: v.chats } : {}) });
      if (r?.ok && editing && chatJob && v.reads === 'chats') r = await call('set_job_chats', { watchId: chatJob.id, chats: v.chats });
      if (r && !r.ok) setError(r.summary);
      else onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="hlp-form" aria-label={editing ? `Edit ${editing.name}` : 'New helper'}>
      <div className="hlp-form__head">
        <h2>{editing ? `Edit ${editing.name}` : 'New helper'}</h2>
        <button type="button" className="hlp-icon" aria-label="Close" onClick={onDone}><X size={16} /></button>
      </div>
      <div className="hlp-form__row">
        <label className="hlp-field">
          <span className="hlp-kicker">Name</span>
          <input value={v.name} maxLength={24} dir="auto" placeholder={v.look || 'A name'} onChange={(e) => set('name', e.target.value)} />
        </label>
        <div className="hlp-field hlp-field--wide">
          <span className="hlp-kicker">Character</span>
          <div className="hlp-looks" role="radiogroup" aria-label="Character">
            {HELPER_LOOKS.map((l) => (
              <button key={l} type="button" role="radio" aria-checked={v.look === l && !v.parts} data-on={v.look === l && !v.parts ? 'true' : undefined} title={l}
                className="hlp-pick" onClick={() => setV((x) => ({ ...x, look: l, parts: null }))}>
                <HelperAvatar look={l} name={l} size={58} stand />
                <span className="hlp-pick__name">{l}</span>
              </button>
            ))}
            {v.parts && (
              <button type="button" role="radio" aria-checked data-on="true" title="Its own character" className="hlp-pick" onClick={() => setEditLook(true)}>
                <HelperAvatar look={v.look} lookParts={v.parts} name={v.name || '?'} size={58} stand />
                <span className="hlp-pick__name">Its own</span>
              </button>
            )}
            <button type="button" role="radio" aria-checked={!v.look && !v.parts} data-on={!v.look && !v.parts ? 'true' : undefined} className="hlp-pick hlp-pick--none"
              onClick={() => setV((x) => ({ ...x, look: '', parts: null }))}>
              <span className="hlp-av hlp-av--stand hlp-pick__initial" style={{ width: 58, height: 58 }}><b>{(v.name.trim()[0] || 'A').toUpperCase()}</b></span>
              <span className="hlp-pick__name">Initial</span>
            </button>
            <button type="button" className="hlp-btn hlp-btn--ghost hlp-looks__make" aria-expanded={editLook}
              onClick={() => { setEditLook(!editLook); if (!v.parts) set('parts', presetParts(v.look || HELPER_LOOKS[0])); }}>
              <Palette size={14} /> {editLook ? 'Done' : 'Make its own'}
            </button>
          </div>
        </div>
      </div>
      {editLook && v.parts && (
        <div className="hlp-editor">
          <HelperAvatar look={v.look} lookParts={v.parts} name={v.name || '?'} size={104} className="hlp-editor__preview" stand />
          <div className="hlp-editor__picker">
            <CompanionPicker look={v.parts} onChange={(next) => set('parts', next)} />
          </div>
        </div>
      )}
      <label className="hlp-field">
        <span className="hlp-kicker">Its job, in your words</span>
        <textarea rows={3} dir="auto" value={v.job} placeholder={`e.g. ${EXAMPLES[0]}`} onChange={(e) => set('job', e.target.value)} />
      </label>
      <div className="hlp-form__row">
        <div className="hlp-field">
          <span className="hlp-kicker">What it may read</span>
          <div className="hlp-seg hlp-seg--two" role="radiogroup" aria-label="What it may read">
            <button type="button" role="radio" aria-checked={v.reads === 'web'} data-on={v.reads === 'web' ? 'true' : undefined}
              disabled={Boolean(editing && chatJob)} onClick={() => set('reads', 'web')}><Globe size={14} /> The web</button>
            <button type="button" role="radio" aria-checked={v.reads === 'chats'} data-on={v.reads === 'chats' ? 'true' : undefined}
              disabled={Boolean(editing && !chatJob)} onClick={() => setV((x) => ({ ...x, reads: 'chats', every: x.every === 360 ? 30 : x.every }))}><MessagesSquare size={14} /> Your chats</button>
          </div>
          {v.reads === 'chats' && <p className="hlp-muted hlp-private"><Lock size={12} /> Read on this computer by a local model only. Nothing from your chats leaves it.</p>}
        </div>
        <label className="hlp-field">
          <span className="hlp-kicker">Thinks with</span>
          <select value={v.modelId} onChange={(e) => set('modelId', e.target.value)}>
            <option value="">{v.reads === 'chats' ? 'Automatic (on this computer)' : 'Automatic (local first)'}</option>
            {models.map((m) => <option key={m.id} value={m.id}>{m.displayName || m.modelName}{isLocal(m) ? ' · local' : ' · cloud'}</option>)}
          </select>
        </label>
        {!editing && (
          <label className="hlp-field">
            <span className="hlp-kicker">Checks</span>
            <select value={v.every} onChange={(e) => set('every', Number(e.target.value))}>
              {EVERY.map((x) => <option key={x.minutes} value={x.minutes}>{x.label}</option>)}
            </select>
          </label>
        )}
      </div>
      {v.reads === 'chats' && (
        <div className="hlp-field hlp-chats">
          <span className="hlp-kicker">Chats it reads · {v.chats.length}/{MAX_CHATS}</span>
          {allChats.length === 0 ? (
            <p className="hlp-muted">No chats to read yet. Turn on WhatsApp or Telegram in Settings → Privacy, then come back.</p>
          ) : (
            <>
              <label className="hlp-chats__search"><Search size={14} /><input value={chatQuery} dir="auto" placeholder="Find a group or channel" onChange={(e) => setChatQuery(e.target.value)} /></label>
              <ul className="hlp-chats__list">
                {shownChats.map((c) => {
                  const on = v.chats.includes(c.id);
                  return (
                    <li key={c.id}>
                      <label className="hlp-check" data-on={on ? 'true' : undefined}>
                        <input type="checkbox" checked={on} disabled={!on && v.chats.length >= MAX_CHATS} onChange={() => toggleChat(c.id)} />
                        <span dir={rtl(c.name)}>{c.name}</span>
                        <small>{c.source === 'telegram' ? (c.isChannel ? 'Telegram channel' : 'Telegram') : c.isGroup ? 'WhatsApp group' : 'WhatsApp'}</small>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      )}
      <div className="hlp-field">
        <span className="hlp-kicker">How it reports to {state.assistantName || 'Hollo'}</span>
        <div className="hlp-seg" role="radiogroup">
          {STYLES.map((s) => (
            <button key={s.id} type="button" role="radio" aria-checked={v.reportStyle === s.id} data-on={v.reportStyle === s.id ? 'true' : undefined} onClick={() => set('reportStyle', s.id)}>{s.label}</button>
          ))}
        </div>
        <p className="hlp-muted">{style.hint}</p>
      </div>
      {error && <p className="hlp-note" role="alert">{error}</p>}
      <div className="hlp-form__btns">
        <button type="button" className="hlp-btn hlp-btn--pri" disabled={saving} onClick={() => void save()}>
          {saving && <Loader2 size={14} className="animate-spin" />}{editing ? 'Save' : `Start ${v.name.trim() || v.look || 'helper'}`}
        </button>
        <button type="button" className="hlp-btn hlp-btn--ghost" onClick={onDone}>Cancel</button>
      </div>
    </section>
  );
};

// ---------- The screen ----------

/** Before you have helpers, the header shows who you could hire */
const HERO_PREVIEW: Array<Pick<Helper, 'id' | 'name' | 'look' | 'lookParts' | 'status'>> = [
  { id: 'p-zip', name: 'Zip', look: 'Zip', status: 'active' },
  { id: 'p-moss', name: 'Moss', look: 'Moss', status: 'active' },
  { id: 'p-plum', name: 'Plum', look: 'Plum', status: 'active' },
];

export const HelpersView: React.FC<{ state: HolloAppState }> = ({ state }) => {
  const [form, setForm] = useState<'new' | string | null>(null);
  const helpers = state.helpers || [];
  const jobs = useMemo(() => {
    const out: Record<string, Watch[]> = {};
    for (const w of state.watches || []) if (w.helperId) (out[w.helperId] ||= []).push(w);
    return out;
  }, [state.watches]);
  const assistant = state.assistantName || 'Hollo';
  const working = helpers.filter((h) => h.status === 'active').length;
  const editing = form && form !== 'new' ? helpers.find((h) => h.id === form) : undefined;
  const chatNames = useMemo(() => new Map((state.inbox?.chats || []).map((c) => [c.id, c.name])), [state.inbox?.chats]);

  return (
    <Page>
      <section className="hlp-hero" aria-label="Your helpers">
        <div className="hlp-hero__text">
          <span className="hlp-kicker">{helpers.length ? `Your team · ${working} working` : 'Your team'}</span>
          <h1>Helpers</h1>
          <p>Little assistants that work in the background and report to {assistant}. Each has a name, a job, the model it thinks with, and only what you let it read.</p>
          {!form && <button type="button" className="hlp-btn hlp-btn--pri" onClick={() => setForm('new')}><Plus size={15} /> New helper</button>}
        </div>
        <div className="hlp-stage" data-empty={helpers.length ? undefined : 'true'} aria-hidden>
          {(helpers.length ? helpers.slice(0, 5) : HERO_PREVIEW).map((h, i) => (
            <span key={h.id} className="hlp-stage__one" style={{ '--i': i } as React.CSSProperties} data-paused={h.status === 'paused' ? 'true' : undefined}>
              <HelperAvatar look={h.look} lookParts={h.lookParts} name={h.name} size={i === 0 ? 76 : 62} stand />
              <span dir={rtl(h.name)}>{h.name}</span>
            </span>
          ))}
        </div>
      </section>
      {form && <HelperForm key={form} state={state} editing={editing} onDone={() => setForm(null)} />}
      {helpers.length === 0 && !form ? (
        <div className="hlp-empty">
          <p>Make one here, or just say it in the chat:</p>
          <p className="hlp-empty__say">“Create a helper called Zip to hunt flights to Athens in June under $250”</p>
          <p className="hlp-empty__say" dir="rtl">״תיצור לי עוזר בשם זיפ שיעקוב אחרי טיסות לאתונה ביוני מתחת ל־900 ש״ח״</p>
          <p className="hlp-empty__say" dir="rtl">״תיצור לי עוזר שיקרא את קבוצת ההורים ויגיד לי על טיולים ותשלומים״</p>
          <p className="hlp-empty__say">“Pixel, fix the failing tests in hollo”</p>
        </div>
      ) : (
        <div className="hlp-grid">
          {helpers.map((h) => <HelperCard key={h.id} h={h} jobs={jobs[h.id] || []} models={state.models} chatNames={chatNames} onEdit={() => setForm(h.id)} />)}
        </div>
      )}
    </Page>
  );
};
