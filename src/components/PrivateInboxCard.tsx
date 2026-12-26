import React, { useCallback, useRef, useState } from 'react';
import { CalendarPlus, Check, ChevronRight, ExternalLink, Inbox, Loader2, Lock, Megaphone, MessageCircle, Send, Settings2, Sparkles, Tag, Users, X } from 'lucide-react';
import { InboxItem, InboxKind, HolloAppState } from '../types/hollo';
import { assistantNameOf } from '../utils/assistantName';
import { chatOpenUrl } from '../../electron/engine/replyRules';
import { nativePostUrl } from '../../electron/engine/inboxFormat';
import { sourceMetaFor } from '../../electron/engine/inboxSources';
import { isRelevant } from '../../electron/engine/relevance';
import { extensionCalendarEvents } from '../extensions';

export const isHebrewText = (s?: string): boolean => Boolean(s && /[\u0590-\u05FF]/.test(s));

const KIND_PRIORITY: Record<InboxKind, number> = {
  reply_nudge: 0,
  group_event: 1,
  group_note: 2,
  pick: 3,
};

function when(e?: InboxItem['event']): string {
  if (!e?.date) return '';
  const d = new Date(`${e.date}T${e.time || '12:00'}`);
  const day = d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  return e.time ? `${day} · ${e.time}` : day;
}

/** Where a message came from — readable contrast on warm paper + dark surfaces, with distinct icons. */
export const SOURCE_STYLE: Record<string, { label: string; color: string }> = {
  whatsapp: { label: 'WhatsApp', color: '#16794c' },
  telegram: { label: 'Telegram', color: '#0284c7' },
};

export type InboxSourceFilter = 'all' | string;
/** Which app an item came from; older items carry no source, but a Telegram chat id starts with "tg:" */
export const inboxSource = (i: { source?: string; chatId?: string }): string =>
  i.source || (i.chatId?.startsWith('tg:') ? 'telegram' : 'whatsapp');

export const SourceBadge: React.FC<{ source?: string; compact?: boolean }> = ({ source = 'whatsapp', compact }) => {
  const meta = sourceMetaFor(source);
  const s = SOURCE_STYLE[source] || { label: meta.label, color: meta.color };
  const Icon = source === 'telegram' ? Send : MessageCircle;
  return (
    <span
      className="inline-flex items-center gap-1 text-[10.5px] font-semibold px-1.5 py-0.5 rounded-md shrink-0 leading-none"
      style={{ background: `color-mix(in srgb, ${s.color} 13%, transparent)`, color: s.color }}
    >
      <Icon className="w-3 h-3 shrink-0" strokeWidth={2} />
      {!compact && s.label}
    </span>
  );
};


// ---------- Shared with the "Needs you" screen ----------

export type InboxFilter = 'All' | 'Replies' | 'From groups' | 'Picked for you';
export const INBOX_FILTERS: InboxFilter[] = ['All', 'Replies', 'From groups', 'Picked for you'];

type GlyphIcon = React.FC<{ size?: number; strokeWidth?: number; className?: string }>;
/** Per kind: the concept's tinted glyph and which filter it belongs to. */
export const INBOX_KIND: Record<InboxKind, { icon: GlyphIcon; tone: 'sage' | 'lilac' | 'sand' | 'rose'; filter: InboxFilter }> = {
  reply_nudge: { icon: MessageCircle, tone: 'sage', filter: 'Replies' },
  group_event: { icon: CalendarPlus, tone: 'lilac', filter: 'From groups' },
  group_note: { icon: Megaphone, tone: 'lilac', filter: 'From groups' },
  pick: { icon: Tag, tone: 'sand', filter: 'Picked for you' },
};

export const inboxEnabled = (state: HolloAppState) => Boolean(state.privacy?.whatsappEnabled || state.privacy?.telegramEnabled);

/**
 * New items that still matter, ordered by priority (replies → group updates → deals). What no longer
 * matters drops out here, for every place that shows them: an event whose day has passed, one already
 * on the calendar, stale notes, deals older than two days (electron/engine/relevance.ts).
 */
export const pendingInbox = (state: HolloAppState, hidden?: Set<string>, now = Date.now()) => {
  const calendar = extensionCalendarEvents(state);
  return (state.inbox?.items || [])
    .filter((i) => {
      if (i.status !== 'new' || hidden?.has(i.id)) return false;
      // A source you turned off shows nothing, not even what it found earlier (kept, not deleted)
      const src = inboxSource(i);
      if (src === 'whatsapp' && !state.privacy?.whatsappEnabled) return false;
      if (src === 'telegram' && !state.privacy?.telegramEnabled) return false;
      return isRelevant(i, now, calendar);
    })
    .sort((a, b) => {
      const pa = KIND_PRIORITY[a.kind] ?? 3;
      const pb = KIND_PRIORITY[b.kind] ?? 3;
      if (pa !== pb) return pa - pb;
      return b.at - a.at;
    });
};

/** "09:14" today, "Yesterday", a weekday this week, else "3 Dec". */
export function inboxStamp(t: number): string {
  const d = new Date(t);
  const now = new Date();
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(now) - day(d)) / 86400000);
  if (days <= 0) return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
  if (days === 1) return 'Yesterday';
  if (days < 7) return d.toLocaleDateString('en-GB', { weekday: 'long' });
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/** Event date in the concept's form: "Friday, 4 Dec · 10:00". */
export function inboxEventWhen(e?: InboxItem['event']): string {
  if (!e?.date) return '';
  const d = new Date(`${e.date}T${e.time || '12:00'}`);
  const day = `${d.toLocaleDateString('en-GB', { weekday: 'long' })}, ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;
  return e.time ? `${day} · ${e.time}` : day;
}

export type InboxAct = 'dismiss' | 'calendar' | 'remind' | 'both';
/** remindAt: when to remind; label: your verdict on a card Hollo found (kept only when privacy.cardLabels is on) */
export type InboxActOpts = { remindAt?: string; label?: 'wrong' | 'not_needed' };

/** The real inbox actions (IPC): dismiss, or a reminder and/or a calendar event for something from a group. */
export function useInboxActions() {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [note, setNote] = useState<{ id: string; text: string; ok: boolean } | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  // What was just added: the card leaves the list, so this says it went in (for a few seconds)
  const [done, setDone] = useState<string | null>(null);
  const doneTimer = useRef<number | null>(null);
  const running = useRef(new Set<string>());
  const act = useCallback(async (item: InboxItem, action: InboxAct, opts?: InboxActOpts): Promise<{ ok: boolean; summary: string } | undefined> => {
    // One tap acts once: more taps while it is still adding do nothing
    if (running.current.has(item.id)) return undefined;
    running.current.add(item.id);
    setBusyId(item.id);
    setNote(null);
    try {
      const res = await window.hollo?.inboxAction(item.id, action, opts);
      if (!res) setNote({ id: item.id, text: 'That didn’t work. Try again.', ok: false });
      else if (!res.ok) setNote({ id: item.id, text: res.summary, ok: false });
      else {
        setHidden((h) => new Set(h).add(item.id));
        if (action === 'remind' || action === 'calendar' || action === 'both') {
          setDone(res.summary);
          if (doneTimer.current) window.clearTimeout(doneTimer.current);
          doneTimer.current = window.setTimeout(() => setDone(null), 8000);
        }
      }
      return res;
    } catch (err) {
      setNote({ id: item.id, text: (err as Error)?.message || 'Something went wrong', ok: false });
      return undefined;
    } finally {
      running.current.delete(item.id);
      setBusyId(null);
    }
  }, []);
  return { busyId, note, hidden, act, done };
}

/** "now", "12m", "3h", "3d": one short relative time */
export function shortAgo(t: number, now = Date.now()): string {
  const m = Math.floor((now - t) / 60000);
  if (m < 1) return 'now';
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  return d < 14 ? `${d}d` : `${Math.floor(d / 7)}w`;
}

/** Items older than this go into the collapsed "Older" group */
export const OLDER_AFTER_MS = 3 * 86400_000;
export function splitByAge<T extends { at: number }>(items: T[], now = Date.now()): { recent: T[]; older: T[] } {
  const recent: T[] = [];
  const older: T[] = [];
  for (const i of items) (now - i.at > OLDER_AFTER_MS ? older : recent).push(i);
  return { recent, older };
}

/** Opens the chat or post directly in its app (native tg:// / whatsapp:// on both desktop and phone) */
export async function openInboxChat(item: InboxItem): Promise<{ ok: boolean; summary?: string }> {
  const remote = Boolean((window as Window & { __ORION_REMOTE__?: boolean }).__ORION_REMOTE__);
  const appName = item.source === 'telegram' ? 'Telegram' : 'WhatsApp';
  if (remote) {
    if (item.link) {
      const native = nativePostUrl(item.link);
      if (native && /^(tg|whatsapp):\/\//i.test(native)) {
        window.location.href = native;
        return { ok: true, summary: `Opening in ${appName}…` };
      }
      window.open(item.link, '_blank', 'noopener,noreferrer');
      return { ok: true };
    }
    const url = chatOpenUrl(item.chatId, item.source === 'whatsapp' ? 'whatsapp' : item.source === 'telegram' ? 'telegram' : undefined, true);
    if (url) {
      window.location.href = url;
      return { ok: true, summary: `Opening ${item.chatName} in ${appName}…` };
    }
    // WhatsApp/Telegram group without a direct URL scheme: copy name and launch the app
    if (item.chatName && navigator.clipboard?.writeText) {
      try { await navigator.clipboard.writeText(item.chatName); } catch { /* ignore */ }
    }
    window.location.href = item.source === 'telegram' ? 'tg://' : 'whatsapp://';
    return {
      ok: true,
      summary: item.chatName
        ? `Opened ${appName} — "${item.chatName}" copied (paste in Search)`
        : `Opened ${appName}`,
    };
  }
  const res = await window.hollo?.inboxAction(item.id, 'open');
  return res || { ok: true };
}

/** One person waiting for you: name, their last message (if read on this computer), one time. Tap opens the chat. */
export const ReplyRow: React.FC<{ item: InboxItem; showSource: boolean; busy: boolean; error?: string; onDone: (item: InboxItem) => void }> = ({ item, showSource, busy, error, onDone }) => {
  const src = SOURCE_STYLE[inboxSource(item)] || SOURCE_STYLE.whatsapp;
  const SrcIcon = item.source === 'telegram' ? Send : MessageCircle;
  return (
    <li className="reply-row">
      <button type="button" className="reply-row__main" onClick={() => openInboxChat(item)} title={`Open the chat in ${src.label}`}>
        {showSource && (
          <span className="reply-row__src" style={{ color: src.color }} aria-label={src.label}>
            <SrcIcon size={13} strokeWidth={2} />
          </span>
        )}
        <span className="reply-row__text">
          <strong dir="auto">{item.chatName}</strong>
          {item.detail && <span dir="auto">{item.detail}</span>}
        </span>
        <time dateTime={new Date(item.at).toISOString()} title={new Date(item.at).toLocaleString()}>{shortAgo(item.at)}</time>
      </button>
      <button type="button" className="reply-row__done" disabled={busy} onClick={() => onDone(item)} aria-label={`Mark ${item.chatName} as answered`} title="Answered">
        <Check size={15} strokeWidth={2} />
      </button>
      {error && <p className="reply-row__error">{error}</p>}
    </li>
  );
};

/** The concept's empty state: sage glyph, bold line, muted detail. */
export const InboxEmpty: React.FC<{ title: string; detail: React.ReactNode; icon?: GlyphIcon; children?: React.ReactNode }> = ({ title, detail, icon: Icon = Inbox, children }) => (
  <div className="inbox-empty">
    <span className="inbox-glyph" data-tone="sage"><Icon size={18} strokeWidth={1.6} /></span>
    <strong>{title}</strong>
    <span>{detail}</span>
    {children}
  </div>
);

/** Home's compact list: glyph + title + chat, then "Open inbox". */
const InboxMini: React.FC<{ state: HolloAppState; limit: number; onOpenAll?: () => void; onOpenSettings?: () => void }> = ({ state, limit, onOpenAll, onOpenSettings }) => {
  const enabled = inboxEnabled(state);
  const items = pendingInbox(state).slice(0, limit);
  return (
    <div className="inbox-mini-wrap">
      <div className="inbox-mini">
        {!enabled ? (
          <InboxEmpty icon={Lock} title="Messages are off" detail="Turn on WhatsApp or Telegram to see who is waiting for you.">
            {(onOpenSettings || onOpenAll) && (
              <button type="button" className="inbox-text-btn" onClick={onOpenSettings || onOpenAll}>Set up Messages</button>
            )}
          </InboxEmpty>
        ) : items.length === 0 ? (
          <InboxEmpty title="You’re caught up" detail="New items will appear here." />
        ) : (
          items.map((item) => {
            const k = INBOX_KIND[item.kind] || INBOX_KIND.pick;
            const Icon = k.icon;
            return (
              <button type="button" key={item.id} className="inbox-mini-row" onClick={onOpenAll}>
                <span className="inbox-glyph" data-tone={k.tone}><Icon size={18} strokeWidth={1.6} /></span>
                <span className="inbox-mini-copy">
                  <strong dir="auto">{item.kind === 'reply_nudge' ? item.chatName : item.title}</strong>
                  <small dir="auto">{item.kind === 'reply_nudge' ? item.detail || shortAgo(item.at) : item.chatName}</small>
                </span>
                <ChevronRight size={15} strokeWidth={1.6} />
              </button>
            );
          })
        )}
      </div>
      {onOpenAll && enabled && (
        <button type="button" className="inbox-text-btn" onClick={onOpenAll}>
          Open inbox <ChevronRight size={14} strokeWidth={1.6} />
        </button>
      )}
    </div>
  );
};

const GROUPS: Array<{ id: 'reply' | 'groups' | 'picks'; title: string; hint: string; icon: React.FC<{ className?: string; style?: React.CSSProperties }>; match: (i: InboxItem) => boolean }> = [
  { id: 'reply', title: 'Waiting for your reply', hint: 'People whose last message you haven’t answered', icon: MessageCircle, match: (i) => i.kind === 'reply_nudge' },
  { id: 'groups', title: 'From your groups', hint: 'Dates and requests found in groups you follow', icon: Users, match: (i) => i.kind === 'group_event' || i.kind === 'group_note' },
  { id: 'picks', title: 'Picked for you', hint: 'Posts in your deal and news groups or channels that match what you look for', icon: Sparkles, match: (i) => i.kind === 'pick' },
];

/**
 * "Needs you": who's waiting for your reply, what came up in the groups you follow, and what the
 * local model picked from your channels. Read on this computer only.
 * `bare` renders without the outer panel (for the dashboard card) and explains itself when empty.
 */
export const PrivateInboxCard: React.FC<{
  state: HolloAppState;
  bare?: boolean;
  limit?: number;
  onOpenSettings?: () => void;
  /** 'mini': Home's compact list of rows + "Open inbox" */
  variant?: 'mini';
  /** Opens the "Needs you" screen */
  onOpenAll?: () => void;
}> = ({ state, bare, limit = 8, onOpenSettings, variant, onOpenAll }) => {
  if (variant === 'mini') return <InboxMini state={state} limit={limit} onOpenAll={onOpenAll} onOpenSettings={onOpenSettings} />;
  return <InboxFull state={state} bare={bare} limit={limit} onOpenSettings={onOpenSettings} onOpenAll={onOpenAll} />;
};

const InboxFull: React.FC<{ state: HolloAppState; bare?: boolean; limit: number; onOpenSettings?: () => void; onOpenAll?: () => void }> = ({
  state,
  bare,
  limit,
  onOpenSettings,
  onOpenAll,
}) => {
  const { busyId, note, hidden, act, done } = useInboxActions();
  const [sourceFilter, setSourceFilter] = useState<InboxSourceFilter>('all');
  const enabled = inboxEnabled(state);
  const allUnfiltered = pendingInbox(state, hidden);
  const waCount = allUnfiltered.filter((i) => inboxSource(i) === 'whatsapp').length;
  const tgCount = allUnfiltered.filter((i) => i.source === 'telegram').length;
  const all = sourceFilter === 'all' ? allUnfiltered : allUnfiltered.filter((i) => inboxSource(i) === sourceFilter);

  const openMessenger = (source?: 'whatsapp' | 'telegram') => {
    const appName = source === 'telegram' ? 'Telegram' : 'WhatsApp';
    void window.hollo?.executeConnector('mac_system', 'open_app', { appName });
  };

  if (!enabled || allUnfiltered.length === 0) {
    if (!bare) return null;
    return (
      <div className="text-xs space-y-2" style={{ color: 'var(--text-muted)' }}>
        <p>
          {enabled
            ? 'Nothing needs you right now. When someone is waiting for your reply, a group you follow mentions a date, or a channel posts something you’d like — it shows up here.'
            : `Connect WhatsApp or Telegram and ${assistantNameOf(state)} will show here who is waiting for your reply, events from your groups, and deals or news picked from your channels — read on this computer only.`}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          {onOpenSettings && (
            <button type="button" onClick={onOpenSettings} className="inline-flex items-center gap-1 cursor-pointer hover:underline" style={{ color: 'var(--accent-primary)' }}>
              <Settings2 className="w-3.5 h-3.5" /> {enabled ? 'Choose people, groups and channels' : 'Set up Messages'}
            </button>
          )}
          {onOpenAll && enabled && (
            <button type="button" onClick={onOpenAll} className="inline-flex items-center gap-1 cursor-pointer hover:underline" style={{ color: 'var(--accent-primary)' }}>
              Open Inbox <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    );
  }

  let budget = limit;
  const sections = GROUPS.map((g) => {
    const items = all.filter(g.match);
    const shown = items.slice(0, Math.max(0, budget));
    budget -= shown.length;
    return { ...g, items: shown, more: items.length - shown.length };
  }).filter((g) => g.items.length > 0 || g.more > 0);

  const TINT: Record<string, { bg: string; fg: string; icon: React.FC<{ className?: string }> }> = {
    reply: { bg: 'var(--sage, var(--pill-bg))', fg: 'var(--on-sage, var(--accent-primary))', icon: MessageCircle },
    groups: { bg: 'var(--lilac, var(--pill-bg))', fg: 'var(--on-lilac, var(--accent-primary))', icon: CalendarPlus },
    picks: { bg: 'var(--sand, var(--pill-bg))', fg: 'var(--on-sand, var(--accent-primary))', icon: Tag },
  };
  const renderItem = (item: InboxItem, group: string) => {
    if (item.kind === 'reply_nudge') {
      return (
        <ReplyRow
          key={item.id}
          item={item}
          showSource={sourceFilter === 'all'}
          busy={busyId === item.id}
          error={note?.id === item.id ? note.text : undefined}
          onDone={(it) => void act(it, 'dismiss')}
        />
      );
    }
    const tint = TINT[group] || TINT.picks;
    const Glyph = tint.icon;
    const src = SOURCE_STYLE[inboxSource(item)] || SOURCE_STYLE.whatsapp;
    const titleText = item.title;
    const rtl = isHebrewText(titleText);
    return (
      <li key={item.id} className="group py-2.5 flex items-start gap-3" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
        <span className="w-9 h-9 rounded-[10px] grid place-items-center shrink-0" style={{ background: tint.bg, color: tint.fg }}>
          <Glyph className="w-[17px] h-[17px]" />
        </span>
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <div className="text-[13px] font-semibold leading-snug line-clamp-2 min-w-0" dir={rtl ? 'rtl' : 'ltr'}>
              {titleText}
            </div>
            <span className="text-[11px] shrink-0 tabular-nums" style={{ color: 'var(--text-muted)' }}>
              {inboxStamp(item.at)}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[12px] mt-1" style={{ color: 'var(--text-secondary)' }}>
            <SourceBadge source={inboxSource(item)} />
            <span className="truncate" dir="auto">
              {[item.chatName, when(item.event), item.detail].filter(Boolean).join(' · ')}
            </span>
          </div>
          {note?.id === item.id && (
            <div className="text-[11px] mt-1" style={{ color: note.ok ? 'var(--accent-primary)' : '#c2410c' }}>
              {note.text}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-1.5 mt-2">
            {item.event && (
              <button
                type="button"
                disabled={busyId === item.id}
                onClick={() => void act(item, 'both')}
                title="Add to your calendar, with a reminder"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-40"
                style={{ background: 'var(--accent-primary)', color: 'var(--accent-on)' }}
              >
                {busyId === item.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CalendarPlus className="w-3.5 h-3.5" />} Calendar + reminder
              </button>
            )}
            {item.link && (
              <a
                href={item.link}
                target="_blank"
                rel="noreferrer"
                title="Open the link"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold"
                style={{ border: '1px solid var(--border-subtle)', color: 'var(--text-primary)' }}
              >
                <ExternalLink className="w-3.5 h-3.5" /> Open link
              </a>
            )}
            <button
              type="button"
              onClick={() => openMessenger(item.source === 'telegram' ? 'telegram' : 'whatsapp')}
              title={`Open ${src.label} on this computer`}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors hover:opacity-100"
              style={{ border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)', background: 'var(--paper, var(--pill-bg))' }}
            >
              <ExternalLink className="w-3 h-3" /> Open {src.label}
            </button>
            <button
              type="button"
              disabled={busyId === item.id}
              onClick={() => void act(item, 'dismiss')}
              title="Dismiss from Inbox"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-40 transition-colors hover:opacity-100 ms-auto"
              style={{ color: 'var(--text-muted)', background: 'transparent', border: '1px solid transparent' }}
            >
              <X className="w-3.5 h-3.5" /> Dismiss
            </button>
          </div>
        </div>
      </li>
    );
  };

  const body = (
    <div className="flex flex-col gap-3">
      {done && (
        <div role="status" dir="auto" className="flex items-start gap-1.5 text-[12px] font-medium" style={{ color: 'var(--accent-primary)' }}>
          <Check className="w-3.5 h-3.5 mt-0.5 shrink-0" /> <span>{done}</span>
        </div>
      )}
      {(waCount > 0 || tgCount > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5" style={{ borderBottom: '1px solid var(--rule, var(--border-subtle))' }}>
          <div className="dash-chips" style={{ marginBottom: 0 }}>
            <button type="button" className="dash-chip" aria-pressed={sourceFilter === 'all'} onClick={() => setSourceFilter('all')}>
              All · {allUnfiltered.length}
            </button>
            {waCount > 0 && (
              <button type="button" className="dash-chip" aria-pressed={sourceFilter === 'whatsapp'} onClick={() => setSourceFilter('whatsapp')}>
                <MessageCircle className="w-3 h-3" style={{ color: SOURCE_STYLE.whatsapp.color }} /> WhatsApp · {waCount}
              </button>
            )}
            {tgCount > 0 && (
              <button type="button" className="dash-chip" aria-pressed={sourceFilter === 'telegram'} onClick={() => setSourceFilter('telegram')}>
                <Send className="w-3 h-3" style={{ color: SOURCE_STYLE.telegram.color }} /> Telegram · {tgCount}
              </button>
            )}
          </div>
          {onOpenAll && (
            <button type="button" onClick={onOpenAll} className="dash-link" style={{ fontSize: '0.76rem' }}>
              Open Inbox <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}
      {sections.map((g, idx) => {
        const Icon = g.icon;
        return (
          <div key={g.id} className={idx > 0 ? 'pt-1' : undefined}>
            <div className="flex items-center gap-1.5 mb-1" title={g.hint}>
              <Icon className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
              <span className="studio-label">{g.title}</span>
              <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                · {g.items.length + g.more}
              </span>
            </div>
            <ul>{g.items.map((it) => renderItem(it, g.id))}</ul>
          </div>
        );
      })}
      {sections.length === 0 && (
        <div className="text-xs py-2" style={{ color: 'var(--text-muted)' }}>
          Nothing from {sourceFilter === 'telegram' ? 'Telegram' : 'WhatsApp'} right now.
        </div>
      )}
    </div>
  );

  if (bare) return body;
  return (
    <section className="glass-panel rounded-2xl p-5 text-left">
      <div className="studio-label">Private inbox</div>
      <div className="flex items-center gap-2 mt-1">
        <h2 className="orion-display text-[2.2rem] leading-none" style={{ fontFamily: 'var(--font-display, inherit)' }}>Inbox</h2>
        <span className="min-w-[22px] h-[22px] px-1.5 rounded-full grid place-items-center text-[11px] font-bold tabular-nums" style={{ background: 'var(--accent-soft, var(--accent-glow))', color: 'var(--accent-primary)' }}>
          {all.length}
        </span>
      </div>
      <span className="inline-flex items-center gap-1.5 mt-2.5 mb-3 px-2.5 py-1 rounded-lg text-[11.5px] font-semibold" style={{ background: 'var(--sage, var(--pill-bg))', color: 'var(--on-sage, var(--text-secondary))' }} title="Read on this computer by your local model only">
        <Lock className="w-3 h-3" /> Read on this computer
      </span>
      {body}
    </section>
  );
};
