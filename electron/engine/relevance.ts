/**
 * Is something Hollo found still worth bringing up? Things found in messages age: an event whose day
 * has passed can't go on the calendar any more, a note from a group goes stale, a deal from two days
 * ago is gone. Every place that surfaces inbox items (the chat suggestions and chips, Needs you, the
 * morning brief, the chat's own context, notifications) asks this first, so they all agree.
 *
 * Pure: no Electron, no storage, so the renderer and the tests can use it too.
 */

export interface RelevanceItem {
  kind: string;
  status?: string;
  /** when the message(s) behind it were sent */
  at: number;
  createdAt?: number;
  title: string;
  event?: { title: string; date?: string; time?: string };
  /** a note's deadline or day, when the message named one */
  due?: string;
}

export interface CalendarLike { title: string; date?: string }

export const RELEVANCE = {
  /** a post or deal from a channel */
  pickMs: 48 * 3600_000,
  /** a request or note from a group, with no day of its own */
  noteMs: 5 * 86400_000,
  /** an event the message gave no day for */
  undatedEventMs: 3 * 86400_000,
  /** someone waiting for your reply */
  replyMs: 7 * 86400_000,
  /** an event with a time stays up this long after it started (you might still be on your way) */
  eventGraceMin: 60,
} as const;

/** Local YYYY-MM-DD */
export function localYmd(t: number | Date): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function startOf(date: string, time?: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return null;
  const [h, min] = (time && /^\d{1,2}:\d{2}$/.test(time) ? time : '23:59').split(':').map(Number);
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), h, min).getTime();
}

/** Has this day (and time, when given) already gone by? */
export function isPast(date: string | undefined, time: string | undefined, now = Date.now()): boolean {
  if (!date) return false;
  if (date < localYmd(now)) return true;
  if (date > localYmd(now) || !time) return false;
  const at = startOf(date, time);
  return at !== null && now - at > RELEVANCE.eventGraceMin * 60_000;
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Is the same thing already on the calendar that day? (so offering "Add to calendar" again is noise) */
export function onCalendar(event: { title: string; date?: string }, calendar: CalendarLike[]): boolean {
  if (!event.date) return false;
  const a = norm(event.title);
  if (!a) return false;
  return calendar.some((c) => {
    if (c.date && c.date !== event.date) return false;
    if (!c.date) return false;
    const b = norm(c.title);
    return Boolean(b) && (a === b || (Math.min(a.length, b.length) >= 4 && (a.includes(b) || b.includes(a))));
  });
}

/** Why an item is no longer worth showing, or null when it still is. */
export function staleReason(item: RelevanceItem, now = Date.now(), calendar: CalendarLike[] = []): string | null {
  if (item.status && item.status !== 'new') return 'handled';
  const age = now - (item.at || item.createdAt || now);
  switch (item.kind) {
    case 'pick':
      return age > RELEVANCE.pickMs ? 'old' : null;
    case 'reply_nudge':
      return age > RELEVANCE.replyMs ? 'old' : null;
    case 'group_event': {
      const e = item.event;
      if (!e?.date) return age > RELEVANCE.undatedEventMs ? 'old' : null;
      if (isPast(e.date, e.time, now)) return 'past';
      return onCalendar(e, calendar) ? 'on_calendar' : null;
    }
    case 'group_note':
      if (item.due) return isPast(item.due, undefined, now) ? 'past' : null;
      return age > RELEVANCE.noteMs ? 'old' : null;
    default:
      return null;
  }
}

export const isRelevant = (item: RelevanceItem, now = Date.now(), calendar: CalendarLike[] = []): boolean =>
  staleReason(item, now, calendar) === null;
