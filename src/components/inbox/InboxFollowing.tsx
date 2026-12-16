import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Image as ImageIcon, Loader2, MessageCircle, RefreshCw, Search, ShoppingBag, Users } from 'lucide-react';
import type { HolloAppState, MessagePreferences, PrivacySettings, PrivateChatInfo, PrivateChatMode } from '../../types/hollo';
import type { ChatFilesMode } from '../../../electron/engine/chatFiles';
import { assistantNameOf } from '../../utils/assistantName';
import { type ChatFilesApi, onPhone, useFilesModeOf } from './InboxFiles';
import { Avatar, SectionLabel, SourceTag } from './InboxBits';
import { FollowingSources, countFollowedSources } from './FollowingSources';
import { categoryLabel, discoverInboxSources, type InboxSourceCategory } from '../../../electron/engine/inboxSources';
import { useI18n } from '../../i18n';

/**
 * Inbox → Following: every chat in one list, with what Hollo follows it for and what happens to its
 * files. The same choices as before (setPrivateChatMode, engine/skills.ts); the files choice is
 * chat_files' perChat (engine/chatFiles.ts). The settings for reminders and deals sit below.
 */

type Kind = 'person' | 'group' | 'channel';
type Filter = 'following' | Kind | 'all';
const kindOf = (c: PrivateChatInfo): Kind => (c.isChannel ? 'channel' : c.isGroup ? 'group' : 'person');
const KIND_NAME: Record<Kind, string> = { person: 'Person', group: 'Group', channel: 'Channel' };
const ALLOWED: Record<Kind, PrivateChatMode[]> = { person: ['off', 'reply', 'never'], group: ['off', 'dates', 'deals', 'never'], channel: ['off', 'deals', 'never'] };
const MODE_LABEL: Record<PrivateChatMode, string> = { off: 'Not followed', reply: 'Reply reminders', dates: 'Dates & tasks', deals: 'Deals & news', never: 'Never read' };
const MODE_ICON: Partial<Record<PrivateChatMode, React.FC<{ size?: number }>>> = { reply: MessageCircle, dates: CalendarDays, deals: ShoppingBag };

function modeOf(id: string, p: PrivacySettings): PrivateChatMode {
  if (p.offChats?.includes(id)) return 'never';
  if (p.importantChats.includes(id)) return 'reply';
  if (p.watchedGroups.includes(id)) return 'dates';
  if (p.pickChannels.includes(id)) return 'deals';
  return 'off';
}
const followed = (m: PrivateChatMode) => m === 'reply' || m === 'dates' || m === 'deals';
const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 60) return `${Math.max(1, m)}m`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h}h` : `${Math.round(h / 24)}d`;
};

const FILE_LABEL: Record<ChatFilesMode | 'important', string> = { auto: 'Auto-save', ask: 'Ask me', off: 'Off', important: 'Only important' };

export const InboxFollowing: React.FC<{ state: HolloAppState; files: ChatFilesApi; onOpenSettings: () => void; onOpenConnections?: () => void; onOpenChat?: () => void }> = ({ state, files, onOpenSettings, onOpenConnections, onOpenChat }) => {
  const { lang } = useI18n();
  const isHe = lang === 'he';
  const [section, setSection] = useState<'layers' | 'chats' | 'sources'>('chats');
  const sourcesCount = useMemo(() => countFollowedSources(state), [state]);
  const allSources = useMemo(() => discoverInboxSources(state), [state]);
  const name = assistantNameOf(state);
  const phone = onPhone();
  const [saved, setSaved] = useState<{ previous: PrivacySettings; value: PrivacySettings } | null>(null);
  const p = saved?.previous === state.privacy ? saved.value : state.privacy;
  const [filter, setFilter] = useState<Filter>('following');
  const [source, setSource] = useState<string>('all');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const cfg = files.view?.config;
  const filesOn = Boolean(cfg?.on && files.view?.inboxOn);
  const filesMode = useFilesModeOf(state, cfg);
  const replyAll = (src: 'whatsapp' | 'telegram') => p.replyReminders?.[src] === 'everyone';

  const tasksApp = state.hostPlatform === 'win32' ? 'Outlook tasks' : 'Apple Reminders';
  const appsOn = { whatsapp: Boolean(p.whatsappEnabled), telegram: Boolean(p.telegramEnabled) };
  const chats = useMemo(() => (state.inbox?.chats || []).map((c) => ({ ...c, source: (c.source || 'whatsapp') as 'whatsapp' | 'telegram' })).filter((c) => appsOn[c.source]), [state.inbox?.chats, appsOn.whatsapp, appsOn.telegram]); // eslint-disable-line react-hooks/exhaustive-deps
  const bySource = useMemo(() => chats.filter((c) => source === 'all' || c.source === source), [chats, source]);
  const isPicked = (c: PrivateChatInfo) => followed(modeOf(c.id, p)) || Boolean(cfg?.perChat?.[c.id] && cfg.perChat[c.id] !== 'off');
  const needle = q.trim().toLowerCase();
  const shownAll = useMemo(
    () =>
      bySource
        .filter((c) => (filter === 'all' ? true : filter === 'following' ? isPicked(c) : kindOf(c) === filter))
        .filter((c) => !needle || c.name.toLowerCase().includes(needle))
        .sort((a, b) => Number(isPicked(b)) - Number(isPicked(a)) || b.lastAt - a.lastAt),
    [bySource, filter, needle, p, cfg?.perChat], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const PAGE_SIZE = 25;
  const totalPages = Math.max(1, Math.ceil(shownAll.length / PAGE_SIZE));
  useEffect(() => { setPage(1); }, [filter, source, needle]);
  const safePage = Math.min(page, totalPages);
  const shown = shownAll.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const count = (f: Filter) => bySource.filter((c) => (f === 'following' ? isPicked(c) : f === 'all' ? true : kindOf(c) === f)).length;

  const setMode = async (chat: PrivateChatInfo, mode: PrivateChatMode) => {
    setBusy(chat.id);
    setError('');
    try {
      const r = await window.hollo?.setPrivateChatMode(chat.id, mode);
      if (!r?.ok || !r.privacy) throw new Error(r?.summary || 'Could not save this choice.');
      setSaved({ previous: state.privacy, value: r.privacy });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save this choice.');
    } finally {
      setBusy('');
    }
  };
  const setFiles = (chat: PrivateChatInfo, mode: ChatFilesMode | null) => void files.run(`m-${chat.id}`, 'setChatMode', { chatId: chat.id, mode });
  const prefs = async (patch: Partial<MessagePreferences>) => {
    try {
      const value = await window.hollo?.updateMessagePreferences(patch);
      if (value) setSaved({ previous: state.privacy, value });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
    }
  };
  const check = async () => {
    setChecking(true);
    try { await window.hollo?.inboxScan(); } finally { setChecking(false); }
  };

  const toggleSourceLayer = async (id: string) => {
    const key = id.toLowerCase();
    const cur = new Set((p.hiddenSources || []).map((x) => x.toLowerCase()));
    if (cur.has(key)) cur.delete(key);
    else cur.add(key);
    await prefs({ hiddenSources: [...cur] });
  };

  const subSwitcher = (
    <div className="ib-filters">
      <button type="button" className="ib-chip" aria-pressed={section === 'layers'} onClick={() => setSection('layers')}>
        {isHe ? 'שכבות אינבוקס' : 'Inbox layers'} <small>{allSources.filter((s) => s.connected).length}</small>
      </button>
      <button type="button" className="ib-chip" aria-pressed={section === 'chats'} onClick={() => setSection('chats')}>
        {isHe ? 'שיחות וקבוצות' : 'Conversations'} <small>{count('following')}</small>
      </button>
      <button type="button" className="ib-chip" aria-pressed={section === 'sources'} onClick={() => setSection('sources')}>
        {isHe ? 'מעקבים ופידים' : 'Feeds & watches'} <small>{sourcesCount}</small>
      </button>
    </div>
  );

  if (section === 'layers') {
    const groups: InboxSourceCategory[] = ['messages', 'mail', 'feeds', 'automations'];
    return (
      <div className="ib-follow">
        {subSwitcher}
        {error && <p className="ib-error" role="alert">{error}</p>}
        <section className="ib-card ib-settings">
          <h3>{isHe ? 'מה מופיע באינבוקס שלך' : 'What appears in your Inbox'}</h3>
          <p className="ib-muted" style={{ marginBottom: 8 }}>
            {isHe
              ? 'בחר אילו מקורות מחוברים יציגו עדכונים בטאב "בשבילך" — בדיוק כמו שכבות ביומן. כל מקור חדש שתחבר בעתיד יופיע כאן אוטומטית.'
              : 'Choose which connected sources surface items in For you — just like Calendar layers. Any new service you connect in the future appears here automatically.'}
          </p>
          {groups.map((cat) => {
            const list = allSources.filter((s) => s.category === cat);
            if (!list.length) return null;
            return (
              <React.Fragment key={cat}>
                <h3>{categoryLabel(cat, lang)}</h3>
                {list.map((s) => (
                  <div key={s.id} className="ib-set">
                    <span>
                      <b style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                        <SourceTag source={s.id} />
                        {!s.connected && <small style={{ fontWeight: 400 }}>{isHe ? '(לא מחובר)' : '(not connected)'}</small>}
                      </b>
                      <small>{isHe ? s.detailHe : s.detail}</small>
                    </span>
                    {s.id === 'mail' && !s.connected ? (
                      <button type="button" className="ib-btn" onClick={() => void prefs({ mailInbox: true })}>
                        {isHe ? 'הפעל' : 'Turn on'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        role="switch"
                        aria-checked={s.shownInInbox}
                        aria-label={`Show ${s.label} in Inbox`}
                        className="ib-switch"
                        data-on={s.shownInInbox ? '' : undefined}
                        disabled={!s.connected}
                        onClick={() => void toggleSourceLayer(s.id)}
                      >
                        <i />
                      </button>
                    )}
                  </div>
                ))}
              </React.Fragment>
            );
          })}
          {onOpenConnections && (
            <div className="ib-set">
              <span>
                <b>{isHe ? 'חבר מקורות נוספים' : 'Connect more sources'}</b>
                <small>{isHe ? 'הוסף אפליקציות הודעות, חשבונות מייל, פידים, אוטומציות או שרתי MCP.' : 'Add messaging apps, email accounts, feeds, automations, or MCP servers.'}</small>
              </span>
              <button type="button" className="ib-btn" onClick={onOpenConnections}>{isHe ? 'פתח חיבורים' : 'Connections'}</button>
            </div>
          )}
        </section>
      </div>
    );
  }

  if (section === 'sources') {
    return (
      <div className="ib-follow">
        {subSwitcher}
        <FollowingSources state={state} onOpenConnections={onOpenConnections} />
      </div>
    );
  }

  if (!appsOn.whatsapp && !appsOn.telegram) {
    return (
      <div className="ib-follow">
        {subSwitcher}
        <section className="ib-card ib-empty">
          <h3>{isHe ? 'אין מקורות הודעות מחוברים' : 'No messaging sources connected'}</h3>
          <p>{isHe ? `חבר אפליקציית הודעות בהגדרות כדי לבחור כאן אחרי אילו שיחות וקבוצות ${name} יעקוב.` : `Connect a messaging app in Settings to choose which conversations and groups ${name} follows here.`}</p>
          <button type="button" className="ib-btn ib-btn--pri" onClick={onOpenSettings}>{isHe ? 'פתח הגדרות הודעות' : 'Open Messages settings'}</button>
        </section>
      </div>
    );
  }

  const filters: Array<[Filter, string]> = [
    ['following', isHe ? 'במעקב' : 'Following'],
    ['person', isHe ? 'אנשים' : 'People'],
    ['group', isHe ? 'קבוצות' : 'Groups'],
    ['channel', isHe ? 'ערוצים' : 'Channels'],
    ['all', isHe ? 'כל השיחות' : 'All chats'],
  ];

  return (
    <div className="ib-follow">
      {subSwitcher}
      {filesOn && (
        <section className="ib-section">
        <SectionLabel icon={<ImageIcon size={15} />} label="Files from chats you don’t follow" />
        <div className="ib-default">
          <p>Only files that look important to you come up from them: a form, a ticket, a receipt. Never ads, stickers or memes. Nothing is saved without you.</p>
          <label className="ib-pill-select">
            <select aria-label="Files from chats you don’t follow" value={cfg?.others || 'important'} disabled={phone} onChange={(e) => void files.run('cfg', 'setConfig', { others: e.target.value })}>
              <option value="important">Only important</option>
              <option value="off">Off</option>
            </select>
            <ChevronDown size={14} aria-hidden="true" />
          </label>
        </div>
        </section>
      )}

      <section className="ib-section">
      <SectionLabel icon={<Users size={15} />} label="Your chats" note={`${count('following')} followed`} />
      <div className="ib-filters">
        {filters.filter(([f]) => f === 'following' || f === 'all' || count(f) > 0).map(([f, label]) => (
          <button key={f} type="button" className="ib-chip" aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {label}{(f === 'following' || filter === f) && <small>{count(f)}</small>}
          </button>
        ))}
        <span className="ib-filters__gap" />
        {(() => {
          const msgSources = [...new Set(chats.map((c) => c.source))];
          return msgSources.length > 1 ? msgSources.map((s) => (
            <button key={s} type="button" className="ib-chip ib-chip--src" aria-pressed={source === s} onClick={() => setSource(source === s ? 'all' : s)}><SourceTag source={s} /></button>
          )) : null;
        })()}
        <label className="ib-search">
          <Search size={15} aria-hidden="true" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a chat" aria-label="Find a chat" />
        </label>
        <button type="button" className="ib-btn ib-btn--ghost" onClick={() => void check()} disabled={checking} title="Look for new chats now">
          {checking ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}<span className="ib-hide-sm">Check now</span>
        </button>
      </div>
      </section>
      {error && <p className="ib-error" role="alert">{error}</p>}

      <div className="ib-table" data-files={filesOn ? '' : undefined}>
        <div className="ib-tr ib-tr--head" aria-hidden="true"><span>Chat</span><span>Messages</span>{filesOn && <span>Files</span>}</div>
        {shown.map((c) => {
          const mode = modeOf(c.id, p);
          const kind = kindOf(c);
          const isFollowed = followed(mode);
          const defaultReminders = kind === 'person' && mode === 'off' && replyAll(c.source);
          const Icon = MODE_ICON[mode];
          const fMode = filesMode(c.id);
          const own = cfg?.perChat?.[c.id];
          const waMacOnly = c.source === 'whatsapp' && files.view && !files.view.whatsappHere;
          const fileChoices: ReadonlyArray<ChatFilesMode | 'important'> = isFollowed || cfg?.others === 'off'
            ? (['auto', 'ask', 'off'] as const)
            : (['auto', 'ask', 'important', 'off'] as const);
          return (
            <div key={c.id} className="ib-tr" data-followed={isPicked(c) ? '' : undefined} data-never={mode === 'never' ? '' : undefined}>
              <span className="ib-chat">
                <Avatar name={c.name} />
                <span className="ib-chat__text">
                  <span className="ib-chat__head"><strong><bdi>{c.name}</bdi></strong><SourceTag source={c.source} /></span>
                  <small>{KIND_NAME[kind]} · {ago(c.lastAt)}{c.unread ? ` · ${c.unread > 999 ? '999+' : c.unread} unread` : ''}</small>
                </span>
              </span>
              <span className="ib-cell">
                <span className="ib-cell__lbl">Messages</span>
                <label className="ib-pill-select" data-mode={mode} aria-busy={busy === c.id}>
                  {Icon && <Icon size={14} />}
                  <select aria-label={`What ${name} follows in ${c.name}`} value={mode} disabled={busy === c.id} onChange={(e) => void setMode(c, e.target.value as PrivateChatMode)}>
                    {ALLOWED[kind].map((m) => <option key={m} value={m}>{m === 'off' && defaultReminders ? 'Reminders (everyone)' : MODE_LABEL[m]}</option>)}
                  </select>
                  <ChevronDown size={14} aria-hidden="true" />
                </label>
              </span>
              {filesOn && (
                <span className="ib-cell">
                  <span className="ib-cell__lbl">Files</span>
                  {mode === 'never' ? <span className="ib-muted ib-files-note">Never read</span>
                    : waMacOnly ? <span className="ib-muted ib-files-note" title="WhatsApp files can be read on a Mac only">Mac only</span>
                    : (
                      <span className="ib-seg ib-seg--files" role="group" aria-label={`Files from ${c.name}`} data-dim={!own && !isFollowed ? '' : undefined}>
                        {fileChoices.map((m) => {
                          const on = fMode === m;
                          return (
                            <button key={m} type="button" aria-pressed={on} disabled={files.busy === `m-${c.id}`}
                              onClick={() => setFiles(c, m === 'important' || (m === 'ask' && isFollowed && !own) ? null : m)}>
                              {m === 'important' ? 'Important' : FILE_LABEL[m]}
                            </button>
                          );
                        })}
                      </span>
                    )}
                </span>
              )}
            </div>
          );
        })}
        {!shown.length && (
          <p className="ib-muted ib-pad">
            {needle ? `No chat matches “${q}”.` : filter === 'following' ? `Nothing followed yet. Pick chats under All chats, or tell ${name} in chat: “Follow the kindergarten group for dates and tasks.”` : 'No chats here yet. They appear after the first check.'}
          </p>
        )}
        {totalPages > 1 && (
          <div className="ib-pager" role="navigation" aria-label="Chats pages">
            <span className="ib-muted">Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, shownAll.length)} of {shownAll.length}</span>
            <span className="ib-pager__btns">
              <button type="button" className="ib-btn ib-btn--ghost" disabled={safePage <= 1} onClick={() => setPage((n) => Math.max(1, n - 1))}><ChevronLeft size={14} /> Prev</button>
              <span className="ib-pager__num">{safePage} / {totalPages}</span>
              <button type="button" className="ib-btn ib-btn--ghost" disabled={safePage >= totalPages} onClick={() => setPage((n) => Math.min(totalPages, n + 1))}>Next <ChevronRight size={14} /></button>
            </span>
          </div>
        )}
      </div>
      {filesOn && <p className="ib-foot">Files go to {files.view?.folder || '~/Hollo Chat Files'} › app › chat. Read on this computer by local models only.{files.view && !files.view.whatsappHere ? ' On this computer files come from Telegram; WhatsApp files can be read on a Mac only.' : ''}</p>}
      {onOpenChat && <p className="ib-foot">Or tell {name} in chat: “Follow the parents group for dates and tasks.” <button type="button" className="ib-link" onClick={onOpenChat}>Open chat</button></p>}

      <section className="ib-card ib-settings">
        <h3>Reply reminders</h3>
        {(['whatsapp', 'telegram'] as const).filter((s) => appsOn[s]).map((s) => (
          <div key={s} className="ib-set">
            <span><b>{s === 'whatsapp' ? 'WhatsApp' : 'Telegram'}</b><small>{replyAll(s) ? 'Everyone you talk to one-to-one, except chats set to Never read' : 'Only the people you set to Reply reminders'}</small></span>
            <span className="ib-seg" role="group" aria-label={`Reply reminders in ${s}`}>
              <button type="button" aria-pressed={!replyAll(s)} onClick={() => void prefs({ replyReminders: { [s]: 'chosen' } as never })}>Only chosen</button>
              <button type="button" aria-pressed={replyAll(s)} onClick={() => void prefs({ replyReminders: { [s]: 'everyone' } as never })}>Everyone</button>
            </span>
          </div>
        ))}
        <div className="ib-set">
          <span><b>Remind me after</b><small>How long someone waits before {name} tells you</small></span>
          <label className="ib-pill-select">
            <select aria-label="Remind me to reply after" value={String(p.replyNudgeHours)} onChange={(e) => void prefs({ replyNudgeHours: Number(e.target.value) })}>
              {[1, 2, 3, 4, 6, 12, 24].map((h) => <option key={h} value={h}>{h === 1 ? '1 hour' : `${h} hours`}</option>)}
            </select>
            <ChevronDown size={14} aria-hidden="true" />
          </label>
        </div>
        <div className="ib-set">
          <span><b>Pause reply reminders</b><small>Groups and channels keep working</small></span>
          <button type="button" role="switch" aria-checked={Boolean(p.replyPaused)} className="ib-switch" data-on={p.replyPaused ? '' : undefined} onClick={() => void prefs({ replyPaused: !p.replyPaused })}><i /></button>
        </div>
        <h3>Group reminders</h3>
        <div className="ib-set">
          <span><b>Also add to {tasksApp}</b><small>{name} reminds you itself either way: a notification here, a card in chat, and Telegram when it's connected</small></span>
          <button type="button" role="switch" aria-checked={Boolean(p.copyRemindersToTasks)} aria-label={`Also add group reminders to ${tasksApp}`} className="ib-switch" data-on={p.copyRemindersToTasks ? '' : undefined} onClick={() => void prefs({ copyRemindersToTasks: !p.copyRemindersToTasks })}><i /></button>
        </div>
        <h3>Deals &amp; news</h3>
        <div className="ib-set ib-set--wide">
          <span><b>What are you looking for?</b><small>Empty = your profile interests{state.profile.interests ? ` (${state.profile.interests})` : ''}</small></span>
          <textarea key={p.pickInterests} className="ib-input" rows={2} maxLength={2000} defaultValue={p.pickInterests}
            aria-label="Deals and news: what are you looking for?"
            onBlur={(e) => { if (e.target.value !== p.pickInterests) void prefs({ pickInterests: e.target.value }); }} />
        </div>
      </section>
    </div>
  );
};
