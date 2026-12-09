const assert = require('node:assert/strict');
const { test } = require('node:test');
const { parseDndIntent, dndActive, passesDnd, heldSummary, untilText, addHeld } = require('../dist-electron/engine/dnd');
const { deliver } = require('../dist-electron/engine/deliver');

// Wednesday 9 Dec 2026, 14:00
const NOW = new Date(2026, 11, 9, 14, 0);
const at = (d, h, m = 0) => new Date(2026, 11, d, h, m).getTime();
const until = (t) => parseDndIntent(t, NOW, '06:30')?.until;

test('starting it: for a while, until a time, until tomorrow', () => {
  assert.equal(until("don't disturb me for 2 hours"), at(9, 16));
  assert.equal(until('do not disturb for 30 minutes'), at(9, 14, 30));
  assert.equal(until('focus mode for an hour'), at(9, 15));
  assert.equal(until('do not disturb until 17:30'), at(9, 17, 30));
  assert.equal(until('do not disturb until 5'), at(9, 17), '"until 5" in the afternoon is 17:00');
  assert.equal(until('dnd until tomorrow'), at(10, 6, 30), 'until your wake time');
  assert.equal(until('אל תפריע לי שעתיים'), at(9, 16));
  assert.equal(until('אל תפריע לי עד 5'), at(9, 17));
  assert.equal(until('אל תפריע לי עד השעה 18:15'), at(9, 18, 15));
  assert.equal(until('אל תפריע לי חצי שעה'), at(9, 14, 30));
  assert.equal(until('מצב אל תפריע ל-3 שעות'), at(9, 17));
  assert.equal(until('אל תפריע לי עד מחר'), at(10, 6, 30));
  assert.equal(until('do not disturb'), at(9, 15), 'an hour by default');
});

test('ending it, asking about it, and what is not about it', () => {
  for (const t of ['end do not disturb', 'you can disturb me now', 'dnd off', 'אפשר להפריע', 'בטל את מצב אל תפריע', 'תכבה מצב ריכוז']) assert.deepEqual(parseDndIntent(t, NOW), { action: 'off' }, t);
  assert.deepEqual(parseDndIntent('is dnd on?', NOW), { action: 'status' });
  for (const t of ['what is do not disturb?', 'מה זה מצב אל תפריע', 'remind me at 5', 'Please write an email to Dana saying I am in focus mode until the end of the week and will answer on Sunday morning']) assert.equal(parseDndIntent(t, NOW), null, t);
});

test('what comes through: reminders, timers and urgent things only', () => {
  assert.equal(passesDnd('reminder'), true);
  assert.equal(passesDnd('timer'), true);
  assert.equal(passesDnd('inbox', true), true);
  for (const k of ['routine', 'watch', 'helper', 'plugin', 'brief', 'inbox']) assert.equal(passesDnd(k), false, k);
  assert.equal(dndActive({ until: at(9, 15), startedAt: 0, held: [] }, NOW.getTime()), true);
  assert.equal(dndActive({ until: at(9, 13), startedAt: 0, held: [] }, NOW.getTime()), false);
  assert.equal(dndActive(undefined, NOW.getTime()), false);
});

test('deliver holds everything else, and nothing reaches Telegram', () => {
  const held = [];
  const got = { desktop: [], telegram: [] };
  const deps = {
    quietHours: () => ({ from: '23:00', to: '07:00' }),
    desktop: (x) => got.desktop.push(x.kind),
    phone: () => undefined,
    telegram: async (t) => got.telegram.push(t),
    now: () => NOW,
    dnd: () => true,
    hold: (d) => held.push(d.kind),
  };
  assert.deepEqual(deliver({ kind: 'watch', title: 'Rome', body: 'Under $300' }, deps), { desktop: false, sound: false, phone: false, telegram: false, held: true });
  deliver({ kind: 'routine', title: 'Weekly plan', body: 'x' }, deps);
  deliver({ kind: 'reminder', title: 'Reminder', body: 'Call mom' }, deps);
  deliver({ kind: 'inbox', title: 'Security alert', body: 'New sign-in', urgent: true, telegram: null }, deps);
  assert.deepEqual(held, ['watch', 'routine']);
  assert.deepEqual(got.desktop, ['reminder', 'inbox']);
  assert.deepEqual(got.telegram, ['Call mom']);
});

test('the summary at the end, grouped', () => {
  let held = [];
  for (const [kind, title] of [['inbox', '2 emails waiting'], ['routine', 'Weekly plan'], ['routine', 'News digest'], ['helper', 'Zip']]) held = addHeld(held, { kind, title, body: '', at: 1 });
  const en = heldSummary(held, false);
  assert.equal(en.title, 'While you were focused: 4 things');
  assert.equal(en.body, 'Email: 2 emails waiting\nRoutines (2): Weekly plan, News digest\nHelpers: Zip');
  assert.equal(heldSummary(held.slice(0, 1), true).title, 'בזמן שהיית בריכוז: דבר אחד');
  assert.equal(untilText(at(9, 16, 30), true, NOW), 'עד 16:30');
  assert.equal(untilText(at(10, 7), false, NOW), 'until tomorrow 07:00');
  for (let i = 0; i < 60; i++) held = addHeld(held, { kind: 'routine', title: `r${i}`, body: '', at: i });
  assert.equal(held.length, 50);
});
