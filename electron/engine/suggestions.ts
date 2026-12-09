/**
 * What Hollo may bring up on its own in the chat, and how much of it (Settings → Suggestions).
 *
 * Every suggestion has a kind ("needs-you:deal") that belongs to a group: Hollo itself, a plugin, a
 * helper. A plugin says what it may suggest in its manifest (`suggestions`), so a new plugin's kinds
 * show up in Settings and work with everything here (levels, the "…" menu, learning, Undo) with no
 * extra code. A plugin that only says `suggests` in words gets one kind, "Everything from it".
 *
 * The rules, in order:
 *  1. Level Off: nothing on its own.
 *  2. A rule from the "…" menu, from chat or learned: Never for that kind / source / group hides it;
 *     Less and More move its score; a snooze hides it until then; a time window can lower the level.
 *  3. The kind's own setting: Always shows it whatever the level, Never hides it (also as a chip),
 *     Less takes points off.
 *  4. Its score against the level: Only important needs 75, Balanced 45, Lots anything.
 *
 * Learning: a kind (and the source it came from) that you skip again and again moves down one step,
 * and one you keep saying yes to moves up. Each such change is a rule you can see and undo, and
 * Hollo says it once in the chat. Nothing is learned silently.
 *
 * Pure: no Electron, no storage. The renderer, main.ts and the tests use it.
 */

export type SuggestLevel = 'off' | 'important' | 'balanced' | 'lots';
export type KindMode = 'always' | 'normal' | 'less' | 'never';
export type Importance = 'high' | 'normal' | 'low';

/** What a plugin manifest says it may suggest */
export interface SuggestionKindSpec {
  /** Short id inside the plugin ("pickup") */
  id: string;
  label: string;
  /** A line under the label in Settings */
  detail?: string;
  /** An example of one, in quotes in Settings */
  example?: string;
  importance?: Importance;
  /** Words people use for it, so "stop suggesting X" finds it (English and Hebrew) */
  words?: string[];
}

export interface SuggestionKind extends Required<Pick<SuggestionKindSpec, 'label'>> {
  /** Full id: "<group>:<id>" */
  id: string;
  group: string;
  detail?: string;
  example?: string;
  importance: Importance;
  words: string[];
}

export interface SuggestionGroup {
  id: string;
  name: string;
  /** core · plugin · helper */
  type: 'core' | 'plugin' | 'helper';
  /** One line next to the name ("WhatsApp, Telegram", "flight prices") */
  note?: string;
  kinds: SuggestionKind[];
}

export interface SuggestionRule {
  id: string;
  effect: 'more' | 'less' | 'never' | 'snooze' | 'important';
  kind?: string;
  group?: string;
  /** A chat, channel, person, folder… as the suggestion names it */
  source?: string;
  /** Only between these times ("19:00"–"23:59"); for 'important' and 'never' */
  window?: { from: string; to: string };
  /** For a snooze */
  until?: number;
  /** Who made it: you in the "…" menu, you in chat, or learned from what you did */
  by: 'you' | 'chat' | 'learned';
  at: number;
  /** In words, for "What Hollo learned" */
  label: string;
  /** Why ("Skipped 7 in a row") */
  why?: string;
}

export interface SuggestionPrefs {
  level?: SuggestLevel;
  /** Per group (a plugin, a helper): the default for its kinds */
  groups?: Record<string, KindMode>;
  /** Per kind: wins over the group */
  kinds?: Record<string, KindMode>;
  rules?: SuggestionRule[];
  /** Only between these times. Default 07:00–23:00. */
  hours?: { from: string; to: string };
  /** Not while you are talking or typing. Default on. */
  notWhileTalking?: boolean;
  /** Hold them during do not disturb. Default on. */
  holdInDnd?: boolean;
}

export interface KindStats {
  shown: number;
  acted: number;
  skipped: number;
  /** Skips in a row, since the last yes */
  streak: number;
  /** Yes in a row */
  yesStreak: number;
  lastAt: number;
}

/** Keyed by kind, and by `kind|source` for a kind from a source */
export type SuggestionStats = Record<string, KindStats>;

export interface Candidate {
  kind: string;
  source?: string;
  /** 0–100: how much this one matters, from the thing itself (a reply waiting since yesterday > a channel post) */
  importance: number;
}

export interface Verdict {
  show: boolean;
  score: number;
  /** In words: why it shows, or why not ("Deals: Never") */
  reason: string;
  /** Always for this kind: shows whatever the level */
  forced?: boolean;
}

export const LEVELS: Array<{ id: SuggestLevel; label: string; detail: string }> = [
  { id: 'off', label: 'Off', detail: 'Nothing on its own. Only when you ask.' },
  { id: 'important', label: 'Only important', detail: 'People waiting, today’s plans. About 3 a day.' },
  { id: 'balanced', label: 'Balanced', detail: 'What’s likely useful. Up to 6 a day, 30 min apart.' },
  { id: 'lots', label: 'Lots', detail: 'Ideas too: photos, deals, posts. Up to 15 a day.' },
];

export const LEVEL_MIN: Record<SuggestLevel, number> = { off: 101, important: 75, balanced: 45, lots: 0 };

export const PACING: Record<Exclude<SuggestLevel, 'off'>, { perDay: number; gapMin: number; visible: number }> = {
  important: { perDay: 3, gapMin: 60, visible: 1 },
  balanced: { perDay: 6, gapMin: 30, visible: 1 },
  lots: { perDay: 15, gapMin: 10, visible: 2 },
};

export const IMPORTANCE_SCORE: Record<Importance, number> = { high: 85, normal: 60, low: 35 };

/** After this many skips in a row, Hollo moves a kind (or a source) down one step */
export const LEARN_SKIPS = 6;
/** After this many yes in a row, it moves up */
export const LEARN_YES = 4;

// ---------- the kinds ----------

/** Hollo's own suggestions (not from a plugin). */
export const CORE_KINDS: SuggestionKindSpec[] = [
  { id: 'brief', label: 'Morning & evening brief', detail: 'When it is ready to hear', importance: 'high', words: ['brief', 'briefing', 'morning', 'evening', 'summary', 'סיכום', 'בוקר', 'ערב', 'תדריך'] },
  { id: 'coming-up', label: 'Coming up', detail: 'The next thing on your calendar, with a reminder', importance: 'high', words: ['calendar', 'event', 'events', 'meeting', 'meetings', 'coming up', 'יומן', 'אירוע', 'אירועים', 'פגישה', 'פגישות'] },
  { id: 'holidays', label: 'Holidays', detail: 'A note the day before a holiday you follow, and on the day', importance: 'normal', words: ['holiday', 'holidays', 'festival', 'חג', 'חגים', 'מועד'] },
  { id: 'games', label: 'Games of your teams', detail: 'When a team you follow plays', importance: 'normal', words: ['game', 'games', 'match', 'matches', 'sport', 'sports', 'team', 'משחק', 'משחקים', 'ספורט', 'קבוצה'] },
];

export function kindId(group: string, id: string): string {
  return `${group}:${id}`;
}

export function groupOf(kind: string): string {
  const i = kind.lastIndexOf(':');
  return i > 0 ? kind.slice(0, i) : kind;
}

function toKind(group: string, s: SuggestionKindSpec): SuggestionKind {
  return {
    id: kindId(group, s.id),
    group,
    label: s.label,
    detail: s.detail,
    example: s.example,
    importance: s.importance === 'high' || s.importance === 'low' ? s.importance : 'normal',
    words: (s.words || []).map((w) => w.toLowerCase()),
  };
}

/** A manifest's suggestions, cleaned: what a plugin file says is checked, not trusted. */
export function cleanKindSpecs(raw: unknown): SuggestionKindSpec[] {
  if (!Array.isArray(raw)) return [];
  const out: SuggestionKindSpec[] = [];
  for (const r of raw.slice(0, 12)) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const id = typeof o.id === 'string' ? o.id.trim().toLowerCase() : '';
    const label = typeof o.label === 'string' ? o.label.trim().slice(0, 60) : '';
    if (!/^[a-z0-9][a-z0-9-]{0,30}$/.test(id) || !label || out.some((x) => x.id === id)) continue;
    out.push({
      id,
      label,
      detail: typeof o.detail === 'string' ? o.detail.slice(0, 120) : undefined,
      example: typeof o.example === 'string' ? o.example.slice(0, 120) : undefined,
      importance: o.importance === 'high' || o.importance === 'low' ? o.importance : 'normal',
      words: Array.isArray(o.words) ? o.words.filter((w): w is string => typeof w === 'string').slice(0, 12).map((w) => w.slice(0, 30)) : undefined,
    });
  }
  return out;
}

export interface PluginLike {
  id: string;
  name: string;
  suggests?: string;
  suggestions?: SuggestionKindSpec[];
  waitingShort?: string;
}

export interface HelperLike {
  id: string;
  name: string;
  role?: string;
}

/**
 * Every group and kind there is right now: Hollo's own, then each plugin that may suggest (one that
 * lists kinds gets those, one that only says `suggests` gets "Everything from it"), then helpers.
 */
export function suggestionGroups(plugins: PluginLike[], helpers: HelperLike[] = []): SuggestionGroup[] {
  const out: SuggestionGroup[] = [{ id: 'hollo', name: 'Hollo', type: 'core', kinds: CORE_KINDS.map((k) => toKind('hollo', k)) }];
  for (const p of plugins) {
    const specs = cleanKindSpecs(p.suggestions);
    if (!specs.length && !p.suggests) continue;
    const kinds = specs.length ? specs.map((s) => toKind(p.id, s)) : [toKind(p.id, { id: 'all', label: `Everything from ${p.name}`, detail: p.suggests, importance: 'normal' })];
    out.push({ id: p.id, name: p.name, type: 'plugin', note: p.waitingShort, kinds });
  }
  for (const h of helpers) {
    const g = `helper-${h.id}`;
    out.push({
      id: g,
      name: h.name,
      type: 'helper',
      note: h.role,
      kinds: [toKind(g, { id: 'reports', label: `${h.name}’s reports`, detail: 'Never: they wait in its notebook. Less: only when it finds something.', importance: 'normal', words: [h.name.toLowerCase()] })],
    });
  }
  return out;
}

export function allKinds(groups: SuggestionGroup[]): SuggestionKind[] {
  return groups.flatMap((g) => g.kinds);
}

// ---------- the settings ----------

export function levelOf(prefs: SuggestionPrefs | undefined, legacy?: 'off' | 'few' | 'often'): SuggestLevel {
  if (prefs?.level) return prefs.level;
  return legacy === 'off' ? 'off' : legacy === 'few' ? 'important' : 'balanced';
}

export function kindMode(prefs: SuggestionPrefs | undefined, kind: string): KindMode {
  return prefs?.kinds?.[kind] ?? prefs?.groups?.[groupOf(kind)] ?? 'normal';
}

const HHMM = /^([01]?\d|2[0-3]):([0-5]\d)$/;
const minutes = (hhmm: string) => {
  const m = HHMM.exec(hhmm);
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
};

/** Is the time inside from–to (which may go past midnight)? */
export function inWindow(w: { from: string; to: string } | undefined, now: Date): boolean {
  if (!w) return true;
  const a = minutes(w.from);
  const b = minutes(w.to);
  if (Number.isNaN(a) || Number.isNaN(b)) return true;
  const t = now.getHours() * 60 + now.getMinutes();
  return a <= b ? t >= a && t < b : t >= a || t < b;
}

export const DEFAULT_HOURS = { from: '07:00', to: '23:00' } as const;

/** Inside the hours Hollo may bring things up (Settings → Suggestions → When) */
export function inSuggestHours(prefs: SuggestionPrefs | undefined, now = new Date()): boolean {
  return inWindow(prefs?.hours ?? DEFAULT_HOURS, now);
}

const sameSource = (a?: string, b?: string) => Boolean(a && b && a.trim().toLowerCase() === b.trim().toLowerCase());

function ruleMatches(r: SuggestionRule, c: Candidate, now: Date): boolean {
  if (r.kind && r.kind !== c.kind) return false;
  if (r.group && r.group !== groupOf(c.kind)) return false;
  if (r.source && !sameSource(r.source, c.source)) return false;
  if (r.until && r.until <= now.getTime()) return false;
  if (r.window && !inWindow(r.window, now)) return false;
  return true;
}

/** The rules that still hold (a snooze that ended is gone) */
export function liveRules(prefs: SuggestionPrefs | undefined, now = Date.now()): SuggestionRule[] {
  return (prefs?.rules || []).filter((r) => !(r.until && r.until <= now));
}

/** May this one come up now, at this level, with these rules? */
export function judge(c: Candidate, prefs: SuggestionPrefs | undefined, legacy?: 'off' | 'few' | 'often', now = new Date()): Verdict {
  const level = levelOf(prefs, legacy);
  if (level === 'off') return { show: false, score: 0, reason: 'Suggestions are off' };
  let score = Math.max(0, Math.min(100, c.importance));
  let min = LEVEL_MIN[level];
  const why: string[] = [];
  for (const r of liveRules(prefs, now.getTime())) {
    if (!ruleMatches(r, c, now)) continue;
    if (r.effect === 'never' || r.effect === 'snooze') return { show: false, score, reason: r.label };
    if (r.effect === 'less') { score -= 20; why.push(r.label); }
    if (r.effect === 'more') { score += 15; why.push(r.label); }
    if (r.effect === 'important') { min = Math.max(min, LEVEL_MIN.important); why.push(r.label); }
  }
  const mode = kindMode(prefs, c.kind);
  if (mode === 'never') return { show: false, score, reason: 'Set to Never' };
  if (mode === 'always') return { show: true, score, reason: 'Set to Always', forced: true };
  if (mode === 'less') { score -= 25; why.push('Set to Less'); }
  score = Math.max(0, Math.min(100, score));
  const show = score >= min;
  return { show, score, reason: why.join(' · ') || (show ? 'Fits your level' : 'Below your level') };
}

// ---------- feedback from the "…" menu ----------

export type Feedback = 'more' | 'less' | 'not-source' | 'never' | 'later';

let seq = 0;
const ruleId = (now: number) => `r${now.toString(36)}${(seq++).toString(36)}`;

export interface FeedbackResult {
  prefs: SuggestionPrefs;
  rule?: SuggestionRule;
  /** What Hollo says back ("Got it. No more deals from Hot deals.") */
  said: string;
}

function noun(kindLabel: string): string {
  return kindLabel.charAt(0).toLowerCase() + kindLabel.slice(1);
}

/** Tonight at 19:00, or tomorrow at 08:00 when it is already evening */
export function laterTime(now = new Date()): number {
  const d = new Date(now);
  if (d.getHours() < 17) { d.setHours(19, 0, 0, 0); return d.getTime(); }
  d.setDate(d.getDate() + 1);
  d.setHours(8, 0, 0, 0);
  return d.getTime();
}

/**
 * One tap in the "…" menu. "Later" snoozes this one suggestion (by key); the rest become rules for
 * the kind or the source, which show in "What Hollo learned" with Undo.
 */
export function applyFeedback(prefs: SuggestionPrefs | undefined, c: Candidate & { key?: string }, kindLabel: string, fb: Feedback, now = new Date()): FeedbackResult {
  const p: SuggestionPrefs = { ...prefs, rules: [...(prefs?.rules || [])] };
  const at = now.getTime();
  const k = noun(kindLabel);
  // a new choice replaces an older one about the same thing
  const drop = (pred: (r: SuggestionRule) => boolean) => { p.rules = (p.rules || []).filter((r) => !pred(r)); };
  let rule: SuggestionRule | undefined;
  let said = '';
  switch (fb) {
    case 'later': {
      const until = laterTime(now);
      rule = { id: ruleId(at), effect: 'snooze', kind: c.kind, source: c.key ? `#${c.key}` : c.source, until, by: 'you', at, label: `Later: ${k}` };
      said = new Date(until).getDate() === now.getDate() ? 'Okay, I’ll bring it up again tonight.' : 'Okay, I’ll bring it up again tomorrow morning.';
      break;
    }
    case 'more':
      drop((r) => r.kind === c.kind && !r.source && (r.effect === 'less' || r.effect === 'more'));
      rule = { id: ruleId(at), effect: 'more', kind: c.kind, by: 'you', at, label: `More ${k}` };
      said = `Got it. More ${k}.`;
      break;
    case 'less':
      drop((r) => r.kind === c.kind && !r.source && (r.effect === 'less' || r.effect === 'more'));
      rule = { id: ruleId(at), effect: 'less', kind: c.kind, by: 'you', at, label: `Fewer ${k}` };
      said = `Got it. Fewer ${k}, only the ones that matter more.`;
      break;
    case 'not-source':
      if (!c.source) return applyFeedback(prefs, c, kindLabel, 'less', now);
      drop((r) => r.kind === c.kind && sameSource(r.source, c.source));
      rule = { id: ruleId(at), effect: 'never', kind: c.kind, source: c.source, by: 'you', at, label: `No ${k} from ${c.source}` };
      said = `Got it. No more ${k} from ${c.source}.`;
      break;
    case 'never':
      p.kinds = { ...p.kinds, [c.kind]: 'never' };
      said = `Got it. I’ll stop suggesting ${k}. You can turn it back on in Settings → Suggestions.`;
      break;
  }
  if (rule) p.rules = [...(p.rules || []), rule].slice(-60);
  return { prefs: p, rule, said };
}

/** Undo one rule (from "What Hollo learned" or the "Got it" line) */
export function removeRule(prefs: SuggestionPrefs | undefined, id: string): SuggestionPrefs {
  return { ...prefs, rules: (prefs?.rules || []).filter((r) => r.id !== id) };
}

// ---------- learning from what you do ----------

const blank = (): KindStats => ({ shown: 0, acted: 0, skipped: 0, streak: 0, yesStreak: 0, lastAt: 0 });

export type Outcome = 'shown' | 'acted' | 'skipped';

export interface LearnResult {
  stats: SuggestionStats;
  prefs: SuggestionPrefs;
  /** A rule just learned: Hollo says it once ("I'll show fewer channel posts. You skipped the last 7.") */
  learned?: SuggestionRule;
  said?: string;
}

/**
 * Counts one shown / yes / skip for the kind and its source, and learns when it is clear:
 * LEARN_SKIPS skips in a row (from one source, or of the whole kind) → Less; LEARN_YES yes in a row → More.
 * It never learns over a choice you made yourself, and never learns Never: only you can say that.
 */
export function learn(stats: SuggestionStats | undefined, prefs: SuggestionPrefs | undefined, c: Candidate, kindLabel: string, outcome: Outcome, now = Date.now()): LearnResult {
  const s: SuggestionStats = { ...stats };
  const keys = [c.kind, ...(c.source ? [`${c.kind}|${c.source.toLowerCase()}`] : [])];
  for (const key of keys) {
    const k = { ...(s[key] || blank()) };
    if (outcome === 'shown') k.shown += 1;
    if (outcome === 'acted') { k.acted += 1; k.streak = 0; k.yesStreak += 1; }
    if (outcome === 'skipped') { k.skipped += 1; k.streak += 1; k.yesStreak = 0; }
    k.lastAt = now;
    s[key] = k;
  }
  let p: SuggestionPrefs = prefs || {};
  if (outcome === 'shown') return { stats: s, prefs: p };
  const rules = p.rules || [];
  const mine = (pred: (r: SuggestionRule) => boolean) => rules.some((r) => r.kind === c.kind && pred(r));
  const set = p.kinds?.[c.kind];
  if (set === 'never' || set === 'always') return { stats: s, prefs: p };
  const nm = noun(kindLabel);
  const srcKey = c.source ? `${c.kind}|${c.source.toLowerCase()}` : '';
  let learned: SuggestionRule | undefined;
  let said: string | undefined;
  if (outcome === 'skipped') {
    if (srcKey && s[srcKey].streak >= LEARN_SKIPS && !mine((r) => sameSource(r.source, c.source))) {
      learned = { id: ruleId(now), effect: 'less', kind: c.kind, source: c.source, by: 'learned', at: now, label: `Fewer ${nm} from ${c.source}`, why: `Skipped ${s[srcKey].streak} in a row` };
      said = `I’ll show fewer ${nm} from ${c.source}. You skipped the last ${s[srcKey].streak}.`;
      s[srcKey] = { ...s[srcKey], streak: 0 };
    } else if (s[c.kind].streak >= LEARN_SKIPS && !mine((r) => !r.source && (r.effect === 'less' || r.effect === 'more'))) {
      learned = { id: ruleId(now), effect: 'less', kind: c.kind, by: 'learned', at: now, label: `Fewer ${nm}`, why: `Skipped ${s[c.kind].streak} in a row` };
      said = `I’ll show fewer ${nm}. You skipped the last ${s[c.kind].streak}.`;
      s[c.kind] = { ...s[c.kind], streak: 0 };
    }
  } else if (outcome === 'acted' && s[c.kind].yesStreak >= LEARN_YES && !mine((r) => !r.source && (r.effect === 'less' || r.effect === 'more'))) {
    learned = { id: ruleId(now), effect: 'more', kind: c.kind, by: 'learned', at: now, label: `More ${nm}`, why: `Said yes to ${s[c.kind].yesStreak} in a row` };
    said = `You like these, so I’ll bring up ${nm} a bit more.`;
    s[c.kind] = { ...s[c.kind], yesStreak: 0 };
  }
  if (learned) p = { ...p, rules: [...rules, learned].slice(-60) };
  return { stats: s, prefs: p, learned, said };
}

// ---------- "why this?" ----------

export function whyLine(c: Candidate, kindLabel: string, prefs: SuggestionPrefs | undefined, stats: SuggestionStats | undefined, legacy?: 'off' | 'few' | 'often'): string {
  const level = LEVELS.find((l) => l.id === levelOf(prefs, legacy))?.label ?? 'Balanced';
  const parts: string[] = [];
  const st = stats?.[c.kind];
  if (c.source) parts.push(`From ${c.source}.`);
  if (st && st.shown >= 3) parts.push(`You said yes to ${st.acted} of the last ${st.shown} ${noun(kindLabel)}.`);
  const v = judge(c, prefs, legacy);
  if (v.reason && v.reason !== 'Fits your level') parts.push(`${v.reason}.`);
  parts.push(`Level: ${level}.`);
  return parts.join(' ');
}

// ---------- saying it in chat ----------

export interface SuggestionCommand {
  level?: SuggestLevel;
  kinds?: Record<string, KindMode>;
  rules?: Array<Omit<SuggestionRule, 'id' | 'at' | 'by'>>;
  /** What Hollo understood, one line per change */
  lines: string[];
}

const HE_RE = /[֐-׿]/;

// "stop suggesting", "don't show me", "תפסיק להציע", "אל תציג לי"…
const STOP_RE = /\b(?:stop|no more|don'?t|do not|never)\b[^.!?\n]{0,30}\b(?:suggest|show|bring up|offer|recommend|tell me about)\w*|\bno (?:more )?suggestions?\b|(?:תפסיק|תפסיקי|תפסיקו|די|אל|בלי|לא\s+רוצה|אין\s+צורך)\s*(?:עם\s+)?(?:\S+\s+){0,2}?(?:להציע|להציג|להעלות|להמליץ|הצעות|המלצות|תציע|תציג|תעלה|תמליץ)/i;
const LESS_RE = /\b(?:fewer|less|not so many|too many)\b|פחות|יותר\s+מדי|הרבה\s+מדי/i;
const MORE_RE = /\b(?:more)\b|יותר(?!\s+מדי)/i;
const IMPORTANT_RE = /\b(?:only|just)\b[^.,;!?]{0,30}\bimportant\b|רק\s+(?:דברים\s+)?(?:ממש\s+|מאוד\s+|מאד\s+)?(?:חשובים|חשוב|דחופים|דחוף)/i;
const ALL_SUGG_RE = /^\W*(?:no suggestions|stop (?:all )?suggestions|stop suggesting(?: anything| things)?|turn off suggestions|אל\s+תציע\s+(?:לי\s+)?(?:כלום|שום\s+דבר)|בלי\s+הצעות|תפסיק\s+(?:עם\s+)?(?:ה)?הצעות|תכבה\s+(?:את\s+)?(?:ה)?הצעות)\W*$/i;
const ON_ALL_RE = /^\W*(?:suggest (?:more|lots|everything)|more suggestions|lots of suggestions|תציע\s+(?:לי\s+)?(?:יותר|הרבה|הכל|הכול)|יותר\s+הצעות|הרבה\s+הצעות)\W*$/i;
const SUGG_WORD_RE = /suggest|recommend|show me|bring up|הצע|הציג|תציג|להציג|המלצ|תמליץ|תעלה|להעלות/i;
const EVENING_RE = /\b(?:in the evening|evenings?|at night|after (\d{1,2})(?::(\d\d))?\s*(?:pm)?)\b|בערב|בערבים|בלילה|אחרי\s+(\d{1,2})(?::(\d\d))?/i;

function evening(text: string): { from: string; to: string } | undefined {
  const m = EVENING_RE.exec(text);
  if (!m) return undefined;
  const h = m[1] ?? m[3];
  const mm = m[2] ?? m[4] ?? '00';
  if (h) {
    let hh = Number(h);
    if (hh < 12 && hh >= 1 && hh <= 11 && (/pm/i.test(m[0]) || hh <= 9)) hh += 12;
    return { from: `${String(Math.min(23, hh)).padStart(2, '0')}:${mm}`, to: '23:59' };
  }
  return /night|לילה/i.test(m[0]) ? { from: '21:00', to: '23:59' } : { from: '19:00', to: '23:59' };
}

/** Which kinds a sentence is about ("deals", "מבצעים", "Zip"…), by their words and names */
export function kindsIn(text: string, kinds: SuggestionKind[]): SuggestionKind[] {
  const t = ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  // Hebrew glues ה/ל/ב/ו/ש/מ to the word: "המבצעים", "למשחקים"
  const has = (w: string) => {
    const word = w.toLowerCase().trim();
    if (!word) return false;
    if (t.includes(` ${word} `)) return true;
    if (HE_RE.test(word)) return new RegExp(`\\s[הלבושמכ]{1,2}${word}\\s`).test(t);
    return t.includes(` ${word}s `);
  };
  return kinds.filter((k) => k.words.some(has) || has(k.label) || (k.id.endsWith(':all') && has(k.group.replace(/-/g, ' '))));
}

/**
 * "Stop suggesting deals, and in the evening only important things" / "תפסיק להציע לי מבצעים,
 * ובערב רק דברים ממש חשובים" → Deals: Never · after 19:00: Only important. Null when the sentence
 * isn't about suggestions (then it goes to the model as usual).
 */
export function parseSuggestionCommand(text: string, kinds: SuggestionKind[]): SuggestionCommand | null {
  const s = text.trim();
  if (!s || s.length > 240) return null;
  const he = HE_RE.test(s);
  if (ALL_SUGG_RE.test(s)) return { level: 'off', lines: [he ? 'הצעות: כבוי (רק כשתבקש)' : 'Suggestions: Off (only when you ask)'] };
  if (ON_ALL_RE.test(s)) return { level: 'lots', lines: [he ? 'הצעות: הרבה' : 'Suggestions: Lots'] };
  const aboutSugg = SUGG_WORD_RE.test(s) || STOP_RE.test(s);
  const found = kindsIn(s, kinds);
  const cmd: SuggestionCommand = { lines: [] };
  // split on "and"/"ו", "," so "stop deals, and in the evening only important" is two parts
  const parts = s.split(/,|;|\band\b|\s+ו(?=[֐-׿])|\.\s/).map((x) => x.trim()).filter(Boolean);
  for (const part of parts) {
    const pk = kindsIn(part, kinds);
    const win = evening(part);
    if (IMPORTANT_RE.test(part)) {
      if (win) {
        cmd.rules = [...(cmd.rules || []), { effect: 'important', window: win, label: `After ${win.from}: only important` }];
        cmd.lines.push(he ? `אחרי ${win.from}: רק חשוב` : `After ${win.from}: only important`);
      } else if (!pk.length) {
        cmd.level = 'important';
        cmd.lines.push(he ? 'רמה: רק חשוב' : 'Level: Only important');
      }
      continue;
    }
    if (!pk.length) continue;
    const mode: KindMode | null = STOP_RE.test(part) || (/\b(?:no|never)\b|אף\s+פעם|בלי/i.test(part) && aboutSugg) ? 'never'
      : LESS_RE.test(part) ? 'less' : MORE_RE.test(part) ? 'normal' : null;
    if (!mode) continue;
    for (const k of pk) {
      if (mode === 'normal') {
        // "more X": a More rule (Always is a choice you make in Settings)
        cmd.kinds = { ...cmd.kinds, [k.id]: 'normal' };
        cmd.rules = [...(cmd.rules || []), { effect: 'more', kind: k.id, label: `More ${noun(k.label)}` }];
        cmd.lines.push(he ? `${k.label}: יותר` : `${k.label}: More`);
        continue;
      }
      if (win && mode === 'never') {
        cmd.rules = [...(cmd.rules || []), { effect: 'never', kind: k.id, window: win, label: `No ${noun(k.label)} after ${win.from}` }];
        cmd.lines.push(he ? `${k.label} אחרי ${win.from}: אף פעם` : `${k.label} after ${win.from}: Never`);
      } else {
        cmd.kinds = { ...cmd.kinds, [k.id]: mode };
        cmd.lines.push(`${k.label}: ${he ? { never: 'אף פעם', less: 'פחות', always: 'תמיד', normal: 'רגיל' }[mode] : mode[0].toUpperCase() + mode.slice(1)}`);
      }
    }
  }
  if (!cmd.lines.length) return null;
  // a sentence that names a kind but isn't about suggesting ("I need more games of chess") isn't a command
  if (!aboutSugg && !found.length) return null;
  if (!aboutSugg && !LESS_RE.test(s) && !IMPORTANT_RE.test(s)) return null;
  return cmd;
}

/** Puts a chat command into the settings */
export function applyCommand(prefs: SuggestionPrefs | undefined, cmd: SuggestionCommand, now = Date.now()): SuggestionPrefs {
  const p: SuggestionPrefs = { ...prefs };
  if (cmd.level) p.level = cmd.level;
  if (cmd.kinds) p.kinds = { ...p.kinds, ...cmd.kinds };
  if (cmd.rules?.length) p.rules = [...(p.rules || []), ...cmd.rules.map((r) => ({ ...r, id: ruleId(now), at: now, by: 'chat' as const }))].slice(-60);
  return p;
}

// ---------- cleaning what is saved ----------

const MODES = new Set<KindMode>(['always', 'normal', 'less', 'never']);
const LEVEL_IDS = new Set<SuggestLevel>(['off', 'important', 'balanced', 'lots']);

function cleanModes(r: unknown): Record<string, KindMode> | undefined {
  if (!r || typeof r !== 'object') return undefined;
  const out: Record<string, KindMode> = {};
  for (const [k, v] of Object.entries(r as Record<string, unknown>).slice(0, 200)) if (typeof k === 'string' && k.length < 80 && MODES.has(v as KindMode)) out[k] = v as KindMode;
  return out;
}

const cleanWindow = (w: unknown) => {
  const o = w as { from?: unknown; to?: unknown } | undefined;
  return o && typeof o.from === 'string' && typeof o.to === 'string' && HHMM.test(o.from) && HHMM.test(o.to) ? { from: o.from, to: o.to } : undefined;
};

export function cleanPrefs(raw: unknown): SuggestionPrefs {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: SuggestionPrefs = {};
  if (LEVEL_IDS.has(o.level as SuggestLevel)) out.level = o.level as SuggestLevel;
  const g = cleanModes(o.groups);
  if (g) out.groups = g;
  const k = cleanModes(o.kinds);
  if (k) out.kinds = k;
  if (Array.isArray(o.rules)) {
    const effects = new Set(['more', 'less', 'never', 'snooze', 'important']);
    const now = Date.now();
    out.rules = o.rules.filter((r): r is SuggestionRule => {
      const x = r as SuggestionRule;
      return Boolean(x && typeof x.id === 'string' && effects.has(x.effect) && typeof x.label === 'string' && typeof x.at === 'number');
    }).filter((r) => !(r.until && r.until < now)).slice(-60).map((r) => ({
      id: r.id, effect: r.effect, kind: typeof r.kind === 'string' ? r.kind : undefined, group: typeof r.group === 'string' ? r.group : undefined,
      source: typeof r.source === 'string' ? r.source.slice(0, 80) : undefined, window: cleanWindow(r.window), until: typeof r.until === 'number' ? r.until : undefined,
      by: r.by === 'learned' || r.by === 'chat' ? r.by : 'you', at: r.at, label: r.label.slice(0, 120), why: typeof r.why === 'string' ? r.why.slice(0, 120) : undefined,
    }));
  }
  const h = cleanWindow(o.hours);
  if (h) out.hours = h;
  if (typeof o.notWhileTalking === 'boolean') out.notWhileTalking = o.notWhileTalking;
  if (typeof o.holdInDnd === 'boolean') out.holdInDnd = o.holdInDnd;
  return out;
}

export function cleanStats(raw: unknown): SuggestionStats {
  if (!raw || typeof raw !== 'object') return {};
  const out: SuggestionStats = {};
  const month = Date.now() - 60 * 86400_000;
  for (const [k, v] of Object.entries(raw as Record<string, KindStats>).slice(-400)) {
    if (!v || typeof v !== 'object' || typeof v.lastAt !== 'number' || v.lastAt < month) continue;
    const n = (x: unknown) => (typeof x === 'number' && x >= 0 ? Math.floor(x) : 0);
    out[k.slice(0, 120)] = { shown: n(v.shown), acted: n(v.acted), skipped: n(v.skipped), streak: n(v.streak), yesStreak: n(v.yesStreak), lastAt: v.lastAt };
  }
  return out;
}

// ---------- suggestions a plugin sends ----------

/** One suggestion a plugin sends with `host.suggest(...)`; it waits in the state until shown, done or old. */
export interface PluginSuggestion {
  id: string;
  /** The plugin it comes from */
  plugin: string;
  /** One of its manifest's suggestion ids ("pickup"); "all" for one that has none */
  kind: string;
  source?: string;
  /** Hollo's line in the chat */
  text: string;
  title?: string;
  sub?: string;
  importance?: Importance | number;
  /** Buttons: each asks Hollo something in the chat ("Remind me at 17:30") */
  actions?: Array<{ label: string; prompt: string }>;
  at: number;
  /** Gone after this (default a day) */
  expires?: number;
}

export function cleanPluginSuggestion(plugin: string, raw: unknown, known: SuggestionKindSpec[], now = Date.now()): PluginSuggestion | null {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const str = (x: unknown, n: number) => (typeof x === 'string' && x.trim() ? x.trim().slice(0, n) : undefined);
  const text = str(o.text, 300);
  if (!text) return null;
  const k = str(o.kind, 32)?.toLowerCase();
  const kind = k && known.some((s) => s.id === k) ? k : known.length ? known[0].id : 'all';
  const imp = o.importance;
  const actions = Array.isArray(o.actions)
    ? o.actions.slice(0, 3).map((a) => ({ label: str((a as { label?: unknown })?.label, 40), prompt: str((a as { prompt?: unknown })?.prompt, 400) }))
      .filter((a): a is { label: string; prompt: string } => Boolean(a.label && a.prompt))
    : [];
  const expires = typeof o.expires === 'number' && o.expires > now ? Math.min(o.expires, now + 7 * 86400_000) : now + 86400_000;
  return {
    id: str(o.id, 60) || `${plugin}-${now.toString(36)}`,
    plugin,
    kind,
    source: str(o.source, 60),
    text,
    title: str(o.title, 100),
    sub: str(o.sub, 140),
    importance: imp === 'high' || imp === 'normal' || imp === 'low' ? imp : typeof imp === 'number' && imp >= 0 && imp <= 100 ? imp : undefined,
    actions,
    at: now,
    expires,
  };
}

/** Adds one, replacing an older one with the same id; keeps the newest 40 that haven't expired */
export function addPluginSuggestion(list: PluginSuggestion[] | undefined, s: PluginSuggestion, now = Date.now()): PluginSuggestion[] {
  return [...(list || []).filter((x) => x.id !== s.id && (x.expires ?? x.at + 86400_000) > now), s].slice(-40);
}

export function importanceScore(i: Importance | number | undefined, fallback: Importance = 'normal'): number {
  return typeof i === 'number' ? i : IMPORTANCE_SCORE[i ?? fallback];
}

/**
 * May a helper post its report in the chat? You asked for a helper, so the level doesn't apply (Off
 * means "nothing Hollo thinks of on its own"); its own row does: Never keeps reports in its notebook,
 * Less lets through only the ones where it found something.
 */
export function helperMayReport(prefs: SuggestionPrefs | undefined, helperId: string, found: boolean, now = new Date()): boolean {
  const kind = kindId(`helper-${helperId}`, 'reports');
  const mode = kindMode(prefs, kind);
  if (mode === 'never') return false;
  if (mode === 'less' && !found) return false;
  return !liveRules(prefs, now.getTime()).some((r) => (r.effect === 'never' || r.effect === 'snooze') && ruleMatches(r, { kind, importance: 50 }, now));
}
