/**
 * The day an event in a message is on, worked out in code from the words the message used and the day
 * it was SENT. A small model asked for a date gets relative words wrong: "tomorrow" in a message sent
 * yesterday is today, not tomorrow. So the model only quotes the words ("מחר ב-16:00", "יום שישי",
 * "ב-12.12") and which message they are in; this turns them into a date. Pure, for the tests.
 */

const HE_DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const EN_DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const HE_MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
const EN_MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function dayOf(t: number): Date {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function plus(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

/** A day and month with no year: the next one on or after the sent day (a date just before it is a typo for this year, not next year) */
function withYear(day: number, month: number, year: number | undefined, sent: Date): Date | null {
  if (day < 1 || day > 31 || month < 1 || month > 12) return null;
  if (year !== undefined) return new Date(year < 100 ? 2000 + year : year, month - 1, day);
  const d = new Date(sent.getFullYear(), month - 1, day);
  // more than two months back means it is next year's (a message in December about 3.1)
  return sent.getTime() - d.getTime() > 60 * 86400_000 ? new Date(sent.getFullYear() + 1, month - 1, day) : d;
}

export interface Resolved { date: string; how: 'explicit' | 'relative' | 'weekday' }

/**
 * Resolve the words a message used for a day, counted from the day it was sent. Returns null when the
 * words name no day (then the caller may fall back on the model's own date, checked).
 */
export function resolveDay(said: string, sentAt: number): Resolved | null {
  return explicitDays(said, sentAt)[0] ?? relativeDay(said, sentAt);
}

const clean = (t: string) => ` ${t.toLowerCase().replace(/[״"׳'*_~]/g, '')} `;

/** Every written-out date in the text (12.12, 12/12/26, "12 בדצמבר", "Dec 12"), in order, no repeats. */
export function explicitDays(text: string, sentAt: number): Resolved[] {
  const s = clean(text);
  const sent = dayOf(sentAt);
  const out: Resolved[] = [];
  const add = (d: Date | null) => { if (d && !out.some((r) => r.date === ymd(d))) out.push({ date: ymd(d), how: 'explicit' }); };
  for (const m of s.matchAll(/(?:^|[^\d:])(\d{1,2})[./-](\d{1,2})(?:[./-](\d{2,4}))?(?![\d:])/g)) {
    add(withYear(Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : undefined, sent));
  }
  for (const m of s.matchAll(new RegExp(`(\\d{1,2})\\s*(?:ב|ל)?(${HE_MONTHS.join('|')})`, 'g'))) {
    add(withYear(Number(m[1]), HE_MONTHS.indexOf(m[2]) + 1, undefined, sent));
  }
  for (const m of s.matchAll(new RegExp(`(\\d{1,2})(?:st|nd|rd|th)?\\s+(${EN_MONTHS.join('|')})[a-z]*|(${EN_MONTHS.join('|')})[a-z]*\\s+(\\d{1,2})`, 'g'))) {
    add(withYear(Number(m[1] ?? m[4]), EN_MONTHS.indexOf(m[2] ?? m[3]) + 1, undefined, sent));
  }
  return out;
}

/** "מחר", "היום", "ביום שישי"…: counted from the day the message was sent. */
export function relativeDay(text: string, sentAt: number): Resolved | null {
  const s = clean(text);
  const sent = dayOf(sentAt);

  // Relative words, from the day it was sent
  if (/מחרתיים|day after tomorrow/.test(s)) return { date: ymd(plus(sent, 2)), how: 'relative' };
  if (/[\sבול]מחר[\s,.!?]|tomorrow/.test(s)) return { date: ymd(plus(sent, 1)), how: 'relative' };
  if (/[\sבוה]היום[\s,.!?]|הערב|today|tonight|this evening/.test(s)) return { date: ymd(sent), how: 'relative' };

  // A weekday: the next one on or after the sent day ("next" / "הבא" moves it a week when it is the same day)
  for (let i = 0; i < 7; i++) {
    // "יום שני" / "ביום שני" / "בשני": a bare "שני" is also "second" ("ילד שני"), so it needs one of those
    const he = new RegExp(`(?:יום\\s+|\\sב)${HE_DAYS[i]}(?:[\\s,.!?]|$)`).test(s);
    const en = new RegExp(`\\b${EN_DAYS[i]}\\b`).test(s);
    if (!he && !en) continue;
    let add = (i - sent.getDay() + 7) % 7;
    if (add === 0 && /הבא|next/.test(s)) add = 7;
    return { date: ymd(plus(sent, add)), how: 'weekday' };
  }
  return null;
}

/**
 * The event's day: from the quoted words when they name one, else the model's date if it makes sense
 * (not before the message was sent). Never shifts a date by a week to make it fit: a date that doesn't
 * fit is a wrong date, and a wrong day on a calendar card is worse than none.
 */
export function eventDay(opts: { said?: string; text?: string; modelDate?: string; sentAt: number }): Resolved | null {
  const { said, text, sentAt } = opts;
  // 1. a date written in the quoted words
  const inSaid = said ? explicitDays(said, sentAt) : [];
  if (inSaid.length) return inSaid[0];
  // 2. the one date written in the message: it beats "מחר!!" (a forwarded poster keeps saying "tomorrow"
  //    the day of the party) and a weekday. Several different dates → can't tell which, go on.
  const inText = text ? explicitDays(text, sentAt) : [];
  if (inText.length === 1) return inText[0];
  // 3. relative words / a weekday, from the day the message was sent
  const rel = (said && relativeDay(said, sentAt)) || (!inText.length && text ? relativeDay(text, sentAt) : null);
  if (rel) return rel;
  // 4. the model's own date, if it is one of the message's dates or at least not before the message
  const m = opts.modelDate && /^\d{4}-\d{2}-\d{2}$/.test(opts.modelDate) ? opts.modelDate : undefined;
  if (m && (inText.some((r) => r.date === m) || (!inText.length && m >= ymd(dayOf(sentAt))))) return { date: m, how: 'explicit' };
  return null;
}
