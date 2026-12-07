import type { AutomationRule, AutomationRun } from '../types';

export const CRON_LIMITS = [59, 23, 31, 12, 7];
const CRON_MINIMUMS = [0, 0, 1, 1, 0];

export function validAutomationSchedule(schedule: string): boolean {
  const fields = schedule.trim().split(/\s+/);
  return fields.length === CRON_LIMITS.length && fields.every((field, i) =>
    field.split(',').every((part) => {
      const match = part.match(/^(\*|\d{1,2})(?:-(\d{1,2}))?(?:\/(\d{1,2}))?$/);
      if (!match || (match[1] === '*' && match[2])) return false;
      const start = match[1] === '*' ? CRON_MINIMUMS[i] : Number(match[1]);
      const end = match[2] === undefined ? CRON_LIMITS[i] : Number(match[2]);
      return start >= CRON_MINIMUMS[i] && start <= end && end <= CRON_LIMITS[i] &&
        (match[3] === undefined || (Number(match[3]) >= 1 && Number(match[3]) <= CRON_LIMITS[i] - CRON_MINIMUMS[i] + 1));
    })
  );
}

export function automationTimeText(schedule?: string, he = false): string {
  if (!schedule) return he ? 'רק בהפעלה ידנית' : 'Only when run manually';
  const [min, hour, day, month, weekday] = schedule.trim().split(/\s+/);
  if (day !== '*' || month !== '*') return schedule;
  if (weekday === '*') {
    if (min === '0' && hour === '*') return he ? 'כל שעה' : 'Every hour';
    const minutes = min.match(/^\*\/(\d+)$/)?.[1];
    const hours = hour.match(/^\*\/(\d+)$/)?.[1];
    if (minutes && 60 % Number(minutes) === 0 && hour === '*') return he ? `כל ${minutes} דקות` : `Every ${minutes} minutes`;
    if (min === '0' && hours && 24 % Number(hours) === 0) return he ? `כל ${hours} שעות` : `Every ${hours} hours`;
  }
  if (!/^\d{1,2}$/.test(min) || !/^\d{1,2}$/.test(hour)) return schedule;
  const time = `${hour.padStart(2, '0')}:${min.padStart(2, '0')}`;
  if (weekday === '*') return he ? `כל יום ב־${time}` : `Daily at ${time}`;
  if (weekday === '1-5') return he ? `בימים שני עד שישי ב־${time}` : `Monday–Friday at ${time}`;
  if (weekday === '0-4') return he ? `בימים ראשון עד חמישי ב־${time}` : `Sunday–Thursday at ${time}`;
  const dayIndex = Number(weekday) % 7;
  if (!/^[0-7]$/.test(weekday)) return schedule;
  const days = he ? ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת']
    : ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  return he ? `כל יום ${days[dayIndex]} ב־${time}` : `Every ${days[dayIndex]} at ${time}`;
}

export function parseAutomationCadence(text: string): { schedule?: string } | null {
  const clean = text.trim().replace(/[.!?]+$/, '').replace(/\s+(?:לבדוק|להריץ|to check|to run)$/i, '');
  if (/^(?:manual(?:ly)?|only when (?:i|you) (?:ask|run it)|ידני|ידנית|רק כשאני מבקש|רק בהפעלה ידנית)$/i.test(clean)) return {};
  const clock = clean.match(/(?:every day at|daily at|כל יום ב[\s־-]*(?:שעה\s*)?|פעם ביום ב[\s־-]*(?:שעה\s*)?)\s*(\d{1,2})(?::(\d{2}))?\s*$/i);
  if (clock && Number(clock[1]) <= 23 && Number(clock[2] ?? 0) <= 59) {
    return { schedule: `${Number(clock[2] ?? 0)} ${Number(clock[1])} * * *` };
  }
  if (/(?:hourly|every hour|once an hour|כל שעה|פעם בשעה)$/i.test(clean)) return { schedule: '0 * * * *' };
  if (/(?:every half day|every 12 hours|פעם בחצי יום|כל חצי יום)$/i.test(clean)) return { schedule: '0 */12 * * *' };
  if (/(?:every half hour|כל חצי שעה)$/i.test(clean)) return { schedule: '*/30 * * * *' };
  if (/(?:כל שעתיים|פעם בשעתיים)$/i.test(clean)) return { schedule: '0 */2 * * *' };
  const interval = clean.match(/(?:every\s+|כל\s+|פעם ב[\s־-]*)(\d+)\s*(minutes?|hours?|דקות?|שעות?|שעה)\s*$/i);
  if (!interval) return null;
  const amount = Number(interval[1]);
  const hour = /hour|שע/i.test(interval[2]);
  const unitsPerCycle = hour ? 24 : 60;
  if (!(amount > 0 && amount < unitsPerCycle && unitsPerCycle % amount === 0)) return null;
  if (amount === 1) return { schedule: hour ? '0 * * * *' : '* * * * *' };
  return { schedule: hour ? `0 */${amount} * * *` : `*/${amount} * * * *` };
}

// ---------- Cron (5 fields: minute hour day-of-month month day-of-week) ----------

function fieldMatches(field: string, value: number, min: number, max: number): boolean {
  return field.split(',').some((part) => {
    const [rangePart, stepPart] = part.split('/');
    const step = stepPart ? Math.max(1, parseInt(stepPart, 10)) : 1;
    let lo = min;
    let hi = max;
    if (rangePart !== '*') {
      const [a, b] = rangePart.split('-').map((n) => parseInt(n, 10));
      if (Number.isNaN(a)) return false;
      lo = a;
      hi = b === undefined || Number.isNaN(b) ? (stepPart ? max : a) : b;
    }
    if (value < lo || value > hi) return false;
    return (value - lo) % step === 0;
  });
}

export function cronMatches(expr: string, date: Date): boolean {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) return false;
  const [min, hour, dom, mon, dow] = parts;
  const day = date.getDay();
  return (
    fieldMatches(min, date.getMinutes(), 0, 59) &&
    fieldMatches(hour, date.getHours(), 0, 23) &&
    fieldMatches(dom, date.getDate(), 1, 31) &&
    fieldMatches(mon, date.getMonth() + 1, 1, 12) &&
    (fieldMatches(dow, day, 0, 6) || (day === 0 && fieldMatches(dow, 7, 0, 7)))
  );
}

/** Most recent minute (ms) within the last `windowMin` minutes that matches the cron, or null. */
export function lastDue(expr: string, now: Date, windowMin: number): number | null {
  const start = Math.floor(now.getTime() / 60000) * 60000;
  for (let i = 0; i <= windowMin; i++) {
    const t = start - i * 60000;
    if (cronMatches(expr, new Date(t))) return t;
  }
  return null;
}


/** The next time (ms) the cron runs after `from`, within `maxDays`, or null. */
export function nextRun(expr: string, from: Date, maxDays = 8): number | null {
  const start = Math.floor(from.getTime() / 60000) * 60000 + 60000;
  for (let i = 0; i < maxDays * 1440; i++) {
    const t = start + i * 60000;
    if (cronMatches(expr, new Date(t))) return t;
  }
  return null;
}

/** The shortest gap in minutes between two runs over two days (Infinity if it runs at most once). */
export function minIntervalMinutes(expr: string, from = new Date(2026, 0, 5)): number {
  const start = Math.floor(from.getTime() / 60000) * 60000;
  let last: number | null = null;
  let min = Infinity;
  for (let i = 0; i < 2 * 1440; i++) {
    if (!cronMatches(expr, new Date(start + i * 60000))) continue;
    if (last !== null) min = Math.min(min, i - last);
    if (min <= 1) return min;
    last = i;
  }
  return min;
}

/** A rule that asks a model runs at most every 5 minutes. */
export const MIN_LLM_INTERVAL_MINUTES = 5;

/** The scheduler still catches up a slot this long after it (a Mac that was asleep at 08:00). */
export const CATCH_UP_MINUTES = 180;

/**
 * The latest slot (ms) that passed without a run and can no longer be caught up, within the last
 * week, or null. Slots before the rule started (or before it was last turned on) don't count.
 */
export function missedSlot(rule: Pick<AutomationRule, 'enabled' | 'trigger' | 'schedule' | 'startsAt' | 'lastRunAt'>, now: Date): number | null {
  if (!rule.enabled || rule.trigger !== 'schedule' || !rule.schedule) return null;
  const since = Math.max(rule.lastRunAt || 0, rule.startsAt || 0);
  if (!since) return null;
  const catchUpFrom = now.getTime() - CATCH_UP_MINUTES * 60000;
  const window = Math.min(7 * 1440, Math.floor((catchUpFrom - since) / 60000));
  if (window <= 0) return null;
  const due = lastDue(rule.schedule, new Date(catchUpFrom), window);
  return due !== null && due > since ? due : null;
}

/** Keeps the last 10 runs of a rule, newest first, with up to 2000 characters of output. */
export function recordRun(rule: Pick<AutomationRule, 'runs'>, run: AutomationRun): void {
  const entry: AutomationRun = { ...run, output: run.output?.slice(0, 2000), error: run.error?.slice(0, 2000) };
  rule.runs = [entry, ...(rule.runs || [])].slice(0, 10);
}
