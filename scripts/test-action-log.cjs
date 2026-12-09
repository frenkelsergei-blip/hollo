const assert = require('node:assert/strict');
const { test } = require('node:test');
const log = require('../dist-electron/engine/actionLog');

const DAY = 86_400_000;
const now = new Date(2026, 11, 9, 12, 0).getTime();

test('only actions that changed something are kept, not small ones', () => {
  assert.equal(log.shouldLog('whatsapp', 'send_message', 'send'), true);
  assert.equal(log.shouldLog('mac_system', 'cancel_event', 'destructive'), true);
  assert.equal(log.shouldLog('mac_system', 'calendar_events', 'read'), false);
  assert.equal(log.shouldLog('mac_system', 'media', 'write'), false);
  assert.equal(log.shouldLog('mac_system', 'clipboard_write', 'write'), false);
});

test('kept for 30 days, at most 500, summaries clipped', () => {
  let list = [{ id: 'old', at: now - 31 * DAY, connector: 'x', action: 'y', permission: 'write', ok: true, summary: 'old' }];
  list = log.addLogEntry(list, { at: now, connector: 'whatsapp', action: 'send_message', permission: 'send', ok: true, summary: 'Sent  a\nmessage ' + 'x'.repeat(400) });
  assert.equal(list.length, 1);
  assert.equal(list[0].summary.length, 240);
  assert.match(list[0].summary, /^Sent a message x/);
  for (let i = 0; i < 520; i++) list = log.addLogEntry(list, { at: now + i, connector: 'c', action: 'a', permission: 'write', ok: true, summary: `n${i}` });
  assert.equal(list.length, log.ACTION_LOG_MAX);
  assert.equal(list.at(-1).summary, 'n519');
});

test('between two times, newest first, matching words; text for the model', () => {
  const list = [
    { id: '1', at: now - 2 * DAY, connector: 'mac_system', action: 'add_event', permission: 'write', ok: true, summary: 'Added "Dentist" to Apple Calendar' },
    { id: '2', at: now - 60_000, connector: 'whatsapp', action: 'send_message', permission: 'send', ok: true, summary: 'Sent a WhatsApp message to Dani' },
    { id: '3', at: now - 30_000, connector: 'email', action: 'send_email', permission: 'send', ok: false, summary: 'Could not send the email to Dani' },
  ];
  const today = log.logBetween(list, now - 12 * 3_600_000, now + 1);
  assert.deepEqual(today.map((e) => e.id), ['3', '2']);
  assert.deepEqual(log.logBetween(list, 0, now + 1, 'dentist').map((e) => e.id), ['1']);
  assert.deepEqual(log.logBetween(list, 0, now + 1, 'dani whatsapp').map((e) => e.id), ['2']);
  const text = log.logText(today, false);
  assert.match(text, /^- 2026-12-09 11:59 \(failed\) Could not send/);
  assert.match(log.logText([], true), /לא עשיתי/);
});
