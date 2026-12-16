import type { ChatMessage, HolloAppState, Reminder } from '../types';
import { getStore } from '../store';
import { dueReminders, dueText, newReminder, nextAt, pruneReminders, readReminderParams, repliedText } from './reminders';
import { featureMode } from './capabilities';

/**
 * Keeps reminders and delivers them: a message in the chat it was set in (with a card), and through
 * main.ts a notification on this computer, a notice on the phone and a Telegram message.
 */

export interface ReminderDeps {
  onChange: () => void;
  onDue: (reminder: Reminder, text: string) => void;
  /** "Unless they reply" reminders: did that chat write since the reminder was set? null = can't tell */
  checkReply?: (reminder: Reminder) => Promise<boolean | null>;
}

let deps: ReminderDeps | null = null;
let timer: NodeJS.Timeout | null = null;

export function createReminder(params: Record<string, unknown>, conversationId?: string, opts: { unlessReply?: Reminder['unlessReply']; plugin?: { id: string; name: string }; timer?: Reminder['timer']; private?: boolean } = {}): Reminder | { error: string } {
  const req = readReminderParams(params, new Date());
  if ('error' in req) return req;
  // The same reminder asked again (a second tap, a card and a chat both asking, a model retry) is the one
  // already set, not a second alert
  const same = (getStore().getState().reminders || []).find((x) => x.status === 'scheduled' && x.at === req.at
    && x.text.trim().toLowerCase() === req.text.trim().toLowerCase() && !x.repeat === !req.repeat && !x.timer && !opts.timer);
  if (same) return same;
  const r = newReminder(req, { conversationId, unlessReply: opts.unlessReply, plugin: opts.plugin, timer: opts.timer, private: opts.private });
  getStore().updateState((d) => {
    d.reminders = [...pruneReminders(d.reminders, Date.now()), r];
  });
  deps?.onChange();
  // A reminder for a minute from now shouldn't wait for the next tick
  schedule();
  return r;
}

export function cancelReminder(id: string): Reminder | null {
  let out: Reminder | null = null;
  getStore().updateState((d) => {
    const r = (d.reminders || []).find((x) => x.id === id);
    if (!r || r.status !== 'scheduled') return;
    r.status = 'cancelled';
    r.cancelledAt = Date.now();
    out = { ...r };
  });
  if (out) deps?.onChange();
  return out;
}

/** The chat it was set in, unless that's gone or private; otherwise the chat you used last. */
function targetConversation(d: HolloAppState, r: Reminder) {
  const own = r.conversationId ? d.conversations.find((c) => c.id === r.conversationId && (!c.private || r.private)) : undefined;
  if (own) return own;
  // One set in a private chat goes back there only, never into another chat
  if (r.private) return undefined;
  const active = d.conversations.find((c) => c.id === d.activeConversationId && !c.private);
  return active || [...d.conversations].filter((c) => !c.private).sort((a, b) => b.updatedAt - a.updatedAt)[0];
}

/** Delivers everything that is due (also what came due while the app was closed). */
export function deliverDue(now = Date.now(), opts: { waitForReplyChecks?: boolean } = {}): Reminder[] {
  // At start, "unless they reply" ones wait for their check (async), the rest come at once
  const due = dueReminders(getStore().getState().reminders, now).filter((r) => !(opts.waitForReplyChecks && r.unlessReply && deps?.checkReply));
  if (!due.length) return [];
  const delivered: Array<{ r: Reminder; text: string }> = [];
  getStore().updateState((d) => {
    for (const item of due) {
      const r = (d.reminders || []).find((x) => x.id === item.id);
      if (!r || r.status !== 'scheduled') continue;
      const text = dueText(r, now);
      delivered.push({ r: { ...r }, text });
      const firedFor = { at: r.at, eventAt: r.eventAt };
      r.firedAt = now;
      if (r.repeat) {
        // Comes back: once for all the times missed while the app was closed, then the next one
        const next = nextAt(r.repeat, r.at, now, r.repeat.every === 'minutes' ? { from: d.privacy?.quietFrom, to: d.privacy?.quietTo } : undefined);
        if (next === null) r.status = 'done';
        else {
          if (r.eventAt !== undefined) r.eventAt = next + (r.eventAt - r.at);
          r.at = next;
        }
      } else {
        r.status = 'done';
      }
      const conv = targetConversation(d, r);
      if (!conv) continue;
      const msg: ChatMessage = {
        id: `msg-reminder-${crypto.randomUUID()}`,
        role: 'assistant',
        timestamp: now,
        // The card shows what and when; the message says it's time (and why it's late, if it is)
        content: [`${r.timer ? (r.lang === 'he' ? 'הטיימר נגמר ⏲' : 'Time’s up ⏲') : r.lang === 'he' ? 'הגיע הזמן ⏰' : 'It’s time ⏰'}${r.pluginName ? ` (${r.pluginName})` : ''}`, ...text.split('\n').slice(1)].join('\n'),
        reminder: { id: r.id, text: r.text, at: firedFor.at, eventAt: firedFor.eventAt, ...(r.repeat ? { repeat: r.repeat } : {}), status: 'due' },
      };
      conv.messages.push(msg);
      conv.updatedAt = now;
    }
    d.reminders = pruneReminders(d.reminders, now);
  });
  if (!delivered.length) return [];
  deps?.onChange();
  for (const { r, text } of delivered) {
    try {
      deps?.onDue(r, text);
    } catch (err) {
      console.warn('[Hollo reminders] notify:', err);
    }
  }
  return delivered.map((x) => x.r);
}

/**
 * Before delivering: an "unless they reply" reminder whose chat did write is closed with a quiet line
 * in the chat (no notification). When the chat can't be read, the reminder comes as usual.
 */
export async function settleReplied(now = Date.now()): Promise<Reminder[]> {
  const check = deps?.checkReply;
  if (!check) return [];
  const waiting = dueReminders(getStore().getState().reminders, now).filter((r) => r.unlessReply);
  const replied: Reminder[] = [];
  for (const r of waiting) {
    let answer: boolean | null = null;
    try {
      answer = await check(r);
    } catch (err) {
      console.warn('[Hollo reminders] reply check:', err);
    }
    if (answer === true) replied.push(r);
  }
  if (!replied.length) return [];
  getStore().updateState((d) => {
    for (const item of replied) {
      const r = (d.reminders || []).find((x) => x.id === item.id);
      if (!r || r.status !== 'scheduled') continue;
      r.status = 'done';
      r.firedAt = now;
      const conv = targetConversation(d, r);
      if (!conv) continue;
      conv.messages.push({ id: `msg-reminder-${crypto.randomUUID()}`, role: 'assistant', timestamp: now, content: repliedText(r) });
      conv.updatedAt = now;
    }
  });
  deps?.onChange();
  return replied;
}

async function tick(): Promise<void> {
  // Settings → Features → Reminders off: nothing goes off until it is back on (then late ones catch up)
  if (featureMode(getStore().getState().capabilities, 'reminders') === 'off') return;
  await settleReplied();
  deliverDue();
}

/** Wakes at the next reminder (at most a minute away, so a sleeping computer catches up soon after). */
function schedule(): void {
  if (!deps) return;
  if (timer) clearTimeout(timer);
  const next = (getStore().getState().reminders || []).filter((r) => r.status === 'scheduled').reduce((m, r) => Math.min(m, r.at), Infinity);
  const wait = Math.max(500, Math.min(60_000, next - Date.now()));
  timer = setTimeout(() => {
    timer = null;
    void tick().finally(schedule);
  }, wait);
}

export function startReminders(d: ReminderDeps): void {
  deps = d;
  // What came due while the app was closed is delivered now
  deliverDue(Date.now(), { waitForReplyChecks: true });
  void tick().finally(schedule);
}

export function stopReminders(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  deps = null;
}
