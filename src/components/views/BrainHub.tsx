import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Sparkles,
  Users,
  MapPin,
  Building2,
  Package,
  Tag,
  ChevronDown,
  MessageCircleQuestion,
  Plus,
  FolderGit2,
  Loader2,
  FolderOpen,
  Download,
  X,
  Copy,
  ClipboardPaste,
  FileArchive,
  RefreshCw,
  MessagesSquare,
  PenLine,
  HardDrive,
  ChevronLeft,
  ChevronRight,
  Lock,
  LayoutDashboard,
  StickyNote,
  FolderKanban,
  Network,
  BookOpen,
  Library,
  Puzzle,
} from 'lucide-react';
import { MemoryCategory, HolloAppState } from '../../types/hollo';
import { BrainView } from './BrainView';
import { BrainGlyph, BrainModal, BrainTone, CATEGORY_LABEL, INTERVIEW_TOTAL, KnowledgeView, NoteDialogById, SOURCE_LABEL, TeachRequest, relativeDay } from './KnowledgeView';
import { Button, Page, PageHeader, ResponsiveMenu, TextArea } from '../ui';
import { assistantNameOf, useAssistantName } from '../../utils/assistantName';
import { extensionSourceLabels } from '../../extensions';
import { useI18n } from '../../i18n';

/** 'map' is the Graph tab (kept as the id other screens already link to). */
export type BrainTab = 'overview' | 'notes' | 'people' | 'projects' | 'map' | 'journal' | 'sources';

const TABS: Array<{ id: BrainTab; label: string; icon: React.ElementType }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'notes', label: 'Notes', icon: StickyNote },
  { id: 'projects', label: 'Projects', icon: FolderKanban },
  { id: 'people', label: 'People', icon: Users },
  { id: 'map', label: 'Graph', icon: Network },
  { id: 'journal', label: 'Journal', icon: BookOpen },
  { id: 'sources', label: 'Sources', icon: Library },
];

const TOPIC_ORDER: MemoryCategory[] = ['identity', 'family', 'work', 'projects', 'routine', 'preferences', 'health', 'interests', 'goals', 'other'];

/**
 * One place for Hollo's second brain (Studio layout: serif page head, tab strip, paper panels):
 *  - Overview: About me (Hollo's picture of you), learning activity and a map of your topics
 *  - Notes / People / Projects: the knowledge as ruled lists (edit, pin, forget)
 *  - Graph: the 3D graph of everything Hollo knows and how it connects
 *  - Journal: what Hollo learned each day · Sources: where it learned it
 * Learning settings (auto-learn, folders, daily tending) live in Settings → Brain & learning.
 */
export const BrainHub: React.FC<{
  state: HolloAppState;
  initialTab?: BrainTab;
  onOpenBrainSettings: () => void;
  /** Optional: opens Settings → Profile ("Edit profile" in About me) */
  onOpenProfile?: () => void;
}> = ({ state, initialTab, onOpenBrainSettings, onOpenProfile }) => {
  const { t } = useI18n();
  const assistant = assistantNameOf(state);
  const [tab, setTab] = useState<BrainTab>(initialTab || 'overview');
  const [teachOpen, setTeachOpen] = useState(false);
  const [request, setRequest] = useState<TeachRequest | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [graphFocus, setGraphFocus] = useState<{ category: MemoryCategory | null; nonce: number }>({ category: null, nonce: 0 });
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab]);

  // A teach request is consumed by the list it opened; don't replay it when that tab is opened again
  useEffect(() => {
    setRequest(null);
  }, [tab]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setTeachOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const teach = (kind: TeachRequest['kind'] | 'import') => {
    setTeachOpen(false);
    if (kind === 'import') {
      setImportOpen(true);
      return;
    }
    setTab(kind === 'projects' ? 'projects' : 'notes');
    setRequest({ kind, nonce: Date.now() });
  };

  const openGraph = (category: MemoryCategory | null) => {
    setGraphFocus((f) => ({ category, nonce: f.nonce + 1 }));
    setTab('map');
  };

  return (
    <Page wide className="brain-page">
      <PageHeader
        title={t('Brain')}
        subtitle={t('What {assistant} remembers and where it learned it.', { assistant })}
        actions={
          <div className="brain-head-actions">
            <button type="button" className="brain-quiet" onClick={onOpenBrainSettings}>
              {t('Learning settings')}
            </button>
            <div className="relative" ref={menuRef}>
              <Button variant="ghost" icon={<Sparkles className="w-4 h-4" strokeWidth={1.6} />} onClick={() => setTeachOpen((v) => !v)} aria-expanded={teachOpen}>
                {t('Teach {assistant}', { assistant })} <ChevronDown className="w-3.5 h-3.5" strokeWidth={1.6} />
              </Button>
              {teachOpen && (
                <ResponsiveMenu className="brain-menu" title={t('Teach {assistant}', { assistant })} onClose={() => setTeachOpen(false)}>
                  {[
                    { kind: 'interview' as const, icon: MessageCircleQuestion, tone: 'lilac' as BrainTone, title: t('Get to know me'), hint: t('Short interview — answer what you like') },
                    { kind: 'add' as const, icon: Plus, tone: 'rose' as BrainTone, title: t('Add a note'), hint: t('Something {assistant} should always know', { assistant }) },
                    { kind: 'projects' as const, icon: FolderGit2, tone: 'sand' as BrainTone, title: t('Learn from my projects'), hint: t('Reads the READMEs in your projects folder') },
                    { kind: 'import' as const, icon: Download, tone: 'sage' as BrainTone, title: t('Import from ChatGPT'), hint: t('Bring what ChatGPT knows about you — so it is yours') },
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <button key={item.kind} type="button" role="menuitem" onClick={() => teach(item.kind)} className="brain-menu__item">
                        <BrainGlyph tone={item.tone} small icon={<Icon size={15} strokeWidth={1.6} />} />
                        <span>
                          <strong>{item.title}</strong>
                          <small>{item.hint}</small>
                        </span>
                      </button>
                    );
                  })}
                </ResponsiveMenu>
              )}
            </div>
            <Button variant="primary" icon={<Plus className="w-4 h-4" strokeWidth={1.8} />} onClick={() => teach('add')}>
              {t('Add note')}
            </Button>
          </div>
        }
      />

      <div className="brain-body">
        <div className="brain-tabs" role="tablist" aria-label={t('Brain sections')}>
          {TABS.map((item) => (
            <button key={item.id} type="button" role="tab" aria-selected={item.id === tab} aria-pressed={item.id === tab} onClick={() => setTab(item.id)}>
              <item.icon size={15} strokeWidth={1.8} aria-hidden="true" />
              {t(item.label)}
              {item.id === 'notes' && state.memories.length > 0 && <span>{state.memories.length}</span>}
            </button>
          ))}
        </div>

        {tab === 'overview' && <Overview state={state} onTab={setTab} onExplore={openGraph} onOpenProfile={onOpenProfile} />}
        {tab === 'notes' && <KnowledgeView state={state} embedded request={request} />}
        {tab === 'people' && (
          <>
            <PeopleAndThings state={state} />
            <KnowledgeView state={state} embedded only="family" title="Family notes" />
          </>
        )}
        {tab === 'projects' && <KnowledgeView state={state} embedded only="projects" title="Projects" request={request?.kind === 'projects' ? request : null} />}
        {tab === 'map' && <BrainView key={graphFocus.nonce} state={state} focusCategory={graphFocus.category} onOpenMemories={() => setTab('notes')} />}
        {tab === 'journal' && <JournalView state={state} />}
        {tab === 'sources' && <SourcesView state={state} onTeach={teach} onOpenBrainSettings={onOpenBrainSettings} />}
      </div>
      {importOpen && (
        <ImportDialog
          onClose={() => setImportOpen(false)}
          onDone={() => {
            setImportOpen(false);
            setTab('notes');
          }}
        />
      )}
    </Page>
  );
};

// ---------------------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------------------

const CHIP_TONES: BrainTone[] = ['sage', 'sand', 'lilac', 'rose'];

const Overview: React.FC<{
  state: HolloAppState;
  onTab: (t: BrainTab) => void;
  onExplore: (c: MemoryCategory | null) => void;
  onOpenProfile?: () => void;
}> = ({ state, onTab, onExplore, onOpenProfile }) => (
  <div className="brain-stack">
    <BrainHealth state={state} />
    <div className="brain-two">
      <AboutPanel state={state} onOpenProfile={onOpenProfile} />
      <ActivityPanel state={state} onTab={onTab} />
    </div>
    <TopicMap state={state} onExplore={onExplore} />
  </div>
);

const STEP_LABEL: Record<string, string> = {
  extraction: 'Learning from chat',
  portrait: 'Portrait',
  embeddings: 'Search by meaning',
  lint: 'Tidying pages',
};

/** Background steps that failed last time, so a closed local model doesn't fail in silence. */
const BrainHealth: React.FC<{ state: HolloAppState }> = ({ state }) => {
  const failing = Object.entries(state.brain?.status || {}).filter(([, s]) => s && !s.ok);
  if (failing.length === 0) return null;
  const needsCloudOffer =
    failing.some(([step]) => step === 'extraction' || step === 'portrait') &&
    state.brain?.learningMode !== 'local_first' &&
    state.modelRoutingMode !== 'local_only';
  return (
    <section className="brain-health" role="status" aria-label="Brain problems">
      {failing.map(([step, s]) => (
        <p key={step} dir="auto">
          <strong>{STEP_LABEL[step] || step}:</strong> {s!.note} <span className="brain-muted">· {relativeDay(s!.at)}</span>
        </p>
      ))}
      {needsCloudOffer && (
        <div style={{ marginTop: 8, display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void window.hollo?.updateBrain({ learningMode: 'local_first' })}
          >
            Allow cloud fallback for chat learning
          </Button>
          <span className="brain-muted" style={{ fontSize: 12 }}>
            Private messages (WhatsApp, Telegram, mail) always stay local.
          </span>
        </div>
      )}
    </section>
  );
};

/** A clamped paragraph with a quiet "More"/"Less" toggle, shown only when the text really overflows. */
function useClamp(text: string) {
  const ref = React.useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [overflows, setOverflows] = useState(false);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el || open) return;
    const check = () => setOverflows(el.scrollHeight > el.clientHeight + 2);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, open]);
  return { ref, open, setOpen, overflows };
}

const Deck: React.FC<{ text: string }> = ({ text }) => {
  const { ref, open, setOpen, overflows } = useClamp(text);
  return (
    <div className="brain-story__deck-wrap">
      <p ref={ref} className="brain-story__deck" data-open={open ? 'true' : 'false'} dir="auto">
        {text}
      </p>
      {(overflows || open) && (
        <button type="button" className="brain-story__more" onClick={() => setOpen((o) => !o)}>
          {open ? 'Less' : 'More'}
        </button>
      )}
    </div>
  );
};

const StoryBody: React.FC<{ text: string }> = ({ text }) => {
  const { ref, open, setOpen, overflows } = useClamp(text);
  return (
    <>
      <p ref={ref} className="brain-story__body" data-open={open ? 'true' : 'false'} dir="auto">
        {text}
      </p>
      {(overflows || open) && (
        <button type="button" className="brain-story__more" onClick={() => setOpen((o) => !o)}>
          {open ? 'Show less' : 'Read the rest'}
        </button>
      )}
    </>
  );
};

const AboutPanel: React.FC<{ state: HolloAppState; onOpenProfile?: () => void }> = ({ state, onOpenProfile }) => {
  const assistant = assistantNameOf(state);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const profile = state.profile;
  const portrait = profile?.portrait;
  const name = state.userName || 'You';
  const dateline = [profile?.city, profile?.languages].filter((x) => x && String(x).trim()).join(' · ');
  // "Role" is often a whole bio — it becomes the deck under the headline, clamped to two lines
  const role = (profile?.role || '').trim();
  const workplace = (profile?.workplace || '').trim();
  const deck = role.length > 60 ? [workplace, role].filter(Boolean).join(' — ') : [role, workplace].filter(Boolean).join(' at ');
  const interests = (profile?.interests || '')
    .split(/[,;]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 6);
  const description = portrait?.text || profile?.about || '';

  const refresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    setError('');
    try {
      const res = await window.hollo?.brainPortrait();
      if (!res) setError(`${assistant} couldn’t write a portrait yet — it needs a few more memories, or no model was available.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <section className="brain-panel">
      <div className="brain-section-head">
        <h2>About me</h2>
        <div className="brain-head-actions">
          <button type="button" className="brain-quiet" onClick={() => void refresh()} disabled={refreshing} title={`Ask ${assistant} to rewrite its picture of you`}>
            {refreshing ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} strokeWidth={1.6} />}
            <span className="brain-quiet__label">{refreshing ? 'Writing…' : 'Refresh'}</span>
          </button>
          {onOpenProfile && (
            <button type="button" className="brain-quiet" onClick={onOpenProfile}>
              Edit profile
            </button>
          )}
        </div>
      </div>
      {/* Set like a newspaper profile: kicker, serif headline, dateline, a short deck, then the story */}
      <article className="brain-story" aria-label={`${assistant}’s portrait of ${name}`}>
        <p className="brain-story__kicker">
          <span>Portrait</span>
          {portrait?.at ? <span>Written {relativeDay(portrait.at)}</span> : null}
        </p>
        <h3 className="brain-story__name" dir="auto">
          {name}
          <span aria-hidden>.</span>
        </h3>
        {dateline && (
          <p className="brain-story__dateline" dir="auto">
            {dateline}
          </p>
        )}
        {deck && <Deck text={deck} />}
        {description ? (
          <StoryBody text={description} />
        ) : (
          <p className="brain-about brain-muted">
            {assistant} writes a short portrait of you while tending its brain — who you are, what matters to you, and what it’s still unsure about.
          </p>
        )}
        {interests.length > 0 && (
          <p className="brain-story__filed" dir="auto">
            <span>Filed under</span>
            {interests.join(' · ')}
          </p>
        )}
        {portrait?.at ? (
          <p className="brain-story__byline">
            — {assistant}’s picture of you
          </p>
        ) : null}
      </article>
      {error && <p className="brain-error mt-2">{error}</p>}
      {portrait?.gaps && portrait.gaps.length > 0 && (
        <div className="brain-gaps">
          <div className="brain-label">Things {assistant} would love to know</div>
          <div className="brain-rows">
            {portrait.gaps.map((g, i) => (
              <div key={i} className="brain-row brain-row--compact">
                <BrainGlyph tone="lilac" small icon={<MessageCircleQuestion size={15} strokeWidth={1.6} />} />
                <div className="brain-row__copy">
                  <span className="brain-row__strong" dir="auto">
                    {g}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};

type EntityKind = NonNullable<HolloAppState['brain']['entityPages']>[number]['kind'];
const ENTITY_GROUPS: Array<{ kind: EntityKind; label: string; icon: React.ReactNode; tone: BrainTone }> = [
  { kind: 'person', label: 'People', icon: <Users size={15} strokeWidth={1.6} />, tone: 'rose' as BrainTone },
  { kind: 'place', label: 'Places', icon: <MapPin size={15} strokeWidth={1.6} />, tone: 'sage' as BrainTone },
  { kind: 'organization', label: 'Organisations', icon: <Building2 size={15} strokeWidth={1.6} />, tone: 'plain' as BrainTone },
  { kind: 'product', label: 'Products & services', icon: <Package size={15} strokeWidth={1.6} />, tone: 'lilac' as BrainTone },
  { kind: 'thing', label: 'Other', icon: <Tag size={15} strokeWidth={1.6} />, tone: 'sand' as BrainTone },
];

/**
 * Everyone and everything the brain's pages talk about (Entities/ in the brain folder), with the
 * pages that mention each: the brain as one web instead of separate notes.
 */
const PeopleAndThings: React.FC<{ state: HolloAppState }> = ({ state }) => {
  const list = state.brain.entityPages || [];
  const assistant = assistantNameOf(state);
  return (
    <section className="brain-panel">
      <div className="brain-section-head">
        <h2>People &amp; things</h2>
        <span className="brain-label">{list.length ? `${list.length} pages` : ''}</span>
      </div>
      {list.length === 0 ? (
        <p className="brain-row__copy" style={{ padding: '6px 0' }}>
          {assistant} lists the people, places and things your notes talk about once a day, with the local model. Each gets a page in Entities/ that links to every note that mentions it.
        </p>
      ) : (
        ENTITY_GROUPS.filter((g) => list.some((e) => e.kind === g.kind)).map((g) => (
          <div key={g.kind} className="brain-gaps">
            <div className="brain-label">{g.label}</div>
            <div className="brain-rows">
              {list
                .filter((e) => e.kind === g.kind)
                .sort((a, b) => b.pages.length - a.pages.length)
                .map((e) => (
                  <div key={e.name} className="brain-row brain-row--compact">
                    <BrainGlyph tone={g.tone} small icon={g.icon} />
                    <div className="brain-row__copy">
                      <strong dir="auto">{e.name}</strong>
                      <span dir="auto">
                        {e.about ? `${e.about} · ` : ''}
                        {e.pages.length === 1 ? `in ${e.pages[0].replace(/^Project:\s*/, '')}` : `in ${e.pages.length} pages: ${e.pages.slice(0, 3).map((p) => p.replace(/^Project:\s*/, '')).join(', ')}${e.pages.length > 3 ? '…' : ''}`}
                      </span>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        ))
      )}
    </section>
  );
};

const ActivityPanel: React.FC<{ state: HolloAppState; onTab: (t: BrainTab) => void }> = ({ state, onTab }) => {
  const assistant = assistantNameOf(state);
  const [openId, setOpenId] = useState<string | null>(null);
  const closeItem = React.useCallback(() => setOpenId(null), []);
  const latestJournal = useMemo(() => [...(state.brain?.journal || [])].sort((a, b) => (a.date < b.date ? 1 : -1))[0], [state.brain?.journal]);
  const recent = useMemo(
    () =>
      [...state.memories]
        .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0))
        .slice(0, latestJournal ? 3 : 4),
    [state.memories, latestJournal]
  );
  return (
    <section className="brain-panel">
      <div className="brain-section-head">
        <h2>Learning activity</h2>
        <span className="brain-chip" data-tone="sage">
          On this computer
        </span>
      </div>
      {recent.length === 0 && !latestJournal ? (
        <div className="brain-empty">
          <BrainGlyph tone="sage" icon={<Sparkles size={18} strokeWidth={1.6} />} />
          <strong>Nothing learned yet</strong>
          <span>Chat with {assistant} or take the short interview — new things it learns appear here.</span>
        </div>
      ) : (
        <div className="brain-rows">
          {latestJournal && (
            <button type="button" className="brain-row brain-row--link" onClick={() => onTab('journal')}>
              <BrainGlyph tone="sage" icon={<Sparkles size={18} strokeWidth={1.6} />} />
              <div className="brain-row__copy">
                <strong>
                  Tended the brain — learned {latestJournal.learned}, linked {latestJournal.linked}
                </strong>
                <span dir="auto" className="line-clamp-1">
                  {new Date(`${latestJournal.date}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                  {latestJournal.summary ? ` · ${latestJournal.summary}` : ''}
                </span>
              </div>
            </button>
          )}
          {recent.map((m) => (
            <button key={m.id} type="button" className="brain-row brain-row--link" onClick={() => setOpenId(m.id)} aria-label={`View ${m.title}`}>
              <BrainGlyph category={m.category || 'other'} />
              <div className="brain-row__copy">
                <strong dir="auto">{m.title}</strong>
                <span>
                  {relativeDay(m.updatedAt || m.createdAt)} · {SOURCE_LABEL[m.source || 'manual'] || m.source}
                </span>
              </div>
            </button>
          ))}
        </div>
      )}
      <div className="brain-panel-foot">
        <button type="button" className="brain-text-link" onClick={() => onTab('notes')}>
          All notes <ChevronRight size={14} />
        </button>
        <button type="button" className="brain-text-link" onClick={() => onTab('journal')}>
          Journal <ChevronRight size={14} />
        </button>
      </div>
      <NoteDialogById state={state} id={openId} onClose={closeItem} />
    </section>
  );
};

/** The concept's knowledge-graph card, drawn from real topics: you in the middle, your topics around. */
const TopicMap: React.FC<{ state: HolloAppState; onExplore: (c: MemoryCategory | null) => void }> = ({ state, onExplore }) => {
  const assistant = assistantNameOf(state);
  const [selected, setSelected] = useState<'me' | MemoryCategory>('me');
  const name = state.userName || 'You';
  const topics = useMemo(() => {
    const by = new Map<MemoryCategory, string[]>();
    for (const m of state.memories) {
      const c = m.category || 'other';
      if (!by.has(c)) by.set(c, []);
      by.get(c)!.push(m.title);
    }
    return TOPIC_ORDER.filter((c) => by.has(c))
      .map((c) => ({ c, titles: by.get(c)! }))
      .sort((a, b) => b.titles.length - a.titles.length)
      .slice(0, 8);
  }, [state.memories]);

  // Ellipse around the centre; four topics land on the diagonals like the concept
  const n = topics.length;
  const pos = topics.map((_, i) => {
    const a = -Math.PI * 0.75 + (i / Math.max(1, n)) * Math.PI * 2;
    return { x: 50 + Math.cos(a) * 33, y: 50 + Math.sin(a) * 36 };
  });
  const sel = selected === 'me' ? null : topics.find((t) => t.c === selected);
  const note =
    selected === 'me' || !sel
      ? n === 0
        ? `As ${assistant} learns about you, your topics appear around you here.`
        : `${name} connects ${n} topic${n === 1 ? '' : 's'} and ${state.memories.length} note${state.memories.length === 1 ? '' : 's'}.`
      : `${CATEGORY_LABEL[sel.c]} · ${sel.titles.length} note${sel.titles.length === 1 ? '' : 's'} — ${sel.titles.slice(0, 4).join(', ')}${sel.titles.length > 4 ? '…' : ''}`;

  return (
    <section className="brain-panel">
      <div className="brain-section-head">
        <h2>Knowledge graph</h2>
        <button type="button" className="brain-quiet" onClick={() => onExplore(selected === 'me' ? null : selected)}>
          Explore
        </button>
      </div>
      <div className="brain-map" aria-label="Your topics">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {pos.map((p, i) => (
            <line key={i} x1="50" y1="50" x2={p.x} y2={p.y} vectorEffect="non-scaling-stroke" data-on={topics[i].c === selected || undefined} />
          ))}
        </svg>
        <button type="button" className="brain-map__node brain-map__node--me" style={{ left: '50%', top: '50%' }} aria-pressed={selected === 'me'} onClick={() => setSelected('me')} dir="auto">
          {name}
        </button>
        {topics.map((t, i) => (
          <button
            key={t.c}
            type="button"
            className="brain-map__node"
            style={{ left: `${pos[i].x}%`, top: `${pos[i].y}%` }}
            aria-pressed={selected === t.c}
            onClick={() => setSelected(t.c)}
            onDoubleClick={() => onExplore(t.c)}
          >
            {CATEGORY_LABEL[t.c]}
            <span>{t.titles.length}</span>
          </button>
        ))}
      </div>
      <p className="brain-note" dir="auto">
        {note}
      </p>
    </section>
  );
};

// ---------------------------------------------------------------------------------------
// Journal
// ---------------------------------------------------------------------------------------

const JournalView: React.FC<{ state: HolloAppState }> = ({ state }) => {
  const assistant = assistantNameOf(state);
  const [tending, setTending] = useState(false);
  const [page, setPage] = useState(1);
  const journal = useMemo(() => [...(state.brain?.journal || [])].sort((a, b) => (a.date < b.date ? 1 : -1)), [state.brain?.journal]);
  const PAGE_SIZE = 12;
  const totalPages = Math.max(1, Math.ceil(journal.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = journal.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  return (
    <section className="brain-panel">
      <div className="brain-section-head">
        <h2>Journal</h2>
        <div className="brain-head-actions">
          <button type="button" className="brain-quiet" onClick={() => window.hollo?.openFolder('brain')} title="Open journal folder" aria-label="Open journal folder">
            <FolderOpen size={15} strokeWidth={1.6} /> <span className="brain-quiet__label">Open journal folder</span>
          </button>
          <Button
            variant="soft"
            size="sm"
            disabled={tending}
            icon={tending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-4 h-4" strokeWidth={1.6} />}
            onClick={async () => {
              setTending(true);
              try {
                await window.hollo?.brainTend();
              } finally {
                setTending(false);
              }
            }}
          >
            {tending ? 'Tending…' : 'Tend the brain now'}
          </Button>
        </div>
      </div>
      <p className="brain-muted brain-small brain-gap-b">
        Once a day {assistant} tends its brain: it links new things to what it already knows, rewrites the wiki in your brain folder, refreshes its picture of you and writes a short
        note here.
        {state.brain?.lastTendedAt ? ` Last tended ${new Date(state.brain.lastTendedAt).toLocaleString()}.` : ''}
      </p>
      {journal.length === 0 ? (
        <div className="brain-empty">
          <BrainGlyph tone="sage" icon={<PenLine size={18} strokeWidth={1.6} />} />
          <strong>No journal entries yet</strong>
          <span>The first one is written at the next daily tending — or tend it now.</span>
        </div>
      ) : (
        <>
          <div className="brain-rows">
            {pageItems.map((j) => {
              const d = new Date(`${j.date}T12:00:00`);
              return (
                <div key={j.date} className="brain-row brain-row--journal">
                  <span className="brain-date" aria-hidden="true">
                    <b>{d.getDate()}</b>
                    <small>{d.toLocaleDateString(undefined, { month: 'short' })}</small>
                  </span>
                  <div className="brain-row__copy">
                    <strong>{d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</strong>
                    <span dir="auto">{j.summary}</span>
                  </div>
                  <div className="brain-row__end">
                    <span className="brain-chip" data-tone="sage">
                      {j.learned} learned
                    </span>
                    <span className="brain-chip">{j.linked} connections</span>
                  </div>
                </div>
              );
            })}
          </div>
          {totalPages > 1 && (
            <div className="brain-pager" role="navigation" aria-label="Journal pages">
              <span className="brain-muted brain-small">Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, journal.length)} of {journal.length}</span>
              <span className="brain-pager__btns">
                <button type="button" className="brain-quiet" disabled={safePage <= 1} onClick={() => setPage((n) => Math.max(1, n - 1))}><ChevronLeft size={14} /> Prev</button>
                <span className="brain-muted brain-small">{safePage} / {totalPages}</span>
                <button type="button" className="brain-quiet" disabled={safePage >= totalPages} onClick={() => setPage((n) => Math.min(totalPages, n + 1))}>Next <ChevronRight size={14} /></button>
              </span>
            </div>
          )}
        </>
      )}
    </section>
  );
};

// ---------------------------------------------------------------------------------------
// Sources
// ---------------------------------------------------------------------------------------

const SourcesView: React.FC<{ state: HolloAppState; onTeach: (k: TeachRequest['kind'] | 'import') => void; onOpenBrainSettings: () => void }> = ({
  state,
  onTeach,
  onOpenBrainSettings,
}) => {
  const assistant = assistantNameOf(state);
  const count = (...srcs: string[]) => state.memories.filter((m) => srcs.includes(m.source || 'manual')).length;
  const notes = (n: number) => `${n} note${n === 1 ? '' : 's'}`;
  const brain = state.brain;
  const home = (p?: string) => (p || '').replace(/^\/Users\/[^/]+/, '~');
  const answered = (brain?.interviewDone || []).length;
  const autoLearn = brain?.autoLearn !== false;

  const rows: Array<{ key: string; tone: BrainTone; icon: React.ReactNode; title: string; detail: string; end: React.ReactNode }> = [
    {
      key: 'chat',
      tone: 'sage',
      icon: <MessagesSquare size={18} strokeWidth={1.6} />,
      title: `Conversations with ${assistant}`,
      detail: `${notes(count('conversation'))} · ${autoLearn ? 'Learns lasting facts as you talk' : 'Learning from chat is off'}`,
      end: (
        <span className="brain-chip" data-tone={autoLearn ? 'sage' : undefined}>
          {autoLearn ? 'On' : 'Off'}
        </span>
      ),
    },
    {
      key: 'interview',
      tone: 'lilac',
      icon: <MessageCircleQuestion size={18} strokeWidth={1.6} />,
      title: 'Getting-to-know-you interview',
      detail: `${Math.min(answered, INTERVIEW_TOTAL)} of ${INTERVIEW_TOTAL} questions · ${notes(count('interview'))}`,
      end: (
        <button type="button" className="brain-quiet" onClick={() => onTeach('interview')}>
          {answered === 0 ? 'Start' : answered >= INTERVIEW_TOTAL ? 'Again' : 'Continue'}
        </button>
      ),
    },
    {
      key: 'projects',
      tone: 'sand',
      icon: <FolderGit2 size={18} strokeWidth={1.6} />,
      title: 'Personal code folders',
      detail: `${home(brain?.projectsFolder) || '~/Projects'} · ${brain?.lastProjectsScan ? `read ${relativeDay(brain.lastProjectsScan)}` : 'not read yet'} · ${notes(count('projects'))}`,
      end: (
        <button type="button" className="brain-quiet" onClick={() => onTeach('projects')}>
          Read again
        </button>
      ),
    },
    {
      key: 'chatgpt',
      tone: 'rose',
      icon: <Download size={18} strokeWidth={1.6} />,
      title: 'ChatGPT',
      detail: `${brain?.lastImportAt ? `Imported ${relativeDay(brain.lastImportAt)}` : 'Not imported yet'} · ${notes(count('chatgpt'))}`,
      end: (
        <button type="button" className="brain-quiet" onClick={() => onTeach('import')}>
          Import
        </button>
      ),
    },
    ...Object.entries(extensionSourceLabels()).map(([key, label]) => ({
      key,
      tone: 'sage' as const,
      icon: <Puzzle size={18} strokeWidth={1.6} />,
      title: label,
      detail: notes(count(key)),
      end: null,
    })),
    {
      key: 'manual',
      tone: 'rose',
      icon: <PenLine size={18} strokeWidth={1.6} />,
      title: 'Added by you',
      detail: `${notes(count('manual', 'import'))} you wrote or started with`,
      end: (
        <button type="button" className="brain-quiet" onClick={() => onTeach('add')}>
          Add note
        </button>
      ),
    },
    {
      key: 'folder',
      tone: 'plain',
      icon: <HardDrive size={18} strokeWidth={1.6} />,
      title: 'Brain folder',
      detail: `${home(brain?.folder) || 'Not set'} · Markdown, Obsidian-compatible · ${notes(count('wiki'))} as wiki pages`,
      end: (
        <button type="button" className="brain-quiet" onClick={() => window.hollo?.openFolder('brain')}>
          Open
        </button>
      ),
    },
  ];

  return (
    <section className="brain-panel">
      <div className="brain-section-head">
        <h2>Sources</h2>
        <button type="button" className="brain-quiet" onClick={onOpenBrainSettings}>
          Manage
        </button>
      </div>
      <p className="brain-muted brain-small brain-privacy">
        <Lock size={13} strokeWidth={1.6} /> Everything {assistant} learns is kept on this computer.
      </p>
      <div className="brain-rows">
        {rows.map((r) => (
          <div key={r.key} className="brain-row">
            <BrainGlyph tone={r.tone} icon={r.icon} />
            <div className="brain-row__copy">
              <strong>{r.title}</strong>
              <span dir="auto">{r.detail}</span>
            </div>
            {r.end && <div className="brain-row__end">{r.end}</div>}
          </div>
        ))}
      </div>
    </section>
  );
};

// ---------------------------------------------------------------------------------------
// Import from ChatGPT
// ---------------------------------------------------------------------------------------

const ASK_CHATGPT =
  'List everything you remember about me from our conversations and your memory — who I am, family, work, projects, places, routines, preferences, interests, goals and how I like answers. Write it as short bullet points, grouped by topic, in the language I usually use.';

/** Bring knowledge in from ChatGPT: paste its memory, or import the full data export. */
const ImportDialog: React.FC<{ onClose: () => void; onDone: () => void }> = ({ onClose, onDone }) => {
  const assistant = useAssistantName();
  const [mode, setMode] = useState<'paste' | 'export'>('paste');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number; name: string } | null>(null);
  const [result, setResult] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const isRemote = Boolean((window as unknown as { __ORION_REMOTE__?: boolean }).__ORION_REMOTE__);

  useEffect(() => window.hollo?.onBrainProgress?.((ev) => setProgress(ev)), []);

  const run = async (kind: 'text' | 'chatgpt') => {
    setBusy(true);
    setResult('');
    try {
      const res = await window.hollo?.brainImport(kind, kind === 'text' ? text : undefined);
      setResult(res?.detail || 'Done.');
      if (res?.ok && (res.added || res.updated)) setTimeout(onDone, 1800);
    } catch (err) {
      setResult(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  return (
    <BrainModal title="Import from ChatGPT" onClose={onClose} busy={busy} wide>
      <div className="brain-modal__body">
        <p className="brain-modal__lead">
          What ChatGPT learned about you becomes notes in your own brain — kept on your computer, so it stays yours if you stop using ChatGPT.
        </p>

        <div className="brain-segmented" role="group" aria-label="Import method">
          {[
            { id: 'paste' as const, label: 'Paste memory', icon: ClipboardPaste },
            { id: 'export' as const, label: 'History export', icon: FileArchive },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button key={t.id} type="button" aria-pressed={mode === t.id} onClick={() => setMode(t.id)}>
                <Icon size={15} strokeWidth={1.6} />
                {t.label}
              </button>
            );
          })}
        </div>

        {mode === 'paste' ? (
          <div className="space-y-3">
            <div className="brain-small brain-steps">
              <div>1. Ask ChatGPT this (quickest — takes a minute):</div>
              <div className="brain-quote brain-quote--copy">
                <span className="flex-1">{ASK_CHATGPT}</span>
                <button
                  type="button"
                  className="brain-icon-btn"
                  title="Copy"
                  aria-label="Copy prompt"
                  onClick={() => {
                    void navigator.clipboard.writeText(ASK_CHATGPT);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  }}
                >
                  {copied ? <span className="brain-copied">Copied</span> : <Copy size={15} strokeWidth={1.6} />}
                </button>
              </div>
              <div>2. Paste its answer here:</div>
            </div>
            <TextArea rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste ChatGPT's answer…" dir="auto" />
            <div className="brain-button-row brain-button-row--end">
              <Button
                variant="primary"
                disabled={busy || text.trim().length < 20}
                icon={busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-4 h-4" strokeWidth={1.6} />}
                onClick={() => void run('text')}
              >
                {busy ? 'Learning…' : 'Learn this'}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3 brain-small brain-steps">
            <ol className="list-decimal pl-5 space-y-1">
              <li>In ChatGPT: Settings → Data controls → Export data. You get an email with a .zip within a few minutes.</li>
              <li>Download the .zip and choose it here. {assistant} keeps every conversation as a Markdown source in your brain folder and learns from the messages you wrote.</li>
              <li>It runs on your local model — a large history can take 10–20 minutes. You can keep using {assistant} meanwhile.</li>
            </ol>
            <div className="brain-button-row brain-button-row--end">
              <Button
                variant="primary"
                disabled={busy || isRemote}
                icon={busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileArchive className="w-4 h-4" strokeWidth={1.6} />}
                onClick={() => void run('chatgpt')}
              >
                {isRemote ? 'Do this on the computer' : busy ? 'Importing…' : 'Choose export file…'}
              </Button>
            </div>
          </div>
        )}

        {(progress?.name || result) && (
          <div className="brain-banner" data-tone="sage">
            {busy && progress?.name ? `${progress.name}${progress.total > 1 ? ` · ${Math.round((progress.done / progress.total) * 100)}%` : ''}` : result}
          </div>
        )}
      </div>
    </BrainModal>
  );
};
