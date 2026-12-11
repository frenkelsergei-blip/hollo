const assert = require('node:assert/strict');
const { test } = require('node:test');
const { eveningStart, eveningTimeText, isEvening, eveningDue, eveningFacts, plainSummary, isEveningSummaryRequest, localDay } = require('../dist-electron/engine/evening');
const { inSleepHours } = require('../dist-electron/engine/dailyRhythm');

// Wednesday 9 Dec 2026, 21:10 local
const NOW = new Date(2026, 11, 9, 21, 10);
const at = (d, h, m) => new Date(2026, 11, d, h, m).getTime();

test('companion sleep follows a complete schedule, including across midnight', () => {
  assert.equal(inSleepHours('23:00', '6:30', new Date(at(9, 22, 59))), false);
  assert.equal(inSleepHours('23:00', '6:30', new Date(at(9, 23, 0))), true);
  assert.equal(inSleepHours('23:00', '6:30', new Date(at(10, 3, 36))), true);
  assert.equal(inSleepHours('23:00', '6:30', new Date(at(10, 6, 30))), false);
  assert.equal(inSleepHours('09:00', '16:00', new Date(at(10, 12, 0))), true);
  assert.equal(inSleepHours(undefined, '6:30', new Date(at(10, 3, 36))), false);
  assert.equal(inSleepHours('23:60', '6:30', new Date(at(10, 3, 36))), false);
  assert.equal(inSleepHours('23:00', '23:00', new Date(at(10, 23, 0))), false);
});

test('the evening time: the one you set, else 1.5 h before sleep (18:00–23:00), else 21:00', () => {
  assert.equal(eveningTimeText({ eveningTime: '20:15' }), '20:15');
  assert.equal(eveningTimeText({ sleepTime: '23:30' }), '22:00');
  assert.equal(eveningTimeText({ sleepTime: '00:30' }), '23:00', 'after midnight: not later than 23:00');
  assert.equal(eveningTimeText({ sleepTime: '19:00' }), '18:00');
  assert.equal(eveningTimeText({}), '21:00');
  assert.equal(eveningTimeText({ eveningTime: 'soon' }), '21:00');
  assert.equal(eveningStart(undefined), 21 * 60);
});

test('due once an evening, only when on', () => {
  assert.equal(isEvening({}, NOW), true);
  assert.equal(isEvening({}, new Date(2026, 11, 9, 20, 59)), false);
  assert.equal(eveningDue({}, undefined, NOW), true);
  assert.equal(eveningDue({ eveningSummaryOn: false }, undefined, NOW), false);
  assert.equal(eveningDue({}, { date: localDay(NOW), text: 'x', at: 1, lang: 'en' }, NOW), false);
  assert.equal(eveningDue({}, { date: '2026-12-08', text: 'x', at: 1, lang: 'en' }, NOW), true, "yesterday's does not count");
});

test('facts: tomorrow, what is open, who waits (names only), reminders', () => {
  const { facts, plain } = eveningFacts({
    now: NOW,
    he: false,
    weather: 'Now 14°. Tomorrow 16°, rain 60%.',
    calendar: { source: 'Family hub', live: true, events: [
      { date: '2026-12-09', time: '16:00', title: 'School pickup' },
      { date: '2026-12-10', time: '11:00', title: 'Team sync' },
      { date: '2026-12-10', time: '09:30', title: 'Dentist' },
      { date: '2026-12-11', time: '08:00', title: 'Flight' },
    ], tasks: [{ title: 'Pay arnona' }, { title: 'Call the bank' }] },
    reminders: [
      { id: 'a', text: 'Take pills', at: at(9, 9, 0), createdAt: 1, status: 'done', firedAt: at(9, 9, 0) },
      { id: 'b', text: 'Bring passport', at: at(10, 8, 0), createdAt: 1, status: 'scheduled' },
      { id: 'c', text: 'Next week', at: at(16, 8, 0), createdAt: 1, status: 'scheduled' },
    ],
    inbox: [
      { id: '1', source: 'whatsapp', kind: 'reply_nudge', chatId: 'x', chatName: 'Mom', title: 'Mom waits', at: 1, status: 'new', createdAt: 1 },
      { id: '2', source: 'whatsapp', kind: 'reply_nudge', chatId: 'y', chatName: 'Old', title: 'Old', at: 1, status: 'done', createdAt: 1 },
    ],
    helpers: [],
    packages: [{ number: 'LX1', label: 'Headphones', status: 'Delivered', delivered: true, lastEventAt: at(9, 13, 0) }],
  });
  const all = facts.join('\n');
  assert.match(all, /today: 16:00 School pickup/);
  assert.match(all, /Tomorrow's calendar: 09:30 Dentist; 11:00 Team sync/);
  assert.doesNotMatch(all, /Flight/);
  assert.match(all, /first thing tomorrow is at 09:30 \(Dentist\)/);
  assert.match(all, /Pay arnona; Call the bank/);
  assert.match(all, /Reminders he got today: Take pills/);
  assert.match(all, /Reminders set for tomorrow: 08:00 Bring passport/);
  assert.doesNotMatch(all, /Next week/);
  assert.match(all, /waiting for his reply: Mom$/m);
  assert.doesNotMatch(all, /Old/);
  assert.match(all, /Headphones/);
  assert.match(plain.join(' '), /Tomorrow: Dentist at 09:30, Team sync at 11:00/);
});

test('with no model: a plain summary that ends on the question', () => {
  const night = new Date(2026, 11, 9, 21, 0);
  const he = plainSummary(true, 'סרגיי', ['מחר היומן שלך פנוי.'], night);
  assert.match(he, /^ערב טוב סרגיי\. מחר היומן שלך פנוי\. יש משהו שתרצה שאזכיר לך מחר\?$/);
  assert.match(plainSummary(false, undefined, [], night), /^Good evening\. A quiet day/);
  // asked for in the morning (live test: "Good evening" at 09:18)
  assert.match(plainSummary(false, undefined, [], new Date(2026, 11, 9, 9, 18)), /^Good morning\./);
  assert.match(plainSummary(true, undefined, [], new Date(2026, 11, 9, 14, 0)), /^צהריים טובים\./);
});

test('"summarize my day" asks for the summary; longer requests go to the model', () => {
  for (const t of ['Summarize my day', 'evening summary', 'Hollo, sum up my day please', 'how was my day?', 'סכם לי את היום', 'סיכום ערב', 'תסכם לי את היום שלי', 'איך היה היום שלי?', 'תקריא לי סיכום ערב']) {
    assert.equal(isEveningSummaryRequest(t), true, t);
  }
  for (const t of ['Summarize my emails', 'summarize the day in the news for me', 'סכם לי את המייל מדני', 'מה יש לי מחר']) {
    assert.equal(isEveningSummaryRequest(t), false, t);
  }
});
