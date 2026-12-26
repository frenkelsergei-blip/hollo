/**
 * Skills you give Hollo by talking to it, not by ticking boxes in Settings:
 * "start following Real Madrid", "add NVDA to my stocks", "follow the parents' WhatsApp group".
 *
 * Profile changes run right away (they only change what Hollo shows you).
 * Following a chat always waits for your OK on a card that shows exactly which chat matched.
 * Chat names are matched here, on this computer. They are never sent to a model to resolve.
 */
import { pruneUnchosen } from './replyRules';
import { MessagePreferences, HolloAppState, PrivacySettings, PrivateChatInfo, PrivateChatMode, UserProfile } from '../types';
import { getStore } from '../store';
import { clearWidgetCache, getWidgetData } from './widgetData';
import { invalidateRecommendations } from './recommendations';
import { scanPrivateInbox } from '../private/inbox';
import type { ChatTrackingIntent } from './chatTrackingIntent';
import { resolveKnownTeam, sportsSearchCandidates, type TeamTrackingIntent } from './teamIntent';

type Params = Record<string, unknown>;
export interface SkillResult {
  ok: boolean;
  summary: string;
  data?: unknown;
}

let onChanged: () => void = () => undefined;
/** main.ts passes broadcastState so every window sees the change at once. */
export function setSkillsBroadcaster(fn: () => void): void {
  onChanged = fn;
}

let onProfileChanged: (patch: Partial<UserProfile>) => void = () => undefined;
/** Lets the brain keep its "About me" page in step with the profile. */
export function setProfileChangeHook(fn: (patch: Partial<UserProfile>) => void): void {
  onProfileChanged = fn;
}

/** The one place profile changes happen: Settings and chat both come through here. */
export function applyProfilePatch(patch: Partial<UserProfile>): UserProfile {
  const cleanPatch: Partial<UserProfile> = { ...patch };
  if ('avatar' in cleanPatch) {
    const raw = typeof cleanPatch.avatar === 'string' ? cleanPatch.avatar.trim() : '';
    if (!raw) cleanPatch.avatar = '';
    else if (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(raw) && raw.length <= 320_000) cleanPatch.avatar = raw;
    else delete cleanPatch.avatar;
  }
  getStore().updateState((d) => {
    d.profile = { ...d.profile, ...cleanPatch };
  });
  // Cards and "For you" follow the new teams/interests/stocks right away, not hours later
  if (['teams', 'interests', 'stocks', 'city', 'newsEdition'].some((k) => k in patch)) {
    clearWidgetCache();
    if (['teams', 'interests'].some((k) => k in patch)) invalidateRecommendations();
  }
  try {
    if (Object.keys(patch).some((key) => key !== 'discover')) onProfileChanged(patch);
  } catch {
    // the brain catches up on its next tending
  }
  onChanged();
  return getStore().getState().profile;
}

/** The one place private-source settings change: Settings and chat both come through here. */
export function applyPrivacyPatch(patch: Partial<PrivacySettings>): PrivacySettings {
  getStore().updateState((d) => {
    const before = d.privacy;
    d.privacy = { ...before, ...patch };
    // Each mode has its own lookback. A cursor from another mode could skip recent posts.
    for (const [oldIds, newIds] of [[before.watchedGroups, d.privacy.watchedGroups], [before.pickChannels, d.privacy.pickChannels]]) {
      for (const id of newIds) {
        if (!oldIds.includes(id)) delete d.inbox.groupCursor[id];
      }
    }
    // Someone you stopped choosing (or an app back on Only chosen): their reminders go now
    d.inbox.items = pruneUnchosen(d.inbox.items, d.privacy);
  });
  onChanged();
  // Re-read when what Hollo reads changed (not for wording/notification tweaks)
  if (['whatsappEnabled', 'telegramEnabled', 'watchedGroups', 'pickChannels', 'importantChats'].some((k) => k in (patch || {}))) {
    void scanPrivateInbox({ notify: false }).then(() => onChanged()).catch((error) => {
      console.warn('[Hollo] Inbox check after settings change failed:', error instanceof Error ? error.message : String(error));
    });
  }
  return getStore().getState().privacy;
}

// ---------------------------------------------------------------- profile

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[֑-ׇ]/g, '') // Hebrew vowel marks
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

async function lookupTeam(name: string): Promise<{ name: string } | null> {
  for (const cand of sportsSearchCandidates(name)) {
    try {
      const res = await fetch(`https://www.thesportsdb.com/api/v1/json/123/searchteams.php?t=${encodeURIComponent(cand)}`, { signal: AbortSignal.timeout(7000) });
      if (!res.ok) continue;
      const j = (await res.json()) as { teams?: Array<{ strTeam?: string; strSport?: string }> | null };
      const list = j.teams || [];
      if (!list.length) continue;
      const exact = list.find((team) => team.strTeam && norm(team.strTeam) === norm(cand));
      if (exact?.strTeam) return { name: exact.strTeam };
    } catch {
      // try next candidate
    }
  }
  return null;
}

async function followTeam(p: Params): Promise<SkillResult> {
  const asked = String(p.team || p.name || '').trim();
  const known = resolveKnownTeam(asked);
  const he = String(p.nameHe || known?.nameHe || '').trim() || undefined;
  const queryName = known?.name || asked;
  if (!queryName) return { ok: false, summary: 'Which team?' };
  const findFollowed = (name: string) => (getStore().getState().profile.teams || []).find(
    (team) => norm(team.name) === norm(name) || (team.nameHe && norm(team.nameHe) === norm(name)),
  );
  const existing = findFollowed(queryName) || (he ? findFollowed(he) : undefined);
  if (existing) return { ok: true, summary: `Already following ${existing.name}` };
  const found = known || await lookupTeam(queryName);
  if (!found) return { ok: false, summary: `Could not verify which sports team “${asked}” is. Provide its full name or league.` };
  const matched = findFollowed(found.name);
  if (matched) return { ok: true, summary: `Already following ${matched.name}` };
  const teams = getStore().getState().profile.teams || [];
  applyProfilePatch({ teams: [...teams, { name: found.name, ...(he ? { nameHe: he } : {}) }] });
  return { ok: true, summary: `Now following ${found.name}. Appearances depend on available fixtures and headlines.` };
}

function unfollowTeam(p: Params): SkillResult {
  const rawAsked = String(p.team || p.name || '').trim();
  const known = resolveKnownTeam(rawAsked);
  const needles = [norm(rawAsked), known ? norm(known.name) : '', known?.nameHe ? norm(known.nameHe) : ''].filter(Boolean);
  const teams = getStore().getState().profile.teams || [];
  const matches = (t: { name: string; nameHe?: string }) => {
    const tn = norm(t.name);
    const th = t.nameHe ? norm(t.nameHe) : '';
    return needles.some((q) => tn === q || tn.includes(q) || (th && (th === q || th.includes(q))));
  };
  const left = teams.filter((t) => !matches(t));
  if (needles.length === 0 || left.length === teams.length) return { ok: false, summary: `You’re not following “${rawAsked}”` };
  applyProfilePatch({ teams: left });
  return { ok: true, summary: `Stopped following ${teams.filter((t) => !left.includes(t)).map((t) => t.name).join(', ')}` };
}

/** Handle direct follow/unfollow/list sports team requests right from chat. */
export async function answerTeamTracking(intent: TeamTrackingIntent, hebrew: boolean): Promise<{ content: string; action: string; ok: boolean; summary: string }> {
  if (intent.action === 'clarify') {
    const content = hebrew ? 'מה שם הקבוצה, והאם זו קבוצת ספורט או קבוצה בוואטסאפ או בטלגרם?'
      : 'What is the group’s name? Is it a sports team, a WhatsApp group, or a Telegram group?';
    return { content, action: 'clarify_group', ok: true, summary: content };
  }
  if (intent.action === 'list') {
    const teams = getStore().getState().profile.teams || [];
    if (teams.length === 0) {
      const content = hebrew
        ? 'עדיין אין קבוצות במעקב. פשוט תגיד לי למשל ״תעקוב אחרי ריאל מדריד״ או ״תעקוב אחרי מכבי חיפה״ ואני אוסיף אותן מיד.'
        : 'You’re not following any teams yet. Just say “follow Real Madrid” or “follow Arsenal” and I’ll add them right away.';
      return { content, action: 'list_teams', ok: true, summary: '0 teams followed' };
    }
    const list = teams.map((t) => `- ${t.name}${t.nameHe ? ` (${t.nameHe})` : ''}`).join('\n');
    const content = hebrew
      ? `הקבוצות שאתה עוקב אחריהן כרגע:\n${list}\n\nאפשר לבקש ממני בכל רגע ״תעקוב אחרי…״ או ״תפסיק לעקוב אחרי…״.`
      : `Teams you’re following right now:\n${list}\n\nJust tell me anytime to follow or unfollow a team.`;
    return { content, action: 'list_teams', ok: true, summary: `${teams.length} teams followed` };
  }

  if (intent.action === 'unfollow') {
    const res = unfollowTeam({ team: intent.team });
    const content = hebrew
      ? res.ok
        ? `הסרתי את ${intent.nameHe || intent.team} מהקבוצות שאתה עוקב אחריהן.`
        : `לא מצאתי את ״${intent.nameHe || intent.team}״ ברשימת הקבוצות שלך.`
      : res.summary;
    return { content, action: 'unfollow_team', ok: res.ok, summary: res.summary };
  }

  const res = await followTeam({ team: intent.team, nameHe: intent.nameHe });
  const display = hebrew && intent.nameHe ? intent.nameHe : intent.team;
  const content = hebrew
    ? !res.ok ? `לא הצלחתי לזהות את קבוצת הספורט ״${display}״. שלח את השם המלא שלה או את הליגה.`
      : res.summary.startsWith('Already following')
        ? `${display} כבר ברשימת הקבוצות שלך.`
        : `הוספתי את ${display} לקבוצות במעקב בפרופיל. משחקים וחדשות יופיעו בדשבורד כשיש נתונים זמינים.`
    : res.summary;
  return { content, action: 'follow_team', ok: res.ok, summary: res.summary };
}

const splitTopics = (s: string) =>
  s
    .split(/[,،\n]/)
    .map((x) => x.trim())
    .filter(Boolean);

function addInterest(p: Params): SkillResult {
  const topics = Array.isArray(p.topics) ? p.topics.map(String) : splitTopics(String(p.topic || p.interest || ''));
  if (topics.length === 0) return { ok: false, summary: 'Which topic?' };
  const now = splitTopics(getStore().getState().profile.interests || '');
  const added = topics.filter((t) => !now.some((x) => norm(x) === norm(t)));
  if (added.length === 0) return { ok: true, summary: `Already in your interests: ${topics.join(', ')}` };
  applyProfilePatch({ interests: [...now, ...added].join(', ') });
  return { ok: true, summary: `Added to your interests: ${added.join(', ')}` };
}

function removeInterest(p: Params): SkillResult {
  const asked = norm(String(p.topic || p.interest || ''));
  const now = splitTopics(getStore().getState().profile.interests || '');
  const left = now.filter((x) => !norm(x).includes(asked));
  if (!asked || left.length === now.length) return { ok: false, summary: `“${String(p.topic || '')}” isn’t in your interests` };
  applyProfilePatch({ interests: left.join(', ') });
  return { ok: true, summary: `Removed from your interests: ${now.filter((x) => !left.includes(x)).join(', ')}` };
}

async function followStock(p: Params): Promise<SkillResult> {
  const asked = String(p.symbol || p.stock || p.name || '').trim();
  if (!asked) return { ok: false, summary: 'Which stock?' };
  const res = await getWidgetData('stock_search', { q: asked });
  const hits = (res.ok ? (res.data as Array<{ symbol: string; name: string; exchange: string }>) : []) || [];
  const hit = hits.find((h) => h.symbol.toUpperCase() === asked.toUpperCase()) || hits[0];
  if (!hit) return { ok: false, summary: `Couldn’t find a stock called “${asked}”` };
  const stocks = getStore().getState().profile.stocks || [];
  if (stocks.some((s) => s.toUpperCase() === hit.symbol.toUpperCase())) return { ok: true, summary: `Already following ${hit.name} (${hit.symbol})` };
  applyProfilePatch({ stocks: [...stocks, hit.symbol] });
  return { ok: true, summary: `Now following ${hit.name} (${hit.symbol}${hit.exchange ? `, ${hit.exchange}` : ''}) on your dashboard` };
}

function unfollowStock(p: Params): SkillResult {
  const asked = String(p.symbol || p.stock || p.name || '').trim().toUpperCase();
  const stocks = getStore().getState().profile.stocks || [];
  const left = stocks.filter((s) => s.toUpperCase() !== asked && s.toUpperCase().split('.')[0] !== asked);
  if (left.length === stocks.length) return { ok: false, summary: `You’re not following ${asked}` };
  applyProfilePatch({ stocks: left });
  return { ok: true, summary: `Stopped following ${asked}` };
}

// ---------------------------------------------------------------- messages

export type ChatMode = Exclude<PrivateChatMode, 'off' | 'never'>;
const MODE_LIST: Record<ChatMode, 'importantChats' | 'watchedGroups' | 'pickChannels'> = { reply: 'importantChats', dates: 'watchedGroups', deals: 'pickChannels' };
export const MODE_LABEL: Record<ChatMode, string> = { reply: 'Reply reminders', dates: 'Dates & tasks', deals: 'Deals & news' };
const SOURCE_LABEL = { whatsapp: 'WhatsApp', telegram: 'Telegram' } as const;
const sourceEnabled = (p: PrivacySettings, source: PrivateChatInfo['source']) =>
  source === 'telegram' ? p.telegramEnabled : p.whatsappEnabled;

const kindOf = (c: PrivateChatInfo) => (c.isChannel ? 'channel' : c.isGroup ? 'group' : 'person');
const allowedModes = (c: PrivateChatInfo): ChatMode[] => (c.isChannel ? ['deals'] : c.isGroup ? ['dates', 'deals'] : ['reply']);

function score(name: string, query: string): number {
  const n = norm(name);
  const q = norm(query);
  if (!n || !q) return 0;
  if (n === q) return 100;
  if (n.includes(q)) return 85 - Math.min(20, n.length - q.length);
  if (q.includes(n) && n.length >= 3) return 70;
  const qt = q.split(' ').filter((w) => w.length > 1);
  const nt = new Set(n.split(' '));
  const hit = qt.filter((w) => nt.has(w) || [...nt].some((x) => x.startsWith(w) || w.startsWith(x))).length;
  return qt.length ? Math.round((hit / qt.length) * 60) : 0;
}

/** Find the chat the user means, on this computer. Best match first. */
export function matchChats(state: HolloAppState, query: string, opts: { app?: string; kind?: string } = {}): PrivateChatInfo[] {
  const app = /tele/i.test(opts.app || '') ? 'telegram' : /wh?ats/i.test(opts.app || '') ? 'whatsapp' : undefined;
  const kind = /channel|ערוץ/i.test(opts.kind || '') ? 'channel' : /group|קבוצ/i.test(opts.kind || '') ? 'group' : /person|contact|איש/i.test(opts.kind || '') ? 'person' : undefined;
  return (state.inbox.chats || [])
    .filter((c) => (!app || (c.source || 'whatsapp') === app) && (!kind || kindOf(c) === kind || (kind === 'group' && c.isChannel)))
    .map((c) => ({ c, s: score(c.name, query) }))
    .filter((x) => x.s >= 40)
    .sort((a, b) => b.s - a.s || b.c.lastAt - a.c.lastAt)
    .map((x) => x.c);
}

function pickMode(c: PrivateChatInfo, asked: unknown): ChatMode {
  const m = String(asked || '').toLowerCase();
  const want: ChatMode | undefined = /reply|answer|תשוב/.test(m) ? 'reply' : /deal|news|pick|מבצע|חדשות/.test(m) ? 'deals' : /date|task|event|תאריך|משימ|אירוע/.test(m) ? 'dates' : undefined;
  const ok = allowedModes(c);
  return want && ok.includes(want) ? want : ok[0];
}

/**
 * Before the confirmation card is shown: resolve which chat the user meant, so the card shows the
 * real chat and approving it follows exactly that one. Returns an error when nothing matches.
 */
export function prepareFollowChat(state: HolloAppState, params: Params): { ok: true; label: string; preview: string } | { ok: false; error: string } {
  const query = String(params.chat || params.name || '').trim();
  if (!state.privacy.whatsappEnabled && !state.privacy.telegramEnabled) {
    return { ok: false, error: 'WhatsApp and Telegram aren’t connected yet. Open Settings → Messages to connect one, then ask me again.' };
  }
  if (!query) return { ok: false, error: 'Which chat should I follow?' };
  const matches = matchChats(state, query, { app: String(params.app || ''), kind: String(params.kind || '') })
    .filter((chat) => sourceEnabled(state.privacy, chat.source || 'whatsapp'));
  if (matches.length === 0) return { ok: false, error: `I couldn’t find a chat called “${query}” in ${[state.privacy.whatsappEnabled && 'WhatsApp', state.privacy.telegramEnabled && 'Telegram'].filter(Boolean).join(' or ')}.` };
  const c = matches[0];
  const mode = pickMode(c, params.mode);
  params.chatId = c.id;
  params.mode = mode;
  const others = matches.slice(1, 4).map((x) => `${x.name} (${SOURCE_LABEL[x.source || 'whatsapp']})`);
  return {
    ok: true,
    label: `Follow ${kindOf(c)} “${c.name}” on ${SOURCE_LABEL[c.source || 'whatsapp']}`,
    preview: [
      `Chat: ${c.name} — ${SOURCE_LABEL[c.source || 'whatsapp']} ${kindOf(c)}`,
      `What Hollo will do: ${MODE_LABEL[mode]}${mode === 'dates' ? ' — spot dates, events and requests' : mode === 'deals' ? ' — pick posts that match your interests' : ' — remind you when they wait for an answer'}`,
      'Read on this computer by your local model only.',
      others.length ? `Not this one? Other matches: ${others.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
  };
}

/** Apply a mode to an exact chat already discovered on the computer. No remote source setup is allowed here. */
export function setPrivateChatMode(chatId: unknown, mode: unknown): SkillResult & { privacy?: PrivacySettings } {
  const state = getStore().getState();
  const chat = typeof chatId === 'string' ? state.inbox.chats.find((item) => item.id === chatId) : undefined;
  if (!chat) return { ok: false, summary: 'This chat is no longer available. Check your messages again and retry.' };
  if (mode !== 'off' && mode !== 'never' && !allowedModes(chat).some((allowed) => allowed === mode)) {
    return { ok: false, summary: 'That mode is not available for this chat.' };
  }

  const source = chat.source || 'whatsapp';
  if (mode !== 'off' && mode !== 'never' && !sourceEnabled(state.privacy, source)) {
    return { ok: false, summary: `Enable ${SOURCE_LABEL[source]} in Messages privacy on the computer first.` };
  }

  const patch: Partial<PrivacySettings> = {};
  let changed = false;
  for (const [choice, key] of Object.entries(MODE_LIST)) {
    const current = state.privacy[key];
    const wasSelected = current.includes(chat.id);
    const selected = mode === choice;
    if (wasSelected === selected) continue;
    patch[key] = selected ? [...current, chat.id] : current.filter((id) => id !== chat.id);
    changed = true;
  }
  // Off ('never') is the only mode that blocks reading; any other choice lifts it
  const off = state.privacy.offChats || [];
  if ((mode === 'never') !== off.includes(chat.id)) {
    patch.offChats = mode === 'never' ? [...off, chat.id] : off.filter((id) => id !== chat.id);
    changed = true;
  }

  const privacy = changed ? applyPrivacyPatch(patch) : state.privacy;
  const summary = mode === 'never'
    ? `“${chat.name}” is off: it won’t be read.`
    : mode === 'off'
    ? `Stopped following “${chat.name}”.`
    : `Following “${chat.name}” for ${MODE_LABEL[mode as ChatMode].toLowerCase()}. Results appear in Inbox.`;
  return { ok: true, summary, privacy };
}

/** Answer explicit tracking requests locally. A new follow always produces an approval card. */
export function answerChatTracking(state: HolloAppState, intent: ChatTrackingIntent, hebrew: boolean) {
  if (intent.action === 'list') {
    const lines: string[] = [];
    for (const chat of state.inbox.chats) {
      const source = chat.source || 'whatsapp';
      if ((intent.app && source !== intent.app) || (intent.kind && kindOf(chat) !== intent.kind) || !sourceEnabled(state.privacy, source)) continue;
      const mode = (Object.entries(MODE_LIST) as Array<[ChatMode, (typeof MODE_LIST)[ChatMode]]>).find(([, key]) => state.privacy[key].includes(chat.id))?.[0];
      if (mode) lines.push(`- ${chat.name} · ${SOURCE_LABEL[source]} · ${MODE_LABEL[mode]}`);
    }
    const content = lines.length
      ? [hebrew ? 'אלה הצ׳אטים שבחרת למעקב:' : 'Here are the chats you’ve chosen to follow:', ...lines].join('\n')
      : hebrew ? 'אין כרגע צ׳אטים שבחרת למעקב במקורות הפעילים.' : 'There are no explicitly followed chats in your connected apps.';
    return { content };
  }
  if (intent.action === 'unfollow') {
    const result = unfollowChat({ chat: intent.name, app: intent.app, kind: intent.kind });
    return { content: result.summary };
  }
  const params: Params = { chat: intent.name, app: intent.app, kind: intent.kind, mode: intent.mode };
  const prepared = prepareFollowChat(state, params);
  if (!prepared.ok) return { content: prepared.error };
  return {
    content: hebrew ? 'בדוק שהצ׳אט והמצב נכונים ואז אשר את המעקב.' : 'Check the chat and the mode below, then confirm to start following.',
    follow: { params, label: prepared.label, preview: prepared.preview },
  };
}

/** Paired phones may change notifications and interests for existing connections. */
export function updateMessagePreferences(input: unknown): PrivacySettings {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid message preferences.');
  const patch: Partial<MessagePreferences> = {};
  for (const [key, value] of Object.entries(input)) {
    switch (key) {
      case 'replyNudgeHours':
        if (typeof value !== 'number' || ![1, 2, 3, 4, 6, 12, 24].includes(value)) throw new Error('Choose a reminder delay from the list.');
        patch.replyNudgeHours = value;
        break;
      case 'pickInterests':
        if (typeof value !== 'string' || value.length > 2000) throw new Error('Keep your interests under 2,000 characters.');
        patch.pickInterests = value.trim();
        break;
      case 'notify':
        if (typeof value !== 'boolean') throw new Error('Invalid notification setting.');
        patch.notify = value;
        break;
      case 'quietFrom':
      case 'quietTo':
        if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new Error('Choose a valid time for quiet hours.');
        patch[key] = value;
        break;
      case 'replyPaused':
        if (typeof value !== 'boolean') throw new Error('Invalid pause setting.');
        patch.replyPaused = value;
        break;
      case 'mailInbox':
        if (typeof value !== 'boolean') throw new Error('Invalid mail inbox setting.');
        patch.mailInbox = value;
        break;
      case 'copyRemindersToTasks':
        if (typeof value !== 'boolean') throw new Error('Invalid reminder copy setting.');
        patch.copyRemindersToTasks = value;
        break;
      case 'hiddenSources':
        if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) throw new Error('Invalid inbox source filter.');
        patch.hiddenSources = [...new Set(value.map((v) => v.trim().toLowerCase()).filter(Boolean))];
        break;
      case 'replyReminders': {
        const v = value as Record<string, unknown>;
        if (!v || typeof v !== 'object' || Object.entries(v).some(([app, mode]) => !['whatsapp', 'telegram'].includes(app) || !['everyone', 'chosen'].includes(String(mode)))) {
          throw new Error('Invalid reply reminder choice.');
        }
        patch.replyReminders = { ...getStore().getState().privacy.replyReminders, ...(v as MessagePreferences['replyReminders']) };
        break;
      }
      default:
        throw new Error('That setting must be changed on the computer.');
    }
  }
  return applyPrivacyPatch(patch);
}

function followChat(p: Params): SkillResult {
  const state = getStore().getState();
  const chat = state.inbox.chats.find((item) => item.id === p.chatId);
  return chat ? setPrivateChatMode(chat.id, pickMode(chat, p.mode)) : { ok: false, summary: 'That chat isn’t on this computer anymore' };
}

function unfollowChat(p: Params): SkillResult {
  const state = getStore().getState();
  const followed = new Set([...state.privacy.importantChats, ...state.privacy.watchedGroups, ...state.privacy.pickChannels]);
  const query = String(p.chat || p.name || '');
  const chats = state.inbox.chats.filter((chat) => followed.has(chat.id) && (!p.kind || kindOf(chat) === p.kind));
  const matches = matchChats({ ...state, inbox: { ...state.inbox, chats } }, query, { app: String(p.app || '') });
  const exact = matches.filter((chat) => norm(chat.name) === norm(query));
  const choices = exact.length ? exact : matches;
  if (!choices.length) return { ok: false, summary: `You’re not following a chat called “${query}”` };
  if (choices.length > 1) return { ok: false, summary: `More than one followed chat matches “${query}”. Pick the chat in Messages privacy to turn it off.` };
  return setPrivateChatMode(choices[0].id, 'off');
}

// ---------------------------------------------------------------- dispatch

export const SKILL_CONNECTORS = ['profile', 'messages'];

export async function runSkill(connector: string, action: string, params: Params): Promise<SkillResult> {
  switch (`${connector}.${action}`) {
    case 'profile.follow_team':
      return followTeam(params);
    case 'profile.unfollow_team':
      return unfollowTeam(params);
    case 'profile.add_interest':
      return addInterest(params);
    case 'profile.remove_interest':
      return removeInterest(params);
    case 'profile.follow_stock':
      return followStock(params);
    case 'profile.unfollow_stock':
      return unfollowStock(params);
    case 'messages.follow_chat':
      return followChat(params);
    case 'messages.unfollow_chat':
      return unfollowChat(params);
    default:
      return { ok: false, summary: `Unknown skill ${connector}.${action}` };
  }
}

/** Catalog lines for the system prompt. */
export function skillInstructions(state: HolloAppState): string[] {
  const lines = [
    '- connector="profile", action="follow_team", params={"team":"Real Madrid","nameHe":"ריאל מדריד"} — Start following a sports team (English name; nameHe optional). Use when the user says "follow/track X", "תעקוב אחרי X".',
    '- connector="profile", action="unfollow_team", params={"team":"..."} — Stop following a team.',
    '- connector="profile", action="add_interest", params={"topic":"AI, cycling"} — Add topics the user cares about (news, suggestions, deal picks).',
    '- connector="profile", action="remove_interest", params={"topic":"..."} — Remove a topic.',
    '- connector="profile", action="follow_stock", params={"symbol":"NVDA"} — Follow a stock/ETF/crypto (symbol or company name).',
    '- connector="profile", action="unfollow_stock", params={"symbol":"NVDA"} — Stop following a stock.',
  ];
  if (state.privacy.whatsappEnabled || state.privacy.telegramEnabled) {
    lines.push(
      '- connector="messages", action="follow_chat", params={"chat":"<chat name as the user said it>","app":"whatsapp|telegram (optional)","mode":"reply|dates|deals"} — Start following a WhatsApp/Telegram chat: reply = remind me to answer a person; dates = find dates, events and requests in a group; deals = pick deals/news from a group or channel. The user confirms on a card that shows the exact chat matched.',
      '- connector="messages", action="unfollow_chat", params={"chat":"..."} — Stop following a chat.'
    );
  }
  lines.push('These profile/messages skills are how the user sets Hollo up — never tell them to go to Settings for teams, interests, stocks or chats; do it.');
  return lines;
}
