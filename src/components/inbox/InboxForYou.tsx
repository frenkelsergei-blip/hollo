import React, { useMemo, useState } from 'react';
import { CalendarPlus, Check, ExternalLink, Loader2, Megaphone, MessageCircle, Sparkles, Tag, Trash2, Users, X } from 'lucide-react';
import type { HolloAppState, InboxItem, NavView } from '../../types/hollo';
import { inboxEventWhen, inboxSource, pendingInbox, shortAgo, splitByAge, useInboxActions } from '../PrivateInboxCard';
import { MailNeeds } from '../MailNeeds';
import { assistantNameOf } from '../../utils/assistantName';
import { sinceText } from '../../utils/nudges';
import { Avatar, SectionLabel, SourceTag, Swipe } from './InboxBits';
import { type ChatFilesApi, FilesForYou } from './InboxFiles';

/**
 * Inbox → For you: who waits for your reply, what came up in your groups, deals from your channels,
 * then files. One soft card per thing, with what to do on its right; older than 3 days is folded.
 */

const openChat = (item: InboxItem) => void window.hollo?.inboxAction(item.id, 'open');

const Row: React.FC<{ item: InboxItem; busy: boolean; error?: string; act: (i: InboxItem, a: 'dismiss' | 'calendar') => void }> = ({ item, busy, error, act }) => {
  const dismiss = (
    <button type="button" className="ib-icon" disabled={busy} onClick={() => act(item, 'dismiss')} title="Done" aria-label="Done">
      {item.kind === 'reply_nudge' ? <Check size={16} /> : <X size={16} />}
    </button>
  );
  const swipe = (row: React.ReactNode) => <Swipe label={item.kind === 'reply_nudge' ? 'Done' : 'Remove'} disabled={busy} onSwipe={() => act(item, 'dismiss')}>{row}</Swipe>;
  if (item.kind === 'reply_nudge') {
    return swipe(
      <div className="ib-row">
        <Avatar name={item.chatName} />
        <div className="ib-row__body">
          <div className="ib-row__t1"><bdi>{item.chatName}</bdi> <SourceTag source={inboxSource(item)} /></div>
          <div className="ib-row__t2">{item.detail ? <><bdi>{item.detail}</bdi> · </> : ''}<span title={new Date(item.at).toLocaleString()}>{sinceText(item.at, Date.now(), false)}</span></div>
          {error && <div className="ib-error">{error}</div>}
        </div>
        <div className="ib-row__acts">
          <button type="button" className="ib-btn" onClick={() => openChat(item)}>Reply</button>
          {dismiss}
        </div>
      </div>
    );
  }
  const Glyph = item.kind === 'pick' ? Tag : item.event ? CalendarPlus : Megaphone;
  const when = item.event ? inboxEventWhen(item.event) : '';
  return swipe(
    <div className="ib-row">
      <span className="ib-ico"><Glyph size={17} /></span>
      <div className="ib-row__body">
        <div className="ib-row__t1"><bdi>{item.chatName}</bdi> <SourceTag source={inboxSource(item)} /></div>
        <div className="ib-row__t3"><bdi>{item.title}</bdi></div>
        {(when || item.detail) && <div className="ib-row__t2">{when && <span className="ib-when">{when}</span>}{item.detail && <bdi>{item.detail}</bdi>}</div>}
        {error && <div className="ib-error">{error}</div>}
      </div>
      <div className="ib-row__acts">
        {item.event ? (
          <button type="button" className="ib-btn ib-btn--pri" disabled={busy} onClick={() => act(item, 'calendar')}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <CalendarPlus size={14} />} Add to calendar
          </button>
        ) : item.link ? (
          <a className="ib-btn" href={item.link} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Open post</a>
        ) : (
          <button type="button" className="ib-btn" onClick={() => openChat(item)}>Open</button>
        )}
        {dismiss}
      </div>
    </div>
  );
};

export const InboxForYou: React.FC<{
  state: HolloAppState;
  onNavigate: (v: NavView) => void;
  files: ChatFilesApi;
  onOpenFiles: () => void;
  onOpenFollowing: () => void;
}> = ({ state, onNavigate, files, onOpenFiles, onOpenFollowing }) => {
  const name = assistantNameOf(state);
  const { busyId, note, hidden, act } = useInboxActions();
  const [source, setSource] = useState<'all' | 'whatsapp' | 'telegram'>('all');
  const [clearing, setClearing] = useState(false);
  const p = state.privacy;
  const on = Boolean(p?.whatsappEnabled || p?.telegramEnabled);
  const both = Boolean(p?.whatsappEnabled && p?.telegramEnabled);
  const all = pendingInbox(state, hidden).filter((i) => source === 'all' || inboxSource(i) === source);
  const { recent, older } = useMemo(() => splitByAge(all), [all]);
  const replies = recent.filter((i) => i.kind === 'reply_nudge');
  const groups = recent.filter((i) => i.kind === 'group_event' || i.kind === 'group_note');
  const deals = recent.filter((i) => i.kind === 'pick');
  const filesPart = <FilesForYou state={state} files={files} onOpenFiles={onOpenFiles} />;
  const dayAgo = Date.now() - 86400000;
  const hasFiles = Boolean(files.view?.active) && (files.view?.items || []).some((i) => i.status === 'new' || (i.status === 'kept' && i.auto && (i.decidedAt || 0) > dayAgo));
  const row = (i: InboxItem) => <Row key={i.id} item={i} busy={busyId === i.id} error={note?.id === i.id ? note.text : undefined} act={(it, a) => void act(it, a)} />;

  const clearDeals = async () => {
    setClearing(true);
    try { for (const d of deals) await act(d, 'dismiss'); } finally { setClearing(false); }
  };

  if (!on) {
    return (
      <section className="ib-card ib-empty">
        <h3>Messages are off</h3>
        <p>Turn on WhatsApp or Telegram and {name} shows who is waiting for your reply, dates from your groups, deals from your channels and the files people send you. Read on this computer only.</p>
        <button type="button" className="ib-btn ib-btn--pri" onClick={() => onNavigate('messages_settings')}>Set up Messages</button>
      </section>
    );
  }

  return (
    <div className="ib-feed">
      {p?.mailInbox && <MailNeeds state={state} />}
      {both && (
        <div className="ib-filters">
          {(['all', 'whatsapp', 'telegram'] as const).map((s) => (
            <button key={s} type="button" className="ib-chip" aria-pressed={source === s} onClick={() => setSource(s)}>{s === 'all' ? 'All' : s === 'whatsapp' ? 'WhatsApp' : 'Telegram'}</button>
          ))}
        </div>
      )}

      {replies.length > 0 && (
        <section className="ib-section">
          <SectionLabel icon={<MessageCircle size={15} />} label="Waiting for your reply" />
          {replies.map(row)}
        </section>
      )}
      {groups.length > 0 && (
        <section className="ib-section">
          <SectionLabel icon={<Users size={15} />} label="From your groups" />
          {groups.map(row)}
        </section>
      )}
      {deals.length > 0 && (
        <section className="ib-section">
          <SectionLabel icon={<Sparkles size={15} />} label="Deals & picks" note="Gone after 48 hours"
            action={<button type="button" className="ib-link" disabled={clearing} onClick={() => void clearDeals()}><Trash2 size={13} /> Clear</button>} />
          {deals.map(row)}
        </section>
      )}
      {filesPart}
      {older.length > 0 && (
        <details className="ib-older">
          <summary>Older ({older.length})</summary>
          {older.map(row)}
        </details>
      )}
      {!replies.length && !groups.length && !deals.length && !older.length && !hasFiles && (
        <section className="ib-card ib-empty">
          <h3>You’re all caught up</h3>
          <p>When someone you follow waits for your reply, a group mentions a date, a channel posts something for you, or a file comes, it shows up here.</p>
          <button type="button" className="ib-btn" onClick={onOpenFollowing}>Choose what to follow</button>
        </section>
      )}
    </div>
  );
};
