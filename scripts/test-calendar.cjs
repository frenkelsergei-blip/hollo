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

test('an app keeps its own calendar: added, moved and dropped games', () => {
  const read = C.readAppEvents([
    { id: 'g1', title: 'Blazers vs Lakers', start: '2026-12-12T03:00:00Z', durationMinutes: 150 },
    { id: 'g2', title: 'Blazers @ Suns', start: '2026-12-14 19:30' },
    { id: 'g2', title: 'duplicate id', start: '2026-12-15' },
    { id: 'g3', title: 'Holiday tournament', start: '2026-12-26', end: '2026-12-27' },
  ]);
  assert.equal(read.events.length, 3);
  assert.equal(read.events[0].end - read.events[0].start, 150 * 60_000);
  assert.equal(read.events[2].allDay, true);
  assert.equal(read.events[2].end - read.events[2].start >= 2 * 86_400_000 - 3_600_000, true);
  assert.match(C.readAppEvents([{ title: 'no id', start: '2026-12-12' }]).error, /id/);
  assert.match(C.readAppEvents('nope').error, /list/);

  let cal = C.defaultCalendarState('en');
  const first = C.applyAppEvents(cal, 'my-teams', 'Blazers games', read.events, 1000);
  assert.equal(first.added.length, 3);
  assert.equal(first.calendarId, 'own:my-teams:blazers-games');
  const def = first.cal.calendars.find((c) => c.id === first.calendarId);
  assert.equal(def.owner, 'my-teams');
  cal = C.cleanCalendarState(first.cal);
  assert.equal(cal.calendars.find((c) => c.id === first.calendarId).owner, 'my-teams');

  // g1 moved, g2 dropped, g4 new, g3 the same
  const next = C.readAppEvents([
    { id: 'g1', title: 'Blazers vs Lakers', start: '2026-12-12T04:00:00Z', durationMinutes: 150 },
    { id: 'g3', title: 'Holiday tournament', start: '2026-12-26', end: '2026-12-27' },
    { id: 'g4', title: 'Blazers vs Jazz', start: '2026-12-20T03:00:00Z' },
  ]).events;
  const second = C.applyAppEvents(cal, 'my-teams', 'Blazers games', next, 2000);
  assert.deepEqual([second.added.length, second.changed.length, second.removed.length], [1, 1, 1]);
  assert.equal(second.removed[0].ext, 'g2');
  assert.equal(second.changed[0][1].id, second.changed[0][0].id);
  assert.equal(second.cal.events.filter((e) => e.calendarId === first.calendarId).length, 3);

  // Its events are shown read-only, and it can't become where new events go
  const day = new Date('2026-12-20T00:00:00').getTime();
  const entries = C.holloEntries(second.cal, day - 86_400_000, day + 2 * 86_400_000);
  assert.equal(entries.find((e) => e.title === 'Blazers vs Jazz').editable, false);
  assert.equal(C.cleanCalendarState({ ...second.cal, defaultCalendar: first.calendarId }).defaultCalendar, C.MINE);

  // At most five calendars per app
  let many = C.defaultCalendarState('en');
  for (let i = 0; i < 5; i++) many = C.applyAppEvents(many, 'x', `Cal ${i}`, [], 1).cal;
  assert.match(C.applyAppEvents(many, 'x', 'Cal 6', [], 1).error, /at most 5/);
});
