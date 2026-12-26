/**
 * Hollo's private inbox: watches WhatsApp and Telegram on this computer and tells you what needs you —
 *  - reply reminders ("Mom has waited 3 hours for your reply") — no message text shown
 *  - from groups you choose (e.g. the kindergarten group): dates, requests and deadlines, with an
 *    offer to put events on your calendar
 *  - from channels you choose (deals, news): picks that match your interests, with a link to the post
 *
 * Everything here runs on this computer. Message text is only ever given to LOCAL models
 * (quickLocalComplete / routeAndExecute with privateData). Nothing is sent anywhere.
 */
import { inboxMayRead } from '../engine/inboxAccess';
import { holloNotification } from '../notify';
import { Notification, app } from 'electron';
import { appendFileSync } from 'fs';
import { join } from 'path';
import { getStore } from '../store';
import { InboxItem, HolloAppState, PrivateChatInfo } from '../types';
import { quickLocalComplete } from '../engine/modelRouter';
import { pruneUnchosen, replyReminderAllowed } from '../engine/replyRules';
import { whatsappSource } from './whatsapp';
import { telegramSource } from './telegram';
import { MessageSource, ReadOpts, SourceMessage, sourceOf } from './source';
import { fitBatch } from '../engine/inboxBatch';
import { isRelevant } from '../engine/relevance';
import { eventDay, resolveDay } from '../engine/eventDates';
import { holdItem, isDndOn } from '../engine/dndRunner';
import { repliedAfter } from '../engine/reminders';
import { obviouslyNoReply, readablePreview, waitingSince } from '../engine/replyNeed';
import { cleanInboxText, extractDealUrl } from '../engine/inboxFormat';
import { canOffer, shouldAlertAccessLost } from '../engine/inboxOffer';
import { GROUP_SCAN_VERSION, missedReminders, reminderIn, rewindCursors } from '../engine/groupCues';
import { Check, EarlierMention, GATE_DEFAULTS, alreadyOver, spontaneousInvite, GateScore, asksToBring, checkPrompt, gateDate, shadowLine, itemsFromChecks, pickForCheck, scoreMessages } from '../engine/decisionGate';
import { cancelledBy, cancelLine, cancelTitle, dropNegated, isCancel, notForYou, related } from '../engine/groupSense';
import { bringDay, bringList, isVague, lineAbout, withoutDay, dropInventedDates, excerptFrom, mergeCards, shareBring, titleWithBring } from '../engine/groupItems';
import { modelJson } from '../engine/modelJson';
import { cleanLine, openingWords, strayAlphabet } from '../engine/scriptGuard';
import { listInboxProviders, sourceMetaFor } from '../engine/inboxSources';

type WaMessage = SourceMessage;
let testSources: MessageSource[] | null = null;
/** Tests: replace the real sources */
export function setTestSources(sources: MessageSource[] | null): void {
  testSources = sources;
}

function sourcesFor(state: HolloAppState): MessageSource[] {
  if (testSources) return testSources;
  return [state.privacy.whatsappEnabled ? whatsappSource : null, state.privacy.telegramEnabled ? telegramSource : null].filter(
    (s): s is MessageSource => Boolean(s)
  );
}

function sourceById(id: 'whatsapp' | 'telegram'): MessageSource {
  return testSources?.find((s) => s.id === id) || (id === 'telegram' ? telegramSource : whatsappSource);
}

function readMessages(chatId: string, opts: ReadOpts): Promise<SourceMessage[]> {
  return sourceById(sourceOf(chatId)).readMessages(chatId, opts);
}

const SOURCE_NAME = { whatsapp: 'WhatsApp', telegram: 'Telegram' } as const;

const SCAN_EVERY_MS = 5 * 60_000;
const DAY = 24 * 3600_000;
const KEEP_ITEMS_MS = 14 * DAY;
const KEEP_PICKS_MS = 2 * DAY;

let timer: NodeJS.Timeout | null = null;
let scanning: Promise<void> | null = null;
let onChange: (() => void) | null = null;
let onOpen: (() => void) | null = null;

// ---------- Wording (Hebrew: what you speak with Hollo) ----------

export function waitedFor(ms: number): string {
  const h = Math.floor(ms / 3600_000);
  if (h < 1) return 'פחות משעה';
  if (h === 1) return 'שעה';
  if (h === 2) return 'שעתיים';
  if (h < 24) return `${h} שעות`;
  const d = Math.floor(h / 24);
  return d === 1 ? 'יום' : d === 2 ? 'יומיים' : `${d} ימים`;
}

import { inQuietHours } from '../engine/quietHours';
export { inQuietHours };

function formatForModel(msgs: WaMessage[], numbered = false, max = 400): string {
  return msgs
    .map((m, i) => {
      const d = new Date(m.at);
      // the full date, with the year: relative words in a message count from the day it was sent
      const stamp = `${d.toLocaleDateString('en-US', { weekday: 'short' })} ${localIso(d)} ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })}`;
      return `${numbered ? `#${i + 1} ` : ''}[${stamp}] ${m.sender}: ${(numbered ? m.text.trim().replace(/[ \t]+/g, ' ').replace(/\n\s*/g, '\n   ') : m.text.replace(/\s+/g, ' ')).slice(0, max)}`;
    })
    .join('\n');
}

/** Small models get weekday math wrong — give them a lookup table: "Fri 2026-12-04 (this Friday)…" */
function calendarTable(today: Date): string {
  const rows: string[] = [];
  for (let i = 0; i <= 14; i++) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
    const iso = localIso(d);
    const tag = i === 0 ? ' = TODAY' : i === 1 ? ' = tomorrow' : '';
    rows.push(`${d.toLocaleDateString('en-US', { weekday: 'long' })} ${iso}${tag}`);
  }
  return rows.join('\n');
}

function localIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Local model call with one retry. LM Studio can fail when a previous (timed-out) request is still
 * running, so wait a little before trying again.
 */
async function askLocal(state: HolloAppState, system: string, user: string, timeoutMs: number, temperature?: number): Promise<string | null> {
  const first = await quickLocalComplete(state, system, user, timeoutMs, temperature);
  if (first) return first;
  await new Promise((r) => setTimeout(r, 4000));
  return quickLocalComplete(state, system, user, timeoutMs, temperature);
}

// ---------- Reply reminders ----------

/** The last messages of a chat, or null when they can't be read */
async function lastMessages(chat: PrivateChatInfo): Promise<WaMessage[] | null> {
  try {
    return await readMessages(chat.id, { limit: 8 });
  } catch {
    return null;
  }
}

/** One line of their last message, for the Needs you row (read on this computer, kept short) */
export function previewOf(msgs: WaMessage[] | null): string | undefined {
  const last = [...(msgs || [])].reverse().find((m) => !m.fromMe && m.text.trim());
  return last ? readablePreview(last.text.replace(/\s+/g, ' ').trim(), true).slice(0, 120) : undefined;
}

/** Ask the local model whether the last messages expect an answer ("thanks 👍" doesn't). */
async function needsReply(state: HolloAppState, msgs: WaMessage[] | null): Promise<boolean | null> {
  if (!msgs || msgs.length === 0) return null;
  const raw = await askLocal(
    state,
    'You look at the end of a private chat. Decide if the other person is waiting for a reply from "Me" (a question, a request, something that expects an answer, or a message that would be rude to leave unanswered). Messages like "thanks", "ok", "👍", "good night", or forwarded links usually do not need a reply. Answer with exactly one word: YES or NO.',
    formatForModel(msgs),
    60000,
    0
  );
  if (!raw) return null;
  return /\bYES\b/i.test(raw) ? true : /\bNO\b/i.test(raw) ? false : null;
}

async function updateReplyNudges(state: HolloAppState, chats: PrivateChatInfo[]): Promise<InboxItem[]> {
  const p = state.privacy;
  const now = Date.now();
  const threshold = Math.max(0.5, p.replyNudgeHours) * 3600_000;
  if (p.replyPaused) return [];
  const important = new Set(p.importantChats);
  const isReadable = readable(state);
  const existing = new Map(state.inbox.items.map((i) => [i.id, i]));
  const fresh: InboxItem[] = [];
  // A few model checks per scan (most recent chats first); the rest wait for the next scan
  let checks = 0;
  for (const chat of chats) {
    if (chat.isGroup || chat.isChannel || chat.lastFromMe) continue;
    if (!isReadable(chat)) continue;
    // Only people you chose (or everyone, if you switched an app to Everyone)
    if (!replyReminderAllowed(p, chat)) continue;
    const waited = now - chat.lastAt;
    if (waited < threshold || waited > 7 * DAY) continue;
    const id = `${chat.source === 'telegram' ? 'tg' : 'wa'}-nudge-${chat.id}-${chat.lastAt}`;
    if (existing.has(id)) continue;
    // People you marked important always count; for everyone else, skip chats that don't need an answer
    if (!important.has(chat.id) && checks >= 6) continue;
    if (!important.has(chat.id)) checks += 1;
    const msgs = await lastMessages(chat);
    // A photo, a sticker or "thanks 👍" on their own wait for nobody, also from people you chose
    const verdict = obviouslyNoReply(msgs) ? false : important.has(chat.id) ? true : await needsReply(state, msgs);
    // Model unavailable: don't guess for people you didn't mark — ask again next scan
    if (verdict === null && !important.has(chat.id)) continue;
    const incomingTail = (msgs || [])
      .slice(-4)
      .filter((m) => !m.fromMe && m.text.trim())
      .map((m) => m.text.trim())
      .join('\n')
      .slice(0, 1400);
    fresh.push({
      id,
      source: chat.source,
      kind: 'reply_nudge',
      chatId: chat.id,
      chatName: chat.name,
      title: `${chat.name} מחכה לתשובה שלך כבר ${waitedFor(now - waitingSince(msgs, chat.lastAt))}`,
      detail: previewOf(msgs),
      sourceText: incomingTail || undefined,
      // When their first unanswered message came, so the card can say "since 18:25"
      at: waitingSince(msgs, chat.lastAt),
      // The local model said no reply is needed: keep the verdict (so we don't ask again), but don't show it
      status: verdict === false ? 'dismissed' : 'new',
      createdAt: now,
    });
  }
  return fresh;
}

// ---------- Watched groups ----------

interface Extracted {
  items?: Array<{ type?: string; title?: string; date?: string; time?: string; detail?: string; msg?: number; said?: string; bring?: unknown }>;
}

/** A kindergarten's weekly letter is long, and what to bring is usually its last lines: read it whole */
const MESSAGE_MAX = 6000;
/** Longer than this, a message is read on its own: in a batch a small model skims it */
const LONG_MESSAGE = 700;

/** Messages in portions a small model reads well: short ones together, a long one alone */
function portions(msgs: WaMessage[]): WaMessage[][] {
  const out: WaMessage[][] = [];
  let cur: WaMessage[] = [];
  let used = 0;
  for (const m of msgs) {
    const long = m.text.length > LONG_MESSAGE;
    if (cur.length && (long || used + m.text.length > 3000)) { out.push(cur); cur = []; used = 0; }
    if (long) { out.push([m]); continue; }
    cur.push(m);
    used += m.text.length;
  }
  if (cur.length) out.push(cur);
  return out;
}

const SOURCE_MAX = MESSAGE_MAX;
const bringLine = (things: string[]) => (things.length ? `${/[\u0590-\u05FF]/.test(things.join('')) ? 'להביא' : 'Bring'}: ${things.join(', ')}` : '');

type GroupItem = NonNullable<Extracted['items']>[number] & { src?: WaMessage };

/**
 * The decision gate's way of reading a batch (engine/decisionGate.ts): null when the decision server
 * doesn't answer (read the usual way), 'unavailable' when the chat model doesn't (try again next scan).
 */
async function gatedRead(state: HolloAppState, chat: PrivateChatInfo, msgs: WaMessage[], since: number, today: Date): Promise<{ items: GroupItem[]; scores: GateScore[] } | null | 'unavailable'> {
  const gate = state.privacy.decisionGate!;
  // The few messages before this batch, so a short "we start at 11" has something to refer to
  const earlier = (await readMessages(chat.id, { sinceMs: since - 2 * DAY, limit: 150, fromSince: true }).catch(() => [] as WaMessage[]))
    .filter((m) => m.at <= since && m.text.trim())
    .slice(-6);
  // Cards Hollo already made for this group, oldest first (a later letter often names no day: it is in the first one)
  const cards = state.inbox.items.filter((i) => i.chatId === chat.id && i.kind !== 'reply_nudge').sort((a, b) => a.createdAt - b.createdAt);
  const scores = await scoreMessages(gate, chat.name, earlier, msgs);
  if (!scores) return null;
  const marked = pickForCheck(chat.name, msgs, scores, gate.threshold ?? GATE_DEFAULTS.threshold);
  const out: GroupItem[] = [];
  let at = 0;
  for (const part of portions(msgs)) {
    const flags = marked.slice(at, at + part.length);
    const context = [...earlier, ...msgs.slice(0, at)].slice(-8);
    at += part.length;
    if (!flags.some(Boolean)) continue;
    const user = [
      context.length ? `Earlier messages in this group (context only, already read, do not list them):\n${formatForModel(context, false, 300)}\n\nNEW messages:` : '',
      part.map((m, k) => formatForModel([m], true, MESSAGE_MAX).replace(/^#1 /, `#${k + 1}${flags[k] ? ' CHECK' : ''} `)).join('\n'),
    ].filter(Boolean).join('\n');
    const system = checkPrompt(SOURCE_NAME[chat.source], chat.name, calendarTable(today));
    let raw = await askLocal(state, system, user, 120000, 0);
    if (raw === null) return 'unavailable'; // local model unavailable — try again next scan, from the same point
    let parsed = modelJson<{ checks?: Check[] }>(raw) || { checks: [] };
    // No answer for a marked message: ask once more, like the usual scan does for a batch that looks important
    if (itemsFromChecks(parsed.checks, part, flags).missing.length) {
      const again = await askLocal(state, system, user, 120000, 0.7);
      const next = again === null ? null : modelJson<{ checks?: Check[] }>(again);
      if (next && itemsFromChecks(next.checks, part, flags).missing.length < itemsFromChecks(parsed.checks, part, flags).missing.length) {
        parsed = next;
        raw = again;
      }
    }
    if (process.env.ORION_DEBUG_INBOX) console.log('[inbox] gated check output:', raw);
    for (const c of itemsFromChecks(parsed.checks, part, flags).items) {
      const src = part[c.msg - 1];
      // A message that names no day: the day from an earlier message or card about the same thing, or none
      const before: EarlierMention[] = [
        ...cards.map((i) => ({ text: `${i.title}\n${i.sourceText || ''}`, date: i.event?.date || i.due })),
        ...[...earlier, ...msgs].filter((m) => m.at < src.at).map((m) => ({ text: m.text, at: m.at })),
      ];
      const date = gateDate(c.date, src.text, src.at, before);
      // One person going somewhere now, "whoever wants can join": not a task. Or it is already over
      if (spontaneousInvite(src.text, src.at) || alreadyOver(date, c.time)) continue;
      out.push({ type: c.type, title: c.title, date, time: c.time, said: c.said, bring: asksToBring(part[c.msg - 1].text) ? c.bring : [], detail: c.detail, msg: c.msg, src: part[c.msg - 1] });
    }
  }
  return { items: out, scores };
}

/** The trial's side-by-side log, in Hollo's own data folder on this computer */
function logShadow(line: string): void {
  try {
    appendFileSync(join(app.getPath('userData'), 'decision-gate-trial.jsonl'), line + '\n', { mode: 0o600 });
  } catch (err) {
    console.warn('[inbox] decision gate log:', err);
  }
}

async function scanGroup(state: HolloAppState, chat: PrivateChatInfo, since: number): Promise<{ items: InboxItem[]; cursor: number; cancelled?: string[] } | null> {
  const read = await readMessages(chat.id, { sinceMs: since, limit: 150, fromSince: true });
  const theirs = read.filter((m) => !m.fromMe);
  if (theirs.length === 0) return { items: [], cursor: read.length ? read[read.length - 1].at : since };
  // As many as the model can read; the rest waits for the next scan (the cursor stops where it read)
  const { batch: msgs, cursor } = fitBatch(theirs, read, since, (m) => formatForModel([m], true, MESSAGE_MAX).length, 12000);
  const today = new Date();
  const ask = (part: WaMessage[], temperature: number) => askLocal(
    state,
    [
      `You help a busy parent not miss things in a ${SOURCE_NAME[chat.source]} group ("${chat.name}"). Read the new messages and list ONLY what he must act on or know:`,
      '- events with a day or time (meeting, party, trip, show, early pickup, closed day)',
      '- requests to the parents or to everyone (bring something, pay, sign, reply, volunteer)',
      '- deadlines and changes to the usual schedule',
      '- any reminder about a day, even a short one in the middle of small talk that does not say what happens that day ("רק מזכירה לגבי יום חמישי"): give it as a "note" with that day',
      'Ignore greetings, thanks, chit-chat, photos and anything already over. But a message that mixes small talk with a reminder or a request still counts: take the reminder out of it.',
      'READ EVERY MESSAGE TO ITS LAST LINE. Long letters from a teacher are mostly about what the children learn (songs, stories, topics): ignore that part. What matters is often at the end: a trip or an event, and a list of what to bring, wear, pay or sign. A topic, season or story the children will learn about, with nothing for the parent to do, is NOT an item.',
      '- "bring": EVERY thing the message asks to bring, wear or prepare, one per entry, short, in the words of the message (e.g. ["כובע","בקבוק מים","בגדים להחלפה"]). [] when there is none. Never leave out a thing from the list, and never add one that is not written. What the message says is NOT needed or must stay at home does not go in.',
      '- What one family does or asks for itself is NOT an item, also when it names a day: their own trip, a sick child, something lost, a recommendation, something for sale.',
      '- A later message CANCELS something: give ONE item only, with "בוטל" in the title, the day it was planned for, "msg" of the cancelling message, and "bring": [].',
      'GROUPING & CONTEXT (critical):',
      '- If several requests belong to the SAME event or announcement (for example: bringing wine, bringing vegetables, and signing up what each family brings for one party/picnic), MERGE them into ONE item instead of separate items!',
      '- NEVER write a bare context-free title like "להביא יין" or "להביא ירקות". ALWAYS include what event, occasion, or topic it belongs to (e.g. "מסיבת חנוכה בגן: להביא יין וירקות ולרשום מה כל משפחה מביאה").',
      '- Always fill "date" if the announcement or surrounding messages mention when the event/deadline is, even for type "note" (so old requests expire automatically after that day).',
      'Dates: each message starts with the day it was SENT. "Tomorrow", "today", "tonight" and weekdays count from THAT day, not from today: "מחר" in a message sent on Monday means Tuesday, even if you read it on Tuesday.',
      `"Friday" or "this Friday" means the next Friday on or after the day the message was sent. Calendar (today is the first line):\n${calendarTable(today)}`,
      'For each item also give "msg": the number (#) of the message the item/day comes from, and "said": the exact words in that message that give the day and time, copied as written (e.g. "מחר ב-16:00", "ביום שישי", "12.12"). If a later message changes the day or time, use the later message.',
      'Reply with JSON only: {"items":[{"type":"event" or "note","title":"clear line in Hebrew including event/topic context","date":"YYYY-MM-DD or \'\'","time":"HH:MM or \'\'","msg":3,"said":"words from the message","bring":[],"detail":"one short clear sentence in Hebrew explaining the full context and what is needed"}]}',
      'Do not write a calendar date in "title" or "detail".',
      'Write Hebrew in Hebrew letters only. Never use Arabic, Russian or any other alphabet, unless the message itself is written in it.',
      'If there is nothing important, reply {"items":[]}.',
    ].join('\n'),
    formatForModel(part, true, MESSAGE_MAX),
    120000,
    temperature
  );
  type Found = NonNullable<Extracted['items']>[number] & { src?: WaMessage; things?: string[] };
  const found: Found[] = [];
  const withBring = (here: Found[]) => {
    for (const src of new Set(here.map((f) => f.src))) {
      if (!src) continue;
      const same = here.filter((f) => f.src === src);
      const days = same.map((f) => ({ bring: f.bring, date: eventDay({ said: String(f.said || ''), text: same.length === 1 ? src.text : undefined, modelDate: String(f.date || ''), sentAt: src.at })?.date }));
      shareBring(days, src.text, bringDay(src.text, src.at)).forEach((list, i) => { same[i].things = list; });
    }
    return here;
  };
  // The usual way: Hollo's group prompt on each portion. Null when the local model doesn't answer
  const usual = async (): Promise<Found[] | null> => {
    const out: Found[] = [];
    for (const part of portions(msgs)) {
      let raw = await ask(part, 0);
      // Small models sometimes answer "nothing" on a batch that clearly has a date or a request — ask once more
      const looksImportant = /\d{1,2}:\d{2}|יום (?:ראשון|שני|שלישי|רביעי|חמישי|שישי)|מחר|תזכורת|להביא|לשלם|ש"ח|₪|נא |deadline|tomorrow|remind/i.test(
        part.map((m) => m.text).join(' ')
      );
      if (looksImportant && (modelJson<Extracted>(raw)?.items?.length ?? 0) === 0) raw = await ask(part, 0.7);
      if (process.env.ORION_DEBUG_INBOX) console.log('[inbox] group model output:', raw);
      if (raw === null) return null; // local model unavailable — try again next scan, from the same point
      // An answer that can't be read, twice: go on (the safety net below still catches a plain reminder).
      // Stopping here would read the same message again every few minutes and never reach the next ones
      const parsed = modelJson<Extracted>(raw) || { items: [] };
      out.push(...withBring((parsed.items || []).map((it) => ({ ...it, src: part.length === 1 ? part[0] : Number.isInteger(it.msg) ? part[it.msg! - 1] : undefined }))));
    }
    return out;
  };
  // Decision gate (off by default): a small decision model flags the messages that may need you, the chat
  // model checks only those. No answer from the decision server: read the usual way
  const gate = state.privacy.decisionGate;
  const gated = gate?.enabled ? await gatedRead(state, chat, msgs, since, today) : null;
  if (gated === 'unavailable') return null;
  if (gated) {
    found.push(...withBring(gated.items));
    // Side by side, for the trial: what the usual scan would have made of the same messages (no cards from it)
    if (gate!.shadow !== false) logShadow(shadowLine(chat.name, msgs, gated.scores, found, await usual(), Date.now(), gate!.logScores === true));
  } else {
    const got = await usual();
    if (!got) return null;
    found.push(...got);
  }
  const now = Date.now();
  // A message read again (after an upgrade): its new card takes the place of the old one, unless you already dealt with that
  const before = state.inbox.items.filter((i) => i.chatId === chat.id && i.kind !== 'reply_nudge');
  const handled = before.filter((i) => i.status !== 'new' || i.added?.reminder || i.added?.calendar);
  const seen = new Set(handled.map((i) => `${i.chatId}|${i.title}|${i.event?.date || ''}`));
  const items: InboxItem[] = [];
  // A plan that a later message in this batch cancels: one card, "בוטל", on the plan's day
  const cancels = cancelledBy(msgs);
  const planCards = new Set(found.filter((f) => f.src && cancels.has(f.src)).map((f) => cancels.get(f.src!)));
  const cancelled: string[] = [];
  const todayIso = localIso(new Date());
  for (const it of found) {
    const src = it.src;
    // An ad, one parent's offer to bring or drive, a thank-you for what was already done: not a task
    if (src && notForYou(src.text, src.at)) continue;
    // The cancelling message's own card, when the plan it cancels has one (that one becomes the card)
    if (src && planCards.has(src)) continue;
    const cancelBy = src ? cancels.get(src) : undefined;
    const isCancelMsg = Boolean(src && !cancelBy && isCancel(src.text));
    // What a cancelling message cancels: a plan in this batch, else a card from an earlier scan
    const plan = isCancelMsg ? [...cancels].find(([, c]) => c === src)?.[0] : undefined;
    const oldPlan = isCancelMsg && !plan
      ? before.find((o) => !isCancel(o.title) && (o.event?.date || o.due || '') >= todayIso && related(src!.text, `${o.title}\n${o.sourceText || ''}`))
      : undefined;
    const rawName = String(it.title || '').trim().slice(0, 140);
    const named = cancelBy ? cancelTitle(rawName, cancelBy.text) : isCancelMsg && !isCancel(rawName) ? cancelTitle(rawName || oldPlan?.title || '', src!.text) : rawName;
    if (!named) continue;
    const all = src?.text ?? msgs.map((m) => m.text).join('\n');
    // Nothing to bring for what was cancelled, and never what the message says is not needed
    const bring = cancelBy || isCancelMsg ? [] : dropNegated((it.things || []).filter((thing) => !strayAlphabet(thing, all)), all);
    const sentAt = src?.at ?? msgs[msgs.length - 1].at;
    // Words in an alphabet the message doesn't use: the model's slip, so the message names it instead
    const named1 = strayAlphabet(named, all) ? (src ? reminderIn(src.text, sentAt)?.title || openingWords(src.text) : '') : named;
    // "תזכורת ליום חמישי" says nothing more than the message did: then the message's own words are better
    const own = src && (isVague({ title: named, bring }) || isVague({ title: src.text })) && src.text.trim().length <= 120 ? cleanInboxText(src.text.trim().replace(/\s*\n\s*/g, ', ')) : '';
    const title = titleWithBring(own || withoutDay(src ? dropInventedDates(named1, src.text) || named1 : named1), bring);
    if (!title) continue;
    // The day, worked out from the words the message used and the day THAT message was sent (not from
    // the model's own date: small models count "tomorrow" from today). No usable day → no date at all.
    const said = String(it.said || '').trim().slice(0, 120) || undefined;
    const day = eventDay({ said, text: src?.text, modelDate: String(it.date || ''), sentAt });
    // No quoted day: the words around the reminder count, not another "today" elsewhere in the message
    const cued = src && !(said && resolveDay(said, sentAt)) ? reminderIn(src.text, sentAt)?.date : undefined;
    // A cancellation that names no day is about the plan's day
    const planDay = plan ? eventDay({ said, text: plan.text, modelDate: String(it.date || ''), sentAt: plan.at })?.date : oldPlan ? oldPlan.event?.date || oldPlan.due : undefined;
    const ownDay = src && isCancelMsg ? cued || (resolveDay(src.text, sentAt) ? day?.date : undefined) : undefined;
    const date = isCancelMsg && planDay ? ownDay || planDay : cued || day?.date;
    if (oldPlan && !handled.includes(oldPlan) && !cancelled.includes(oldPlan.id)) cancelled.push(oldPlan.id);
    if (process.env.ORION_DEBUG_INBOX) console.log('[inbox] date', { title, said, msg: it.msg, model: it.date, sent: new Date(sentAt).toString(), date, how: day?.how });
    // In a long letter: no day in the message's words and nothing to bring is the week's topic, not a task
    if (src && src.text.length > LONG_MESSAGE && !bring.length && !(said && resolveDay(said, sentAt)) && !cued) continue;
    // Already over — nothing to do about it
    if (date && date < localIso(new Date())) continue;
    const time = /^\d{1,2}:\d{2}$/.test(String(it.time || '')) ? String(it.time) : undefined;
    const key = `${chat.id}|${title}|${date || ''}`;
    if (seen.has(key) || (src && handled.some((i) => i.at === src.at && (i.event?.date || i.due) === date && (i.bring?.length || !bring.length)))) continue;
    seen.add(key);
    const isEvent = it.type === 'event' && Boolean(date);
    // Keep nearby thread messages (within 15 min of the matched message) so the detail view shows full context
    const idx = src ? msgs.indexOf(src) : -1;
    const contextLines = idx >= 0
      ? msgs
          .slice(Math.max(0, idx - 2), Math.min(msgs.length, idx + 3))
          .filter((m) => Math.abs(m.at - sentAt) <= 15 * 60_000 && m.text.trim())
          .map((m) => (m.sender ? `${m.sender}: ${m.text.trim()}` : m.text.trim()))
      : [];
    const sourceText = (contextLines.length ? contextLines.join('\n\n') : src?.text?.trim() || '').slice(0, SOURCE_MAX) || undefined;
    // The message's own line about that day, when it has one: a small model gets weekdays and wishes wrong
    const quoted = src && date ? lineAbout(src.text, date, sentAt) : '';
    const said1 = cancelBy ? cleanInboxText(cancelBy.text.trim()) : cleanInboxText(quoted || (own ? '' : cleanLine(dropInventedDates(String(it.detail || '').trim(), src?.text || ''), all)));
    const cleanedDetail = [bringLine(bring), said1].filter(Boolean).join('\n').slice(0, 900) || undefined;
    items.push({
      id: `grp-${chat.id}-${now}-${items.length}`,
      source: chat.source,
      kind: isEvent ? 'group_event' : 'group_note',
      chatId: chat.id,
      chatName: chat.name,
      title,
      detail: cleanedDetail,
      sender: src?.sender || undefined,
      sourceText,
      at: sentAt,
      event: isEvent ? { title, date, time, said, sentAt } : undefined,
      bring: bring.length ? bring : undefined,
      due: !isEvent ? date : undefined,
      status: 'new',
      createdAt: now,
    });
  }
  // A plain reminder with a day that the model passed over: keep it, in the message's own words
  const covered = [...handled, ...items].map((i) => i.event?.date || i.due).filter((d): d is string => Boolean(d));
  // A plan and its cancellation that the model passed over (Qwen often answers nothing): one card, in code
  for (const [plan, by] of cancels) {
    const day = eventDay({ text: plan.text, sentAt: plan.at })?.date;
    if (!day || day < todayIso || items.some((i) => (i.event?.date || i.due) === day && isCancel(i.title))) continue;
    items.push({
      id: `grp-${chat.id}-${now}-${items.length}`,
      source: chat.source,
      kind: 'group_note',
      chatId: chat.id,
      chatName: chat.name,
      title: cleanInboxText(cancelLine(by.text)) || cancelTitle('', by.text),
      detail: cleanInboxText(by.text.trim()).slice(0, 900) || undefined,
      sender: by.sender || undefined,
      sourceText: `${plan.text.trim()}\n\n${by.text.trim()}`.slice(0, SOURCE_MAX),
      at: by.at,
      due: day,
      status: 'new',
      createdAt: now,
    });
  }
  const plain = msgs.filter((m) => !notForYou(m.text, m.at) && !cancels.has(m));
  for (const m of missedReminders(plain, covered, localIso(new Date()))) {
    const text = m.msg.text.trim();
    const bring = bringList(text);
    const title = titleWithBring(cleanInboxText(m.title) || m.title, bring);
    items.push({
      id: `grp-${chat.id}-${now}-${items.length}`,
      source: chat.source,
      kind: 'group_note',
      chatId: chat.id,
      chatName: chat.name,
      title,
      bring: bring.length ? bring : undefined,
      detail: [bringLine(bring), text.length > m.title.length + 12 ? cleanInboxText(excerptFrom(text, m.cue, 400)) : ''].filter(Boolean).join('\n') || undefined,
      sender: m.msg.sender || undefined,
      sourceText: text.slice(0, SOURCE_MAX) || undefined,
      at: m.msg.at,
      due: m.date,
      status: 'new',
      createdAt: now,
    });
  }
  return { items, cursor, cancelled };
}

// ---------- Channels: picks by your interests ----------

interface Picked {
  picks?: Array<{ n?: number; title?: string; why?: string }>;
}

function linkKey(item: { chatId?: string; link?: string }): string {
  return `${item.chatId || ''}|${item.link || ''}`;
}

/** Drops cards whose link (within the same chat) already has a card, newest list first */
function dedupeByLink(items: InboxItem[]): InboxItem[] {
  const seen = new Set<string>();
  return items.filter((i) => {
    if (!i.link) return true;
    const key = linkKey(i);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function scanPicks(
  state: HolloAppState,
  channels: Array<{ chat: PrivateChatInfo; since: number }>
): Promise<{ items: InboxItem[]; cursors: Record<string, number> } | null> {
  const interests = (state.privacy.pickInterests || state.profile.interests || '').trim();
  if (!interests) return { items: [], cursors: {} };
  const posts: Array<{ chat: PrivateChatInfo; msg: SourceMessage }> = [];
  const cursors: Record<string, number> = {};
  for (const { chat, since } of channels) {
    const read = await readMessages(chat.id, { sinceMs: since, limit: 40, fromSince: true });
    const wanted = read.filter((m) => !m.fromMe && m.text.length > 15 && !/^\[(photo|file|message)\]$/.test(m.text));
    // At most 25 posts a channel and 80 in all; what doesn't fit is read next scan, not dropped
    const room = Math.max(0, 80 - posts.length);
    if (room === 0) {
      cursors[chat.id] = since;
      continue;
    }
    const fit = fitBatch(wanted, read, since, () => 0, Infinity, Math.min(25, room));
    cursors[chat.id] = fit.cursor;
    for (const msg of fit.batch) posts.push({ chat, msg });
  }
  if (posts.length === 0) return { items: [], cursors };
  const list = posts
    .map((p, i) => `#${i + 1} [${p.chat.name}] ${p.msg.text.replace(/\s+/g, ' ').slice(0, 500)}`)
    .join('\n');
  const batch = posts;
  const raw = await askLocal(
    state,
    [
      'You scan new posts from channels the user follows (deals, shopping, news) and pick what he would really want to see.',
      `He is interested in: ${interests}`,
      'Pick at most 5 posts: a good deal on something he wants, or a product / news item that clearly matches his interests. Skip everything else (unrelated deals, generic ads, repeats).',
      'Reply with JSON only: {"picks":[{"n":<post number>,"title":"short line in Hebrew: what it is, with the price if there is one","why":"very short reason in Hebrew"}]}',
      'Write Hebrew in Hebrew letters only. Never use Arabic, Russian or any other alphabet, unless the post itself is written in it.',
      'If nothing fits, reply {"picks":[]}.',
    ].join('\n'),
    list,
    120000,
    0
  );
  const parsed = modelJson<Picked>(raw);
  if (!parsed) return null;
  const now = Date.now();
  const items: InboxItem[] = [];
  const seenLinks = new Set(state.inbox.items.filter((i) => i.link).map(linkKey));
  for (const pick of (parsed.picks || []).slice(0, 5)) {
    const post = batch[Number(pick.n) - 1];
    if (!post || !String(pick.title || '').trim()) continue;
    // A title with words in another alphabet is the model's slip: the post's own first line instead
    const title = cleanLine(String(pick.title).trim().slice(0, 160), post.msg.text, cleanInboxText(openingWords(post.msg.text)));
    if (!title) continue;
    // The same post is often forwarded twice in one channel: one card per link per chat
    if (post.msg.link) {
      const key = linkKey({ chatId: post.chat.id, link: post.msg.link });
      if (seenLinks.has(key)) continue;
      seenLinks.add(key);
    }
    const cleanSnippet = cleanInboxText(post.msg.text).slice(0, 200);
    const why = cleanLine(cleanInboxText(String(pick.why || '')).slice(0, 140), post.msg.text);
    const detail = cleanSnippet && cleanSnippet.length > why.length + 12 ? cleanSnippet : why || cleanSnippet || undefined;
    const dealUrl = extractDealUrl(post.msg.text);
    items.push({
      id: `pick-${post.chat.id}-${post.msg.id ?? post.msg.at}`,
      source: post.chat.source,
      kind: 'pick',
      chatId: post.chat.id,
      chatName: post.chat.name,
      title,
      detail,
      sender: post.msg.sender || undefined,
      sourceText: post.msg.text.trim().slice(0, 1400) || undefined,
      dealUrl,
      at: post.msg.at,
      link: post.msg.link,
      status: 'new',
      createdAt: now,
    });
  }
  return { items, cursors };
}

// ---------- Scan ----------

function notifyNew(state: HolloAppState, items: InboxItem[]): void {
  const p = state.privacy;
  const shown = items.filter((i) => i.status === 'new');
  if (!p.notify || shown.length === 0 || !Notification.isSupported() || inQuietHours(p.quietFrom, p.quietTo)) return;
  const first = shown[0];
  // Do not disturb: held for the summary at its end
  if (isDndOn()) {
    holdItem({ kind: 'messages', title: first.kind === 'reply_nudge' ? first.chatName : first.title, body: shown.slice(0, 3).map((i) => i.title).join('\n') });
    return;
  }
  holloNotification({
    title: shown.length === 1 ? (first.kind === 'reply_nudge' ? sourceMetaFor(first.source).label : first.kind === 'pick' ? 'Found for you' : first.chatName) : `${shown.length} things for you`,
    // One thing from a group: what it says, and the question
    body: shown.length > 1 ? shown.slice(0, 3).map((i) => i.title).join('\n')
      : canOffer(first) ? `${first.title}\n${/[\u0590-\u05FF]/.test(first.title) ? 'להזכיר לך או להוסיף ליומן?' : 'Remind you, or add it to the calendar?'}` : first.title,
    silent: false,
    onClick: () => onOpen?.(),
  });
}

/** macOS took the permission back (it can after an update): say so, instead of quietly finding nothing */
function alertAccessLost(): void {
  const store = getStore();
  const { inbox, privacy: p } = store.getState();
  if (inbox.whatsapp.status === 'ok') {
    if (inbox.whatsapp.accessAlertedAt) store.updateState((d) => { d.inbox.whatsapp.accessAlertedAt = undefined; });
    return;
  }
  const hadChats = inbox.chats.some((c) => (c.source || 'whatsapp') === 'whatsapp');
  if (!Notification.isSupported() || !shouldAlertAccessLost({ status: inbox.whatsapp.status, hadChats, alertedAt: inbox.whatsapp.accessAlertedAt, notify: p.notify, quiet: inQuietHours(p.quietFrom, p.quietTo) || isDndOn() })) return;
  holloNotification({
    title: 'WhatsApp',
    body: 'Hollo לא יכול לקרוא את WhatsApp. לחץ כדי להחזיר את ההרשאה.\nHollo can’t read WhatsApp. Click to fix the permission.',
    silent: false,
    onClick: () => onOpen?.(),
  });
  store.updateState((d) => { d.inbox.whatsapp.accessAlertedAt = Date.now(); });
}

async function scanInner(opts: { notify: boolean }): Promise<void> {
  const store = getStore();
  const state = store.getState();
  const now = Date.now();
  const sources = sourcesFor(state);
  const statusPatch: Partial<Record<'whatsapp' | 'telegram', HolloAppState['inbox']['whatsapp'] | HolloAppState['inbox']['telegram']>> = {};
  const chats: PrivateChatInfo[] = [];
  const failed = new Set<string>();
  for (const id of ['whatsapp', 'telegram'] as const) {
    const src = sources.find((s) => s.id === id);
    if (!src) {
      statusPatch[id] = { status: 'off', detail: 'Off', checkedAt: now };
      continue;
    }
    try {
      const access = await src.access();
      if (access.status !== 'ok') {
        statusPatch[id] = { status: access.status as never, detail: access.detail, checkedAt: now, account: access.account };
        failed.add(id);
        continue;
      }
      const list = (await src.readChats()).slice(0, 400);
      chats.push(...list);
      statusPatch[id] = { status: 'ok', detail: `${access.detail} · ${list.length} chats`, checkedAt: now, account: access.account };
    } catch (err) {
      statusPatch[id] = { status: 'error', detail: `Could not read ${src.label}: ${(err as Error).message}`.slice(0, 200), checkedAt: now };
      failed.add(id);
    }
  }
  store.updateState((d) => {
    d.inbox.whatsapp = { ...d.inbox.whatsapp, ...(statusPatch.whatsapp as HolloAppState['inbox']['whatsapp']) };
    d.inbox.telegram = { ...(d.inbox.telegram || { status: 'off', detail: '', checkedAt: 0 }), ...(statusPatch.telegram as HolloAppState['inbox']['telegram']) };
  });
  alertAccessLost();
  // A source that failed this time keeps its last chat list (so pickers and context don't flicker)
  const kept = store.getState().inbox.chats.filter((c) => failed.has(c.source || 'whatsapp'));
  const allChats = [...chats, ...kept].sort((a, b) => b.lastAt - a.lastAt);
  if (sources.length === 0 || (chats.length === 0 && kept.length === 0)) {
    store.updateState((d) => {
      d.inbox.chats = allChats;
    });
    onChange?.();
    if (chats.length === 0) return;
  }
  const byId = new Map(allChats.map((c) => [c.id, c]));
  const live = new Set<string>(chats.map((c) => c.source));
  store.updateState((d) => {
    d.inbox.chats = allChats;
    // You answered (or a newer message replaced it): the reminder is done
    for (const item of d.inbox.items) {
      if (item.kind !== 'reply_nudge' || item.status !== 'new' || !live.has(item.source)) continue;
      const c = byId.get(item.chatId);
      if (!c || c.lastFromMe || c.lastAt !== item.at) item.status = 'done';
    }
    d.inbox.items = d.inbox.items.filter((i) => now - i.createdAt < (i.kind === 'pick' ? KEEP_PICKS_MS : KEEP_ITEMS_MS));
    // Reminders about people you didn't choose (or no longer choose) go away
    d.inbox.items = pruneUnchosen(d.inbox.items, d.privacy);
  });
  onChange?.();

  const added: InboxItem[] = [];
  const nudges = await updateReplyNudges(store.getState(), chats.filter((c) => live.has(c.source)));
  added.push(...nudges);

  // Reading groups got better: go over the last days once more
  if ((store.getState().inbox.groupScanVersion || 1) < GROUP_SCAN_VERSION) {
    store.updateState((d) => {
      d.inbox.groupCursor = rewindCursors(d.inbox.groupCursor, d.privacy.watchedGroups, now - 3 * DAY);
      d.inbox.groupScanVersion = GROUP_SCAN_VERSION;
    });
  }

  const cursors: Record<string, number> = {};
  // Cards a later message cancelled (and you had not acted on): their "בוטל" card takes their place
  const cancelledCards: string[] = [];
  for (const gid of store.getState().privacy.watchedGroups) {
    const chat = byId.get(gid);
    if (!chat) continue;
    const since = store.getState().inbox.groupCursor[gid] || now - 3 * DAY;
    if (chat.lastAt <= since || !live.has(chat.source)) continue;
    try {
      const res = await scanGroup(store.getState(), chat, since);
      if (!res) continue;
      cursors[gid] = res.cursor;
      added.push(...res.items);
      cancelledCards.push(...(res.cancelled || []));
    } catch (err) {
      console.warn('[inbox] group scan failed:', (err as Error).message);
    }
  }

  // Channels you chose for picks (deals, news): one batch, matched to your interests
  const pickTargets = store
    .getState()
    .privacy.pickChannels.map((id) => byId.get(id))
    .filter((c): c is PrivateChatInfo => Boolean(c) && live.has(c!.source))
    .map((chat) => ({ chat, since: store.getState().inbox.groupCursor[chat.id] || now - DAY }))
    .filter((t) => t.chat.lastAt > t.since);
  if (pickTargets.length) {
    try {
      const res = await scanPicks(store.getState(), pickTargets);
      if (res) {
        Object.assign(cursors, res.cursors);
        added.push(...res.items);
      }
    } catch (err) {
      console.warn('[inbox] picks scan failed:', (err as Error).message);
    }
  }

  // Two groups about the same trip, or "don't forget Thursday" next to the full message: one card
  const merged = mergeCards(store.getState().inbox.items, added, (i) => i.status !== 'new' || Boolean(i.added));
  const add = merged.add;
  const remove = [...merged.remove, ...cancelledCards];
  if (added.length > 0 || Object.keys(cursors).length > 0) {
    store.updateState((d) => {
      // Pruned here too: you may have stopped following a group while this was reading it
      d.inbox.items = dedupeByLink([...pruneUnchosen(add, d.privacy), ...d.inbox.items.filter((i) => !remove.includes(i.id))]).slice(0, 300);
      d.inbox.groupCursor = { ...d.inbox.groupCursor, ...cursors };
    });
    onChange?.();
    if (opts.notify) notifyNew(store.getState(), pruneUnchosen(add, store.getState().privacy));
  }
}

/** Run a scan now (one at a time). */
/** Did this chat write after `since`? null when it can't be read now (app closed, access, error). */
export async function chatRepliedSince(chatId: string, since: number): Promise<boolean | null> {
  try {
    const msgs = await readMessages(chatId, { sinceMs: since, limit: 40, fromSince: true });
    return repliedAfter(msgs, since);
  } catch {
    return null;
  }
}

async function pollRegisteredProviders(): Promise<void> {
  const providers = listInboxProviders().filter((p) => typeof p.poll === 'function');
  if (!providers.length) return;
  const state = getStore().getState();
  const collected: InboxItem[] = [];
  for (const p of providers) {
    if (!p.isConnected(state)) continue;
    try {
      const res = await p.poll!(state);
      for (const item of res?.items || []) {
        if (item && item.id) collected.push({ ...item, source: item.source || p.id });
      }
    } catch (err) {
      console.warn(`[inbox] provider ${p.id} poll failed:`, err);
    }
  }
  if (!collected.length) return;
  getStore().updateState((d) => {
    const existing = new Map((d.inbox.items || []).map((i) => [i.id, i]));
    for (const item of collected) {
      const prev = existing.get(item.id);
      if (prev?.status === 'dismissed' || prev?.status === 'done') continue;
      existing.set(item.id, prev ? { ...prev, ...item } : item);
    }
    d.inbox.items = [...existing.values()];
  });
  onChange?.();
}

export function scanPrivateInbox(opts: { notify?: boolean; byYou?: boolean } = {}): Promise<void> {
  if (scanning) return scanning;
  // Inbox may read your chats only as Settings → Permissions → Read your messages says
  if (!inboxMayRead(getStore().getState().capabilities, Boolean(opts.byYou)).ok) return Promise.resolve();
  scanning = scanInner({ notify: opts.notify !== false })
    .then(() => pollRegisteredProviders())
    .catch((err) => console.warn('[inbox] scan failed:', err))
    .finally(() => {
      scanning = null;
    });
  return scanning;
}

export function startPrivateInbox(handlers: { onChange: () => void; onOpen: () => void }): void {
  onChange = handlers.onChange;
  onOpen = handlers.onOpen;
  if (timer) return;
  setTimeout(() => void scanPrivateInbox(), 20_000);
  timer = setInterval(() => void scanPrivateInbox(), SCAN_EVERY_MS);
}

export function stopPrivateInbox(): void {
  if (timer) clearInterval(timer);
  timer = null;
}

// ---------- Chat: "who haven't I answered?", "what's new in the kindergarten group?" ----------

const PRIVATE_WORDS =
  /(טלגרם|telegram|וואטסאפ|ווטסאפ|ווטסאפ|וואצאפ|ווצאפ|whats\s?app|הודעות|הודעה|לא עניתי|לא ענית|מחכה לתשובה|מחכים לתשובה|מי כתב|כתבו לי|כתב לי|כתבה לי|unanswered|haven'?t (?:i )?(?:answered|replied)|who (?:wrote|texted|messaged)|my messages|קבוצת|בקבוצה|הקבוצה)/i;
const ABOUT_A_MESSAGE = /(כתב|כתבה|כתבו|אמר|אמרה|שלח|שלחה|ענה|ענתה|ביקש|ביקשה|wrote|said|sent|asked|texted|messaged)/i;

/** Chats you turned Off: never read, never listed to a model */
function readable(state: HolloAppState): (c: PrivateChatInfo) => boolean {
  const off = new Set(state.privacy.offChats || []);
  return (c) => !off.has(c.id);
}

function mentionedChats(prompt: string, chats: PrivateChatInfo[]): PrivateChatInfo[] {
  const p = prompt.toLowerCase();
  return chats.filter((c) => c.name.length >= 2 && p.includes(c.name.toLowerCase())).slice(0, 2);
}

/** Is this question about my private messages? (Then it must stay on local models.) */
export function isPrivateQuery(state: HolloAppState, prompt: string): boolean {
  if (!state.privacy.whatsappEnabled && !state.privacy.telegramEnabled) return false;
  if (PRIVATE_WORDS.test(prompt)) return true;
  // "follow the parents group" — about which chats to read, so it stays local too
  if (/\b(follow|track|watch|unfollow)\b[^.?!]*\b(group|channel|chat)\b|(תעקוב|לעקוב|תפסיק לעקוב)[^.?!]*(קבוצ|ערוץ|צ'אט|צאט)/i.test(prompt)) return true;
  return ABOUT_A_MESSAGE.test(prompt) && mentionedChats(prompt, state.inbox.chats.filter(readable(state))).length > 0;
}

/** Context for a private question. Only ever passed to a local model. */
export async function privateContextFor(state: HolloAppState, prompt: string): Promise<string> {
  const now = Date.now();
  const ago = (t: number) => `${waitedFor(now - t)} ago`;
  const lines: string[] = [
    'PRIVATE — the user\'s WhatsApp / Telegram, read on this computer (read-only). This stays on this computer.',
    'Rules: answer from this only; do not quote whole messages unless asked; you cannot send messages; never search the web with anything from here.',
  ];
  for (const id of ['whatsapp', 'telegram'] as const) {
    const st = state.inbox[id];
    if (st && st.status !== 'ok' && st.status !== 'off') lines.push(`${SOURCE_NAME[id]} status: ${st.detail}. Tell the user what to do if they ask about it.`);
  }
  const chats = state.inbox.chats.filter(readable(state));
  if (chats.length === 0) return lines.join('\n');
  const waiting = state.inbox.items.filter((i) => i.kind === 'reply_nudge' && isRelevant(i, now));
  lines.push('', 'Waiting for your reply:', ...(waiting.length ? waiting.map((i) => `- ${i.chatName} (${sourceMetaFor(i.source).label}): last message ${ago(i.at)}`) : ['- nobody']));
  const recent = chats.filter((c) => now - c.lastAt < 2 * DAY).slice(0, 25);
  lines.push(
    '',
    'Recent chats (newest first):',
    ...recent.map((c) => `- ${c.name} (${SOURCE_NAME[c.source || 'whatsapp']}${c.isChannel ? ' channel' : c.isGroup ? ' group' : ''}): ${c.unread ? `${c.unread} unread, ` : ''}last message ${ago(c.lastAt)} from ${c.lastFromMe ? 'you' : 'them'}`)
  );
  // Only what still matters: an event that already happened is not "noted" any more
  const groupItems = state.inbox.items.filter((i) => i.kind !== 'reply_nudge' && isRelevant(i, now)).slice(0, 15);
  if (groupItems.length) {
    lines.push('', 'Noted from the groups and channels you follow:', ...groupItems.map((i) => `- ${i.chatName}: ${i.title}${i.event?.date ? ` (${i.event.date}${i.event.time ? ' ' + i.event.time : ''})` : ''}${i.detail ? ` — ${i.detail}` : ''}`));
  }
  for (const chat of mentionedChats(prompt, chats)) {
    try {
      const msgs = await readMessages(chat.id, { limit: 40 });
      lines.push('', `Latest messages in "${chat.name}":`, formatForModel(msgs));
    } catch {
      /* unreadable right now */
    }
  }
  return lines.join('\n');
}

// ---------- Helpers that read chats you picked ----------

export interface ChatRead {
  /** The new messages, formatted for a LOCAL model (empty when nothing new) */
  material: string;
  count: number;
  /** Where each chat's next read starts */
  cursors: Record<string, number>;
  /** Chats that could not be read (source off, chat turned Off, needs access…) */
  skipped: string[];
}

/**
 * New messages from other people in the chats a helper reads, since its cursors. The text is
 * private: only ever give it to a local model. A first read starts a day back, so a new helper
 * doesn't dig through months of a group.
 */
export async function readChatsForHelper(state: HolloAppState, chatIds: string[], cursors: Record<string, number> = {}, budget = 9000): Promise<ChatRead> {
  // A helper reads on its own, so it needs "Read your messages" set to Allow
  if (!inboxMayRead(state.capabilities, false).ok) return { material: '', count: 0, cursors: {}, skipped: [...chatIds] };
  const off = new Set(state.privacy.offChats || []);
  const enabled = { whatsapp: Boolean(state.privacy.whatsappEnabled), telegram: Boolean(state.privacy.telegramEnabled) };
  const names = new Map(state.inbox.chats.map((c) => [c.id, c.name]));
  const out: ChatRead = { material: '', count: 0, cursors: {}, skipped: [] };
  const parts: string[] = [];
  let left = budget;
  for (const id of chatIds) {
    if (off.has(id) || (!testSources && !enabled[sourceOf(id)])) {
      out.skipped.push(id);
      continue;
    }
    const since = cursors[id] ?? Date.now() - DAY;
    let read: SourceMessage[];
    try {
      read = await readMessages(id, { sinceMs: since, limit: 200, fromSince: true });
    } catch {
      out.skipped.push(id);
      continue;
    }
    const theirs = read.filter((m) => !m.fromMe && m.text.trim());
    if (theirs.length === 0 || left < 200) {
      out.cursors[id] = theirs.length === 0 && read.length ? read[read.length - 1].at : since;
      continue;
    }
    const fit = fitBatch(theirs, read, since, (m) => formatForModel([m]).length, left);
    out.cursors[id] = fit.cursor;
    const text = formatForModel(fit.batch);
    left -= text.length;
    out.count += fit.batch.length;
    parts.push(`## ${names.get(id) || id}\n${text}`);
  }
  out.material = parts.join('\n\n');
  return out;
}
