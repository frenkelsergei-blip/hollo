import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, BellOff, CalendarDays, CalendarPlus, Check, Clock, ExternalLink, Layers, Link2, Loader2, Mail, Megaphone, MessageCircle, Sparkles, Tag, ThumbsDown, Trash2, User, Users, X } from 'lucide-react';
import type { HolloAppState, InboxItem, NavView } from '../../types/hollo';
import { inboxEventWhen, inboxSource, openInboxChat, pendingInbox, splitByAge, type InboxAct, type InboxActOpts, useInboxActions } from '../PrivateInboxCard';
import { mailNeedsCount } from '../MailNeeds';
import { InboxMail, mailSectionCount } from './InboxMail';
import { sinceText } from '../../utils/nudges';
import { cleanInboxText, formatDueDate, formatInboxDateTime } from '../../../electron/engine/inboxFormat';
import {
  collectTrackedInboxEntries,
  discoverInboxSources,
  filterByInboxLayers,
  type TrackedFeedEntry,
} from '../../../electron/engine/inboxSources';
import { canOffer, localStamp, offerEvent, suggestRemindAt } from '../../../electron/engine/inboxOffer';
import { useI18n } from '../../i18n';
import { Avatar, SectionLabel, SourceTag, Swipe } from './InboxBits';
import { isLabelable } from '../../../electron/engine/cardVerdict';
import { type ChatFilesApi, FilesForYou } from './InboxFiles';

/**
 * Core Inbox → For you: unified, source-agnostic feed across all connected sources
 * (messages, email, tracked social/feed watches, routines, and files).
 * Filters and layer visibility are 100% dynamic — zero hardcoded app names.
 */

type DetailTarget =
  | { kind: 'inbox'; item: InboxItem }
  | { kind: 'tracked'; entry: TrackedFeedEntry };

/** A reminder, or the calendar with a reminder, for something a group asked or announced */
const OfferButtons: React.FC<{ item: InboxItem; busy: boolean; onPick: (a: InboxAct) => void }> = ({ item, busy, onPick }) => {
  const { t, lang } = useI18n();
  const dated = Boolean(offerEvent(item));
  // Say on hover when the reminder would be, so the date on the row is never taken for it
  const remindWhen = new Date(suggestRemindAt(item)).toLocaleString(lang === 'he' ? 'he-IL' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const he = lang === 'he';
  // With a day: the calendar and its reminder in one tap comes first; a reminder alone beside it
  const remind = (
    <button key="remind" type="button" className={dated ? 'ib-btn' : 'ib-btn ib-btn--pri'} disabled={busy} onClick={() => onPick('remind')}
      title={he ? `תזכורת ב-Hollo: ${remindWhen}` : `A Hollo reminder: ${remindWhen}`}>
      {busy && !dated ? <Loader2 size={14} className="animate-spin" /> : <Bell size={14} />} {t(dated ? 'Just remind me' : 'Remind me')}
    </button>
  );
  return (
    <>
      {dated && (
        <button type="button" className="ib-btn ib-btn--pri" disabled={busy} onClick={() => onPick('both')}
          title={he ? `מוסיף ליומן, ותזכורת ב-Hollo: ${remindWhen}` : `Adds it to the calendar, and a Hollo reminder: ${remindWhen}`}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : <CalendarPlus size={14} />} {t('Calendar + reminder')}
        </button>
      )}
      {remind}
    </>
  );
};

/**
 * Two small buttons in place of the one that removes a card Hollo found by itself, when you keep
 * your verdicts to train a model of your own (privacy.cardLabels, off by default):
 * thumbs down = Hollo was wrong, there is nothing to do; X = right, but you don't need it.
 */
const VerdictButtons: React.FC<{ busy: boolean; onPick: (label: 'wrong' | 'not_needed') => void; className?: string; size?: number }> = ({ busy, onPick, className = 'ib-icon', size = 16 }) => {
  const { t } = useI18n();
  return (
    <>
      <button type="button" className={className} disabled={busy} onClick={(e) => { e.stopPropagation(); onPick('wrong'); }} title={t('Wrong: nothing to do here')} aria-label={t('Wrong: nothing to do here')}>
        <ThumbsDown size={size} />
      </button>
      <button type="button" className={className} disabled={busy} onClick={(e) => { e.stopPropagation(); onPick('not_needed'); }} title={t("Right, but I don't need it")} aria-label={t("Right, but I don't need it")}>
        <X size={size} />
      </button>
    </>
  );
};

const InboxDetailSheet: React.FC<{
  target: DetailTarget | null;
  busy: boolean;
  openNotice?: string;
  onClose: () => void;
  onOpenInbox: (item: InboxItem) => void;
  onActInbox: (item: InboxItem, action: InboxAct, opts?: InboxActOpts) => void;
  onDismissTracked: (id: string) => void;
  /** Keep your verdicts on cards Hollo found (privacy.cardLabels) */
  labels?: boolean;
  /** Set when the item comes from a chat you follow */
  onUnfollow?: (item: InboxItem) => void;
}> = ({ target, busy, openNotice, onClose, onOpenInbox, onActInbox, onDismissTracked, labels, onUnfollow }) => {
  const { t, lang } = useI18n();
  const closeRef = useRef<HTMLButtonElement>(null);
  const [remindAt, setRemindAt] = useState('');
  const offerId = target?.kind === 'inbox' && canOffer(target.item) ? target.item.id : '';

  useEffect(() => {
    if (offerId && target?.kind === 'inbox') setRemindAt(localStamp(suggestRemindAt(target.item)).replace(' ', 'T'));
    // Only when another item opens: what you typed stays while the list refreshes behind it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offerId]);

  useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    closeRef.current?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [target, onClose]);

  if (!target) return null;

  const isInbox = target.kind === 'inbox';
  const item = isInbox ? target.item : null;
  const entry = !isInbox ? target.entry : null;

  const sourceId = item ? inboxSource(item) : entry!.sourceId;
  const chatName = item ? item.chatName : entry!.from;
  const title = item ? item.title : entry!.title;
  const cleanedDetail = cleanInboxText(item ? item.detail : entry!.detail);
  const sourceText = item ? item.sourceText : entry!.sourceText;
  const sender = item?.sender;
  const at = item ? item.at : entry!.at;
  const when = item?.event
    ? inboxEventWhen(item.event)
    : item?.due
      ? `${lang === 'he' ? 'עד' : 'Due'} ${formatDueDate(item.due, Date.now(), lang)}`
      : '';
  const postedAt = formatInboxDateTime(at, Date.now(), lang);
  const exactAt = at ? new Date(at).toLocaleString() : '';

  return createPortal(
    <div className="ib-modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="ib-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ib-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ib-modal__grab" aria-hidden="true" />
        <header className="ib-modal__head">
          <div className="ib-modal__meta">
            <div className="ib-modal__chat">
              <strong dir="auto"><bdi>{chatName}</bdi></strong>
              <SourceTag source={sourceId} />
            </div>
            <div className="ib-modal__sub">
              {postedAt && (
                <span className="ib-modal__chip" title={exactAt}>
                  <Clock size={12} /> {postedAt}
                </span>
              )}
              {sender && (
                <span className="ib-modal__chip">
                  <User size={12} /> <bdi>{sender}</bdi>
                </span>
              )}
              {when && (
                <span className="ib-modal__chip ib-modal__chip--accent">
                  <CalendarPlus size={12} /> {when}
                </span>
              )}
            </div>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="ib-icon"
            onClick={onClose}
            aria-label={t('Close details')}
            title={t('Close')}
          >
            <X size={18} />
          </button>
        </header>

        <div className="ib-modal__body">
          <h3 id="ib-modal-title" className="ib-modal__title" dir="auto">
            {title}
          </h3>
          {cleanedDetail && cleanedDetail !== title && (
            <p className="ib-modal__summary" dir="auto">{cleanedDetail}</p>
          )}
          {sourceText && (
            <div className="ib-modal__source">
              <div className="ib-modal__source-lbl">{t('Original message')}</div>
              <div className="ib-modal__source-text" dir="auto">{sourceText}</div>
            </div>
          )}
          {item && offerId && (
            <label className="ib-remind">
              <Bell size={14} /> <span>{t('Remind me at')}</span>
              <input type="datetime-local" value={remindAt} onChange={(e) => setRemindAt(e.target.value)} />
            </label>
          )}
          {item && onUnfollow && (
            <div className="ib-because">
              <span>{t(item.kind === 'pick' ? 'You see this because you follow this chat for deals and news.' : 'You see this because you follow this group for dates and tasks.')}</span>
              <button type="button" className="ib-btn ib-btn--ghost" disabled={busy} onClick={() => { onUnfollow(item); onClose(); }}>
                <BellOff size={14} /> {t('Stop following')}
              </button>
            </div>
          )}
          {openNotice && <div className="ib-note ib-modal__notice">{openNotice}</div>}
        </div>

        <footer className="ib-modal__foot">
          {item && offerId && (
            <OfferButtons item={item} busy={busy} onPick={(a) => { onActInbox(item, a, { remindAt }); onClose(); }} />
          )}
          {item ? (
            <button type="button" className="ib-btn" onClick={() => onOpenInbox(item)}>
              <ExternalLink size={14} /> {t('Open')}
            </button>
          ) : entry?.link ? (
            <a className="ib-btn" href={entry.link} target="_blank" rel="noreferrer">
              <ExternalLink size={14} /> {t('Open post')}
            </a>
          ) : null}
          {item?.dealUrl && (
            <a className="ib-btn" href={item.dealUrl} target="_blank" rel="noreferrer">
              <Link2 size={14} /> {t('Open link')}
            </a>
          )}
          {item && labels && isLabelable(item) ? (
            <span className="ib-modal__skip ib-verdict">
              <VerdictButtons busy={busy} className="ib-btn ib-btn--ghost" size={14} onPick={(label) => { onActInbox(item, 'dismiss', { label }); onClose(); }} />
            </span>
          ) : (
          <button
            type="button"
            className="ib-btn ib-btn--ghost ib-modal__skip"
            disabled={busy}
            onClick={() => {
              if (item) onActInbox(item, 'dismiss');
              else if (entry) onDismissTracked(entry.id);
              onClose();
            }}
          >
            {item?.kind === 'reply_nudge' ? <Check size={14} /> : <X size={14} />}
            {t(item?.kind === 'reply_nudge' ? 'Done' : 'Skip')}
          </button>
          )}
        </footer>
      </div>
    </div>,
    document.body
  );
};

const Row: React.FC<{
  item: InboxItem;
  busy: boolean;
  error?: string;
  onInspect: (i: InboxItem) => void;
  onOpen: (i: InboxItem) => void;
  act: (i: InboxItem, a: InboxAct, opts?: InboxActOpts) => void;
  /** Keep your verdicts on cards Hollo found (privacy.cardLabels) */
  labels?: boolean;
}> = ({ item, busy, error, onInspect, onOpen, act, labels }) => {
  const { t, lang } = useI18n();
  const stamp = formatInboxDateTime(item.at, Date.now(), lang);
  const fullStamp = item.at ? new Date(item.at).toLocaleString() : '';
  const verdicts = Boolean(labels) && isLabelable(item);
  const dismiss = verdicts ? (
    <VerdictButtons busy={busy} onPick={(label) => act(item, 'dismiss', { label })} />
  ) : (
    <button
      type="button"
      className="ib-icon"
      disabled={busy}
      onClick={(e) => { e.stopPropagation(); act(item, 'dismiss'); }}
      title={t('Done')}
      aria-label={t('Done')}
    >
      {item.kind === 'reply_nudge' ? <Check size={16} /> : <X size={16} />}
    </button>
  );
  const swipe = (row: React.ReactNode) => (
    <Swipe label={t(item.kind === 'reply_nudge' ? 'Done' : 'Remove')} disabled={busy} onSwipe={() => act(item, 'dismiss', verdicts ? { label: 'not_needed' } : undefined)}>
      {row}
    </Swipe>
  );

  if (item.kind === 'reply_nudge') {
    const cleaned = cleanInboxText(item.detail);
    return swipe(
      <div className="ib-row ib-row--clickable" onClick={() => onInspect(item)}>
        <Avatar name={item.chatName} />
        <div className="ib-row__body">
          <div className="ib-row__t1">
            <bdi>{item.chatName}</bdi>
            <SourceTag source={inboxSource(item)} />
            {stamp && <time className="ib-time" dateTime={new Date(item.at).toISOString()} title={fullStamp}>{stamp}</time>}
          </div>
          <div className="ib-row__t2" dir="auto">
            {cleaned ? <><bdi>{cleaned}</bdi> · </> : ''}
            <span title={fullStamp}>{sinceText(item.at, Date.now(), lang === 'he')}</span>
          </div>
          {error && <div className="ib-error">{error}</div>}
        </div>
        <div className="ib-row__acts" onClick={(e) => e.stopPropagation()}>
          <button type="button" className="ib-btn" onClick={() => onOpen(item)}>{t('Reply')}</button>
          {dismiss}
        </div>
      </div>
    );
  }

  const Glyph = item.kind === 'pick' ? Tag : item.event ? CalendarPlus : Megaphone;
  // The time on the first line is when the group posted it; the date below is the event's (or due) day
  const posted = stamp ? (lang === 'he' ? `נשלח ${stamp}` : `Posted ${stamp.replace(/^(Today|Yesterday)/, (m) => m.toLowerCase())}`) : '';
  const when = item.event ? inboxEventWhen(item.event) : item.due ? `${lang === 'he' ? 'עד' : 'Due'} ${formatDueDate(item.due, Date.now(), lang)}` : '';
  const cleanedDetail = cleanInboxText(item.detail);
  return swipe(
    <div className="ib-row ib-row--clickable" onClick={() => onInspect(item)}>
      <span className="ib-ico"><Glyph size={17} /></span>
      <div className="ib-row__body">
        <div className="ib-row__t1">
          <bdi>{item.chatName}</bdi>
          <SourceTag source={inboxSource(item)} />
          {posted && <time className="ib-time" dateTime={new Date(item.at).toISOString()} title={fullStamp}>{posted}</time>}
        </div>
        <div className="ib-row__t3" dir="auto"><bdi>{item.title}</bdi></div>
        {(when || cleanedDetail) && (
          <div className="ib-row__t2" dir="auto">
            {when && <span className="ib-when">{item.event ? <CalendarDays size={13} aria-hidden="true" /> : <Clock size={13} aria-hidden="true" />}<bdi>{when}</bdi></span>}
            {cleanedDetail && <bdi>{cleanedDetail}</bdi>}
          </div>
        )}
        {error && <div className="ib-error">{error}</div>}
      </div>
      <div className="ib-row__acts" onClick={(e) => e.stopPropagation()}>
        {canOffer(item) ? (
          <OfferButtons item={item} busy={busy} onPick={(a) => act(item, a)} />
        ) : item.link ? (
          <button type="button" className="ib-btn" onClick={() => onOpen(item)}>
            <ExternalLink size={14} /> {t('Open post')}
          </button>
        ) : (
          <button type="button" className="ib-btn" onClick={() => onOpen(item)}>{t('Open')}</button>
        )}
        {dismiss}
      </div>
    </div>
  );
};

const TrackedRow: React.FC<{
  entry: TrackedFeedEntry;
  onInspect: (e: TrackedFeedEntry) => void;
  onDismiss: (id: string) => void;
}> = ({ entry, onInspect, onDismiss }) => {
  const { t, lang } = useI18n();
  const stamp = formatInboxDateTime(entry.at, Date.now(), lang);
  const fullStamp = entry.at ? new Date(entry.at).toLocaleString() : '';
  return (
    <Swipe label={t('Remove')} onSwipe={() => onDismiss(entry.id)}>
      <div className="ib-row ib-row--clickable" onClick={() => onInspect(entry)}>
        <span className="ib-ico"><Sparkles size={17} /></span>
        <div className="ib-row__body">
          <div className="ib-row__t1">
            <bdi>{entry.from}</bdi>
            <SourceTag source={entry.sourceId} />
            {stamp && <time className="ib-time" dateTime={new Date(entry.at).toISOString()} title={fullStamp}>{stamp}</time>}
          </div>
          <div className="ib-row__t3" dir="auto"><bdi>{entry.title}</bdi></div>
        </div>
        <div className="ib-row__acts" onClick={(e) => e.stopPropagation()}>
          {entry.link && (
            <a className="ib-btn" href={entry.link} target="_blank" rel="noreferrer">
              <ExternalLink size={14} /> {t('Open post')}
            </a>
          )}
          <button type="button" className="ib-icon" onClick={() => onDismiss(entry.id)} title={t('Skip')} aria-label={t('Skip')}>
            <X size={16} />
          </button>
        </div>
      </div>
    </Swipe>
  );
};

export const InboxForYou: React.FC<{
  state: HolloAppState;
  onNavigate: (v: NavView) => void;
  files: ChatFilesApi;
  onOpenFiles: () => void;
  onOpenFollowing: () => void;
}> = ({ state, onNavigate, files, onOpenFiles, onOpenFollowing }) => {
  const { t, lang } = useI18n();
  const isHe = lang === 'he';
  const { busyId, note, hidden, act } = useInboxActions();
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [layersOpen, setLayersOpen] = useState(false);
  const [dismissedTracked, setDismissedTracked] = useState<Set<string>>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem('hollo.inbox.dismissedTracked') || '[]');
      return new Set(Array.isArray(raw) ? raw.slice(-200) : []);
    } catch {
      return new Set();
    }
  });
  const [clearing, setClearing] = useState(false);
  const [enablingMail, setEnablingMail] = useState(false);
  const [selected, setSelected] = useState<DetailTarget | null>(null);
  const [openNotice, setOpenNotice] = useState<string>('');
  const noticeTimer = useRef<number | null>(null);

  const p = state.privacy;
  const labels = Boolean(p?.cardLabels);
  const hiddenSources = useMemo(() => new Set((p?.hiddenSources || []).map((s) => s.toLowerCase())), [p?.hiddenSources]);
  const allSources = useMemo(() => discoverInboxSources(state), [state]);
  const connectedSources = useMemo(() => allSources.filter((s) => s.connected), [allSources]);
  // Layers list only what can put something here. Followed YouTube, podcasts and news feeds live in
  // Discover and never reach the Inbox, so a switch for them would do nothing.
  const layerSources = useMemo(() => connectedSources.filter((s) => s.category !== 'feeds' || s.id === 'x'), [connectedSources]);

  const dismissTracked = (id: string) => {
    setDismissedTracked((prev) => {
      const next = new Set(prev);
      next.add(id);
      try { localStorage.setItem('hollo.inbox.dismissedTracked', JSON.stringify([...next].slice(-200))); } catch { /* ignore */ }
      return next;
    });
  };

  const toggleLayer = async (sourceId: string) => {
    const key = sourceId.toLowerCase();
    const next = new Set(hiddenSources);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    try {
      await window.hollo?.updateMessagePreferences?.({ hiddenSources: [...next] });
      if (sourceFilter === key && next.has(key)) setSourceFilter('all');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Could not update Inbox layers.');
    }
  };

  // All visible items across dynamic sources
  const visibleMsgItems = useMemo(
    () => filterByInboxLayers(pendingInbox(state, hidden), p?.hiddenSources),
    [state, hidden, p?.hiddenSources],
  );
  const trackedEntries = useMemo(
    () => collectTrackedInboxEntries(state).filter((e) => !dismissedTracked.has(e.id)),
    [state, dismissedTracked],
  );
  const mailVisible = Boolean(p?.mailInbox) && !hiddenSources.has('mail');
  const mailCount = mailVisible ? mailNeedsCount(state) : 0;

  // Dynamic filter chips: show every connected & visible source that has items OR multiple connected sources
  const filterChips = useMemo(() => {
    const counts = new Map<string, number>();
    for (const it of visibleMsgItems) {
      const s = inboxSource(it).toLowerCase();
      counts.set(s, (counts.get(s) || 0) + 1);
    }
    for (const tr of trackedEntries) {
      const s = tr.sourceId.toLowerCase();
      counts.set(s, (counts.get(s) || 0) + 1);
    }
    if (mailCount > 0) counts.set('mail', mailCount);
    return connectedSources
      .filter((s) => s.shownInInbox && ((counts.get(s.id) || 0) > 0 || s.category === 'messages' || s.id === 'mail'))
      .map((s) => ({ id: s.id, label: isHe ? s.labelHe : s.label, count: counts.get(s.id) || 0 }));
  }, [connectedSources, visibleMsgItems, trackedEntries, mailCount, isHe]);

  const filteredMsg = useMemo(
    () => visibleMsgItems.filter((i) => sourceFilter === 'all' || inboxSource(i).toLowerCase() === sourceFilter),
    [visibleMsgItems, sourceFilter],
  );
  const filteredTracked = useMemo(
    () => trackedEntries.filter((e) => sourceFilter === 'all' || e.sourceId.toLowerCase() === sourceFilter),
    [trackedEntries, sourceFilter],
  );
  // In All, email is one more section and only when it has something; under its own filter it always shows
  const showMailBlock = mailVisible && (sourceFilter === 'mail' || (sourceFilter === 'all' && mailSectionCount(state) > 0));

  const { recent, older } = useMemo(() => splitByAge(filteredMsg), [filteredMsg]);
  const replies = recent.filter((i) => i.kind === 'reply_nudge');
  const groups = recent.filter((i) => i.kind === 'group_event' || i.kind === 'group_note');
  const deals = recent.filter((i) => i.kind === 'pick');
  const filesPart = sourceFilter === 'all' ? <FilesForYou state={state} files={files} onOpenFiles={onOpenFiles} /> : null;
  const dayAgo = Date.now() - 86400000;
  const hasFiles = sourceFilter === 'all' && Boolean(files.view?.active) && (files.view?.items || []).some((i) => i.status === 'new' || (i.status === 'kept' && i.auto && (i.decidedAt || 0) > dayAgo));

  const showNotice = (msg: string) => {
    setOpenNotice(msg);
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setOpenNotice(''), 5000);
  };

  const handleOpen = async (item: InboxItem) => {
    const res = await openInboxChat(item);
    if (res?.summary && (res.summary.includes('copied') || !res.ok)) {
      showNotice(res.summary);
    }
  };

  /** Says where the reminder or event went: it left the list, so there is nothing else to see */
  const actAndTell = async (item: InboxItem, action: InboxAct, opts?: InboxActOpts) => {
    const res = await act(item, action, opts);
    if (res?.ok && action !== 'dismiss') showNotice(res.summary);
  };

  /** Turns the chat off, as in Following. Its other cards go with it */
  const unfollow = async (item: InboxItem) => {
    const res = await window.hollo?.setPrivateChatMode?.(item.chatId, 'off').catch(() => null);
    showNotice(res?.ok ? `${t('Stopped following')} ${item.chatName}` : res?.summary || t('Could not save this choice.'));
  };
  const followsIt = (i: InboxItem) => (i.kind === 'pick' ? p?.pickChannels : i.kind === 'reply_nudge' ? undefined : p?.watchedGroups)?.includes(i.chatId);

  const row = (i: InboxItem) => (
    <Row
      key={i.id}
      item={i}
      busy={busyId === i.id}
      error={note?.id === i.id ? note.text : undefined}
      onInspect={(it) => setSelected({ kind: 'inbox', item: it })}
      onOpen={(it) => void handleOpen(it)}
      act={(it, a, o) => void actAndTell(it, a, o)}
      labels={labels}
    />
  );

  const clearList = async (items: InboxItem[], trackedToo: TrackedFeedEntry[] = []) => {
    if ((!items.length && !trackedToo.length) || clearing) return;
    setClearing(true);
    try {
      for (const item of items) await act(item, 'dismiss');
      for (const tr of trackedToo) dismissTracked(tr.id);
    } finally {
      setClearing(false);
    }
  };

  const enableMailInbox = async () => {
    if (enablingMail) return;
    setEnablingMail(true);
    try {
      await window.hollo?.updateMessagePreferences?.({ mailInbox: true });
      await window.hollo?.mailScan?.();
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Could not enable email inbox.');
    } finally {
      setEnablingMail(false);
    }
  };

  const totalSkippable = filteredMsg.length + filteredTracked.length;
  const filterLabel = sourceFilter === 'all' ? '' : filterChips.find((c) => c.id === sourceFilter)?.label || sourceFilter;
  const nothingConnected = connectedSources.length === 0;
  const whatsappBlocked = Boolean(p?.whatsappEnabled) && state.inbox?.whatsapp?.status === 'needs_access';
  const remote = Boolean((window as Window & { __ORION_REMOTE__?: boolean }).__ORION_REMOTE__);

  if (nothingConnected) {
    return (
      <section className="ib-card ib-empty">
        <h3>{isHe ? 'חבר מקורות ל-Inbox שלך' : 'Connect sources to your Inbox'}</h3>
        <p>
          {isHe
            ? 'חבר אפליקציות הודעות, מייל, מעקבים או אוטומציות כדי לראות כאן הכל במקום אחד — נקרא מקומית על המחשב שלך.'
            : 'Connect messaging apps, email, tracked feeds, or routines to bring everything that needs your attention into one place — read locally on this computer.'}
        </p>
        <div className="ib-row__acts">
          <button type="button" className="ib-btn ib-btn--pri" onClick={() => onNavigate('connections')}>
            {t('Connections')}
          </button>
          <button type="button" className="ib-btn" onClick={onOpenFollowing}>
            {isHe ? 'ניהול מקורות' : 'Manage sources'}
          </button>
        </div>
      </section>
    );
  }

  return (
    <div className="ib-feed">
      {openNotice && !selected && (
        <div className="ib-note ib-toast" role="status">
          <span>{openNotice}</span>
          <button type="button" className="ib-icon" onClick={() => setOpenNotice('')} aria-label={t('Close')}><X size={14} /></button>
        </div>
      )}

      {whatsappBlocked && (
        <div className="ib-note ib-blocked" role="alert">
          <span>
            {isHe
              ? 'macOS חוסם את Hollo מלקרוא את WhatsApp, אז הודעות חדשות לא נסרקות. ב-Full Disk Access הסר את Hollo עם „–”, הוסף אותו שוב עם „+” ופתח אותו מחדש.'
              : 'macOS is blocking Hollo from reading WhatsApp, so new messages are not scanned. In Full Disk Access, remove Hollo with “–”, add it back with “+” and reopen it.'}
          </span>
          {!remote && (
            <button type="button" className="ib-btn ib-btn--pri" onClick={() => void window.hollo?.openFullDiskAccess?.()}>
              {isHe ? 'פתח הגדרות' : 'Open settings'}
            </button>
          )}
        </div>
      )}

      {/* Dynamic source filters + Calendar-style Layers switcher */}
      {(filterChips.length > 1 || connectedSources.length > 0 || totalSkippable > 1) && (
        <div className="ib-filters">
          <button type="button" className="ib-chip" aria-pressed={sourceFilter === 'all'} onClick={() => setSourceFilter('all')}>
            {t('All')}
          </button>
          {filterChips.map((chip) => (
            <button key={chip.id} type="button" className="ib-chip" aria-pressed={sourceFilter === chip.id} onClick={() => setSourceFilter(chip.id)}>
              {chip.label}{chip.count > 0 && <small>{chip.count}</small>}
            </button>
          ))}
          <div className="ib-filters__acts">
            {layerSources.length > 0 && (
              <button
                type="button"
                className="ib-btn ib-btn--ghost"
                aria-expanded={layersOpen}
                onClick={() => setLayersOpen((v) => !v)}
              >
                <Layers size={14} /> {isHe ? 'שכבות' : 'Layers'}
                {layerSources.some((s) => hiddenSources.has(s.id)) && <small>({layerSources.filter((s) => !hiddenSources.has(s.id)).length}/{layerSources.length})</small>}
              </button>
            )}
            {totalSkippable > 1 && (
              <button type="button" className="ib-btn ib-btn--ghost" disabled={clearing} onClick={() => void clearList(filteredMsg, filteredTracked)}>
                {clearing ? <Loader2 size={13} className="animate-spin" /> : <X size={14} />} {t('Skip all')} ({totalSkippable})
              </button>
            )}
          </div>
        </div>
      )}

      {layersOpen && (
        <div className="ib-layers-bar" role="region" aria-label={isHe ? 'שכבות אינבוקס' : 'Inbox layers'}>
          <span className="ib-layers-bar__lbl">{isHe ? 'הצג באינבוקס:' : 'Show in Inbox:'}</span>
          <div className="ib-layers-bar__pills">
            {layerSources.map((s) => (
              <button
                key={s.id}
                type="button"
                className="ib-layer-pill"
                aria-pressed={s.shownInInbox}
                onClick={() => void toggleLayer(s.id)}
              >
                <i style={{ background: s.shownInInbox ? s.color : 'transparent', borderColor: s.color }} />
                <span>{isHe ? s.labelHe : s.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {replies.length > 0 && (
        <section className="ib-section">
          <SectionLabel icon={<MessageCircle size={15} />} label={t('Waiting for your reply')}
            action={replies.length > 1 ? <button type="button" className="ib-link" disabled={clearing} onClick={() => void clearList(replies)}><X size={13} /> {t('Skip all')}</button> : undefined} />
          {replies.map(row)}
        </section>
      )}
      {showMailBlock && <InboxMail state={state} alwaysShow={sourceFilter === 'mail'} />}
      {groups.length > 0 && (
        <section className="ib-section">
          <SectionLabel icon={<Users size={15} />} label={t('From your groups')}
            action={groups.length > 1 ? <button type="button" className="ib-link" disabled={clearing} onClick={() => void clearList(groups)}><X size={13} /> {t('Skip all')}</button> : undefined} />
          {groups.map(row)}
        </section>
      )}
      {(deals.length > 0 || filteredTracked.length > 0) && (
        <section className="ib-section">
          <SectionLabel
            icon={<Sparkles size={15} />}
            label={isHe ? 'עדכונים, מעקבים והמלצות' : 'Updates, watches & picks'}
            note={t('Gone after 48 hours')}
            action={<button type="button" className="ib-link" disabled={clearing} onClick={() => void clearList(deals, filteredTracked)}><Trash2 size={13} /> {t('Clear')}</button>}
          />
          {deals.map(row)}
          {filteredTracked.map((entry) => (
            <TrackedRow
              key={entry.id}
              entry={entry}
              onInspect={(e) => setSelected({ kind: 'tracked', entry: e })}
              onDismiss={dismissTracked}
            />
          ))}
        </section>
      )}
      {filesPart}
      {older.length > 0 && (
        <details className="ib-older">
          <summary>{t('Older')} ({older.length})</summary>
          {older.map(row)}
        </details>
      )}
      {!p?.mailInbox && sourceFilter === 'all' && (
        <div className="ib-row">
          <span className="ib-ico"><Mail size={17} /></span>
          <div className="ib-row__body">
            <div className="ib-row__t1"><strong>{t('Important emails in Inbox')}</strong></div>
            <div className="ib-row__t2">{isHe ? 'הצג מיילים חשובים שמחכים לתשובה לצד שאר המקורות שלך. נקרא מקומית על המחשב.' : 'Surface emails that wait for your reply alongside your other sources. Read locally on this computer.'}</div>
          </div>
          <div className="ib-row__acts">
            <button type="button" className="ib-btn" disabled={enablingMail} onClick={() => void enableMailInbox()}>
              {enablingMail ? <Loader2 size={14} className="animate-spin" /> : null} {t('Turn on')}
            </button>
          </div>
        </div>
      )}
      {!replies.length && !groups.length && !deals.length && !filteredTracked.length && !older.length && !hasFiles && !showMailBlock && (
        <section className="ib-card ib-empty">
          <h3>{filterLabel ? (isHe ? `אין כרגע כלום מ-${filterLabel}` : `Nothing from ${filterLabel} right now`) : t('You’re all caught up')}</h3>
          <p>
            {filterLabel
              ? (isHe
                ? `כשמישהו מחכה לתשובה שלך, או כשקבוצה שאתה עוקב אחריה כותבת על תאריך, משימה או מבצע ב-${filterLabel}, זה יופיע כאן.`
                : `When someone waits for your reply, or a chat you follow on ${filterLabel} mentions a date, a task or a deal, it shows up here.`)
              : (isHe ? 'כשמגיעים הודעות, מיילים, אירועים מקבוצות, עדכונים ממקורות במעקב או קבצים — הכל מופיע כאן.' : 'When messages, emails, group dates, tracked updates, or files arrive from your connected sources, they appear here.')}
          </p>
          <button type="button" className="ib-btn" onClick={onOpenFollowing}>{isHe ? 'ניהול מקורות ומעקבים' : 'Manage sources'}</button>
        </section>
      )}
      <InboxDetailSheet
        target={selected}
        busy={Boolean(selected?.kind === 'inbox' && busyId === selected.item.id)}
        openNotice={openNotice}
        onClose={() => setSelected(null)}
        onOpenInbox={(it) => void handleOpen(it)}
        onActInbox={(it, a, opts) => void actAndTell(it, a, opts)}
        onDismissTracked={dismissTracked}
        labels={labels}
        onUnfollow={selected?.kind === 'inbox' && followsIt(selected.item) ? (it) => void unfollow(it) : undefined}
      />
    </div>
  );
};
