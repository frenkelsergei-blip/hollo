import { HolloConnector } from '../types';
import { getStore } from '../../store';
import { addEvent, addEvents, calendarNow, calendarView, deleteEvent, updateEvent } from '../../calendarHub';
import { calendarByName, eventLine, HOLIDAYS, localDate, localTime } from '../../engine/calendar';
import { FoundEvent, pickEvent, readEventParams, readMove, searchWindow } from '../../engine/calendarWrite';
import { holidayLine, holidaysBetween, TRADITIONS } from '../../engine/holidays';
import { parseClock } from '../../engine/reminders';

const HE = /[֐-׿]/;
const ACCOUNT_CONNECTOR: Record<string, { id: string; add: string }> = {
  'acct:computer': { id: 'mac_system', add: 'add_event' },
  'acct:google': { id: 'google_workspace', add: 'create_event' },
  'acct:m365': { id: 'microsoft365', add: 'add_event' },
};
const stamp = (t: number) => `${localDate(t)} ${localTime(t)}`;

/** A window of days from {day}, {from,to} or {days} (today and the next 7 days when nothing is said) */
function window(params: Record<string, unknown>, now: Date): { from: string; to: string } {
  const today = localDate(now.getTime());
  const asDay = (v: unknown): string | null => {
    const s = String(v ?? '').trim();
    if (!s) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    if (/^(today|היום)$/i.test(s)) return today;
    if (/^(tomorrow|מחר)$/i.test(s)) return localDate(now.getTime() + 86_400_000);
    const t = parseClock(s, now);
    return t === null ? null : localDate(t);
  };
  const day = asDay(params.day ?? params.on);
  if (day) return { from: day, to: day };
  const from = asDay(params.from) || today;
  const to = asDay(params.to);
  const days = Math.max(1, Math.min(120, Number(params.days) || 7));
  const end = new Date(`${from}T12:00:00`); end.setDate(end.getDate() + days - 1);
  return { from, to: to && to >= from ? to : localDate(end.getTime()) };
}

/** Hollo events near the request, as the calendar-write helpers know events */
function holloFound(params: Record<string, unknown>, now: Date): FoundEvent[] {
  const win = searchWindow(params, now);
  const cal = calendarNow();
  return cal.events
    .filter((e) => e.end > win.from && e.start < win.to)
    .map((e) => ({ id: e.id, calendar: cal.calendars.find((c) => c.id === e.calendarId)?.name || 'My calendar', title: e.title, start: new Date(e.start).toISOString(), end: new Date(e.end).toISOString(), allDay: e.allDay, recurring: false }));
}

/**
 * The Hollo calendar for chat: one place for every calendar. Your own events live in Hollo (and are
 * copied to the account you chose); connected accounts and apps are read; holidays are worked out here.
 */
export const calendarConnector: HolloConnector = {
  id: 'calendar',
  name: 'Calendar',
  category: 'productivity',
  tier: 'core',
  description: 'The Hollo calendar: your own events (copied to Google, Microsoft 365 or this computer’s calendar if you choose), every connected calendar, and the holidays you follow.',
  configSchema: [],
  actions: [
    { name: 'list_events', permission: 'read', description: 'Everything on the calendar for a day or days: your events, connected calendars, apps and holidays', paramsSchema: { day: 'string? (YYYY-MM-DD, today, tomorrow)', from: 'string?', to: 'string?', days: 'number?' } },
    { name: 'add_event', permission: 'write', description: 'Add an event (local "YYYY-MM-DD HH:mm"; a date alone = all day). Goes to My calendar (and its copy) unless a calendar is named.', paramsSchema: { title: 'string', start: 'string', end: 'string?', durationMinutes: 'number?', allDay: 'boolean?', location: 'string?', notes: 'string?', calendar: 'string? (a calendar name: "My calendar", "Work", "Google")' } },
    { name: 'add_events', permission: 'write', description: 'Add many events at once (a season of games, a course timetable): one list, one OK. Into My calendar, a calendar you name, or a new calendar by that name.', paramsSchema: { events: 'array of {title, start, end?, durationMinutes?, allDay?, location?}', calendar: 'string?', newCalendar: 'string? (name of a new calendar to make, e.g. "Blazers games")' } },
    { name: 'move_event', permission: 'write', description: 'Move or rename one of your Hollo events: event = words of its title, on = its day (optional), newStart = new local time (or "HH:mm" for the same day)', paramsSchema: { event: 'string', on: 'string?', newStart: 'string?', newEnd: 'string?', durationMinutes: 'number?', title: 'string?' } },
    { name: 'cancel_event', permission: 'destructive', description: 'Delete one of your Hollo events (and its copy): event = words of its title, on = its day (optional)', paramsSchema: { event: 'string', on: 'string?' } },
    { name: 'holidays', permission: 'read', description: 'Holidays you follow in the coming days', paramsSchema: { days: 'number? (default 30)' } },
  ],
  promptInstructions: () => {
    const cal = calendarNow(getStore().getState());
    const names = cal.calendars.filter((c) => c.kind === 'hollo' && !c.owner).map((c) => `"${c.name}"${c.copyTo ? ` (copied to ${cal.calendars.find((x) => x.id === c.copyTo)?.name || c.copyTo})` : ''}`).join(', ');
    const others = cal.calendars.filter((c) => c.kind === 'account' || c.kind === 'app' || c.owner).map((c) => `"${c.name}"${c.owner ? ' (kept by an app)' : ''}`).join(', ');
    const followed = TRADITIONS.filter((t) => cal.holidays.traditions[t.id]?.on).map((t) => t.name.en).join(', ') || 'none';
    return [
      `- connector="calendar" is the user's ONE calendar (Hollo calendar). Their own calendars: ${names}.${others ? ` Also shown there: ${others}.` : ''} Holidays they follow: ${followed}.`,
      '- connector="calendar", action="list_events", params={"day":"today"} or {"from":"YYYY-MM-DD","days":7} — What is on: their events, every connected calendar and app, and holidays. Use it for "what do I have tomorrow", "מה יש לי השבוע", "when is Hanukkah".',
      '- connector="calendar", action="add_event", params={"title":"...","start":"YYYY-MM-DD HH:mm","durationMinutes":60,"location":"optional"} — Add an event ("תכניס ליומן", "add to my calendar", "book dinner Friday 20:00"). LOCAL time, no Z; a date alone is all day. It goes to My calendar and its copy; give "calendar":"<name>" only when the user names one (e.g. "in my work calendar", "in Google").',
      '- connector="calendar", action="add_events", params={"newCalendar":"Blazers games","events":[{"title":"Blazers vs Lakers","start":"2026-12-12 05:00","durationMinutes":150},…]} — Many events at once ("add all the Blazers games to my calendar", "put my course timetable in"). First get the list (e.g. from the app or a web search), then send it in ONE call; never call add_event in a loop. Use newCalendar for a set that belongs together (a team\'s season), so it can be hidden or copied as one. Times are LOCAL.',
      '- connector="calendar", action="move_event" {"event":"words of its title","on":"YYYY-MM-DD","newStart":"..."} | "cancel_event" {"event","on"} — Change or delete an event the user made in Hollo. For an event that is only in an account calendar, use that account\'s own move_event / cancel_event.',
      '- connector="calendar", action="holidays", params={"days":30} — Upcoming holidays they follow.',
      '- Calendar rule: an event at a time goes in the calendar (calendar.add_event); "remind me" at a time is reminders.remind_at. If the user says both, do both. Never move or delete an event the user did not name.',
    ];
  },
  async healthCheck() {
    const cal = calendarNow(getStore().getState());
    const upcoming = cal.events.filter((e) => e.end > Date.now()).length;
    return { status: 'online', detail: upcoming ? `${upcoming} upcoming event${upcoming === 1 ? '' : 's'}` : 'Your calendar is ready' };
  },
  async execute(action, params) {
    const now = new Date();
    switch (action) {
      case 'list_events': {
        const win = window(params, now);
        const view = await calendarView(win.from, win.to);
        const he = view.entries.some((e) => HE.test(e.title));
        const name = (id: string) => view.calendar.calendars.find((c) => c.id === id)?.name || id;
        const lines = view.entries.map((e) => `${e.date}${e.endDate ? `–${e.endDate}` : ''} ${e.allDay ? 'all day' : `${e.time}${e.endTime ? `–${e.endTime}` : ''}`} · ${e.title} · ${name(e.calendarId)}`);
        const hol = view.holidays.map((h) => `${h.date}${h.days > 1 ? ` (${h.days} days)` : ''} · ${h.name.en} / ${h.name.he}${h.expected ? ' (expected date)' : ''}${h.eve ? ' · begins the evening before' : ''}`);
        const problems = Object.entries(view.problems).map(([id, why]) => `${name(id)} could not be read: ${why}`);
        const span = win.from === win.to ? win.from : `${win.from} to ${win.to}`;
        return {
          ok: true,
          summary: view.entries.length || hol.length ? `${view.entries.length} event(s) and ${hol.length} holiday(s), ${span}` : he ? `אין כלום ביומן (${span})` : `Nothing on the calendar, ${span}`,
          data: { window: span, events: lines.length ? lines : 'none', holidays: hol.length ? hol : 'none', ...(problems.length ? { problems } : {}) },
        };
      }
      case 'add_event': {
        const ev = readEventParams(params, now);
        if ('error' in ev) return { ok: false, summary: ev.error };
        const he = HE.test(ev.title);
        const cal = calendarNow();
        const named = ev.calendar ? calendarByName(cal, ev.calendar) : undefined;
        if (ev.calendar && !named) return { ok: false, summary: he ? `לא מצאתי יומן בשם "${ev.calendar}". היומנים: ${cal.calendars.filter((c) => c.kind === 'hollo' || c.kind === 'account').map((c) => c.name).join(', ')}.` : `There is no calendar called "${ev.calendar}". Calendars: ${cal.calendars.filter((c) => c.kind === 'hollo' || c.kind === 'account').map((c) => c.name).join(', ')}.` };
        // Straight into an account when the user names it
        if (named?.kind === 'account') {
          const target = ACCOUNT_CONNECTOR[named.id];
          const { executeConnectorAction } = await import('../registry');
          return executeConnectorAction(target.id, target.add, { ...params, calendar: undefined });
        }
        if (named && named.kind !== 'hollo') return { ok: false, summary: he ? `ל"${named.name}" אי אפשר להוסיף מכאן.` : `"${named.name}" can't take new events from here.` };
        const r = await addEvent({
          title: ev.title,
          ...(ev.allDay ? { start: localDate(ev.start), end: localDate(ev.end - 1), allDay: true } : { start: stamp(ev.start), end: stamp(ev.end) }),
          location: ev.location, notes: ev.notes, calendarId: named?.id,
        });
        if ('error' in r) return { ok: false, summary: r.error };
        const calName = cal.calendars.find((c) => c.id === r.event.calendarId)?.name;
        const copied = r.event.copies?.map((c) => cal.calendars.find((x) => x.id === c.to)?.name || c.to);
        const line = eventLine(r.event, calName, he);
        const copyText = copied?.length ? (he ? ` (הועתק גם ל-${copied.join(', ')})` : ` (also copied to ${copied.join(', ')})`) : '';
        const problem = r.problem ? (he ? ` ההעתקה לא הצליחה: ${r.problem}` : ` The copy didn't work: ${r.problem}`) : '';
        return { ok: true, summary: (he ? `נוסף ליומן: ${line}` : `Added to your calendar: ${line}`) + copyText + problem, data: { id: r.event.id, status: 'added' } };
      }
      case 'add_events': {
        const raw = Array.isArray(params.events) ? params.events : typeof params.events === 'string' ? (() => { try { return JSON.parse(params.events as string); } catch { return []; } })() : [];
        const list = (Array.isArray(raw) ? raw : []).filter((e): e is Record<string, unknown> => Boolean(e) && typeof e === 'object');
        if (!list.length) return { ok: false, summary: 'Give the events as a list: [{"title":"…","start":"YYYY-MM-DD HH:mm"}, …].' };
        const cal = calendarNow();
        const named = params.calendar ? calendarByName(cal, String(params.calendar)) : undefined;
        if (params.calendar && !params.newCalendar && (!named || named.kind !== 'hollo' || named.owner)) {
          return { ok: false, summary: `Many events go into one of your Hollo calendars (${cal.calendars.filter((c) => c.kind === 'hollo' && !c.owner).map((c) => c.name).join(', ')}), or a new one: give "newCalendar":"<name>".` };
        }
        const inputs = list.map((e) => {
          const ev = readEventParams(e, now);
          if ('error' in ev) return { title: String(e.title ?? ''), start: '' };
          return { title: ev.title, ...(ev.allDay ? { start: localDate(ev.start), end: localDate(ev.end - 1), allDay: true } : { start: stamp(ev.start), end: stamp(ev.end) }), location: ev.location, notes: ev.notes };
        });
        const r = await addEvents(inputs, { calendarId: named?.id, newCalendar: params.newCalendar ? String(params.newCalendar) : undefined });
        if ('error' in r) return { ok: false, summary: r.error };
        const after = calendarNow();
        const c = after.calendars.find((x) => x.id === r.calendarId);
        const copy = c?.copyTo ? after.calendars.find((x) => x.id === c.copyTo)?.name : undefined;
        const he = list.some((e) => HE.test(String(e.title ?? ''))) || HE.test(String(params.newCalendar ?? ''));
        const first = r.events.slice(0, 3).map((e) => eventLine(e, undefined, he)).join('; ');
        return {
          ok: true,
          summary: (he ? `נוספו ${r.events.length} אירועים ל"${c?.name}"` : `Added ${r.events.length} events to “${c?.name}”`)
            + (copy ? (he ? ` (מועתקים גם ל-${copy})` : ` (also copied to ${copy})`) : '')
            + (r.skipped.length ? (he ? `. דילגתי על ${r.skipped.length} (כבר שם או בלי זמן)` : `. Skipped ${r.skipped.length} (already there or no time)`) : '')
            + (r.problems ? (he ? `. ${r.problems} לא הועתקו: ${r.problem}` : `. ${r.problems} weren't copied: ${r.problem}`) : '')
            + (first ? `. ${first}${r.events.length > 3 ? '…' : ''}` : ''),
          data: { calendar: c?.name, added: r.events.length, skipped: r.skipped.length, status: 'added' },
        };
      }
      case 'move_event':
      case 'cancel_event': {
        const query = String(params.event ?? params.title ?? '').trim().slice(0, 120);
        const he = HE.test(query);
        if (!query) return { ok: false, summary: he ? 'איזה אירוע?' : 'Which event? Give words from its title.' };
        const picked = pickEvent(holloFound(params, now), query, now.getTime());
        if ('error' in picked) {
          return { ok: false, summary: picked.candidates.length ? picked.error : he ? `"${query}" לא ביומן של Hollo. אם הוא ביומן של חשבון, אפשר לשנות אותו שם.` : `"${query}" isn't one of your Hollo events. If it is in an account calendar, change it there (that account's move_event / cancel_event).` };
        }
        if (action === 'cancel_event') {
          const r = await deleteEvent(picked.event.id);
          if ('error' in r) return { ok: false, summary: r.error };
          return { ok: true, summary: (HE.test(picked.event.title) ? `נמחק מהיומן: ${picked.event.title}` : `Deleted from your calendar: ${picked.event.title}`) + (r.problem ? ` (${r.problem})` : ''), data: { status: 'deleted' } };
        }
        const moved = params.newStart || params.start || params.newEnd || params.durationMinutes ? readMove(params, picked.event, now) : { start: new Date(picked.event.start).getTime(), end: new Date(picked.event.end).getTime() };
        if ('error' in moved) return { ok: false, summary: moved.error };
        const wantsClock = /:/.test(String(params.newStart ?? params.start ?? ''));
        const keepAllDay = picked.event.allDay && !wantsClock;
        const r = await updateEvent(picked.event.id, {
          ...(params.title && String(params.title).trim() !== query ? { title: String(params.title) } : {}),
          ...(keepAllDay ? { start: localDate(moved.start), end: localDate(moved.end - 1), allDay: true } : { start: stamp(moved.start), end: stamp(moved.end), allDay: false }),
        });
        if ('error' in r) return { ok: false, summary: r.error };
        const line = eventLine(r.event, picked.event.calendar, HE.test(r.event.title));
        return { ok: true, summary: (HE.test(r.event.title) ? `עודכן ביומן: ${line}` : `Updated in your calendar: ${line}`) + (r.problem ? ` (${r.problem})` : ''), data: { id: r.event.id, status: 'moved' } };
      }
      case 'holidays': {
        const cal = calendarNow();
        if (cal.calendars.find((c) => c.id === HOLIDAYS)?.shown === false) return { ok: true, summary: 'Holidays are hidden in the Calendar (the user turned them off).' };
        const today = localDate(now.getTime());
        const days = Math.max(1, Math.min(400, Number(params.days) || 30));
        const to = new Date(now.getTime() + days * 86_400_000);
        const list = holidaysBetween(today, localDate(to.getTime()), cal.holidays);
        return {
          ok: true,
          summary: list.length ? `${list.length} holiday(s) in the next ${days} days` : `No holidays they follow in the next ${days} days`,
          data: list.map((h) => ({ date: h.date, days: h.days, en: holidayLine(h, today, 'en'), he: holidayLine(h, today, 'he'), ...(h.expected ? { expected: true } : {}), ...(h.eve ? { beginsEveningBefore: true } : {}) })),
        };
      }
    }
    return { ok: false, summary: `Unknown calendar action: ${action}` };
  },
};
