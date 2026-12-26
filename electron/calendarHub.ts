import { getStore } from './store';
import { extensions } from './extensions';
import { sourceAllows, permissionMode } from './engine/capabilities';
import {
  ACCOUNT_SOURCES, CalendarDef, CalendarEntry, CalendarState, HOLIDAYS, HolloEvent, MINE,
  appCalendarId, applyAppEvents, cleanCalendarState, homeGuess, holloEntries, readAppEvents, localDate, localTime, mergeEntries, newEventId, withAccountCalendars,
} from './engine/calendar';
import { Holiday, holidayLine, holidaysBetween } from './engine/holidays';
import type { HolloAppState } from './types';

/**
 * The Hollo calendar in the app: your own events (kept here, copied to an account when you choose),
 * the accounts and apps that are connected (read when shown), and holidays (worked out on the computer).
 * Pure parts are in engine/calendar.ts and engine/holidays.ts.
 */

let broadcaster: () => void = () => undefined;
export function setCalendarBroadcaster(fn: () => void): void {
  broadcaster = fn;
}

/** Accounts whose calendar Hollo can read right now */
export function connectedAccounts(state: HolloAppState): string[] {
  const caps = state.capabilities;
  if (permissionMode(caps, 'calendar.read') === 'never') return [];
  const out: string[] = [];
  const mac = state.connectorEnabled?.mac_system !== false ? state.connectorConfigs?.mac_system : undefined;
  if ((process.platform === 'darwin' || process.platform === 'win32') && mac?.calendarInToday && mac.allowAppleScript !== false
    && sourceAllows(caps, 'calendar', ['apple_calendar', 'outlook_app'])) out.push('acct:computer');
  const g = state.connectorConfigs?.google_workspace || {};
  if (state.connectorEnabled?.google_workspace && (String(g.calendarIcsUrl || '').trim() || g.refreshToken) && sourceAllows(caps, 'calendar', ['google'])) out.push('acct:google');
  const m = state.connectorConfigs?.microsoft365 || {};
  if (state.connectorEnabled?.microsoft365 !== false && String(m.refreshToken || '').trim() && sourceAllows(caps, 'calendar', ['m365'])) out.push('acct:m365');
  return out;
}

/** Accounts Hollo can put new events in (Google needs sign-in, a calendar link is read-only) */
export function writableAccounts(state: HolloAppState): string[] {
  if (permissionMode(state.capabilities, 'calendar.write') === 'never') return [];
  return connectedAccounts(state).filter((id) => id !== 'acct:google' || Boolean(state.connectorConfigs?.google_workspace?.refreshToken));
}

function appCalendars(): Array<{ id: string; name: string }> {
  return extensions().filter((x) => x.myDay).map((x) => ({ id: x.id, name: x.plugins?.[0]?.name || x.id }));
}

function firstGuess(): { language: string; country?: string } {
  let he = false;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    he = (require('./engine/recommendations') as typeof import('./engine/recommendations')).userWritesHebrew();
  } catch { /* no chats yet */ }
  const o = Intl.DateTimeFormat().resolvedOptions();
  return homeGuess(o.locale || 'en', o.timeZone || '', he);
}

/** The calendar as saved, with today's accounts and apps added, and My calendar's copy picked until you pick */
export function calendarNow(state = getStore().getState()): CalendarState {
  const guess = state.calendar ? { language: 'en' } : firstGuess();
  const cal = withAccountCalendars(cleanCalendarState(state.calendar, guess.language, guess.country), connectedAccounts(state), appCalendars());
  if (!cal.copyChosen) {
    const first = writableAccounts(state)[0];
    cal.calendars = cal.calendars.map((c) => {
      if (c.id !== MINE) return c;
      const { copyTo: _old, ...rest } = c;
      return first ? { ...rest, copyTo: first } : rest;
    });
  }
  return cal;
}

function save(cal: CalendarState): CalendarState {
  getStore().updateState((d) => {
    d.calendar = cal;
  });
  broadcaster();
  return cal;
}

// ---------- Reading ----------

const accountCache = new Map<string, { at: number; entries: CalendarEntry[] }>();
const pad = (n: number) => String(n).padStart(2, '0');

function toEntry(calendarId: string, e: { id?: string; title: string; start: string; end?: string; allDay?: boolean; location?: string }, i: number): CalendarEntry | null {
  const s = new Date(e.start);
  if (Number.isNaN(s.getTime())) return null;
  const end = e.end ? new Date(e.end) : null;
  const allDay = Boolean(e.allDay);
  const endMs = end && !Number.isNaN(end.getTime()) ? end.getTime() : null;
  const last = endMs !== null ? new Date(allDay ? endMs - 1 : endMs) : null;
  const date = localDate(s.getTime());
  // A timed event ending right at midnight (00:00) belongs only to the day it started on
  const endDate = endMs !== null ? localDate(endMs > s.getTime() ? endMs - 1 : endMs) : date;
  return {
    id: `${calendarId}:${e.id || `${s.getTime()}-${i}`}`, calendarId, title: e.title || 'Untitled', date, allDay, editable: false,
    ...(allDay ? {} : { time: localTime(s.getTime()), ...(last ? { endTime: localTime(last.getTime()) } : {}) }),
    ...(endDate > date ? { endDate } : {}),
    ...(e.location ? { location: e.location } : {}),
  };
}

async function readAccount(state: HolloAppState, id: string, from: number, to: number, refresh: boolean): Promise<CalendarEntry[]> {
  const key = `${id}|${from}|${to}`;
  const hit = accountCache.get(key);
  if (!refresh && hit && Date.now() - hit.at < 10 * 60_000) return hit.entries;
  let raw: Array<{ id?: string; title: string; start: string; end?: string; allDay?: boolean; location?: string }> | null = null;
  if (id === 'acct:computer') {
    const { computerCalendarBetween } = await import('./connectors/builtin/macSystem');
    raw = await computerCalendarBetween(state.connectorConfigs?.mac_system, new Date(from), new Date(to), refresh);
  } else if (id === 'acct:google') {
    const { googleEventsBetween } = await import('./connectors/builtin/googleWorkspace');
    raw = await googleEventsBetween(state.connectorConfigs?.google_workspace || {}, from, to);
  } else if (id === 'acct:m365') {
    const { m365EventsBetween } = await import('./connectors/builtin/microsoft365');
    raw = await m365EventsBetween(from, to);
  }
  const entries = (raw || []).map((e, i) => toEntry(id, e, i)).filter((e): e is CalendarEntry => Boolean(e));
  if (accountCache.size > 40) accountCache.clear();
  accountCache.set(key, { at: Date.now(), entries });
  return entries;
}

async function readApp(state: HolloAppState, appId: string, fromIso: string, toIso: string, refresh: boolean): Promise<CalendarEntry[]> {
  const x = extensions().find((e) => e.id === appId);
  // The whole calendar for the days asked, when the app can give it; else its own week ahead
  const events = x?.calendarEvents
    ? await x.calendarEvents(state, fromIso, toIso, refresh)
    : ((x?.myDay ? await x.myDay(state, refresh).catch(() => null) : null)?.events || []);
  return events.filter((e): e is typeof e & { date: string } => Boolean(e.date)).map((e, i) => {
    const t = String(e.time || '').trim();
    const isTimed = /^\d{1,2}:\d{2}/.test(t);
    return {
      id: `app:${appId}:${e.date}-${i}`,
      calendarId: `app:${appId}`,
      title: e.title,
      date: e.date,
      allDay: !isTimed,
      editable: false,
      ...(isTimed ? { time: t } : {}),
      ...(e.who ? { who: e.who } : {}),
    };
  });
}

/** Apps that only know their coming week (no calendarEvents): the Calendar says so */
function weekOnlyApps(state: HolloAppState): boolean {
  return calendarNow(state).calendars.some((c) => c.kind === 'app' && c.shown && !extensions().find((e) => e.id === c.id.slice(4))?.calendarEvents);
}

export interface CalendarView {
  calendar: CalendarState;
  entries: CalendarEntry[];
  holidays: Holiday[];
  /** Accounts that could not be read just now, with why */
  problems: Record<string, string>;
  /** Accounts that take new events (for "Also copy to") */
  writable: string[];
  /** Apps calendars only know their next week */
  appDays?: number;
}

/** Everything shown between two days (YYYY-MM-DD, inclusive) */
export async function calendarView(fromIso: string, toIso: string, refresh = false): Promise<CalendarView> {
  const state = getStore().getState();
  const cal = calendarNow(state);
  const from = new Date(`${fromIso}T00:00:00`).getTime();
  const to = new Date(`${toIso}T00:00:00`).getTime() + 86_400_000;
  const problems: Record<string, string> = {};
  const lists = await Promise.all(cal.calendars.filter((c) => c.shown).map(async (c): Promise<CalendarEntry[]> => {
    try {
      if (c.kind === 'account') return await readAccount(state, c.id, from, to, refresh);
      if (c.kind === 'app') return (await readApp(state, c.id.slice(4), fromIso, toIso, refresh)).filter((e) => e.date >= fromIso && e.date <= toIso);
    } catch (err) {
      problems[c.id] = err instanceof Error ? err.message.slice(0, 200) : String(err);
    }
    return [];
  }));
  const holidaysOn = cal.calendars.find((c) => c.id === HOLIDAYS)?.shown !== false;
  const holidays = holidaysOn ? holidaysBetween(fromIso, toIso, cal.holidays) : [];
  const calendarNames = Object.fromEntries(cal.calendars.map((c) => [c.id, c.name]));
  return {
    calendar: cal,
    entries: mergeEntries([holloEntries(cal, from, to, (id) => ACCOUNT_SOURCES[id]?.name || id), ...lists], { calendarNames, holidays }),
    holidays,
    problems,
    writable: writableAccounts(state),
    appDays: weekOnlyApps(state) ? 7 : 0,
  };
}

// ---------- Writing (your own events, and their copies) ----------

export interface EventInput {
  title: string;
  /** Local "YYYY-MM-DD HH:mm", or "YYYY-MM-DD" for all day */
  start: string;
  end?: string;
  durationMinutes?: number;
  allDay?: boolean;
  location?: string;
  notes?: string;
  calendarId?: string;
}

/** Reads local times ("2026-12-10 14:00", "2026-12-10", "14:00" on a given day) */
function readWhen(input: EventInput, base?: HolloEvent): { start: number; end: number; allDay: boolean } | { error: string } {
  const he = /[֐-׿]/.test(input.title || '');
  const startRaw = String(input.start || '').trim();
  const dayOnly = /^\d{4}-\d{2}-\d{2}$/.test(startRaw);
  const allDay = input.allDay ?? (startRaw ? dayOnly : base?.allDay ?? false);
  const at = (raw: string, day?: string): number | null => {
    const m = raw.match(/^(?:(\d{4}-\d{2}-\d{2})[ T])?(\d{1,2}):(\d{2})$/);
    if (m) {
      const d = m[1] || day;
      if (!d) return null;
      const t = new Date(`${d}T${pad(Number(m[2]))}:${m[3]}:00`).getTime();
      return Number.isNaN(t) ? null : t;
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return new Date(`${raw}T00:00:00`).getTime();
    const t = Date.parse(raw);
    return Number.isNaN(t) ? null : t;
  };
  const baseDay = base ? localDate(base.start) : undefined;
  if (allDay) {
    const day = startRaw ? startRaw.slice(0, 10) : baseDay;
    if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return { error: he ? 'באיזה יום? (YYYY-MM-DD)' : 'Which day? ("YYYY-MM-DD")' };
    const lastRaw = String(input.end || '').trim().slice(0, 10);
    const last = /^\d{4}-\d{2}-\d{2}$/.test(lastRaw) && lastRaw >= day ? lastRaw : base && !startRaw ? localDate(base.end - 1) : day;
    const start = new Date(`${day}T00:00:00`).getTime();
    const end = new Date(`${last}T00:00:00`); end.setDate(end.getDate() + 1);
    return { start, end: end.getTime(), allDay: true };
  }
  const start = startRaw ? at(startRaw, baseDay) : base?.start ?? null;
  if (start === null) return { error: he ? 'מתי? (YYYY-MM-DD HH:mm)' : 'When? ("YYYY-MM-DD HH:mm", local time)' };
  const keep = base && !base.allDay ? base.end - base.start : 60 * 60_000;
  const end = input.end ? at(String(input.end).trim(), localDate(start)) : input.durationMinutes && input.durationMinutes > 0 ? start + input.durationMinutes * 60_000 : start + keep;
  if (end === null || end <= start) return { error: he ? 'שעת הסיום צריכה להיות אחרי ההתחלה.' : 'The end must be after the start.' };
  return { start, end, allDay: false };
}

/** Runs an account's own action (loaded on use: the connectors list includes the calendar itself) */
async function executeConnectorAction(connector: string, action: string, params: Record<string, unknown>) {
  const { executeConnectorAction: run } = await import('./connectors/registry');
  return run(connector, action, params);
}

const CONNECTOR: Record<string, string> = { 'acct:computer': 'mac_system', 'acct:google': 'google_workspace', 'acct:m365': 'microsoft365' };
const localStamp = (t: number) => `${localDate(t)} ${localTime(t)}`;
function eventParams(e: HolloEvent): Record<string, unknown> {
  return {
    title: e.title,
    ...(e.allDay ? { start: localDate(e.start), end: localDate(e.end - 1), allDay: true } : { start: localStamp(e.start), end: localStamp(e.end) }),
    ...(e.location ? { location: e.location } : {}),
    ...(e.notes ? { notes: e.notes } : {}),
  };
}

/** Puts (or changes, or removes) the copy of a Hollo event in its account. Returns the copy, or why it failed. */
async function syncCopy(e: HolloEvent, to: string | undefined, before?: HolloEvent): Promise<{ copies: HolloEvent['copies']; problem?: string }> {
  const had = e.copies || [];
  const keep: NonNullable<HolloEvent['copies']> = [];
  let problem: string | undefined;
  // A copy in an account it no longer goes to is removed
  for (const c of had) {
    if (c.to === to) { keep.push(c); continue; }
    const r = await removeCopy(c, before || e).catch((err) => ({ ok: false, summary: String(err?.message || err) }));
    if (!r.ok) problem = r.summary;
  }
  if (!to || !CONNECTOR[to]) return { copies: keep.filter((c) => c.to === to), problem };
  const connector = CONNECTOR[to];
  const existing = keep.find((c) => c.to === to);
  try {
    if (!existing) {
      const r = await executeConnectorAction(connector, connector === 'google_workspace' ? 'create_event' : 'add_event', eventParams(e));
      if (!r.ok) return { copies: [], problem: r.summary || r.error };
      const id = typeof (r.data as { id?: unknown } | undefined)?.id === 'string' ? String((r.data as { id: string }).id) : e.title;
      return { copies: [{ to, id }], problem };
    }
    const b = before || e;
    if (connector === 'google_workspace') {
      const r = await executeConnectorAction(connector, 'update_event', { id: existing.id, ...eventParams(e) });
      return { copies: [existing], problem: r.ok ? problem : r.summary };
    }
    // The computer's calendar and Microsoft 365 find the event by its title and day
    const p = eventParams(e);
    const r = await executeConnectorAction(connector, 'move_event', { event: existing.id || b.title, on: localDate(b.start), newStart: p.start, newEnd: e.allDay ? undefined : p.end });
    accountCache.clear();
    return { copies: [existing], problem: r.ok ? problem : r.summary };
  } catch (err) {
    return { copies: existing ? [existing] : [], problem: err instanceof Error ? err.message : String(err) };
  }
}

async function removeCopy(c: { to: string; id: string }, e: HolloEvent) {
  const connector = CONNECTOR[c.to];
  if (!connector) return { ok: true, summary: '' };
  if (connector === 'google_workspace') return executeConnectorAction(connector, 'delete_event', { id: c.id });
  return executeConnectorAction(connector, 'cancel_event', { event: e.title, on: localDate(e.start) });
}

function copyTarget(cal: CalendarState, calendarId: string): string | undefined {
  return cal.calendars.find((c) => c.id === calendarId)?.copyTo;
}

export async function addEvent(input: EventInput): Promise<{ event: HolloEvent; problem?: string } | { error: string }> {
  const title = String(input.title || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!title) return { error: 'What is the event called?' };
  const when = readWhen({ ...input, title });
  if ('error' in when) return when;
  let cal = calendarNow();
  const target = cal.calendars.find((c) => c.id === (input.calendarId || cal.defaultCalendar || MINE) && c.kind === 'hollo') || cal.calendars.find((c) => c.id === MINE)!;
  const now = Date.now();
  const event: HolloEvent = {
    id: newEventId(now), calendarId: target.id, title, ...when,
    ...(input.location?.trim() ? { location: input.location.trim().slice(0, 200) } : {}),
    ...(input.notes?.trim() ? { notes: input.notes.trim().slice(0, 2000) } : {}),
    created: now, updated: now,
  };
  cal = save({ ...cal, events: [...cal.events, event] });
  const { copies, problem } = await syncCopy(event, copyTarget(cal, target.id));
  if (copies?.length) accountCache.clear();
  const done = { ...event, ...(copies?.length ? { copies } : {}) };
  save({ ...calendarNow(), events: calendarNow().events.map((x) => (x.id === event.id ? done : x)) });
  return { event: done, ...(problem ? { problem } : {}) };
}

/** Events in a calendar an app keeps are changed by the app */
function ownerName(cal: CalendarState, calendarId: string): string | null {
  const c = cal.calendars.find((x) => x.id === calendarId);
  return c?.owner ? `“${c.name}” is kept up to date by an app, so its events change there. You can hide the calendar or stop copying it.` : null;
}

export async function updateEvent(id: string, patch: Partial<EventInput>): Promise<{ event: HolloEvent; problem?: string } | { error: string }> {
  const cal = calendarNow();
  const before = cal.events.find((e) => e.id === id);
  if (!before) return { error: 'That event is not in your Hollo calendar.' };
  const keeper = ownerName(cal, before.calendarId);
  if (keeper) return { error: keeper };
  const title = patch.title !== undefined ? String(patch.title).replace(/\s+/g, ' ').trim().slice(0, 200) : before.title;
  if (!title) return { error: 'What is the event called?' };
  const timeChanged = patch.start !== undefined || patch.end !== undefined || patch.durationMinutes !== undefined || patch.allDay !== undefined;
  const when = timeChanged ? readWhen({ title, start: patch.start ?? '', end: patch.end, durationMinutes: patch.durationMinutes, allDay: patch.allDay }, before) : { start: before.start, end: before.end, allDay: before.allDay };
  if ('error' in when) return when;
  const calendarId = patch.calendarId && cal.calendars.some((c) => c.id === patch.calendarId && c.kind === 'hollo') ? patch.calendarId : before.calendarId;
  const next: HolloEvent = {
    ...before, title, ...when, calendarId, updated: Date.now(),
    location: patch.location !== undefined ? patch.location.trim().slice(0, 200) || undefined : before.location,
    notes: patch.notes !== undefined ? patch.notes.trim().slice(0, 2000) || undefined : before.notes,
  };
  const { copies, problem } = await syncCopy(next, copyTarget(cal, calendarId), before);
  accountCache.clear();
  const done = { ...next, copies: copies?.length ? copies : undefined };
  save({ ...calendarNow(), events: calendarNow().events.map((x) => (x.id === id ? done : x)) });
  return { event: done, ...(problem ? { problem } : {}) };
}

export async function deleteEvent(id: string): Promise<{ ok: true; problem?: string } | { error: string }> {
  const cal = calendarNow();
  const e = cal.events.find((x) => x.id === id);
  if (!e) return { error: 'That event is not in your Hollo calendar.' };
  const keeper = ownerName(cal, e.calendarId);
  if (keeper) return { error: keeper };
  let problem: string | undefined;
  for (const c of e.copies || []) {
    const r = await removeCopy(c, e).catch((err) => ({ ok: false, summary: String(err?.message || err) }));
    if (!r.ok) problem = r.summary;
  }
  if (e.copies?.length) accountCache.clear();
  save({ ...calendarNow(), events: calendarNow().events.filter((x) => x.id !== id) });
  return { ok: true, ...(problem ? { problem } : {}) };
}

/** Calendars, holiday choices and notes from the Calendar screen or setup */
export type CalendarSettingsPatch = Partial<Pick<CalendarState, 'calendars' | 'holidays' | 'holidayNotes' | 'defaultCalendar' | 'holidaysChosen'>> & { removeCalendar?: string };
export function updateCalendarSettings(patch: CalendarSettingsPatch): CalendarState {
  const cal = calendarNow();
  let calendars: CalendarDef[] = patch.calendars ? patch.calendars : cal.calendars;
  let events = cal.events;
  if (patch.removeCalendar && patch.removeCalendar !== MINE && patch.removeCalendar !== HOLIDAYS) {
    calendars = calendars.filter((c) => c.id !== patch.removeCalendar);
    events = events.filter((e) => e.calendarId !== patch.removeCalendar);
  }
  const mineBefore = cal.calendars.find((c) => c.id === MINE)?.copyTo;
  const mineAfter = calendars.find((c) => c.id === MINE)?.copyTo;
  const next = cleanCalendarState({
    ...cal, calendars, events,
    ...(patch.holidays ? { holidays: patch.holidays } : {}),
    ...(patch.holidayNotes ? { holidayNotes: patch.holidayNotes } : {}),
    ...(patch.defaultCalendar ? { defaultCalendar: patch.defaultCalendar } : {}),
    ...(patch.holidaysChosen || patch.holidays ? { holidaysChosen: true } : {}),
    ...(cal.copyChosen || (patch.calendars && mineBefore !== mineAfter) ? { copyChosen: true } : {}),
  });
  return save(next);
}

/** A quick look at the Hollo calendar for Today and the brief: your events and holidays in the next week */
export function holloWeek(state: HolloAppState, he: boolean): { events: Array<{ date: string; time?: string; title: string }>; any: boolean } {
  const cal = calendarNow(state);
  const from = new Date(); from.setHours(0, 0, 0, 0);
  const to = new Date(from); to.setDate(to.getDate() + 7);
  const mine = holloEntries(cal, from.getTime(), to.getTime()).map((e) => ({ date: e.date, ...(e.time ? { time: e.time } : {}), title: e.title }));
  const holidaysOn = cal.calendars.find((c) => c.id === HOLIDAYS)?.shown !== false;
  const days: Array<{ date: string; title: string }> = [];
  if (holidaysOn) {
    for (const h of holidaysBetween(localDate(from.getTime()), localDate(to.getTime() - 1), cal.holidays)) {
      const today = localDate(from.getTime());
      days.push(h.date < today ? { date: today, title: holidayLine(h, today, he ? 'he' : 'en') } : { date: h.date, title: he ? h.name.he : h.name.en });
    }
  }
  return { events: [...days, ...mine].sort((a, b) => `${a.date} ${'time' in a ? a.time : '00:00'}`.localeCompare(`${b.date} ${'time' in b ? b.time : '00:00'}`)), any: true };
}

// ---------- Many at once, and calendars apps keep ----------

/** Copies (or updates, or removes) a batch of events in the account their calendar copies to, one after another */
async function syncBatch(cal: CalendarState, items: Array<{ next?: HolloEvent; before?: HolloEvent }>): Promise<{ copies: Map<string, HolloEvent['copies']>; problems: number; problem?: string }> {
  const copies = new Map<string, HolloEvent['copies']>();
  let problems = 0;
  let problem: string | undefined;
  for (const { next, before } of items) {
    if (!next && before) {
      for (const c of before.copies || []) {
        const r = await removeCopy(c, before).catch((err) => ({ ok: false, summary: String(err?.message || err) }));
        if (!r.ok) { problems++; problem = r.summary; }
      }
      continue;
    }
    if (!next) continue;
    const to = copyTarget(cal, next.calendarId);
    if (!to && !next.copies?.length) continue;
    const r = await syncCopy(next, to, before);
    copies.set(next.id, r.copies);
    if (r.problem) { problems++; problem = r.problem; }
  }
  return { copies, problems, problem };
}

function withCopies(events: HolloEvent[], copies: Map<string, HolloEvent['copies']>): HolloEvent[] {
  return events.map((e) => (copies.has(e.id) ? { ...e, copies: copies.get(e.id)?.length ? copies.get(e.id) : undefined } : e));
}

/** Several events into one of your calendars (a new one by that name when asked), with their copies */
export async function addEvents(inputs: EventInput[], target: { calendarId?: string; newCalendar?: string }): Promise<{ events: HolloEvent[]; calendarId: string; skipped: string[]; problems: number; problem?: string } | { error: string }> {
  if (!inputs.length) return { error: 'No events to add.' };
  if (inputs.length > 400) return { error: 'At most 400 events at once.' };
  let cal = calendarNow();
  let calendarId = target.calendarId && cal.calendars.some((c) => c.id === target.calendarId && c.kind === 'hollo' && !c.owner) ? target.calendarId : cal.defaultCalendar || MINE;
  const name = (target.newCalendar || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (name) {
    const existing = cal.calendars.find((c) => c.kind === 'hollo' && !c.owner && c.name.toLowerCase() === name.toLowerCase());
    if (existing) calendarId = existing.id;
    else {
      calendarId = `cal-${Date.now().toString(36)}`;
      const colors = ['#7a4ae0', '#2f8a5b', '#c8102e', '#b5762a', '#d0637a', '#3f6fc4', '#1f8a80'];
      cal = { ...cal, calendars: [...cal.calendars, { id: calendarId, name, color: colors[cal.calendars.length % colors.length], kind: 'hollo', shown: true }] };
    }
  }
  const now = Date.now();
  const made: HolloEvent[] = [];
  const skipped: string[] = [];
  for (const [i, input] of inputs.entries()) {
    const title = String(input.title || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    const when = title ? readWhen({ ...input, title }) : { error: 'no title' };
    if ('error' in when) { skipped.push(title || `#${i + 1}`); continue; }
    // The same event already there (asked twice) is not added again
    if (cal.events.some((e) => e.calendarId === calendarId && e.start === when.start && e.title.toLowerCase() === title.toLowerCase())) { skipped.push(title); continue; }
    made.push({
      id: `${newEventId(now)}${i.toString(36)}`, calendarId, title, ...when,
      ...(input.location?.trim() ? { location: input.location.trim().slice(0, 200) } : {}),
      ...(input.notes?.trim() ? { notes: input.notes.trim().slice(0, 2000) } : {}),
      created: now, updated: now,
    });
  }
  cal = save({ ...cal, events: [...cal.events, ...made] });
  const sync = await syncBatch(cal, made.map((next) => ({ next })));
  const fresh = calendarNow();
  save({ ...fresh, events: withCopies(fresh.events, sync.copies) });
  return { events: made, calendarId, skipped, problems: sync.problems, ...(sync.problem ? { problem: sync.problem } : {}) };
}

/** An app keeps its own calendar ("Blazers games"): what it sends replaces what it sent before */
export async function setAppCalendar(owner: string, name: string, rawEvents: unknown, color?: string): Promise<{ ok: true; data: unknown } | { ok: false; error: string }> {
  const read = readAppEvents(rawEvents);
  if ('error' in read) return { ok: false, error: read.error };
  const applied = applyAppEvents(calendarNow(), owner, name, read.events, Date.now(), color);
  if ('error' in applied) return { ok: false, error: applied.error };
  const cal = save(applied.cal);
  const sync = await syncBatch(cal, [
    ...applied.added.map((next) => ({ next })),
    ...applied.changed.map(([before, next]) => ({ next, before })),
    ...applied.removed.map((before) => ({ before })),
  ]);
  const fresh = calendarNow();
  save({ ...fresh, events: withCopies(fresh.events, sync.copies) });
  return { ok: true, data: { calendar: applied.calendarId, added: applied.added.length, changed: applied.changed.length, removed: applied.removed.length, ...(sync.problems ? { copyProblems: sync.problems, problem: sync.problem } : {}) } };
}

/** An app's own calendars, with their events */
export function appCalendarList(owner: string): unknown {
  const cal = calendarNow();
  return cal.calendars.filter((c) => c.owner === owner).map((c) => ({
    name: c.name, shown: c.shown, ...(c.copyTo ? { copiedTo: cal.calendars.find((x) => x.id === c.copyTo)?.name || c.copyTo } : {}),
    events: cal.events.filter((e) => e.calendarId === c.id).map((e) => ({ id: e.ext, title: e.title, start: new Date(e.start).toISOString(), end: new Date(e.end).toISOString(), allDay: e.allDay })),
  }));
}

/** Removes an app's calendar (and the copies of its events); all of them when no name is given (uninstall) */
export async function removeAppCalendar(owner: string, name?: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const cal = calendarNow();
  const ids = cal.calendars.filter((c) => c.owner === owner && (!name || c.id === appCalendarId(owner, name))).map((c) => c.id);
  if (!ids.length) return name ? { ok: false, error: 'No calendar of this app by that name.' } : { ok: true };
  const gone = cal.events.filter((e) => ids.includes(e.calendarId));
  save({ ...cal, calendars: cal.calendars.filter((c) => !ids.includes(c.id)), events: cal.events.filter((e) => !ids.includes(e.calendarId)) });
  await syncBatch(cal, gone.map((before) => ({ before })));
  return { ok: true };
}
