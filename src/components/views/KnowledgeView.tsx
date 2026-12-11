import { MarkdownText } from '../MarkdownText';
import { MOD_KEY } from '../../utils/platform';
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Brain,
  Briefcase,
  Check,
  ChevronLeft,
  ChevronRight,
  FolderGit2,
  FolderOpen,
  Heart,
  HeartPulse,
  Loader2,
  MapPin,
  MessageCircleQuestion,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  StickyNote,
  Target,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import { MemoryCategory, MemoryItem, HolloAppState } from '../../types/hollo';
import { Button, Page, PageHeader, Section, Switch, TextArea } from '../ui';
import { assistantNameOf, useAssistantName } from '../../utils/assistantName';

export const CATEGORY_LABEL: Record<MemoryCategory, string> = {
  identity: 'Who you are',
  family: 'Family & people',
  work: 'Work',
  projects: 'Projects',
  routine: 'Routine & places',
  preferences: 'Preferences',
  health: 'Health & fitness',
  interests: 'Interests & hobbies',
  goals: 'Goals',
  other: 'Other',
};
const CATEGORIES = Object.keys(CATEGORY_LABEL) as MemoryCategory[];

/** Studio tone per topic — matches the concept's rose / sage / sand / lilac glyphs. */
export type BrainTone = 'rose' | 'sage' | 'sand' | 'lilac' | 'plain';
export const CATEGORY_TONE: Record<MemoryCategory, BrainTone> = {
  identity: 'rose',
  family: 'sage',
  work: 'plain',
  projects: 'sand',
  routine: 'lilac',
  preferences: 'rose',
  health: 'sage',
  interests: 'lilac',
  goals: 'sand',
  other: 'plain',
};
export const CATEGORY_ICON: Record<MemoryCategory, React.FC<{ size?: number; strokeWidth?: number }>> = {
  identity: User,
  family: Users,
  work: Briefcase,
  projects: FolderGit2,
  routine: MapPin,
  preferences: SlidersHorizontal,
  health: HeartPulse,
  interests: Heart,
  goals: Target,
  other: StickyNote,
};

export const SOURCE_LABEL: Record<string, string> = {
  manual: 'Added by you',
  interview: 'Interview',
  conversation: 'Learned in chat',
  projects: 'From your projects',
  import: 'Starter note',
  chatgpt: 'From ChatGPT',
  wiki: 'Wiki page',
};

/** Square glyph with a Studio tone (or a round initial avatar). */
export const BrainGlyph: React.FC<{ category?: MemoryCategory; tone?: BrainTone; icon?: React.ReactNode; initial?: string; small?: boolean }> = ({
  category,
  tone,
  icon,
  initial,
  small,
}) => {
  const t = tone || (category ? CATEGORY_TONE[category] : 'plain');
  const Icon = category ? CATEGORY_ICON[category] : StickyNote;
  return (
    <span className={`brain-glyph${initial ? ' brain-glyph--avatar' : ''}${small ? ' brain-glyph--sm' : ''}`} data-tone={t} aria-hidden="true">
      {initial ? initial.slice(0, 1).toUpperCase() : icon || <Icon size={small ? 15 : 18} strokeWidth={1.6} />}
    </span>
  );
};

/** "Today · 08:48", "Yesterday", "3 Dec" */
export function relativeDay(ts?: number): string {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  const today = new Date();
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((startOf(today) - startOf(d)) / 86400000);
  const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  if (diff === 0) return `Today · ${time}`;
  if (diff === 1) return 'Yesterday';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) });
}

interface InterviewQuestion {
  id: string;
  category: MemoryCategory;
  label: string;
  question: string;
  hint?: string;
  pin?: boolean;
}

const QUESTIONS: InterviewQuestion[] = [
  { id: 'intro', category: 'identity', label: 'About me', question: 'Tell me about yourself in a sentence or two.', hint: 'Anything you’d tell a new assistant on day one.', pin: true },
  { id: 'work', category: 'work', label: 'Work', question: 'What do you do for work, and what are you focused on these days?' },
  { id: 'people', category: 'family', label: 'Important people', question: 'Who are the important people in your life?', hint: 'Partner, kids, family, close friends — names help me understand you.', pin: true },
  { id: 'weekday', category: 'routine', label: 'Typical weekday', question: 'What does a typical weekday look like for you?' },
  { id: 'places', category: 'routine', label: 'Places', question: 'Where do you live, and where do you usually go?', hint: 'Work, gym, kids’ school, favorite places…' },
  { id: 'style', category: 'preferences', label: 'How to talk to me', question: 'How do you like me to communicate with you?', hint: 'Short and direct? Detailed? Hebrew or English? Humor?', pin: true },
  { id: 'fun', category: 'interests', label: 'For fun', question: 'What do you do for fun — hobbies, sports, shows, games?' },
  { id: 'music', category: 'interests', label: 'Music', question: 'What music do you like? Any favorite artists or playlists?' },
  { id: 'food', category: 'preferences', label: 'Food', question: 'Food: favorites, dislikes, diet or allergies?' },
  { id: 'health', category: 'health', label: 'Health & fitness', question: 'Any fitness or health routines I should keep in mind?' },
  { id: 'goals', category: 'goals', label: 'Goals', question: 'What are your goals for the next few months?' },
  { id: 'projects', category: 'projects', label: 'Projects that matter', question: 'Which of your projects matter most to you right now, and why?' },
  { id: 'tools', category: 'preferences', label: 'Everyday tools', question: 'Which tools and apps do you use every day?' },
  { id: 'rules', category: 'preferences', label: 'Always / never', question: 'Anything I should always remember — or never do?', pin: true },
];
export const INTERVIEW_TOTAL = QUESTIONS.length;

// ---------- Interview ----------

const Interview: React.FC<{ state: HolloAppState; onClose: () => void }> = ({ state, onClose }) => {
  const assistant = assistantNameOf(state);
  const done = new Set(state.brain?.interviewDone || []);
  const queue = QUESTIONS.filter((q) => !done.has(q.id));
  const [i, setI] = useState(0);
  const [answer, setAnswer] = useState('');
  const [saving, setSaving] = useState(false);
  const q = queue[i];
  const answeredCount = QUESTIONS.length - queue.length + i;

  const markDone = async (id: string) => {
    const next = Array.from(new Set([...(state.brain?.interviewDone || []), id]));
    await window.hollo?.updateBrain({ interviewDone: next });
  };

  const save = async () => {
    if (!q) return;
    setSaving(true);
    try {
      if (answer.trim()) {
        await window.hollo?.brainSaveFacts([{ title: q.label, content: answer.trim(), category: q.category }], 'interview', Boolean(q.pin));
      }
      await markDone(q.id);
      setAnswer('');
      setI((n) => n + 1);
    } finally {
      setSaving(false);
    }
  };

  if (!q) {
    return (
      <section className="brain-panel brain-interview">
        <div className="brain-section-head">
          <h2>That’s everything for now</h2>
        </div>
        <p className="brain-muted">Thank you! {assistant} will keep learning from your conversations. You can redo the interview anytime.</p>
        <div className="brain-button-row">
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
          <Button variant="ghost" onClick={() => window.hollo?.updateBrain({ interviewDone: [] })}>
            Start over
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section className="brain-panel brain-interview">
      <div className="brain-interview__top">
        <span className="brain-eyebrow">
          <MessageCircleQuestion size={14} strokeWidth={1.6} />
          Getting to know you · {answeredCount + 1} of {QUESTIONS.length}
        </span>
        <button type="button" onClick={onClose} className="brain-icon-btn" title="Close" aria-label="Close interview">
          <X size={17} strokeWidth={1.6} />
        </button>
      </div>
      <div className="brain-progress" aria-hidden="true">
        <span style={{ width: `${(answeredCount / QUESTIONS.length) * 100}%` }} />
      </div>
      <div>
        <h2 className="brain-interview__q">{q.question}</h2>
        {q.hint && <p className="brain-muted brain-small">{q.hint} Answer in English or Hebrew.</p>}
      </div>
      <TextArea
        rows={4}
        autoFocus
        value={answer}
        dir="auto"
        onChange={(e) => setAnswer(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void save();
        }}
        placeholder={`Type your answer… (${MOD_KEY}↵ to continue)`}
      />
      <div className="brain-interview__foot">
        <span className="brain-muted brain-small">
          Saved to “{CATEGORY_LABEL[q.category]}”{q.pin ? ' · always kept in mind' : ''}
        </span>
        <div className="brain-button-row">
          <Button variant="ghost" onClick={() => void markDone(q.id).then(() => setI((n) => n + 1))} disabled={saving}>
            Skip
          </Button>
          <Button variant="primary" onClick={() => void save()} disabled={saving} icon={saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}>
            {answer.trim() ? 'Save & next' : 'Next'}
          </Button>
        </div>
      </div>
    </section>
  );
};

// ---------- Modal (concept .modal) ----------

/** Studio modal: serif title, close button, Esc / backdrop to close. Rendered on <body>. */
export const BrainModal: React.FC<{
  title: React.ReactNode;
  onClose: () => void;
  /** Blocks closing (e.g. while an import runs) */
  busy?: boolean;
  wide?: boolean;
  label?: string;
  children: React.ReactNode;
}> = ({ title, onClose, busy, wide, label, children }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);
  return createPortal(
    <div className="brain-modal-backdrop phone-sheet-scrim" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className={`brain-modal phone-sheet${wide ? ' brain-modal--wide' : ''}`} role="dialog" aria-modal="true" aria-label={label || (typeof title === 'string' ? title : undefined)}>
        <header>
          <h2 dir="auto">{title}</h2>
          <button type="button" className="brain-icon-btn" onClick={onClose} disabled={busy} aria-label="Close dialog" title="Close">
            <X size={19} strokeWidth={1.6} />
          </button>
        </header>
        {children}
      </div>
    </div>,
    document.body
  );
};

// ---------- Item row (concept ruled list row → opens the item dialog) ----------

const firstLine = (text: string) =>
  text
    .split('\n')
    .map((l) => l.replace(/^[#>*\-\s]+/, '').trim())
    .find(Boolean) || '';

const ItemRow: React.FC<{ m: MemoryItem; person?: boolean; detail: string; onOpen: () => void }> = ({ m, person, detail, onOpen }) => {
  const cat = m.category || 'other';
  return (
    <button type="button" className="brain-row brain-row--item" onClick={onOpen} aria-label={`View ${m.title}`}>
      {person ? <BrainGlyph initial={m.title} tone={CATEGORY_TONE[cat]} /> : <BrainGlyph category={cat} />}
      <span className="brain-row__copy">
        <strong dir="auto">{m.title}</strong>
        {detail && <span dir="auto">{detail}</span>}
      </span>
      <span className="brain-row__end">
        {m.pinned && (
          <span className="brain-chip brain-chip--pin" data-tone="rose">
            Always in mind
          </span>
        )}
        <span className="brain-chevron" aria-hidden="true">
          <ChevronRight size={19} strokeWidth={1.6} />
        </span>
      </span>
    </button>
  );
};

// ---------- Item dialog: read, edit, pin or forget one note ----------

const formatDay = (ts?: number) => (ts ? new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');

export const NoteDialog: React.FC<{ m: MemoryItem; onClose: () => void }> = ({ m, onClose }) => {
  const assistant = useAssistantName();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(m.title);
  const [content, setContent] = useState(m.content);
  const [category, setCategory] = useState<MemoryCategory>(m.category || 'other');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!editing) {
      setTitle(m.title);
      setContent(m.content);
      setCategory(m.category || 'other');
    }
  }, [m, editing]);
  const cat = m.category || 'other';
  const added = formatDay(m.createdAt);
  const updated = m.updatedAt && m.updatedAt - (m.createdAt || 0) > 60_000 ? formatDay(m.updatedAt) : '';

  if (editing) {
    return (
      <BrainModal title="Edit note" onClose={onClose}>
        <form
          className="brain-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!title.trim() || !content.trim()) return;
            setSaving(true);
            try {
              await window.hollo?.updateMemory(m.id, { title: title.trim(), content: content.trim(), category });
              setEditing(false);
            } finally {
              setSaving(false);
            }
          }}
        >
          <label>
            Title
            <input className="brain-input" value={title} onChange={(e) => setTitle(e.target.value)} dir="auto" autoFocus required />
          </label>
          <label>
            What {assistant} remembers
            <textarea className="brain-input" rows={5} value={content} onChange={(e) => setContent(e.target.value)} dir="auto" required />
          </label>
          <label>
            Topic
            <select className="brain-input" value={category} onChange={(e) => setCategory(e.target.value as MemoryCategory)}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABEL[c]}
                </option>
              ))}
            </select>
          </label>
          <div className="brain-button-row">
            <Button type="submit" variant="primary" disabled={saving || !title.trim() || !content.trim()}>
              Save
            </Button>
            <button type="button" className="brain-quiet" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </form>
      </BrainModal>
    );
  }

  return (
    <BrainModal title={m.title} onClose={onClose}>
      <div className="brain-modal__chips">
        <span className="brain-chip" data-tone={CATEGORY_TONE[cat] === 'plain' ? undefined : CATEGORY_TONE[cat]}>
          {CATEGORY_LABEL[cat]}
        </span>
        <span className="brain-chip">{SOURCE_LABEL[m.source || 'manual'] || m.source}</span>
        {m.pinned && (
          <span className="brain-chip" data-tone="rose">
            Always in mind
          </span>
        )}
      </div>
      {m.source === 'wiki' ? (
        <div className="brain-modal__text brain-modal__text--page orion-scroll" dir="auto">
          <MarkdownText content={m.content.replace(/\[\[([^\]]+)\]\]/g, '**$1**')} />
        </div>
      ) : (
        <p className="brain-modal__text" dir="auto">
          {m.content}
        </p>
      )}
      {added && (
        <p className="brain-modal__meta">
          Added {added}
          {updated ? ` · updated ${updated}` : ''} · kept on this computer
        </p>
      )}
      <div className="brain-button-row">
        <Button variant="ghost" icon={<Pencil size={16} strokeWidth={1.6} />} onClick={() => setEditing(true)}>
          Edit
        </Button>
        <button type="button" className="brain-quiet" aria-pressed={m.pinned} onClick={() => window.hollo?.togglePinMemory(m.id)} title={m.pinned ? 'Recall only when relevant' : 'Always keep in mind'}>
          {m.pinned ? <PinOff size={16} strokeWidth={1.6} /> : <Pin size={16} strokeWidth={1.6} />}
          {m.pinned ? 'Unpin' : 'Always keep in mind'}
        </button>
        <button
          type="button"
          className="brain-quiet brain-quiet--danger"
          onClick={() => {
            onClose();
            void window.hollo?.deleteMemory(m.id);
          }}
        >
          <Trash2 size={16} strokeWidth={1.6} /> Forget
        </button>
      </div>
    </BrainModal>
  );
};

/** Opens a note by id and follows it as the state updates; closes when it's forgotten. */
export const NoteDialogById: React.FC<{ state: HolloAppState; id: string | null; onClose: () => void }> = ({ state, id, onClose }) => {
  const m = id ? state.memories.find((x) => x.id === id) : undefined;
  useEffect(() => {
    if (id && !m) onClose();
  }, [id, m, onClose]);
  return m ? <NoteDialog m={m} onClose={onClose} /> : null;
};

// ---------- Add a note (concept "Add a note" modal) ----------

const AddNoteDialog: React.FC<{ person?: boolean; initialCategory: MemoryCategory; onClose: () => void }> = ({ person, initialCategory, onClose }) => {
  const assistant = useAssistantName();
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<MemoryCategory>(initialCategory);
  const [saving, setSaving] = useState(false);
  return (
    <BrainModal title={person ? 'Add a person' : 'Add a note'} onClose={onClose}>
      <form
        className="brain-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!title.trim() || !content.trim()) return;
          setSaving(true);
          try {
            await window.hollo?.brainSaveFacts([{ title, content, category }], 'manual');
            onClose();
          } finally {
            setSaving(false);
          }
        }}
      >
        <label>
          {person ? 'Name' : 'Title'}
          <input className="brain-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={person ? 'e.g. Dana' : 'e.g. Coffee'} dir="auto" maxLength={80} autoFocus required />
        </label>
        <label>
          {person ? 'Who they are to you' : 'What to remember'}
          <textarea
            className="brain-input"
            rows={3}
            value={content}
            dir="auto"
            onChange={(e) => setContent(e.target.value)}
            placeholder={person ? 'e.g. My wife. Loves hiking, allergic to nuts.' : 'e.g. I drink oat-milk flat whites, no sugar.'}
            required
          />
        </label>
        <label>
          Topic
          <select className="brain-input" value={category} onChange={(e) => setCategory(e.target.value as MemoryCategory)}>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABEL[c]}
              </option>
            ))}
          </select>
        </label>
        <p className="brain-modal__meta">Something {assistant} should always know about you. It stays on this computer.</p>
        <Button type="submit" variant="primary" disabled={saving || !title.trim() || !content.trim()}>
          {person ? 'Save person' : 'Save note'}
        </Button>
      </form>
    </BrainModal>
  );
};

export interface TeachRequest {
  kind: 'interview' | 'add' | 'projects';
  nonce: number;
}

export const KnowledgeView: React.FC<{
  state: HolloAppState;
  embedded?: boolean;
  request?: TeachRequest | null;
  /** Show one topic only (Brain → People / Projects) */
  only?: MemoryCategory;
  /** Panel title when `only` is set */
  title?: string;
}> = ({ state, embedded, request, only, title }) => {
  const assistant = assistantNameOf(state);
  const [interview, setInterview] = useState(false);
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<MemoryCategory | 'all'>('all');
  const [scan, setScan] = useState<{ running: boolean; done: number; total: number; name: string; result?: string }>({ running: false, done: 0, total: 0, name: '' });
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    const a = window.hollo?.onBrainProgress?.((ev) => setScan((s) => ({ ...s, ...ev })));
    const b = window.hollo?.onBrainLearned?.((ev) => {
      setToast(`${assistant} just learned ${ev.count} new thing${ev.count === 1 ? '' : 's'} about you`);
      window.setTimeout(() => setToast(null), 4000);
    });
    return () => {
      a?.();
      b?.();
    };
  }, [assistant]);

  const runProjectsScan = async () => {
    setScan({ running: true, done: 0, total: 0, name: '' });
    const res = await window.hollo?.brainScanProjects();
    setScan({ running: false, done: 0, total: 0, name: '', result: res?.detail });
  };

  useEffect(() => {
    if (!request) return;
    if (request.kind === 'interview') setInterview(true);
    if (request.kind === 'add') setAdding(true);
    if (request.kind === 'projects') void runProjectsScan();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.nonce]);

  const closeItem = React.useCallback(() => setOpenId(null), []);

  const memories = useMemo(() => (only ? state.memories.filter((m) => (m.category || 'other') === only) : state.memories), [state.memories, only]);
  const counts = useMemo(() => {
    const by = (src: string) => state.memories.filter((m) => (m.source || 'manual') === src).length;
    return { total: state.memories.length, chat: by('conversation'), interview: by('interview'), projects: by('projects') };
  }, [state.memories]);

  const filtered = memories.filter((m) => {
    if (!only && filter !== 'all' && (m.category || 'other') !== filter) return false;
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return m.title.toLowerCase().includes(q) || m.content.toLowerCase().includes(q);
  });
  // Notes read by topic (the old grouping), pinned first inside a topic
  const ordered = [...filtered].sort((x, y) => {
    const cx = CATEGORIES.indexOf(x.category || 'other');
    const cy = CATEGORIES.indexOf(y.category || 'other');
    if (cx !== cy) return cx - cy;
    return Number(y.pinned) - Number(x.pinned);
  });
  const topicsInUse = CATEGORIES.filter((c) => memories.some((m) => (m.category || 'other') === c));
  const interviewLeft = QUESTIONS.filter((q) => !(state.brain?.interviewDone || []).includes(q.id)).length;
  const projectsFolder = state.brain?.projectsFolder?.replace(/^\/Users\/[^/]+/, '~') || '~/Projects';

  const detailFor = (m: MemoryItem) =>
    only ? firstLine(m.content) : `${CATEGORY_LABEL[m.category || 'other']} · ${SOURCE_LABEL[m.source || 'manual'] || m.source}`;

  const dialogs = (
    <>
      {adding && <AddNoteDialog person={only === 'family'} initialCategory={only || 'other'} onClose={() => setAdding(false)} />}
      <NoteDialogById state={state} id={openId} onClose={closeItem} />
    </>
  );

  const banners = (
    <>
      {(scan.running || scan.result) && (
        <div className="brain-banner">
          <BrainGlyph tone="sand" small icon={scan.running ? <Loader2 size={15} className="animate-spin" /> : <FolderGit2 size={15} strokeWidth={1.6} />} />
          <span>{scan.running ? `Reading your projects… ${scan.done}/${scan.total || '…'} ${scan.name}` : scan.result}</span>
        </div>
      )}
      {toast && (
        <div className="brain-banner" data-tone="rose">
          <BrainGlyph tone="rose" small icon={<Brain size={15} strokeWidth={1.6} />} />
          <span>{toast}</span>
        </div>
      )}
    </>
  );

  const searchBox = (
    <label className="brain-search">
      <Search size={15} strokeWidth={1.6} />
      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={only ? `Search ${(title || '').toLowerCase()}…` : 'Search notes…'} dir="auto" aria-label="Search notes" />
      {query && (
        <button type="button" onClick={() => setQuery('')} aria-label="Clear search">
          <X size={13} />
        </button>
      )}
    </label>
  );

  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [query, filter, only]);

  const list = (empty: React.ReactNode) => {
    if (ordered.length === 0) return empty;
    const PAGE_SIZE = 20;
    const totalPages = Math.max(1, Math.ceil(ordered.length / PAGE_SIZE));
    const safePage = Math.min(page, totalPages);
    const pageItems = ordered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
    return (
      <>
        <div className="brain-rows">
          {pageItems.map((m) => (
            <ItemRow key={m.id} m={m} person={(m.category || 'other') === 'family'} detail={detailFor(m)} onOpen={() => setOpenId(m.id)} />
          ))}
        </div>
        {totalPages > 1 && (
          <div className="brain-pager" role="navigation" aria-label="Memory pages">
            <span className="brain-muted brain-small">Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, ordered.length)} of {ordered.length}</span>
            <span className="brain-pager__btns">
              <button type="button" className="brain-quiet" disabled={safePage <= 1} onClick={() => setPage((n) => Math.max(1, n - 1))}><ChevronLeft size={14} /> Prev</button>
              <span className="brain-muted brain-small">{safePage} / {totalPages}</span>
              <button type="button" className="brain-quiet" disabled={safePage >= totalPages} onClick={() => setPage((n) => Math.min(totalPages, n + 1))}>Next <ChevronRight size={14} /></button>
            </span>
          </div>
        )}
      </>
    );
  };

  const noMatch = (
    <div className="brain-empty">
      <BrainGlyph tone="plain" icon={<Search size={18} strokeWidth={1.6} />} />
      <strong>Nothing matches</strong>
      <span>Try another word{only ? '' : ' or topic'}.</span>
    </div>
  );

  // ---------- Brain → People / Projects: one ruled panel ----------
  if (embedded && only) {
    const isProjects = only === 'projects';
    return (
      <div className="brain-stack">
        {banners}
        <section className="brain-panel">
          <div className="brain-section-head">
            <h2>
              {title || CATEGORY_LABEL[only]} {memories.length > 0 && <span className="brain-count">{memories.length}</span>}
            </h2>
            <div className="brain-head-actions">
              {memories.length > 4 && searchBox}
              {isProjects ? (
                <button type="button" className="brain-quiet" disabled={scan.running} onClick={() => void runProjectsScan()}>
                  {scan.running ? <Loader2 size={15} className="animate-spin" /> : <FolderGit2 size={15} strokeWidth={1.6} />}
                  {scan.running ? `Reading ${scan.done}/${scan.total || '…'}` : 'Learn from my projects'}
                </button>
              ) : (
                <button type="button" className="brain-quiet" onClick={() => setAdding(true)}>
                  <Plus size={15} strokeWidth={1.6} /> Add person
                </button>
              )}
            </div>
          </div>
          {list(
            query ? (
              noMatch
            ) : (
              <div className="brain-empty">
                <BrainGlyph category={only} />
                <strong>{isProjects ? 'No projects yet' : 'No people yet'}</strong>
                <span>{isProjects ? `Let ${assistant} read your project folders, or tell it about a project in chat.` : `Tell ${assistant} about your family and friends — in chat, the interview or here.`}</span>
              </div>
            )
          )}
          {isProjects && (
            <p className="brain-note">
              {state.brain?.lastProjectsScan ? `Last read ${new Date(state.brain.lastProjectsScan).toLocaleDateString()} · ${projectsFolder}` : `${assistant} reads each project’s README in ${projectsFolder}.`}
            </p>
          )}
        </section>
        {dialogs}
      </div>
    );
  }

  const notesPanel =
    memories.length === 0 ? (
      <section className="brain-panel">
        <div className="brain-section-head">
          <h2>Notes</h2>
        </div>
        <div className="brain-empty">
          <BrainGlyph tone="sage" icon={<Brain size={18} strokeWidth={1.6} />} />
          <strong>{assistant} doesn’t know much about you yet</strong>
          <span>Start the short interview, or just chat — {assistant} learns as you talk.</span>
          <div className="brain-button-row brain-button-row--center">
            <Button variant="primary" icon={<Sparkles className="w-4 h-4" strokeWidth={1.6} />} onClick={() => setInterview(true)}>
              Get to know me
            </Button>
            <button type="button" className="brain-quiet" onClick={() => setAdding(true)}>
              <Plus size={15} strokeWidth={1.6} /> Add a note
            </button>
          </div>
        </div>
      </section>
    ) : (
      <section className="brain-panel">
        <div className="brain-section-head">
          <h2>
            Notes <span className="brain-count">{filtered.length === memories.length ? memories.length : `${filtered.length} of ${memories.length}`}</span>
          </h2>
          {searchBox}
        </div>
        {topicsInUse.length > 1 && (
          <div className="brain-filters" role="group" aria-label="Filter by topic">
            {(['all', ...topicsInUse] as const).map((c) => (
              <button key={c} type="button" aria-pressed={filter === c} onClick={() => setFilter(c)}>
                {c === 'all' ? 'All' : CATEGORY_LABEL[c]} <span>{c === 'all' ? memories.length : memories.filter((m) => (m.category || 'other') === c).length}</span>
              </button>
            ))}
          </div>
        )}
        {list(noMatch)}
      </section>
    );

  if (embedded) {
    return (
      <div className="brain-stack">
        {banners}
        {interview && <Interview state={state} onClose={() => setInterview(false)} />}
        {notesPanel}
        {dialogs}
      </div>
    );
  }

  // ---------- Standalone page (legacy "Memory" route) ----------
  return (
    <Page wide className="brain-page">
      <PageHeader
        title="Memory"
        subtitle={
          <>
            {assistant}’s second brain — what it knows about you. It stays on your computer and is mirrored as Markdown in{' '}
            <button className="underline cursor-pointer" onClick={() => window.hollo?.openFolder('brain')}>
              {state.brain?.folder?.replace(/^\/Users\/[^/]+/, '~') || 'the brain folder'}
            </button>
            .
          </>
        }
        actions={
          <>
            <Button variant="ghost" icon={<FolderOpen className="w-3.5 h-3.5" />} onClick={() => window.hollo?.openFolder('brain')}>
              Open brain folder
            </Button>
            <Button variant="soft" icon={<Plus className="w-3.5 h-3.5" />} onClick={() => setAdding(true)}>
              Add memory
            </Button>
            <Button variant="primary" icon={<Sparkles className="w-3.5 h-3.5" />} onClick={() => setInterview(true)}>
              {interviewLeft === QUESTIONS.length ? 'Get to know me' : interviewLeft > 0 ? `Continue interview (${interviewLeft} left)` : 'Interview again'}
            </Button>
          </>
        }
      />
      {banners}
      {interview && <Interview state={state} onClose={() => setInterview(false)} />}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <Section title={`${counts.total} memories`} description={`${counts.chat} learned in chat · ${counts.interview} from the interview · ${counts.projects} from your projects`} />
        <Section>
          <Switch
            checked={state.brain?.autoLearn !== false}
            onChange={(v) => window.hollo?.updateBrain({ autoLearn: v })}
            label="Learn from our conversations"
            hint={`When you mention something lasting about yourself (family, work, routines, preferences), ${assistant} remembers it. Questions and one-off requests are ignored.`}
          />
        </Section>
        <Section
          title="Your projects"
          description={
            scan.running && scan.name
              ? `Reading ${scan.name}…`
              : scan.result ||
                (state.brain?.lastProjectsScan
                  ? `Last read ${new Date(state.brain.lastProjectsScan).toLocaleDateString()} · ${projectsFolder}`
                  : `Reads each project’s README in ${projectsFolder} (takes a couple of minutes)`)
          }
          actions={
            <Button size="sm" variant="soft" disabled={scan.running} icon={scan.running ? <Loader2 className="w-3 h-3 animate-spin" /> : undefined} onClick={() => void runProjectsScan()}>
              {scan.running ? `Reading ${scan.done}/${scan.total || '…'}` : 'Learn from my projects'}
            </Button>
          }
        />
      </div>
      {notesPanel}
      {dialogs}
    </Page>
  );
};
