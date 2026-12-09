import type { ChatMessage, HolloAppState, Reminder } from '../types';
import { getStore } from '../store';
import { dueReminders, dueText, newReminder, nextAt, pruneReminders, readReminderParams } from './reminders';

/**
 * Keeps reminders and delivers them: a message in the chat it was set in (with a card), and through
 * main.ts a notification on this computer, a notice on the phone and a Telegram message.
 */

export interface ReminderDeps {
  onChange: () => void;
  onDue: (reminder: Reminder, text: string) => void;
}

let deps: ReminderDeps | null = null;
let timer: NodeJS.Timeout | null = null;

export function createReminder(params: Record<string, unknown>, conversationId?: string): Reminder | { error: string } {
  const req = readReminderParams(params, new Date());
  if ('error' in req) return req;
  const r = newReminder(req, { conversationId });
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
  const own = r.conversationId ? d.conversations.find((c) => c.id === r.conversationId && !c.private) : undefined;
  if (own) return own;
  const active = d.conversations.find((c) => c.id === d.activeConversationId && !c.private);
  return active || [...d.conversations].filter((c) => !c.private).sort((a, b) => b.updatedAt - a.updatedAt)[0];
}

/** Delivers everything that is due (also what came due while the app was closed). */
export function deliverDue(now = Date.now()): Reminder[] {
  const due = dueReminders(getStore().getState().reminders, now);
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
        content: [r.lang === 'he' ? 'הגיע הזמן ⏰' : 'It’s time ⏰', ...text.split('\n').slice(1)].join('\n'),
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

/** Wakes at the next reminder (at most a minute away, so a sleeping computer catches up soon after). */
function schedule(): void {
  if (!deps) return;
  if (timer) clearTimeout(timer);
  const next = (getStore().getState().reminders || []).filter((r) => r.status === 'scheduled').reduce((m, r) => Math.min(m, r.at), Infinity);
  const wait = Math.max(500, Math.min(60_000, next - Date.now()));
  timer = setTimeout(() => {
    timer = null;
    deliverDue();
    schedule();
  }, wait);
}

export function startReminders(d: ReminderDeps): void {
  deps = d;
  // What came due while the app was closed is delivered now
  deliverDue();
  schedule();
}

export function stopReminders(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  deps = null;
}
