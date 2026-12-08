const assert = require('node:assert/strict');
const { test } = require('node:test');
const { resolveDay, eventDay } = require('../dist-electron/engine/eventDates');

const at = (y, m, d, h = 9) => new Date(y, m - 1, d, h, 14).getTime();
const mon = at(2026, 12, 7); // Monday 7 Dec 2026
const tue = at(2026, 12, 8); // Tuesday 8 Dec 2026

test('tomorrow / today count from the day the message was sent', () => {
  assert.equal(resolveDay('מחר ב-16:00', mon).date, '2026-12-08');
  assert.equal(resolveDay('מחר ב-16:00', tue).date, '2026-12-09');
  assert.equal(resolveDay('היום ב-16:00', tue).date, '2026-12-08');
  assert.equal(resolveDay('הערב', tue).date, '2026-12-08');
  assert.equal(resolveDay('מחרתיים', mon).date, '2026-12-09');
  assert.equal(resolveDay('tomorrow at 4pm', mon).date, '2026-12-08');
});

test('weekdays: the next one on or after the sent day', () => {
  assert.equal(resolveDay('ביום שישי ב-16:30', tue).date, '2026-12-11');
  assert.equal(resolveDay('יום שלישי', tue).date, '2026-12-08');
  assert.equal(resolveDay('יום שלישי הבא', tue).date, '2026-12-15');
  assert.equal(resolveDay('on Sunday', tue).date, '2026-12-13');
  assert.equal(resolveDay('ילד שני מביא עוגה', tue), null); // "second", not Monday
});

test('explicit dates win and get the right year', () => {
  assert.equal(resolveDay('ב-12.12 בשעה 16:00', tue).date, '2026-12-12');
  assert.equal(resolveDay('3/1', tue).date, '2027-01-03');
  assert.equal(resolveDay('12 בדצמבר', tue).date, '2026-12-12');
  assert.equal(resolveDay('Dec 20', tue).date, '2026-12-20');
  assert.equal(resolveDay('16:00', tue), null);
});

test('eventDay: words first, then a sane model date, never a date before the message', () => {
  assert.equal(eventDay({ said: 'היום ב-16:00', modelDate: '2026-12-09', sentAt: tue }).date, '2026-12-08');
  assert.equal(eventDay({ said: '', text: 'מסיבת חנוכה מחר ב-16:00 בבית העם', modelDate: '2026-12-09', sentAt: mon }).date, '2026-12-08');
  assert.equal(eventDay({ said: '16:00', modelDate: '2026-12-10', sentAt: tue }).date, '2026-12-10');
  assert.equal(eventDay({ said: '16:00', modelDate: '2026-12-01', sentAt: tue }), null);
});

test('a forwarded poster: the written date beats a stale "מחר!!" (sent the day of the party)', () => {
  const text = '*מחר!!* 🕎🎪 מסיבת חנוכה במושב! 🎪🕎 ביום שלישי, 8.12, בבית העם, בית לחם הגלילית: 🎨 16:00 יצירות 🤹 17:00 מופע קרקס מטורף עם קרקס לוקי 🍩 18:00 סופגניות והדלקת נרות נשמח לראותכם!';
  const sentAt = new Date(2026, 11, 8, 9, 13).getTime();
  assert.equal(eventDay({ said: '*מחר!!*', text, modelDate: '2026-12-09', sentAt }).date, '2026-12-08');
  assert.equal(eventDay({ said: 'ביום שלישי, 8.12', text, modelDate: '2026-12-09', sentAt }).date, '2026-12-08');
  assert.equal(eventDay({ said: '', text, modelDate: '2026-12-09', sentAt }).date, '2026-12-08');
});

test('several dates in one message: the quoted words decide', () => {
  const text = 'ב-10.12 אסיפת הורים, וב-14.12 טיול';
  assert.equal(eventDay({ said: 'ב-14.12', text, sentAt: tue }).date, '2026-12-14');
  assert.equal(eventDay({ said: 'טיול', text, modelDate: '2026-12-14', sentAt: tue }).date, '2026-12-14');
  assert.equal(eventDay({ said: 'טיול', text, modelDate: '2026-12-15', sentAt: tue }), null);
});
