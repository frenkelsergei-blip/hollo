import React, { useEffect, useRef, useState } from 'react';
import { Brain, ChevronDown, FolderGit2, Hash, Inbox, LifeBuoy, MessageSquare, Plug, Puzzle, Search, Settings, X } from 'lucide-react';
import type { Conversation, NavView } from '../../types/hollo';

/** The tabs always on top of the panel, and the screens each one shows. */
export const PANEL_TABS: Array<{ label: string; view: NavView; also?: NavView[] }> = [
  { label: 'Today', view: 'dashboard' },
  { label: 'Discover', view: 'discover' },
  { label: 'Routines', view: 'automations' },
  { label: 'Watches', view: 'watches' },
];

/** Screens in the More menu. Plugin screens (manifest `nav`) are added after these. */
export const MORE: Array<{ label: string; view: NavView; icon: React.ElementType; also?: NavView[] }> = [
  { label: 'Needs you', view: 'needs', icon: Inbox },
  { label: 'Projects', view: 'projects', icon: FolderGit2 },
  { label: 'History', view: 'conversations', icon: MessageSquare },
  { label: 'Memory', view: 'brain', icon: Brain, also: ['knowledge', 'brain_settings'] },
  { label: 'Connections', view: 'connections', icon: Plug },
  { label: 'Help', view: 'help', icon: LifeBuoy },
  { label: 'Settings', view: 'system', icon: Settings, also: ['router', 'profile', 'messages_settings'] },
];

/** Every screen you can hide from the panel (Settings → Navigation). */
export const PANEL_DESTINATIONS: Array<{ id: NavView; label: string }> = [
  ...PANEL_TABS.map((t) => ({ id: t.view, label: t.label })),
  ...MORE.filter((m) => m.view !== 'system').map((m) => ({ id: m.view, label: m.label })),
];

interface CompanionPanelProps {
  view: NavView;
  phone: boolean;
  hidden: NavView[];
  needsCount: number;
  /** Screens that plugins add (their manifest `nav`): a tab when `tab` is set, else in More */
  extraScreens?: Array<{ view: NavView; label: string; tab?: boolean; icon?: React.ElementType }>;
  onNavigate: (view: NavView) => void;
  onClose: () => void;
  children: React.ReactNode;
}

/**
 * Everything that isn't the conversation opens here: beside the chat on the computer, as a pull-up sheet
 * on the phone (a sheet: its grab bar swipes up to full screen and down to close).
 */
/** The panel's tabs, in order: the built-in ones and any extension screen shown as a tab. */
export const panelTabs = (hidden: NavView[], extraScreens: NonNullable<CompanionPanelProps['extraScreens']> = []) =>
  [...PANEL_TABS, ...extraScreens.filter((x) => x.tab).map((x) => ({ label: x.label, view: x.view }))].filter((t) => !hidden.includes(t.view));

export const CompanionPanel: React.FC<CompanionPanelProps> = ({ view, phone, hidden, needsCount, extraScreens = [], onNavigate, onClose, children }) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const tabs = panelTabs(hidden, extraScreens);
  const more = [...extraScreens.filter((x) => !x.tab).map((x) => ({ label: x.label, view: x.view, icon: x.icon || Puzzle, also: undefined })), ...MORE]
    .filter((m) => !hidden.includes(m.view));
  const inMore = more.find((m) => m.view === view || m.also?.includes(view) || (m.view === 'system' && view.startsWith('settings:')));

  const [drag, setDrag] = useState(0);
  const [full, setFull] = useState(false);
  const start = useRef<number | null>(null);
  const navRef = useRef<HTMLElement>(null);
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

  return (
    <aside className="cmp-panel" aria-label="Panel" data-full={phone && full ? 'true' : undefined} data-dragging={drag ? 'true' : undefined}
      style={drag > 0 ? ({ '--drag': `${drag}px` } as React.CSSProperties) : drag < 0 && !full ? ({ '--sheet-h': `calc(76dvh + ${-drag}px)` } as React.CSSProperties) : undefined}>
      <div className="cmp-panel__grab" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
        <span />
      </div>
      <header className="cmp-panel__top">
        <nav className="cmp-tabs" ref={navRef}>
          {tabs.map((t) => (
            <button key={t.view} type="button" data-on={view === t.view ? 'true' : undefined} onClick={() => onNavigate(t.view)}>
              {t.label}
            </button>
          ))}
          <div className="cmp-more" onPointerDown={(e) => e.stopPropagation()}>
            <button type="button" data-on={inMore ? 'true' : undefined} aria-haspopup="true" aria-expanded={menuOpen} onClick={() => setMenuOpen((v) => !v)}>
              {inMore ? inMore.label : 'More'} <ChevronDown size={16} strokeWidth={1.8} />
            </button>
            {menuOpen && (
              <div className="cmp-menu" role="menu">
                {more.map((m) => {
                  const Icon = m.icon;
                  return (
                    <button key={m.view} type="button" role="menuitem" onClick={() => { setMenuOpen(false); onNavigate(m.view); }}>
                      <Icon size={18} strokeWidth={1.6} />
                      {m.label}
                      {m.view === 'needs' && needsCount > 0 && <em>{needsCount}</em>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </nav>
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
