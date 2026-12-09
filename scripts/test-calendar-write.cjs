const assert = require('node:assert/strict');
const { test } = require('node:test');
const cw = require('../dist-electron/engine/calendarWrite');

const now = new Date(2026, 11, 9, 10, 0); // Wed 9 Dec 2026, 10:00 local
const at = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();

test('a new event: local time, 60 minutes by default, a date alone is all day', () => {
  const ev = cw.readEventParams({ title: 'פגישה עם דני', start: '2026-12-10 14:00' }, now);
  assert.equal(ev.start, at(2026, 12, 10, 14));
  assert.equal(ev.end, at(2026, 12, 10, 15));
  assert.equal(ev.allDay, false);
  const day = cw.readEventParams({ title: 'Mom birthday', start: '2026-12-20' }, now);
  assert.equal(day.allDay, true);
  assert.equal(day.start, at(2026, 12, 20));
  assert.equal(day.end, at(2026, 12, 21));
  const long = cw.readEventParams({ title: 'Dentist', start: '2026-12-11 09:30', durationMinutes: 45, location: 'Haifa' }, now);
  assert.equal(long.end, at(2026, 12, 11, 10, 15));
  assert.equal(long.location, 'Haifa');
  const withEnd = cw.readEventParams({ title: 'Workshop', start: '2026-12-11 09:00', end: '2026-12-11 12:30' }, now);
  assert.equal(withEnd.end, at(2026, 12, 11, 12, 30));
});

test('a new event without a title or time, or ending before it starts, asks', () => {
  assert.match(cw.readEventParams({ start: '2026-12-10 14:00' }, now).error, /called/);
  assert.match(cw.readEventParams({ title: 'פגישה' }, now).error, /מתי/);
  assert.match(cw.readEventParams({ title: 'X', start: '2026-12-10 14:00', end: '2026-12-10 13:00' }, now).error, /after/);
  assert.match(cw.readEventParams({ title: 'X', start: 'someday' }, now).error, /couldn't read/);
});

test('the search window is the day given, else yesterday to 60 days ahead', () => {
  assert.deepEqual(cw.searchWindow({ on: '2026-12-10' }, now), { from: at(2026, 12, 10), to: at(2026, 12, 11) });
  const w = cw.searchWindow({}, now);
  assert.equal(w.from, at(2026, 12, 8));
  assert.equal(w.to - w.from, 61 * 86_400_000);
});

const ev = (id, title, start, end, extra = {}) => ({ id, calendar: 'Home', title, start: new Date(start).toISOString(), end: new Date(end).toISOString(), allDay: false, recurring: false, ...extra });

test('picking the event: all words in the title; the nearest upcoming of the same title; different ones → ask', () => {
  const found = [
    ev('a', 'Meeting with Dani', at(2026, 12, 8, 9), at(2026, 12, 8, 10)),
    ev('b', 'Meeting with Dani', at(2026, 12, 10, 14), at(2026, 12, 10, 15)),
    ev('c', 'Meeting with Dani', at(2026, 12, 17, 14), at(2026, 12, 17, 15)),
    ev('d', 'Dentist', at(2026, 12, 11, 9), at(2026, 12, 11, 10)),
    ev('e', 'Dani birthday dinner', at(2026, 12, 12, 19), at(2026, 12, 12, 22)),
  ];
  assert.equal(cw.pickEvent(found, 'dentist', now.getTime()).event.id, 'd');
  assert.equal(cw.pickEvent(found, 'meeting dani', now.getTime()).event.id, 'b');
  const two = cw.pickEvent(found, 'Dani', now.getTime());
  assert.match(two.error, /several/);
  assert.equal(two.candidates.length, 4);
  assert.match(cw.pickEvent(found, 'yoga', now.getTime()).error, /couldn't find/);
  assert.match(cw.pickEvent([ev('h', 'פגישה עם רון', at(2026, 12, 10, 9), at(2026, 12, 10, 10))], 'פגישה עם רון', now.getTime()).event.id, /h/);
  assert.match(cw.pickEvent(found, 'יוגה', now.getTime()).error, /לא מצאתי/);
});

test('moving: a bare HH:mm stays on its day and keeps the length; newEnd / durationMinutes change it', () => {
  const e = ev('b', 'Meeting with Dani', at(2026, 12, 10, 14), at(2026, 12, 10, 15, 30));
  assert.deepEqual(cw.readMove({ newStart: '16:00' }, e, now), { start: at(2026, 12, 10, 16), end: at(2026, 12, 10, 17, 30) });
  assert.deepEqual(cw.readMove({ newStart: '2026-12-14 09:00' }, e, now), { start: at(2026, 12, 14, 9), end: at(2026, 12, 14, 10, 30) });
  assert.deepEqual(cw.readMove({ newStart: '16:00', durationMinutes: 30 }, e, now), { start: at(2026, 12, 10, 16), end: at(2026, 12, 10, 16, 30) });
  assert.deepEqual(cw.readMove({ newEnd: '2026-12-10 16:00' }, e, now), { start: at(2026, 12, 10, 14), end: at(2026, 12, 10, 16) });
  assert.match(cw.readMove({}, e, now).error, /When should/);
});

test('the scripts are valid and carry the values safely', () => {
  const draft = cw.readEventParams({ title: 'Quote "test" \'and\' back\\slash', start: '2026-12-10 14:00', notes: 'line1\nline2' }, now);
  for (const s of [cw.macAddEventScript(draft), cw.macFindEventsScript(at(2026, 12, 9), at(2026, 12, 10)), cw.macMoveEventScript('id"1', 'Home', at(2026, 12, 10, 16), at(2026, 12, 10, 17)), cw.macCancelEventScript('id1', "O'Brien cal")]) {
    assert.doesNotThrow(() => new Function(s), s);
  }
  assert.match(cw.macAddEventScript(draft), /summary: "Quote \\"test\\" 'and' back\\\\slash"/);
  const ps = cw.outlookAddEventScript(cw.readEventParams({ title: "Dani's party", start: '2026-12-10 14:00' }, now));
  assert.match(ps, /\$a\.Subject = 'Dani''s party'/);
  assert.match(ps, new RegExp(`FromUnixTimeMilliseconds\\(${at(2026, 12, 10, 14)}\\)\\.LocalDateTime`));
  assert.match(cw.outlookCancelEventScript("x'y"), /GetItemFromID\('x''y'\)/);
});

test('the approval card says what changes, in the request language', () => {
  const add = cw.describeEventAction('add_event', { title: 'פגישה עם דני', start: '2026-12-10 14:00', location: 'חיפה' }, now);
  assert.match(add.label, /להוסיף ליומן: פגישה עם דני/);
  assert.match(add.preview, /14:00–15:00/);
  assert.match(add.preview, /מקום: חיפה/);
  const move = cw.describeEventAction('move_event', { event: 'Dentist', newStart: '16:00' }, now);
  assert.equal(move.label, 'Move in your calendar: Dentist');
  assert.match(move.preview, /To: 16:00/);
  const del = cw.describeEventAction('cancel_event', { event: 'הפגישה עם רון', on: '2026-12-10' }, now);
  assert.match(del.label, /למחוק מהיומן/);
  assert.match(del.preview, /ביטול/);
});
