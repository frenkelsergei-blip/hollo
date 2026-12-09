// The Hollo calendar model (electron/engine/calendar.ts): saving, merging, finding events.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const C = require(path.join(__dirname, '..', 'dist-electron', 'engine', 'calendar.js'));

const at = (s) => new Date(s).getTime();

test('a new calendar has My calendar and guessed holidays', () => {
  const he = C.defaultCalendarState('he');
  assert.equal(he.calendars[0].id, C.MINE);
  assert.equal(he.holidays.traditions.jewish.on, true);
  assert.equal(C.defaultCalendarState('en', 'US').holidays.traditions.everyday.on, true);
});

test('cleaning keeps good data and drops broken data', () => {
  const raw = {
    calendars: [{ id: 'work', name: 'Work', color: '#123456', kind: 'hollo', copyTo: 'acct:google' }, { id: 'work', name: 'dup' }, { name: 'no id' }],
    events: [
      { id: 'a', calendarId: 'work', title: '  Lunch   with  Dana ', start: at('2026-12-10T12:00'), end: at('2026-12-10T13:00') },
      { id: 'b', calendarId: 'nope', title: 'Moved to mine', start: 1, end: 2 },
      { id: 'c', title: '', start: 1, end: 2 },
      { id: 'd', title: 'backwards', start: 5, end: 2 },
    ],
    holidays: { traditions: { jewish: { on: true, variant: 'israel', level: 'all' }, bad: null } },
    defaultCalendar: 'acct:google',
  };
  const c = C.cleanCalendarState(raw);
  assert.deepEqual(c.calendars.map((x) => x.id), [C.MINE, 'work', C.HOLIDAYS]);
  assert.equal(c.calendars[1].copyTo, 'acct:google');
  assert.deepEqual(c.events.map((e) => [e.id, e.calendarId, e.title]), [['a', 'work', 'Lunch with Dana'], ['b', C.MINE, 'Moved to mine']]);
  assert.equal(c.holidays.traditions.jewish.level, 'all');
  assert.equal(c.holidays.traditions.bad, undefined);
  assert.equal(c.defaultCalendar, C.MINE);
  assert.deepEqual(C.cleanCalendarState(null).calendars.map((x) => x.id), [C.MINE, C.HOLIDAYS]);
});

test('connected accounts and apps get a calendar once', () => {
  let c = C.defaultCalendarState('en');
  c = C.withAccountCalendars(c, ['acct:google', 'acct:google', 'acct:unknown'], [{ id: 'my-teams', name: 'My teams' }]);
  c = C.withAccountCalendars(c, ['acct:google'], [{ id: 'my-teams', name: 'My teams' }]);
  assert.deepEqual(c.calendars.map((x) => x.id), [C.MINE, C.HOLIDAYS, 'acct:google', 'app:my-teams']);
});

test('calendars are found by everyday names, in English and Hebrew', () => {
  const c = C.withAccountCalendars(C.defaultCalendarState('en'), ['acct:google', 'acct:m365']);
  assert.equal(C.calendarByName(c, 'Gmail').id, 'acct:google');
  assert.equal(C.calendarByName(c, 'גוגל').id, 'acct:google');
  assert.equal(C.calendarByName(c, 'היומן שלי').id, C.MINE);
  assert.equal(C.calendarByName(c, 'outlook').id, 'acct:m365');
  assert.equal(C.calendarByName(c, ''), undefined);
});

test('entries cover multi-day and all-day events and hide hidden calendars', () => {
  const c = C.cleanCalendarState({
    calendars: [{ id: 'trip', name: 'Trip', kind: 'hollo', shown: false }],
    events: [
      { id: 'x', title: 'Conference', start: at('2026-12-14T00:00'), end: at('2026-12-16T00:00'), allDay: true, copies: [{ to: 'acct:google', id: 'g1' }] },
      { id: 'y', title: 'Dinner', start: at('2026-12-14T20:00'), end: at('2026-12-14T22:00') },
      { id: 'z', calendarId: 'trip', title: 'Hidden', start: at('2026-12-14T10:00'), end: at('2026-12-14T11:00') },
    ],
  });
  const list = C.holloEntries(c, at('2026-12-14T00:00'), at('2026-12-15T00:00'));
  assert.deepEqual(list.map((e) => e.id), ['x', 'y']);
  assert.equal(list[0].endDate, '2026-12-15');
  assert.deepEqual(list[0].copiedTo, ['Google Calendar']);
  assert.equal(list[1].time, '20:00');
  assert.equal(list[1].endDate, undefined);
});

test('the same event from two places shows once, the Hollo one first', () => {
  const g = { id: 'g', calendarId: 'acct:google', title: 'Dinner!', date: '2026-12-14', time: '20:00', allDay: false, editable: false };
  const h = { id: 'h', calendarId: C.MINE, title: 'dinner', date: '2026-12-14', time: '20:00', allDay: false, editable: true };
  const early = { id: 'e', calendarId: C.MINE, title: 'Gym', date: '2026-12-14', time: '07:00', allDay: false, editable: true };
  const merged = C.mergeEntries([[g], [h, early]]);
  assert.deepEqual(merged.map((e) => e.id), ['e', 'h']);
});

test('events are found by id or title words', () => {
  const now = at('2026-12-09T12:00');
  const c = C.cleanCalendarState({ events: [
    { id: 'a', title: 'Dentist appointment', start: at('2026-12-11T09:00'), end: at('2026-12-11T10:00') },
    { id: 'b', title: 'Dinner with Dana', start: at('2026-12-12T20:00'), end: at('2026-12-12T22:00') },
    { id: 'old', title: 'Dinner long ago', start: at('2026-10-01T20:00'), end: at('2026-10-01T22:00') },
  ] });
  assert.deepEqual(C.findHolloEvents(c, 'b', undefined, now).map((e) => e.id), ['b']);
  assert.deepEqual(C.findHolloEvents(c, 'dinner Dana', undefined, now).map((e) => e.id), ['b']);
  assert.deepEqual(C.findHolloEvents(c, 'dentist', '2026-12-12', now), []);
  assert.match(C.eventLine(c.events[1], 'My calendar'), /^Dinner with Dana · .*12.*20:00–22:00 · My calendar$/);
});

test('holidays are guessed from the computer before you choose', () => {
  assert.deepEqual(C.homeGuess('en-US', 'America/New_York', false), { language: 'en', country: 'US' });
  assert.deepEqual(C.homeGuess('en-GB', 'Asia/Jerusalem', false), { language: 'en', country: 'IL' });
  assert.deepEqual(C.homeGuess('en', 'Europe/Berlin', true), { language: 'he' });
  const il = C.cleanCalendarState(undefined, 'en', 'IL');
  assert.equal(il.holidays.traditions.jewish?.on, true);
  assert.equal(il.holidays.traditions.jewish?.variant, 'israel');
});
