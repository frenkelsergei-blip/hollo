/**
 * The WhatsApp line: your OWN WhatsApp Business number becomes a private line to Hollo, on a Mac or
 * on Windows. Write to it like to Hollo, or forward it messages from any group, and Hollo finds the
 * dates, reminders and tasks in them. Only your own number is answered.
 *
 * How it connects (everything belongs to you, nothing to the Hollo project):
 *   your phone → your Business number (Meta's WhatsApp Cloud API) → your relay (a free Cloudflare
 *   Worker in your account, see whatsappRelayWorker.ts) → Hollo on this computer asks the relay for
 *   new messages every few seconds → replies go from here straight to Meta.
 *
 * Requests from here count as coming from the phone: anything that changes something waits for
 * your OK, which comes as Yes/No buttons in WhatsApp.
 *
 * Meta's terms limit general-purpose AI assistants on the WhatsApp Business Platform. You run this
 * line yourself, on your own number; Connections shows that note before you turn it on.
 */
import crypto from 'crypto';
import { getStore } from '../store';
import type { ChatMessage, CodingJob, PendingAction } from '../types';
import { onJobFinished } from './codingJobs';
import { ForwardBatch, forwardPrompt } from './forwardLine';
import { transcribeVoiceNote } from './voiceNote';
import { RELAY_WORKER_SOURCE } from './whatsappRelayWorker';

export const WHATSAPP_LINE_CONVERSATION_ID = 'conv-whatsapp-line';
const GRAPH = 'https://graph.facebook.com/v21.0';
const MAX_WA = 3900;
const POLL_MS = 4000;
/** Meta lets a business answer freely for 24 hours after your last message */
const WINDOW_MS = 24 * 3600_000;

type Handler = (event: any, ...args: any[]) => unknown;
interface Deps {
  handlers: Map<string, Handler>;
  onChange: () => void;
}

// ---------- Pure helpers (tested) ----------

/** Phone numbers compared by their last 9 digits, so +972 50…, 97250… and 050… all match. */
export function sameNumber(a: string, b: string): boolean {
  const da = String(a || '').replace(/\D/g, '');
  const db = String(b || '').replace(/\D/g, '');
  if (da.length < 7 || db.length < 7) return false;
  return da.slice(-9) === db.slice(-9);
}

export interface LineMessage {
  id: string;
  from: string;
  at: number;
  kind: 'text' | 'voice' | 'button' | 'media' | 'other';
  text: string;
  forwarded: boolean;
  /** Reply-button id (approvals) */
  buttonId?: string;
  mediaId?: string;
  mime?: string;
}

/** One stored webhook message (as the relay keeps it) → what Hollo needs. */
export function parseLineMessage(stored: { message?: any } | null | undefined): LineMessage | null {
  const m = stored?.message;
  if (!m || typeof m !== 'object' || !m.id || !m.from) return null;
  const base = { id: String(m.id), from: String(m.from), at: Number(m.timestamp) * 1000 || Date.now(), forwarded: Boolean(m.context?.forwarded || m.context?.frequently_forwarded) };
  if (m.type === 'text') return { ...base, kind: 'text', text: String(m.text?.body || '') };
  if (m.type === 'interactive' && m.interactive?.button_reply) {
    return { ...base, kind: 'button', text: String(m.interactive.button_reply.title || ''), buttonId: String(m.interactive.button_reply.id || '') };
  }
  if (m.type === 'button') return { ...base, kind: 'button', text: String(m.button?.text || ''), buttonId: String(m.button?.payload || '') };
  if (m.type === 'audio') return { ...base, kind: 'voice', text: '', mediaId: String(m.audio?.id || ''), mime: m.audio?.mime_type };
  if (m.type === 'image' || m.type === 'document' || m.type === 'video') {
    const media = m[m.type] || {};
    return { ...base, kind: 'media', text: String(media.caption || media.filename || ''), mediaId: String(media.id || ''), mime: media.mime_type };
  }
  return { ...base, kind: 'other', text: '' };
}

/** Chat Markdown → WhatsApp's own formatting (*bold*, no headings, plain links). */
export function toWhatsappText(md: string): string {
  return md
    .replace(/\*\*(.+?)\*\*/g, '*$1*')
    .replace(/__(.+?)__/g, '_$1_')
    .replace(/`{3}[a-z]*\n?([\s\S]*?)`{3}/g, '```$1```')
    .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '$1 ($2)')
    .replace(/^#{1,6}\s+(.+)$/gm, '*$1*')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function chunkText(text: string, max = MAX_WA): string[] {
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

/** A Yes/No question for one action, as WhatsApp reply buttons (titles max 20 characters). */
export function approvalMessage(to: string, label: string, preview: string | undefined, token: string, he: boolean): Record<string, unknown> {
  const body = [label, preview].filter(Boolean).join('\n\n').slice(0, 1000) || label;
  return {
    messaging_product: 'whatsapp',
    to,
    type: 'interactive',
    interactive: {
      type: 'button',
      body: { text: body },
      action: {
        buttons: [
          { type: 'reply', reply: { id: `y:${token}`, title: he ? 'כן, לשמור' : 'Yes, do it' } },
          { type: 'reply', reply: { id: `n:${token}`, title: he ? 'לא' : 'No' } },
        ],
      },
    },
  };
}

/** The Cloudflare API upload for the relay: the script plus its settings, as multipart form data. */
export function relayUploadForm(secrets: { appSecret: string; verifyToken: string; relaySecret: string }, withMigration: boolean): FormData {
  const metadata: Record<string, unknown> = {
    main_module: 'worker.js',
    compatibility_date: '2025-01-01',
    bindings: [
      { type: 'durable_object_namespace', name: 'BOX', class_name: 'Box' },
      { type: 'secret_text', name: 'APP_SECRET', text: secrets.appSecret },
      { type: 'secret_text', name: 'VERIFY_TOKEN', text: secrets.verifyToken },
      { type: 'secret_text', name: 'RELAY_SECRET', text: secrets.relaySecret },
    ],
  };
  if (withMigration) metadata.migrations = { new_tag: 'v1', new_sqlite_classes: ['Box'] };
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('worker.js', new Blob([RELAY_WORKER_SOURCE], { type: 'application/javascript+module' }), 'worker.js');
  return form;
}

// ---------- State ----------

function config(): Record<string, any> {
  return getStore().getState().connectorConfigs?.whatsapp_line || {};
}

function setConfig(patch: Record<string, unknown>): void {
  getStore().updateState((d) => {
    d.connectorConfigs.whatsapp_line = { ...(d.connectorConfigs.whatsapp_line || {}), ...patch };
  });
}

/** The two values Meta's webhook setup asks for, and the relay's own secret. Made once. */
export function lineSecrets(): { verifyToken: string; relaySecret: string } {
  const c = config();
  let verifyToken = typeof c.verifyToken === 'string' && c.verifyToken.length >= 16 ? c.verifyToken : '';
  let relaySecret = typeof c.relaySecret === 'string' && c.relaySecret.length >= 32 ? c.relaySecret : '';
  if (!verifyToken || !relaySecret) {
    verifyToken ||= crypto.randomBytes(12).toString('base64url');
    relaySecret ||= crypto.randomBytes(32).toString('base64url');
    setConfig({ verifyToken, relaySecret });
  }
  return { verifyToken, relaySecret };
}

export function webhookUrl(): string {
  const base = String(config().relayUrl || '').trim().replace(/\/+$/, '');
  return base ? `${base}/webhook` : '';
}

function ensureConversation(): string {
  const store = getStore();
  if (!store.getState().conversations.some((c) => c.id === WHATSAPP_LINE_CONVERSATION_ID)) {
    store.updateState((d) => {
      d.conversations.unshift({ id: WHATSAPP_LINE_CONVERSATION_ID, title: 'WhatsApp', createdAt: Date.now(), updatedAt: Date.now(), messages: [] });
    });
  }
  return WHATSAPP_LINE_CONVERSATION_ID;
}

const approvals = new Map<string, { conversationId: string; messageId: string; actionId: string; label: string }>();
let deps: Deps | null = null;
let running = false;
let loopId = 0;
let lastError = '';
let lastFromOwnerAt = 0;
let busy = Promise.resolve();

export function whatsappLineStatus(): { running: boolean; error?: string; lastMessageAt?: number } {
  return { running, error: lastError || undefined, lastMessageAt: lastFromOwnerAt || undefined };
}

// ---------- Meta and relay calls ----------

async function graph<T = any>(pathPart: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const c = config();
  const res = await fetch(`${GRAPH}/${pathPart}`, {
    method: init.method || 'GET',
    headers: { Authorization: `Bearer ${String(c.accessToken || '').trim()}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const data = (await res.json().catch(() => ({}))) as any;
  if (!res.ok) throw new Error(data?.error?.message || `WhatsApp HTTP ${res.status}`);
  return data as T;
}

async function relay<T = any>(pathPart: string, body?: unknown): Promise<T> {
  const c = config();
  const base = String(c.relayUrl || '').trim().replace(/\/+$/, '');
  const res = await fetch(`${base}${pathPart}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${lineSecrets().relaySecret}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  if (res.status === 401) throw new Error('The relay refused Hollo’s secret. Set up the relay again in Connections → WhatsApp line.');
  if (!res.ok) throw new Error(`Relay HTTP ${res.status}`);
  return (await res.json().catch(() => ({}))) as T;
}

export async function relayHealth(): Promise<{ ok: boolean; version?: number; error?: string }> {
  try {
    const r = await relay<{ ok?: boolean; version?: number }>('/health');
    return { ok: Boolean(r.ok), version: r.version };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

async function sendText(to: string, text: string): Promise<void> {
  const phoneId = String(config().phoneNumberId || '').trim();
  for (const part of chunkText(toWhatsappText(text || '…'))) {
    await graph(`${phoneId}/messages`, { method: 'POST', body: { messaging_product: 'whatsapp', to, type: 'text', text: { body: part, preview_url: false } } });
  }
}

/** Blue ticks plus "typing…" while Hollo thinks (Meta shows it for up to 25 seconds). */
async function markReadTyping(messageId: string): Promise<void> {
  const phoneId = String(config().phoneNumberId || '').trim();
  await graph(`${phoneId}/messages`, { method: 'POST', body: { messaging_product: 'whatsapp', status: 'read', message_id: messageId, typing_indicator: { type: 'text' } } }).catch(() => undefined);
}

async function downloadMedia(mediaId: string): Promise<Buffer> {
  const info = await graph<{ url: string }>(mediaId);
  const res = await fetch(info.url, { headers: { Authorization: `Bearer ${String(config().accessToken || '').trim()}` }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`download failed (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

export async function sendLineTest(): Promise<void> {
  const owner = String(config().ownerNumber || '').replace(/\D/g, '');
  if (!owner) throw new Error('Add your own WhatsApp number first.');
  await sendText(owner, `Hi! This is ${getStore().getState().assistantName || 'Hollo'}. Write to me here, or forward me messages from any group.`);
}

// ---------- Chat ----------

async function ask(to: string, text: string): Promise<void> {
  const handler = deps?.handlers.get('orion:sendMessage');
  if (!handler) return;
  const conversationId = ensureConversation();
  const reply = (await handler({ remote: true, sender: null, whatsapp: true }, { prompt: text, conversationId })) as ChatMessage | undefined;
  if (!reply) return;
  const sources = reply.sources?.length ? `\n\n${reply.sources.slice(0, 4).map((s, i) => `[${i + 1}] ${s.url}`).join('\n')}` : '';
  await sendText(to, `${reply.content}${sources}`);
  const he = /[֐-׿]/.test(reply.content);
  const phoneId = String(config().phoneNumberId || '').trim();
  for (const a of (reply.pendingActions || []).filter((x: PendingAction) => x.status === 'pending')) {
    const t = crypto.randomBytes(6).toString('base64url');
    approvals.set(t, { conversationId, messageId: reply.id, actionId: a.id, label: a.label });
    await graph(`${phoneId}/messages`, { method: 'POST', body: approvalMessage(to, a.label, a.preview, t, he) });
  }
}

async function answerButton(to: string, id: string): Promise<void> {
  const [yn, t] = id.split(':');
  const ref = approvals.get(t);
  if (!ref) {
    await sendText(to, 'This button has expired. Ask again.');
    return;
  }
  approvals.delete(t);
  const resolve = deps?.handlers.get('orion:resolveAction');
  const r = (await resolve?.({ remote: true, sender: null }, ref.conversationId, ref.messageId, ref.actionId, yn === 'y')) as { ok?: boolean; summary?: string; error?: string } | undefined;
  await sendText(to, yn === 'y' ? (r?.ok ? `✅ ${r.summary || ref.label}` : `⚠️ ${r?.error || r?.summary || 'That didn’t work.'}`) : `✖ Cancelled: ${ref.label}`);
  deps?.onChange();
}

const forwards = new ForwardBatch((items, note) => {
  const to = lastOwnerWaId;
  if (!to) return;
  busy = busy.then(() => ask(to, forwardPrompt(items, note))).catch((err) => console.warn('[Hollo whatsapp line]', err));
  // Longer than one trip to the relay, so words you add right after the forwards still count as your note
}, 2 * POLL_MS + 1000);
/** The owner's number as WhatsApp writes it (replies must go to exactly this) */
let lastOwnerWaId = '';

async function handle(msg: LineMessage): Promise<void> {
  const owner = String(config().ownerNumber || '');
  // Only you: anyone else who writes to the number gets nothing at all
  if (!sameNumber(msg.from, owner)) return;
  lastOwnerWaId = msg.from;
  lastFromOwnerAt = Math.max(lastFromOwnerAt, msg.at);
  // Past Meta's 24-hour window a plain reply can't be sent any more
  if (Date.now() - msg.at > WINDOW_MS) return;
  if (msg.kind === 'button' && msg.buttonId) return answerButton(msg.from, msg.buttonId);
  void markReadTyping(msg.id);
  let text = msg.text.trim();
  if (msg.kind === 'voice' && msg.mediaId) {
    try {
      const heard = await transcribeVoiceNote(await downloadMedia(msg.mediaId), 'ogg');
      if (heard === null) return sendText(msg.from, 'To hear voice notes, Hollo needs ffmpeg on the computer. Text works now.');
      if (!heard.trim()) return sendText(msg.from, 'I couldn’t hear anything in that one.');
      text = heard.trim();
      await sendText(msg.from, `🎙 ${text}`);
    } catch (err) {
      return sendText(msg.from, `I couldn't read the voice note: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (msg.kind === 'media' && !text) {
    if (msg.forwarded) return sendText(msg.from, 'I can read the text of forwarded messages and voice notes. For a picture or file, add a few words about it.');
    return;
  }
  if (!text) return;
  if (msg.forwarded) {
    forwards.add({ text, at: msg.at });
    return;
  }
  if (forwards.note(text)) return;
  await ask(msg.from, text);
}

async function loop(id: number): Promise<void> {
  while (running && id === loopId) {
    try {
      const { messages = [] } = await relay<{ messages?: Array<{ id: string; body: string }> }>('/pull');
      lastError = '';
      if (messages.length) {
        // Taken off the relay first, so a message is never answered twice
        await relay('/ack', { ids: messages.map((m) => m.id) });
        for (const row of messages) {
          let stored: any = null;
          try { stored = JSON.parse(row.body); } catch { /* skip */ }
          const msg = parseLineMessage(stored);
          if (!msg) continue;
          busy = busy.then(() => handle(msg)).catch((err) => console.warn('[Hollo whatsapp line]', err));
        }
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      deps?.onChange();
      if (/refused Hollo’s secret/.test(lastError)) {
        running = false;
        return;
      }
    }
    await new Promise((r) => setTimeout(r, lastError ? 15000 : POLL_MS));
  }
}

/** Start or stop to match the settings (call after the WhatsApp line's settings change). */
export function syncWhatsappLine(d?: Deps): void {
  if (d) deps = d;
  const c = config();
  const on = getStore().getState().connectorEnabled?.whatsapp_line === true
    && Boolean(String(c.relayUrl || '').trim() && String(c.accessToken || '').trim() && String(c.phoneNumberId || '').trim() && String(c.ownerNumber || '').replace(/\D/g, '').length >= 7);
  if (!on) {
    running = false;
    loopId += 1;
    return;
  }
  if (running) return;
  running = true;
  loopId += 1;
  void loop(loopId);
}

// ---------- Setting up the relay in your Cloudflare account ----------

async function cf<T = any>(apiToken: string, pathPart: string, init: { method?: string; body?: BodyInit; json?: unknown } = {}): Promise<T> {
  const res = await fetch(`https://api.cloudflare.com/client/v4${pathPart}`, {
    method: init.method || 'GET',
    headers: { Authorization: `Bearer ${apiToken}`, ...(init.json ? { 'Content-Type': 'application/json' } : {}) },
    body: init.json ? JSON.stringify(init.json) : init.body,
    signal: AbortSignal.timeout(30000),
  });
  const data = (await res.json().catch(() => ({}))) as { success?: boolean; result?: T; errors?: Array<{ message?: string }> };
  if (!res.ok || data.success === false) throw new Error(data.errors?.map((e) => e.message).filter(Boolean).join('; ') || `Cloudflare HTTP ${res.status}`);
  return data.result as T;
}

/**
 * Put the relay in your Cloudflare account with an API token you made there ("Edit Cloudflare
 * Workers" template). Hollo keeps the relay's address; the token is used once and not kept.
 */
export async function setUpRelay(apiToken: string, accountIdIn?: string): Promise<{ url: string; webhook: string; verifyToken: string }> {
  const token = apiToken.trim();
  if (!token) throw new Error('Paste a Cloudflare API token (template “Edit Cloudflare Workers”).');
  const appSecret = String(config().appSecret || '').trim();
  if (!appSecret) throw new Error('Add your Meta app secret first (Meta app → App settings → Basic → App secret).');
  let accountId = String(accountIdIn || '').trim();
  if (!accountId) {
    const accounts = await cf<Array<{ id: string }>>(token, '/accounts');
    if (!accounts?.length) throw new Error('This token can’t see a Cloudflare account. Use the “Edit Cloudflare Workers” template.');
    accountId = accounts[0].id;
  }
  const { verifyToken, relaySecret } = lineSecrets();
  const name = 'hollo-whatsapp-relay';
  const upload = (withMigration: boolean) => cf(token, `/accounts/${accountId}/workers/scripts/${name}`, { method: 'PUT', body: relayUploadForm({ appSecret, verifyToken, relaySecret }, withMigration) });
  try {
    await upload(true);
  } catch (err) {
    // Set up before: the storage already exists, so upload without creating it again
    if (!/migration|tag/i.test(err instanceof Error ? err.message : String(err))) throw err;
    await upload(false);
  }
  await cf(token, `/accounts/${accountId}/workers/scripts/${name}/subdomain`, { method: 'POST', json: { enabled: true } });
  const sub = await cf<{ subdomain?: string }>(token, `/accounts/${accountId}/workers/subdomain`).catch(() => ({ subdomain: '' }));
  if (!sub?.subdomain) throw new Error('Your Cloudflare account has no workers.dev address yet: open Workers & Pages in the Cloudflare dashboard once, then try again.');
  const url = `https://${name}.${sub.subdomain}.workers.dev`;
  setConfig({ relayUrl: url, cfAccountId: accountId });
  return { url, webhook: `${url}/webhook`, verifyToken };
}

// Coding jobs asked for from WhatsApp report back there when they end
onJobFinished((job: CodingJob) => {
  if (!running || !lastOwnerWaId || job.conversationId !== WHATSAPP_LINE_CONVERSATION_ID) return;
  const he = /[֐-׿]/.test(job.task);
  const text = job.status === 'done' ? `${he ? '✅ סיים' : '✅ Done'}: ${job.project}\n${job.summary || ''}` : `${he ? '⚠️ נעצר' : '⚠️ Stopped'}: ${job.project}`;
  void sendText(lastOwnerWaId, text).catch(() => undefined);
});
