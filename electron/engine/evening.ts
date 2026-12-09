/**
 * The evening summary: the other end of the morning brief. Once a day, at your evening time, Hollo
 * writes a short spoken wrap-up of the day: what was on it, what is still open (tasks, people waiting
 * for your reply), what tomorrow holds, and one question ("anything to remind you about tomorrow?").
 *
 * The time: Settings → Profile → Evening summary (default 1.5 hours before you go to sleep, else 21:00).
 * It is written by a local model when there is one (it names who wrote to you), and comes as a
 * notification, a card in the chat ("Your evening summary is ready") and, if you're at the computer,
 * out loud.
 *
 * This file is pure (tested on its own); eveningRunner.ts writes and announces it.
 */
import type { DailyBrief, InboxItem, Reminder } from '../types';
import type { MailItem } from './mailTriage';

export function localDay(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function minutesOf(t: string | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '').trim());
  if (!m) return null;
  const v = Number(m[1]) * 60 + Number(m[2]);
  return v >= 0 && v < 24 * 60 ? v : null;
}

const hm = (mins: number) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;

type Rhythm = { eveningTime?: string; sleepTime?: string; eveningSummaryOn?: boolean };

/**
 * When the evening summary comes, in minutes after midnight: the time you set; else an hour and a half
 * before you go to sleep (not before 18:00, not after 23:00); else 21:00.
 */
export function eveningStart(p: Rhythm | undefined): number {
  const set = minutesOf(p?.eveningTime);
  if (set !== null) return set;
  const sleep = minutesOf(p?.sleepTime);
  if (sleep !== null) {
    // Going to sleep at 00:30 is "24:30" for this
    const s = sleep < 12 * 60 ? sleep + 24 * 60 : sleep;
    return Math.min(23 * 60, Math.max(18 * 60, s - 90));
  }
  return 21 * 60;
}

export function eveningTimeText(p: Rhythm | undefined): string {
  return hm(eveningStart(p));
}

/** Evening = from the summary time until midnight (after midnight it is tomorrow's business). */
export function isEvening(p: Rhythm | undefined, now = new Date()): boolean {
  const cur = now.getHours() * 60 + now.getMinutes();
  return cur >= eveningStart(p);
}

export function eveningOn(p: Rhythm | undefined): boolean {
  return p?.eveningSummaryOn !== false;
}

/** Should the summary be written now (on, evening, and none yet today)? */
export function eveningDue(p: Rhythm | undefined, summary: DailyBrief | undefined, now = new Date()): boolean {
  return eveningOn(p) && isEvening(p, now) && !(summary && summary.date === localDay(now) && summary.text);
}

export interface EveningInput {
  now: Date;
  he: boolean;
  weather?: string;
  /** The calendar source's name and whether it answered live */
  calendar?: { source: string; live: boolean; events: Array<{ date?: string; time?: string; title: string }>; tasks: Array<{ title: string }>; note?: string };
  reminders: Reminder[];
  inbox: InboxItem[];
  /** Lines from helpers (briefFacts) */
  helpers: string[];
  packages: Array<{ label?: string; number: string; status: string; delivered?: boolean; lastEventAt: number }>;
  /** Mail that needs him (the smart inbox: mailNeedsYou) */
  mail?: MailItem[];
}

const list = (xs: string[], n: number) => xs.slice(0, n).join(', ');
const timeHM = (ms: number) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** Everything the summary may mention, as facts for the model and plain sentences for when no model answers. */
export function eveningFacts(input: EveningInput): { facts: string[]; plain: string[] } {
  const { now, he } = input;
  const today = localDay(now);
  const tomorrowDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 12);
  const tomorrow = localDay(tomorrowDate);
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const tomorrowStart = dayStart + 24 * 3600_000;
  const tomorrowEnd = new Date(tomorrowDate.getFullYear(), tomorrowDate.getMonth(), tomorrowDate.getDate() + 1).getTime();
  const facts: string[] = [];
  const plain: string[] = [];

  const cal = input.calendar;
  if (cal) {
    const sortByTime = (a: { time?: string }, b: { time?: string }) => (a.time || '99').localeCompare(b.time || '99');
    const todayEvents = cal.events.filter((e) => !e.date || e.date === today);
    const tomorrowEvents = cal.events.filter((e) => e.date === tomorrow).sort(sortByTime);
    if (!cal.live) facts.push(`${cal.source} could not be reached — the calendar below may be out of date.`);
    if (todayEvents.length) facts.push(`What was on his calendar today: ${todayEvents.map((e) => `${e.time || ''} ${e.title}`.trim()).join('; ')}`);
    facts.push(`Tomorrow's calendar: ${tomorrowEvents.map((e) => `${e.time || ''} ${e.title}`.trim()).join('; ') || 'nothing'}`);
    if (cal.tasks.length) facts.push(`Tasks still open${cal.note ? ` (${cal.note})` : ''}: ${cal.tasks.slice(0, 8).map((t) => t.title).join('; ')}`);
    const first = tomorrowEvents.find((e) => e.time);
    if (tomorrowEvents.length) {
      plain.push(he
        ? `מחר ביומן: ${list(tomorrowEvents.map((e) => `${e.title}${e.time ? ` ב-${e.time}` : ''}`), 3)}.`
        : `Tomorrow: ${list(tomorrowEvents.map((e) => `${e.title}${e.time ? ` at ${e.time}` : ''}`), 3)}.`);
    } else {
      plain.push(he ? 'מחר היומן שלך פנוי.' : 'Your calendar is clear tomorrow.');
    }
    if (first?.time) facts.push(`His first thing tomorrow is at ${first.time} (${first.title}).`);
    if (cal.tasks.length) {
      plain.push(he ? `נשארו פתוחות ${cal.tasks.length} משימות, למשל ${list(cal.tasks.map((t) => t.title), 2)}.` : `${cal.tasks.length} task${cal.tasks.length === 1 ? ' is' : 's are'} still open, like ${list(cal.tasks.map((t) => t.title), 2)}.`);
    }
  }

  // Reminders: what came today, what is set for tomorrow
  const firedToday = input.reminders.filter((r) => r.firedAt && r.firedAt >= dayStart && r.firedAt < tomorrowStart);
  const forTomorrow = input.reminders.filter((r) => r.status === 'scheduled' && r.at >= tomorrowStart && r.at < tomorrowEnd).sort((a, b) => a.at - b.at);
  const laterTonight = input.reminders.filter((r) => r.status === 'scheduled' && r.at > now.getTime() && r.at < tomorrowStart);
  if (firedToday.length) facts.push(`Reminders he got today: ${firedToday.slice(0, 5).map((r) => r.text).join('; ')}`);
  if (laterTonight.length) facts.push(`Reminders still coming tonight: ${laterTonight.slice(0, 3).map((r) => `${timeHM(r.at)} ${r.text}`).join('; ')}`);
  if (forTomorrow.length) {
    facts.push(`Reminders set for tomorrow: ${forTomorrow.slice(0, 5).map((r) => `${timeHM(r.at)} ${r.text}`).join('; ')}`);
    plain.push(he ? `יש לך מחר ${forTomorrow.length === 1 ? 'תזכורת אחת' : `${forTomorrow.length} תזכורות`}, הראשונה ב-${timeHM(forTomorrow[0].at)}.` : `You have ${forTomorrow.length} reminder${forTomorrow.length === 1 ? '' : 's'} tomorrow, the first at ${timeHM(forTomorrow[0].at)}.`);
  }

  // Messages: who is still waiting for you (names only — never message text)
  const fresh = input.inbox.filter((i) => i.status === 'new');
  const waiting = fresh.filter((i) => i.kind === 'reply_nudge');
  const groupTomorrow = fresh.filter((i) => (i.kind === 'group_event' && i.event?.date === tomorrow) || (i.kind === 'group_note' && i.due === tomorrow));
  if (waiting.length) {
    facts.push(`Still waiting for his reply: ${list(waiting.map((i) => i.chatName), 5)}`);
    plain.push(he ? `עדיין מחכים לתשובה ממך: ${list(waiting.map((i) => i.chatName), 3)}.` : `Still waiting for your reply: ${list(waiting.map((i) => i.chatName), 3)}.`);
  }
  const mailReply = (input.mail || []).filter((m) => m.verdict === 'reply');
  const mailImportant = (input.mail || []).filter((m) => m.verdict === 'important');
  if (mailReply.length) {
    facts.push(`Emails waiting for his reply: ${mailReply.slice(0, 4).map((m) => `${m.from}${m.why ? ` (${m.why})` : ''}`).join('; ')}`);
    plain.push(he ? `${mailReply.length === 1 ? 'מייל אחד מחכה' : `${mailReply.length} מיילים מחכים`} לתשובה, מ${list(mailReply.map((m) => m.from), 2)}.` : `${mailReply.length} email${mailReply.length === 1 ? '' : 's'} waiting for your reply, from ${list(mailReply.map((m) => m.from), 2)}.`);
  }
  if (mailImportant.length) facts.push(`Important emails: ${mailImportant.slice(0, 3).map((m) => `${m.from}: ${m.why || m.subject}`).join('; ')}`);
  if (groupTomorrow.length) facts.push(`From his groups, about tomorrow: ${groupTomorrow.slice(0, 3).map((i) => `${i.title} (${i.chatName})`).join('; ')}`);

  const arrived = input.packages.filter((p) => p.delivered && p.lastEventAt >= dayStart);
  if (arrived.length) facts.push(`Packages delivered today: ${arrived.slice(0, 3).map((p) => p.label || p.number).join('; ')}`);
  if (input.helpers.length) facts.push(`From his helpers today (say the helper's name): ${input.helpers.join('; ')}`);
  if (input.weather) facts.push(`Weather (use only tomorrow's forecast from this): ${input.weather}`);

  return { facts, plain };
}

/** The question the summary ends on, when no model wrote it */
export function closingQuestion(he: boolean): string {
  return he ? 'יש משהו שתרצה שאזכיר לך מחר?' : 'Anything you want me to remind you about tomorrow?';
}

/** The greeting for the hour it is spoken (a summary asked for at 09:18 isn't "good evening") */
export function eveningGreeting(he: boolean, name?: string, now: Date = new Date()): string {
  const h = now.getHours();
  const [heWord, enWord] = h >= 5 && h < 12 ? ['בוקר טוב', 'Good morning'] : h >= 12 && h < 17 ? ['צהריים טובים', 'Good afternoon'] : ['ערב טוב', 'Good evening'];
  return he ? (name ? `${heWord} ${name}.` : `${heWord}.`) : name ? `${enWord}, ${name}.` : `${enWord}.`;
}

/** The plain summary, for when no model answered */
export function plainSummary(he: boolean, name: string | undefined, plain: string[], now: Date = new Date()): string {
  const body = plain.length ? plain : [he ? 'היום עבר בשקט, אין משהו פתוח שדורש אותך.' : 'A quiet day, nothing open that needs you.'];
  return [eveningGreeting(he, name, now), ...body, closingQuestion(he)].join(' ');
}

/**
 * "Summarize my day", "evening summary", "סכם לי את היום", "סיכום ערב": a short request for the
 * summary itself (a longer message, like "summarize today's emails", goes to the model).
 */
const EVENING_ASK = /^(?:(?:can you |please )?(?:give me |read me |play )?(?:my |the |tonight'?s )?evening (?:summary|brief(?:ing)?|wrap[- ]?up)|(?:can you |please )?(?:summari[sz]e|sum up|wrap up) (?:my|the) day|how was my day|(?:תן לי |תקריא לי |תשמיע לי )?(?:את )?סיכום (?:ה)?ערב|(?:ת)?סכם (?:לי )?(?:את )?(?:ה)?יום(?: שלי)?|סיכום (?:של )?(?:ה)?יום(?: שלי)?|איך היה (?:לי )?(?:ה)?יום(?: שלי)?)(?: please| בבקשה)?$/i;

export function isEveningSummaryRequest(text: string): boolean {
  const t = text.trim().replace(/[.!?]+$/, '');
  if (t.length > 60) return false;
  // "Hollo, summarize my day": the name in front is fine
  return EVENING_ASK.test(t) || EVENING_ASK.test(t.replace(/^[^\s,]+,\s*/, ''));
}
