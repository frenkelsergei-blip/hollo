/**
 * Do not disturb: a mode you turn on for a while ("don't disturb me for two hours", "אל תפריע לי עד 5",
 * or the button on Today). While it is on, Hollo holds what it would have announced and lets through
 * only what can't wait:
 *  - reminders and timers you set (you asked for that time),
 *  - urgent things: a security alert, mail from the people whose mail always matters.
 * When it ends you get one short "while you were focused" notice with what was held.
 *
 * Quiet hours (Settings → Messages) stay as they are: a nightly schedule. This is the manual one.
 * Pure: the rules and the words, tested on their own. main.ts and engine/deliver.ts use them.
 */

export interface HeldItem {
  kind: string;
  title: string;
  body: string;
  from?: string;
  at: number;
}

export interface DndState {
  /** Ends at (ms) */
  until: number;
  startedAt: number;
  /** What was held, oldest first */
  held: HeldItem[];
}

export function dndActive(dnd: DndState | undefined | null, now = Date.now()): boolean {
  return Boolean(dnd && dnd.until > now);
}

/** Does this pass through do not disturb? Things you set for a time, and urgent things. */
export function passesDnd(kind: string, urgent?: boolean): boolean {
  return kind === 'reminder' || kind === 'timer' || Boolean(urgent);
}

export const DND_MAX_MS = 24 * 3600_000;
export const DND_DEFAULT_MIN = 60;

const NUM_HE: Record<string, number> = { אחת: 1, אחד: 1, שתיים: 2, שניים: 2, שתי: 2, שני: 2, שלוש: 3, שלושה: 3, ארבע: 4, ארבעה: 4, חמש: 5, חמישה: 5, שש: 6, שישה: 6 };
const NUM_EN: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };

function amount(word: string): number | null {
  const w = word.trim().toLowerCase();
  if (/^\d+(?:\.\d+)?$/.test(w)) return Number(w);
  return NUM_EN[w] ?? NUM_HE[w] ?? null;
}

/** "17:30", "5", "5pm" today; already passed today → tomorrow */
function clockToday(h: number, m: number, now: Date, pm = false): number {
  let hh = h;
  if (pm && hh < 12) hh += 12;
  // "until 5" in the afternoon means 17:00, not 05:00 tomorrow
  if (!pm && hh < 12 && hh <= now.getHours() && hh + 12 > now.getHours()) hh += 12;
  const t = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, m).getTime();
  return t > now.getTime() ? t : t + 24 * 3600_000;
}

function tomorrowMorning(now: Date, wake = '07:00'): number {
  const [h, m] = wake.split(':').map(Number);
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, h || 7, m || 0).getTime();
}

export type DndIntent = { action: 'on'; until: number } | { action: 'off' } | { action: 'status' };

const ON_EN = /\b(?:do not disturb|don'?t disturb(?: me)?|dnd|focus mode|quiet mode|no (?:notifications|interruptions))\b/i;
const ON_HE = /(?:אל תפריע(?: לי)?|מצב (?:אל תפריע|שקט|ריכוז|פוקוס)|בלי הפרעות|בלי התראות)/;
const OFF_EN = /\b(?:(?:end|stop|cancel|turn off|exit)\s+(?:the\s+)?(?:do not disturb|dnd|focus mode|quiet mode)|(?:do not disturb|dnd|focus mode)\s+off|you can (?:disturb|interrupt) me(?: now| again)?|i'?m back)\b/i;
const OFF_HE = /(?:(?:בטל|תבטל|סיים|תסיים|כבה|תכבה|הפסק|תפסיק)(?: את)?(?: מצב)? (?:אל תפריע|שקט|ריכוז|פוקוס)|אפשר (?:להפריע|להפריע לי)(?: עכשיו| שוב)?|אתה יכול להפריע(?: לי)?|חזרתי)/;
const STATUS = /\b(?:am i (?:on|in) (?:do not disturb|dnd)|is (?:do not disturb|dnd) on)\b|האם (?:אני ב|)מצב אל תפריע/i;

/**
 * Reads a short request to start or end do not disturb. Null: not about that (or a longer message,
 * which goes to the model).
 */
export function parseDndIntent(text: string, now = new Date(), wake?: string): DndIntent | null {
  const t = text.trim().replace(/[.!?]+$/, '');
  if (t.length > 80) return null;
  if (STATUS.test(t)) return { action: 'status' };
  if (OFF_EN.test(t) || OFF_HE.test(t)) return { action: 'off' };
  if (!ON_EN.test(t) && !ON_HE.test(t)) return null;
  // A question about the feature ("what is do not disturb?") is for the model
  if (/^(?:what|how|why|מה|איך|למה)\b/i.test(t) || /^(?:מה|איך|למה)\s/.test(t)) return null;
  const n = now.getTime();
  const lower = t.toLowerCase();
  let m: RegExpExecArray | null;
  // Until a time
  if ((m = /(?:until|till|עד(?: ה| ל)?(?:שעה)?)\s*(\d{1,2})(?::(\d{2}))?\s*(pm|am)?/i.exec(t))) {
    const h = Number(m[1]);
    const mi = Number(m[2] || 0);
    if (h < 24 && mi < 60) return { action: 'on', until: clockToday(h, mi, now, m[3]?.toLowerCase() === 'pm') };
  }
  if (/until (?:tomorrow|the morning)|till (?:tomorrow|morning)|עד (?:מחר|הבוקר|בוקר)/i.test(t)) return { action: 'on', until: tomorrowMorning(now, wake) };
  if (/until (?:tonight|this evening)|עד הערב/i.test(t)) {
    const ev = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 18, 0).getTime();
    return { action: 'on', until: ev > n ? ev : n + DND_DEFAULT_MIN * 60_000 };
  }
  // For a while
  if (/half an hour|חצי שעה/i.test(t)) return { action: 'on', until: n + 30 * 60_000 };
  if (/שעתיים/.test(t)) return { action: 'on', until: n + 120 * 60_000 };
  if (/רבע שעה/.test(t)) return { action: 'on', until: n + 15 * 60_000 };
  if ((m = /(\d+(?:\.\d+)?|an?|one|two|three|four|five|six|אחת|שתיים|שלוש|ארבע|חמש|שש)\s*(hours?|hrs?|h\b|minutes?|mins?|שעות|שעה|דקות|דקה)/i.exec(lower))) {
    const a = amount(m[1]);
    if (a) {
      const minutes = /^(?:h|hour|hours|hr|hrs|שעה|שעות)/i.test(m[2]) ? a * 60 : a;
      return { action: 'on', until: n + Math.min(DND_MAX_MS, Math.max(5, minutes) * 60_000) };
    }
  }
  if (/\b(?:an hour|for an hour)\b|לשעה|שעה(?: אחת)?$/i.test(t)) return { action: 'on', until: n + 60 * 60_000 };
  return { action: 'on', until: n + DND_DEFAULT_MIN * 60_000 };
}

/** "until 16:30", "until tomorrow 07:00" */
export function untilText(until: number, he: boolean, now = new Date()): string {
  const d = new Date(until);
  const hm = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const sameDay = d.toDateString() === now.toDateString();
  if (he) return sameDay ? `עד ${hm}` : `עד מחר ב-${hm}`;
  return sameDay ? `until ${hm}` : `until tomorrow ${hm}`;
}

export function dndOnText(until: number, he: boolean, now = new Date()): string {
  return he
    ? `מצב אל תפריע פעיל ${untilText(until, he, now)}. רק תזכורות שקבעת ודברים דחופים יעברו, והשאר יחכה לסיכום קצר בסוף.`
    : `Do not disturb is on ${untilText(until, he, now)}. Only reminders you set and urgent things come through; the rest waits for one short summary at the end.`;
}

export function dndOffText(heldCount: number, he: boolean): string {
  if (he) return heldCount ? `מצב אל תפריע כבוי. בזמן הזה הצטברו ${heldCount === 1 ? 'דבר אחד' : `${heldCount} דברים`}, הנה הסיכום.` : 'מצב אל תפריע כבוי. לא היה שום דבר חדש בינתיים.';
  return heldCount ? `Do not disturb is off. ${heldCount} thing${heldCount === 1 ? '' : 's'} came in meanwhile; here's the summary.` : 'Do not disturb is off. Nothing new came in meanwhile.';
}

const KIND_LABEL: Record<string, { he: string; en: string }> = {
  inbox: { he: 'מיילים', en: 'Email' },
  routine: { he: 'שגרות', en: 'Routines' },
  watch: { he: 'מעקבים', en: 'Watches' },
  helper: { he: 'עוזרים', en: 'Helpers' },
  plugin: { he: 'תוספים', en: 'Plugins' },
  brief: { he: 'סיכומים', en: 'Briefs' },
  messages: { he: 'הודעות', en: 'Messages' },
};

/** The one notice at the end: what was held, grouped, a line each */
export function heldSummary(held: HeldItem[], he: boolean): { title: string; body: string } {
  const title = he ? `בזמן שהיית בריכוז: ${held.length === 1 ? 'דבר אחד' : `${held.length} דברים`}` : `While you were focused: ${held.length} thing${held.length === 1 ? '' : 's'}`;
  const groups = new Map<string, HeldItem[]>();
  for (const h of held) groups.set(h.kind, [...(groups.get(h.kind) || []), h]);
  const lines: string[] = [];
  for (const [kind, items] of groups) {
    const label = KIND_LABEL[kind] ? (he ? KIND_LABEL[kind].he : KIND_LABEL[kind].en) : kind;
    const names = [...new Set(items.map((i) => i.title))].slice(0, 3).join(', ');
    lines.push(`${label}${items.length > 1 ? ` (${items.length})` : ''}: ${names}`);
  }
  return { title, body: lines.slice(0, 5).join('\n') };
}

/** Keeps what was held small: the newest 50 */
export function addHeld(held: HeldItem[], item: HeldItem): HeldItem[] {
  return [...held, item].slice(-50);
}
