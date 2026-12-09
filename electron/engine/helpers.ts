/**
 * Helpers: named sub-assistants that work in the background and report to Hollo ("Zip, the flight
 * hunter, found a flight to Athens for ₪870"). A helper is not a new engine: it is a persona over
 * watches (and routines). It gives them a name, a job in your words, a character, the model they think
 * with, what they may read, and a notebook of what they already found.
 *
 * This file is pure (no Electron, no store): understanding the request, making a helper, the lines a
 * helper adds to a check's prompt, the notebook, and how Hollo passes a report on.
 */
import type { CompanionLook, Helper, HelperReport, Watch } from '../types';
import { isAssistantName } from './assistantNames';

/** The characters a helper can wear (the companion presets, without Hollo itself) */
export const HELPER_LOOKS = ['Zip', 'Moss', 'Pixel', 'Plum', 'Nori', 'Professor'] as const;
const HE_LOOK_NAMES: Record<string, string> = { 'זיפ': 'Zip', 'מוס': 'Moss', 'פיקסל': 'Pixel', 'פלאם': 'Plum', 'נורי': 'Nori', 'פרופסור': 'Professor' };
const HE_OF_LOOK: Record<string, string> = Object.fromEntries(Object.entries(HE_LOOK_NAMES).map(([h, e]) => [e, h]));
export const MAX_HELPERS = 20;
const NOTES = 30;

const he = (s: string) => /[֐-׿]/.test(s);

// ---------- Understanding the request ----------

export type HelperIntent =
  | { action: 'create'; name?: string; job: string }
  | { action: 'list' };

const NOUN_HE = '(?:עוזר|עוזרת|עוזר\\s+משנה|אג[\'׳]?נט|סוכן|סוכנת)';
const HE_CREATE = new RegExp(`^(?:בבקשה\\s+|אפשר\\s+)?(?:תיצור|תיצרי|צור|צרי|תפתח|תפתחי|פתח|תגדיר|הגדר|תוסיף|הוסף|תמנה|מנה|תעשה|תביא)\\s+(?:לי\\s+)?(?:(?:עוד\\s+)?${NOUN_HE})(?=\\s|$)`);
const EN_CREATE = /^(?:please\s+)?(?:can you\s+|could you\s+)?(?:create|make|add|set up|hire|start|spin up|give me)\s+(?:me\s+)?(?:a\s+|an\s+|another\s+)?(?:new\s+)?(?:helper|sub-?assistant|agent)\b/i;
const NAME_HE = /^\s*(?:בשם|שנקרא|שנקראת|שקוראים\s+לו|שקוראים\s+לה|ושמו|ושמה)\s+["״“]?([^\s,."״”]+)["״”]?/;
const NAME_EN = /^\s*(?:called|named)\s+["“]?([^\s,."”]+)["”]?/i;
const LIST = /^(?:(?:show|list)\s+(?:me\s+)?(?:my\s+)?helpers|what\s+are\s+my\s+helpers\s+doing|who\s+are\s+my\s+helpers|(?:אילו|איזה|מה\s+ה|מי\s+ה)\s*עוזרים|(?:תראה|הראה)\s+(?:לי\s+)?(?:את\s+)?(?:ה)?עוזרים|מה\s+(?:ה)?עוזרים\s+(?:שלי\s+)?עושים)/i;

/** "Create a helper called Zip to hunt flights to Athens" → the name and the job; "show my helpers" → list. */
export function parseHelperIntent(prompt: string, assistantName = 'Hollo'): HelperIntent | null {
  let text = prompt.trim().replace(/[.!]+$/, '').trim();
  const prefix = text.match(/^([^,:]+)[,:]\s*(.+)$/s);
  if (prefix && isAssistantName(prefix[1], assistantName)) text = prefix[2].trim();
  if (LIST.test(text)) return { action: 'list' };
  const m = text.match(HE_CREATE) || text.match(EN_CREATE);
  if (!m) return null;
  let rest = text.slice(m[0].length);
  const named = rest.match(NAME_HE) || rest.match(NAME_EN);
  const name = named ? cleanName(named[1]) : undefined;
  if (named) rest = rest.slice(named[0].length);
  // "…that / to / who / ש…" — the job, in the user's words
  const job = rest
    .replace(/^\s*[,:–-]?\s*/, '')
    .replace(/^(?:that\s+will\s+|that\s+|who\s+will\s+|who\s+|which\s+|to\s+|for\s+)/i, '')
    .replace(/^ש(?=[יתנא]\S)/, '')
    .replace(/^(?:בשבילי\s+|לי\s+)/, '')
    .trim();
  return { action: 'create', name, job };
}

function cleanName(raw: string): string {
  const s = raw.replace(/[^\p{L}\p{N}'’ -]/gu, '').trim().slice(0, 24);
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

/** "Zip, what did you find?" → Zip (a message addressed to one of your helpers by name). */
export function addressedHelper(prompt: string, helpers: Helper[]): Helper | null {
  const m = prompt.trim().match(/^(?:hey\s+|היי\s+)?([^\s,:!?]+)\s*[,:!]\s*\S/i);
  if (!m) return null;
  const word = m[1].toLowerCase();
  return helpers.find((h) => namesOf(h).includes(word)) || null;
}

function namesOf(h: Helper): string[] {
  const n = h.name.toLowerCase();
  const out = [n];
  if (HE_OF_LOOK[h.name]) out.push(HE_OF_LOOK[h.name]);
  if (HE_LOOK_NAMES[h.name]) out.push(HE_LOOK_NAMES[h.name].toLowerCase());
  return out;
}

// ---------- Making a helper ----------

export interface HelperPlan {
  name?: string;
  role: string;
}

export const HELPER_PLAN_SYSTEM = [
  'You set up a small background helper for a personal assistant app. The user describes its job.',
  'Reply with ONE JSON object and nothing else:',
  '{"role":"a short job title for the helper, 2-4 words, in the language of the request (e.g. \\"Flight hunter\\", \\"צייד טיסות\\", \\"Kindergarten group\\")"}',
].join('\n');

export function parseHelperPlan(text: string): HelperPlan | null {
  const json = firstJson(text);
  const role = typeof json?.role === 'string' ? json.role.replace(/\s+/g, ' ').trim().slice(0, 40) : '';
  return role ? { role } : null;
}

/** A role from the job itself when no model is around: its first few words. */
export function fallbackRole(job: string): string {
  const words = job.replace(/[.,;:!?]+/g, ' ').trim().split(/\s+/).slice(0, 4).join(' ');
  return words.length > 40 ? `${words.slice(0, 37)}…` : words || (he(job) ? 'עוזר' : 'Helper');
}

/** The character: the preset of the same name ("Zip", "זיפ"), else the first one not taken yet. */
export function pickLook(name: string | undefined, taken: Array<string | undefined>): string {
  const key = (name || '').trim();
  const exact = HELPER_LOOKS.find((l) => l.toLowerCase() === key.toLowerCase()) || HE_LOOK_NAMES[key];
  if (exact) return exact;
  return HELPER_LOOKS.find((l) => !taken.includes(l)) || HELPER_LOOKS[taken.length % HELPER_LOOKS.length];
}

/** The name: yours, else the character's (in the language you wrote in). */
export function pickName(name: string | undefined, look: string, hebrew: boolean, taken: string[]): string {
  if (name) return name;
  const base = hebrew ? HE_OF_LOOK[look] || look : look;
  if (!taken.map((t) => t.toLowerCase()).includes(base.toLowerCase())) return base;
  for (let i = 2; i < 50; i++) if (!taken.includes(`${base} ${i}`)) return `${base} ${i}`;
  return base;
}

export function newHelper(opts: {
  job: string; name?: string; role?: string; look?: string | null; lookParts?: CompanionLook | null; modelId?: string; reportStyle?: Helper['reportStyle'];
  conversationId?: string; taken?: Helper[]; now?: number; id?: string; sources?: Helper['sources'];
}): Helper {
  const now = opts.now ?? Date.now();
  const taken = opts.taken || [];
  const hebrew = he(opts.job) || he(opts.name || '');
  const look = opts.look === null ? undefined : opts.look || pickLook(opts.name, taken.map((h) => h.look));
  return {
    id: opts.id || `helper-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    name: pickName(opts.name?.trim() || undefined, look || 'Helper', hebrew, taken.map((h) => h.name)),
    role: (opts.role || fallbackRole(opts.job)).slice(0, 40),
    job: opts.job.slice(0, 600),
    look,
    ...(opts.lookParts ? { lookParts: opts.lookParts } : {}),
    modelId: opts.modelId || undefined,
    sources: opts.sources?.length ? [...new Set(opts.sources)] : ['web'],
    // A helper that reads your chats thinks only with models on this computer
    ...(opts.sources?.includes('chats') ? { localOnly: true } : {}),
    reportStyle: opts.reportStyle || 'found',
    status: 'active',
    lang: hebrew ? 'he' : 'en',
    createdAt: now,
    conversationId: opts.conversationId,
    notes: [],
  };
}

/** Who a report is from, as the chat card shows it */
export function helperBadge(h: Helper): { helperId: string; name: string; role: string; look?: string; lookParts?: CompanionLook } {
  return { helperId: h.id, name: h.name, role: h.role, look: h.look, ...(h.lookParts ? { lookParts: h.lookParts } : {}) };
}

const LOOK_KEYS = ['shape', 'color', 'ears', 'material', 'markings', 'iris', 'head', 'face', 'neck'] as const;

/** A character from the editor, checked: every part a short word (or a #colour); null when it isn't one. */
export function cleanLookParts(v: unknown): CompanionLook | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const k of LOOK_KEYS) {
    const x = o[k];
    if (typeof x !== 'string' || !/^(?:#[0-9a-f]{3,8}|[a-z][a-z0-9-]{0,23})$/i.test(x)) return null;
    out[k] = x;
  }
  if (typeof o.preset === 'string' && /^[A-Za-z]{1,24}$/.test(o.preset)) out.preset = o.preset;
  return out as unknown as CompanionLook;
}

// ---------- A check, as the helper ----------

/** Lines added to a check's prompt so the model works as this helper and knows what it already found. */
export function personaLines(helper: Helper, assistantName: string): string[] {
  const notes = helper.notes.slice(0, 8);
  return [
    `You are ${helper.name}, a helper (${helper.role}) that works for ${assistantName}, the user's assistant. You report to ${assistantName}.`,
    `Your job, in the user's words: ${helper.job}`,
    notes.length ? `Your notebook (what you already found, newest first):\n${notes.map((n) => `- ${new Date(n.at).toDateString()}: ${n.text}`).join('\n')}` : '',
  ].filter(Boolean);
}

const norm = (s: string) => s.toLowerCase().replace(/[\s.,'"״׳]+/g, ' ').trim();

/** Write a line in the notebook (mutates). Skips a line that says the same as the last one. */
export function addNote(helper: Helper, text: string | undefined, at = Date.now()): boolean {
  const t = (text || '').replace(/\s+/g, ' ').trim().slice(0, 240);
  if (!t) return false;
  if (helper.notes[0] && norm(helper.notes[0].text) === norm(t)) return false;
  helper.notes = [{ at, text: t }, ...helper.notes].slice(0, NOTES);
  return true;
}

/** Whether this check becomes a report: found = only when the watch alerts; every = each good check; brief = never (morning brief). */
export function shouldReport(helper: Helper, alerted: boolean, ok: boolean): boolean {
  if (helper.reportStyle === 'brief') return false;
  if (helper.reportStyle === 'every') return ok;
  return alerted;
}

/** What Hollo says when it passes a report on: "Zip reported: …" */
export function reportLine(helper: Helper, report: Pick<HelperReport, 'value' | 'summary'>, alerted: boolean): string {
  const h = helper.lang === 'he';
  const what = report.value && !report.summary.includes(report.value) ? `${report.value}. ${report.summary}` : report.summary || report.value || '';
  if (h) return alerted ? `${helper.name} דיווח לי עכשיו: ${what}` : `עדכון מ${helper.name}: ${what}`;
  return alerted ? `${helper.name} just reported: ${what}` : `Update from ${helper.name}: ${what}`;
}

/** "Zip, what did you find?" when no model answers: the last report and the newest notes. */
export function helperStatusText(helper: Helper, jobs: Watch[]): string {
  const h = helper.lang === 'he';
  const lines = [
    h ? `${helper.name} (${helper.role})${helper.status === 'paused' ? ', מושהה' : ''}:` : `${helper.name} (${helper.role})${helper.status === 'paused' ? ', paused' : ''}:`,
    helper.lastReport ? `${h ? 'דיווח אחרון' : 'Last report'}: ${helper.lastReport.value ? `${helper.lastReport.value}. ` : ''}${helper.lastReport.summary}` : '',
    ...helper.notes.slice(0, 3).map((n) => `• ${n.text}`),
    !helper.lastReport && !helper.notes.length ? (h ? 'עוד לא מצאתי כלום. אני ממשיך לבדוק.' : 'Nothing yet. I keep checking.') : '',
    jobs.length ? `${h ? 'עוקב אחרי' : 'Watching'}: ${jobs.map((w) => w.title).join(', ')}` : '',
  ];
  return lines.filter(Boolean).join('\n');
}

export function helpersListText(helpers: Helper[], hebrew: boolean, withPrivate = false): string {
  if (!helpers.length) {
    return hebrew
      ? 'אין לך עדיין עוזרים. אפשר לבקש למשל: ״תיצור לי עוזר בשם זיפ שיעקוב אחרי טיסות לאתונה ביוני מתחת ל־900 ש״ח״.'
      : 'No helpers yet. Try: "Create a helper called Zip to watch flights to Athens in June under $250."';
  }
  return helpers.map((x) => {
    const state = x.status === 'paused' ? (hebrew ? 'מושהה' : 'paused') : (hebrew ? 'עובד' : 'working');
    const hide = !withPrivate && (x.localOnly || x.sources.includes('chats'));
    const last = x.lastReport && !hide ? ` · ${hebrew ? 'אחרון' : 'last'}: ${x.lastReport.value || x.lastReport.summary.slice(0, 80)}` : '';
    return `• ${x.name}, ${x.role} (${state})${last}`;
  }).join('\n');
}

/** Facts for the morning brief: what your helpers reported since yesterday (and the quiet ones' notes). */
export function briefFacts(helpers: Helper[], now = Date.now(), hours = 26): string[] {
  const since = now - hours * 3600_000;
  const out: string[] = [];
  for (const x of helpers) {
    if (x.status !== 'active') continue;
    // The brief may be written by a cloud model: what a helper read in your chats stays out of it
    if (x.localOnly || x.sources.includes('chats')) {
      if (x.lastReport && x.lastReport.at >= since) out.push(`${x.name} (${x.role}) found something in the user's chats (details only on this computer).`);
      continue;
    }
    if (x.lastReport && x.lastReport.at >= since) out.push(`${x.name} (${x.role}) reported: ${x.lastReport.value ? `${x.lastReport.value}. ` : ''}${x.lastReport.summary}`);
    else if (x.reportStyle === 'brief' && x.notes[0] && x.notes[0].at >= since) out.push(`${x.name} (${x.role}) noted: ${x.notes[0].text}`);
  }
  return out.slice(0, 5);
}

function firstJson(text: string): Record<string, unknown> | null {
  const clean = text.replace(/```(?:json)?/gi, '');
  const start = clean.indexOf('{');
  const end = clean.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const v = JSON.parse(clean.slice(start, end + 1));
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Chats named in a job ("the kindergarten group", "קבוצת ההורים של כיתה ב"): the chats whose name the
 * text contains, longest names first, at most three. Only chats you can read are passed in.
 */
export function matchChats<T extends { id: string; name: string }>(text: string, chats: T[]): T[] {
  const t = text.toLowerCase();
  const found = chats
    .filter((c) => c.name.trim().length >= 3 && t.includes(c.name.trim().toLowerCase()))
    .sort((a, b) => b.name.length - a.name.length);
  // "Parents" and "Parents 2B": keep the longer name when one is inside the other
  const out: T[] = [];
  for (const c of found) if (!out.some((o) => o.name.toLowerCase().includes(c.name.toLowerCase()))) out.push(c);
  return out.slice(0, 3);
}

/** Does this job ask to read chats rather than the web? */
export function wantsChats(text: string): boolean {
  return /(whats\s?app|telegram|\bgroups?\b|\bchats?\b|\bchannels?\b|וואטסאפ|ווטסאפ|ווצאפ|וואצאפ|טלגרם|קבוצ|ערוץ|ערוצים|צ'אט)/i.test(text);
}

// ---------- The New helper box: one sentence, understood ----------

export interface HelperUnderstanding {
  /** The job without "create a helper called X" */
  job: string;
  /** A name you gave it ("called Zip", "בשם זיפ") */
  name?: string;
  /** The character: the preset its name is, when it is one */
  look?: string;
  /** It talks about groups / WhatsApp / Telegram */
  wantsChats: boolean;
  /** How often you asked it to check ("every hour", "כל יום"), when you said */
  everyMinutes?: number;
  /** How you asked it to report, when you said */
  reportStyle?: Helper['reportStyle'];
}

const NAME_ANY_EN = /\b(?:called|named)\s+["“]?([A-Za-z֐-׿][^\s,."”]*)["”]?/i;
const NAME_ANY_HE = /(?:בשם|שנקרא|שנקראת|שקוראים\s+לו|שקוראים\s+לה)\s+["״“]?([^\s,."״”]+)["״”]?/;

/**
 * What the New helper box understood from one sentence ("Zip, hunt flights to Athens every morning",
 * "עוזר בשם מוס שיקרא את קבוצת ההורים"): its name and character, whether it reads your chats, how
 * often it checks and how it reports. Anything not said is left to the defaults and the model.
 */
export function understandHelper(text: string, parseEvery: (t: string) => number | null): HelperUnderstanding {
  const raw = text.trim();
  const intent = parseHelperIntent(raw);
  let job = intent?.action === 'create' && intent.job ? intent.job : raw;
  let name = intent?.action === 'create' ? intent.name : undefined;
  if (!name) {
    const m = job.match(NAME_ANY_HE) || job.match(NAME_ANY_EN);
    if (m) name = cleanName(m[1]);
  }
  if (!name) {
    // "Zip, hunt flights…" / "זיפ: תעקוב…": a character's name at the start
    const lead = job.match(/^([^\s,:]+)\s*[,:]\s*(.+)$/s);
    const look = lead && (HELPER_LOOKS.find((l) => l.toLowerCase() === lead[1].toLowerCase()) || HE_LOOK_NAMES[lead[1]]);
    if (lead && look) { name = cleanName(lead[1]); job = lead[2].trim(); }
  }
  const look = name ? HELPER_LOOKS.find((l) => l.toLowerCase() === name!.toLowerCase()) || HE_LOOK_NAMES[name] : undefined;
  const t = raw.toLowerCase();
  const reportStyle: Helper['reportStyle'] | undefined =
    /morning\s+brief|in\s+my\s+brief|בסיכום\s+(?:של\s+)?הבוקר|בתדריך/.test(t) ? 'brief'
      : /every\s+time|each\s+time|after\s+every\s+check|keep\s+me\s+(?:posted|updated)|תעדכן\s+אותי\s+כל|בכל\s+פעם|כל\s+פעם/.test(t) ? 'every'
        : /\bonly\s+(?:when|if)\b|tell\s+me\s+(?:when|if)|let\s+me\s+know\s+(?:when|if)|רק\s+(?:כש|אם)|תגיד\s+לי\s+(?:כש|אם)|תודיע\s+לי\s+(?:כש|אם)/.test(t) ? 'found'
          : undefined;
  return { job, name, look, wantsChats: wantsChats(raw), everyMinutes: parseEvery(raw) ?? undefined, reportStyle };
}

/**
 * What goes to places off this computer (your Telegram chat with Hollo) when a helper found something
 * in your chats: that it found something, never what.
 */
export function privateReportLine(helper: Helper): string {
  return helper.lang === 'he'
    ? `${helper.name} מצא משהו בקבוצות שלך. הפרטים מחכים לך ב-Hollo במחשב.`
    : `${helper.name} found something in your chats. The details are waiting in Hollo on your computer.`;
}

const CODE_VERB = /(\b(fix|build|add|implement|refactor|write|update|change|create|make|remove|rename|test|debug|upgrade|migrate)\b|תתקן|תקן|לתקן|תבנה|בנה|לבנות|תוסיף|הוסף|להוסיף|תממש|לממש|תכתוב|כתוב|לכתוב|תשנה|שנה|לשנות|תעדכן|עדכן|לעדכן|תמחק|תסיר|תריץ|תבדוק את הקוד|תשדרג)/i;

/**
 * "Pixel, fix the login bug in hollo": a coding job for a helper. Needs a coding verb and one of your
 * projects named in the text; the task is the whole message without the helper's name.
 */
export function parseCodeTask(text: string, helperName: string, projects: string[]): { project: string; task: string } | null {
  if (!CODE_VERB.test(text)) return null;
  const low = text.toLowerCase();
  const project = projects
    .filter((p) => p.trim().length >= 3)
    .sort((a, b) => b.length - a.length)
    .find((p) => new RegExp(`(^|[^\\p{L}\\d])${p.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\d])`, 'u').test(low));
  if (!project) return null;
  const esc = helperName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const task = text.replace(new RegExp(`^\\s*(hey\\s+|היי\\s+)?${esc}\\s*[,:،-]?\\s*`, 'i'), '').trim();
  return task.length >= 4 ? { project, task } : null;
}

/** What Hollo says when a helper's coding job ends. */
export function codeReportLine(helper: Helper, job: { project: string; status: string; summary?: string; branch?: string }): string {
  const h = helper.lang === 'he';
  const said = (job.summary || '').replace(/\s+/g, ' ').trim().slice(0, 280);
  const branch = job.branch ? (h ? ` (ענף ${job.branch})` : ` (branch ${job.branch})`) : '';
  if (job.status === 'done') return h ? `${helper.name} סיים לעבוד על ${job.project}${branch}. ${said}` : `${helper.name} finished on ${job.project}${branch}. ${said}`;
  if (job.status === 'stopped') return h ? `${helper.name} עצר את העבודה על ${job.project}.` : `${helper.name} stopped working on ${job.project}.`;
  return h ? `${helper.name} נתקע ב-${job.project}: ${said || 'העבודה נכשלה'}` : `${helper.name} got stuck on ${job.project}: ${said || 'the job failed'}`;
}
