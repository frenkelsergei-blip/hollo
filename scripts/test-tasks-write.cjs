const assert = require('node:assert/strict');
const { test } = require('node:test');
const tw = require('../dist-electron/engine/tasksWrite');

const now = new Date(2026, 11, 9, 10, 0); // Wed 9 Dec 2026, 10:00 local
const at = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();

test('a to-do: a due day, a due time, or none; priority words in both languages', () => {
  const a = tw.readTaskParams({ title: 'לשלם חשמל', due: '2026-12-10', priority: 'דחוף' }, now);
  assert.equal(a.due, at(2026, 12, 10));
  assert.equal(a.dueHasTime, false);
  assert.equal(a.priority, 'high');
  const b = tw.readTaskParams({ title: 'Call the bank', due: '2026-12-10 18:00', list: 'Work' }, now);
  assert.equal(b.due, at(2026, 12, 10, 18));
  assert.equal(b.dueHasTime, true);
  assert.equal(b.list, 'Work');
  const c = tw.readTaskParams({ title: 'Buy milk' }, now);
  assert.equal(c.due, undefined);
  assert.equal(tw.readTaskParams({ title: 'Today', due: '2026-12-09' }, now).due, at(2026, 12, 9));
});

test('a to-do without words, with an unreadable or past due date, asks', () => {
  assert.match(tw.readTaskParams({}, now).error, /to-do say/);
  assert.match(tw.readTaskParams({ title: 'משהו', due: 'מתישהו' }, now).error, /לא הבנתי/);
  assert.match(tw.readTaskParams({ title: 'Old', due: '2026-12-01' }, now).error, /passed/);
});

test('picking the to-do to mark done', () => {
  const found = [
    { id: '1', list: 'Home', title: 'Pay electricity', due: '' },
    { id: '2', list: 'Home', title: 'Pay water', due: '2026-12-12T08:00:00.000Z' },
    { id: '3', list: 'Work', title: 'Send report', due: '2026-12-15T08:00:00.000Z' },
    { id: '4', list: 'Work', title: 'Send report', due: '2026-12-11T08:00:00.000Z' },
  ];
  assert.equal(tw.pickTask(found, 'electricity').task.id, '1');
  assert.equal(tw.pickTask(found, 'send report').task.id, '4');
  assert.match(tw.pickTask(found, 'pay').error, /several/);
  assert.match(tw.pickTask(found, 'יוגה').error, /לא מצאתי משימה/);
});

test('the scripts are valid and carry values safely', () => {
  const dayOnly = tw.readTaskParams({ title: 'Quote "x"', due: '2026-12-10', notes: 'a\nb', priority: 'low' }, now);
  const s = tw.macCreateTaskScript(dayOnly);
  assert.doesNotThrow(() => new Function(s));
  assert.match(s, /alldayDueDate: new Date\(/);
  assert.match(s, /priority: 9/);
  const timed = tw.macCreateTaskScript(tw.readTaskParams({ title: 'Call', due: '2026-12-10 18:00' }, now));
  assert.match(timed, /dueDate: new Date\(\d+\), remindMeDate/);
  for (const x of [tw.macFindTasksScript('My "list"'), tw.macCompleteTaskScript('x-apple-reminder://A', 'Home')]) assert.doesNotThrow(() => new Function(x));
  const ps = tw.outlookCreateTaskScript(tw.readTaskParams({ title: "Dani's gift", due: '2026-12-10 18:00', priority: 'high' }, now));
  assert.match(ps, /\$t\.Subject = 'Dani''s gift'/);
  assert.match(ps, /\$t\.Importance = 2/);
  assert.match(ps, /\$t\.ReminderTime = /);
  assert.doesNotMatch(tw.outlookCreateTaskScript(tw.readTaskParams({ title: 'x' }, now)), /DueDate/);
  assert.match(tw.outlookCompleteTaskScript("a'b"), /GetItemFromID\('a''b'\)/);
});

test('the cards name the to-do and its due day', () => {
  const c = tw.describeTaskAction('create_reminder', { title: 'לשלם ארנונה', due: '2026-12-10' }, now);
  assert.equal(c.label, 'משימה חדשה: לשלם ארנונה');
  assert.match(c.preview, /^עד: /);
  assert.equal(tw.describeTaskAction('complete_reminder', { title: 'Send report' }, now).label, 'Mark done: Send report');
});
