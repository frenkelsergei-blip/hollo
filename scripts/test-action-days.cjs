// The day you named wins over the model's date
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { requestedDay, alignToRequestedDay } = require('../dist-electron/engine/actionDays');

const NOW = new Date(2026, 11, 15, 10, 0); // Tuesday

test('one day named', () => {
  assert.equal(requestedDay('תקבע לי פגישה עם דני ביום חמישי ב-14:00', NOW), '2026-12-17');
  assert.equal(requestedDay('Book a haircut on Friday at 10:30', NOW), '2026-12-18');
  assert.equal(requestedDay('תזכיר לי אם יוסי לא חוזר אליי עד מחר ב-12', NOW), '2026-12-16');
  assert.equal(requestedDay('מחרתיים ב-9', NOW), '2026-12-17');
  assert.equal(requestedDay('תזכיר לי ב-20/12 לשלם', NOW), '2026-12-20');
  assert.equal(requestedDay('ביום שלישי הבא', NOW), '2026-12-22');
});

test('none, or more than one, or counted from something else', () => {
  assert.equal(requestedDay('Move the dentist appointment to 16:00', NOW), null);
  assert.equal(requestedDay('Remind me tomorrow about Thursday\'s meeting', NOW), null);
  assert.equal(requestedDay('ביום חמישי בשבוע הבא', NOW), null);
  assert.equal(requestedDay('a day before the Friday party', NOW), null);
});

test('the date moves, the time and the range stay', () => {
  const p = { title: 'Dani', start: '2026-12-15 14:00', end: '2026-12-15 15:00' };
  assert.equal(alignToRequestedDay(p, 'פגישה עם דני ביום חמישי ב-14:00', NOW), true);
  assert.deepEqual(p, { title: 'Dani', start: '2026-12-17 14:00', end: '2026-12-17 15:00' });
  const q = { at: '2026-12-16 12:00' };
  assert.equal(alignToRequestedDay(q, 'עד מחר ב-12', NOW), false);
  assert.equal(alignToRequestedDay({ text: 'x' }, 'ביום חמישי', NOW), false);
});

test('a calendar look-up by day moves too', () => {
  const p = { day: '2026-12-24' };
  assert.equal(alignToRequestedDay(p, 'תקבע לי פגישה עם דני ביום חמישי ב-14:00', NOW), true);
  assert.equal(p.day, '2026-12-17');
});
