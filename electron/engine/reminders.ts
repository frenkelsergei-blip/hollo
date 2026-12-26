import type { Reminder, ReminderRepeat } from '../types';
import { inQuietHours } from './quietHours';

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
  repeat?: ReminderRepeat;
  /** "unless <name> replies": the chat name as the user said it (main resolves it to a chat) */
  unlessReplyFrom?: string;
}

/** "if Dani doesn't reply", "אם דני לא עונה": a follow-up on a reply, not a plain reminder or a web watch */
export const NO_REPLY_RE = /\b(?:doesn'?t|does not|hasn'?t|has not|didn'?t|did not|don'?t|do not|haven'?t|have not|won'?t|will not)\s+(?:yet\s+)?(?:reply|replied|answer(?:ed)?|respond(?:ed)?|write back|written back|get back|gotten back|got back)\b|\bno (?:reply|answer|response) from\b|לא\s+(?:עונה|עונים|ענה|ענתה|ענו|יענה|תענה|יענו|חוזר|חוזרת|חזר|חזרה|יחזור|תחזור|הגיב|הגיבה|מגיב|מגיבה)(?=[\s,.!?]|$)|אין\s+(?:עדיין\s+)?תשובה\s+מ/i;

/** Did the chat write after `since`? (its own messages, not mine) */
export function repliedAfter(msgs: Array<{ fromMe: boolean; at: number }>, since: number): boolean {
  return msgs.some((m) => !m.fromMe && m.at > since);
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
  const hasAt = params.at !== undefined && params.at !== null && String(params.at).trim() !== '';
  const repeatRead = readRepeat(params, hasAt ? parseClock(params.at, now) ?? now.getTime() : now.getTime(), he, now);
  if (repeatRead && 'error' in repeatRead) return repeatRead;
  const repeat = repeatRead || undefined;
  if (hasAt) {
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
  } else if (repeat?.every === 'minutes') {
    at = now.getTime() + repeat.minutes! * 60_000;
  } else {
    return { error: he ? 'מתי להזכיר?' : 'When should I remind you?' };
  }
  if (repeat) {
    // The first time is the first one that fits the schedule ("every Sunday" set on a Wednesday),
    // and one already past today moves on to the next instead of being refused
    const first = firstAt(repeat, at, now.getTime());
    if (first === null) return { error: he ? 'אין מועד שמתאים לחזרה הזאת.' : 'No time fits that repeat.' };
    if (eventAt !== undefined) eventAt += first - at;
    at = first;
  }
  if (at <= now.getTime() - 60_000) {
    return { error: he ? `השעה ${whenText(at, true, now)} כבר עברה.` : `${whenText(at, false, now)} has already passed.` };
  }
  if (at > now.getTime() + MAX_AHEAD_DAYS * 24 * 3600_000) {
    return { error: he ? 'אפשר לקבוע תזכורת עד שנה קדימה.' : 'Reminders can be set up to a year ahead.' };
  }
  const unlessReplyFrom = String(params.unlessReplyFrom ?? params.ifNoReplyFrom ?? '').trim().slice(0, 80) || undefined;
  if (unlessReplyFrom && repeat) return { error: he ? 'תזכורת "אם לא ענו" היא חד־פעמית. תן שעה אחת.' : 'An "if they haven\'t replied" reminder is a one-time one. Give one time.' };
  return { text, at: Math.max(at, now.getTime()), eventAt, repeat, ...(unlessReplyFrom ? { unlessReplyFrom } : {}) };
}

// ---------- Repeating reminders ("every Sunday at 08:00", "every 3 hours") ----------

/** An interval reminder can't come more often than this */
export const MIN_REPEAT_MINUTES = 15;

const DAY_NAMES: Array<[RegExp, number]> = [
  [/^(?:sun(?:day)?|su|א|ראשון|יום ראשון|א׳|א')$/i, 0],
  [/^(?:mon(?:day)?|mo|ב|שני|יום שני|ב׳|ב')$/i, 1],
  [/^(?:tue(?:s(?:day)?)?|tu|ג|שלישי|יום שלישי|ג׳|ג')$/i, 2],
  [/^(?:wed(?:nesday)?|we|ד|רביעי|יום רביעי|ד׳|ד')$/i, 3],
  [/^(?:thu(?:rs(?:day)?)?|th|ה|חמישי|יום חמישי|ה׳|ה')$/i, 4],
  [/^(?:fri(?:day)?|fr|ו|שישי|יום שישי|ו׳|ו')$/i, 5],
  [/^(?:sat(?:urday)?|sa|ש|שבת|יום שבת|ש׳|ש')$/i, 6],
];

function dayIndex(word: string): number | null {
  const w = word.trim();
  if (/^[0-6]$/.test(w)) return Number(w);
  for (const [re, i] of DAY_NAMES) if (re.test(w)) return i;
  return null;
}

/** "sun,tue", ["Sunday","Tuesday"], "ראשון ושלישי" → [0, 2]; null if any word isn't a day */
export function readDays(input: unknown): number[] | null {
  const words = Array.isArray(input) ? input.map(String) : String(input ?? '').split(/\s*(?:,|\/|\+|&|\band\b|\s+ו(?=\S)|\s)\s*/i);
  const days = words.map((w) => w.trim()).filter(Boolean).map(dayIndex);
  if (!days.length || days.some((d) => d === null)) return null;
  return [...new Set(days as number[])].sort((a, b) => a - b);
}

/**
 * The repeat in the model's params: repeat = "daily" | "weekdays" | "weekly" | "monthly" | "yearly" |
 * "hourly" | "every 3 hours" | "sun,tue" (or an object like the saved one), days = weekdays for weekly,
 * everyMinutes / everyHours for intervals, until = last date. Weekdays follow the user's week: Sunday to
 * Thursday for Hebrew, Monday to Friday otherwise. null when there is no repeat.
 */
export function readRepeat(params: Record<string, unknown>, at: number, he: boolean, now: Date): ReminderRepeat | { error: string } | null {
  const raw = params.repeat;
  const everyMinutes = Number(params.everyMinutes ?? (params.everyHours !== undefined ? Number(params.everyHours) * 60 : NaN));
  const until = params.until !== undefined && params.until !== null && String(params.until).trim() ? parseClock(/^\d{4}-\d{1,2}-\d{1,2}$/.test(String(params.until).trim()) ? `${String(params.until).trim()} 23:59` : params.until, now) : undefined;
  if (until === null) return { error: he ? `לא הבנתי עד מתי ("${String(params.until)}").` : `I couldn't read the end date "${String(params.until)}".` };
  const base = new Date(at);
  const fin = (r: ReminderRepeat): ReminderRepeat | { error: string } => {
    if (r.every === 'minutes' && !(Number(r.minutes) >= MIN_REPEAT_MINUTES)) {
      return { error: he ? `אפשר לחזור לכל היותר כל ${MIN_REPEAT_MINUTES} דקות.` : `A reminder can repeat at most every ${MIN_REPEAT_MINUTES} minutes.` };
    }
    if (r.every === 'week' && !r.days?.length) r.days = [base.getDay()];
    if (r.every === 'month' || r.every === 'year') r.dayOfMonth = r.dayOfMonth ?? base.getDate();
    if (r.every === 'year') r.month = r.month ?? base.getMonth();
    return until ? { ...r, until } : r;
  };
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const o = raw as Partial<ReminderRepeat>;
    if (!o.every || !['day', 'week', 'month', 'year', 'minutes'].includes(o.every)) return { error: he ? 'לא הבנתי כל כמה לחזור.' : "I couldn't read how often to repeat." };
    return fin({ ...o, every: o.every, days: o.days ? readDays(o.days) || undefined : undefined });
  }
  const daysParam = params.days !== undefined ? readDays(params.days) : undefined;
  if (daysParam === null) return { error: he ? `לא הבנתי את הימים "${String(params.days)}".` : `I couldn't read the days "${String(params.days)}".` };
  const s = String(raw ?? '').trim().toLowerCase().replace(/^every\s+day$/, 'daily').replace(/^כל\s+/, 'כל ');
  if (!s) {
    if (Number.isFinite(everyMinutes) && everyMinutes > 0) return fin({ every: 'minutes', minutes: Math.round(everyMinutes) });
    if (daysParam) return fin({ every: 'week', days: daysParam });
    return null;
  }
  if (/^(?:none|once|no|never|false|פעם אחת)$/.test(s)) return null;
  if (/^(?:daily|day|days|כל יום|יומי|יומית|every\s*day)$/.test(s)) return fin({ every: 'day' });
  if (/^(?:weekdays?|workdays?|work days|business days|ימי חול|ימי עבודה|ימי חול בלבד)$/.test(s)) return fin({ every: 'week', days: he ? [0, 1, 2, 3, 4] : [1, 2, 3, 4, 5] });
  if (/^(?:weekends?|סופ"ש|סוף שבוע|סופי שבוע)$/.test(s)) return fin({ every: 'week', days: he ? [5, 6] : [0, 6] });
  if (/^(?:weekly|week|every week|כל שבוע|שבועי|שבועית)$/.test(s)) return fin({ every: 'week', days: daysParam || undefined });
  if (/^(?:monthly|month|every month|כל חודש|חודשי|חודשית)$/.test(s)) return fin({ every: 'month' });
  if (/^(?:yearly|annually|annual|year|every year|כל שנה|שנתי|שנתית)$/.test(s)) return fin({ every: 'year' });
  if (/^(?:hourly|every hour|כל שעה)$/.test(s)) return fin({ every: 'minutes', minutes: 60 });
  const interval = s.match(/^(?:every|כל)\s+(\d+(?:\.\d+)?)\s*(minutes?|mins?|hours?|hrs?|דקות|שעות)$/);
  if (interval) return fin({ every: 'minutes', minutes: Math.round(Number(interval[1]) * (/^(?:h|ש)/.test(interval[2]) ? 60 : 1)) });
  if (/^(?:minutes|interval)$/.test(s) && Number.isFinite(everyMinutes)) return fin({ every: 'minutes', minutes: Math.round(everyMinutes) });
  const named = readDays(s.replace(/^(?:every|כל|בימי|ימי)\s+/, ''));
  if (named) return fin({ every: 'week', days: named });
  return { error: he ? `לא הבנתי כל כמה לחזור ("${String(raw)}").` : `I couldn't read how often to repeat ("${String(raw)}").` };
}

function lastDayOfMonth(y: number, m: number): number {
  return new Date(y, m + 1, 0).getDate();
}

function fits(r: ReminderRepeat, d: Date): boolean {
  switch (r.every) {
    case 'day': return true;
    case 'week': return (r.days || []).includes(d.getDay());
    case 'month': return d.getDate() === Math.min(r.dayOfMonth || 1, lastDayOfMonth(d.getFullYear(), d.getMonth()));
    case 'year': return d.getMonth() === (r.month ?? 0) && d.getDate() === Math.min(r.dayOfMonth || 1, lastDayOfMonth(d.getFullYear(), d.getMonth()));
    default: return false;
  }
}

/**
 * The next time after `after`, at the clock time of `anchor` (intervals: anchor + n × minutes, skipping
 * quiet hours when given). null when the repeat has ended.
 */
export function nextAt(r: ReminderRepeat, anchor: number, after: number, quiet?: { from?: string; to?: string }): number | null {
  let next: number | null = null;
  if (r.every === 'minutes') {
    const step = Math.max(MIN_REPEAT_MINUTES, r.minutes || 60) * 60_000;
    let t = anchor + Math.max(1, Math.ceil((after - anchor + 1) / step)) * step;
    if (anchor > after) t = anchor;
    // "Every 3 hours, drink water" shouldn't ring at 3 a.m.
    for (let i = 0; i < 400 && quiet?.from && quiet?.to && inQuietHours(quiet.from, quiet.to, new Date(t)); i++) t += step;
    next = t;
  } else {
    const a = new Date(anchor);
    const start = new Date(Math.max(after, 0));
    for (let i = 0; i <= 800; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i, a.getHours(), a.getMinutes(), 0, 0);
      if (d.getTime() > after && fits(r, d)) { next = d.getTime(); break; }
    }
  }
  if (next === null || (r.until && next > r.until)) return null;
  return next;
}

/** The first time that fits, at or after `at` (never before `now`) */
export function firstAt(r: ReminderRepeat, at: number, now: number): number | null {
  if (r.every === 'minutes') return at >= now - 60_000 ? at : nextAt(r, at, now);
  return nextAt(r, at, Math.max(at, now) - 1);
}

const HE_DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const EN_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const EN_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "every Sunday at 08:00", "Sun–Thu at 07:30", "every 3 hours" (Hebrew: "כל יום ראשון ב־08:00"…) */
export function repeatText(r: ReminderRepeat, at: number, he: boolean): string {
  const time = hhmm(at);
  const days = r.days || [];
  const range = (list: number[]) => list.length > 2 && list.every((d, i) => i === 0 || d === list[i - 1] + 1);
  switch (r.every) {
    case 'minutes': {
      const m = r.minutes || 60;
      if (m % 60 === 0) {
        const h = m / 60;
        return he ? (h === 1 ? 'כל שעה' : h === 2 ? 'כל שעתיים' : `כל ${h} שעות`) : h === 1 ? 'every hour' : `every ${h} hours`;
      }
      return he ? `כל ${m} דקות` : `every ${m} minutes`;
    }
    case 'day': return he ? `כל יום ב־${time}` : `every day at ${time}`;
    case 'week':
      if (days.length === 1) return he ? `כל יום ${HE_DAYS[days[0]]} ב־${time}` : `every ${EN_DAYS[days[0]]} at ${time}`;
      if (range(days)) return he ? `בימים ${HE_DAYS[days[0]]} עד ${HE_DAYS[days[days.length - 1]]} ב־${time}` : `${EN_SHORT[days[0]]}–${EN_SHORT[days[days.length - 1]]} at ${time}`;
      return he ? `בימי ${days.map((d) => HE_DAYS[d]).join(', ')} ב־${time}` : `every ${days.map((d) => EN_SHORT[d]).join(', ')} at ${time}`;
    case 'month': return he ? `כל חודש ב־${r.dayOfMonth} לחודש ב־${time}` : `every month on day ${r.dayOfMonth} at ${time}`;
    case 'year': {
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      return he ? `כל שנה ב־${r.dayOfMonth}.${(r.month ?? 0) + 1} ב־${time}` : `every year on ${r.dayOfMonth} ${months[r.month ?? 0]} at ${time}`;
    }
    default: return '';
  }
}

export function newReminder(req: ReminderRequest, opts: { conversationId?: string; now?: number; id?: string; unlessReply?: Reminder['unlessReply']; plugin?: { id: string; name: string }; timer?: Reminder['timer']; private?: boolean } = {}): Reminder {
  const createdAt = opts.now ?? Date.now();
  return {
    id: opts.id ?? `rem-${createdAt.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    text: req.text,
    at: req.at,
    eventAt: req.eventAt,
    ...(req.repeat ? { repeat: req.repeat } : {}),
    ...(opts.unlessReply ? { unlessReply: opts.unlessReply } : {}),
    ...(opts.plugin ? { pluginId: opts.plugin.id, pluginName: opts.plugin.name } : {}),
    ...(opts.timer ? { timer: opts.timer } : {}),
    ...(opts.private ? { private: true } : {}),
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
  if (r.repeat) {
    return he
      ? `אזכיר לך ${repeatText(r.repeat, r.at, true)}${event}, בפעם הראשונה ${whenText(r.at, true, now)}: ${r.text}`
      : `I'll remind you ${repeatText(r.repeat, r.at, false)}${event}, first ${whenText(r.at, false, now)}: ${r.text}`;
  }
  if (r.unlessReply) {
    return he
      ? `אם ${r.unlessReply.chatName} לא יענו עד ${whenText(r.at, true, now)}, אזכיר לך: ${r.text}`
      : `If ${r.unlessReply.chatName} hasn't replied by ${whenText(r.at, false, now)}, I'll remind you: ${r.text}`;
  }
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
  if (r.timer) return `${he ? 'טיימר' : 'Timer'}: ${r.text} (${r.timer.minutes} ${he ? 'דק׳' : 'min'})${lateLine}`;
  const noReply = r.unlessReply ? (he ? `\nאין עדיין תשובה מ־${r.unlessReply.chatName}.` : `\n${r.unlessReply.chatName} hasn't replied yet.`) : '';
  return `${he ? 'תזכורת' : 'Reminder'}: ${r.text}${event}${noReply}${lateLine}`;
}

/** The quiet note in the chat when the reply came and the reminder wasn't needed */
export function repliedText(r: Reminder): string {
  const name = r.unlessReply?.chatName || '';
  return r.lang === 'he' ? `${name} ענו, אז לא הזכרתי: ${r.text}` : `${name} replied, so no reminder: ${r.text}`;
}

function hhmm(at: number): string {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function listText(list: Reminder[] | undefined, he: boolean, now = new Date()): string {
  const up = upcomingReminders(list);
  if (!up.length) return he ? 'אין תזכורות פתוחות.' : 'No upcoming reminders.';
  return up.map((r) => `- ${whenText(r.at, he, now)}${r.repeat ? ` (${repeatText(r.repeat, r.at, he)})` : ''}: ${r.text} (${r.id})`).join('\n');
}

/** A reminder by id, or by words of its text */
export function findReminder(list: Reminder[] | undefined, key: string): Reminder | undefined {
  const k = key.trim().toLowerCase();
  if (!k) return undefined;
  const up = upcomingReminders(list);
  return (list || []).find((r) => r.id === key.trim()) || up.find((r) => r.text.toLowerCase().includes(k));
}

// ---------- "Remind me …" read in code (the model got the arithmetic and the tool wrong) ----------

const NUM_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, ten: 10, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty-five': 45,
  'אחת': 1, 'אחד': 1, 'שתי': 2, 'שני': 2, 'שתיים': 2, 'שלוש': 3, 'שלושה': 3, 'ארבע': 4, 'חמש': 5, 'עשר': 10, 'עשרה': 10, 'רבע': 15, 'עשרים': 20, 'שלושים': 30,
};

/** "half an hour", "an hour and a half", "20 minutes", "2 hours", "חצי שעה", "שעתיים", "רבע שעה", "10 דקות" → minutes */
const DURATION = String.raw`(?:half an hour|an hour and a half|(?:a |one )?quarter of an hour|(?:\d+(?:[.,]\d+)?|a|an|one|two|three|four|five|ten|fifteen|twenty|thirty|forty|forty-five)\s*(?:minutes?|mins?|hours?|hrs?|h)\b|חצי שעה|שעה וחצי|רבע שעה|שעתיים|שעה|(?:\d+|אחת|אחד|שתי|שני|שלוש|שלושה|ארבע|חמש|עשר|עשרה|עשרים|שלושים)\s*(?:דקות|דקה|דק'|שעות))`;

export function durationMinutes(s: string): number | null {
  const t = s.trim().toLowerCase();
  if (/^half an hour$|^חצי שעה$/.test(t)) return 30;
  if (/^an hour and a half$|^שעה וחצי$/.test(t)) return 90;
  if (/quarter of an hour$|^רבע שעה$/.test(t)) return 15;
  if (t === 'שעתיים') return 120;
  if (t === 'שעה') return 60;
  const m = t.match(/^(\S+)\s*(minutes?|mins?|hours?|hrs?|h|דקות|דקה|דק'|שעות)$/);
  if (!m) return null;
  const n = /^\d/.test(m[1]) ? Number(m[1].replace(',', '.')) : NUM_WORDS[m[1]];
  if (!Number.isFinite(n) || n <= 0) return null;
  return /^(h|hours?|hrs?|שעות)$/.test(m[2]) ? Math.round(n * 60) : Math.round(n);
}

const REMIND = /^(?:(?:hey|hi|ok|okay)\s+)?(?:[\p{L}]+[,،]\s*)?(?:please\s+|can you\s+|could you\s+|בבקשה\s+)?(?:remind me|set (?:a|me a) reminder|תזכיר לי|תזכירי לי|תזכירו לי|הזכר לי)(?=[\s,:]|$)[\s,:]*/iu;

/**
 * A reminder request that code can read on its own, or null (then the model handles it):
 *   "remind me in 2 minutes to test"                       → in 2 min, "test"
 *   "remind me at 05:39" / "remind me to call mom tomorrow at 9am"
 *   "remind me half an hour before Arsenal vs Real Madrid (tomorrow at 22:00)" → 21:30, event 22:00
 *   "תזכיר לי חצי שעה לפני המשחק מחר ב-22:00" / "תזכיר לי בעוד 10 דקות להוציא כביסה"
 * Common repeats (every day, every Sunday, weekdays, every N hours) come back with `repeat`; rarer ones (monthly, "until…") go to the model: null.
 */
export function parseReminderIntent(input: string, now: Date): ReminderRequest | null {
  const message = input.replace(/\s+/g, ' ').trim();
  const head = message.match(REMIND);
  if (!head) return null;
  let rest = ` ${message.slice(head[0].length)} `;
  // "If X doesn't reply" goes to the model
  if (NO_REPLY_RE.test(message)) return null;
  const he = HE.test(message);
  // The common repeats ("every Sunday at 20:00", "כל יום ב-8", "כל שעתיים") are read here: a small local
  // model often answered them with words and no tool call. Rarer ones (monthly, "until…") go to the model.
  const taken = takeRepeat(rest, he);
  const repeat = taken?.repeat;
  if (taken) rest = taken.rest;
  if (!repeat && /\b(every|each|daily|weekly|weekdays?|weekends?|hourly|monthly|yearly|annually|on (?:mon|tues|wednes|thurs|fri|satur|sun)days)\b|(?:^|\s)כל\s|בכל |בימי |פעם ב|ימי חול|ימי עבודה/i.test(rest)) return null;

  // which day
  let dayOffset: number | null = null;
  rest = rest.replace(/[\s(](?:tomorrow(?: (?:morning|evening|night))?|מחר(?: ב?(?:בוקר|ערב|לילה))?)(?=[\s,.)!?]|$)/i, () => { dayOffset = 1; return ' '; });
  rest = rest.replace(/[\s(](?:today|tonight|this (?:morning|afternoon|evening)|היום|הערב|הלילה)(?=[\s,.)!?]|$)/i, () => { dayOffset ??= 0; return ' '; });

  // "in 20 minutes" / "בעוד 20 דקות"
  let inMinutes: number | null = null;
  rest = rest.replace(new RegExp(String.raw`\s(?:in|after|בעוד|עוד)\s+(${DURATION})(?=[\s,.)!?]|$)`, 'iu'), (_m, d: string) => { inMinutes = durationMinutes(d); return ' '; });

  // "half an hour before" / "חצי שעה לפני"
  let before = 0;
  rest = rest.replace(new RegExp(String.raw`\s(${DURATION})\s+(?:before|ahead of|prior to|לפני)(?=\s)`, 'iu'), (_m, d: string) => { before = durationMinutes(d) || 0; return ' '; });

  // the clock time: "at 22:00", "at 9pm", "ב-22:00", "בשעה 9", a bare "22:00"
  let clock: { h: number; m: number } | null = null;
  const take = (h: number, m: number, ampm?: string) => {
    const hour = to24(h, ampm);
    if (hour === null || m > 59) return false;
    clock = { h: hour, m };
    return true;
  };
  const patterns: RegExp[] = [
    /\s(?:at|@|by)\s+(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?(?=[\s,.)!?]|$)/i,
    /\s(?:בשעה|ב[-־]?|עד)\s*(\d{1,2})(?:[:.](\d{2}))?(?=[\s,.)!?]|$)/,
    /\s\(?(\d{1,2})[:.](\d{2})\s*(am|pm)?\)?(?=[\s,.)!?]|$)/i,
    /\s(\d{1,2})\s*(am|pm)(?=[\s,.)!?]|$)/i,
  ];
  for (const re of patterns) {
    const m = rest.match(re);
    if (!m) continue;
    const ok = re === patterns[3] ? take(Number(m[1]), 0, m[2]) : take(Number(m[1]), Number(m[2] ?? 0), m[3]);
    if (ok) {
      rest = rest.replace(m[0], ' ');
      break;
    }
  }

  let at: number;
  let eventAt: number | undefined;
  if (repeat) {
    if (inMinutes || before) return null; // "every day, in 10 minutes" / "every Sunday, 30 min before": the model can ask
    if (repeat.every === 'minutes') {
      at = clock
        ? new Date(now.getFullYear(), now.getMonth(), now.getDate(), (clock as { h: number }).h, (clock as { m: number }).m, 0, 0).getTime()
        : now.getTime() + repeat.minutes! * 60_000;
    } else {
      if (!clock) return null; // "every Sunday" with no time: the model asks what time
      const { h, m } = clock as { h: number; m: number };
      const first = firstAt(repeat, new Date(now.getFullYear(), now.getMonth(), now.getDate() + (dayOffset ?? 0), h, m, 0, 0).getTime(), now.getTime());
      if (first === null) return null;
      at = first;
    }
  } else if (inMinutes) {
    if (clock || before) return null; // "in 10 minutes at 22:00": unclear, the model can ask
    at = now.getTime() + (inMinutes as number) * 60_000;
  } else if (clock) {
    const { h, m } = clock as { h: number; m: number };
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (dayOffset ?? 0), h, m, 0, 0);
    // "at 9" with no day, and 9:00 has passed today: the next 9:00
    if (dayOffset === null && day.getTime() <= now.getTime() - before * 60_000) day.setDate(day.getDate() + 1);
    eventAt = before ? day.getTime() : undefined;
    at = day.getTime() - before * 60_000;
  } else {
    return null;
  }
  if (at <= now.getTime() - 60_000 && !(repeat?.every === 'minutes')) return null;

  const text = rest
    .replace(/[()[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:(?:to|about|that|of|for|on)\s+)+/i, '')
    .replace(/^(?:על|ש|כי)\s+/, '')
    .replace(/^(?:the)\s+/i, '')
    .replace(/[\s,.:;!?-]+$/, '')
    .replace(/^[\s,.:;!?-]+/, '')
    .slice(0, 200);
  return { text: text || (he ? 'תזכורת' : 'Reminder'), at, eventAt, ...(repeat ? { repeat } : {}) };
}

const EN_DAY = String.raw`(?:sun|mon|tues|wednes|thurs|fri|satur)day`;
const HE_DAY = String.raw`(?:ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת)`;
const END = String.raw`(?=[\s,.)!?]|$)`;

/** The repeat phrase of a reminder request, taken out of the text; null when there is none it can read */
export function takeRepeat(rest: string, he: boolean): { rest: string; repeat: ReminderRepeat } | null {
  const rules: Array<[RegExp, (m: RegExpMatchArray) => ReminderRepeat | null]> = [
    // every Sunday (and Wednesday) / on Sundays
    [new RegExp(String.raw`\s(?:every|each)\s+(${EN_DAY}(?:\s*(?:,|and|&)\s*${EN_DAY})*)${END}`, 'i'), (m) => week(m[1])],
    [new RegExp(String.raw`\son\s+(${EN_DAY}s(?:\s*(?:,|and|&)\s*${EN_DAY}s)*)${END}`, 'i'), (m) => week(m[1].replace(/days\b/gi, 'day'))],
    // כל יום ראשון (ורביעי) / בימי ראשון ורביעי
    [new RegExp(String.raw`\s(?:ב)?כל\s+(?:יום\s+)?(${HE_DAY}(?:\s*,?\s*ו?(?:יום\s+)?${HE_DAY})*)${END}`), (m) => week(m[1])],
    [new RegExp(String.raw`\sבימי\s+(${HE_DAY}(?:\s*,?\s*ו?${HE_DAY})*)${END}`), (m) => week(m[1])],
    // weekdays
    [new RegExp(String.raw`\s(?:every\s+weekday|on\s+weekdays|weekdays|(?:ב)?(?:כל\s+)?ימי\s+(?:חול|עבודה)|(?:ב)?כל\s+יום\s+חול)${END}`, 'i'), () => ({ every: 'week', days: he ? [0, 1, 2, 3, 4] : [1, 2, 3, 4, 5] })],
    // intervals
    [new RegExp(String.raw`\s(?:every|each)\s+(\d+)\s*(hours?|hrs?|minutes?|mins?)${END}`, 'i'), (m) => mins(Number(m[1]) * (/^h/i.test(m[2]) ? 60 : 1))],
    [new RegExp(String.raw`\s(?:every\s+hour|each\s+hour|hourly)${END}`, 'i'), () => mins(60)],
    [new RegExp(String.raw`\s(?:ב)?כל\s+(\d+)\s*(שעות|דקות)${END}`), (m) => mins(Number(m[1]) * (m[2] === 'שעות' ? 60 : 1))],
    [new RegExp(String.raw`\s(?:ב)?כל\s+(שעה|שעתיים|חצי\s+שעה|רבע\s+שעה)${END}`), (m) => mins(m[1] === 'שעה' ? 60 : m[1] === 'שעתיים' ? 120 : m[1].startsWith('חצי') ? 30 : 15)],
    // every day
    [new RegExp(String.raw`\s(?:every\s+day|each\s+day|daily|every\s+(?:morning|evening|night))${END}`, 'i'), () => ({ every: 'day' })],
    [new RegExp(String.raw`\s(?:ב)?כל\s+(?:יום|בוקר|ערב|לילה)${END}`), () => ({ every: 'day' })],
  ];
  for (const [re, make] of rules) {
    const m = rest.match(re);
    if (!m) continue;
    const repeat = make(m);
    if (!repeat) return null;
    return { rest: rest.replace(m[0], ' '), repeat };
  }
  return null;

  function week(list: string): ReminderRepeat | null {
    const days = readDays(list.replace(/יום\s+/g, ''));
    return days ? { every: 'week', days } : null;
  }
  function mins(n: number): ReminderRepeat | null {
    return n >= MIN_REPEAT_MINUTES ? { every: 'minutes', minutes: Math.round(n) } : null;
  }
}

/** Clock times written in a message ("22:00", "9:30", "at 9pm") as minutes after midnight */
function clocksIn(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/(\d{1,2})[:.](\d{2})\s*(am|pm)?/gi)) {
    const h = to24(Number(m[1]), m[3]);
    if (h !== null && Number(m[2]) <= 59) out.push(h * 60 + Number(m[2]));
  }
  for (const m of text.matchAll(/(?:at|ב[-־]?|בשעה)\s*(\d{1,2})\s*(am|pm)?(?![\d:.])/gi)) {
    const h = to24(Number(m[1]), m[2]);
    if (h !== null) out.push(h * 60);
  }
  return out;
}

/**
 * The model sometimes subtracts "30 minutes before" itself and passes minutesBefore too (21:30 → 21:00).
 * If the user wrote the event's time and `at` is already that time minus minutesBefore, drop the offset.
 */
export function fixDoubleOffset(params: Record<string, unknown>, userText: string, now: Date): Record<string, unknown> {
  const before = Number(params.minutesBefore);
  if (!(before > 0) || params.at === undefined) return params;
  const at = parseClock(params.at, now);
  if (at === null) return params;
  const clocks = clocksIn(userText);
  const minuteOf = (t: number) => { const d = new Date(t); return d.getHours() * 60 + d.getMinutes(); };
  if (!clocks.includes(minuteOf(at)) && clocks.includes(minuteOf(at + before * 60_000))) {
    return { ...params, at: at + before * 60_000 };
  }
  return params;
}

/** A reply that says a reminder was set, when no reminder was (the model claimed it without the tool) */
export function claimsReminderSet(reply: string): boolean {
  return /\b(?:I'?ll remind you|I will remind you|reminder (?:is )?set|set (?:a|the|your) reminder|you'?ll get a (?:reminder|notification))\b|אזכיר לך|קבעתי (?:לך )?תזכורת|התזכורת נקבעה|תקבל תזכורת|תקבל התראה/i.test(reply);
}
