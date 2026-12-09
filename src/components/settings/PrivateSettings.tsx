import React, { useRef, useState } from 'react';
import { Ban, BellRing, CalendarDays, Check, Circle, CircleMinus, Clock, ExternalLink, Facebook, Lock, LogOut, Mail, MessageCircle, Moon, Pause, RefreshCw, Search, Send, ShoppingBag, Sparkles } from 'lucide-react';
import { MessagePreferences, HolloAppState, PrivacySettings, PrivateChatInfo, PrivateChatMode } from '../../types/hollo';
import { Button, Field, TextInput, Tone } from '../ui';
import { SOURCE_STYLE } from '../PrivateInboxCard';
import { Chip, ChipTone, Glyph, IC, ICs, Note, Panel, Row, Rows, Segmented, Toggle, toneChip } from './SettingsKit';
import { assistantNameOf, useAssistantName } from '../../utils/assistantName';

type SourceStatus = 'off' | 'ok' | 'needs_access' | 'needs_login' | 'not_installed' | 'error';
const STATUS: Record<SourceStatus, { tone: Tone; label: string }> = {
  off: { tone: 'off', label: 'Off' },
  ok: { tone: 'ok', label: 'Connected' },
  needs_access: { tone: 'warn', label: 'Needs your permission' },
  needs_login: { tone: 'warn', label: 'Sign in needed' },
  not_installed: { tone: 'off', label: 'Not installed' },
  error: { tone: 'error', label: 'Problem' },
};

function ago(t: number): string {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h}h` : `${Math.round(h / 24)}d`;
}

const checkedText = (t: number) => (Date.now() - t < 60_000 ? 'Checked just now' : `Checked ${ago(t)} ago`);

type SourceId = 'whatsapp' | 'telegram';
type Kind = 'person' | 'group' | 'channel';
type Mode = PrivateChatMode;
type SaveNotice = { chatId: string; status: 'saving' | 'saved' | 'error'; text: string };
const SOURCE_ICON = { whatsapp: MessageCircle, telegram: Send };

/** The three things Hollo can do with a chat. Each chat gets at most one. */
type FollowMode = Exclude<Mode, 'off' | 'never'>;
const MODES: Record<FollowMode, { label: string; icon: React.FC<{ className?: string; strokeWidth?: number }>; tone: ChipTone; for: string; desc: string }> = {
  reply: {
    label: 'Remind me to reply',
    icon: MessageCircle,
    tone: 'sage',
    for: 'People',
    desc: 'Tells you when someone has been waiting for your answer. Shows only their name, never the message.',
  },
  dates: {
    label: 'Dates & tasks',
    icon: CalendarDays,
    tone: 'lilac',
    for: 'Family, school and work groups',
    desc: 'Finds events, deadlines and requests (“Friday 11:00, Hanukkah party”) and offers to add them to your calendar.',
  },
  deals: {
    label: 'Deals & news',
    icon: ShoppingBag,
    tone: 'sand',
    for: 'Busy deal and news groups or channels',
    desc: 'Reads every new post and shows you only the ones that match what you’re looking for.',
  },
};
// 'off' = not tracked (people still get default reminders); 'never' = Off: the chat is never read
const ALLOWED: Record<Kind, Mode[]> = { person: ['off', 'reply', 'never'], group: ['off', 'dates', 'deals', 'never'], channel: ['off', 'deals', 'never'] };
const KIND_LABEL: Record<Kind, string> = { person: 'People', group: 'Groups', channel: 'Channels' };

const kindOf = (c: PrivateChatInfo): Kind => (c.isChannel ? 'channel' : c.isGroup ? 'group' : 'person');

function modeOf(id: string, p: PrivacySettings): Mode {
  if (p.offChats?.includes(id)) return 'never';
  if (p.importantChats.includes(id)) return 'reply';
  if (p.watchedGroups.includes(id)) return 'dates';
  if (p.pickChannels.includes(id)) return 'deals';
  return 'off';
}

const following = (m: Mode): m is FollowMode => m !== 'off' && m !== 'never';

/** Reply reminders in one app: only the people you chose, unless you switched the app to Everyone */
function replyModeOf(p: PrivacySettings, source: SourceId): 'everyone' | 'chosen' {
  return p.replyReminders?.[source] === 'everyone' ? 'everyone' : 'chosen';
}

const ModePicker: React.FC<{ chat: PrivateChatInfo; value: Mode; defaultReminders: boolean; busy: boolean; onChange: (m: Mode) => void }> = ({ chat, value, defaultReminders, busy, onChange }) => {
  const name = useAssistantName();
  return (
    <div className="s2-mode" role="group" aria-label={`What ${name} does with ${chat.name}`} aria-busy={busy}>
      {ALLOWED[kindOf(chat)].map((m) => {
        const on = m === value;
        const meta = following(m) ? MODES[m] : null;
        const automatic = m === 'off' && defaultReminders;
        const label = meta ? meta.label : m === 'never' ? 'Off' : automatic ? 'Default' : 'Not tracked';
        const Icon = on ? Check : meta?.icon || (m === 'never' ? CircleMinus : Circle);
        return (
          <button
            key={m}
            type="button"
            aria-pressed={on}
            disabled={busy}
            onClick={() => { if (!on) onChange(m); }}
            title={meta ? meta.desc : m === 'never' ? `${name} never reads this chat: no reminders, and it isn’t used to answer your questions` : automatic ? 'Automatic reply reminders are on for people' : 'Not followed; read only if you ask about it'}
            data-mode={automatic ? 'default' : m}
          >
            <Icon aria-hidden="true" strokeWidth={on ? 2.4 : 1.8} />
            {label}
          </button>
        );
      })}
    </div>
  );
};

/** Inbox → Files for one chat: what happens to the photos and documents it sends */
export type ChatFilesChoice = 'auto' | 'ask' | 'off' | 'important';
export interface FilesControl {
  /** What the chat does now (its own choice or the default) */
  modeOf: (chatId: string) => ChatFilesChoice;
  /** Its own choice, if it has one */
  ownOf: (chatId: string) => ChatFilesChoice | undefined;
  set: (chat: PrivateChatInfo, mode: 'auto' | 'ask' | 'off' | null) => void;
  busy?: boolean;
  /** WhatsApp files can be read on a Mac only */
  whatsappHere: boolean;
}
const FILES_LABEL: Record<ChatFilesChoice, string> = { auto: 'Auto-save', ask: 'Ask me', off: 'Off', important: 'Only important' };

const FilesPicker: React.FC<{ chat: PrivateChatInfo; files: FilesControl; followed: boolean }> = ({ chat, files, followed }) => {
  if (chat.source === 'whatsapp' && !files.whatsappHere) return <span className="s2-chat-files s2-muted" title="WhatsApp files can be read on a Mac only">Files: Mac only</span>;
  const own = files.ownOf(chat.id);
  const shown = files.modeOf(chat.id);
  const dflt: ChatFilesChoice = followed ? 'ask' : 'important';
  return (
    <label className="s2-chat-files" data-mode={shown}>
      <span>Files</span>
      <select
        className="s2-select"
        aria-label={`Files from ${chat.name}`}
        value={own || 'default'}
        disabled={files.busy}
        onChange={(e) => files.set(chat, e.target.value === 'default' ? null : (e.target.value as 'auto' | 'ask' | 'off'))}
      >
        <option value="default">{FILES_LABEL[dflt]}{followed ? '' : ' (default)'}</option>
        {(['auto', 'ask', 'off'] as const).filter((m) => m !== dflt).map((m) => <option key={m} value={m}>{FILES_LABEL[m]}</option>)}
      </select>
    </label>
  );
};

/** The chats of one app, split by type, each with what Hollo should do with it (and its files). */
const ChatList: React.FC<{
  chats: PrivateChatInfo[];
  p: PrivacySettings;
  source: SourceId;
  notice: SaveNotice | null;
  setMode: (chat: PrivateChatInfo, mode: Mode) => void;
  files?: FilesControl;
}> = ({ chats, p, source, notice, setMode, files }) => {
  const name = useAssistantName();
  const kinds = (['person', 'group', 'channel'] as Kind[]).filter((k) => chats.some((c) => kindOf(c) === k));
  const [kind, setKind] = useState<Kind>('group');
  const [chosenOnly, setChosenOnly] = useState(false);
  const [q, setQ] = useState('');
  const cur = kinds.includes(kind) ? kind : kinds[0] || 'person';
  const ofKind = chats.filter((c) => kindOf(c) === cur);
  const picked = (c: PrivateChatInfo) => following(modeOf(c.id, p)) || Boolean(files?.ownOf(c.id) && files.ownOf(c.id) !== 'off');
  const chosen = ofKind.filter(picked);
  const needle = q.trim().toLowerCase();
  const matches = (chat: PrivateChatInfo) => chat.name.toLowerCase().includes(needle);
  const followed = chosen.filter(matches);
  const rest = chosenOnly ? [] : ofKind.filter((c) => !picked(c) && matches(c));
  const others = rest.slice(0, 80);
  const shown = [...followed, ...others];

  if (chats.length === 0) return <p className="s2-small s2-muted py-3">No chats yet — they appear here after the first check.</p>;
  // Per app, like the reminders themselves: chosen people in another app don't narrow this one
  const replyAll = cur === 'person' && replyModeOf(p, source) === 'everyone';

  return (
    <div>
      <div className="s2-chat-tools">
        <Segmented
          label="Chat type"
          value={cur}
          onChange={setKind}
          options={kinds.map((k) => {
            const n = chats.filter((c) => kindOf(c) === k).length;
            const nPicked = chats.filter((c) => kindOf(c) === k && picked(c)).length;
            return {
              id: k,
              label: (
                <>
                  {KIND_LABEL[k]} <small>{n}</small>
                  {nPicked > 0 && <Chip tone="sage"><Check size={12} aria-hidden="true" /> {nPicked}<span className="sr-only"> following</span></Chip>}
                </>
              ),
            };
          })}
        />
        <button type="button" className="s2-toggle-pill" aria-pressed={chosenOnly} onClick={() => setChosenOnly((v) => !v)}>
          {chosenOnly && <Check size={15} aria-hidden="true" />}
          Following only ({chosen.length})
        </button>
        <label className="s2-search">
          <Search strokeWidth={1.7} />
          <input className="s2-input" placeholder={`Search ${KIND_LABEL[cur].toLowerCase()}…`} value={q} onChange={(e) => setQ(e.target.value)} aria-label={`Search ${KIND_LABEL[cur].toLowerCase()}`} />
        </label>
      </div>

      {cur === 'person' ? (
        <p className="s2-desc">{replyAll
          ? `Reply reminders are on for everyone here. Turn a person Off and ${name} won’t read their chat at all.`
          : `Reply reminders only for the people you choose. Turn a person Off and ${name} won’t read their chat at all.`}</p>
      ) : (
        <ul className="s2-chat-mode-guide">
          {cur === 'group' && <li data-mode="dates"><CalendarDays size={16} aria-hidden="true" /><span><strong>Dates &amp; tasks</strong> · Events, deadlines and requests</span></li>}
          <li data-mode="deals"><ShoppingBag size={16} aria-hidden="true" /><span><strong>Deals &amp; news</strong> · Offers and stories that match your interests</span></li>
        </ul>
      )}

      <Rows className="s2-chats">
        {shown.map((c) => {
          const status = notice?.chatId === c.id ? notice : null;
          const mode = modeOf(c.id, p);
          const automatic = replyAll && mode === 'off';
          return (
            <React.Fragment key={c.id}>
              {followed.length > 0 && (c === followed[0] || c === others[0]) && (
                <h3 className="s2-chat-list-title">{c === followed[0] ? `Following (${followed.length})` : `Other ${KIND_LABEL[cur].toLowerCase()}`}</h3>
              )}
              <Row
                className="s2-stack-sm"
                title={c.name}
                hint={
                  <span className="s2-chat-state">
                    <span className="s2-chat-badge" data-mode={automatic ? 'default' : mode}>
                      {mode === 'never' ? 'Off · never read' : mode === 'off' ? (automatic ? 'Default reminders' : 'Not tracked') : `Following · ${MODES[mode].label}`}
                    </span>
                    {c.unread > 0 && <span>{c.unread > 999 ? '999+' : c.unread} unread</span>}
                  </span>
                }
                below={status && (
                  <span className="s2-chat-save" data-status={status.status} role={status.status === 'error' ? 'alert' : 'status'}>
                    {status.text}
                  </span>
                )}
              >
                <span className="s2-ago" title="Last message">
                  {ago(c.lastAt)}
                </span>
                <ModePicker chat={c} value={mode} defaultReminders={replyAll} busy={notice?.status === 'saving'} onChange={(mode) => setMode(c, mode)} />
                {files && mode !== 'never' && <FilesPicker chat={c} files={files} followed={following(mode)} />}
              </Row>
            </React.Fragment>
          );
        })}
      </Rows>
      {notice && ofKind.some((chat) => chat.id === notice.chatId) && !shown.some((chat) => chat.id === notice.chatId) && (
        <p className="s2-chat-save" data-status={notice.status} role="status">{notice.text}</p>
      )}
      {rest.length > others.length && (
        <p className="s2-small s2-muted py-2">Showing the 80 most recent of {rest.length}. Search to find others.</p>
      )}
      {shown.length === 0 && (
        <p className="s2-small s2-muted py-3">
          {q ? `No ${KIND_LABEL[cur].toLowerCase()} match “${q}”.` : chosenOnly ? 'Nothing chosen here yet.' : `No ${KIND_LABEL[cur].toLowerCase()} in ${SOURCE_STYLE[source].label}.`}
        </p>
      )}
    </div>
  );
};

/** Saved when you leave the field (not on every key). */
const InterestsField: React.FC<{ value: string; onSave: (v: string) => void }> = ({ value, onSave }) => {
  const [draft, setDraft] = useState(value);
  return (
    <textarea
      className="s2-input"
      rows={2}
      maxLength={2000}
      style={{ width: '100%', resize: 'vertical' }}
      aria-label="Deals and news: what are you looking for?"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onSave(draft.trim())}
      placeholder="e.g. noise-cancelling headphones under ₪400, LEGO, kids’ clothes, cheap flights to Europe, AI news"
      dir="auto"
    />
  );
};

/** Telegram sign-in: API ID/hash from my.telegram.org → code → (2FA password). */
const TelegramLogin: React.FC = () => {
  const name = useAssistantName();
  const [step, setStep] = useState<'creds' | 'code'>('creds');
  const [apiId, setApiId] = useState('');
  const [apiHash, setApiHash] = useState('');
  const [phone, setPhone] = useState('+972');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [needPassword, setNeedPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const sendCode = async () => {
    setBusy(true);
    try {
      const res = await window.hollo?.telegramSendCode(apiId, apiHash, phone);
      setMsg(res ? { ok: res.ok, text: res.detail } : null);
      if (res?.ok) setStep('code');
    } finally {
      setBusy(false);
    }
  };
  const signIn = async () => {
    setBusy(true);
    try {
      const res = await window.hollo?.telegramSignIn(code, needPassword ? password : undefined);
      setPassword('');
      if (res?.needPassword) setNeedPassword(true);
      setMsg(res ? { ok: res.ok || Boolean(res.needPassword), text: res.detail } : null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Note className="space-y-3">
      {step === 'creds' ? (
        <>
          <ol>
            <li>
              Open{' '}
              <a href="https://my.telegram.org/apps" target="_blank" rel="noreferrer" className="studio-link">
                my.telegram.org/apps <ExternalLink className="w-3 h-3" />
              </a>{' '}
              and sign in with your phone number.
            </li>
            <li>Create an app (any name, e.g. “Hollo”, platform Desktop). It’s free.</li>
            <li>
              Copy the <b>App api_id</b> and <b>App api_hash</b> here.
            </li>
          </ol>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <Field label="API ID">
              <TextInput value={apiId} onChange={(e) => setApiId(e.target.value)} placeholder="1234567" inputMode="numeric" />
            </Field>
            <Field label="API hash">
              <TextInput value={apiHash} onChange={(e) => setApiHash(e.target.value)} placeholder="32 letters/digits" autoComplete="off" />
            </Field>
            <Field label="Your phone">
              <TextInput value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+972501234567" inputMode="tel" />
            </Field>
          </div>
          <Button size="sm" variant="primary" onClick={() => void sendCode()} disabled={busy || !apiId || !apiHash || phone.length < 9}>
            {busy ? 'Sending…' : 'Send me a login code'}
          </Button>
        </>
      ) : (
        <>
          <p>Telegram sent a code to your Telegram app (a chat from “Telegram”). Type it here.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <Field label="Login code">
              <TextInput value={code} onChange={(e) => setCode(e.target.value)} placeholder="12345" inputMode="numeric" autoComplete="one-time-code" />
            </Field>
            {needPassword && (
              <Field label="Two-step password" hint={`Goes straight to Telegram — ${name} doesn’t keep it.`}>
                <TextInput type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
              </Field>
            )}
          </div>
          <div className="s2-actions">
            <Button size="sm" variant="primary" onClick={() => void signIn()} disabled={busy || !code || (needPassword && !password)}>
              {busy ? 'Signing in…' : 'Sign in'}
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setStep('creds');
                setNeedPassword(false);
                setMsg(null);
              }}
              disabled={busy}
            >
              Back
            </Button>
          </div>
        </>
      )}
      {msg && <p style={{ color: msg.ok ? 'var(--on-sage, var(--accent-primary))' : 'var(--accent-primary)', fontWeight: 600 }}>{msg.text}</p>}
    </Note>
  );
};

/**
 * WhatsApp and Telegram: read on this computer, handled only by local models.
 * Settings → Messages is the connection (turn the apps on, sign in), notifications and quiet hours.
 * What to follow, chat by chat, and each chat's files are in Inbox → Following (InboxFollowing).
 */
export const PrivateSettings: React.FC<{ state: HolloAppState; onOpenChat?: () => void; onOpenFollowing?: () => void }> = (props) => <MessagesPage {...props} part="connect" />;

/** Inbox → Following: reply reminders, groups, channels, and every chat with what to follow and its files */
export const InboxFollowing: React.FC<{ state: HolloAppState; onOpenChat?: () => void; files?: FilesControl; onOpenSettings?: () => void }> = (props) => <MessagesPage {...props} part="follow" />;

const MessagesPage: React.FC<{ state: HolloAppState; onOpenChat?: () => void; onOpenFollowing?: () => void; onOpenSettings?: () => void; files?: FilesControl; part: 'connect' | 'follow' }> = ({ state, onOpenChat, onOpenFollowing, onOpenSettings, files, part }) => {
  const name = assistantNameOf(state);
  const bridge = window.hollo;
  const remote = Boolean((window as Window & { __ORION_REMOTE__?: boolean }).__ORION_REMOTE__);
  const [saved, setSaved] = useState<{ previous: PrivacySettings; value: PrivacySettings } | null>(null);
  const p = saved?.previous === state.privacy ? saved.value : state.privacy;
  const wa = state.inbox.whatsapp;
  const appName = state.hostAppName || 'Hollo';
  const tg = state.inbox.telegram || { status: 'off', detail: '', checkedAt: 0 };
  const tgSignedIn = Boolean(tg.account) || tg.status === 'ok';
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<SaveNotice | null>(null);
  const [settingsMessage, setSettingsMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const modeSaving = useRef(false);

  const setMode = async (chat: PrivateChatInfo, mode: Mode) => {
    if (modeSaving.current) return;
    modeSaving.current = true;
    setNotice({ chatId: chat.id, status: 'saving', text: 'Saving…' });
    try {
      if (!bridge?.setPrivateChatMode) throw new Error('Restart Hollo on the computer to apply this update, then reopen this page.');
      const result = await bridge.setPrivateChatMode(chat.id, mode);
      if (!result.ok || !result.privacy) throw new Error(result.summary);
      setSaved({ previous: state.privacy, value: result.privacy });
      setNotice({
        chatId: chat.id,
        status: 'saved',
        text: 'Saved',
      });
    } catch (error) {
      const text = error instanceof Error ? error.message : 'Could not save this choice.';
      setNotice({ chatId: chat.id, status: 'error', text: /Unknown method/.test(text) ? 'Restart Hollo on the computer, then reopen this page.' : text });
    } finally {
      modeSaving.current = false;
    }
  };

  const saveSettings = async (update: () => Promise<PrivacySettings>) => {
    setSettingsMessage(null);
    try {
      const value = await update();
      setSaved({ previous: state.privacy, value });
      setSettingsMessage({ ok: true, text: 'Settings saved.' });
    } catch (error) {
      setSettingsMessage({ ok: false, text: error instanceof Error ? error.message : 'Could not save these settings.' });
    }
  };
  const updateSource = (patch: Partial<PrivacySettings>) => {
    if (bridge && !remote) void saveSettings(() => bridge.updatePrivacy(patch));
  };
  const updatePreferences = (patch: Partial<MessagePreferences>) => {
    if (bridge) void saveSettings(() => bridge.updateMessagePreferences(patch));
  };
  const scan = async () => {
    setBusy(true);
    setSettingsMessage(null);
    try {
      await bridge?.inboxScan();
    } catch (error) {
      setSettingsMessage({ ok: false, text: error instanceof Error ? error.message : 'Could not check messages.' });
    } finally {
      setBusy(false);
    }
  };
  const chats = (state.inbox.chats || []).map((c) => ({ ...c, source: (c.source || 'whatsapp') as SourceId }));
  const apps: Array<{ id: SourceId; on: boolean; st: { tone: Tone; label: string }; count: number }> = [
    { id: 'whatsapp', on: p.whatsappEnabled, st: STATUS[(p.whatsappEnabled ? wa.status : 'off') as SourceStatus] || STATUS.off, count: chats.filter((c) => c.source === 'whatsapp').length },
    { id: 'telegram', on: p.telegramEnabled, st: STATUS[(p.telegramEnabled ? tg.status : tgSignedIn ? 'off' : 'needs_login') as SourceStatus] || STATUS.off, count: chats.filter((c) => c.source === 'telegram').length },
  ];
  const [app, setApp] = useState<SourceId>(() => (p.whatsappEnabled || !p.telegramEnabled ? 'whatsapp' : 'telegram'));
  const appChats = chats.filter((c) => c.source === app);
  const connected = app === 'whatsapp' ? p.whatsappEnabled && wa.status === 'ok' : p.telegramEnabled && tg.status === 'ok';
  const anyOn = p.whatsappEnabled || p.telegramEnabled;
  const count = (m: FollowMode) => {
    const ids = m === 'reply' ? p.importantChats : m === 'dates' ? p.watchedGroups : p.pickChannels;
    return chats.filter((c) => ids.includes(c.id)).length;
  };
  const connectedApps = apps.filter((a) => (a.id === 'whatsapp' ? p.whatsappEnabled && wa.status === 'ok' : p.telegramEnabled && tg.status === 'ok'));
  const lastChecked = Math.max(wa.checkedAt || 0, tg.checkedAt || 0);

  if (part === 'follow') {
    return (
      <div className="s2-stack s2-inbox-follow">
        {!anyOn && (
          <Panel title="Messages are off" description={`Turn on WhatsApp or Telegram in Settings → Messages, then choose here what ${name} follows.`}>
            {onOpenSettings && <Button size="sm" variant="primary" onClick={onOpenSettings}>Open Settings → Messages</Button>}
          </Panel>
        )}
        {(connected || connectedApps.length > 0) && (
          <Panel
            className="s2-chat-panel"
            title="Your chats"
            description={files ? `What ${name} follows in each chat, and what happens to the photos and documents it sends.` : undefined}
            aside={
              <>
                <Segmented
                  label="Messaging app"
                  value={app}
                  onChange={setApp}
                  options={apps.map(({ id, st }) => {
                    const Icon = SOURCE_ICON[id];
                    return {
                      id,
                      title: st.label,
                      label: <><span className="s2-chat-source-icon" data-source={id}><Icon size={16} aria-hidden="true" /></span>{SOURCE_STYLE[id].label}</>,
                    };
                  })}
                />
                <Button size="sm" icon={<RefreshCw {...ICs} />} onClick={() => void scan()} disabled={busy} title={`Checks every 5 minutes${lastChecked ? ` · last ${ago(lastChecked)} ago` : ''}`}>
                  {busy ? 'Checking…' : 'Check now'}
                </Button>
              </>
            }
          >
            {connected ? (
              <>
                <div className="s2-chat-guide">
                  <div>
                    <strong>Or tell {name} in Chat</strong>
                    <p>Try “Follow the {app === 'whatsapp' ? 'group' : 'channel'} ‹name› on {SOURCE_STYLE[app].label} for {app === 'whatsapp' ? 'dates and tasks' : 'deals and news'}.” Confirm when {name} shows the match.</p>
                  </div>
                  {onOpenChat && <Button size="sm" onClick={onOpenChat} icon={<MessageCircle {...ICs} />}>Open Chat</Button>}
                </div>
                <ChatList key={app} chats={appChats} p={p} source={app} notice={notice} setMode={(chat, mode) => void setMode(chat, mode)} files={files} />
              </>
            ) : (
              <p className="s2-small s2-muted py-3">
                {remote
                  ? `Connect ${SOURCE_STYLE[app].label} in Settings → Messages on the computer to choose its chats here.`
                  : `Turn on ${SOURCE_STYLE[app].label} in Settings → Messages to choose its chats.`}
              </p>
            )}
          </Panel>
        )}

        {anyOn && (
          <Panel id="reply-reminders" title="Reply reminders" description={`${name} reminds you only about people you pick. ${MODES.reply.desc}`}>
            <Rows>
              {apps.filter((a) => a.on).map(({ id }) => {
                const Icon = SOURCE_ICON[id];
                const mode = replyModeOf(p, id);
                const chosenHere = chats.filter((c) => c.source === id && p.importantChats.includes(c.id)).length;
                return (
                  <Row key={id} icon={<Icon {...IC} />} title={SOURCE_STYLE[id].label}
                    hint={mode === 'everyone' ? 'Everyone you talk to one-to-one, except chats you turned Off.' : chosenHere ? `Only the ${chosenHere} ${chosenHere === 1 ? 'person' : 'people'} you chose.` : 'Nobody chosen yet, so no reminders here. Pick people above with “Remind me to reply”.'}>
                    <Segmented
                      label={`Reply reminders in ${SOURCE_STYLE[id].label}`}
                      value={mode}
                      onChange={(v) => updatePreferences({ replyReminders: { [id]: v } })}
                      options={[{ id: 'chosen', label: 'Only chosen' }, { id: 'everyone', label: 'Everyone' }]}
                    />
                  </Row>
                );
              })}
              <Row icon={<Clock {...IC} />} title="Remind me to reply after" hint={`How long someone waits before ${name} tells you.`}>
                <select className="s2-select" aria-label="Remind me to reply after" value={String(p.replyNudgeHours)} onChange={(e) => updatePreferences({ replyNudgeHours: Number(e.target.value) })}>
                  {[1, 2, 3, 4, 6, 12, 24].map((h) => (
                    <option key={h} value={h}>
                      {h === 1 ? '1 hour' : `${h} hours`}
                    </option>
                  ))}
                </select>
              </Row>
              <Row icon={<Pause {...IC} />} title="Pause reply reminders" hint="Stops all reply reminders until you turn this off. Groups and channels keep working.">
                <Toggle checked={Boolean(p.replyPaused)} onChange={(v) => updatePreferences({ replyPaused: v })} label="Pause reply reminders" />
              </Row>
            </Rows>
          </Panel>
        )}

        {anyOn && (
          <Panel title="Deals & news" description={`${MODES.deals.desc} ${count('deals')} chat${count('deals') === 1 ? '' : 's'} followed for deals.`}>
            <Rows>
              <Row
                wide
                icon={<Sparkles {...IC} />}
                tone="sand"
                title="What are you looking for?"
                hint={`Empty = your profile interests${state.profile.interests ? ` (${state.profile.interests})` : ''}.`}
              >
                <div style={{ flex: '1 1 260px', maxWidth: 420 }}>
                  <InterestsField value={p.pickInterests} onSave={(v) => updatePreferences({ pickInterests: v })} />
                </div>
              </Row>
            </Rows>
          </Panel>
        )}
        {settingsMessage && (
          <p className="s2-chat-save" role={settingsMessage.ok ? 'status' : 'alert'} data-status={settingsMessage.ok ? 'saved' : 'error'}>
            {settingsMessage.text}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="s2-stack">
      {/* ---------- 1. Sources ---------- */}
      <Panel title="Sources" aside={<Chip tone="sage">Read on this computer</Chip>}
        description={remote ? 'Manage app access and Telegram sign-in in Messages privacy on the computer.' : undefined}>
        <Rows>
          <Row
            className="s2-stack-sm"
            icon={<SOURCE_ICON.whatsapp {...IC} />}
            tone="sage"
            title="WhatsApp"
            hint={`${wa.detail || 'Uses the WhatsApp app on this computer. No new linked device.'}${p.whatsappEnabled && wa.checkedAt ? ` · ${checkedText(wa.checkedAt)}` : ''}`}
            below={
              !remote && p.whatsappEnabled && wa.status === 'needs_access' ? (
                <Note tone="sand">
                  <ol>
                    <li>
                      Click <b>Open Full Disk Access</b>. It opens the settings list and a Finder window with <b>{appName}</b> selected.
                      {appName !== 'Hollo' ? <> {appName} is Hollo running from source.</> : null} Don’t turn on the switch for WhatsApp itself; that doesn’t help.
                    </li>
                    <li>
                      If <b>{appName}</b> isn’t in the list yet, drag it from Finder into the list (or click <b>+</b> and pick it). Make sure its switch is on.
                      {appName === 'Hollo' ? <> An older <b>Electron</b> entry is from a previous version and doesn’t count.</> : null}
                    </li>
                    <li>
                      When macOS asks, choose <b>Quit &amp; Reopen</b> (or restart Hollo). macOS only applies the permission after a restart.
                    </li>
                  </ol>
                  <div className="s2-actions">
                    <Button size="sm" variant="primary" icon={<Lock {...ICs} />} onClick={() => void window.hollo?.openFullDiskAccess?.()}>
                      Open Full Disk Access
                    </Button>
                    <Button size="sm" icon={<RefreshCw {...ICs} />} onClick={() => void scan()} disabled={busy}>
                      Check again
                    </Button>
                  </div>
                </Note>
              ) : undefined
            }
          >
            <Chip tone={toneChip(apps[0].st.tone)} title={wa.detail}>
              {apps[0].st.label}
              {p.whatsappEnabled && apps[0].count ? ` · ${apps[0].count} chats` : ''}
            </Chip>
            {!remote && (state.hostPlatform === 'darwin' || p.whatsappEnabled) && <Toggle checked={p.whatsappEnabled} onChange={(v) => updateSource({ whatsappEnabled: v })} label="Read WhatsApp on this computer" />}
          </Row>
          <Row
            className="s2-stack-sm"
            icon={<SOURCE_ICON.telegram {...IC} />}
            tone="lilac"
            title={`Telegram${tg.account ? ` · ${tg.account}` : ''}`}
            hint={`${tg.detail || (tgSignedIn ? 'Your own account, signed in on this computer.' : `Sign in with your own account to let ${name} read selected groups and channels.`)}${p.telegramEnabled && tg.checkedAt ? ` · ${checkedText(tg.checkedAt)}` : ''}`}
            below={!remote && !tgSignedIn ? <TelegramLogin /> : undefined}
          >
            <Chip tone={toneChip(apps[1].st.tone)} title={tg.detail}>
              {apps[1].st.label}
              {p.telegramEnabled && apps[1].count ? ` · ${apps[1].count} chats` : ''}
            </Chip>
            {!remote && tgSignedIn && (
              <>
                <button type="button" className="s2-icon-btn" title={`Sign ${name} out of Telegram`} aria-label={`Sign ${name} out of Telegram`} onClick={() => void window.hollo?.telegramSignOut()}>
                  <LogOut strokeWidth={1.7} />
                </button>
                <Toggle checked={p.telegramEnabled} onChange={(v) => updateSource({ telegramEnabled: v })} label="Read Telegram" />
              </>
            )}
          </Row>
          <Row
            className="s2-stack-sm"
            icon={<Mail {...IC} />}
            tone="sand"
            title="Email · smart inbox"
            hint={`${name} reads your newest mail (Mail or Outlook on this computer, Gmail if connected) and shows only what waits for your reply or is important. Newsletters, deals and codes are skipped. Sorted by a local model.`}
            below={p.mailInbox ? (
              <Field label="People whose mail always matters" hint="Names or addresses, separated by commas. A question from them always counts as waiting for your reply.">
                <TextInput
                  key={(p.mailVips || []).join(',')}
                  className="s2-input"
                  defaultValue={(p.mailVips || []).join(', ')}
                  placeholder="Dana, boss@work.com"
                  onBlur={(e) => {
                    const vips = e.target.value.split(/[,;\n]/).map((v) => v.trim()).filter(Boolean).slice(0, 40);
                    if (vips.join(',') !== (p.mailVips || []).join(',')) updateSource({ mailVips: vips });
                  }}
                />
              </Field>
            ) : undefined}
          >
            {!remote && <Toggle checked={Boolean(p.mailInbox)} onChange={(v) => updateSource({ mailInbox: v })} label="Smart inbox for email" />}
          </Row>
          <Row icon={<Facebook {...IC} />} title="Facebook Messenger" hint={`Not supported: Messenger keeps no readable copy on this computer, so ${name} can’t read it.`}>
            <Chip tone="plain">Not supported</Chip>
          </Row>
        </Rows>
      </Panel>

      {/* ---------- 2. What to follow: in Inbox ---------- */}
      {anyOn && (
        <Panel title="What to follow" description={`Reply reminders, groups, channels and files are chosen chat by chat in Inbox → Following. ${count('reply')} ${count('reply') === 1 ? 'person' : 'people'}, ${count('dates')} group${count('dates') === 1 ? '' : 's'} and ${count('deals')} for deals now.`}>
          {onOpenFollowing && <Button size="sm" variant="primary" onClick={onOpenFollowing}>Open Inbox → Following</Button>}
        </Panel>
      )}

      {/* ---------- 5. Notifications & quiet hours ---------- */}
      {anyOn && (
        <Panel title="Notifications & quiet hours" description="Apply to both apps.">
          <Rows>
            <Row icon={<BellRing {...IC} />} title="Also notify me on this computer" hint="Shows who is waiting or what came up — never the message itself.">
              <Toggle checked={p.notify} onChange={(v) => updatePreferences({ notify: v })} label="Also notify me on this computer" />
            </Row>
            <Row icon={<Moon {...IC} />} title="Quiet hours" hint="No notifications between these times.">
              <input className="s2-input" type="time" aria-label="Quiet from" value={p.quietFrom} onChange={(e) => updatePreferences({ quietFrom: e.target.value })} />
              <span className="s2-small s2-muted">to</span>
              <input className="s2-input" type="time" aria-label="Quiet until" value={p.quietTo} onChange={(e) => updatePreferences({ quietTo: e.target.value })} />
            </Row>
          </Rows>
        </Panel>
      )}

      {/* ---------- 6. What stays on this computer ---------- */}
      <Panel title="What stays on this computer">
        <Rows>
          <Row icon={<Lock {...IC} />} tone="sage" title="Read here, read-only" hint={`${name} reads WhatsApp and Telegram on this computer. It can’t send, delete or mark anything as read.`} />
          <Row icon={<Lock {...IC} />} tone="sage" title="Local models only" hint="Only your local models see the messages, never a cloud model. Answers about them are read aloud with the computer’s own voice." />
          <Row icon={<Ban {...IC} />} title="Chats you turn Off" hint={`Never read: no reminders, no scans, and ${name} won’t use them to answer questions.${(p.offChats || []).length ? ` ${(p.offChats || []).length} off now.` : ''}`} />
          <Row icon={<ExternalLink {...IC} />} title="Where results show up" hint="In Inbox: who is waiting, dates from your groups, picks from your channels, and files from your chats." />
        </Rows>
      </Panel>
      {settingsMessage && (
        <p className="s2-chat-save" role={settingsMessage.ok ? 'status' : 'alert'} data-status={settingsMessage.ok ? 'saved' : 'error'}>
          {settingsMessage.text}
        </p>
      )}
    </div>
  );
};
