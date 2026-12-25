/**
 * Chat with Hollo in WhatsApp's "Message yourself" chat. Hollo reads that one chat on this computer
 * (the same read-only copy of WhatsApp's database as Needs you), answers messages that start with
 * its name ("Hollo, …"), and writes the answer back by typing it into WhatsApp for Mac.
 *
 * Writing needs WhatsApp for Mac open and signed in, and macOS Accessibility permission for Hollo
 * (it presses Return in WhatsApp). Hollo's own answers start with 🤖, so it never answers itself.
 * Requests from here count as coming from the phone: writes wait for "כן" / "yes".
 */
import { execFile } from 'child_process';
import { promisify } from 'util';
import { getStore } from '../store';
import type { ChatMessage, CodingJob, PendingAction } from '../types';
import { onJobFinished } from './codingJobs';
import { jobReport, toPlainText } from './telegramChat';
import { assistantNamePattern, assistantNames } from './assistantNames';

const execFileAsync = promisify(execFile);
export const WHATSAPP_CONVERSATION_ID = 'conv-whatsapp';
export const REPLY_MARK = '🤖';
const POLL_MS = 5000;
/** New messages read at once; more than that are read in the next rounds */
const READ_LIMIT = 20;

type Handler = (event: any, ...args: any[]) => unknown;
interface Deps {
  handlers: Map<string, Handler>;
  onChange: () => void;
}

// ---------- Pure helpers (tested) ----------

/** Only digits, Israeli local numbers made international: "050-123 4567" → "972501234567". */
export function normalizeNumber(raw: string): string {
  const d = String(raw || '').replace(/\D/g, '');
  if (d.startsWith('0') && d.length === 10) return `972${d.slice(1)}`;
  return d;
}

/** The "Message yourself" chat: your number's chat, else the one WhatsApp names "(You)". */
export function findSelfChat<T extends { id: string; name: string; isGroup?: boolean }>(chats: T[], number: string): T | null {
  const n = normalizeNumber(number);
  if (n) {
    const byJid = chats.find((c) => !c.isGroup && c.id.split('@')[0] === n);
    if (byJid) return byJid;
  }
  return chats.find((c) => !c.isGroup && /\((you|את\/ה|אתה|את|אני)\)\s*$/i.test(c.name)) || null;
}

/**
 * The request in a message to yourself, when it is for the assistant: "Hollo, what's on tomorrow?" → "מה יש מחר?".
 * Hollo's own answers (🤖…) and ordinary notes give null.
 */
export function requestOf(text: string, names: string[]): string | null {
  const t = text.trim();
  if (!t || t.startsWith(REPLY_MARK)) return null;
  for (const name of names.filter(Boolean)) {
    const esc = name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = t.match(new RegExp(`^(?:היי\\s+|hey\\s+)?${esc}(?=[\\s,:!?.]|$)[\\s,:!?.]*`, 'iu'));
    if (m) return t.slice(m[0].length).trim() || null;
  }
  return null;
}

/** "כן" / "yes" / "לא" / "no" (optionally after Hollo's name), for a waiting approval. */
export function approvalOf(text: string, assistantName?: string): boolean | null {
  const t = text.trim().replace(new RegExp(`^(${assistantNamePattern(assistantName)})[\\s,:]*`, 'iu'), '').replace(/[.!]+$/, '').trim().toLowerCase();
  if (/^(כן|יאללה|אשר|מאשר|מאשרת|סבבה|yes|ok|okay|go)$/.test(t)) return true;
  if (/^(לא|בטל|no|cancel|stop)$/.test(t)) return false;
  return null;
}

// ---------- State ----------

let deps: Deps | null = null;
let timer: NodeJS.Timeout | null = null;
let lastSeen = 0;
let lastError = '';
let polling = false;
/** WhatsApp's files and your number at the last read that worked: the same again = nothing to read */
let readAt = '';
let waiting: { conversationId: string; messageId: string; actions: PendingAction[]; at: number } | null = null;

function config(): Record<string, any> {
  return getStore().getState().connectorConfigs?.whatsapp_self || {};
}

export function whatsappSelfStatus(): { running: boolean; error?: string } {
  return { running: Boolean(timer), error: lastError || undefined };
}

function ensureConversation(): string {
  const store = getStore();
  if (!store.getState().conversations.some((c) => c.id === WHATSAPP_CONVERSATION_ID)) {
    store.updateState((d) => {
      d.conversations.unshift({ id: WHATSAPP_CONVERSATION_ID, title: 'WhatsApp', createdAt: Date.now(), updatedAt: Date.now(), messages: [] });
    });
  }
  return WHATSAPP_CONVERSATION_ID;
}

/**
 * Type a message into your own WhatsApp chat: open it with the text filled in, press Return, then
 * go back to the app you were in. The text is passed as an argument, never inside the script.
 */
const SEND_SCRIPT = `
on run argv
  set theUrl to item 1 of argv
  tell application "System Events" to set frontApp to name of first application process whose frontmost is true
  open location theUrl
  delay 1.6
  tell application "WhatsApp" to activate
  delay 0.4
  tell application "System Events" to keystroke return
  delay 0.3
  if frontApp is not "WhatsApp" then
    try
      tell application frontApp to activate
    end try
  end if
end run`;

let sending = Promise.resolve();
export function sendToSelf(text: string): Promise<void> {
  const raw = String(config().selfNumber || '');
  const digits = raw.replace(/\D/g, '');
  if (digits.startsWith('05') && digits.length !== 10) {
    return Promise.reject(new Error(`Check your WhatsApp number: Israeli mobile numbers have 10 digits (e.g. 054-1234567), but “${raw.trim()}” has ${digits.length} digits.`));
  }
  const number = normalizeNumber(raw);
  if (!number) return Promise.reject(new Error('Set your WhatsApp number in Connections → WhatsApp: chat with Hollo'));
  const body = `${REPLY_MARK} ${toPlainText(text)}`.slice(0, 6000);
  const url = `whatsapp://send?phone=${number}&text=${encodeURIComponent(body)}`;
  // One at a time: two windows typing at once would mix up
  const next = sending.then(async () => {
    await execFileAsync('osascript', ['-e', SEND_SCRIPT, url], { timeout: 20000 });
  });
  sending = next.catch(() => undefined);
  return next;
}

async function ask(text: string): Promise<void> {
  const handler = deps?.handlers.get('orion:sendMessage');
  if (!handler) return;
  const conversationId = ensureConversation();
  const reply = (await handler({ remote: true, sender: null, whatsapp: true }, { prompt: text, conversationId })) as ChatMessage | undefined;
  if (!reply) return;
  const pending = (reply.pendingActions || []).filter((a) => a.status === 'pending');
  const he = /[֐-׿]/.test(text);
  let out = reply.content;
  // Only attach source URLs when the reply actually cited them ([1], [2]…), preventing spurious link previews on casual replies
  const cited = /\[\d+\]/.test(out);
  if (cited && reply.sources?.length) {
    out += `\n\n${reply.sources.slice(0, 3).map((s, i) => `[${i + 1}] ${s.url}`).join('\n')}`;
  }
  if (pending.length) {
    waiting = { conversationId, messageId: reply.id, actions: pending, at: Date.now() };
    out += `\n\n${pending.map((a) => `— ${a.label}${a.preview ? `\n${a.preview}` : ''}`).join('\n')}\n\n${he ? 'לאשר? כתוב "כן" או "לא".' : 'OK? Write "yes" or "no".'}`;
  }
  await sendToSelf(out);
}

async function resolveWaiting(approve: boolean): Promise<void> {
  const w = waiting;
  waiting = null;
  if (!w) return;
  const resolve = deps?.handlers.get('orion:resolveAction');
  const lines: string[] = [];
  for (const a of w.actions) {
    const r = (await resolve?.({ remote: true, sender: null }, w.conversationId, w.messageId, a.id, approve)) as { ok?: boolean; summary?: string; error?: string } | undefined;
    lines.push(approve ? (r?.ok ? `✅ ${r.summary || a.label}` : `⚠️ ${r?.error || r?.summary || a.label}`) : `✖ ${a.label}`);
  }
  deps?.onChange();
  await sendToSelf(lines.join('\n'));
}

/** One look at the chat with yourself (runs every 5 s; exported for tests). */
export async function poll(): Promise<void> {
  if (polling) return;
  polling = true;
  try {
    if (!getStore().getState().privacy?.whatsappEnabled) {
      lastError = 'WhatsApp reading is off (Settings → Messages & privacy).';
      readAt = '';
      return;
    }
    const { readChats, readMessages, whatsappAccess, whatsappStamp, withOneWhatsappCopy } = await import('../private/whatsapp');
    const access = whatsappAccess();
    if (access.status !== 'ok') {
      lastError = access.detail;
      readAt = '';
      return;
    }
    const number = String(config().selfNumber || '');
    // Nothing was written since the last read: no copy of the database (it can be 100 MB), no work.
    // The stamp is from before the read, so a message that comes in meanwhile is found next time.
    const stamp = whatsappStamp();
    const now = stamp ? `${stamp}|${number}` : '';
    if (now && now === readAt) return;
    const { self, found } = withOneWhatsappCopy(() => {
      const chat = findSelfChat(readChats(), number);
      return { self: chat, found: chat ? readMessages(chat.id, { sinceMs: lastSeen, fromSince: true, limit: READ_LIMIT }) : [] };
    });
    const fresh = found.filter((m) => m.fromMe && m.at > lastSeen);
    // A full page: there may be more waiting in the same files
    readAt = found.length >= READ_LIMIT && fresh.length ? '' : now;
    if (!self) {
      lastError = 'Could not find your “Message yourself” chat. Set your number, and send yourself one message in WhatsApp first.';
      return;
    }
    lastError = '';
    if (!fresh.length) return;
    lastSeen = Math.max(lastSeen, ...fresh.map((m) => m.at));
    const state = getStore().getState();
    const names = [...assistantNames(state.assistantName), ...String(config().wakeWords || '').split(',')].map((s) => String(s || '').trim()).filter(Boolean);
    for (const m of fresh) {
      if (m.text.startsWith(REPLY_MARK)) continue;
      if (waiting && Date.now() - waiting.at < 15 * 60 * 1000) {
        const yes = approvalOf(m.text, state.assistantName);
        if (yes !== null) {
          await resolveWaiting(yes);
          continue;
        }
      }
      const req = requestOf(m.text, names);
      if (req) await ask(req);
    }
  } catch (err) {
    lastError = err instanceof Error ? err.message.split('\n')[0] : String(err);
    readAt = '';
  } finally {
    polling = false;
  }
}

/** Start or stop to match the settings (call after its settings change). */
export function syncWhatsappSelf(d?: Deps): void {
  if (d) deps = d;
  lastError = '';
  readAt = '';
  const state = getStore().getState();
  const on = process.platform === 'darwin' && state.connectorEnabled?.whatsapp_self === true && Boolean(normalizeNumber(String(config().selfNumber || '')));
  if (!on) {
    if (timer) clearInterval(timer);
    timer = null;
    return;
  }
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  lastSeen = Date.now(); // only messages from now on
  void poll(); // check access immediately so status/errors show right away instead of waiting 5s
  timer = setInterval(() => void poll(), POLL_MS);
}

// Coding jobs asked for from WhatsApp report back there when they end
onJobFinished((job: CodingJob) => {
  if (!timer || job.conversationId !== WHATSAPP_CONVERSATION_ID) return;
  void sendToSelf(jobReport(job)).catch(() => undefined);
});
