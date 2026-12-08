import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BarChart3, Brain, CalendarDays, ChevronDown, Compass, Repeat, ChevronsLeft, ChevronsRight, FolderGit2, Hash, Inbox, LayoutGrid, LifeBuoy, MessageSquare, Mic, Plug, Search, Settings, X } from 'lucide-react';
import type { Conversation, NavView } from '../../types/hollo';
import { BAR_MAX, splitBar } from './tabBar';

/** The tabs always on top of the panel, and the screens each one shows. Plugins never add tabs on
 *  their own: you pin the ones you use (Plugins screen), so the bar stays short however many you add. */
export const PANEL_TABS: Array<{ label: string; view: NavView; icon: React.ElementType; also?: NavView[] }> = [
  { label: 'Today', view: 'dashboard', icon: CalendarDays },
  { label: 'Discover', view: 'discover', icon: Compass },
  { label: 'Routines', view: 'automations', icon: Repeat, also: ['watches', 'helpers'] },
];
/** How many plugin screens you can pin. The bar shows as many as fit its count (5 items on the phone,
 *  7 on the computer, both lower in Settings → Navigation); the rest are listed at the top of More. */
export const PIN_LIMIT = 5;
/** Pins the phone's bar shows by default (5 items: 3 fixed tabs, 1 pin, More) */
export const PHONE_PIN_LIMIT = BAR_MAX.phone - 1 - PANEL_TABS.length;

/** The More menu: always this short list. Every plugin screen lives under Plugins. */
export const MORE: Array<{ label: string; view: NavView; icon: React.ElementType; also?: NavView[] }> = [
  { label: 'Plugins', view: 'plugins', icon: LayoutGrid },
  { label: 'History', view: 'conversations', icon: MessageSquare },
  { label: 'Memory', view: 'brain', icon: Brain, also: ['knowledge', 'brain_settings'] },
  { label: 'Connections', view: 'connections', icon: Plug },
  { label: 'Usage', view: 'usage', icon: BarChart3 },
  { label: 'Help', view: 'help', icon: LifeBuoy },
  { label: 'Settings', view: 'system', icon: Settings, also: ['router', 'profile', 'messages_settings'] },
];

/** A plugin's screen: opened from the Plugins grid or pinned as a tab. */
export interface PluginScreen { view: NavView; label: string; icon: React.ElementType; description?: string; defaultTab?: boolean }

/** Icons for the built-in plugins' screens (extension screens bring their own). */
export const PLUGIN_ICONS: Record<string, React.ElementType> = { needs: Inbox, projects: FolderGit2, meetings: Mic };

/** The pinned plugin screens, in order: your choice, or the plugins' own default until you choose. */
export const pinnedScreens = (screens: PluginScreen[], pinned: NavView[] | undefined, hidden: NavView[], limit = PIN_LIMIT, autofill = true) => {
  const shown = screens.filter((x) => !hidden.includes(x.view));
  const chosen = pinned ? pinned.map((v) => shown.find((x) => x.view === v)).filter((x): x is PluginScreen => Boolean(x)) : [];
  if (!autofill) return chosen.slice(0, limit);
  // The bar is never left short, on the phone too: your pins first, then the plugins' own default tabs
  // and the next plugin screens, until three are offered (the panel shows as many as its bar has room for)
  const rest = shown.filter((x) => !chosen.includes(x));
  return [...chosen, ...rest.filter((x) => x.defaultTab), ...rest.filter((x) => !x.defaultTab)].slice(0, Math.max(chosen.length, Math.min(limit, 3)));
};

/** Every screen you can hide from the panel (Settings → Navigation). */
export const PANEL_DESTINATIONS: Array<{ id: NavView; label: string }> = [
  ...PANEL_TABS.map((t) => ({ id: t.view, label: t.label })),
  { id: 'watches', label: 'Watches' },
  { id: 'helpers', label: 'Helpers' },
  ...MORE.filter((m) => m.view !== 'system' && m.view !== 'plugins').map((m) => ({ id: m.view, label: m.label })),
];

/** The panel's widths on the computer: beside the chat, wide, or nearly all of the window (the chat folds into a rail). */
export type PanelSize = 'half' | 'wide' | 'full';
export const PANEL_SIZES: PanelSize[] = ['half', 'wide', 'full'];
/** The panel's share of the window at each size (full leaves the chat's rail, see --rail-w in companion.css) */
const SIZE_SHARE: Record<PanelSize, (win: number) => number> = { half: () => 0.555, wide: () => 0.72, full: (win) => 1 - 104 / win };

interface CompanionPanelProps {
  view: NavView;
  phone: boolean;
  hidden: NavView[];
  needsCount: number;
  /** Plugin screens: all of them are on the Plugins screen; these are the ones pinned as tabs */
  pinned?: PluginScreen[];
  /** How many items the tab bar shows, More included (5 on the phone, 7 on the computer, or fewer: Settings → Navigation) */
  barItems?: number;
  /** How wide the panel is on the computer (the phone's sheet has its own half and full) */
  size?: PanelSize;
  onSize?: (size: PanelSize) => void;
  onNavigate: (view: NavView) => void;
  onClose: () => void;
  children: React.ReactNode;
}

/**
 * Everything that isn't the conversation opens here: beside the chat on the computer, as a pull-up sheet
 * on the phone (a sheet: its grab bar swipes up to full screen and down to close).
 */
/** The panel's tabs, in order: the fixed ones, then the plugin screens you pinned. */
export const panelTabs = (hidden: NavView[], pinned: PluginScreen[] = [], fixedShown = PANEL_TABS.length) =>
  [...PANEL_TABS.filter((t) => !hidden.includes(t.view)).slice(0, fixedShown), ...pinned.map((x) => ({ label: x.label, view: x.view, also: undefined as NavView[] | undefined }))].filter((t) => !hidden.includes(t.view));

export const CompanionPanel: React.FC<CompanionPanelProps> = ({ view, phone, hidden, needsCount, pinned = [], barItems, size = 'half', onSize, onNavigate, onClose, children }) => {
  const [menuOpen, setMenuOpen] = useState(false);
  // On the computer, pinned tabs that don't fit the panel's width move into More (never cut off)
  const pinKey = pinned.map((x) => x.view).join();
  const [fit, setFit] = useState(pinned.length);
  // At most 7 items on the computer (3 fixed tabs, 3 pins, More) and 5 on the phone (3 fixed, 1 pin, More),
  // or fewer if you chose so in Settings → Navigation. Further pins, fixed tabs that don't get a place, and
  // (on the computer) pins that don't fit the panel's width are listed at the top of More. On the phone the
  // labels shorten instead, so the bar keeps its 5 (a long tab name used to push the pin out).
  const fixedTabs = PANEL_TABS.filter((t) => !hidden.includes(t.view));
  const { fixedShown, pinsShown } = splitBar(barItems ?? (phone ? BAR_MAX.phone : BAR_MAX.desktop), fixedTabs.length, pinned.length);
  const cap = phone ? pinsShown : Math.min(fit, pinsShown);
  const shownPins = pinned.slice(0, cap);
  const overflowPins = pinned.slice(cap).filter((x) => !hidden.includes(x.view));
  const tabs = panelTabs(hidden, shownPins, fixedShown);
  const more = [
    ...fixedTabs.slice(fixedShown).map((t) => ({ label: t.label, view: t.view, icon: t.icon, also: t.also })),
    ...overflowPins.map((x) => ({ label: x.label, view: x.view, icon: x.icon, also: undefined as NavView[] | undefined })),
    ...MORE.filter((m) => !hidden.includes(m.view)),
  ];
  // A plugin screen that isn't pinned shows as "Plugins" being open
  const onTab = tabs.find((t) => t.view === view || t.also?.includes(view));
  const inMore = onTab ? undefined : more.find((m) => m.view === view || m.also?.includes(view) || (m.view === 'system' && view.startsWith('settings:')))
    ?? (view === 'needs' || view === 'projects' || view.startsWith('ext:') ? MORE[0] : undefined);
  const needsBadge = needsCount > 0 && !tabs.some((t) => t.view === 'needs');

  const [drag, setDrag] = useState(0);
  const [full, setFull] = useState(false);
  const start = useRef<number | null>(null);
  const navRef = useRef<HTMLElement>(null);
  // start from all pins when they change or the panel resizes, then drop the last until the row fits
  useEffect(() => {
    setFit(pinned.length);
    const nav = navRef.current;
    if (!nav || typeof ResizeObserver === 'undefined') return;
    let w = nav.clientWidth;
    const ro = new ResizeObserver(() => { if (Math.abs(nav.clientWidth - w) > 2) { w = nav.clientWidth; setFit(pinned.length); } });
    ro.observe(nav);
    return () => ro.disconnect();
  }, [phone, pinKey, view]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav || phone || fit <= 0) return;
    if (nav.scrollWidth > nav.clientWidth + 1) setFit((f) => Math.max(0, f - 1));
  });
  useEffect(() => {
    if (!phone) return;
    // scroll only the tab row (scrollIntoView also scrolled the page sideways)
    const nav = navRef.current;
    const on = nav?.querySelector<HTMLElement>('[data-on]');
    if (nav && on) nav.scrollTo({ left: on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2, behavior: 'smooth' });
  }, [phone, view]);

  useEffect(() => {
    if (!menuOpen) return;
    const close = () => setMenuOpen(false);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [menuOpen]);

  // Only the grab bar drags the sheet (the tabs never move it): swipe up for full screen,
  // down from full back to half, and down from half to close.
  const onPointerDown = (e: React.PointerEvent) => {
    if (!phone) return;
    start.current = e.clientY;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (start.current === null) return;
    setDrag(e.clientY - start.current);
  };
  const onPointerUp = () => {
    if (start.current === null) return;
    start.current = null;
    if (drag < -50) setFull(true);
    else if (drag > 70) { if (full) setFull(false); else onClose(); }
    setDrag(0);
  };

  // The computer: drag the panel's left edge to any of the three widths (it snaps to the nearest),
  // or step with the arrows in the corner.
  const step = PANEL_SIZES.indexOf(size);
  const [edge, setEdge] = useState<number | null>(null);
  const edgeStart = useRef<{ x: number; w: number; win: number } | null>(null);
  const onEdgeDown = (e: React.PointerEvent) => {
    if (phone || !onSize) return;
    const panel = (e.currentTarget as HTMLElement).parentElement;
    const app = panel?.parentElement;
    if (!panel || !app) return;
    edgeStart.current = { x: e.clientX, w: panel.getBoundingClientRect().width, win: app.getBoundingClientRect().width };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onEdgeMove = (e: React.PointerEvent) => {
    const s = edgeStart.current;
    if (!s) return;
    setEdge(Math.max(s.win * 0.4, Math.min(s.win - 96, s.w + s.x - e.clientX)));
  };
  const onEdgeUp = () => {
    const s = edgeStart.current;
    edgeStart.current = null;
    if (!s || edge === null || !onSize) { setEdge(null); return; }
    const share = edge / s.win;
    // the nearest width, by the share of the window it takes
    const near = PANEL_SIZES.reduce((best, k) => (Math.abs(SIZE_SHARE[k](s.win) - share) < Math.abs(SIZE_SHARE[best](s.win) - share) ? k : best), size);
    setEdge(null);
    onSize(near);
  };

  return (
    <aside className="cmp-panel" aria-label="Panel" data-full={phone && full ? 'true' : undefined} data-dragging={drag || edge !== null ? 'true' : undefined}
      style={edge !== null ? ({ width: `${edge}px` } as React.CSSProperties) : drag > 0 ? ({ '--drag': `${drag}px` } as React.CSSProperties) : drag < 0 && !full ? ({ '--sheet-h': `calc(76dvh + ${-drag}px)` } as React.CSSProperties) : undefined}>
      {!phone && onSize && (
        <div className="cmp-panel__edge" role="separator" aria-orientation="vertical" aria-label="Drag to make the panel wider or narrower"
          title="Drag to resize · double-click to switch" onPointerDown={onEdgeDown} onPointerMove={onEdgeMove} onPointerUp={onEdgeUp} onPointerCancel={onEdgeUp}
          onDoubleClick={() => onSize(size === 'half' ? 'wide' : 'half')}>
          <span />
        </div>
      )}
      <div className="cmp-panel__grab" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
        <span />
      </div>
      <header className="cmp-panel__top">
        <nav className="cmp-tabs" ref={navRef}>
          {tabs.map((t) => (
            <React.Fragment key={t.view}>
              <button type="button" data-on={t === onTab ? 'true' : undefined} onClick={() => onNavigate(t.view)} title={t.label}>
                <span className="cmp-tabs__label">{t.label}</span>
                {t.view === 'needs' && needsCount > 0 && <em className="cmp-tabs__badge">{needsCount}</em>}
              </button>
              {/* the dot between tabs is its own item, so it sits exactly halfway however the row is spaced */}
              <span className="cmp-tabs__sep" aria-hidden>·</span>
            </React.Fragment>
          ))}
          <div className="cmp-more" onPointerDown={(e) => e.stopPropagation()}>
            <button type="button" data-on={inMore ? 'true' : undefined} aria-haspopup="true" aria-expanded={menuOpen} onClick={() => setMenuOpen((v) => !v)}>
              <span className="cmp-tabs__label">{inMore ? inMore.label : 'More'}</span>
              {needsBadge && !menuOpen && <i className="cmp-more__dot" aria-label={`${needsCount} need you`} />}
              <ChevronDown size={16} strokeWidth={1.8} />
            </button>
            {menuOpen && (
              <div className="cmp-menu" role="menu">
                {more.map((m) => {
                  const Icon = m.icon;
                  return (
                    <button key={m.view} type="button" role="menuitem" onClick={() => { setMenuOpen(false); onNavigate(m.view); }}>
                      <Icon size={18} strokeWidth={1.6} />
                      {m.label}
                      {((m.view === 'plugins' && needsBadge && !overflowPins.some((x) => x.view === 'needs')) || (m.view === 'needs' && needsCount > 0)) && <em>{needsCount}</em>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </nav>
        {!phone && onSize && (
          <div className="cmp-size" role="group" aria-label="Panel width">
            <button type="button" onClick={() => onSize(PANEL_SIZES[step - 1])} disabled={step <= 0}
              aria-label="Narrower: more room for the chat" title="Narrower: more room for the chat">
              <ChevronsRight size={19} strokeWidth={1.8} />
            </button>
            <span className="cmp-size__dots">
              {PANEL_SIZES.map((k) => (
                <button key={k} type="button" data-on={k === size ? 'true' : undefined} onClick={() => onSize(k)}
                  aria-label={k === 'half' ? 'Beside the chat' : k === 'wide' ? 'Wide' : 'Full'} title={k === 'half' ? 'Beside the chat' : k === 'wide' ? 'Wide' : 'Full'}><i /></button>
              ))}
            </span>
            <button type="button" onClick={() => onSize(PANEL_SIZES[step + 1])} disabled={step >= PANEL_SIZES.length - 1}
              aria-label="Wider: see more here" title="Wider: see more here">
              <ChevronsLeft size={19} strokeWidth={1.8} />
            </button>
          </div>
        )}
        <button type="button" className="cmp-panel__close" onClick={onClose} aria-label="Close panel">
          <X size={20} strokeWidth={1.7} />
        </button>
      </header>
      <div className="cmp-panel__body">{children}</div>
    </aside>
  );
};

/** One stretch of the conversation about one topic, on one day. */
interface TopicRun { topic: string; day: string; firstId: string; first: string; count: number; at: number }

function dayLabel(t: number): string {
  const d = new Date(t);
  const today = new Date();
  const y = new Date(); y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' });
}

/** The questions of a conversation grouped into topic runs, newest first, under their day. */
export function topicRuns(conv?: Conversation): Array<{ day: string; runs: TopicRun[] }> {
  if (!conv) return [];
  const runs: TopicRun[] = [];
  let last: TopicRun | undefined;
  for (const m of conv.messages) {
    if (m.role !== 'user') continue;
    const topic = m.topic || last?.topic || 'Conversation';
    const day = dayLabel(m.timestamp);
    if (last && last.topic === topic && last.day === day) { last.count += 1; last.at = m.timestamp; continue; }
    last = { topic, day, firstId: m.id, first: m.content, count: 1, at: m.timestamp };
    runs.push(last);
  }
  const days: Array<{ day: string; runs: TopicRun[] }> = [];
  for (const r of runs.reverse()) {
    const d = days.find((x) => x.day === r.day);
    if (d) d.runs.push(r); else days.push({ day: r.day, runs: [r] });
  }
  return days;
}

/**
 * "History" in the panel. The open conversation is one long talk: browse it by day and topic (Hollo
 * names the topics as you go) or search it, and a tap takes the chat back to that moment. Separate
 * chats (started with +) are listed underneath; pick one and it carries on in the chat.
 */
export const ConversationPicker: React.FC<{ conversations: Conversation[]; activeId?: string; onPick: (id: string) => void; onJump: (messageId: string) => void }> = ({ conversations, activeId, onPick, onJump }) => {
  const [query, setQuery] = useState('');
  const active = conversations.find((c) => c.id === activeId);
  const list = [...conversations]
    .filter((c) => c.id !== activeId && c.id !== 'conv-briefings' && c.messages.some((m) => m.role === 'user'))
    .sort((a, b) => lastAt(b) - lastAt(a));
  const q = query.trim().toLowerCase();
  const hits = q && active
    ? active.messages.filter((m) => (m.role === 'user' || m.role === 'assistant') && `${m.topic ?? ''} ${m.content}`.toLowerCase().includes(q)).slice(-30).reverse()
    : [];
  const days = topicRuns(active);
  return (
    <div className="cmp-convs">
      <p className="cmp-eyebrow">This conversation</p>
      <h2 className="cmp-title">History</h2>
      <p className="cmp-lede">One conversation that keeps going. Hollo names each topic, so you can go back to any moment.</p>
      <label className="cmp-search">
        <Search size={17} strokeWidth={1.7} />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search what you talked about" dir="auto" />
      </label>
      {q ? (
        <ul className="cmp-list">
          {hits.length === 0 && <li className="cmp-list__empty">Nothing found.</li>}
          {hits.map((m) => (
            <li key={m.id}>
              <button type="button" onClick={() => onJump(m.id)}>
                <MessageSquare size={18} strokeWidth={1.6} />
                <span className="cmp-list__main">
                  <strong dir="auto">{m.topic || (m.role === 'user' ? 'You' : 'Answer')}</strong>
                  <span dir="auto">{m.content}</span>
                </span>
                <time>{dayLabel(m.timestamp)}</time>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        days.map((d) => (
          <section key={d.day} className="cmp-day">
            <h3>{d.day}</h3>
            <ul className="cmp-list">
              {d.runs.map((r) => (
                <li key={r.firstId}>
                  <button type="button" onClick={() => onJump(r.firstId)}>
                    <Hash size={17} strokeWidth={1.7} />
                    <span className="cmp-list__main">
                      <strong dir="auto">{r.topic}</strong>
                      <span dir="auto">{r.first}</span>
                    </span>
                    <time>{r.count > 1 ? `${r.count} questions` : new Date(r.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
      {list.length > 0 && !q && (
        <section className="cmp-day">
          <h3>Separate chats</h3>
          <ul className="cmp-list">
            {list.map((c) => {
              const lastUser = [...c.messages].reverse().find((m) => m.role === 'user');
              return (
                <li key={c.id}>
                  <button type="button" onClick={() => onPick(c.id)}>
                    <MessageSquare size={18} strokeWidth={1.6} />
                    <span className="cmp-list__main">
                      <strong dir="auto">{c.title}</strong>
                      {lastUser && <span dir="auto">{lastUser.content}</span>}
                    </span>
                    <time>{new Date(lastAt(c)).toLocaleDateString([], { day: 'numeric', month: 'short' })}</time>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
};

function lastAt(c: Conversation): number {
  return c.messages[c.messages.length - 1]?.timestamp ?? 0;
}
