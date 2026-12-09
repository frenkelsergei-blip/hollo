const assert = require('node:assert/strict');
const { test } = require('node:test');
const { planDelivery, deliver } = require('../dist-electron/engine/deliver');

const run = (d, { quiet = false, at = new Date(2026, 11, 9, quiet ? 2 : 14, 0) } = {}) => {
  const got = { desktop: [], phone: [], telegram: [] };
  const plan = deliver(d, {
    quietHours: () => ({ from: '23:00', to: '07:00' }),
    desktop: (x, sound) => got.desktop.push({ title: x.title, sound }),
    phone: (x) => got.phone.push(x.kind),
    telegram: async (t) => got.telegram.push(t),
    now: () => at,
  });
  return { plan, got };
};

test('a reminder or timer you set always comes, in quiet hours too, with sound and on Telegram', () => {
  for (const kind of ['reminder', 'timer']) {
    const { got } = run({ kind, title: 'Reminder', body: 'Wake up', telegram: '⏰ Wake up' }, { quiet: true });
    assert.deepEqual(got.desktop, [{ title: 'Reminder', sound: true }], kind);
    assert.deepEqual(got.phone, [kind]);
    assert.deepEqual(got.telegram, ['⏰ Wake up']);
  }
});

test('routines reach Telegram when you are away, and are filed quietly in quiet hours', () => {
  const day = run({ kind: 'routine', title: 'Weekly plan', body: 'Your week…' });
  assert.equal(day.got.desktop.length, 1);
  assert.equal(day.got.desktop[0].sound, false);
  assert.deepEqual(day.got.telegram, ['Your week…']);
  const night = run({ kind: 'routine', title: 'Weekly plan', body: 'Your week…' }, { quiet: true });
  assert.deepEqual(night.got, { desktop: [], phone: [], telegram: [] });
});

test('the brief comes in quiet hours but never goes to Telegram; private text never leaves', () => {
  const brief = run({ kind: 'brief', title: 'Morning', body: 'Good morning', telegram: 'x' }, { quiet: true });
  assert.equal(brief.got.desktop.length, 1);
  assert.deepEqual(brief.got.telegram, []);
  const priv = run({ kind: 'routine', title: 'Chats', body: 'from your chats', telegram: null });
  assert.deepEqual(priv.got.telegram, []);
});

test('watches and helpers still reach Telegram at night, but stay silent here', () => {
  for (const kind of ['watch', 'helper']) {
    const { got } = run({ kind, title: 'Rome flights', body: 'Under $300' }, { quiet: true });
    assert.deepEqual(got.desktop, [], kind);
    assert.deepEqual(got.phone, []);
    assert.deepEqual(got.telegram, ['Under $300']);
  }
  assert.deepEqual(planDelivery('plugin', { quiet: false, hasTelegramText: true }), { desktop: true, sound: false, phone: true, telegram: false });
});

test('no delivery set up: nothing happens', () => {
  assert.equal(deliver({ kind: 'reminder', title: 'x', body: 'y' }, null), null);
});
