/**
 * Turning what a group message says into a card you can act on: what to bring (not only where the
 * children go), a title that says what it is about, and one card when two groups talk about the same
 * thing. Pure, for the tests.
 */
import { explicitDays, relativeDay, resolveDay } from './eventDates';

const words = (s: string): string[] => (s.toLowerCase().replace(/[״"׳'’]/g, '').match(/[\p{L}\d]+/gu) || []);
const squeeze = (s: string) => s.replace(/\s+/g, ' ').trim();

// ---------- What to bring ----------

// "להביא לידיעתכם" is "to let you know", not a list to bring
const BRING = /(?:^|[^\p{L}])(?:(?:נא|אנא|יש|חשוב|צריך|מבקשים|לא לשכוח|אל תשכחו)\s+)?(?:להביא(?!\s+לידיעת)|תביאו|הביאו|להצטייד ב?|(?:להגיע|לבוא|לשלוח[^\n.:]{0,30}?)\s+עם|(?:רשימת\s+)?(?:ה)?ציוד(?:\s+(?:נדרש|הנדרש|לטיול|אישי))?\s*[:：]|(?:please\s+)?bring|what to bring)(?=[^\p{L}]|$)/iu;
/** "אין צורך להביא…", "לא להביא…": the words right before it turn it around ("לא לשכוח להביא" is part of BRING) */
const NOT_NEEDED = /(?:^|[^\p{L}])(?:ו?לא|אין צורך|אל|בלי|no need to|don['’]?t|not)\s*$/iu;
const SIGN_OFF = /^\s*(?:תודה|בברכה|נתראה|שבוע טוב|שבת שלום|באהבה|thank|best|see you)/i;
const BULLET = /^\s*(?:[-–—•·*▪◦●✓✔☑️]|\d{1,2}[.)]|\p{Extended_Pictographic})\s*/u;

const cleanThing = (s: string) => squeeze(s.replace(BULLET, '').replace(/[*_~`]/g, '').replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, ' ')).replace(/^ו(?=\p{L}{3})(?=בקבוק|כובע|מגפי|מעיל|מים)/u, '').replace(/^[\s:,;.-]+|[\s:,;.!-]+$/g, '');

/** The things a message asks to bring, read from its own words: a list under "להביא:" or one sentence */
export function bringList(text: string): string[] {
  const lines = text.split(/\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = BRING.exec(lines[i]);
    if (!m || NOT_NEEDED.test(lines[i].slice(0, m.index + 1))) continue;
    const rest = lines[i].slice(m.index + m[0].length).replace(/^[\s*:：-]+/, '');
    const listed: string[] = [];
    const opens = /[:：]\s*\*?\s*$/.test(lines[i]);
    let bullets = false;
    // Bullets under it; blank lines between are fine, a line of plain prose ends the list
    for (let j = i + 1; j < lines.length && listed.length < 20; j++) {
      const raw = lines[j].replace(/[‎‏]/g, '');
      if (!raw.trim()) continue;
      const bullet = BULLET.test(raw);
      // "להביא:" with nothing after it: short lines count as the list, also without bullets
      if (!bullet && (bullets || !opens || raw.trim().length > 40 || /[.!?]$/.test(raw.trim()) || SIGN_OFF.test(raw))) break;
      bullets ||= bullet;
      listed.push(cleanThing(raw));
    }
    const found = listed.length ? listed
      : rest.split(/(?<!\d)[.!?\n](?!\d)/)[0].split(/\s*[,;،]\s*|\s+ו(?=\p{L}{3,}(?:\s|$))/u).map(cleanThing);
    const things = [...new Set(found)].filter((t) => t.length > 1 && t.length <= 80 && !NOT_A_THING.test(t));
    if (things.length) return things;
  }
  return [];
}

/** Coming, answering or signing up is something to do, not a thing to put in a bag ("להביא: השתתפות בזום") */
const NOT_A_THING = /^(?:ה?השתתפות|ה?נוכחות|ה?הגעה|ה?הרשמה|אישור (?:הגעה|השתתפות)|(?:your )?(?:attendance|participation|presence|registration|rsvp))(?![\p{L}])/iu;

/** The model's list, without things the message never mentions; the message's own list when it gave none */
export function checkedBring(said: unknown, text: string, whole = true): string[] {
  const have = words(text).map((w) => w.replace(/^[והבלמשכ](?=\p{L}{3})/u, ''));
  const known = (t: string) => words(t).some((w) => w.length >= 3 && have.some((h) => h.startsWith(w.slice(0, 4)) || w.includes(h.slice(0, 4)) && h.length >= 3));
  const fromModel = (Array.isArray(said) ? said : []).map((x) => cleanThing(String(x ?? ''))).filter((t) => t && t.length <= 80 && !NOT_A_THING.test(t) && known(t));
  const own = whole ? bringList(text) : [];
  // A list in the message that is longer than the model's: the model stopped early
  return own.length > fromModel.length ? own : [...new Set(fromModel)];
}

/** "טיול לפארק. להביא: כובע, מים ועוד 3" */
export function titleWithBring(title: string, things: string[], max = 110): string {
  if (!things.length) return title.slice(0, max);
  const he = /[֐-׿]/.test(title + things.join(''));
  // The title may already carry the list
  const bare = title.replace(he ? /[\s:.,–-]*(?:ו?צריך\s+)?ו?להביא.*$/u : /[\s:.,–-]*(?:please )?bring\b.*$/i, '').trim();
  const head = `${bare || (he ? 'תזכורת' : 'Reminder')}. ${he ? 'להביא' : 'Bring'}: `;
  for (let n = things.length; n > 0; n--) {
    const left = things.length - n;
    const line = head + things.slice(0, n).join(', ') + (left ? (he ? ` ועוד ${left}` : ` and ${left} more`) : '');
    if (line.length <= max || n === 1) return line.slice(0, max + 40);
  }
  return title;
}

/** Dates the model added that the message doesn't have ("18.12" for a Thursday the 17th) are taken out */
export function dropInventedDates(line: string, text: string): string {
  const numbers = (s: string) => [...s.matchAll(/(\d{1,2})[./](\d{1,2})/g)].map((m) => `${Number(m[1])}.${Number(m[2])}`);
  const real = new Set(numbers(text));
  return squeeze(line.replace(/\s*\(?\s*(?:ה-?|ב-?)?(\d{1,2})[./](\d{1,2})(?:[./]\d{2,4})?\s*\)?/g, (all, d, m) => (real.has(`${Number(d)}.${Number(m)}`) ? all : ' '))).replace(/\s+([.,])/g, '$1');
}

/** The part of a long message around what matters, for the card: from `cue` on */
export function excerptFrom(text: string, cue: string, max: number): string {
  if (text.length <= max) return text;
  const at = cue ? text.indexOf(cue) : -1;
  if (at < 0) return `${text.slice(0, max - 1)}…`;
  const from = Math.max(0, Math.min(at, text.length - max));
  return `${from ? '…' : ''}${text.slice(from, from + max)}${from + max < text.length ? '…' : ''}`;
}

/** The line of a message that names this day ("ביום רביעי, 16/12, נצא לטיול. היציאה ב-8:30"), '' when none does */
export function lineAbout(text: string, date: string, sentAt: number, max = 300): string {
  const line = text.split(/\n/).map(squeeze).find((l) => l.length > 12 && (explicitDays(l, sentAt).some((d) => d.date === date) || relativeDay(l, sentAt)?.date === date));
  return line ? (line.length > max ? `${line.slice(0, max - 1)}…` : line) : '';
}

/** The card shows the day itself, counted in code; the model's "יום שלישי 16/12" in the title may be wrong */
export function withoutDay(title: string): string {
  const day = '(?:ב|ל|מ)?יום\\s+(?:ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת)(?:\\s+ה(?:קרוב|בא|זה))?';
  const num = '(?:ה-?|ב-?)?\\d{1,2}[./]\\d{1,2}(?:[./]\\d{2,4})?';
  const bare = title
    .replace(new RegExp(`[\\s:,–-]*\\(?\\s*${day}(?:[\\s,(]*${num})?\\s*\\)*`, 'gu'), ' ')
    .replace(new RegExp(`\\s*\\(\\s*${num}\\s*\\)`, 'gu'), ' ')
    .replace(/\s+([:.,])/g, '$1').replace(/^[\s:,.–-]+|[\s:,–-]+$/g, '');
  const out = squeeze(bare);
  return out && !isVague({ title: out }) ? out : title;
}

// ---------- One card for one thing ----------

export interface GroupCard { id: string; kind: string; chatId: string; chatName: string; title: string; detail?: string; bring?: string[]; due?: string; event?: { date?: string }; status: string; at: number; sourceText?: string }

const GENERIC = new Set(('תזכורת תזכורות זכרון זיכרון זכירה תזכיר מזכירה מזכירים מזכיר להזכיר הזכרה לגבי בנוגע הערה הודעה חשוב חשובה כללית יום ביום ליום ראשון שני שלישי רביעי חמישי שישי שבת בשבת הקרוב הקרובה הזה השבוע מחר היום לא לשכוח אל תשכחו נא לציין צוין צוינו פרטים ללא עם על של את גן בגן הגן הורים הורי להורים שימו לב '
  + 'reminder about remember dont forget important note on this next the monday tuesday wednesday thursday friday saturday sunday today tomorrow').split(' '));
const meaning = (s: string) => new Set(words(s).filter((w) => w.length > 2 && !/^\d+$/.test(w) && !GENERIC.has(w)).map((w) => w.replace(/^[והבלמש](?=\p{L}{3})/u, '')));

/** "תזכורת לגבי יום חמישי": says when, not what */
export function isVague(card: Pick<GroupCard, 'title' | 'bring'>): boolean {
  return !card.bring?.length && meaning(card.title).size === 0;
}

const CHAT_GENERIC = new Set('גן הורי הורים קבוצת קבוצה כיתה כיתת ועד group parents class kids'.split(' '));
/** Two groups about the same thing: "גן הדס תשפז" and "הורי גן הדס 2026" */
export function relatedChats(a: Pick<GroupCard, 'chatId' | 'chatName'>, b: Pick<GroupCard, 'chatId' | 'chatName'>): boolean {
  if (a.chatId === b.chatId) return true;
  const key = (n: string) => new Set(words(n).filter((w) => w.length > 2 && !/\d/.test(w) && !/^תש/.test(w) && !CHAT_GENERIC.has(w)));
  const other = key(b.chatName);
  return [...key(a.chatName)].some((w) => other.has(w));
}

const dayOf = (c: GroupCard) => c.event?.date || c.due || '';

/** The message itself, without who sent it ("+abc=: text" / "דנה: text"), spaces evened out */
const body = (c: GroupCard) => (c.sourceText || '').replace(/^[^:\n]{1,120}:\s*/, '').replace(/\s+/g, ' ').trim();

/** One message posted (or forwarded) in two groups, within two days: one card */
export function sameMessage(a: GroupCard, b: GroupCard): boolean {
  const x = body(a);
  return x.length >= 12 && x === body(b) && Math.abs(a.at - b.at) < 2 * 86400_000;
}

/** Same day, and the same thing: nearly the same words, or one of them only says "don't forget Thursday". Or the same message */
export function sameThing(a: GroupCard, b: GroupCard): boolean {
  if (sameMessage(a, b)) return true;
  if (!dayOf(a) || dayOf(a) !== dayOf(b)) return false;
  if (relatedChats(a, b) && (isVague(a) || isVague(b))) return Math.abs(a.at - b.at) < 3 * 86400_000;
  const [x, y] = [meaning(a.title), meaning(b.title)];
  const common = [...x].filter((w) => y.has(w)).length;
  return common > 0 && common >= Math.ceil(Math.min(x.size, y.size) * (relatedChats(a, b) ? 0.5 : 0.8));
}

const worth = (c: GroupCard) => (isVague(c) ? 0 : 1000) + (c.bring?.length || 0) * 50 + Math.min(40, c.title.length / 4) + (c.detail ? 5 : 0);

/**
 * New cards next to the ones already there: one card for one thing, the one that says more. A card you
 * already acted on stays, and its subject comes back only with something new to bring.
 * `done`: you acted on it (said yes, dismissed it).
 */
export function mergeCards<T extends GroupCard>(existing: T[], added: T[], done: (c: T) => boolean = (c) => c.status !== 'new'): { add: T[]; remove: string[] } {
  const isGroup = (c: GroupCard) => c.kind === 'group_note' || c.kind === 'group_event';
  const add: T[] = [];
  for (const card of added) {
    const twin = isGroup(card) ? add.findIndex((c) => isGroup(c) && sameThing(c, card)) : -1;
    if (twin < 0) add.push(card);
    else if (worth(card) > worth(add[twin])) add[twin] = card;
  }
  const old = existing.filter(isGroup);
  // The same message read again: its new card replaces the old one
  const reread = (o: T, c: T) => o.chatId === c.chatId && o.at === c.at && dayOf(o) === dayOf(c);
  const keep = add.filter((c) => !isGroup(c) || !old.some((o) => {
    if (!sameThing(o, c) && !reread(o, c)) return false;
    if (done(o)) return !isVague(o) && !(c.bring?.length && !o.bring?.length);
    return !reread(o, c) && worth(o) >= worth(c);
  }));
  const remove = old.filter((o) => !done(o) && keep.some((c) => isGroup(c) && (reread(o, c) || sameThing(o, c)))).map((o) => o.id);
  return { add: keep, remove };
}

/** The day the list belongs to: the last day named before "להביא", else the first one after it */
export function bringDay(text: string, sentAt: number): string | undefined {
  const at = BRING.exec(text)?.index ?? -1;
  if (at < 0) return undefined;
  const lines = text.slice(0, at).split(/\n/).reverse();
  for (const line of lines) {
    const day = resolveDay(line, sentAt);
    if (day) return day.date;
  }
  return resolveDay(text.slice(at), sentAt)?.date;
}

/**
 * What to bring, for each thing the model found in one message. In a long letter the list belongs to
 * one of them: the one on the day the list is for, whatever the model put it on.
 */
export function shareBring(found: Array<{ bring?: unknown; date?: string }>, text: string, listDay?: string): string[][] {
  if (found.length === 1) return [checkedBring(found[0].bring, text)];
  const lists = found.map((f) => checkedBring(f.bring, text, false));
  const own = bringList(text);
  if (!own.length) return lists;
  const onDay = found.findIndex((f) => listDay && f.date === listDay);
  const at = onDay >= 0 ? onDay : Math.max(0, lists.findIndex((l) => l.length));
  return lists.map((l, i) => (i === at ? (own.length >= l.length ? own : l) : l.filter((t) => !own.includes(t))));
}
