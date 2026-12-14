const assert = require('node:assert/strict');
const { test } = require('node:test');
const { reminderIn, missedReminders, rewindCursors } = require('../dist-electron/engine/groupCues');

const SUN = new Date(2026, 11, 13, 18, 30).getTime(); // a Sunday
const day = (t) => reminderIn(t, SUN)?.date ?? null;

test('a reminder that names a day is found, also inside small talk', () => {
  assert.equal(day('ערב טוב 🌸 היה לנו יום מקסים היום, אפינו עוגיות. תודה לכולם! רק מזכירה לגבי יום חמישי 🙏'), '2026-12-17');
  assert.equal(day('תזכורת! ביום חמישי מסיימים ב-13:00'), '2026-12-17');
  assert.equal(day('ביום שלישי נא להגיע עם כובע'), '2026-12-15');
  assert.equal(day('נא להביא עד 16.12 חולצה לבנה'), '2026-12-16');
  assert.equal(day('Just reminding you about Thursday'), '2026-12-17');
});

test('small talk, a secretary and a reminder with no day are left alone', () => {
  assert.equal(day('היה כיף היום, נתראה מחר'), null);
  assert.equal(day('המזכירה לא תהיה ביום חמישי'), null);
  assert.equal(day('תזכורת: לשמור על ניקיון'), null);
  assert.equal(day('תודה על יום חמישי'), null);
  assert.equal(day('[photo]'), null);
});

test('a day that already has a card, a day gone by and your own message add nothing', () => {
  const msgs = [{ text: 'מזכירה לגבי יום חמישי', at: SUN }, { text: 'שוב מזכירה: יום חמישי', at: SUN + 1 }, { text: 'תזכורת ליום שלישי', at: SUN, fromMe: true }];
  assert.equal(missedReminders(msgs, [], '2026-12-13').length, 1);
  assert.equal(missedReminders(msgs, ['2026-12-17'], '2026-12-13').length, 0);
  assert.equal(missedReminders(msgs, [], '2026-12-18').length, 0);
});

test('reading again only moves watched groups back', () => {
  assert.deepEqual(rewindCursors({ a: 100, b: 20, c: 100 }, ['a', 'b', 'x'], 50), { a: 50, b: 20, c: 100 });
});
