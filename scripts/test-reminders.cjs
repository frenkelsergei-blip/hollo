const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  parseClock, readReminderParams, newReminder, dueReminders, upcomingReminders, pruneReminders, whenText, setText, dueText, findReminder,
} = require('../dist-electron/engine/reminders');

// Tuesday 8 Dec 2026, 22:31 local (when the bug was reported)
const NOW = new Date(2026, 11, 8, 22, 31, 0);
const at = (d, h, m) => new Date(2026, 11, d, h, m, 0, 0).getTime();

test('clock times are read as local time', () => {
  assert.equal(parseClock('2026-12-09 22:00', NOW), at(9, 22, 0));
  assert.equal(parseClock('2026-12-09T21:30', NOW), at(9, 21, 30));
  assert.equal(parseClock('2026-12-09 9:30 pm', NOW), at(9, 21, 30));
  assert.equal(parseClock('23:15', NOW), at(8, 23, 15), 'later today');
  assert.equal(parseClock('08:00', NOW), at(9, 8, 0), 'a clock time that passed today is tomorrow');
  assert.equal(parseClock('2026-12-09T20:00:00Z', NOW), Date.UTC(2026, 11, 9, 20, 0, 0));
  assert.equal(parseClock('2026-02-31 10:00', NOW), null, 'no such date');
  assert.equal(parseClock('tomorrow evening', NOW), null);
  assert.equal(parseClock('25:00', NOW), null);
});

test('the bug: "half an hour before the game tomorrow at 22:00" is a reminder at 21:30, not a 1379-minute timer', () => {
  const req = readReminderParams({ text: 'Arsenal vs Real Madrid', at: '2026-12-09 22:00', minutesBefore: 30 }, NOW);
  assert.equal(req.at, at(9, 21, 30));
  assert.equal(req.eventAt, at(9, 22, 0));
  const r = newReminder(req, { now: NOW.getTime(), conversationId: 'conv-1' });
  assert.equal(r.status, 'scheduled');
  assert.equal(r.conversationId, 'conv-1');
  assert.equal(setText(r, NOW), "I'll remind you tomorrow at 21:30 (30 min before 22:00): Arsenal vs Real Madrid");
});

test('relative reminders and the at time itself', () => {
  assert.equal(readReminderParams({ text: 'Call mom', inMinutes: 90 }, NOW).at, NOW.getTime() + 90 * 60000);
  assert.equal(readReminderParams({ text: 'Call mom', at: '2026-12-10 09:00' }, NOW).at, at(10, 9, 0));
});

test('bad requests explain themselves (in the request language)', () => {
  assert.match(readReminderParams({ at: '2026-12-09 22:00' }, NOW).error, /remind you about/);
  assert.match(readReminderParams({ text: 'x' }, NOW).error, /When/);
  assert.match(readReminderParams({ text: 'x', at: 'soon' }, NOW).error, /couldn't read/);
  assert.match(readReminderParams({ text: 'x', at: '2026-12-08 10:00' }, NOW).error, /already passed/);
  assert.match(readReminderParams({ text: 'x', at: '2028-12-08 10:00' }, NOW).error, /year ahead/);
  assert.match(readReminderParams({ text: 'להתקשר לאמא', at: '2026-12-08 10:00' }, NOW).error, /כבר עברה/);
});

test('Hebrew reminders speak Hebrew', () => {
  const r = newReminder(readReminderParams({ text: 'המשחק של ארסנל', at: '2026-12-09 22:00', minutesBefore: 30 }, NOW), { now: NOW.getTime() });
  assert.equal(r.lang, 'he');
  assert.equal(setText(r, NOW), 'אזכיר לך מחר ב־21:30 (30 דקות לפני 22:00): המשחק של ארסנל');
  assert.equal(whenText(at(11, 9, 5), true, NOW), 'ביום שישי 11.12 ב־09:05');
  assert.equal(whenText(at(11, 9, 5), false, NOW), 'Fri 11 Dec at 09:05');
});

test('due, late delivery after the app was closed, upcoming, cancel lookup and pruning', () => {
  const a = { ...newReminder({ text: 'A', at: at(9, 21, 30), eventAt: at(9, 22, 0) }, { id: 'a', now: NOW.getTime() }) };
  const b = { ...newReminder({ text: 'B later', at: at(10, 9, 0) }, { id: 'b', now: NOW.getTime() }) };
  const c = { ...newReminder({ text: 'C', at: at(9, 20, 0) }, { id: 'c', now: NOW.getTime() }), status: 'cancelled', cancelledAt: NOW.getTime() };
  const list = [b, a, c];
  assert.deepEqual(dueReminders(list, at(9, 21, 29)).map((r) => r.id), []);
  assert.deepEqual(dueReminders(list, at(9, 21, 30)).map((r) => r.id), ['a']);
  assert.deepEqual(dueReminders(list, at(10, 12, 0)).map((r) => r.id), ['a', 'b'], 'everything missed while closed, oldest first');
  assert.equal(dueText(a, at(9, 21, 30)), 'Reminder: A · starts at 22:00');
  assert.match(dueText(a, at(10, 8, 0)), /This was due tomorrow at 21:30|This was due .* 21:30, while the app was closed/);
  assert.deepEqual(upcomingReminders(list).map((r) => r.id), ['a', 'b']);
  assert.equal(findReminder(list, 'later')?.id, 'b');
  assert.equal(findReminder(list, 'c')?.id, 'c', 'by id');
  assert.deepEqual(pruneReminders(list, at(20, 0, 0)).map((r) => r.id), ['b', 'a'], 'cancelled ones go after a week');
});
