// The everyday cases (tool-eval-cases.json) and the routes that run BEFORE the model: a request a
// route would steal from the model, or one it should catch and doesn't, fails here without a model.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { cases } = require('./tool-eval-cases.json');
const { parseReminderIntent } = require('../dist-electron/engine/reminders');
const { parseWatchIntent } = require('../dist-electron/engine/watches');

const NOW = new Date(2026, 11, 9, 10, 0);

test('the cases are well formed', () => {
  assert.ok(cases.length >= 25);
  for (const c of cases) {
    assert.equal(typeof c.say, 'string');
    assert.ok(Array.isArray(c.expect), c.say);
    for (const e of c.expect) assert.match(e, /^[a-z_0-9]+\.[a-z_0-9]+$/, c.say);
    for (const r of Object.values(c.params || {})) assert.doesNotThrow(() => new RegExp(r), c.say);
  }
});

test('the routes before the model take only what they should', () => {
  for (const c of cases) {
    const reminder = parseReminderIntent(c.say, NOW);
    const watch = parseWatchIntent(c.say);
    if (c.beforeModel === 'reminder') assert.ok(reminder, `reminder route should take: ${c.say}`);
    else assert.equal(reminder, null, `reminder route should leave to the model: ${c.say}`);
    if (c.beforeModel === 'watch') assert.ok(watch, `watch route should take: ${c.say}`);
    else if (c.notWatch || !c.expect.includes('watches.create_watch')) assert.ok(!watch || watch.action !== 'create', `watch route should leave to the model: ${c.say}`);
  }
});
