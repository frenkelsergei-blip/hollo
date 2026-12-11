import React, { useMemo, useState } from 'react';
import { CalendarPlus, Check, LayoutGrid, ExternalLink, Lock, MessageCircle, MessageSquareOff, Send, Sparkles, Trash2, Users, X } from 'lucide-react';
import { InboxItem, NavView, HolloAppState } from '../../types/hollo';
import { Button, Page, PageHeader } from '../ui';
import {
  INBOX_FILTERS,
  INBOX_KIND,
  InboxEmpty,
  InboxFilter,
  InboxSourceFilter,
  SOURCE_STYLE,
  SourceBadge,
  inboxEnabled,
  inboxEventWhen,
  inboxSource,
  inboxStamp,
  isHebrewText,
  openInboxChat,
  pendingInbox,
  ReplyRow,
  splitByAge,
  useInboxActions,
} from '../PrivateInboxCard';
import { cleanInboxText, formatDueDate, formatInboxDateTime } from '../../../electron/engine/inboxFormat';
import { assistantNameOf } from '../../utils/assistantName';
import { MailNeeds, mailNeedsCount } from '../MailNeeds';
import { requestInboxTab } from '../../utils/inboxTab';
import { needsTabsFor } from '../../../electron/engine/replyRules';

const FILTER_ICON: Record<InboxFilter, React.ElementType> = { All: LayoutGrid, Replies: MessageCircle, 'From groups': Users, 'Picked for you': Sparkles };

const SECTION_META: Record<Exclude<InboxFilter, 'All'>, { label: string; hint: string; icon: React.FC<{ size?: number; strokeWidth?: number }> }> = {
  Replies: { label: 'Waiting for your reply', hint: 'People you chose whose last message you haven’t answered yet', icon: MessageCircle },
  'From groups': { label: 'From your groups', hint: 'Dates, polls, and questions to you from the groups you follow', icon: Users },
  'Picked for you': { label: 'Deals & picks', hint: 'Matched from your channels · auto-expires after 48h', icon: Sparkles },
};

/** Inbox → Following, scrolled to Reply reminders */
export function openReplyReminderSettings(onNavigate: (v: NavView) => void): void {
  requestInboxTab('following');
  onNavigate('needs');
  window.setTimeout(() => document.getElementById('reply-reminders')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 120);
}

const NeedsCard: React.FC<{
  item: InboxItem;
  busy: boolean;
  error?: string;
  act: (item: InboxItem, action: 'dismiss' | 'calendar') => void;
}> = ({ item, busy, error, act }) => {
  const k = INBOX_KIND[item.kind] || INBOX_KIND.pick;
  const Glyph = k.icon;
  const src = SOURCE_STYLE[inboxSource(item)] || SOURCE_STYLE.whatsapp;
  const isGroup = item.kind === 'group_event' || item.kind === 'group_note';
  const titleText = item.title;
  const titleRtl = isHebrewText(titleText);
  const detailText = cleanInboxText(item.detail);
  const detailRtl = isHebrewText(detailText);

  const primary = item.event ? (
    <Button size="sm" variant="primary" disabled={busy} onClick={() => act(item, 'calendar')} title="Add to calendar">
      <CalendarPlus size={14} strokeWidth={1.8} /> Add to calendar
    </Button>
  ) : item.link ? (
    <Button size="sm" variant="primary" onClick={() => void openInboxChat(item)} title="Open the post">
      <ExternalLink size={14} strokeWidth={1.8} /> Open post
    </Button>
  ) : (
    <Button size="sm" variant="primary" disabled={busy} onClick={() => act(item, 'dismiss')} title="Mark handled">
      <Check size={14} strokeWidth={2} /> Got it
    </Button>
  );

  return (
    <article className="needs-card" data-kind={item.kind}>
      <header className="needs-card__head">
        <span className="inbox-glyph inbox-glyph--sm" data-tone={k.tone}>
          <Glyph size={15} strokeWidth={1.7} />
        </span>
        <div className="needs-card__source">
          <div className="needs-card__source-row">
            <SourceBadge source={inboxSource(item)} />
            <span className="needs-card__chat" dir="auto" title={item.chatName}>
              {item.chatName}
            </span>
          </div>
          <time dateTime={new Date(item.at).toISOString()} title={new Date(item.at).toLocaleString()}>{formatInboxDateTime(item.at) || inboxStamp(item.at)}</time>
        </div>
        <button
          type="button"
          className="needs-card__x"
          disabled={busy}
          onClick={() => act(item, 'dismiss')}
          title="Dismiss"
          aria-label="Dismiss"
        >
          <X size={15} strokeWidth={1.9} />
        </button>
      </header>

      <div className="needs-card__body">
        <h3 className="needs-card__title" dir={titleRtl ? 'rtl' : 'ltr'}>
          {titleText}
        </h3>

        {(item.event || item.due) && (
          <div className="needs-event-pill">
            <CalendarPlus size={13} strokeWidth={1.8} />
            <span>{item.event ? (inboxEventWhen(item.event) || 'Date to be confirmed') : `Due ${formatDueDate(item.due)}`}</span>
          </div>
        )}

        {detailText && (
          <p className={isGroup ? 'needs-card__quote' : 'needs-card__desc'} dir={detailRtl ? 'rtl' : 'ltr'}>
            {detailText}
          </p>
        )}

        {error && <p className="needs-error">{error}</p>}
      </div>

      <footer className="needs-card__foot">
        {primary}
        <Button size="sm" variant="ghost" onClick={() => void openInboxChat(item)} title={`Open ${src.label}`}>
          <ExternalLink size={13} strokeWidth={1.8} /> {src.label}
        </Button>
      </footer>
    </article>
  );
};

const Wrap: React.FC<{ embedded?: boolean; children: React.ReactNode }> = ({ embedded, children }) =>
  embedded ? <div className="needs-page needs-page--embedded">{children}</div> : <Page className="needs-page">{children}</Page>;

/**
 * Inbox → For you: one line per person waiting for you, then cards for groups and deals, then files
 * (filesSlot); anything older than 3 days is folded away. `embedded`: inside the Inbox screen, which
 * has its own header.
 */
export const NeedsView: React.FC<{ state: HolloAppState; onNavigate: (v: NavView) => void; embedded?: boolean; filesSlot?: React.ReactNode; hasFiles?: boolean; onOpenFollowing?: () => void }> = ({ state, onNavigate, embedded, filesSlot, hasFiles, onOpenFollowing }) => {
  const assistant = assistantNameOf(state);
  const [filter, setFilter] = useState<InboxFilter>('All');
  const [sourceFilter, setSourceFilter] = useState<InboxSourceFilter>('all');
  const [clearingDeals, setClearingDeals] = useState(false);
  const { busyId, note, hidden, act } = useInboxActions();
  const enabled = inboxEnabled(state);
  const all = pendingInbox(state, hidden);
  // Tabs that can ever have something (people chosen, groups followed, channels), plus any that
  // has items anyway; only the messaging apps you turned on get a source button
  const tabs = needsTabsFor(state.privacy || { importantChats: [] });
  const tabInfo = (f: InboxFilter) => tabs.find((t) => t.tab === f);
  const sourcesOn = { whatsapp: Boolean(state.privacy?.whatsappEnabled), telegram: Boolean(state.privacy?.telegramEnabled) };

  const shownFilters = (counts: { byCat: Record<InboxFilter, number> }) =>
    INBOX_FILTERS.filter((f) => f === 'All' || Boolean(tabInfo(f)) || counts.byCat[f] > 0);
  const counts = useMemo(() => {
    const byCat: Record<InboxFilter, number> = { All: all.length, Replies: 0, 'From groups': 0, 'Picked for you': 0 };
    let whatsapp = 0;
    let telegram = 0;
    for (const item of all) {
      const cat = (INBOX_KIND[item.kind] || INBOX_KIND.pick).filter;
      byCat[cat] += 1;
      if (item.source === 'telegram') telegram += 1;
      else whatsapp += 1;
    }
    return { byCat, whatsapp, telegram };
  }, [all]);

  const items = useMemo(
    () =>
      all.filter((i) => {
        if (filter !== 'All' && (INBOX_KIND[i.kind] || INBOX_KIND.pick).filter !== filter) return false;
        if (sourceFilter !== 'all' && inboxSource(i) !== sourceFilter) return false;
        return true;
      }),
    [all, filter, sourceFilter]
  );

  const { recent, older } = useMemo(() => splitByAge(items), [items]);
  const sections = useMemo(() => {
    const order: Array<Exclude<InboxFilter, 'All'>> =
      filter === 'All' ? ['Replies', 'From groups', 'Picked for you'] : [filter];
    return order
      .map((id) => ({
        id,
        ...SECTION_META[id],
        items: recent.filter((i) => (INBOX_KIND[i.kind] || INBOX_KIND.pick).filter === id),
      }))
      .filter((s) => s.items.length > 0);
  }, [filter, recent]);

  // The source icon only helps when both apps are mixed in one list
  const showSource = sourceFilter === 'all';
  const renderItems = (list: InboxItem[], deals = false) => {
    const replies = list.filter((i) => i.kind === 'reply_nudge');
    const rest = list.filter((i) => i.kind !== 'reply_nudge');
    return (
      <>
        {replies.length > 0 && (
          <ul className="reply-list">
            {replies.map((item) => (
              <ReplyRow
                key={item.id}
                item={item}
                showSource={showSource}
                busy={busyId === item.id}
                error={note?.id === item.id ? note.text : undefined}
                onDone={(it) => void act(it, 'dismiss')}
              />
            ))}
          </ul>
        )}
        {rest.length > 0 && (
          <div className={`needs-grid ${deals ? 'needs-grid--deals' : ''}`}>
            {rest.map((item) => (
              <NeedsCard
                key={item.id}
                item={item}
                busy={busyId === item.id}
                error={note?.id === item.id ? note.text : undefined}
                act={(it, a) => void act(it, a)}
              />
            ))}
          </div>
        )}
      </>
    );
  };

  const clearDeals = async () => {
    const deals = all.filter((i) => i.kind === 'pick');
    if (deals.length === 0) return;
    setClearingDeals(true);
    try {
      for (const d of deals) {
        await act(d, 'dismiss');
      }
    } finally {
      setClearingDeals(false);
    }
  };

  const chooseWho = () => (onOpenFollowing ? onOpenFollowing() : openReplyReminderSettings(onNavigate));

  return (
    <Wrap embedded={embedded}>
      {!embedded && <PageHeader
        title="Inbox"
        subtitle={
          all.length > 0
            ? `${all.length} waiting · ${counts.byCat.Replies} replies · ${counts.byCat['From groups']} from groups · ${counts.byCat['Picked for you']} picks${mailNeedsCount(state) ? ` · ${mailNeedsCount(state)} emails` : ''}`
            : 'The replies and decisions waiting for you.'
        }
        actions={
          <span className="needs-privacy" title="Read by your local model on this computer only">
            <Lock size={15} strokeWidth={1.7} /> Read on this computer
          </span>
        }
      />}

      {/* Email that needs you (the smart inbox), above the chats */}
      <MailNeeds state={state} />

      {!enabled ? (
        <div className="needs-off">
          <InboxEmpty
            icon={MessageSquareOff}
            title="Messages are off"
            detail={`Turn on WhatsApp or Telegram and ${assistant} will show who is waiting for your reply, dates from your groups, and deals picked from your channels — read on this computer only.`}
          >
            <Button variant="primary" onClick={() => onNavigate('messages_settings')}>
              Set up Messages
            </Button>
          </InboxEmpty>
        </div>
      ) : (
        <>
          {/* Desktop filter bar */}
          <div className="needs-toolbar needs-toolbar--desktop">
            <div className="needs-segmented" role="group" aria-label="Filter by category">
              {shownFilters(counts).map((f) => (
                <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>
                  {React.createElement(FILTER_ICON[f], { size: 15, strokeWidth: 1.8, 'aria-hidden': true })}
                  <span>{f}</span>
                  <b className="needs-count">{counts.byCat[f]}</b>
                </button>
              ))}
            </div>

            {sourcesOn.whatsapp && sourcesOn.telegram && (
            <div className="needs-segmented" role="group" aria-label="Filter by source">
              <button type="button" aria-pressed={sourceFilter === 'all'} onClick={() => setSourceFilter('all')}>
                <LayoutGrid size={15} strokeWidth={1.8} aria-hidden="true" />
                <span>All</span>
                <b className="needs-count">{all.length}</b>
              </button>
              <button type="button" aria-pressed={sourceFilter === 'whatsapp'} onClick={() => setSourceFilter('whatsapp')}>
                <MessageCircle size={13} strokeWidth={2} style={{ color: SOURCE_STYLE.whatsapp.color }} />
                <span>WhatsApp</span>
                <b className="needs-count">{counts.whatsapp}</b>
              </button>
              <button type="button" aria-pressed={sourceFilter === 'telegram'} onClick={() => setSourceFilter('telegram')}>
                <Send size={13} strokeWidth={2} style={{ color: SOURCE_STYLE.telegram.color }} />
                <span>Telegram</span>
                <b className="needs-count">{counts.telegram}</b>
              </button>
            </div>
            )}
          </div>

          {/* Mobile compact 2-dropdown bar */}
          <div className="needs-toolbar needs-toolbar--mobile">
            <label className="needs-select">
              <span>Category</span>
              <select aria-label="Filter by category" value={filter} onChange={(e) => setFilter(e.target.value as InboxFilter)}>
                {shownFilters(counts).map((f) => (
                  <option key={f} value={f}>
                    {f} ({counts.byCat[f]})
                  </option>
                ))}
              </select>
            </label>
            <label className="needs-select">
              <span>Source</span>
              <select aria-label="Filter by source" value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value as InboxSourceFilter)}>
                <option value="all">All ({all.length})</option>
                {sourcesOn.whatsapp && <option value="whatsapp">WhatsApp ({counts.whatsapp})</option>}
                {sourcesOn.telegram && <option value="telegram">Telegram ({counts.telegram})</option>}
              </select>
            </label>
          </div>

          {/* What the chosen tab is for, in one line */}
          {filter !== 'All' && <p className="needs-tab-hint">{SECTION_META[filter].hint}</p>}

          {sections.length === 0 && older.length === 0 && hasFiles ? filesSlot : sections.length === 0 && older.length === 0 ? (
            <div className="needs-off">
              <InboxEmpty
                title={all.length === 0 || filter !== 'All' ? 'You’re all caught up' : 'Nothing matches this filter'}
                detail={
                  filter !== 'All' && tabInfo(filter)
                    ? tabInfo(filter)!.empty
                    : all.length === 0
                    ? `Reply reminders are only for people you pick. When one of them is waiting for you, a group mentions a date, or a channel posts something relevant, it appears here.`
                    : 'Nothing from this app right now.'
                }
              >
                {(all.length === 0 || filter === 'Replies') && (
                  <Button variant="ghost" onClick={chooseWho}>
                    Choose who to be reminded about
                  </Button>
                )}
                {all.length > 0 && (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setFilter('All');
                      setSourceFilter('all');
                    }}
                  >
                    Show all ({all.length})
                  </Button>
                )}
              </InboxEmpty>
            </div>
          ) : (
            <div className="needs-sections">
              {sections.map((sec) => {
                const Icon = sec.icon;
                return (
                  <section key={sec.id} className="needs-block">
                    <div className="needs-block__head">
                      <div className="needs-block__title">
                        <Icon size={15} strokeWidth={1.9} />
                        <h2>{sec.label}</h2>
                        <span className="needs-count">{sec.items.length}</span>
                        <small>{sec.hint}</small>
                      </div>
                      {sec.id === 'Picked for you' && (
                        <Button size="sm" variant="ghost" disabled={clearingDeals} onClick={() => void clearDeals()} title="Dismiss all deals">
                          <Trash2 size={13} strokeWidth={1.8} /> Clear deals
                        </Button>
                      )}
                    </div>
                    {renderItems(sec.items, sec.id === 'Picked for you')}
                  </section>
                );
              })}
              {filesSlot}
              {older.length > 0 && (
                <details className="needs-older">
                  <summary>Older ({older.length})</summary>
                  {renderItems(older)}
                </details>
              )}
            </div>
          )}
        </>
      )}
    </Wrap>
  );
};
