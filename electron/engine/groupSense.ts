/**
 * What a small model reading a group gets wrong, checked in code: a plan that a later message cancels,
 * things the message says NOT to bring, a thank-you for something already done, one parent offering to
 * bring or drive, and an ad. In Dec 2026 Qwen 3.5 9B turned each of these into a task. Pure, for the tests.
 */
import { explicitDays, relativeDay, ymd } from './eventDates';

const L = '\\p{L}';
const word = (re: string, flags = 'iu') => new RegExp(`(?:^|[^${L}])(?:${re})(?![${L}])`, flags);

// ---------- Cancelled ----------

const CANCEL = word('בוטל(?:ה|ו)?|מבוטל(?:ת|ים|ות)?|ביטול|לא\\s+(?:יתקיים|תתקיים|יתקיימו|תהיה|יהיה)|נדח(?:ה|תה|ית|ים|ות)|cancel(?:l?ed)?|called off|postponed|won[\'’]?t take place');
const POSTPONED = word('נדח(?:ה|תה|ית|ים|ות)|postponed');

export function isCancel(text: string): boolean {
  if (!CANCEL.test(text)) return false;
  // "נדחית ליום שני 28/12": moved to a new day, a change and not a cancellation
  const rest = text.replace(CANCEL, ' ');
  return !(POSTPONED.test(text) && !word('בוטל(?:ה|ו)?|מבוטל(?:ת|ים|ות)?|ביטול|cancel(?:l?ed)?').test(text) && (explicitDays(rest, Date.now()).length || relativeDay(rest, Date.now())));
}

/** The word for the card: "בוטל" / "נדחה" / "cancelled" / "postponed" */
export function cancelWord(text: string, he: boolean): string {
  const later = POSTPONED.test(text);
  return he ? (later ? 'נדחה' : 'בוטל') : later ? 'postponed' : 'cancelled';
}

const STOP = new Set(('עדכון עדכונים חברים הורים יקרים לצערי בגלל בשל מזג האוויר אוויר כרגיל נעדכן מועד חדש אחר אחרת סליחה תודה רק כבר עוד '
  + 'יום ביום מחר היום הערב השבוע הקרוב הקרובה הבא הבאה ראשון שני שלישי רביעי חמישי שישי שבת בשבת '
  + 'להביא תביאו מביא מביאה מביאים כל אחד משפחה ילד צריך נא אנא יש חשוב של את על עם לא אין גם הוא היא הם '
  + 'בוטל בוטלה בוטלו מבוטל מבוטלת ביטול יתקיים תתקיים תהיה יהיה נדחה נדחית '
  + 'update sorry the a an is are was will be on at to for of and this that our your cancelled canceled cancel postponed today tomorrow tonight '
  + 'monday tuesday wednesday thursday friday saturday sunday reminder bring please').split(' '));

/** Content words, without the one-letter prefixes (ה, ו, ב, ל, מ, ש, כ) and cut to 4 letters: "המסיבה" and "למסיבת" meet */
export function stems(text: string): Set<string> {
  const out = new Set<string>();
  for (let w of text.toLowerCase().replace(/[״"׳'’]/g, '').match(/[\p{L}]+/gu) || []) {
    if (STOP.has(w)) continue;
    for (let i = 0; i < 2 && /^[והבלמשכ]/.test(w) && w.length > 4 && /[֐-׿]/.test(w); i++) {
      if (STOP.has(w.slice(1))) { w = ''; break; }
      w = w.slice(1);
    }
    if (w.length >= 3 && !STOP.has(w)) out.add(w.slice(0, 4));
  }
  return out;
}

/** A cancellation and a plan share what it is about: "הפיקניק של שישי מבוטל" and "ביום שישי פיקניק בפארק" */
export function related(cancel: string, plan: string): boolean {
  const a = stems(cancel);
  const b = stems(plan);
  return [...a].some((w) => b.has(w));
}

/**
 * For each message in the batch that a later one cancels: that later message. Only a related plan
 * counts ("the trip is cancelled" does not cancel the swimming lesson in the same batch).
 */
export function cancelledBy<M extends { at: number; text: string }>(msgs: M[]): Map<M, M> {
  const out = new Map<M, M>();
  const cancels = msgs.filter((m) => isCancel(m.text));
  for (const m of msgs) {
    if (isCancel(m.text)) continue;
    const by = cancels.find((c) => c.at > m.at && related(c.text, m.text));
    if (by) out.set(m, by);
  }
  return out;
}

/** "טיול שנתי. להביא: כובע" → "טיול שנתי: בוטל" */
export function cancelTitle(title: string, text: string): string {
  const he = /[֐-׿]/.test(title + text);
  const bare = title
    .replace(/[\s:.,–-]*(?:ו?צריך\s+)?ו?(?:להביא|תביאו)(?![\p{L}]).*$/u, '')
    .replace(/[\s:.,–-]*(?:please )?bring\b.*$/i, '')
    .replace(/[\s:.,–-]*(?:בוטל\S*|מבוטל\S*|נדח\S*|cancel\S*|postponed)\s*$/iu, '')
    .replace(/^(?:תזכורת|reminder)\s*[:.,–-]?\s*/iu, '')
    .trim();
  return `${bare || (he ? 'האירוע' : 'The event')}: ${cancelWord(text, he)}`;
}

/** The part of a cancelling message that says it: "לצערי ערב המשחקים מבוטל בגלל מזג האוויר" */
export function cancelLine(text: string, max = 90): string {
  const part = text.split(/[.!?\n,;]/).find((p) => isCancel(p)) || text;
  const line = part.replace(/^[\s:–-]*(?:עדכון|update|חברים|הורים יקרים|לצערי|unfortunately)\s*[:,!-]?\s*/giu, '').replace(/[\p{Extended_Pictographic}\u{FE0F}]/gu, '').replace(/\s+/g, ' ').trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

// ---------- Not to bring ----------

const NEG_START = word('אין\\s+צורך|לא\\s+צריך|לא\\s+חובה|לא\\s+להביא|ולא|לא|בלי|ללא|אל\\s+תביאו|no need|don[\'’]?t bring|do not bring|without|not');
const NOT_NEG = /^(?:\s*(?:לא|אל|don['’]?t|do not)\s+(?:לשכוח|תשכחו|forget))/iu;

/** Words that come after "אין צורך", "לא", "בלי" in the same part of a sentence */
export function negatedStems(text: string): Set<string> {
  const out = new Set<string>();
  for (const part of text.split(/[.!?\n,;،]|\s+אבל\s+|\s+רק\s+|\s+but\s+|\s+only\s+/iu)) {
    const m = NEG_START.exec(part);
    if (!m || NOT_NEG.test(part.slice(m.index))) continue;
    for (const s of stems(part.slice(m.index + m[0].length))) out.add(s);
  }
  return out;
}

/** The things to bring, without those the message says are not needed ("אין צורך בספרים", "בלי צעצועים") */
export function dropNegated(things: string[], text: string): string[] {
  const neg = negatedStems(text);
  if (!neg.size) return things;
  const said = (s: string) => {
    // the stem used outside a "not" part too: then it is asked for after all ("לא צריך מחשבון, רק עיפרון")
    const parts = text.split(/[.!?\n,;،]|\s+אבל\s+|\s+רק\s+|\s+but\s+|\s+only\s+/iu);
    return parts.some((p) => { const m = NEG_START.exec(p); return (!m || NOT_NEG.test(p.slice(m.index))) && stems(p).has(s); });
  };
  return things.filter((t) => {
    const own = [...stems(t)];
    return !own.length || !own.every((s) => neg.has(s) && !said(s));
  });
}

// ---------- Not for you: an ad, someone's offer, something already done ----------

const SALE = word('למכירה|מוכר(?:ת|ים)?|מבצע|הנחה|הנחות|קופון|להשכרה|השכרה|for sale|selling|discount|coupon|\\d+%\\s*off|sale');
const HOOK = /\d[\d,.]*\s*(?:ש["״]?ח|₪|nis)|₪\s*\d|\$\s*\d|0\d{1,2}-?\d{3}-?\d{4}|https?:\/\/|(?:^|[^\p{L}])(?:בפרטי|לפרטים|להרשמה|להזמנות|dm)(?![\p{L}])/iu;

/** A shop's sale, something for sale or rent: not a task, whatever day it names */
export function isAd(text: string): boolean {
  return SALE.test(text) && HOOK.test(text);
}

const ASK = word('נא|אנא|תביאו|הביאו\\s*:|להביא\\s*:|(?:יש|חשוב|צריך|מבקשים|נא)\\s+להביא|כל\\s+(?:אחד|אחת|ילד|ילדה|משפחה)\\s+(?:מביא|מביאה|מביאים)|לשלם|לשלוח|לחתום|please|everyone');
const OFFER = word('(?:אני|אנחנו|אנו)\\s+(?:יכול(?:ה|ים|ות)?\\s+)?(?:להביא|לקחת|לאסוף|להסיע|לעזור|מביא(?:ה|ים)?|אביא|נביא|אקח|ניקח|אאסוף|נאסוף)|אביא|נביא|אקח|אאסוף|i\\s+can\\s+(?:bring|take|pick up|drive)|i[\'’]ll\\s+(?:bring|take|pick up|drive)|we\\s+can\\s+(?:bring|take)');

/** "אני יכולה להביא יין", "אני יכול לקחת עוד שניים": one parent's offer, not a request to you */
export function isOffer(text: string): boolean {
  return text.length <= 200 && OFFER.test(text) && !ASK.test(text.replace(OFFER, ' '));
}

const DONE = word('הביאו|הבאתם|הבאנו|שהביא|שהביאה|שהביאו|ששלח|ששלחה|ששלחו|שילמו|ששילמו|שילמתם|אספנו|היה|הייתה|היתה|נהנו|עשינו|הכנו|יצא|brought|was|were|enjoyed|collected');
const THANKS = word('תודה|תודות|כל הכבוד|יצא מעולה|מוצלח|thanks|thank you|well done');
const REQUEST = word('נא|אנא|תביאו|להביא|לשלם|לשלוח|לחתום|להגיע|לא לשכוח|אל תשכחו|צריך|צריכים|חשוב|עד|please|bring|don[\'’]?t forget|need');

/** "תודה לכל מי שהביא פירות היום": a thank-you for what was done, with nothing still to do */
export function isDone(text: string, sentAt: number): boolean {
  if (!DONE.test(text) || !THANKS.test(text)) return false;
  // "כמו שביקשנו להביא" tells what was asked before, not what is asked now
  if (REQUEST.test(text.replace(/(?:כמו\s+)?ש?ביקשנו\s+(?:להביא|לשלוח)|ש?זכר(?:ו|תם)\s+ל\p{L}+/gu, ' '))) return false;
  const sent = ymd(new Date(sentAt));
  // A day still to come is a plan, not a thank-you
  const days = [...explicitDays(text, sentAt), relativeDay(text, sentAt)].filter(Boolean).map((d) => d!.date);
  return !days.some((d) => d > sent);
}

/** Why a message is not a task for you, or null */
export function notForYou(text: string, sentAt: number): 'ad' | 'offer' | 'done' | null {
  if (isAd(text)) return 'ad';
  if (isOffer(text)) return 'offer';
  if (isDone(text, sentAt)) return 'done';
  return null;
}
