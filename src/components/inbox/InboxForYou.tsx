import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarPlus, Check, Clock, ExternalLink, Link2, Loader2, Mail, Megaphone, MessageCircle, Sparkles, Tag, Trash2, User, Users, X } from 'lucide-react';
import type { HolloAppState, InboxItem, NavView } from '../../types/hollo';
import { inboxEventWhen, inboxSource, openInboxChat, pendingInbox, splitByAge, useInboxActions } from '../PrivateInboxCard';
import { MailNeeds } from '../MailNeeds';
import { assistantNameOf } from '../../utils/assistantName';
import { sinceText } from '../../utils/nudges';
import { cleanInboxText, formatDueDate, formatInboxDateTime } from '../../../electron/engine/inboxFormat';
import { useI18n } from '../../i18n';
import { Avatar, SectionLabel, SourceTag, Swipe } from './InboxBits';
import { type ChatFilesApi, FilesForYou } from './InboxFiles';

/**
 * Inbox → For you: who waits for your reply, what came up in your groups, deals from your channels,
 * then files. Every card shows when it was sent, cleans noisy channel links, and opens a full
 * detail sheet (modal on desktop, bottom sheet on phone) when tapped.
 */

const InboxDetailSheet: React.FC<{
  item: InboxItem | null;
  busy: boolean;
  openNotice?: string;
  onClose: () => void;
  onOpen: (item: InboxItem) => void;
  onAct: (item: InboxItem, action: 'dismiss' | 'calendar') => void;
}> = ({ item, busy, openNotice, onClose, onOpen, onAct }) => {
  const { t, lang } = useI18n();
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    closeRef.current?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [item, onClose]);

  if (!item) return null;
  const src = inboxSource(item);
  const appName = src === 'telegram' ? 'Telegram' : 'WhatsApp';
  const cleanedDetail = cleanInboxText(item.detail);
  const when = item.event ? inboxEventWhen(item.event) : item.due ? `${lang === 'he' ? 'עד' : 'Due'} ${formatDueDate(item.due, Date.now(), lang)}` : '';
  const postedAt = formatInboxDateTime(item.at, Date.now(), lang);
  const exactAt = item.at ? new Date(item.at).toLocaleString() : '';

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
              <strong dir="auto"><bdi>{item.chatName}</bdi></strong>
              <SourceTag source={src} />
            </div>
            <div className="ib-modal__sub">
              {postedAt && (
                <span className="ib-modal__chip" title={exactAt}>
                  <Clock size={12} /> {postedAt}
                </span>
              )}
              {item.sender && (
                <span className="ib-modal__chip">
                  <User size={12} /> <bdi>{item.sender}</bdi>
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
            {item.title}
          </h3>
          {cleanedDetail && cleanedDetail !== item.title && (
            <p className="ib-modal__summary" dir="auto">{cleanedDetail}</p>
          )}
          {item.sourceText && (
            <div className="ib-modal__source">
              <div className="ib-modal__source-lbl">{t('Original message')}</div>
              <div className="ib-modal__source-text" dir="auto">{item.sourceText}</div>
            </div>
          )}
          {openNotice && <div className="ib-note ib-modal__notice">{openNotice}</div>}
        </div>

        <footer className="ib-modal__foot">
          {item.event && (
            <button
              type="button"
              className="ib-btn ib-btn--pri"
              disabled={busy}
              onClick={() => { onAct(item, 'calendar'); onClose(); }}
            >
              {busy ? <Loader2 size={14} className="animate-spin" /> : <CalendarPlus size={14} />} {t('Add to calendar')}
            </button>
          )}
          <button type="button" className="ib-btn" onClick={() => onOpen(item)}>
            <ExternalLink size={14} /> {t(item.link ? `Open in ${appName}` : `Open ${appName}`)}
          </button>
          {item.dealUrl && (
            <a className="ib-btn" href={item.dealUrl} target="_blank" rel="noreferrer">
              <Link2 size={14} /> {t('Open link')}
            </a>
          )}
          <button
            type="button"
            className="ib-btn ib-btn--ghost ib-modal__skip"
            disabled={busy}
            onClick={() => { onAct(item, 'dismiss'); onClose(); }}
          >
            {item.kind === 'reply_nudge' ? <Check size={14} /> : <X size={14} />}
            {t(item.kind === 'reply_nudge' ? 'Done' : 'Skip')}
          </button>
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
  act: (i: InboxItem, a: 'dismiss' | 'calendar') => void;
}> = ({ item, busy, error, onInspect, onOpen, act }) => {
  const { t, lang } = useI18n();
  const stamp = formatInboxDateTime(item.at, Date.now(), lang);
  const fullStamp = item.at ? new Date(item.at).toLocaleString() : '';
  const dismiss = (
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
    <Swipe label={t(item.kind === 'reply_nudge' ? 'Done' : 'Remove')} disabled={busy} onSwipe={() => act(item, 'dismiss')}>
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
  const when = item.event ? inboxEventWhen(item.event) : item.due ? `${lang === 'he' ? 'עד' : 'Due'} ${formatDueDate(item.due, Date.now(), lang)}` : '';
  const cleanedDetail = cleanInboxText(item.detail);
  return swipe(
    <div className="ib-row ib-row--clickable" onClick={() => onInspect(item)}>
      <span className="ib-ico"><Glyph size={17} /></span>
      <div className="ib-row__body">
        <div className="ib-row__t1">
          <bdi>{item.chatName}</bdi>
          <SourceTag source={inboxSource(item)} />
          {stamp && <time className="ib-time" dateTime={new Date(item.at).toISOString()} title={fullStamp}>{stamp}</time>}
        </div>
        <div className="ib-row__t3" dir="auto"><bdi>{item.title}</bdi></div>
        {(when || cleanedDetail) && (
          <div className="ib-row__t2" dir="auto">
            {when && <span className="ib-when">{when}</span>}
            {cleanedDetail && <bdi>{cleanedDetail}</bdi>}
          </div>
        )}
        {error && <div className="ib-error">{error}</div>}
      </div>
      <div className="ib-row__acts" onClick={(e) => e.stopPropagation()}>
        {item.event ? (
          <button type="button" className="ib-btn ib-btn--pri" disabled={busy} onClick={() => act(item, 'calendar')}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <CalendarPlus size={14} />} {t('Add to calendar')}
          </button>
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

export const InboxForYou: React.FC<{
  state: HolloAppState;
  onNavigate: (v: NavView) => void;
  files: ChatFilesApi;
  onOpenFiles: () => void;
  onOpenFollowing: () => void;
}> = ({ state, onNavigate, files, onOpenFiles, onOpenFollowing }) => {
  const { t } = useI18n();
  const name = assistantNameOf(state);
  const { busyId, note, hidden, act } = useInboxActions();
  const [source, setSource] = useState<'all' | 'whatsapp' | 'telegram'>('all');
  const [clearing, setClearing] = useState(false);
  const [enablingMail, setEnablingMail] = useState(false);
  const [selected, setSelected] = useState<InboxItem | null>(null);
  const [openNotice, setOpenNotice] = useState<string>('');
  const noticeTimer = useRef<number | null>(null);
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

  const row = (i: InboxItem) => (
    <Row
      key={i.id}
      item={i}
      busy={busyId === i.id}
      error={note?.id === i.id ? note.text : undefined}
      onInspect={setSelected}
      onOpen={(it) => void handleOpen(it)}
      act={(it, a) => void act(it, a)}
    />
  );

  const clearList = async (items: InboxItem[]) => {
    if (!items.length || clearing) return;
    setClearing(true);
    try {
      for (const item of items) await act(item, 'dismiss');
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

  if (!on) {
    return (
      <section className="ib-card ib-empty">
        <h3>{t('Messages are off')}</h3>
        <p>Turn on WhatsApp or Telegram and {name} shows who is waiting for your reply, dates from your groups, deals from your channels and the files people send you. Read on this computer only.</p>
        <button type="button" className="ib-btn ib-btn--pri" onClick={() => onNavigate('messages_settings')}>{t('Set up Messages')}</button>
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
      {p?.mailInbox && <MailNeeds state={state} />}
      {(both || all.length > 1) && (
        <div className="ib-filters">
          {both && (['all', 'whatsapp', 'telegram'] as const).map((s) => (
            <button key={s} type="button" className="ib-chip" aria-pressed={source === s} onClick={() => setSource(s)}>{s === 'all' ? t('All') : s === 'whatsapp' ? 'WhatsApp' : 'Telegram'}</button>
          ))}
          {all.length > 1 && (
            <div className="ib-filters__acts">
              <button type="button" className="ib-btn ib-btn--ghost" disabled={clearing} onClick={() => void clearList(all)}>
                {clearing ? <Loader2 size={13} className="animate-spin" /> : <X size={14} />} {t('Skip all')} ({all.length})
              </button>
            </div>
          )}
        </div>
      )}

      {replies.length > 0 && (
        <section className="ib-section">
          <SectionLabel icon={<MessageCircle size={15} />} label={t('Waiting for your reply')}
            action={replies.length > 1 ? <button type="button" className="ib-link" disabled={clearing} onClick={() => void clearList(replies)}><X size={13} /> {t('Skip all')}</button> : undefined} />
          {replies.map(row)}
        </section>
      )}
      {groups.length > 0 && (
        <section className="ib-section">
          <SectionLabel icon={<Users size={15} />} label={t('From your groups')}
            action={groups.length > 1 ? <button type="button" className="ib-link" disabled={clearing} onClick={() => void clearList(groups)}><X size={13} /> {t('Skip all')}</button> : undefined} />
          {groups.map(row)}
        </section>
      )}
      {deals.length > 0 && (
        <section className="ib-section">
          <SectionLabel icon={<Sparkles size={15} />} label={t('Deals & picks')} note={t('Gone after 48 hours')}
            action={<button type="button" className="ib-link" disabled={clearing} onClick={() => void clearList(deals)}><Trash2 size={13} /> {t('Clear')}</button>} />
          {deals.map(row)}
        </section>
      )}
      {filesPart}
      {older.length > 0 && (
        <details className="ib-older">
          <summary>{t('Older')} ({older.length})</summary>
          {older.map(row)}
        </details>
      )}
      {!p?.mailInbox && (
        <div className="ib-row">
          <span className="ib-ico"><Mail size={17} /></span>
          <div className="ib-row__body">
            <div className="ib-row__t1"><strong>{t('Important emails in Inbox')}</strong></div>
            <div className="ib-row__t2">{t('Surface emails that wait for your reply alongside WhatsApp and Telegram. Read locally on this computer.')}</div>
          </div>
          <div className="ib-row__acts">
            <button type="button" className="ib-btn" disabled={enablingMail} onClick={() => void enableMailInbox()}>
              {enablingMail ? <Loader2 size={14} className="animate-spin" /> : null} {t('Turn on')}
            </button>
          </div>
        </div>
      )}
      {!replies.length && !groups.length && !deals.length && !older.length && !hasFiles && (
        <section className="ib-card ib-empty">
          <h3>{t('You’re all caught up')}</h3>
          <p>{t('When someone you follow waits for your reply, a group mentions a date, a channel posts something for you, or a file comes, it shows up here.')}</p>
          <button type="button" className="ib-btn" onClick={onOpenFollowing}>{t('Choose what to follow')}</button>
        </section>
      )}
      <InboxDetailSheet
        item={selected}
        busy={Boolean(selected && busyId === selected.id)}
        openNotice={openNotice}
        onClose={() => setSelected(null)}
        onOpen={(it) => void handleOpen(it)}
        onAct={(it, a) => void act(it, a)}
      />
    </div>
  );
};
