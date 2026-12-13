/**
 * Forwarding to Hollo: messages you forward from a group or chat to your own Telegram bot or
 * WhatsApp line are collected for a moment (you often forward a few at once), then read together.
 * Hollo answers with what it found (events, reminders, tasks, payments) as actions that wait for
 * your OK, because requests from the phone never change anything on their own.
 *
 * Shared by the Telegram line and the WhatsApp line. The helpers here are pure and tested.
 */

export interface ForwardedItem {
  text: string;
  /** Who wrote it, when the app tells us (Telegram does; WhatsApp only says "forwarded") */
  from?: string;
  /** The group or channel it came from, when known */
  chat?: string;
  /** When it was first written (ms), when known */
  at?: number;
}

/** Telegram's forward info → who wrote it, where and when. Null when the message wasn't forwarded. */
export function telegramForwardOf(m: any): Omit<ForwardedItem, 'text'> | null {
  const o = m?.forward_origin;
  if (o && typeof o === 'object') {
    const at = typeof o.date === 'number' ? o.date * 1000 : undefined;
    const name = (u: any) => [u?.first_name, u?.last_name].filter(Boolean).join(' ').trim() || (u?.username ? `@${u.username}` : undefined);
    if (o.type === 'user') return { from: name(o.sender_user), at };
    if (o.type === 'hidden_user') return { from: String(o.sender_user_name || '').trim() || undefined, at };
    if (o.type === 'chat') return { from: o.author_signature || undefined, chat: o.sender_chat?.title || undefined, at };
    if (o.type === 'channel') return { from: o.author_signature || undefined, chat: o.chat?.title || undefined, at };
    return { at };
  }
  // Older Bot API fields
  if (m?.forward_date || m?.forward_from || m?.forward_from_chat || m?.forward_sender_name) {
    return {
      from: m.forward_sender_name || [m.forward_from?.first_name, m.forward_from?.last_name].filter(Boolean).join(' ') || undefined,
      chat: m.forward_from_chat?.title || undefined,
      at: m.forward_date ? m.forward_date * 1000 : undefined,
    };
  }
  return null;
}

function stamp(at: number): string {
  const d = new Date(at);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** The request Hollo's chat gets for a batch of forwarded messages (plus your own note, if any). */
export function forwardPrompt(items: ForwardedItem[], note = ''): string {
  const n = items.length;
  const head = [
    `I forwarded you ${n === 1 ? 'a message' : `${n} messages`} from my chats. Read ${n === 1 ? 'it' : 'them'} and find what I need to act on:`,
    'events and dates (calendar), reminders (things to bring or do, with a sensible time before), tasks, payments and deadlines.',
    'Reply in the language of the messages with a short list of what you found, and offer each one as an action for me to approve.',
    'Never save anything without my OK. Dates like "tomorrow" or "Thursday" are relative to when the message was written, when that is shown.',
    'If nothing needs action, say so in one short line.',
  ].join(' ');
  const body = items.map((it, i) => {
    const meta = [it.from && `from ${it.from}`, it.chat && `in ${it.chat}`, it.at && `written ${stamp(it.at)}`].filter(Boolean).join(', ');
    return `--- Message ${i + 1}${meta ? ` (${meta})` : ''} ---\n${it.text.trim()}`;
  }).join('\n\n');
  return `${head}${note.trim() ? `\n\nMy note: ${note.trim()}` : ''}\n\n${body}`;
}

/**
 * Collects forwards that arrive close together into one batch. A plain message you send while a
 * batch is open is your note on it ("only the trip") and sends the batch at once.
 */
export class ForwardBatch {
  private items: ForwardedItem[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  constructor(private readonly onFlush: (items: ForwardedItem[], note: string) => void, private readonly waitMs = 4000, private readonly max = 20) {}

  get open(): boolean {
    return this.items.length > 0;
  }

  add(item: ForwardedItem): void {
    if (!item.text.trim()) return;
    this.items.push(item);
    if (this.items.length >= this.max) return this.flush();
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), this.waitMs);
  }

  /** Your own words while forwards are waiting: true when they were taken as the note. */
  note(text: string): boolean {
    if (!this.open) return false;
    this.flush(text);
    return true;
  }

  flush(note = ''): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const items = this.items;
    this.items = [];
    if (items.length) this.onFlush(items, note);
  }
}
