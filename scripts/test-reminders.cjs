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

// ---------- Repeating reminders ----------
const { readRepeat, nextAt, firstAt, repeatText, readDays } = require('../dist-electron/engine/reminders');

test('days in English and Hebrew', () => {
  assert.deepEqual(readDays(['sun', 'Tuesday']), [0, 2]);
  assert.deepEqual(readDays('ראשון ושלישי'), [0, 2]);
  assert.deepEqual(readDays('mon,wed,fri'), [1, 3, 5]);
  assert.equal(readDays('someday'), null);
});

test('"every Sunday at 20:00, put the bins out", set on a Tuesday: first is Sunday, then every week', () => {
  const req = readReminderParams({ text: 'לשים את הפח', at: '20:00', repeat: 'weekly', days: ['sun'] }, NOW);
  assert.equal(req.at, at(13, 20, 0), 'Sunday 13 Dec');
  assert.deepEqual(req.repeat, { every: 'week', days: [0] });
  const r = newReminder(req, { now: NOW.getTime() });
  assert.equal(setText(r, NOW), 'אזכיר לך כל יום ראשון ב־20:00, בפעם הראשונה ביום ראשון 13.12 ב־20:00: לשים את הפח');
  assert.equal(nextAt(r.repeat, r.at, r.at), at(20, 20, 0));
});

test('daily, weekdays by language, monthly on the 31st, yearly', () => {
  const daily = readReminderParams({ text: 'Vitamins', at: '07:30', repeat: 'daily' }, NOW);
  assert.equal(daily.at, at(9, 7, 30));
  assert.equal(nextAt(daily.repeat, daily.at, daily.at), at(10, 7, 30));
  assert.equal(repeatText(daily.repeat, daily.at, false), 'every day at 07:30');

  const he = readReminderParams({ text: 'לקחת ויטמין', at: '07:00', repeat: 'weekdays' }, NOW);
  assert.deepEqual(he.repeat.days, [0, 1, 2, 3, 4], 'Sunday to Thursday in Hebrew');
  assert.equal(repeatText(he.repeat, he.at, true), 'בימים ראשון עד חמישי ב־07:00');
  // Thursday 10 Dec → next is Sunday 13 Dec (skips Fri, Sat)
  assert.equal(nextAt(he.repeat, at(10, 7, 0), at(10, 7, 0)), at(13, 7, 0));
  const en = readReminderParams({ text: 'Standup', at: '09:00', repeat: 'weekdays' }, NOW);
  assert.deepEqual(en.repeat.days, [1, 2, 3, 4, 5]);

  const rent = readReminderParams({ text: 'Pay rent', at: '2026-12-31 09:00', repeat: 'monthly' }, NOW);
  assert.equal(rent.repeat.dayOfMonth, 31);
  const jan = nextAt(rent.repeat, rent.at, rent.at);
  assert.equal(jan, new Date(2027, 0, 31, 9, 0).getTime());
  assert.equal(nextAt(rent.repeat, rent.at, jan), new Date(2027, 1, 28, 9, 0).getTime(), 'the last day in February');

  const bday = readReminderParams({ text: 'Mom birthday', at: '2027-03-02 09:00', repeat: 'yearly' }, NOW);
  assert.equal(nextAt(bday.repeat, bday.at, bday.at), new Date(2028, 2, 2, 9, 0).getTime());
});

test('intervals: every 3 hours, skipping quiet hours; not more often than 15 minutes', () => {
  const water = readReminderParams({ text: 'Drink water', repeat: 'every 3 hours' }, NOW);
  assert.equal(water.repeat.minutes, 180);
  assert.equal(water.at, NOW.getTime() + 180 * 60000);
  // 22:31 + 3h = 01:31 is in quiet hours 23:00–07:00 → 04:31 also → 07:31
  const n = nextAt(water.repeat, NOW.getTime(), NOW.getTime(), { from: '23:00', to: '07:00' });
  assert.equal(n, at(9, 7, 31));
  assert.equal(repeatText(water.repeat, water.at, true), 'כל 3 שעות');
  assert.match(readReminderParams({ text: 'x', repeat: 'every 5 minutes' }, NOW).error, /15 minutes/);
  assert.equal(readReminderParams({ text: 'x', everyHours: 2 }, NOW).repeat.minutes, 120);
});

test('a past clock time on a repeat moves on instead of failing; until stops it; bad repeats explain', () => {
  const r = readReminderParams({ text: 'Bins', at: '2026-12-08 08:00', repeat: 'daily' }, NOW);
  assert.equal(r.at, at(9, 8, 0));
  const until = readReminderParams({ text: 'Antibiotics', at: '08:00', repeat: 'daily', until: '2026-12-10' }, NOW);
  assert.equal(nextAt(until.repeat, until.at, until.at), at(10, 8, 0));
  assert.equal(nextAt(until.repeat, until.at, at(10, 8, 0)), null);
  assert.match(readReminderParams({ text: 'x', at: '08:00', repeat: 'sometimes' }, NOW).error, /how often/);
  assert.equal(readReminderParams({ text: 'x', at: '08:00', repeat: 'once' }, NOW).repeat, undefined);
  assert.equal(firstAt({ every: 'week', days: [3] }, at(9, 8, 0), NOW.getTime()), at(9, 8, 0), 'Wednesday fits as is');
});

test('the model is told the time zone and offset', () => {
  const { localZoneText } = (() => { try { return require('../dist-electron/engine/modelRouter'); } catch { return {}; } })();
  if (!localZoneText) return; // needs Electron in this environment
  assert.match(localZoneText(new Date(2026, 11, 9, 12)), /^time zone .+, UTC[+-]\d{2}:\d{2}$/);
});

test('reminder requests are read in code: the live-test cases', () => {
  const { parseReminderIntent } = require('../dist-electron/engine/reminders');
  const p = (s) => parseReminderIntent(s, NOW);
  assert.deepEqual(p('Remind me half an hour before Arsenal vs Real Madrid (tomorrow at 22:00)'), { text: 'Arsenal vs Real Madrid', at: at(9, 21, 30), eventAt: at(9, 22, 0) });
  assert.deepEqual(p('Remind me half an hour before the test tomorrow at 22:00'), { text: 'test', at: at(9, 21, 30), eventAt: at(9, 22, 0) });
  assert.deepEqual(p('Remind me in 2 minutes to test'), { text: 'test', at: NOW.getTime() + 2 * 60000, eventAt: undefined });
  assert.deepEqual(p('remind me at 23:39 today'), { text: 'Reminder', at: at(8, 23, 39), eventAt: undefined });
  assert.deepEqual(p('Hollo, remind me to call mom tomorrow at 9am'), { text: 'call mom', at: at(9, 9, 0), eventAt: undefined });
  assert.deepEqual(p('remind me at 7:15 to take the pills'), { text: 'take the pills', at: at(9, 7, 15), eventAt: undefined }, 'passed today: tomorrow');
  assert.deepEqual(p('can you remind me in an hour and a half about the oven'), { text: 'oven', at: NOW.getTime() + 90 * 60000, eventAt: undefined });
});

test('Hebrew reminder requests', () => {
  const { parseReminderIntent } = require('../dist-electron/engine/reminders');
  const p = (s) => parseReminderIntent(s, NOW);
  assert.deepEqual(p('תזכיר לי חצי שעה לפני המשחק של ארסנל מחר ב-22:00'), { text: 'המשחק של ארסנל', at: at(9, 21, 30), eventAt: at(9, 22, 0) });
  assert.deepEqual(p('תזכיר לי בעוד 10 דקות להוציא את הכביסה'), { text: 'להוציא את הכביסה', at: NOW.getTime() + 10 * 60000, eventAt: undefined });
  assert.deepEqual(p('תזכיר לי מחר ב-9 להתקשר לאמא'), { text: 'להתקשר לאמא', at: at(9, 9, 0), eventAt: undefined });
  assert.deepEqual(p('תזכירי לי בשעה 23:00 על הפגישה'), { text: 'הפגישה', at: at(8, 23, 0), eventAt: undefined });
  assert.deepEqual(p('תזכיר לי בעוד שעתיים'), { text: 'תזכורת', at: NOW.getTime() + 120 * 60000, eventAt: undefined });
});

test('what is not a one-time reminder at a time is left to the model', () => {
  const { parseReminderIntent } = require('../dist-electron/engine/reminders');
  for (const s of [
    'remind me what we talked about yesterday',
    'can you remind me how the router works',
    'remind me every Sunday to check',
    'תזכיר לי מה אמרנו על הטיסה',
    'remind me in Hebrew',
    'what time is the game tomorrow at 22:00',
    'set a timer for 10 minutes',
    'remind me half an hour before the game',
  ]) assert.equal(parseReminderIntent(s, NOW), null, s);
});

test('a model that subtracted "minutes before" itself is corrected; a right one is kept', () => {
  const { fixDoubleOffset, claimsReminderSet } = require('../dist-electron/engine/reminders');
  const user = 'Remind me half an hour before the test tomorrow at 22:00';
  assert.equal(fixDoubleOffset({ text: 't', at: '2026-12-09 21:30', minutesBefore: 30 }, user, NOW).at, at(9, 22, 0));
  assert.equal(fixDoubleOffset({ text: 't', at: '2026-12-09 22:00', minutesBefore: 30 }, user, NOW).at, '2026-12-09 22:00');
  assert.equal(fixDoubleOffset({ text: 't', at: '2026-12-09 21:30' }, user, NOW).at, '2026-12-09 21:30');
  assert.equal(claimsReminderSet("Done. I'll remind you at 21:30."), true);
  assert.equal(claimsReminderSet('בסדר, אזכיר לך מחר.'), true);
  assert.equal(claimsReminderSet('The game starts at 22:00.'), false);
});

test('the live-test repeats are read in code (a local model answered them with words and no tool call)', () => {
  const { parseReminderIntent, readReminderParams } = require('../dist-electron/engine/reminders');
  const cases = [
    ['Remind me every Sunday at 20:00 to check', 'check', { every: 'week', days: [0] }, at(13, 20, 0)],
    ['תזכיר לי כל יום ראשון ב-20:00 לבדוק', 'לבדוק', { every: 'week', days: [0] }, at(13, 20, 0)],
    ['תזכיר לי כל יום חמישי בשעה 17:00 להוציא זבל', 'להוציא זבל', { every: 'week', days: [4] }, at(10, 17, 0)],
    ['תזכיר לי בימי ראשון ורביעי ב-18:00 חוג', 'חוג', { every: 'week', days: [0, 3] }, at(9, 18, 0)],
    ['remind me every Monday and Thursday at 9 to send the report', 'send the report', { every: 'week', days: [1, 4] }, at(10, 9, 0)],
    ['remind me on Fridays at 14:00 to water the plants', 'water the plants', { every: 'week', days: [5] }, at(11, 14, 0)],
    ['remind me every day at 8 to drink water', 'drink water', { every: 'day' }, at(9, 8, 0)],
    ['תזכיר לי כל יום ב-8 לשתות מים', 'לשתות מים', { every: 'day' }, at(9, 8, 0)],
    ['תזכיר לי בימי חול ב-7 לקחת ויטמין', 'לקחת ויטמין', { every: 'week', days: [0, 1, 2, 3, 4] }, at(9, 7, 0)],
    ['remind me on weekdays at 7:30 to leave', 'leave', { every: 'week', days: [1, 2, 3, 4, 5] }, at(9, 7, 30)],
    ['תזכיר לי כל שעתיים לשתות מים', 'לשתות מים', { every: 'minutes', minutes: 120 }, NOW.getTime() + 120 * 60_000],
    ['remind me every 3 hours to stretch', 'stretch', { every: 'minutes', minutes: 180 }, NOW.getTime() + 180 * 60_000],
  ];
  for (const [s, text, repeat, when] of cases) {
    const r = parseReminderIntent(s, NOW);
    assert.ok(r, s);
    assert.equal(r.text, text, s);
    assert.deepEqual(r.repeat, repeat, s);
    assert.equal(r.at, when, s);
    // and it goes through the same params check the model's remind_at does
    const back = readReminderParams({ text: r.text, at: r.at, repeat: r.repeat }, NOW);
    assert.deepEqual(JSON.parse(JSON.stringify(back.repeat)), repeat, s);
    assert.equal(back.at, when, s);
  }
});

test('rarer repeats are still left to the model', () => {
  const { parseReminderIntent } = require('../dist-electron/engine/reminders');
  for (const s of ['תזכיר לי כל חודש ב-1 ב-9:00 לשלם שכירות', 'remind me monthly at 9:00 to pay rent', 'תזכיר לי פעם בשבוע ב-10 להתקשר לסבתא', 'remind me every Sunday to check', 'remind me every 5 minutes to breathe', 'remind me every day in 10 minutes']) {
    assert.equal(parseReminderIntent(s, NOW), null, s);
  }
  assert.ok(parseReminderIntent('תזכיר לי מחר ב-9 להתקשר לרופא', NOW), 'one-time still read in code');
});

test('"if Dani doesn\'t reply" is a reply follow-up: not a plain reminder, kept one-time, said clearly', () => {
  const r = require('../dist-electron/engine/reminders');
  for (const s of ["remind me if Dani doesn't reply by 18:00", 'let me know if the landlord hasn\'t answered by tomorrow', 'תזכיר לי אם דני לא עונה עד 18:00', 'תזכיר לי מחר אם אמא לא חזרה אליי', 'אם אין עדיין תשובה מהבנק מחר ב-9 תזכיר לי']) {
    assert.ok(r.NO_REPLY_RE.test(s), s);
  }
  for (const s of ['remind me to reply to Dani at 18:00', 'תזכיר לי לענות לדני ב-18:00', 'תזכיר לי מחר ב-9 לשלם חשבון']) assert.ok(!r.NO_REPLY_RE.test(s), s);
  assert.equal(r.parseReminderIntent('תזכיר לי אם דני לא עונה עד 18:00', NOW), null);
  assert.notEqual(r.parseReminderIntent('תזכיר לי ב-23:30 לענות לדני', NOW), null);

  const req = readReminderParams({ text: 'דני לא ענה על החוזה', at: '2026-12-09 18:00', unlessReplyFrom: 'דני' }, NOW);
  assert.equal(req.unlessReplyFrom, 'דני');
  assert.match(readReminderParams({ text: 'x', at: '2026-12-09 18:00', repeat: 'daily', unlessReplyFrom: 'Dani' }, NOW).error, /one-time/);
  const rem = newReminder(req, { now: NOW.getTime(), unlessReply: { chatId: 'c1', chatName: 'דני', source: 'whatsapp' } });
  assert.match(setText(rem, NOW), /^אם דני לא יענו עד/);
  assert.match(dueText(rem, rem.at), /אין עדיין תשובה מ־דני/);
  assert.match(r.repliedText(rem), /^דני ענו, אז לא הזכרתי/);

  const since = 1000;
  assert.equal(r.repliedAfter([{ fromMe: true, at: 2000 }, { fromMe: false, at: 500 }], since), false);
  assert.equal(r.repliedAfter([{ fromMe: true, at: 2000 }, { fromMe: false, at: 3000 }], since), true);
});

test('the game card button text is read as a reminder, and one set in a private chat is marked private', () => {
  const { parseReminderIntent } = require('../dist-electron/engine/reminders');
  const r = parseReminderIntent('Remind me half an hour before Real Ávila vs Real Madrid (tomorrow at 22:00).', NOW);
  assert.equal(r.text, 'Real Ávila vs Real Madrid');
  assert.equal(r.eventAt, at(9, 22, 0));
  assert.equal(r.at, at(9, 21, 30));
  assert.equal(newReminder(r, { now: NOW.getTime(), private: true }).private, true);
  assert.equal(newReminder(r, { now: NOW.getTime() }).private, undefined);
});
