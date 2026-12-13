/**
 * Chat with Hollo from Telegram: your own bot (from @BotFather) becomes a private line to Hollo on
 * this computer. It answers only the one chat you paired (send it "/pair <code>"), with the same chat,
 * tools and Brain as the app. Anything that needs your OK comes as Yes/No buttons, coding jobs
 * report back when they finish, and voice notes are transcribed on this computer.
 *
 * It asks Telegram for new messages (long polling), so nothing on this computer is opened to the internet.
 * Requests from here count as coming from the phone: writes wait for your OK.
 */
import crypto from 'crypto';
import { getStore } from '../store';
import type { ChatMessage, CodingJob, PendingAction } from '../types';
import { onJobFinished } from './codingJobs';
import { transcribeVoiceNote } from './voiceNote';
import { ForwardBatch, forwardPrompt, telegramForwardOf } from './forwardLine';

export const TELEGRAM_CONVERSATION_ID = 'conv-telegram';
const MAX_TG = 3900;

type Handler = (event: any, ...args: any[]) => unknown;
interface Deps {
  handlers: Map<string, Handler>;
  onChange: () => void;
}

// ---------- Pure helpers (tested) ----------

/** "/pair 123456" (or "/start 123456", the link Telegram opens) → the code, else null. */
export function pairCodeOf(text: string): string | null {
  return text.trim().match(/^\/(?:pair|start)(?:@\w+)?\s+(\d{6})$/i)?.[1] ?? null;
}

/** Markdown the chat writes → plain text Telegram shows cleanly (no parse errors). */
export function toPlainText(md: string): string {
  return md
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/`{3}[a-z]*\n?([\s\S]*?)`{3}/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '$1 ($2)')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Split a long reply at paragraph or line breaks so each part fits one Telegram message. */
export function chunkText(text: string, max = MAX_TG): string[] {
  const out: string[] = [];
  let rest = text;
  while (rest.length > max) {
    let cut = rest.lastIndexOf('\n\n', max);
    if (cut < max / 2) cut = rest.lastIndexOf('\n', max);
    if (cut < max / 2) cut = rest.lastIndexOf(' ', max);
    if (cut < max / 2) cut = max;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/** What a finished coding job says in Telegram. */
export function jobReport(job: CodingJob): string {
  const he = /[֐-׿]/.test(job.task);
  const head = job.status === 'done'
    ? (he ? `✅ סיים: ${job.project}` : `✅ Done: ${job.project}`)
    : job.status === 'error'
      ? (he ? `⚠️ נעצר עם שגיאה: ${job.project}` : `⚠️ Stopped with an error: ${job.project}`)
      : (he ? `⏸ נעצר: ${job.project}` : `⏸ Stopped: ${job.project}`);
  const lastError = job.steps.filter((s) => s.kind === 'error').at(-1)?.text;
  return [
    head,
    job.branch ? `${he ? 'ענף' : 'Branch'}: ${job.branch}` : '',
    job.summary ? toPlainText(job.summary).slice(0, 2500) : lastError || '',
    job.changes ? `\n${job.changes}` : '',
    he ? '\nלהמשיך? ענה כאן עם ההוראה הבאה, או פתח את Hollo במחשב.' : '\nReply here with what to do next, or open Hollo on the computer.',
  ].filter(Boolean).join('\n');
}

// ---------- Telegram API ----------

let token = '';
async function api<T = any>(method: string, body: Record<string, unknown> = {}, timeoutMs = 15000): Promise<T> {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = (await res.json()) as { ok: boolean; result?: T; description?: string };
  if (!data.ok) throw new Error(data.description || `Telegram ${method} failed`);
  return data.result as T;
}

async function send(chatId: number, text: string, keyboard?: Array<Array<{ text: string; callback_data: string }>>): Promise<void> {
  const parts = chunkText(text || '…');
  for (let i = 0; i < parts.length; i++) {
    const last = i === parts.length - 1;
    await api('sendMessage', { chat_id: chatId, text: parts[i], disable_web_page_preview: true, ...(last && keyboard ? { reply_markup: { inline_keyboard: keyboard } } : {}) });
  }
}

// ---------- State ----------

function config(): Record<string, any> {
  return getStore().getState().connectorConfigs?.telegram || {};
}

function setConfig(patch: Record<string, unknown>): void {
  getStore().updateState((d) => {
    d.connectorConfigs.telegram = { ...(d.connectorConfigs.telegram || {}), ...patch };
  });
}

/** The code you send the bot once, so it knows the chat is yours. Made on first use. */
/**
 * Wrong pairing codes: 5 in 10 minutes, from anyone, and the code changes and pairing waits 15
 * minutes. A 6-digit code can't be guessed that way.
 */
const PAIR_WINDOW_MS = 10 * 60_000;
const PAIR_LOCK_MS = 15 * 60_000;
const pairFailures: number[] = [];
let pairLockedUntil = 0;
export function pairingLocked(now = Date.now()): boolean {
  return now < pairLockedUntil;
}
export function notePairFailure(now = Date.now()): void {
  while (pairFailures.length && now - pairFailures[0] > PAIR_WINDOW_MS) pairFailures.shift();
  pairFailures.push(now);
  if (pairFailures.length >= 5) {
    pairFailures.length = 0;
    pairLockedUntil = now + PAIR_LOCK_MS;
    setConfig({ pairCode: String(crypto.randomInt(100000, 1000000)) });
    deps?.onChange();
  }
}

export function pairingCode(): string {
  const c = config();
  if (typeof c.pairCode === 'string' && /^\d{6}$/.test(c.pairCode)) return c.pairCode;
  const code = String(crypto.randomInt(100000, 1000000));
  setConfig({ pairCode: code });
  return code;
}

function ensureConversation(): string {
  const store = getStore();
  if (!store.getState().conversations.some((c) => c.id === TELEGRAM_CONVERSATION_ID)) {
    store.updateState((d) => {
      d.conversations.unshift({ id: TELEGRAM_CONVERSATION_ID, title: 'Telegram', createdAt: Date.now(), updatedAt: Date.now(), messages: [] });
    });
  }
  return TELEGRAM_CONVERSATION_ID;
}

// Approval buttons carry a short token (Telegram allows 64 bytes); the ids stay here
const approvals = new Map<string, { conversationId: string; messageId: string; actionId: string; label: string }>();

let deps: Deps | null = null;
let running = false;
let loopId = 0;
let offset = 0;
let lastError = '';
let busy = Promise.resolve();

// Forwarded messages that arrive together are read together, as one request
const forwards = new ForwardBatch((items, note) => {
  const owner = Number(config().ownerChatId) || 0;
  if (!owner) return;
  busy = busy.then(() => ask(owner, forwardPrompt(items, note))).catch((err) => console.warn('[Hollo telegram]', err));
});

export function telegramChatStatus(): { running: boolean; paired: boolean; error?: string } {
  return { running, paired: Boolean(config().ownerChatId), error: lastError || undefined };
}

async function ask(chatId: number, text: string): Promise<void> {
  const handler = deps?.handlers.get('orion:sendMessage');
  if (!handler) return;
  const conversationId = ensureConversation();
  void api('sendChatAction', { chat_id: chatId, action: 'typing' }).catch(() => undefined);
  const typing = setInterval(() => void api('sendChatAction', { chat_id: chatId, action: 'typing' }).catch(() => undefined), 4500);
  try {
    const reply = (await handler({ remote: true, sender: null, telegram: true }, { prompt: text, conversationId })) as ChatMessage | undefined;
    if (!reply) return;
    const sources = reply.sources?.length ? `\n\n${reply.sources.slice(0, 4).map((s, i) => `[${i + 1}] ${s.url}`).join('\n')}` : '';
    const pending = (reply.pendingActions || []).filter((a) => a.status === 'pending');
    const keyboard = pending.flatMap((a: PendingAction) => {
      const t = crypto.randomBytes(6).toString('base64url');
      approvals.set(t, { conversationId, messageId: reply.id, actionId: a.id, label: a.label });
      return [[{ text: `✅ ${a.label}`.slice(0, 60), callback_data: `y:${t}` }, { text: '✖', callback_data: `n:${t}` }]];
    });
    const previews = pending.map((a) => (a.preview ? `\n— ${a.label}\n${a.preview}` : '')).join('\n');
    await send(chatId, `${toPlainText(reply.content)}${previews}${sources}`, keyboard.length ? keyboard : undefined);
  } finally {
    clearInterval(typing);
  }
}

/** A voice note: download it, then turn it into text on this computer. */
async function transcribeVoice(fileId: string): Promise<string | null> {
  const file = await api<{ file_path: string }>('getFile', { file_id: fileId });
  const res = await fetch(`https://api.telegram.org/file/bot${token}/${file.file_path}`, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`download failed (${res.status})`);
  return transcribeVoiceNote(Buffer.from(await res.arrayBuffer()), 'oga');
}

async function handleUpdate(u: any): Promise<void> {
  const owner = Number(config().ownerChatId) || 0;
  if (u.callback_query) {
    const q = u.callback_query;
    const chatId = q.message?.chat?.id;
    if (!owner || chatId !== owner) return;
    const [yn, t] = String(q.data || '').split(':');
    const ref = approvals.get(t);
    await api('answerCallbackQuery', { callback_query_id: q.id }).catch(() => undefined);
    if (q.message?.message_id) await api('editMessageReplyMarkup', { chat_id: chatId, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => undefined);
    if (!ref) {
      await send(chatId, 'This button has expired. Ask again.');
      return;
    }
    approvals.delete(t);
    const resolve = deps?.handlers.get('orion:resolveAction');
    const r = (await resolve?.({ remote: true, sender: null }, ref.conversationId, ref.messageId, ref.actionId, yn === 'y')) as { ok?: boolean; summary?: string; error?: string } | undefined;
    await send(chatId, yn === 'y' ? (r?.ok ? `✅ ${r.summary || ref.label}` : `⚠️ ${r?.error || r?.summary || 'That didn’t work.'}`) : `✖ Cancelled: ${ref.label}`);
    deps?.onChange();
    return;
  }
  const m = u.message;
  if (!m?.chat?.id) return;
  const chatId = Number(m.chat.id);
  const text = String(m.text || m.caption || '').trim();
  if (!owner || chatId !== owner) {
    const code = pairCodeOf(text);
    if (code && m.chat.type === 'private' && pairingLocked()) {
      await send(chatId, 'Too many wrong codes. Try again later with the new code shown in Hollo → Connections → Telegram.');
    } else if (code && code === pairingCode() && m.chat.type === 'private') {
      pairFailures.length = 0;
      setConfig({ ownerChatId: chatId, pairCode: String(crypto.randomInt(100000, 1000000)) });
      deps?.onChange();
      await send(chatId, 'Paired. This chat now talks to Hollo on your computer. Write here or send a voice note.');
      // The chat that had it hears that it moved, in case it wasn't you
      if (owner) await send(owner, 'Hollo was just paired with another Telegram chat, so this chat no longer reaches it. If that wasn’t you, check Hollo → Connections → Telegram on your computer.').catch(() => undefined);
    } else if (code && m.chat.type === 'private') {
      notePairFailure();
      await send(chatId, 'That code is not right. Send /pair with the code shown in Hollo → Connections → Telegram.');
    } else if (m.chat.type === 'private') {
      await send(chatId, 'This is a private assistant. To pair, send /pair with the code shown in Hollo → Connections → Telegram.');
    }
    return;
  }
  // Old messages (the computer was asleep for long): answered only if under an hour old
  if (m.date && Date.now() / 1000 - m.date > 3600) return;
  if (m.voice || m.audio) {
    let heard: string | null = null;
    try {
      heard = await transcribeVoice((m.voice || m.audio).file_id);
    } catch (err) {
      await send(chatId, `I couldn't read the voice note: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    if (heard === null) {
      await send(chatId, 'To hear voice notes, Hollo needs ffmpeg on the computer (brew install ffmpeg). Text works now.');
      return;
    }
    if (!heard.trim()) {
      await send(chatId, 'I couldn’t hear anything in that one.');
      return;
    }
    await send(chatId, `🎙 ${heard}`);
    const fwdVoice = telegramForwardOf(m);
    if (fwdVoice) forwards.add({ text: heard, ...fwdVoice });
    else if (!forwards.note(heard)) await ask(chatId, heard);
    return;
  }
  if (!text) return;
  const fwd = telegramForwardOf(m);
  if (fwd) {
    forwards.add({ text, ...fwd });
    return;
  }
  if (/^\/(start|help)\b/i.test(text)) {
    await send(chatId, 'Write to me like in the app: questions, "what’s on tomorrow", or "build X in project Y with Codex". Forward me messages from any group and I’ll find the dates, reminders and tasks in them. Things that change something come with Yes/No buttons.');
    return;
  }
  // Words sent right after forwards are your note on them ("only the trip")
  if (forwards.note(text)) return;
  await ask(chatId, text);
}

async function loop(id: number): Promise<void> {
  while (running && id === loopId) {
    try {
      const updates = await api<any[]>('getUpdates', { offset, timeout: 25, allowed_updates: ['message', 'callback_query'] }, 35000);
      lastError = '';
      for (const u of updates) {
        offset = Math.max(offset, Number(u.update_id) + 1);
        // one at a time, in order; a slow answer never blocks reading the next updates
        busy = busy.then(() => handleUpdate(u)).catch((err) => console.warn('[Hollo telegram]', err));
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      if (/unauthorized|not found/i.test(lastError)) {
        running = false;
        deps?.onChange();
        return;
      }
      // 409: another program reads this bot's updates (a webhook or a second Hollo)
      await new Promise((r) => setTimeout(r, /conflict/i.test(lastError) ? 30000 : 5000));
    }
  }
}

/** Start or stop to match the settings (call after Telegram's settings change). */
export function syncTelegramChat(d?: Deps): void {
  if (d) deps = d;
  const c = config();
  const enabled = getStore().getState().connectorEnabled?.telegram && c.chatWithOrion === true && typeof c.botToken === 'string' && c.botToken.trim();
  if (!enabled) {
    running = false;
    loopId += 1;
    return;
  }
  const t = String(c.botToken).trim();
  if (running && t === token) return;
  token = t;
  running = true;
  loopId += 1;
  pairingCode();
  void api('deleteWebhook').catch(() => undefined).then(() => loop(loopId));
}

// Coding jobs asked for from Telegram report back there when they end
onJobFinished((job) => {
  const owner = Number(config().ownerChatId) || 0;
  if (!running || !owner || job.conversationId !== TELEGRAM_CONVERSATION_ID) return;
  void send(owner, jobReport(job)).catch(() => undefined);
});

/**
 * Send a note to your paired Telegram chat (watch alerts…). Uses the private line when it is on;
 * otherwise the Telegram plugin's bot and default chat, if you set them. False when neither is set up.
 */
export async function notifyOwner(text: string): Promise<boolean> {
  const c = config();
  const owner = Number(c.ownerChatId) || 0;
  if (running && owner) {
    await send(owner, text);
    return true;
  }
  const botToken = typeof c.botToken === 'string' ? c.botToken.trim() : '';
  const chatId = String(c.ownerChatId || c.defaultChatId || '').trim();
  if (!getStore().getState().connectorEnabled?.telegram || !botToken || !chatId) return false;
  for (const part of chunkText(text)) {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: part, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`Telegram HTTP ${res.status}`);
  }
  return true;
}
