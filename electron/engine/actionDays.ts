/**
 * The day of a reminder or a calendar event, checked in code against the words of the request.
 * Small local models put "Thursday" on the wrong date (Dec 2026: gpt-oss 20B wrote Tuesday the 15th for
 * "ביום חמישי", Qwen 3.5 9B wrote today for "עד מחר ב-12"). When the request names exactly one day
 * (one weekday, "tomorrow" or one written date), that day wins and the time the model chose stays.
 * Anything less clear ("Wednesday, about Thursday's meeting", "next week", "a day before") is left as
 * the model wrote it. Pure, for the tests.
 */
import { explicitDays, ymd } from './eventDates';

const HE_DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const EN_DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
/** The date fields of Hollo's actions, the main one first */
const KEYS = ['start', 'at', 'due', 'date', 'day', 'when', 'from', 'end', 'to', 'until'];

const plus = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** The one day the request names, as YYYY-MM-DD, or null when it names none or more than one */
export function requestedDay(text: string, now: Date): string | null {
  const s = ` ${text.toLowerCase().replace(/[״"׳'’*_~]/g, '')} `;
  // Counted from something else, or further than a weekday reaches: not for this check
  if (/שבוע|שבועיים|חודש|week|month|לפני|אחרי|before|after|בעוד|\bin \d|\bevery other\b/.test(s)) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const found = new Set<string>();
  for (const d of explicitDays(s, now.getTime())) found.add(d.date);
  let rest = s;
  const rel: Array<[RegExp, number]> = [
    [/מחרתיים|day after tomorrow/g, 2],
    [/(?:^|[\sבול])מחר(?=[\s,.!?]|$)|tomorrow/g, 1],
    [/(?:^|[\sבוה])היום(?=[\s,.!?]|$)|(?:^|[\sבו])הערב(?=[\s,.!?]|$)|today|tonight|this evening/g, 0],
  ];
  for (const [re, n] of rel) {
    if (re.test(rest)) found.add(ymd(plus(today, n)));
    rest = rest.replace(re, ' ');
  }
  for (let i = 0; i < 7; i++) {
    const he = new RegExp(`(?:יום\\s+|\\sב|\\sו)${HE_DAYS[i]}(?=[\\s,.!?]|$)`).test(rest);
    const en = new RegExp(`\\b${EN_DAYS[i]}s?\\b`).test(rest);
    if (!he && !en) continue;
    let add = (i - today.getDay() + 7) % 7;
    if (add === 0 && /הבא|next/.test(rest)) add = 7;
    found.add(ymd(plus(today, add)));
  }
  return found.size === 1 ? [...found][0] : null;
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})/;

function shift(value: string, days: number): string {
  const m = DATE.exec(value);
  if (!m) return value;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days);
  return ymd(d) + value.slice(10);
}

/**
 * Moves the action's dates to the day the request named, keeping times and the length of a range.
 * Returns true when it changed something.
 */
export function alignToRequestedDay(params: Record<string, unknown> | undefined, text: string, now: Date): boolean {
  if (!params) return false;
  const day = requestedDay(text, now);
  if (!day) return false;
  const main = KEYS.find((k) => typeof params[k] === 'string' && DATE.test(params[k] as string));
  if (!main) return false;
  const was = (params[main] as string).slice(0, 10);
  if (was === day) return false;
  const [a, b] = [new Date(`${was}T12:00`), new Date(`${day}T12:00`)];
  const days = Math.round((b.getTime() - a.getTime()) / 86400_000);
  for (const k of KEYS) if (typeof params[k] === 'string' && DATE.test(params[k] as string)) params[k] = shift(params[k] as string, days);
  return true;
}
