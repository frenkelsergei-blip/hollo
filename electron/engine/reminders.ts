import type { Reminder } from '../types';

/**
 * Reminders at a clock time ("remind me half an hour before the game tomorrow at 22:00"). Pure, so it
 * can be tested on its own; reminderRunner.ts keeps them in the state, fires them and tells you.
 *
 * Not a Mac timer: a reminder is saved with the rest of Hollo's state, so it survives a restart, and one
 * that came due while Hollo was closed or the computer was asleep is delivered as soon as it is back.
 */

/** How far ahead a reminder can be set */
export const MAX_AHEAD_DAYS = 366;
/** Delivered this late (or more) counts as late: the text says when it was due */
export const LATE_AFTER_MS = 5 * 60_000;
/** Finished and cancelled reminders are kept this long, then dropped */
const KEEP_DONE_MS = 7 * 24 * 3600_000;

const HE = /[֐-׿]/;

/**
 * A clock time in the user's local time: "2026-12-09 22:00", "2026-12-09T22:00", with seconds, or a full
 * ISO time with a zone ("…Z", "+02:00"). A bare "22:00" or "9:30pm" is the next time that clock comes
 * round. Returns ms, or null if it can't be read.
 */
export function parseClock(input: unknown, now: Date): number | null {
  if (typeof input === 'number' && Number.isFinite(input)) return input > 1e11 ? input : null;
  const s = String(input ?? '').trim();
  if (!s) return null;
  // A zone is given: trust it
  if (/\d[T ]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?\s*(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    const t = Date.parse(s.replace(' ', 'T'));
    return Number.isFinite(t) ? t : null;
  }
  const full = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ,]+(\d{1,2})[:.](\d{2})(?::(\d{2}))?\s*(am|pm)?)?$/i);
  if (full) {
    const [, y, mo, d, h = '9', mi = '0', sec = '0', ampm] = full;
    const hour = to24(Number(h), ampm);
    if (hour === null) return null;
    const date = new Date(Number(y), Number(mo) - 1, Number(d), hour, Number(mi), Number(sec), 0);
    // new Date rolls 31 Feb over into March: that isn't the date that was asked for
    if (date.getMonth() !== Number(mo) - 1 || date.getDate() !== Number(d) || Number(mi) > 59) return null;
    return date.getTime();
  }
  const clock = s.match(/^(\d{1,2})[:.](\d{2})\s*(am|pm)?$/i) || s.match(/^(\d{1,2})\s*(am|pm)$/i);
  if (clock) {
    const hasMinutes = clock.length === 4;
    const hour = to24(Number(clock[1]), hasMinutes ? clock[3] : clock[2]);
    const minute = hasMinutes ? Number(clock[2]) : 0;
    if (hour === null || minute > 59) return null;
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute, 0, 0);
    if (date.getTime() <= now.getTime()) date.setDate(date.getDate() + 1);
    return date.getTime();
  }
  return null;
}

function to24(hour: number, ampm?: string): number | null {
  if (!Number.isInteger(hour)) return null;
  if (!ampm) return hour >= 0 && hour <= 23 ? hour : null;
  if (hour < 1 || hour > 12) return null;
  const pm = ampm.toLowerCase() === 'pm';
  return (hour % 12) + (pm ? 12 : 0);
}

export interface ReminderRequest {
  text: string;
  /** When to remind */
  at: number;
  /** The event's own time, when the reminder is "N minutes before" it */
  eventAt?: number;
}

/**
 * Reads the model's (or the screen's) params: {text, at, minutesBefore?} or {text, inMinutes}.
 * `at` is the clock time of the reminder, or of the event when minutesBefore is given — so the model
 * never has to do the arithmetic (it once turned "tomorrow 21:30" into a 1379-minute timer).
 */
export function readReminderParams(params: Record<string, unknown>, now: Date): ReminderRequest | { error: string } {
  const text = String(params.text ?? params.title ?? params.label ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const he = HE.test(text);
  if (!text) return { error: he ? 'על מה להזכיר?' : 'What should I remind you about?' };
  const before = Number(params.minutesBefore ?? 0);
  const inMinutes = Number(params.inMinutes ?? params.minutes);
  let at: number | null;
  let eventAt: number | undefined;
  if (params.at !== undefined && params.at !== null && String(params.at).trim()) {
    at = parseClock(params.at, now);
    if (at === null) {
      return { error: he ? `לא הבנתי את השעה "${String(params.at)}". תן תאריך ושעה, למשל 2026-12-09 21:30.`
        : `I couldn't read the time "${String(params.at)}". Give a date and time, like 2026-12-09 21:30.` };
    }
    if (Number.isFinite(before) && before > 0) {
      eventAt = at;
      at -= Math.round(before * 60_000);
    }
  } else if (Number.isFinite(inMinutes) && inMinutes > 0) {
    at = now.getTime() + Math.round(inMinutes * 60_000);
  } else {
    return { error: he ? 'מתי להזכיר?' : 'When should I remind you?' };
  }
  if (at <= now.getTime() - 60_000) {
    return { error: he ? `השעה ${whenText(at, true, now)} כבר עברה.` : `${whenText(at, false, now)} has already passed.` };
  }
  if (at > now.getTime() + MAX_AHEAD_DAYS * 24 * 3600_000) {
    return { error: he ? 'אפשר לקבוע תזכורת עד שנה קדימה.' : 'Reminders can be set up to a year ahead.' };
  }
  return { text, at: Math.max(at, now.getTime()), eventAt };
}

export function newReminder(req: ReminderRequest, opts: { conversationId?: string; now?: number; id?: string } = {}): Reminder {
  const createdAt = opts.now ?? Date.now();
  return {
    id: opts.id ?? `rem-${createdAt.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    text: req.text,
    at: req.at,
    eventAt: req.eventAt,
    createdAt,
    conversationId: opts.conversationId,
    lang: HE.test(req.text) ? 'he' : 'en',
    status: 'scheduled',
  };
}

/** The ones to deliver now: scheduled and due, oldest first */
export function dueReminders(list: Reminder[] | undefined, now: number): Reminder[] {
  return (list || []).filter((r) => r.status === 'scheduled' && r.at <= now).sort((a, b) => a.at - b.at);
}

export function upcomingReminders(list: Reminder[] | undefined): Reminder[] {
  return (list || []).filter((r) => r.status === 'scheduled').sort((a, b) => a.at - b.at);
}

/** Drops finished and cancelled reminders after a week */
export function pruneReminders(list: Reminder[] | undefined, now: number): Reminder[] {
  return (list || []).filter((r) => r.status === 'scheduled' || now - (r.firedAt || r.cancelledAt || r.at) < KEEP_DONE_MS);
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** "today at 21:30", "tomorrow at 21:30", "Thu 10 Dec at 21:30" (Hebrew: "היום ב־21:30"…) */
export function whenText(at: number, he: boolean, now = new Date()): string {
  const d = new Date(at);
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  if (sameDay(d, now)) return he ? `היום ב־${time}` : `today at ${time}`;
  if (sameDay(d, tomorrow)) return he ? `מחר ב־${time}` : `tomorrow at ${time}`;
  if (he) {
    const days = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
    return `ביום ${days[d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}${d.getFullYear() !== now.getFullYear() ? `.${d.getFullYear()}` : ''} ב־${time}`;
  }
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${days[d.getDay()]} ${d.getDate()} ${months[d.getMonth()]}${d.getFullYear() !== now.getFullYear() ? ` ${d.getFullYear()}` : ''} at ${time}`;
}

/** What Hollo says when it sets one */
export function setText(r: Reminder, now = new Date()): string {
  const he = r.lang === 'he';
  const before = r.eventAt ? Math.round((r.eventAt - r.at) / 60000) : 0;
  const event = before > 0 ? (he ? ` (${before} דקות לפני ${hhmm(r.eventAt!)})` : ` (${before} min before ${hhmm(r.eventAt!)})`) : '';
  return he
    ? `אזכיר לך ${whenText(r.at, true, now)}${event}: ${r.text}`
    : `I'll remind you ${whenText(r.at, false, now)}${event}: ${r.text}`;
}

/** The reminder itself, when it comes due (says so if it is late because Hollo was closed) */
export function dueText(r: Reminder, now: number): string {
  const he = r.lang === 'he';
  const late = now - r.at >= LATE_AFTER_MS;
  const lateLine = late ? (he ? `\n(היה אמור להגיע ${whenText(r.at, true, new Date(now))}, כשהאפליקציה הייתה סגורה)` : `\n(This was due ${whenText(r.at, false, new Date(now))}, while the app was closed.)`) : '';
  const event = r.eventAt && r.eventAt > now ? (he ? ` · מתחיל ב־${hhmm(r.eventAt)}` : ` · starts at ${hhmm(r.eventAt)}`) : '';
  return `${he ? 'תזכורת' : 'Reminder'}: ${r.text}${event}${lateLine}`;
}

function hhmm(at: number): string {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function listText(list: Reminder[] | undefined, he: boolean, now = new Date()): string {
  const up = upcomingReminders(list);
  if (!up.length) return he ? 'אין תזכורות פתוחות.' : 'No upcoming reminders.';
  return up.map((r) => `- ${whenText(r.at, he, now)}: ${r.text} (${r.id})`).join('\n');
}

/** A reminder by id, or by words of its text */
export function findReminder(list: Reminder[] | undefined, key: string): Reminder | undefined {
  const k = key.trim().toLowerCase();
  if (!k) return undefined;
  const up = upcomingReminders(list);
  return (list || []).find((r) => r.id === key.trim()) || up.find((r) => r.text.toLowerCase().includes(k));
}
