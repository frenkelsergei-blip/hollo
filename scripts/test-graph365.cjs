const assert = require('node:assert/strict');
const { test } = require('node:test');
const g = require('../dist-electron/engine/graph365');
const { readEventParams } = require('../dist-electron/engine/calendarWrite');
const { readTaskParams } = require('../dist-electron/engine/tasksWrite');

const now = new Date(2026, 11, 9, 10, 0);

test('sign-in: tenant is safe, each poll answer is read', () => {
  assert.equal(g.authority(''), 'https://login.microsoftonline.com/common/oauth2/v2.0');
  assert.equal(g.authority('contoso.onmicrosoft.com'), 'https://login.microsoftonline.com/contoso.onmicrosoft.com/oauth2/v2.0');
  assert.equal(g.authority('../evil'), 'https://login.microsoftonline.com/common/oauth2/v2.0');
  assert.match(g.deviceCodeBody('abc').toString(), /client_id=abc&scope=offline_access/);
  assert.deepEqual(g.readDevicePoll(400, { error: 'authorization_pending' }), { wait: true });
  assert.deepEqual(g.readDevicePoll(400, { error: 'slow_down' }), { wait: true, slower: true });
  assert.match(g.readDevicePoll(400, { error: 'expired_token' }).stop, /expired/);
  assert.match(g.readDevicePoll(400, { error: 'authorization_declined' }).stop, /declined/);
  assert.deepEqual(g.readDevicePoll(200, { access_token: 'a', refresh_token: 'r', expires_in: 3599 }), { done: { accessToken: 'a', refreshToken: 'r', expiresIn: 3599 } });
});

test('events go in local time with the zone; read back as UTC; series marked', () => {
  const ev = readEventParams({ title: 'Dentist', start: '2026-12-10 09:30', durationMinutes: 45, location: 'Haifa' }, now);
  const b = g.eventBody(ev, 'Asia/Jerusalem');
  assert.deepEqual(b.start, { dateTime: '2026-12-10T09:30:00', timeZone: 'Asia/Jerusalem' });
  assert.deepEqual(b.end, { dateTime: '2026-12-10T10:15:00', timeZone: 'Asia/Jerusalem' });
  assert.deepEqual(b.location, { displayName: 'Haifa' });
  assert.equal(b.isAllDay, false);
  const p = g.calendarViewPath(Date.UTC(2026, 11, 9), Date.UTC(2026, 11, 10));
  assert.match(p, /startDateTime=2026-12-09T00%3A00%3A00.000Z/);
  const found = g.parseEvents({ value: [
    { id: '1', subject: 'Standup', start: { dateTime: '2026-12-10T07:00:00.0000000' }, end: { dateTime: '2026-12-10T07:15:00.0000000' }, type: 'occurrence' },
    { id: '2', subject: 'Lunch', start: { dateTime: '2026-12-10T10:00:00.0000000' }, end: { dateTime: '2026-12-10T11:00:00.0000000' }, type: 'singleInstance', location: { displayName: 'Cafe' } },
  ] });
  assert.equal(found[0].recurring, true);
  assert.equal(found[1].recurring, false);
  assert.equal(found[1].start, '2026-12-10T10:00:00.000Z');
  assert.equal(found[1].location, 'Cafe');
});

test('To Do tasks, mail and errors', () => {
  const t = g.taskBody(readTaskParams({ title: 'Pay', due: '2026-12-10 18:00', priority: 'medium' }, now), 'Asia/Jerusalem');
  assert.deepEqual(t.dueDateTime, { dateTime: '2026-12-10T00:00:00', timeZone: 'Asia/Jerusalem' });
  assert.equal(t.isReminderOn, true);
  assert.equal(t.importance, 'normal');
  assert.equal(g.taskBody(readTaskParams({ title: 'x' }, now), 'UTC').dueDateTime, undefined);
  assert.deepEqual(g.parseTasks({ value: [{ id: 'a', title: 'Open', status: 'notStarted' }, { id: 'b', title: 'Done', status: 'completed' }] }, 'Tasks').map((x) => x.id), ['a']);
  assert.match(g.mailPath(50, true), /%24top=20/);
  assert.match(g.mailPath(5, true), /isRead\+eq\+false/);
  assert.equal(g.parseMail({ value: [{ from: { emailAddress: { name: 'Dani' } }, subject: 'Hi', isRead: false }] })[0].unread, true);
  assert.match(g.graphError(401, {}), /expired/);
  assert.match(g.graphError(400, { error: { message: 'Bad thing' } }), /Bad thing/);
});
