/**
 * Dev-only: the Hollo calendar for the design preview (mock bridge). Your events live in the mock
 * state; a sample Google calendar and a sample app calendar are made up around today.
 */
import {
  cleanCalendarState, holloEntries, localDate, mergeEntries, newEventId, withAccountCalendars,
  type CalendarEntry, type CalendarState, type HolloEvent,
} from '../../electron/engine/calendar';
import { holidaysBetween } from '../../electron/engine/holidays';
import type { CalendarSettingsPatch, CalendarView, EventInput } from '../../electron/calendarHub';

const pad = (n: number) => String(n).padStart(2, '0');
const at = (base: Date, days: number, hh: number, mm = 0) => { const d = new Date(base); d.setDate(d.getDate() + days); d.setHours(hh, mm, 0, 0); return d.getTime(); };

export function sampleCalendar(): CalendarState {
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const ev = (days: number, hh: number, title: string, mins = 60, extra: Partial<HolloEvent> = {}): HolloEvent => ({ id: newEventId(at(t, days, hh)), calendarId: 'mine', title, start: at(t, days, hh), end: at(t, days, hh) + mins * 60_000, allDay: false, created: Date.now(), updated: Date.now(), ...extra });
  return cleanCalendarState({
    calendars: [
      { id: 'mine', name: 'My calendar', color: '#e2582a', kind: 'hollo', shown: true, copyTo: 'acct:google' },
      { id: 'cal-family', name: 'Family', color: '#7a4ae0', kind: 'hollo', shown: true },
    ],
    events: [
      ev(0, 11, 'Team sync', 30),
      ev(0, 18, 'Buy Hanukkah candles', 30, { copies: [{ to: 'acct:google', id: 'g-1' }] }),
      ev(1, 10, 'Call the bank', 30),
      ev(3, 20, 'Dinner with Dana', 120, { location: 'Port Said' }),
      ev(6, 7, 'Flight to Rome', 210),
      ev(10, 15, 'Grandma visit', 120, { calendarId: 'cal-family' }),
      { ...ev(19, 0, 'Winter camp', 0), allDay: true, start: at(t, 19, 0), end: at(t, 21, 0), calendarId: 'cal-family' },
    ],
    holidays: { traditions: { jewish: { on: true, variant: 'israel' }, christian: { on: true, variant: 'western' }, muslim: { on: true }, lunar: { on: true }, everyday: { on: true } }, country: 'IL' },
    holidaysChosen: true, copyChosen: true,
  }, 'he', 'IL');
}

function sampleAccount(from: string, to: string): CalendarEntry[] {
  const out: CalendarEntry[] = [];
  const start = new Date(`${from}T12:00:00`);
  for (let d = new Date(start); localDate(d.getTime()) <= to; d.setDate(d.getDate() + 1)) {
    const iso = localDate(d.getTime());
    if (d.getDay() === 1) out.push({ id: `g-plan-${iso}`, calendarId: 'acct:google', title: 'Planning', date: iso, time: '10:00', endTime: '11:00', allDay: false, editable: false });
    if (d.getDay() === 3) out.push({ id: `g-dent-${iso}`, calendarId: 'acct:google', title: 'Dentist', date: iso, time: '09:30', endTime: '10:15', allDay: false, editable: false });
    if (d.getDay() === 5) out.push({ id: `app-${iso}`, calendarId: 'app:family', title: 'Noa’s class party', date: iso, time: '17:00', allDay: false, editable: false });
    if (d.getDate() % 9 === 4) out.push({ id: `b-${iso}`, calendarId: 'app:my-teams', title: 'Blazers vs Lakers', date: iso, time: '05:00', allDay: false, editable: false });
  }
  return out;
}

export function sampleCalendarBridge(get: () => CalendarState | undefined, set: (c: CalendarState) => void) {
  const now = () => withAccountCalendars(get() || sampleCalendar(), ['acct:google'], [{ id: 'family', name: 'Family hub' }, { id: 'my-teams', name: 'Blazers games' }]);
  const readWhen = (i: EventInput) => {
    const s = i.allDay ? new Date(`${i.start.slice(0, 10)}T00:00:00`).getTime() : new Date(i.start.replace(' ', 'T')).getTime();
    let e = i.end ? (i.allDay ? new Date(`${i.end.slice(0, 10)}T00:00:00`).getTime() + 86_400_000 : new Date(i.end.replace(' ', 'T')).getTime()) : s + 3_600_000;
    if (!(e > s)) e = s + 3_600_000;
    return { start: s, end: e, allDay: Boolean(i.allDay) };
  };
  return {
    calendarView: async (from: string, to: string): Promise<CalendarView> => {
      const cal = now();
      const shown = new Set(cal.calendars.filter((c) => c.shown).map((c) => c.id));
      const f = new Date(`${from}T00:00:00`).getTime(), t = new Date(`${to}T00:00:00`).getTime() + 86_400_000;
      return {
        calendar: cal,
        entries: mergeEntries([holloEntries(cal, f, t), sampleAccount(from, to).filter((e) => shown.has(e.calendarId))]),
        holidays: shown.has('holidays') ? holidaysBetween(from, to, cal.holidays) : [],
        problems: {}, writable: ['acct:google'], appDays: 7,
      };
    },
    calendarAdd: async (i: EventInput) => {
      const cal = now();
      const e: HolloEvent = { id: newEventId(), calendarId: i.calendarId || 'mine', title: i.title.trim(), ...readWhen(i), ...(i.location ? { location: i.location } : {}), ...(i.notes ? { notes: i.notes } : {}), created: Date.now(), updated: Date.now() };
      const to = cal.calendars.find((c) => c.id === e.calendarId)?.copyTo;
      if (to) e.copies = [{ to, id: `copy-${e.id}` }];
      set({ ...cal, events: [...cal.events, e] });
      return { event: e };
    },
    calendarUpdate: async (id: string, i: Partial<EventInput>) => {
      const cal = now();
      const b = cal.events.find((e) => e.id === id);
      if (!b) return { error: 'Not found' };
      const e = { ...b, ...(i.title ? { title: i.title } : {}), ...(i.start ? readWhen(i as EventInput) : {}), ...(i.calendarId ? { calendarId: i.calendarId } : {}), location: i.location ?? b.location, notes: i.notes ?? b.notes, updated: Date.now() };
      set({ ...cal, events: cal.events.map((x) => (x.id === id ? e : x)) });
      return { event: e };
    },
    calendarDelete: async (id: string) => { const cal = now(); set({ ...cal, events: cal.events.filter((e) => e.id !== id) }); return { ok: true as const }; },
    calendarSettings: async (p: CalendarSettingsPatch) => {
      const cal = now();
      const calendars = (p.calendars || cal.calendars).filter((c) => c.id !== p.removeCalendar);
      const next = cleanCalendarState({ ...cal, calendars, events: cal.events.filter((e) => e.calendarId !== p.removeCalendar), ...(p.holidays ? { holidays: p.holidays } : {}), ...(p.holidayNotes ? { holidayNotes: p.holidayNotes } : {}), ...(p.holidaysChosen ? { holidaysChosen: true } : {}) });
      // the sample account and apps come back on their own
      set(next);
      return now();
    },
  };
}
