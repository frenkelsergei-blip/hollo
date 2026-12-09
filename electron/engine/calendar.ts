/**
 * Hollo's own calendar: one place that every calendar feeds.
 *
 * - Hollo calendars ("My calendar", any you add) live in the state, on this computer, and go to the
 *   phone with it. Each can also be copied to an account calendar ("copyTo"): Hollo adds, moves and
 *   cancels the copy with it, and remembers the copy's id.
 * - Account calendars (this computer's calendar app, Google, Microsoft 365) are read when shown and
 *   written through their own connectors, under Settings → Permissions.
 * - App calendars come from extensions (Family hub…). Holidays are worked out by engine/holidays.ts.
 *
 * Pure (no Electron, no I/O): tested by scripts/test-calendar.cjs. The reading and writing of
 * accounts is in engine/calendarSources.ts.
 */
import type { HolidayPrefs } from './holidays';
import { guessPrefs } from './holidays';

export type CalendarKind = 'hollo' | 'account' | 'app' | 'holidays';

export interface CalendarDef {
  /** "mine", "acct:computer", "acct:google", "acct:m365", "app:<plugin id>" */
  id: string;
  name: string;
  /** #rrggbb */
  color: string;
  kind: CalendarKind;
  /** Shown in the Calendar, Today and chat (a hidden one is still kept) */
  shown: boolean;
  /** Hollo calendars: the account calendar each event is also put in ("acct:google"…) */
  copyTo?: string;
}

export interface EventCopy { to: string; id: string }

export interface HolloEvent {
  id: string;
  calendarId: string;
  title: string;
  /** ms since epoch; an all-day event runs from local midnight to the next one */
  start: number;
  end: number;
  allDay: boolean;
  location?: string;
  notes?: string;
  /** Where Hollo copied it (copyTo), with the id the account knows it by */
  copies?: EventCopy[];
  created: number;
  updated: number;
}

export interface CalendarState {
  calendars: CalendarDef[];
  events: HolloEvent[];
  /** The traditions you follow (Calendar → Holidays, setup) */
  holidays: HolidayPrefs;
  /** Holiday notes in chat: a day before, and on the day */
  holidayNotes?: { dayBefore: boolean; onDay: boolean };
  /** Where new events go when nothing is said ("mine" unless you choose) */
  defaultCalendar?: string;
  /** Setup asked about holidays (so it doesn't guess again) */
  holidaysChosen?: boolean;
  /** You picked where My calendar is copied (until then Hollo picks the first account that takes new events) */
  copyChosen?: boolean;
}

/** One entry the Calendar shows: a Hollo event, an account event or a holiday, all alike */
export interface CalendarEntry {
  id: string;
  calendarId: string;
  title: string;
  /** Local "YYYY-MM-DD" and "HH:mm" (no time when all day) */
  date: string;
  time?: string;
  /** Last day for an event over several days */
  endDate?: string;
  endTime?: string;
  allDay: boolean;
  location?: string;
  /** Hollo can change it here (Hollo events; account events when writing is allowed) */
  editable: boolean;
  /** Names of the accounts it was copied to */
  copiedTo?: string[];
}

export const MINE = 'mine';
export const HOLIDAYS = 'holidays';
const HOLIDAYS_CAL: CalendarDef = { id: HOLIDAYS, name: 'Holidays', color: '#b5762a', kind: 'holidays', shown: true };
export const ACCOUNT_SOURCES: Record<string, { name: string; color: string }> = {
  'acct:computer': { name: 'This computer’s calendar', color: '#8a8f99' },
  'acct:google': { name: 'Google Calendar', color: '#4a7fe0' },
  'acct:m365': { name: 'Microsoft 365', color: '#2b8c8c' },
};
const PALETTE = ['#e2582a', '#7a4ae0', '#2f8a5b', '#c8102e', '#b5762a', '#d0637a', '#3f6fc4', '#1f8a80'];

export function defaultCalendarState(language = 'en', country?: string): CalendarState {
  return {
    calendars: [{ id: MINE, name: 'My calendar', color: '#e2582a', kind: 'hollo', shown: true }, { ...HOLIDAYS_CAL }],
    events: [],
    holidays: guessPrefs(language, country),
    holidayNotes: { dayBefore: true, onDay: true },
    defaultCalendar: MINE,
  };
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const COLOR = /^#[0-9a-f]{6}$/i;

/** Makes saved or sent calendar data safe to keep (drops anything malformed) */
export function cleanCalendarState(raw: unknown, language = 'en', country?: string): CalendarState {
  const base = defaultCalendarState(language, country);
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Partial<CalendarState>;
  const calendars: CalendarDef[] = [];
  for (const c of Array.isArray(r.calendars) ? r.calendars : []) {
    const id = str(c?.id, 80);
    if (!id || calendars.some((x) => x.id === id)) continue;
    const kind: CalendarKind = id === HOLIDAYS ? 'holidays' : id.startsWith('acct:') ? 'account' : id.startsWith('app:') ? 'app' : 'hollo';
    calendars.push({ id, name: str(c.name, 60) || 'Calendar', color: COLOR.test(String(c.color)) ? String(c.color) : PALETTE[calendars.length % PALETTE.length], kind, shown: c.shown !== false, ...(kind === 'hollo' && str(c.copyTo, 40) ? { copyTo: str(c.copyTo, 40) } : {}) });
  }
  if (!calendars.some((c) => c.id === MINE)) calendars.unshift(base.calendars[0]);
  if (!calendars.some((c) => c.id === HOLIDAYS)) calendars.push({ ...HOLIDAYS_CAL });
  const events: HolloEvent[] = [];
  for (const e of Array.isArray(r.events) ? r.events : []) {
    const title = str(e?.title, 200);
    const start = Number(e?.start), end = Number(e?.end);
    if (!title || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    events.push({
      id: str(e.id, 60) || `ev-${start.toString(36)}`, calendarId: calendars.some((c) => c.id === e.calendarId && c.kind === 'hollo') ? e.calendarId : MINE,
      title, start, end, allDay: Boolean(e.allDay),
      ...(str(e.location, 200) ? { location: str(e.location, 200) } : {}),
      ...(typeof e.notes === 'string' && e.notes.trim() ? { notes: e.notes.trim().slice(0, 2000) } : {}),
      ...(Array.isArray(e.copies) ? { copies: e.copies.filter((c) => c && str(c.to, 40) && str(c.id, 400)).map((c) => ({ to: str(c.to, 40), id: str(c.id, 400) })) } : {}),
      created: Number(e.created) || start, updated: Number(e.updated) || Number(e.created) || start,
    });
  }
  const holidays: HolidayPrefs = r.holidays && typeof r.holidays === 'object' && r.holidays.traditions && typeof r.holidays.traditions === 'object'
    ? { traditions: Object.fromEntries(Object.entries(r.holidays.traditions).filter(([, v]) => v && typeof v === 'object').map(([k, v]) => [k, { on: Boolean(v!.on), ...(str(v!.variant, 20) ? { variant: str(v!.variant, 20) } : {}), ...(v!.level === 'all' ? { level: 'all' as const } : {}) }])), ...(str(r.holidays.country, 2) ? { country: str(r.holidays.country, 2).toUpperCase() } : {}) }
    : base.holidays;
  return {
    calendars, events, holidays,
    holidayNotes: { dayBefore: r.holidayNotes?.dayBefore !== false, onDay: r.holidayNotes?.onDay !== false },
    defaultCalendar: calendars.some((c) => c.id === r.defaultCalendar && c.kind === 'hollo') ? r.defaultCalendar : MINE,
    ...(r.holidaysChosen ? { holidaysChosen: true } : {}),
    ...(r.copyChosen ? { copyChosen: true } : {}),
  };
}

/** Language and country to guess holidays from, before you choose: the computer's own settings */
export function homeGuess(locale: string, timeZone: string, writesHebrew: boolean): { language: string; country?: string } {
  const region = /^[a-z]{2,3}[-_]([A-Z]{2})\b/.exec(locale)?.[1];
  const israelTz = /^Asia\/(Jerusalem|Tel_Aviv)$/.test(timeZone);
  const country = israelTz ? 'IL' : region;
  return { language: writesHebrew || /^(he|iw)\b/i.test(locale) ? 'he' : locale.slice(0, 2).toLowerCase() || 'en', ...(country ? { country } : {}) };
}

/** The account calendars connected right now get an entry (hidden ones stay as you left them) */
export function withAccountCalendars(cal: CalendarState, connected: string[], apps: Array<{ id: string; name: string }> = []): CalendarState {
  const calendars = [...cal.calendars];
  for (const id of connected) {
    if (!ACCOUNT_SOURCES[id] || calendars.some((c) => c.id === id)) continue;
    calendars.push({ id, name: ACCOUNT_SOURCES[id].name, color: ACCOUNT_SOURCES[id].color, kind: 'account', shown: true });
  }
  for (const a of apps) {
    const id = `app:${a.id}`;
    if (!calendars.some((c) => c.id === id)) calendars.push({ id, name: a.name, color: PALETTE[(calendars.length + 1) % PALETTE.length], kind: 'app', shown: true });
  }
  return { ...cal, calendars };
}

/** The calendar a name means: "Google", "my calendar", "work", or an id */
export function calendarByName(cal: CalendarState, name: string | undefined): CalendarDef | undefined {
  const q = (name || '').trim().toLowerCase();
  if (!q) return undefined;
  const alias: Record<string, string> = { google: 'acct:google', gmail: 'acct:google', outlook: 'acct:m365', 'microsoft': 'acct:m365', 'office 365': 'acct:m365', apple: 'acct:computer', icloud: 'acct:computer', mac: 'acct:computer', 'גוגל': 'acct:google', 'היומן שלי': MINE, 'שלי': MINE, 'mine': MINE, 'my calendar': MINE, hollo: MINE };
  const byAlias = Object.entries(alias).find(([k]) => q === k || q.includes(k));
  return cal.calendars.find((c) => c.id === q) || cal.calendars.find((c) => c.name.toLowerCase() === q)
    || (byAlias ? cal.calendars.find((c) => c.id === byAlias[1]) : undefined)
    || cal.calendars.find((c) => c.name.toLowerCase().includes(q) || q.includes(c.name.toLowerCase()));
}

const pad = (n: number) => String(n).padStart(2, '0');
/** Local date and time of a moment */
export const localDate = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const localTime = (t: number) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

export function newEventId(now = Date.now()): string {
  return `ev-${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Hollo events that touch from..to (ms), as entries */
export function holloEntries(cal: CalendarState, from: number, to: number, accountName: (id: string) => string = (id) => ACCOUNT_SOURCES[id]?.name || id): CalendarEntry[] {
  const shown = new Set(cal.calendars.filter((c) => c.shown && c.kind === 'hollo').map((c) => c.id));
  return cal.events
    .filter((e) => shown.has(e.calendarId) && e.end > from && e.start < to)
    .sort((a, b) => a.start - b.start)
    .map((e) => {
      const lastMoment = e.allDay ? e.end - 1 : e.end;
      const endDate = localDate(lastMoment);
      return {
        id: e.id, calendarId: e.calendarId, title: e.title, date: localDate(e.start), allDay: e.allDay,
        ...(e.allDay ? {} : { time: localTime(e.start), endTime: localTime(e.end) }),
        ...(endDate !== localDate(e.start) ? { endDate } : {}),
        ...(e.location ? { location: e.location } : {}),
        editable: true,
        ...(e.copies?.length ? { copiedTo: e.copies.map((c) => accountName(c.to)) } : {}),
      };
    });
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/**
 * All entries together, best first: the same event seen twice (Google directly and Google inside
 * Apple Calendar, or a Hollo event and its own copy) is shown once, the Hollo one when there is one.
 */
export function mergeEntries(lists: CalendarEntry[][]): CalendarEntry[] {
  const seen = new Map<string, CalendarEntry>();
  for (const e of lists.flat()) {
    const key = `${e.date}|${e.time || ''}|${norm(e.title)}`;
    const had = seen.get(key);
    if (!had || (had.calendarId.startsWith('acct:') && !e.calendarId.startsWith('acct:'))) seen.set(key, e);
  }
  return [...seen.values()].sort((a, b) => `${a.date} ${a.allDay ? '00:00' : a.time}`.localeCompare(`${b.date} ${b.allDay ? '00:00' : b.time}`));
}

/** Hollo events a request means: by id, else by words of the title (and a day, if given) */
export function findHolloEvents(cal: CalendarState, query: string, day?: string, now = Date.now()): HolloEvent[] {
  const byId = cal.events.find((e) => e.id === query);
  if (byId) return [byId];
  const words = norm(query).split(' ').filter((w) => w.length > 1);
  if (!words.length) return [];
  return cal.events
    .filter((e) => (!day || localDate(e.start) === day) && e.end > now - 86_400_000)
    .map((e) => ({ e, hits: words.filter((w) => norm(e.title).includes(w)).length }))
    .filter((x) => x.hits > 0)
    .sort((a, b) => b.hits - a.hits || a.e.start - b.e.start)
    .map((x) => x.e);
}

/** A short line for chat: "Dinner with Dana · Tue 15 Dec, 20:00–22:00 · My calendar" */
export function eventLine(e: { title: string; start: number; end: number; allDay: boolean }, calendarName?: string, he = false): string {
  const d = new Date(e.start);
  const day = d.toLocaleDateString(he ? 'he-IL' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  const when = e.allDay ? day : `${day}, ${localTime(e.start)}–${localTime(e.end)}`;
  return [e.title, when, calendarName].filter(Boolean).join(' · ');
}
