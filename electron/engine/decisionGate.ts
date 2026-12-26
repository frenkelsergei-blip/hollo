/**
 * Decision gate for group scans (off by default: privacy.decisionGate).
 *
 * A small local decision model (D3-nano behind a Jev "System One" endpoint, e.g. vllm-metal on
 * 127.0.0.1:8791) reads every new group message with the few messages before it and gives a probability
 * that it asks the parent to act or to bring something. Only the messages it flags go to the local chat
 * model, which checks each one and pulls out the details. On real kindergarten groups this found almost
 * every request the plain scan missed (same-day events, place changes, polls, sign-up lists), while the
 * chat model reads less than half of the messages.
 *
 * Pure helpers here, for the tests; the scan itself is in private/inbox.ts. When the decision server
 * does not answer, scoreMessages gives null and the scan reads the batch the usual way.
 */

import { explicitDays, relativeDay, ymd } from './eventDates';

export interface DecisionGateSettings {
  enabled: boolean;
  /** Jev System One endpoint (POST {url}/v1/systemone). Default http://127.0.0.1:8791 */
  url?: string;
  /** Model name the server expects. Default "d3" */
  model?: string;
  /** A message goes to the chat model when either probability reaches this. Default 0.3 */
  threshold?: number;
  /** Also read each batch the usual way and log both results side by side (no cards from it). Default on */
  shadow?: boolean;
  /** Also keep the decision model's two probabilities per message in that log, to tune the threshold later. Default off */
  logScores?: boolean;
}

export interface GateMessage {
  text: string;
  sender: string;
  at: number;
}

export interface GateScore {
  act: number;
  bring: number;
}

export const GATE_DEFAULTS = { url: 'http://127.0.0.1:8791', model: 'd3', threshold: 0.3 };

const ACT =
  'The TARGET message announces or reminds about something for everyone in the group: a planned event with a day or time, ' +
  'a request addressed to all the parents (bring, pay, sign, reply, register), a deadline, or a change to the usual schedule or place. ' +
  'It does NOT count if the target is a question, an answer to someone\'s question, one person offering or saying what they themselves ' +
  'will bring or do, chit-chat, thanks, photos, a report of what already happened, a lost item, an advertisement or something for sale.';
const BRING =
  'The TARGET message asks everyone in the group to bring, send, wear or prepare specific things for an upcoming event. ' +
  'One person saying what they themselves will bring does not count, and neither does something that already happened.';

const stamp = (at: number) => {
  const d = new Date(at);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

/** What the decision model reads for one message: the group, up to `ctx` earlier messages, then the target */
export function gateState(chatName: string, before: GateMessage[], target: GateMessage, ctx = 6, cut = 300, targetCut = 2500): string {
  const earlier = ctx > 0 ? before.slice(-ctx) : [];
  const lines = [`Group chat: "${chatName}".`];
  if (earlier.length) {
    lines.push('Earlier messages (context only):');
    for (const m of earlier) lines.push(`[${stamp(m.at)}] ${m.sender.slice(0, 20)}: ${m.text.slice(0, cut)}`);
  }
  lines.push('', `TARGET message [${stamp(target.at)}] ${target.sender.slice(0, 20)}:`, target.text.slice(0, targetCut));
  return lines.join('\n');
}

const LINK = /https?:\/\/\S+/i;
const SALE = /₪|ש"ח|מבצע|הנחה|קופון|למכירה|מוכר(?:ת|ים)?(?=\s|$)|כרטיסים|דיל|\bsale\b|discount|coupon/i;

/** Cheap rule before any model: a deals group, or a link together with a price or a sale word */
export function isAdOrSale(chatName: string, text: string): boolean {
  return /דילים|deals/i.test(chatName) || (LINK.test(text) && SALE.test(text));
}

type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ ok: boolean; json(): Promise<any> }>;

/**
 * Scores for each message (in order). `before` are messages already read, for context.
 * Null when the decision server can't be reached or answers nonsense: the caller reads the usual way.
 */
export async function scoreMessages(
  settings: DecisionGateSettings,
  chatName: string,
  before: GateMessage[],
  msgs: GateMessage[],
  fetchFn: Fetch = fetch as unknown as Fetch,
  timeoutMs = 15000
): Promise<GateScore[] | null> {
  const url = `${(settings.url || GATE_DEFAULTS.url).replace(/\/+$/, '')}/v1/systemone`;
  const questions = { act: { type: 'noul', instructions: ACT }, bring: { type: 'noul', instructions: BRING } };
  const all = [...before, ...msgs];
  const out: GateScore[] = [];
  for (let k = before.length; k < all.length; k++) {
    let got: GateScore | null = null;
    // A long message may not fit the small model's window: try with less context
    for (const [ctx, cut, targetCut] of [[6, 300, 2500], [3, 150, 1500], [0, 0, 1000]] as const) {
      try {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), timeoutMs);
        const res = await fetchFn(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: settings.model || GATE_DEFAULTS.model, state: gateState(chatName, all.slice(0, k), all[k], ctx, cut, targetCut), questions }),
          signal: ctl.signal,
        }).finally(() => clearTimeout(timer));
        if (!res.ok) continue;
        const a = (await res.json())?.answers;
        const act = Number(a?.act?.noul);
        const bring = Number(a?.bring?.noul);
        if (Number.isFinite(act) && Number.isFinite(bring)) {
          got = { act, bring };
          break;
        }
      } catch {
        // unreachable server: no point trying shorter context
        if (k === before.length && out.length === 0) return null;
      }
    }
    if (!got) return null;
    out.push(got);
  }
  return out;
}

/** Which messages the chat model should check */
export function pickForCheck(chatName: string, msgs: GateMessage[], scores: GateScore[], threshold = GATE_DEFAULTS.threshold): boolean[] {
  return msgs.map((m, i) => !isAdOrSale(chatName, m.text) && Math.max(scores[i]?.act ?? 0, scores[i]?.bring ?? 0) >= threshold);
}

/**
 * The words the model quotes for the day or time must be in the message itself (a small model sometimes
 * borrows them from a neighbour). Its own notes in brackets don't count. Nothing quoted: fine.
 */
export function ownWords(said: unknown, text: string): boolean {
  const words = (String(said ?? '').replace(/\([^)]*\)/g, ' ').toLowerCase().match(/[\p{L}\d:.]+/gu) || []).filter((w) => w.length >= 2);
  if (!words.length) return true;
  const t = text.toLowerCase();
  return words.some((w) => t.includes(w));
}

const ASKS_TO_BRING = /להביא(?!\s+לידיעת)|תביאו|הביאו|לשלוח|שלחו|להצטייד|ציוד|(?:להגיע|לבוא)[^.\n]{0,40}עם|ללבוש|מביאה?|מביאים|\bbring\b|\bwear\b/i;

/**
 * Keep the chat model's list of things to bring only when the message asks to bring something at all:
 * a small model likes to turn "we meet at 10:30 for coffee and doughnuts" into a list
 */
export function asksToBring(text: string): boolean {
  return ASKS_TO_BRING.test(text);
}

/** The chat model's instructions for checking the flagged messages (the rest of the batch is context) */
export function checkPrompt(sourceName: string, chatName: string, calendar: string, now = new Date()): string {
  return [
    `You check messages from a ${sourceName} group ("${chatName}") for a busy parent. A first filter marked some NEW messages with CHECK.`,
    'For EACH marked message decide: does it give the parent something to act on or know about, for everyone in the group?',
    'YES when it announces or reminds about an event with a day or time (also today or tonight), asks everyone to bring, pay, sign,' +
      ' reply, vote or sign up for something planned (also "who wants to join the trip on Friday" asked to all), sets a deadline, changes the time or place of something, or cancels or postpones something.',
    'In a family group, a plan with a time that includes the reader (dinner, a visit) is YES.',
    'NO when it is one person saying what they themselves will bring or do, a question or answer between two people, thanks,' +
      ' photos, chit-chat, an opinion or a reply in a discussion, a report of what already happened today ("היום זכינו", "היה מקסים"),' +
      ' a lost item, an advertisement, a deal, tickets or something for sale.',
    'NO also for one person saying where they are going now or later today and that whoever wants can join ("הולכים למגרש, אם מישהו רוצה להצטרף"):' +
      ' a spontaneous invitation, not a plan for the group.',
    `NO also for anything already over now, when you read it: now is ${ymd(now)} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}.`,
    'Judge each marked message by ITS OWN words: never give it the day, time or list of another message.',
    'Read the earlier messages to understand what a short message refers to (e.g. "נתחיל ב-11" refers to the event above it).',
    'For a YES, also give: "type" ("event" or "note"), "title" (clear Hebrew line with the event or topic), "date" (YYYY-MM-DD or ""), "time" (HH:MM or ""),' +
      ' "said" (the exact words with the day/time, as written, or ""), "bring": every thing the message asks everyone to bring, wear or prepare, in its words ([] if none),' +
      ' and "detail" (one short sentence in Hebrew). A cancelled or postponed activity: "בוטל" or "נדחה" in the title.',
    'Dates: each message starts with the day it was SENT. "Tomorrow", "today" and weekdays count from THAT day.',
    `Calendar (today is the first line):\n${calendar}`,
    'Do not write a calendar date in "title" or "detail". Write Hebrew in Hebrew letters only.',
    'Reply with JSON only: {"checks":[{"msg":3,"task":true,"type":"event","title":"...","date":"","time":"","said":"...","bring":[],"detail":"..."}]} with one entry per marked message.',
  ].join('\n');
}

export interface Check {
  msg?: number;
  task?: boolean;
  type?: string;
  title?: string;
  date?: string;
  time?: string;
  said?: string;
  bring?: unknown;
  detail?: string;
}

/**
 * The chat model's answer turned into scan items: only YES answers, only for messages that were marked,
 * only when the quoted day/time is the message's own. `missing` lists marked messages it didn't answer.
 */
export function itemsFromChecks(checks: Check[] | undefined, part: GateMessage[], marked: boolean[]): { items: Array<Check & { msg: number }>; missing: number[] } {
  const items: Array<Check & { msg: number }> = [];
  const answered = new Set<number>();
  for (const c of checks || []) {
    const k = c?.msg;
    if (!Number.isInteger(k) || k! < 1 || k! > part.length || !marked[k! - 1]) continue;
    answered.add(k!);
    if (c.task !== true || !String(c.title || '').trim()) continue;
    if (!ownWords(c.said, part[k! - 1].text)) continue;
    items.push({ ...c, msg: k! });
  }
  const missing = marked.map((m, i) => (m && !answered.has(i + 1) ? i + 1 : 0)).filter(Boolean);
  return { items, missing };
}

interface Card {
  title?: string;
  date?: string;
  time?: string;
  things?: string[];
  src?: GateMessage;
}

/**
 * One line of the side-by-side log: what the gate made and what the usual scan would have made from the
 * same messages. Kept on this computer only (Hollo's own data folder), for comparing after a few days.
 */
export function shadowLine(chatName: string, msgs: GateMessage[], scores: GateScore[] | null, gated: Card[], usual: Card[] | null, at = Date.now(), withScores = false): string {
  const card = (c: Card) => ({ title: c.title || '', date: c.date || '', time: c.time || '', bring: c.things || [], from: c.src ? stamp(c.src.at) : '', said: c.src ? c.src.text.replace(/\s+/g, ' ').slice(0, 120) : '' });
  return JSON.stringify({
    at: new Date(at).toISOString(),
    group: chatName,
    messages: msgs.length,
    flagged: scores ? scores.filter((s) => Math.max(s.act, s.bring) >= GATE_DEFAULTS.threshold).length : null,
    gate: gated.map(card),
    usual: usual ? usual.map(card) : null,
    // Only when turned on (decisionGate.logScores): [act, bring] for each message, in order
    ...(withScores && scores ? { p: scores.map((s) => [Math.round(s.act * 1000) / 1000, Math.round(s.bring * 1000) / 1000]) } : {}),
  });
}

// Words that say nothing about WHAT an event is (so "להגיע עד 08:15" doesn't tie two different events)
const PLAIN = new Set(('הורים יקרים שלום להורי הגן בגן לגן גן יום ביום מחר היום הערב השבוע שבוע הבא הבאה ראשון שני שלישי רביעי חמישי שישי שבת ' +
  'להביא להגיע יש נא אנא מבקשת מבקשים כל ילד ילדה ילדים הילדים עם של את על לא גם עד השעה בשעה כמה חשוב חשובים תודה ' +
  'לקראת דגשים נתראה מחכה לנו the a an to for of and at on is are please bring reminder').split(' '));
const words = (t: string) => new Set((t.toLowerCase().replace(/[״"׳']/g, '').match(/[\p{L}]+/gu) || [])
  .map((w) => (/^[והבלמשכ]/.test(w) && w.length > 4 && !PLAIN.has(w) ? w.slice(1) : w))
  .filter((w) => w.length >= 3 && !PLAIN.has(w))
  .map((w) => w.slice(0, 4)));
/** Two messages about the same thing: they share a word that names it ("בחווה" / "החווה") */
export function sameThing(a: string, b: string): boolean {
  const x = words(a);
  return [...words(b)].some((w) => x.has(w));
}

/** Something said earlier about an event: a message from the group, or a card Hollo already made for it */
export interface EarlierMention {
  text: string;
  /** When it was sent (a message) */
  at?: number;
  /** The day already worked out for it (a card) */
  date?: string;
}

/**
 * The day for a checked message's card. A message that names a day itself ("מחר", "ביום חמישי", "17/12")
 * keeps the model's date (Hollo checks it against the words later). One that names no day ("לקראת הביקור
 * בחווה, להגיע עד 08:15") takes the day from an earlier message or card about the same thing, the newest
 * first, or none. Never the day the message was sent: a reminder sent the evening before is not for tonight.
 */
export function gateDate(modelDate: string | undefined, text: string, sentAt: number, earlier: EarlierMention[]): string {
  const model = /^\d{4}-\d{2}-\d{2}$/.test(modelDate || '') ? modelDate! : '';
  if (explicitDays(text, sentAt).length || relativeDay(text, sentAt)) return model;
  const sentDay = ymd(new Date(sentAt));
  const days: string[] = [];
  const own = text.trim().slice(0, 200);
  for (const e of [...earlier].reverse()) {
    // A card made from this very message before (it is being read again) doesn't count
    if (own && e.text.includes(own)) continue;
    if (!sameThing(text, e.text)) continue;
    const when = e.date || (e.at !== undefined ? explicitDays(e.text, e.at)[0]?.date || relativeDay(e.text, e.at)?.date : undefined);
    if (when && when > sentDay) days.push(when);
  }
  if (!days.length) return '';
  // The model read the same earlier messages: its day wins when one of them says it
  if (model && model !== sentDay && days.includes(model)) return model;
  return days[0];
}

// "הולכים למגרש, אם מישהו רוצה להצטרף" / "מי שרוצה מוזמן לבוא": one person, now, whoever wants
const JOIN_US = /(?:מישהו|מישהי|מי\s*ש)\s*(?:רוצה|רוצים|מעוניינ\S*)\s+(?:ל?הצטרף|לבוא|להגיע)|מוזמ(?:ן|נת|נים|נות)\s+(?:להצטרף|לבוא)|מי\s+(?:בא|מצטרף|מצטרפ\S*)\s*[?!]|anyone (?:wants? to )?join|who(?:'s| is)? (?:coming|joining)/i;
/** A spontaneous "join us": an invitation with no day of its own except today. A planned event names its day */
export function spontaneousInvite(text: string, sentAt: number): boolean {
  if (!JOIN_US.test(text)) return false;
  if (explicitDays(text, sentAt).length) return false;
  const rel = relativeDay(text, sentAt);
  return !rel || rel.date === ymd(new Date(sentAt));
}

/** Already over when Hollo reads it: a day before today, or today at a time that has passed. No day: not over */
export function alreadyOver(date: string | undefined, time: string | undefined, now = new Date()): boolean {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const today = ymd(now);
  if (date < today) return true;
  if (date > today || !/^\d{1,2}:\d{2}$/.test(time || '')) return false;
  const [h, m] = time!.split(':').map(Number);
  return h * 60 + m < now.getHours() * 60 + now.getMinutes();
}
