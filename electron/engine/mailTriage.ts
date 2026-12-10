/**
 * The smart inbox: which emails need you and which are noise. Most mail is newsletters, deals, receipts,
 * codes and automatic updates: Hollo should not bring any of that up. It brings up only:
 *  - reply: a real person wrote to you and expects an answer (a question, a request, a date to confirm)
 *  - important: something you must act on or know, even with no reply (a bill due, a failed payment,
 *    a security alert, an appointment, a flight change)
 * Everything else is "fyi" (kept quietly, one line in the summary) or "noise" (counted, never shown).
 *
 * Clear cases are decided by rules here; the rest go to a LOCAL model (mail is private). Pure: no
 * Electron, no store, so the renderer and the tests use it too.
 */

export type MailVerdict = 'reply' | 'important' | 'fyi' | 'noise';
export type MailCategory =
  | 'personal' | 'work' | 'bill' | 'security' | 'appointment' | 'travel' | 'delivery'
  | 'receipt' | 'newsletter' | 'promo' | 'social' | 'code' | 'notification' | 'other';

export type MailAccount = 'apple' | 'outlook' | 'gmail';

/** One email as the sources give it (Apple Mail / Outlook app / Gmail) */
export interface RawMail {
  id?: string;
  from: string;
  subject: string;
  /** ISO or RFC 2822 date */
  date?: string;
  preview?: string;
  unread?: boolean;
  account: MailAccount;
}

export interface MailItem {
  id: string;
  account: MailAccount;
  /** The sender's name ("Dana Levi"), or the address when there is no name */
  from: string;
  fromAddress?: string;
  subject: string;
  at: number;
  verdict: MailVerdict;
  category: MailCategory;
  /** One short line on why it needs you ("Asks if Tuesday 10:00 works"), written by the local model */
  why?: string;
  /** The day it is about or due, YYYY-MM-DD, when the mail named one */
  due?: string;
  status: 'new' | 'done' | 'dismissed';
  createdAt: number;
}

export interface MailInboxState {
  /** When the mail was last read, per account */
  accounts: Partial<Record<MailAccount, { status: 'ok' | 'error' | 'off'; detail: string; checkedAt: number }>>;
  items: MailItem[];
  /** Ids already sorted (so nothing is asked about twice); newest first, capped */
  seen: string[];
  /** What was left out today, by kind: "Hollo skipped 23 newsletters and deals" */
  skipped: { date: string; counts: Partial<Record<MailCategory, number>> };
}

export function emptyMailInbox(): MailInboxState {
  return { accounts: {}, items: [], seen: [], skipped: { date: '', counts: {} } };
}

/** "Dana Levi <dana@x.com>" → { name: "Dana Levi", address: "dana@x.com" } */
export function parseFrom(from: string): { name: string; address: string } {
  const s = String(from || '').trim();
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(s);
  if (m) return { name: m[1].trim() || m[2].trim(), address: m[2].trim().toLowerCase() };
  if (/^[^\s@]+@[^\s@]+$/.test(s)) return { name: s, address: s.toLowerCase() };
  return { name: s, address: '' };
}

function hash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function mailTime(m: RawMail, now = Date.now()): number {
  const t = m.date ? Date.parse(m.date) : NaN;
  return Number.isFinite(t) ? t : now;
}

/** A stable id: the source's own when it has one, else sender + subject + time */
export function mailId(m: RawMail): string {
  if (m.id) return `${m.account}:${m.id}`;
  return `${m.account}:${hash(`${parseFrom(m.from).address || m.from}|${m.subject}|${m.date || ''}`)}`;
}

const NO_REPLY_SENDER = /(?:^|[._+-])(?:no-?reply|do-?not-?reply|donotreply|notifications?|notify|alerts?|mailer(?:-daemon)?|bounce|news(?:letter)?|marketing|promo(?:tions)?|deals|offers|info|hello|updates?|support|billing|accounts?|team|digest)(?:[._+-]|@)/i;
const BULK_DOMAIN = /@(?:[\w-]+\.)*(?:mailchimp|mcsv|mcdlv|sendgrid|amazonses|mailgun|sparkpost|hubspot|klaviyo|substack|beehiiv|constantcontact|em\.|e\.|mail\.)[\w.-]*$/i;
const SOCIAL_DOMAIN = /@(?:[\w-]+\.)*(?:facebookmail|linkedin|twitter|x|instagram|tiktok|pinterest|reddit|quora|youtube|discord|medium)\.com$/i;

const RE: Array<[MailCategory, RegExp]> = [
  ['code', /\b(?:verification|security|login|one[- ]time|confirm(?:ation)?) code\b|\bOTP\b|\b2FA\b|קוד (?:אימות|כניסה|חד[- ]פעמי)|סיסמה חד[- ]פעמית/i],
  ['security', /\b(?:new sign[- ]in|sign[- ]in attempt|suspicious|unusual (?:activity|sign)|password (?:was )?(?:changed|reset)|security alert|account (?:locked|suspended))\b|התחברות חדשה|פעילות חשודה|הסיסמה (?:שונתה|אופסה)|התראת אבטחה|החשבון (?:ננעל|הושעה)/i],
  ['bill', /\b(?:payment (?:failed|declined|due|overdue)|invoice (?:due|overdue)|past due|final notice|your bill is (?:ready|due)|amount due|renewal failed|card (?:declined|expir))\b|(?:חשבונית|חשבון) (?:לתשלום|חדש)|התשלום (?:נכשל|נדחה)|מועד (?:ה)?תשלום|חוב פתוח|הודעה אחרונה|לתשלום עד/i],
  ['appointment', /\b(?:appointment|your visit|reservation (?:confirmed|reminder)|booking (?:confirmed|reminder)|meeting (?:invite|invitation|request|reminder)|invitation:)\b|תור (?:ל|אצל|שלך|נקבע)|זימון|הזמנה לפגישה|תזכורת לתור/i],
  ['travel', /\b(?:flight|boarding pass|check[- ]in (?:is )?open|itinerary|gate change|delayed|cancell?ed flight|e-?ticket|hotel reservation)\b|טיסה|כרטיס עלייה|צ'?ק[- ]אין|שינוי (?:בטיסה|שער)|הטיסה (?:התעכבה|בוטלה)/i],
  ['promo', /\b(?:\d{1,2}% off|sale|deal|discount|coupon|promo(?:tion)?|limited time|last chance|free shipping|black friday|cyber monday|new arrivals|shop now)\b|מבצע|הנחה|קופון|רק היום|הזדמנות אחרונה|משלוח חינם|בלעדי לך/i],
  ['delivery', /\b(?:shipped|out for delivery|delivered|tracking number|your (?:order|package|parcel)|pickup point)\b|משלוח|החבילה|נמסר|יצא למשלוח|מספר מעקב|נקודת איסוף/i],
  ['receipt', /\b(?:receipt|order confirmation|thank you for your (?:order|purchase|payment)|payment received|subscription (?:renewed|confirmed))\b|קבלה|אישור (?:הזמנה|תשלום)|תודה על (?:ה)?(?:רכישה|הזמנה)|התשלום התקבל/i],
  ['newsletter', /\b(?:newsletter|weekly (?:digest|roundup|update)|daily (?:digest|brief)|this week in|edition|issue #?\d+|unsubscribe|view (?:it )?in (?:your )?browser|manage (?:your )?preferences)\b|ניוזלטר|להסרה מרשימת|הסר(?:ה)? מרשימת|לביטול (?:ה)?הרשמה|עדכון שבועי/i],
];

/** Words that make a personal email look like it waits for an answer */
const ASKS = /\?|\b(?:can you|could you|would you|will you|please (?:let me know|confirm|reply|send|call)|let me know|get back to me|what do you think|are you (?:free|available)|does .{1,30} work for you|waiting for your|any update|rsvp|kindly)\b|האם|תוכל|תוכלי|אפשר ל|אשמח (?:ל|אם|שת)|תעדכן|תחזור אליי|מה דעתך|מתי (?:נוח|אתה)|מחכה לתשובה|תאשר|נא לאשר|דחוף/i;

export interface TriageContext {
  /** Your own addresses (mail you sent yourself is not "waiting for a reply") */
  me?: string[];
  /** People who always matter (names or addresses): never noise, a question from them is a reply */
  vips?: string[];
}

export interface RuleResult {
  verdict: MailVerdict;
  category: MailCategory;
  /** false: the rules can't tell; ask the local model */
  sure: boolean;
}

/** The rules: decides the clear cases (most noise, alerts, bills) and leaves the rest to the model. */
export function ruleVerdict(m: RawMail, ctx: TriageContext = {}): RuleResult {
  const { name, address } = parseFrom(m.from);
  const text = `${m.subject} ${m.preview || ''}`;
  const me = (ctx.me || []).map((x) => x.toLowerCase());
  const vip = (ctx.vips || []).some((v) => {
    const x = v.trim().toLowerCase();
    return x.length > 2 && (address === x || name.toLowerCase() === x || (x.includes('@') ? false : name.toLowerCase().includes(x)));
  });
  const category = (RE.find(([, re]) => re.test(text)) || [])[0] as MailCategory | undefined;
  const automated = !address || NO_REPLY_SENDER.test(address) || BULK_DOMAIN.test(address);

  if (address && me.includes(address)) return { verdict: 'noise', category: 'other', sure: true };
  if (vip) return ASKS.test(text) ? { verdict: 'reply', category: 'personal', sure: true } : { verdict: 'important', category: category || 'personal', sure: false };
  // Keep LinkedIn Job Alerts & recruiter/interview messages out of social noise so job tracking works cleanly via Mail
  if (/@(?:[\w-]+\.)*linkedin\.com$/i.test(address)) {
    const isJobAlert =
      /jobalerts|jobs-listings/i.test(address) ||
      /\b(job alert|new jobs?|is hiring|recruiter|inmail|interview|application (?:viewed|update)|role match)\b|משרה|משרות|התראת משרות|מגייס|ראיון/i.test(text);
    if (isJobAlert) return { verdict: 'important', category: 'work', sure: true };
  }
  if (SOCIAL_DOMAIN.test(address)) return { verdict: 'noise', category: 'social', sure: true };
  if (category === 'code') return { verdict: 'noise', category, sure: true };
  if (category === 'security' || category === 'bill') return { verdict: 'important', category, sure: !/unsubscribe|הסר(?:ה)? מרשימת/i.test(text) || category === 'security' };
  if (category === 'promo' || category === 'newsletter') return { verdict: 'noise', category, sure: automated || /unsubscribe|הסר(?:ה)? מרשימת|לביטול (?:ה)?הרשמה/i.test(text) };
  if (category === 'receipt') return { verdict: 'fyi', category, sure: automated };
  if (category === 'delivery') return { verdict: 'fyi', category, sure: automated };
  if (category === 'appointment' || category === 'travel') return { verdict: automated ? 'fyi' : 'important', category, sure: false };
  if (automated) return { verdict: 'fyi', category: 'notification', sure: !ASKS.test(m.subject) };
  // A person: a question or a request probably waits for you; the model decides
  return { verdict: ASKS.test(text) ? 'reply' : 'fyi', category: 'personal', sure: false };
}

/** What the local model said for each numbered mail */
export interface ModelVerdict {
  n: number;
  verdict: MailVerdict;
  category?: MailCategory;
  why?: string;
  due?: string;
}

const VERDICTS = new Set<MailVerdict>(['reply', 'important', 'fyi', 'noise']);
const CATEGORIES = new Set<MailCategory>(['personal', 'work', 'bill', 'security', 'appointment', 'travel', 'delivery', 'receipt', 'newsletter', 'promo', 'social', 'code', 'notification', 'other']);

/** Reads the model's JSON ({"mails":[{"n":1,"verdict":"reply","category":"work","why":"…","due":"2026-12-10"}]}) */
export function parseModelVerdicts(raw: string | null | undefined, count: number): ModelVerdict[] | null {
  if (!raw) return null;
  const clean = raw.replace(/```(?:json)?/gi, '');
  const start = clean.indexOf('{');
  const end = clean.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let v: unknown;
  try {
    v = JSON.parse(clean.slice(start, end + 1));
  } catch {
    return null;
  }
  const list = (v as { mails?: unknown })?.mails;
  if (!Array.isArray(list)) return null;
  const out: ModelVerdict[] = [];
  for (const x of list as Array<Record<string, unknown>>) {
    const n = Number(x?.n);
    const verdict = String(x?.verdict || '').toLowerCase() as MailVerdict;
    if (!Number.isInteger(n) || n < 1 || n > count || !VERDICTS.has(verdict)) continue;
    const category = String(x.category || '').toLowerCase() as MailCategory;
    const due = /^\d{4}-\d{2}-\d{2}$/.test(String(x.due || '')) ? String(x.due) : undefined;
    const why = String(x.why || '').replace(/\s+/g, ' ').replace(/["“”]/g, '').trim().slice(0, 140) || undefined;
    out.push({ n, verdict, category: CATEGORIES.has(category) ? category : undefined, why, due });
  }
  return out;
}

/** The prompt for the local model: numbered mails, sender + subject + a short preview */
export function triagePrompt(mails: RawMail[], he: boolean, today: Date): { system: string; user: string } {
  const system = [
    'You sort a busy person\'s email. Most email is noise. For each numbered email decide ONE verdict:',
    '- "reply": a real person wrote to HIM personally and expects an answer from him (a question, a request, a date to confirm). Not mass mail, not automatic mail.',
    '- "important": he must act or know soon even without replying: a bill or payment problem, a security alert, an appointment or flight change, a deadline, a document to sign.',
    '- "fyi": fine to know but nothing to do (receipts, shipping, updates, a person just sharing).',
    '- "noise": newsletters, marketing, deals, social network mail, codes, anything automatic and unimportant.',
    'When unsure between reply and fyi, choose fyi. Never "reply" for mail from a company or a no-reply address.',
    `"why": for reply and important only, one short line (max 10 words) in ${he ? 'Hebrew' : 'English'} saying what is needed, e.g. ${he ? '"שואלת אם יום שלישי ב-10 מתאים"' : '"Asks if Tuesday 10:00 works"'}. Never quote long text.`,
    `"due": the day it is about or due (YYYY-MM-DD) if the email names one, else "". Today is ${today.toISOString().slice(0, 10)}.`,
    'Reply with JSON only: {"mails":[{"n":1,"verdict":"reply","category":"personal|work|bill|security|appointment|travel|delivery|receipt|newsletter|promo|social|notification|other","why":"","due":""}]}',
  ].join('\n');
  const user = mails
    .map((m, i) => `#${i + 1} From: ${m.from}\nSubject: ${m.subject}\n${(m.preview || '').replace(/\s+/g, ' ').slice(0, 300)}`)
    .join('\n\n');
  return { system, user };
}

/** Builds the items for what needs you; the rest is only counted */
export function toItem(m: RawMail, verdict: MailVerdict, category: MailCategory, extra: { why?: string; due?: string } = {}, now = Date.now()): MailItem {
  const { name, address } = parseFrom(m.from);
  return {
    id: mailId(m),
    account: m.account,
    from: name || address || m.from,
    fromAddress: address || undefined,
    subject: (m.subject || '').replace(/\s+/g, ' ').trim().slice(0, 160),
    at: mailTime(m, now),
    verdict,
    category,
    why: extra.why,
    due: extra.due,
    status: 'new',
    createdAt: now,
  };
}

export const MAIL_KEEP = {
  /** A mail waiting for your reply stays up this long */
  replyMs: 5 * 86400_000,
  importantMs: 4 * 86400_000,
  fyiMs: 2 * 86400_000,
  /** How far back the first read goes */
  firstReadMs: 2 * 86400_000,
} as const;

/** Is this mail still worth showing? (age, a due day that passed, handled) */
export function mailRelevant(i: MailItem, now = Date.now()): boolean {
  if (i.status !== 'new') return false;
  if (i.due) {
    const [y, mo, d] = i.due.split('-').map(Number);
    if (new Date(y, mo - 1, d, 23, 59).getTime() < now) return false;
  }
  const age = now - i.at;
  return age <= (i.verdict === 'reply' ? MAIL_KEEP.replyMs : i.verdict === 'important' ? MAIL_KEEP.importantMs : MAIL_KEEP.fyiMs);
}

/** What needs you, in order: replies, then important, newest first */
export function mailNeedsYou(items: MailItem[], now = Date.now()): MailItem[] {
  const rank = (v: MailVerdict) => (v === 'reply' ? 0 : v === 'important' ? 1 : 2);
  return items
    .filter((i) => (i.verdict === 'reply' || i.verdict === 'important') && mailRelevant(i, now))
    .sort((a, b) => rank(a.verdict) - rank(b.verdict) || b.at - a.at);
}

const SKIP_LABEL: Partial<Record<MailCategory, { he: [string, string]; en: [string, string] }>> = {
  newsletter: { he: ['ניוזלטר', 'ניוזלטרים'], en: ['newsletter', 'newsletters'] },
  promo: { he: ['מבצע', 'מבצעים ופרסומות'], en: ['deal', 'deals and ads'] },
  social: { he: ['התראה מרשת חברתית', 'התראות מרשתות חברתיות'], en: ['social update', 'social updates'] },
  code: { he: ['קוד אימות', 'קודי אימות'], en: ['sign-in code', 'sign-in codes'] },
  receipt: { he: ['קבלה', 'קבלות'], en: ['receipt', 'receipts'] },
  delivery: { he: ['עדכון משלוח', 'עדכוני משלוחים'], en: ['shipping update', 'shipping updates'] },
  notification: { he: ['הודעה אוטומטית', 'הודעות אוטומטיות'], en: ['automatic notice', 'automatic notices'] },
};

/** "Skipped today: 14 newsletters, 6 deals and ads, 2 sign-in codes" — or '' when nothing was */
export function skippedLine(counts: Partial<Record<MailCategory, number>>, he: boolean): string {
  const parts = (Object.entries(counts) as Array<[MailCategory, number]>)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([c, n]) => {
      const l = SKIP_LABEL[c] || { he: ['הודעה אחרת', 'הודעות אחרות'], en: ['other message', 'other messages'] };
      return n === 1 ? (he ? l.he[0] : `1 ${l.en[0]}`) : `${n} ${he ? l.he[1] : l.en[1]}`;
    });
  if (!parts.length) return '';
  return he ? `סיננתי היום: ${parts.join(', ')}.` : `Skipped today: ${parts.join(', ')}.`;
}
