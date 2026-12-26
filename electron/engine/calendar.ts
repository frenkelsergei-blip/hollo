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
  /** A Hollo calendar an app keeps up to date (its plugin id): you show, hide or copy it; the app changes its events */
  owner?: string;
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
  /** In an app's calendar: the app's own id for it (a game id), so a later update finds it */
  ext?: string;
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
  /** Whom it is for, from a family calendar ("Noa"); none when it is everyone's */
  who?: string;
  /** Hollo can change it here (Hollo events; account events when writing is allowed) */
  editable: boolean;
  /** Names of the accounts it was copied to */
  copiedTo?: string[];
  /** Other calendars that also had this exact/overlapping event (deduplicated into one entry) */
  alsoIn?: string[];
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
    calendars.push({ id, name: str(c.name, 60) || 'Calendar', color: COLOR.test(String(c.color)) ? String(c.color) : PALETTE[calendars.length % PALETTE.length], kind, shown: c.shown !== false, ...(kind === 'hollo' && str(c.copyTo, 40) ? { copyTo: str(c.copyTo, 40) } : {}), ...(kind === 'hollo' && str(c.owner, 60) ? { owner: str(c.owner, 60) } : {}) });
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
      ...(str(e.ext, 120) ? { ext: str(e.ext, 120) } : {}),
      created: Number(e.created) || start, updated: Number(e.updated) || Number(e.created) || start,
    });
  }
  const holidays: HolidayPrefs = r.holidays && typeof r.holidays === 'object' && r.holidays.traditions && typeof r.holidays.traditions === 'object'
    ? { traditions: Object.fromEntries(Object.entries(r.holidays.traditions).filter(([, v]) => v && typeof v === 'object').map(([k, v]) => [k, { on: Boolean(v!.on), ...(str(v!.variant, 20) ? { variant: str(v!.variant, 20) } : {}), ...(v!.level === 'all' ? { level: 'all' as const } : {}) }])), ...(str(r.holidays.country, 2) ? { country: str(r.holidays.country, 2).toUpperCase() } : {}) }
    : base.holidays;
  return {
    calendars, events, holidays,
    holidayNotes: { dayBefore: r.holidayNotes?.dayBefore !== false, onDay: r.holidayNotes?.onDay !== false },
    defaultCalendar: calendars.some((c) => c.id === r.defaultCalendar && c.kind === 'hollo' && !c.owner) ? r.defaultCalendar : MINE,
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
  const owned = new Set(cal.calendars.filter((c) => c.owner).map((c) => c.id));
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
        editable: !owned.has(e.calendarId),
        ...(e.copies?.length ? { copiedTo: e.copies.map((c) => accountName(c.to)) } : {}),
      };
    });
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const isRedundantHolidayEntry = (e: CalendarEntry, holidays: Array<{ date: string; days: number; name: { en: string; he: string } }>): boolean => {
  if (!e.allDay || e.editable) return false;
  const nt = norm(e.title);
  if (!nt) return false;
  return holidays.some((h) => {
    const start = h.date;
    // Only suppress all-day external duplicates on days covered by the active built-in holiday
    const d0 = new Date(`${start}T12:00:00`);
    d0.setDate(d0.getDate() + Math.max(0, h.days - 1));
    const end = `${d0.getFullYear()}-${pad(d0.getMonth() + 1)}-${pad(d0.getDate())}`;
    if (e.date < start || e.date > end) return false;
    const en = norm(h.name.en);
    const he = norm(h.name.he);
    return (en && (nt === en || nt.startsWith(`${en} `))) || (he && (nt === he || nt.startsWith(`${he} `)));
  });
};
/**
 * All entries together, best first: the same event seen twice (Google directly and Google inside
 * Apple Calendar, a Hollo event and its own copy, or overlapping candle-lighting / holiday duplicates)
 * is shown once, recording the other calendars in `alsoIn`.
 */
export function mergeEntries(
  lists: CalendarEntry[][],
  opts?: { calendarNames?: Record<string, string>; holidays?: Array<{ date: string; days: number; name: { en: string; he: string } }> },
): CalendarEntry[] {
  const calName = (id: string) => opts?.calendarNames?.[id] || ACCOUNT_SOURCES[id]?.name || '';
  const holidays = opts?.holidays || [];
  const merged: CalendarEntry[] = [];
  const byExact = new Map<string, number>();

  for (const raw of lists.flat()) {
    if (holidays.length && isRedundantHolidayEntry(raw, holidays)) continue;
    const nt = norm(raw.title);
    const timeKey = raw.allDay ? '' : (raw.time || '');
    const exactKey = `${raw.date}|${timeKey}|${nt}`;

    let idx = byExact.get(exactKey);
    // Also collapse same-day + same-minute substring duplicates (e.g. "Candle lighting" vs "Hanukkah candle lighting" at 16:13)
    if (idx === undefined && !raw.allDay && timeKey) {
      const hit = merged.findIndex((m) => {
        if (m.date !== raw.date || m.allDay || (m.time || '') !== timeKey) return false;
        const mn = norm(m.title);
        return Boolean(mn && nt && (mn.includes(nt) || nt.includes(mn)));
      });
      if (hit >= 0) idx = hit;
    }

    if (idx === undefined) {
      byExact.set(exactKey, merged.length);
      merged.push({ ...raw });
      continue;
    }

    const had = merged[idx];
    const preferNew = (had.calendarId.startsWith('acct:') && !raw.calendarId.startsWith('acct:'))
      || (had.calendarId === raw.calendarId && raw.title.length > had.title.length);
    const winner = preferNew ? { ...raw } : { ...had };
    const loser = preferNew ? had : raw;

    if (winner.calendarId !== loser.calendarId) {
      const extraName = calName(loser.calendarId);
      const existing = new Set([...(winner.copiedTo || []), ...(winner.alsoIn || []), ...(loser.alsoIn || [])]);
      if (extraName && extraName !== calName(winner.calendarId) && !existing.has(extraName)) {
        winner.alsoIn = [...(winner.alsoIn || []), extraName];
      }
    }
    if (!winner.location && loser.location) winner.location = loser.location;
    if (!winner.endTime && loser.endTime) winner.endTime = loser.endTime;
    merged[idx] = winner;
    byExact.set(exactKey, idx);
  }
  return merged.sort((a, b) => `${a.date} ${a.allDay ? '00:00' : a.time}`.localeCompare(`${b.date} ${b.allDay ? '00:00' : b.time}`));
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

// ---------- Calendars apps keep (plugin capability "calendar") ----------

export const MAX_APP_EVENTS = 400;
export const MAX_APP_CALENDARS = 5;

export interface AppEventInput { ext: string; title: string; start: number; end: number; allDay: boolean; location?: string; notes?: string }

/**
 * The events an app sends for its calendar, checked: each needs its own id (to find it again), a
 * title and a start ("2026-12-12T03:00:00Z", a local "2026-12-12 19:30", a day "2026-12-12", or ms).
 * No end: an hour (two for a game-length "durationMinutes" the app gives). At most 400.
 */
export function readAppEvents(raw: unknown): { events: AppEventInput[] } | { error: string } {
  if (!Array.isArray(raw)) return { error: 'events must be a list.' };
  if (raw.length > MAX_APP_EVENTS) return { error: `At most ${MAX_APP_EVENTS} events in one calendar.` };
  const out: AppEventInput[] = [];
  const seen = new Set<string>();
  const when = (v: unknown): { t: number; day: boolean } | null => {
    if (typeof v === 'number' && Number.isFinite(v)) return { t: v, day: false };
    const x = String(v ?? '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(x)) return { t: new Date(`${x}T00:00:00`).getTime(), day: true };
    const local = /^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}):(\d{2})$/.exec(x);
    const t = local ? new Date(`${local[1]}T${local[2].padStart(2, '0')}:${local[3]}:00`).getTime() : Date.parse(x);
    return Number.isNaN(t) ? null : { t, day: false };
  };
  for (const [i, e] of raw.entries()) {
    if (!e || typeof e !== 'object') return { error: `Event ${i + 1} is not an object.` };
    const r = e as Record<string, unknown>;
    const ext = str(r.id ?? r.ext, 120);
    const title = str(r.title, 200);
    const s = when(r.start);
    if (!ext || !title || !s) return { error: `Event ${i + 1} needs an id, a title and a start.` };
    if (seen.has(ext)) continue;
    seen.add(ext);
    const allDay = r.allDay === true || s.day;
    const endGiven = r.end !== undefined ? when(r.end) : null;
    const mins = Number(r.durationMinutes) > 0 ? Math.min(Number(r.durationMinutes), 7 * 24 * 60) : 60;
    let end = allDay ? (endGiven ? endGiven.t + (endGiven.day ? 86_400_000 : 0) : s.t + 86_400_000) : endGiven ? endGiven.t : s.t + mins * 60_000;
    if (!(end > s.t)) end = s.t + (allDay ? 86_400_000 : 3_600_000);
    out.push({ ext, title, start: s.t, end, allDay, ...(str(r.location, 200) ? { location: str(r.location, 200) } : {}), ...(typeof r.notes === 'string' && r.notes.trim() ? { notes: r.notes.trim().slice(0, 2000) } : {}) });
  }
  return { events: out };
}

/** An app's calendar id from its plugin id and the calendar's name ("my-teams" + "Blazers games") */
export function appCalendarId(pluginId: string, name: string): string {
  const slug = name.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'events';
  return `own:${pluginId}:${slug}`;
}

/**
 * Puts an app's events in its calendar (made if new): new ones are added, changed ones updated,
 * ones it no longer sends removed. Returns the calendar and what changed, for the copies.
 */
export function applyAppEvents(cal: CalendarState, owner: string, name: string, events: AppEventInput[], now = Date.now(), color?: string):
  { cal: CalendarState; calendarId: string; added: HolloEvent[]; changed: Array<[HolloEvent, HolloEvent]>; removed: HolloEvent[] } | { error: string } {
  const id = appCalendarId(owner, name);
  let calendars = cal.calendars;
  if (!calendars.some((c) => c.id === id)) {
    if (calendars.filter((c) => c.owner === owner).length >= MAX_APP_CALENDARS) return { error: `An app can keep at most ${MAX_APP_CALENDARS} calendars.` };
    calendars = [...calendars, { id, name: str(name, 60) || 'Events', color: color && COLOR.test(color) ? color : PALETTE[calendars.length % PALETTE.length], kind: 'hollo', shown: true, owner }];
  }
  const before = new Map(cal.events.filter((e) => e.calendarId === id && e.ext).map((e) => [e.ext!, e]));
  const added: HolloEvent[] = [], changed: Array<[HolloEvent, HolloEvent]> = [], kept: HolloEvent[] = [];
  for (const [i, e] of events.entries()) {
    const had = before.get(e.ext);
    if (!had) {
      const ev: HolloEvent = { id: `ev-${now.toString(36)}${i.toString(36)}${Math.random().toString(36).slice(2, 5)}`, calendarId: id, ext: e.ext, title: e.title, start: e.start, end: e.end, allDay: e.allDay, ...(e.location ? { location: e.location } : {}), ...(e.notes ? { notes: e.notes } : {}), created: now, updated: now };
      added.push(ev);
      continue;
    }
    before.delete(e.ext);
    const same = had.title === e.title && had.start === e.start && had.end === e.end && had.allDay === e.allDay && (had.location || '') === (e.location || '') && (had.notes || '') === (e.notes || '');
    if (same) { kept.push(had); continue; }
    const next: HolloEvent = { ...had, title: e.title, start: e.start, end: e.end, allDay: e.allDay, location: e.location, notes: e.notes, updated: now };
    changed.push([had, next]);
  }
  const removed = [...before.values()];
  const others = cal.events.filter((e) => e.calendarId !== id || !e.ext);
  return { cal: { ...cal, calendars, events: [...others, ...kept, ...changed.map(([, n]) => n), ...added] }, calendarId: id, added, changed, removed };
}
