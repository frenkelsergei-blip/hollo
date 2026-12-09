/**
 * Your own Telegram account, read on this computer (Telegram's official MTProto API via GramJS).
 *
 * Sign-in happens once: you create a free "app" at my.telegram.org (API ID + hash), Hollo asks
 * Telegram to send you a login code, and you type the code (and your 2FA password, if you have one)
 * into Hollo. The password is passed straight to Telegram and never stored. The login session is
 * kept in Hollo's encrypted key store.
 *
 * Hollo only READS (chat list, unread counts, recent messages of chats you choose). It never sends,
 * marks as read, or changes anything. PRIVACY: everything returned here goes to local models only.
 */
import { Api, TelegramClient } from 'telegram';
import { StringSession } from 'telegram/sessions';
import { LogLevel } from 'telegram/extensions/Logger';
import { getStore } from '../store';
import { PrivateChatInfo } from '../types';
import { MessageSource, SourceMessage } from './source';

const CONFIG_ID = 'telegram_user';

interface TgConfig {
  apiId?: string;
  /** Names end in Secret/Token so the store encrypts them */
  apiHashSecret?: string;
  sessionToken?: string;
  phone?: string;
  account?: string;
}

function config(): TgConfig {
  return (getStore().getState().connectorConfigs[CONFIG_ID] || {}) as TgConfig;
}

function saveConfig(patch: Partial<TgConfig>): void {
  getStore().updateState((d) => {
    d.connectorConfigs[CONFIG_ID] = { ...(d.connectorConfigs[CONFIG_ID] || {}), ...patch };
  });
}

let client: TelegramClient | null = null;
let connecting: Promise<TelegramClient | null> | null = null;
/** Chats from the last listing, so messages can be read without another lookup */
const peers = new Map<string, { input: Api.TypeInputPeer; username?: string; rawId: string; isChannel: boolean; title: string }>();
let pendingLogin: { client: TelegramClient; phone: string; phoneCodeHash: string; apiId: number; apiHash: string } | null = null;

function makeClient(session: string, apiId: number, apiHash: string): TelegramClient {
  const c = new TelegramClient(new StringSession(session), apiId, apiHash, {
    connectionRetries: 3,
    deviceModel: 'Hollo on Mac',
    appVersion: '1.0',
  });
  c.setLogLevel(LogLevel.ERROR);
  return c;
}

/** Connected, signed-in client — or null when not signed in. */
async function getClient(): Promise<TelegramClient | null> {
  if (client?.connected) return client;
  if (connecting) return connecting;
  const cfg = config();
  if (!cfg.sessionToken || !cfg.apiId || !cfg.apiHashSecret) return null;
  connecting = (async () => {
    try {
      const c = makeClient(cfg.sessionToken!, Number(cfg.apiId), cfg.apiHashSecret!);
      await c.connect();
      if (!(await c.checkAuthorization())) {
        await c.disconnect().catch(() => undefined);
        return null;
      }
      client = c;
      return c;
    } finally {
      connecting = null;
    }
  })();
  return connecting;
}

// ---------- Sign-in (you type everything; Hollo only passes it to Telegram) ----------

export async function telegramSendCode(apiId: string, apiHash: string, phone: string): Promise<{ ok: boolean; detail: string }> {
  const id = Number(String(apiId).trim());
  const hash = String(apiHash).trim();
  const num = String(phone).replace(/[^\d+]/g, '');
  if (!id || !/^[0-9a-f]{32}$/i.test(hash)) return { ok: false, detail: 'Check the API ID (a number) and API hash (32 letters/digits) from my.telegram.org → API development tools.' };
  if (!/^\+\d{8,15}$/.test(num)) return { ok: false, detail: 'Phone number with country code, e.g. +972501234567' };
  try {
    await pendingLogin?.client.disconnect().catch(() => undefined);
    const c = makeClient('', id, hash);
    await c.connect();
    const { phoneCodeHash } = await c.sendCode({ apiId: id, apiHash: hash }, num);
    pendingLogin = { client: c, phone: num, phoneCodeHash, apiId: id, apiHash: hash };
    saveConfig({ apiId: String(id), apiHashSecret: hash, phone: num });
    return { ok: true, detail: 'Telegram sent you a login code — check the Telegram app.' };
  } catch (err) {
    return { ok: false, detail: friendlyError(err) };
  }
}

export async function telegramSignIn(code: string, password?: string): Promise<{ ok: boolean; needPassword?: boolean; detail: string }> {
  const p = pendingLogin;
  if (!p) return { ok: false, detail: 'Ask for a new code first.' };
  try {
    try {
      await p.client.invoke(new Api.auth.SignIn({ phoneNumber: p.phone, phoneCodeHash: p.phoneCodeHash, phoneCode: String(code).trim() }));
    } catch (err) {
      if (!/SESSION_PASSWORD_NEEDED/.test(String((err as { errorMessage?: string }).errorMessage || err))) throw err;
      if (!password) return { ok: false, needPassword: true, detail: 'Your account has a two-step password — enter it to finish.' };
      let failure: Error | null = null;
      await p.client.signInWithPassword(
        { apiId: p.apiId, apiHash: p.apiHash },
        {
          password: async () => password,
          onError: async (e) => {
            failure = e;
            return true; // stop, don't retry with the same password
          },
        }
      );
      if (failure) throw failure;
    }
    const me = (await p.client.getMe()) as Api.User;
    const account = me.username ? `@${me.username}` : [me.firstName, me.lastName].filter(Boolean).join(' ') || 'your account';
    saveConfig({ sessionToken: (p.client.session as StringSession).save(), account });
    await client?.disconnect().catch(() => undefined);
    client = p.client;
    pendingLogin = null;
    getStore().updateState((d) => {
      d.privacy.telegramEnabled = true;
    });
    return { ok: true, detail: `Signed in as ${account}` };
  } catch (err) {
    return { ok: false, detail: friendlyError(err) };
  }
}

export async function telegramSignOut(): Promise<void> {
  const c = await getClient().catch(() => null);
  if (c) {
    // Ends this login on Telegram's side too (shows under Settings → Devices until then)
    await c.invoke(new Api.auth.LogOut()).catch(() => undefined);
    await c.disconnect().catch(() => undefined);
  }
  client = null;
  peers.clear();
  saveConfig({ sessionToken: '', account: '' });
  getStore().updateState((d) => {
    d.privacy.telegramEnabled = false;
    const gone = new Set(d.inbox.chats.filter((c) => c.source === 'telegram').map((c) => c.id));
    d.inbox.chats = d.inbox.chats.filter((c) => c.source !== 'telegram');
    // Left behind, these ids kept "chosen people" narrowed to Telegram: the panel showed
    // "Everyone" while reply reminders for that app stayed off
    const keep = (ids: string[]) => ids.filter((id) => !gone.has(id));
    d.privacy.importantChats = keep(d.privacy.importantChats);
    d.privacy.watchedGroups = keep(d.privacy.watchedGroups);
    d.privacy.pickChannels = keep(d.privacy.pickChannels);
    d.privacy.offChats = keep(d.privacy.offChats || []);
  });
}

function friendlyError(err: unknown): string {
  const msg = String((err as { errorMessage?: string }).errorMessage || (err as Error)?.message || err);
  if (/PHONE_CODE_INVALID/.test(msg)) return 'That code is not right — check it and try again.';
  if (/PHONE_CODE_EXPIRED/.test(msg)) return 'The code expired — ask for a new one.';
  if (/PASSWORD_HASH_INVALID/.test(msg)) return 'Wrong two-step password.';
  if (/API_ID_INVALID/.test(msg)) return 'Telegram rejected the API ID / hash — copy them again from my.telegram.org.';
  if (/PHONE_NUMBER_INVALID/.test(msg)) return 'Telegram does not know that phone number.';
  if (/FLOOD_WAIT_(\d+)/.test(msg)) return `Telegram asks to wait ${msg.match(/FLOOD_WAIT_(\d+)/)![1]} seconds before trying again.`;
  return msg.slice(0, 200);
}

// ---------- Reading ----------

function textOf(m: Api.Message): string {
  const t = (m.message || '').trim();
  if (t) return t;
  const media = m.media?.className || '';
  if (media.includes('Photo')) return '[photo]';
  if (media.includes('Document')) return '[file]';
  if (media.includes('Poll')) return '[poll]';
  if (media.includes('Geo')) return '[location]';
  return '[message]';
}

export const telegramSource: MessageSource = {
  id: 'telegram',
  label: 'Telegram',
  async access() {
    const cfg = config();
    if (!cfg.sessionToken) return { status: 'needs_login', detail: 'Sign in to Telegram in Settings → Messages' };
    try {
      const c = await getClient();
      if (!c) return { status: 'needs_login', detail: 'Telegram signed this computer out — sign in again' };
      return { status: 'ok', detail: `Reading Telegram as ${cfg.account || 'you'} (read-only)`, account: cfg.account };
    } catch (err) {
      return { status: 'error', detail: friendlyError(err) };
    }
  },
  async readChats() {
    const c = await getClient();
    if (!c) return [];
    const dialogs = await c.getDialogs({ limit: 200 });
    const chats: PrivateChatInfo[] = [];
    peers.clear();
    for (const d of dialogs) {
      if (d.archived || !d.id || !d.message) continue;
      const entity = d.entity as
        | { id?: { toString(): string }; bot?: boolean; self?: boolean; deleted?: boolean; support?: boolean; username?: string; phone?: string }
        | undefined;
      if (entity && (entity.bot || entity.self || entity.deleted || entity.support)) continue;
      const id = `tg:${d.id.toString()}`;
      // Telegram's own service account (login codes, security notices) — not a person waiting for you
      if (id === 'tg:777000') continue;
      const isChannel = d.isChannel && !d.isGroup;
      const title =
        (d.title || d.name || '').trim() || (entity?.username ? `@${entity.username}` : entity?.phone ? `+${entity.phone}` : '');
      // No name, no username, no phone: an account Telegram no longer shows — nothing useful to pick
      if (!title) continue;
      peers.set(id, { input: d.inputEntity, username: entity?.username || undefined, rawId: String(entity?.id ?? d.id), isChannel, title });
      chats.push({
        id,
        source: 'telegram',
        name: title,
        isGroup: d.isGroup,
        isChannel,
        unread: d.unreadCount || 0,
        lastAt: (d.message.date || d.date || 0) * 1000,
        lastFromMe: Boolean(d.message.out),
      });
    }
    return chats.sort((a, b) => b.lastAt - a.lastAt);
  },
  async readMessages(chatId, opts = {}) {
    const c = await getClient();
    if (!c) return [];
    if (!peers.has(chatId)) await this.readChats();
    const peer = peers.get(chatId);
    if (!peer) return [];
    const since = opts.sinceMs || 0;
    // fromSince: oldest first from the cursor (offsetDate is exclusive and means "after" with reverse)
    const forward = Boolean(opts.fromSince && since);
    const msgs = await c.getMessages(
      peer.input,
      forward ? { limit: Math.min(200, opts.limit || 60), reverse: true, offsetDate: Math.floor(since / 1000) } : { limit: Math.min(200, opts.limit || 60) }
    );
    const out: SourceMessage[] = [];
    for (const m of msgs) {
      if (!(m instanceof Api.Message)) continue;
      const at = (m.date || 0) * 1000;
      if (at <= since) continue;
      const sender = m.out
        ? 'Me'
        : peer.isChannel
        ? m.postAuthor || peer.title
        : ((m.sender as Api.User | undefined)?.firstName || (m.sender as Api.Channel | undefined)?.title || peer.title);
      const link = peer.username ? `https://t.me/${peer.username}/${m.id}` : peer.isChannel || chatId.startsWith('tg:-100') ? `https://t.me/c/${peer.rawId}/${m.id}` : undefined;
      out.push({ id: m.id, at, fromMe: Boolean(m.out), sender, text: textOf(m), link });
    }
    return forward ? out : out.reverse();
  },
};

export function telegramAccount(): string | undefined {
  return config().account || undefined;
}

// ---------- Photos and files people sent (Chat files plugin) ----------

export interface TgMediaFound {
  msgId: number;
  at: number;
  sender: string;
  kind: 'photo' | 'video' | 'document';
  name?: string;
  size: number;
  caption?: string;
  mime?: string;
}

/** Photos, videos and files in one chat after `sinceMs`, newest first (nothing is downloaded) */
export async function telegramMedia(chatId: string, sinceMs: number, limit = 60): Promise<TgMediaFound[]> {
  const c = await getClient();
  if (!c) return [];
  if (!peers.has(chatId)) await telegramSource.readChats();
  const peer = peers.get(chatId);
  if (!peer) return [];
  const out: TgMediaFound[] = [];
  for (const filter of [new Api.InputMessagesFilterPhotoVideo(), new Api.InputMessagesFilterDocument()]) {
    const msgs = await c.getMessages(peer.input, { limit, filter });
    for (const m of msgs) {
      if (!(m instanceof Api.Message) || m.out) continue;
      const at = (m.date || 0) * 1000;
      if (at <= sinceMs) continue;
      const sender = peer.isChannel ? m.postAuthor || peer.title : ((m.sender as Api.User | undefined)?.firstName || (m.sender as Api.Channel | undefined)?.title || peer.title);
      const caption = (m.message || '').trim() || undefined;
      if (m.media instanceof Api.MessageMediaPhoto) {
        const photo = m.media.photo instanceof Api.Photo ? m.media.photo : null;
        const sizes = (photo?.sizes || []).map((s) => Number((s as { size?: number }).size || 0) || Math.max(0, ...(((s as { sizes?: number[] }).sizes) || [0])));
        out.push({ msgId: m.id, at, sender, kind: 'photo', size: Math.max(0, ...sizes), caption, mime: 'image/jpeg' });
      } else if (m.media instanceof Api.MessageMediaDocument && m.media.document instanceof Api.Document) {
        const doc = m.media.document;
        const fileAttr = doc.attributes.find((a) => a instanceof Api.DocumentAttributeFilename) as Api.DocumentAttributeFilename | undefined;
        const isSticker = doc.attributes.some((a) => a instanceof Api.DocumentAttributeSticker || a instanceof Api.DocumentAttributeAnimated);
        const isVoice = doc.attributes.some((a) => a instanceof Api.DocumentAttributeAudio && a.voice);
        if (isSticker || isVoice) continue;
        const kind = /^video\//.test(doc.mimeType) ? 'video' : /^image\//.test(doc.mimeType) ? 'photo' : 'document';
        out.push({ msgId: m.id, at, sender, kind, name: fileAttr?.fileName, size: Number(doc.size?.toString() || 0), caption, mime: doc.mimeType });
      }
    }
  }
  const seen = new Set<number>();
  return out.filter((x) => (seen.has(x.msgId) ? false : (seen.add(x.msgId), true))).sort((a, b) => b.at - a.at);
}

/** Download one message's photo or file to `file`. Only when you chose to keep it. */
export async function telegramDownload(chatId: string, msgId: number, file: string): Promise<boolean> {
  const c = await getClient();
  if (!c) return false;
  if (!peers.has(chatId)) await telegramSource.readChats();
  const peer = peers.get(chatId);
  if (!peer) return false;
  const [m] = await c.getMessages(peer.input, { ids: [msgId] });
  if (!(m instanceof Api.Message) || !m.media) return false;
  const res = await c.downloadMedia(m, { outputFile: file });
  return res !== undefined;
}
