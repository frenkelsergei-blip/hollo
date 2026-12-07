/**
 * BrainView — Brain → Graph: everything Hollo knows about you as an explorable 3D graph, framed as a
 * Studio "Knowledge graph" panel, with a side panel to read, edit, pin or forget individual notes and
 * to tend the brain.
 */
import { fileManagerName } from '../../utils/platform';
import { resolveMode } from '../../utils/themeColors';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Brain,
  Check,
  FolderOpen,
  List,
  Loader2,
  LocateFixed,
  MessageCircleQuestion,
  Network,
  Pause,
  Pencil,
  Pin,
  PinOff,
  Rotate3d,
  Search,
  Sparkles,
  Tags,
  Trash2,
  X,
} from 'lucide-react';
import { BrainGraph, BrainJournalEntry, MemoryCategory, MemoryItem, HolloAppState } from '../../types/hollo';
import { resolveAccentColors } from '../../utils/themeColors';
import { Button, TextArea, TextInput } from '../ui';
import { MarkdownText } from '../MarkdownText';
import { BrainGlyph, SOURCE_LABEL as NOTE_SOURCE_LABEL } from './KnowledgeView';
import {
  BrainGraph3D,
  BrainGraph3DHandle,
  BrainThemeColors,
  CATEGORY_LABEL,
  CATEGORY_ORDER,
  categoryPalette,
  nodeCategory,
} from '../brain/BrainGraph3D';
import { assistantNameOf, useAssistantName } from '../../utils/assistantName';

import { extensionSourceLabels } from '../../extensions';
type GraphNode = BrainGraph['nodes'][number];

const SOURCE_LABEL: Record<string, string> = {
  ...NOTE_SOURCE_LABEL,
  chat: 'Learned in chat',
  ...extensionSourceLabels(),
  import: 'Imported',
};

function formatDate(ts?: number): string {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatJournalDate(date: string): string {
  const d = new Date(`${date}T12:00:00`);
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

function findMemory(memories: MemoryItem[], nodeId: string): MemoryItem | undefined {
  return memories.find((m) => m.id === nodeId) || memories.find((m) => nodeId.endsWith(`:${m.id}`) || nodeId.endsWith(`/${m.id}`));
}

function isReduced() {
  return typeof document !== 'undefined' && document.documentElement.dataset.motion === 'reduced';
}

/** Use the same graph treatment and accent pair across the Studio palettes. */
export function useBrainThemeColors(state: HolloAppState): BrainThemeColors {
  const mode = resolveMode(state.appearance?.mode);
  return useMemo(() => {
    const { primary, secondary } = resolveAccentColors(state.theme, state.accent, mode);
    return { accent: primary, accent2: secondary, text: mode === 'light' ? '#27221e' : '#f5ece1', bg: mode, flat: true };
  }, [state.theme, state.accent, mode]);
}

// ---------------------------------------------------------------------------------------

export const BrainView: React.FC<{
  state: HolloAppState;
  onOpenMemories: () => void;
  /** Topic to highlight when arriving from Overview ("Explore") */
  focusCategory?: MemoryCategory | null;
}> = ({ state, onOpenMemories, focusCategory }) => {
  const [graph, setGraph] = useState<BrainGraph | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [category, setCategory] = useState<MemoryCategory | 'all'>(focusCategory || 'all');
  const [search, setSearch] = useState('');
  const [autoRotate, setAutoRotate] = useState(true);
  const [tending, setTending] = useState(false);
  const [tendResult, setTendResult] = useState<BrainJournalEntry | null>(null);
  const [tendError, setTendError] = useState<string | null>(null);
  const graphRef = useRef<BrainGraph3DHandle>(null);

  // ---------- theme ----------

  const themeColors = useBrainThemeColors(state);
  const palette = useMemo(() => categoryPalette(themeColors), [themeColors]);

  // ---------- data ----------

  const load = useCallback(async () => {
    if (!window.hollo?.brainGraph) {
      setLoading(false);
      return;
    }
    try {
      const g = await window.hollo.brainGraph();
      setGraph(g);
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  const memKey = useMemo(
    () => state.memories.map((m) => `${m.id}:${m.updatedAt || 0}:${m.pinned ? 1 : 0}:${m.category || ''}`).join('|'),
    [state.memories]
  );
  useEffect(() => {
    void load();
  }, [memKey, load]);

  const nodeMap = useMemo(() => new Map((graph?.nodes || []).map((n) => [n.id, n])), [graph]);
  const adjacency = useMemo(() => {
    const adj = new Map<string, Array<{ id: string; kind: 'category' | 'related' | 'part'; strength?: number }>>();
    for (const l of graph?.links || []) {
      if (!adj.has(l.source)) adj.set(l.source, []);
      if (!adj.has(l.target)) adj.set(l.target, []);
      adj.get(l.source)!.push({ id: l.target, kind: l.kind, strength: l.strength });
      adj.get(l.target)!.push({ id: l.source, kind: l.kind, strength: l.strength });
    }
    return adj;
  }, [graph]);

  const stats = useMemo(() => {
    const perCat = new Map<MemoryCategory, number>();
    let memories = 0;
    let topics = 0;
    // A project's features hang off the project ('part' links) — count only the top-level notes per topic
    const children = new Set((graph?.links || []).filter((l) => l.kind === 'part').map((l) => String(l.target)));
    for (const n of graph?.nodes || []) {
      if (n.type === 'memory') {
        memories++;
        if (children.has(n.id)) continue;
        const c = nodeCategory(n) || 'other';
        perCat.set(c, (perCat.get(c) || 0) + 1);
      } else if (n.type === 'category') topics++;
    }
    const connections = (graph?.links || []).filter((l) => l.kind === 'related').length;
    return { memories, topics, connections, perCat };
  }, [graph]);

  // Arriving from Overview with a topic: fly to its hub once the graph is in
  const focusedOnce = useRef(false);
  useEffect(() => {
    if (!focusCategory || !graph || focusedOnce.current) return;
    focusedOnce.current = true;
    const hub = graph.nodes.find((n) => n.type === 'category' && nodeCategory(n) === focusCategory);
    setCategory(focusCategory);
    // give the force layout a moment to place nodes before the camera flies
    const t = window.setTimeout(() => hub && setSelectedId(hub.id), 900);
    return () => window.clearTimeout(t);
  }, [focusCategory, graph]);

  // Drop a selection whose node disappeared (forgotten / re-categorised)
  useEffect(() => {
    if (selectedId && graph && !nodeMap.has(selectedId)) setSelectedId(null);
  }, [graph, nodeMap, selectedId]);

  // Escape clears the selection
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      setSelectedId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ---------- actions ----------

  const tend = async () => {
    if (tending || !window.hollo?.brainTend) return;
    setTending(true);
    setTendError(null);
    setTendResult(null);
    try {
      const entry = await window.hollo.brainTend();
      setTendResult(entry);
      await load();
    } catch (e) {
      setTendError(e instanceof Error ? e.message : String(e));
    } finally {
      setTending(false);
    }
  };

  const resetView = () => {
    setSelectedId(null);
    graphRef.current?.resetView();
  };

  const selected = selectedId ? nodeMap.get(selectedId) : undefined;
  const reduced = isReduced();
  const hasMemories = stats.memories > 0 || state.memories.length > 0;

  // ---------- empty state ----------

  if (!loading && graph && stats.memories === 0 && state.memories.length === 0) {
    return <EmptyBrain onOpenMemories={onOpenMemories} />;
  }

  const presentCategories = CATEGORY_ORDER.filter((c) => (stats.perCat.get(c) || 0) > 0);
  const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

  return (
    <div className="brain-graph-layout">
      {/* ---------- Knowledge graph panel ---------- */}
      <section className="brain-panel brain-graph-panel">
        <div className="brain-section-head">
          <h2>Knowledge graph</h2>
          <div className="brain-head-actions">
            <label className="brain-search">
              <Search size={15} strokeWidth={1.6} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && setSearch('')}
                placeholder="Search your brain…"
                dir="auto"
                aria-label="Search your brain"
              />
              {search && (
                <button type="button" onClick={() => setSearch('')} title="Clear search" aria-label="Clear search">
                  <X size={13} />
                </button>
              )}
            </label>
            <button type="button" className="brain-icon-btn" title="Reset view" aria-label="Reset view" onClick={resetView}>
              <LocateFixed size={17} strokeWidth={1.6} />
            </button>
            <button
              type="button"
              className="brain-icon-btn"
              title={reduced ? 'Auto-rotate is off (reduced motion)' : autoRotate ? 'Pause rotation' : 'Auto-rotate'}
              aria-label={autoRotate && !reduced ? 'Pause rotation' : 'Auto-rotate'}
              data-on={(autoRotate && !reduced) || undefined}
              disabled={reduced}
              onClick={() => setAutoRotate((v) => !v)}
            >
              {autoRotate && !reduced ? <Pause size={17} strokeWidth={1.6} /> : <Rotate3d size={17} strokeWidth={1.6} />}
            </button>
          </div>
        </div>
        <p className="brain-muted brain-small brain-graph-stats">
          {plural(stats.memories, 'memory', 'memories')} · {plural(stats.topics, 'topic', 'topics')} · {plural(stats.connections, 'connection', 'connections')}
          {search.trim() && graph ? ` · ${countMatches(graph, search, category)} matching` : ''}
        </p>

        <div className="brain-frame">
          {graph && hasMemories && (
            <BrainGraph3D
              ref={graphRef}
              graph={graph}
              selectedId={selectedId}
              onSelect={setSelectedId}
              highlightCategory={category}
              search={search}
              themeColors={themeColors}
              autoRotate={autoRotate}
              className="absolute inset-0"
            />
          )}

          {(loading || (!graph && !loadError)) && (
            <div className="brain-frame__center">
              <Loader2 size={20} className="animate-spin" style={{ color: 'var(--accent-primary)' }} />
              <span className="brain-muted brain-small">Waking up your brain…</span>
            </div>
          )}
          {loadError && !graph && (
            <div className="brain-frame__center">
              <strong>Couldn’t load your brain</strong>
              <span className="brain-muted brain-small" dir="auto">
                {loadError}
              </span>
              <Button size="sm" onClick={() => void load()}>
                Try again
              </Button>
            </div>
          )}
          {tending && (
            <div className="brain-frame__status">
              <Loader2 size={13} className="animate-spin" />
              Tending — linking notes, updating your portrait…
            </div>
          )}
        </div>

        {/* legend / topic filter */}
        {presentCategories.length > 0 && (
          <div className="brain-legend" role="group" aria-label="Highlight a topic">
            <button
              type="button"
              aria-pressed={category === 'all'}
              onClick={() => {
                setCategory('all');
                setSelectedId(null);
              }}
            >
              All
            </button>
            {presentCategories.map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={category === c}
                onClick={() => {
                  // Fly to the topic and list its notes in the side panel
                  const next = category === c ? 'all' : c;
                  setCategory(next);
                  const hub = graph?.nodes.find((n) => n.type === 'category' && nodeCategory(n) === c);
                  setSelectedId(next === 'all' ? null : hub?.id || `cat:${c}`);
                }}
              >
                <i style={{ background: palette[c] }} />
                {CATEGORY_LABEL[c]}
                <span>{stats.perCat.get(c) || 0}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* ---------- Side panel ---------- */}
      <aside className="brain-panel brain-side">
        {selected ? (
          <NodePanel
            key={selected.id}
            node={selected}
            state={state}
            palette={palette}
            accent={themeColors.accent}
            nodeMap={nodeMap}
            neighbors={adjacency.get(selected.id) || []}
            onSelect={setSelectedId}
            onClose={() => setSelectedId(null)}
            onChanged={load}
          />
        ) : (
          <OverviewPanel
            state={state}
            stats={stats}
            tending={tending}
            tendResult={tendResult}
            tendError={tendError}
            onTend={tend}
            onOpenMemories={onOpenMemories}
          />
        )}
      </aside>
    </div>
  );
};

function countMatches(graph: BrainGraph, q: string, category: MemoryCategory | 'all'): number {
  const query = q.trim().toLowerCase();
  return graph.nodes.filter(
    (n) =>
      n.type !== 'me' &&
      (category === 'all' || nodeCategory(n) === category) &&
      (n.label.toLowerCase().includes(query) || (n.content || '').toLowerCase().includes(query))
  ).length;
}

// ---------------------------------------------------------------------------------------
// Side panel: selected node
// ---------------------------------------------------------------------------------------

/** The Markdown wiki page behind a note (projects get a full page: what it is, stack, highlights). */
const WikiPage: React.FC<{ title: string }> = ({ title }) => {
  const [page, setPage] = useState<{ file: string; text: string } | null>(null);
  useEffect(() => {
    let alive = true;
    void window.hollo?.brainPage?.(title).then((p) => alive && setPage(p || null));
    return () => {
      alive = false;
    };
  }, [title]);
  if (!page || page.text.trim().length < 20) return null;
  return (
    <div className="brain-quote">
      <div className="brain-label">Wiki page</div>
      <div dir="auto" className="brain-quote__scroll orion-scroll">
        <MarkdownText content={page.text.replace(/\[\[([^\]]+)\]\]/g, '**$1**')} />
      </div>
    </div>
  );
};

const PanelLabel: React.FC<{ children: React.ReactNode; right?: React.ReactNode }> = ({ children, right }) => (
  <div className="brain-panel-label">
    <span className="brain-label">{children}</span>
    {right}
  </div>
);

const NodePanel: React.FC<{
  node: GraphNode;
  state: HolloAppState;
  palette: Record<MemoryCategory, string>;
  accent: string;
  nodeMap: Map<string, GraphNode>;
  neighbors: Array<{ id: string; kind: 'category' | 'related' | 'part'; strength?: number }>;
  onSelect: (id: string) => void;
  onClose: () => void;
  onChanged: () => Promise<void>;
}> = ({ node, state, palette, accent, nodeMap, neighbors, onSelect, onClose, onChanged }) => {
  const assistant = assistantNameOf(state);
  const memory = node.type === 'memory' ? findMemory(state.memories, node.id) : undefined;
  const cat = nodeCategory(node) || memory?.category;
  const color = node.type === 'me' ? accent : cat ? palette[cat] : accent;
  const title = memory?.title || node.label;
  const content = memory?.content ?? node.content ?? '';
  const pinned = memory?.pinned ?? node.pinned ?? false;
  const source = memory?.source || node.source;
  const created = memory?.createdAt || node.createdAt;
  const memId = memory?.id || node.id;
  const isWiki = memory?.source === 'wiki' || node.source === 'wiki';

  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState(title);
  const [draftContent, setDraftContent] = useState(content);
  const [confirmForget, setConfirmForget] = useState(false);
  const [busy, setBusy] = useState<null | 'pin' | 'save' | 'forget'>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (kind: 'pin' | 'save' | 'forget', fn: () => Promise<unknown>) => {
    setBusy(kind);
    setError(null);
    try {
      await fn();
      await onChanged();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(null);
    }
  };

  // Connected notes, topics first, then strongest links
  const connected = neighbors
    .map((nb) => ({ ...nb, node: nodeMap.get(nb.id) }))
    .filter((nb): nb is typeof nb & { node: GraphNode } => !!nb.node && nb.node.type !== 'me')
    .sort((a, b) => {
      const ta = a.node.type === 'category' ? 0 : 1;
      const tb = b.node.type === 'category' ? 0 : 1;
      if (ta !== tb) return ta - tb;
      return (b.strength ?? 0) - (a.strength ?? 0);
    });
  const MAX_CHIPS = 36;

  const kindLabel = node.type === 'me' ? 'You' : node.type === 'category' ? 'Topic' : node.type === 'entity' ? 'Person or thing' : cat ? CATEGORY_LABEL[cat] : 'Note';

  return (
    <div className="brain-node">
      {/* header */}
      <div>
        <div className="brain-node__top">
          <span className="brain-chip brain-chip--dot">
            <i style={{ background: color }} />
            {kindLabel}
          </span>
          <button type="button" onClick={onClose} title="Close (Esc)" aria-label="Close" className="brain-icon-btn">
            <X size={17} strokeWidth={1.6} />
          </button>
        </div>

        {editing ? (
          <div className="brain-edit mt-3">
            <TextInput value={draftTitle} onChange={(e) => setDraftTitle(e.target.value)} placeholder="Title" autoFocus dir="auto" />
            <TextArea value={draftContent} onChange={(e) => setDraftContent(e.target.value)} rows={8} placeholder={`What should ${assistant} remember?`} dir="auto" />
            <div className="brain-button-row">
              <Button
                variant="primary"
                size="sm"
                disabled={busy === 'save' || !draftTitle.trim()}
                icon={busy === 'save' ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                onClick={async () => {
                  const ok = await run('save', () => window.hollo!.updateMemory(memId, { title: draftTitle.trim(), content: draftContent.trim() }));
                  if (ok) setEditing(false);
                }}
              >
                Save
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  setEditing(false);
                  setDraftTitle(title);
                  setDraftContent(content);
                }}
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <>
            <h2 dir="auto" className="brain-node__title">
              {title}
            </h2>
            {node.type === 'memory' && (
              <div className="brain-node__meta">
                {cat && <span>{CATEGORY_LABEL[cat]}</span>}
                {source && (
                  <>
                    <Dot />
                    <span>{SOURCE_LABEL[source] || source}</span>
                  </>
                )}
                {created ? (
                  <>
                    <Dot />
                    <span>{formatDate(created)}</span>
                  </>
                ) : null}
                {pinned && (
                  <>
                    <Dot />
                    <span className="brain-node__pinned">
                      <Pin size={10} /> Always in mind
                    </span>
                  </>
                )}
              </div>
            )}
            {node.type === 'category' && <div className="brain-node__meta">{(() => { const k = connected.filter((c) => c.node.type === 'memory').length; return `${k} ${k === 1 ? 'note' : 'notes'} in this topic`; })()}</div>}
          </>
        )}
      </div>

      {/* content */}
      {!editing && content && (
        <div dir="auto" className={`brain-quote ${isWiki ? 'brain-quote--scroll orion-scroll' : 'whitespace-pre-wrap'}`}>
          {isWiki ? <MarkdownText content={content.replace(/\[\[([^\]]+)\]\]/g, '**$1**')} /> : content}
        </div>
      )}
      {!editing && node.type === 'memory' && !node.id.startsWith('sec:') && memory?.source !== 'wiki' && <WikiPage title={title} />}
      {!editing && (node.type === 'memory' || node.type === 'category' || node.type === 'entity') && (
        <Button
          size="sm"
          variant="soft"
          icon={<Sparkles size={13} strokeWidth={1.6} />}
          onClick={() =>
            window.dispatchEvent(
              new CustomEvent('orion:ask', {
                detail:
                  node.type === 'category'
                    ? `What do you know about my ${title.toLowerCase()}? Summarize and tell me what is missing.`
                    : `Tell me more about "${title}" — what you know and what I could do next.`,
              })
            )
          }
        >
          Ask {assistant} about this
        </Button>
      )}
      {!editing && node.type === 'me' && (
        <div className="brain-muted brain-body">
          This is you — the centre of {assistant}’s brain. Every topic and note orbits around you.
          {state.profile?.portrait?.text && (
            <div dir="auto" className="brain-quote whitespace-pre-wrap mt-3">
              {state.profile.portrait.text}
            </div>
          )}
        </div>
      )}

      {/* actions */}
      {node.type === 'memory' && !node.id.startsWith('sec:') && !editing && (
        <div className="space-y-2">
          <div className="brain-button-row">
            <Button
              size="sm"
              variant={pinned ? 'soft' : 'ghost'}
              disabled={!!busy}
              icon={busy === 'pin' ? <Loader2 size={12} className="animate-spin" /> : pinned ? <PinOff size={13} strokeWidth={1.6} /> : <Pin size={13} strokeWidth={1.6} />}
              onClick={() => void run('pin', () => window.hollo!.togglePinMemory(memId))}
              title={pinned ? 'Recall only when relevant' : `Keep this in ${assistant}’s mind in every conversation`}
            >
              {pinned ? 'Unpin' : 'Pin'}
            </Button>
            <Button
              size="sm"
              disabled={!!busy}
              icon={<Pencil size={13} strokeWidth={1.6} />}
              onClick={() => {
                setDraftTitle(title);
                setDraftContent(content);
                setEditing(true);
                setConfirmForget(false);
              }}
            >
              Edit
            </Button>
            {!confirmForget && (
              <Button size="sm" variant="danger" disabled={!!busy} icon={<Trash2 size={13} strokeWidth={1.6} />} onClick={() => setConfirmForget(true)}>
                Forget
              </Button>
            )}
          </div>
          {confirmForget && (
            <div className="brain-confirm">
              <p>Forget this note? {assistant} won’t remember it anymore. This can’t be undone.</p>
              <div className="brain-button-row">
                <Button
                  size="sm"
                  variant="danger"
                  disabled={busy === 'forget'}
                  icon={busy === 'forget' ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={13} strokeWidth={1.6} />}
                  onClick={async () => {
                    const ok = await run('forget', () => window.hollo!.deleteMemory(memId));
                    if (ok) onClose();
                  }}
                >
                  Forget it
                </Button>
                <Button size="sm" onClick={() => setConfirmForget(false)}>
                  Keep
                </Button>
              </div>
            </div>
          )}
          {error && (
            <div dir="auto" className="brain-error">
              {error}
            </div>
          )}
        </div>
      )}

      {/* connections */}
      {connected.length > 0 && (
        <div>
          <PanelLabel right={<span className="brain-muted brain-small">{connected.length}</span>}>
            {node.type === 'category' ? 'Notes in this topic' : node.type === 'me' ? 'Topics' : 'Connected notes'}
          </PanelLabel>
          <div className="brain-links">
            {connected.slice(0, MAX_CHIPS).map((nb) => {
              const c = nodeCategory(nb.node);
              const col = c ? palette[c] : accent;
              return (
                <button key={nb.id} type="button" onClick={() => onSelect(nb.id)} title={nb.node.label} data-related={nb.kind === 'related' || undefined}>
                  <i style={{ background: col }} />
                  <span dir="auto">{nb.node.label}</span>
                </button>
              );
            })}
          </div>
          {connected.length > MAX_CHIPS && <div className="brain-muted brain-small mt-2">+{connected.length - MAX_CHIPS} more</div>}
        </div>
      )}
      {node.type === 'memory' && connected.every((c) => c.kind !== 'related') && (
        <div className="brain-muted brain-small">No related notes yet — {assistant} links notes with similar meaning when it tends the brain.</div>
      )}
    </div>
  );
};

const Dot = () => <span style={{ opacity: 0.5 }}>·</span>;

// ---------------------------------------------------------------------------------------
// Side panel: nothing selected (stats, tending, recent journal)
// ---------------------------------------------------------------------------------------

const OverviewPanel: React.FC<{
  state: HolloAppState;
  stats: { memories: number; topics: number; connections: number };
  tending: boolean;
  tendResult: BrainJournalEntry | null;
  tendError: string | null;
  onTend: () => void;
  onOpenMemories: () => void;
}> = ({ state, stats, tending, tendResult, tendError, onTend, onOpenMemories }) => {
  const assistant = assistantNameOf(state);
  const journal = [...(state.brain?.journal || [])].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 4);
  const lastTended = state.brain?.lastTendedAt;

  return (
    <div className="brain-node">
      <div className="brain-section-head">
        <h2>Your brain</h2>
      </div>
      <div className="brain-rows">
        <div className="brain-row">
          <BrainGlyph tone="rose" icon={<Brain size={18} strokeWidth={1.6} />} />
          <div className="brain-row__copy">
            <strong>{stats.memories.toLocaleString()} {stats.memories === 1 ? 'memory' : 'memories'}</strong>
            <span>Everything {assistant} knows about you</span>
          </div>
        </div>
        <div className="brain-row">
          <BrainGlyph tone="sand" icon={<Tags size={18} strokeWidth={1.6} />} />
          <div className="brain-row__copy">
            <strong>{stats.topics.toLocaleString()} {stats.topics === 1 ? 'topic' : 'topics'}</strong>
            <span>Family, work, routines and more</span>
          </div>
        </div>
        <div className="brain-row">
          <BrainGlyph tone="sage" icon={<Network size={18} strokeWidth={1.6} />} />
          <div className="brain-row__copy">
            <strong>{stats.connections.toLocaleString()} {stats.connections === 1 ? 'connection' : 'connections'}</strong>
            <span>Notes linked by similar meaning</span>
          </div>
        </div>
      </div>

      {/* tending */}
      <div className="space-y-2">
        <Button
          variant="primary"
          className="w-full"
          disabled={tending}
          onClick={onTend}
          icon={tending ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} strokeWidth={1.6} />}
        >
          {tending ? 'Tending the brain…' : 'Tend the brain now'}
        </Button>
        <p className="brain-muted brain-small">
          {tending
            ? 'Linking related notes, refreshing the wiki and your portrait. This can take up to a minute.'
            : lastTended
              ? `Last tended ${formatDate(lastTended)}. ${assistant} also tends it daily on its own.`
              : `${assistant} tends its brain daily: links related notes, writes a wiki and updates its picture of you.`}
        </p>
        {tendResult && !tending && (
          <div className="brain-banner" data-tone="sage">
            <Check size={14} /> Done — learned {tendResult.learned}, linked {tendResult.linked}.
          </div>
        )}
        {tendError && (
          <div dir="auto" className="brain-error">
            {tendError}
          </div>
        )}
        <div className="brain-button-row">
          <button type="button" className="brain-quiet" onClick={() => void window.hollo?.openFolder('brain')}>
            <FolderOpen size={15} strokeWidth={1.6} /> Open in {fileManagerName(state)} / Obsidian
          </button>
          <button type="button" className="brain-quiet" onClick={onOpenMemories}>
            <List size={15} strokeWidth={1.6} /> Browse as a list
          </button>
        </div>
      </div>

      {/* journal */}
      <div>
        <PanelLabel>Brain journal</PanelLabel>
        {journal.length === 0 ? (
          <p className="brain-muted brain-small">No entries yet. Each tending leaves a short note here.</p>
        ) : (
          <div className="brain-rows">
            {journal.map((j, i) => (
              <div key={`${j.date}-${i}`} className="brain-row brain-row--compact">
                <div className="brain-row__copy">
                  <strong>{formatJournalDate(j.date)}</strong>
                  {j.summary && <span dir="auto">{j.summary}</span>}
                </div>
                <div className="brain-row__end">
                  {j.learned > 0 && <span className="brain-chip" data-tone="sage">+{j.learned}</span>}
                  {j.linked > 0 && <span className="brain-chip">{j.linked} linked</span>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <p className="brain-muted brain-small">Tip: click any dot to read it. Drag to rotate, scroll to zoom, Esc to step back.</p>
    </div>
  );
};

// ---------------------------------------------------------------------------------------
// Empty state
// ---------------------------------------------------------------------------------------

const EmptyBrain: React.FC<{ onOpenMemories: () => void }> = ({ onOpenMemories }) => {
  const assistant = useAssistantName();
  return (
    <section className="brain-panel">
      <div className="brain-empty brain-empty--large">
        <BrainGlyph tone="sage" icon={<Brain size={22} strokeWidth={1.6} />} />
        <h2 className="brain-empty__title">Your brain is still empty</h2>
        <span>
          As you talk with {assistant} it quietly learns about you — the people in your life, your routines, projects and preferences — and links related ideas into a graph you
          can explore right here.
        </span>
        <span>Start with a short interview or add a few notes yourself.</span>
        <div className="brain-button-row mt-3">
          <Button variant="primary" icon={<MessageCircleQuestion size={14} strokeWidth={1.6} />} onClick={onOpenMemories}>
            Teach {assistant} about you
          </Button>
          <Button icon={<FolderOpen size={14} strokeWidth={1.6} />} onClick={() => void window.hollo?.openFolder('brain')}>
            Open brain folder
          </Button>
        </div>
      </div>
    </section>
  );
};

export default BrainView;
