const assert = require('node:assert/strict');
const { test } = require('node:test');

// A store that behaves like the real one (updateState mutates the saved state), saved as JSON so a
// "restart" can load it again
let saved = null;
let state;
const fresh = () => ({ activeConversationId: 'conv-b', conversations: [
  { id: 'conv-a', title: 'Football', createdAt: 1, updatedAt: 1, messages: [] },
  { id: 'conv-b', title: 'Other', createdAt: 2, updatedAt: 2, messages: [] },
  { id: 'conv-p', title: 'Private', createdAt: 3, updatedAt: 3, messages: [], private: true },
], reminders: [] });
const store = { getState: () => state, updateState: (fn) => { fn(state); saved = JSON.stringify(state); } };
require.cache[require.resolve('../dist-electron/store')] = { exports: { getStore: () => store } };
const runner = require('../dist-electron/engine/reminderRunner');

test('a reminder is kept, survives a restart, and is delivered late into the chat it was set in', () => {
  state = fresh();
  const due = [];
  runner.startReminders({ onChange: () => undefined, onDue: (r, text) => due.push({ r, text }) });
  const r = runner.createReminder({ text: 'Arsenal vs Real Madrid', inMinutes: 1 }, 'conv-a');
  assert.equal(r.status, 'scheduled');
  runner.stopReminders(); // the app quits

  // Back an hour later: the saved reminder is still there and comes due at start
  state = JSON.parse(saved);
  state.reminders[0].at = Date.now() - 60 * 60_000;
  runner.startReminders({ onChange: () => undefined, onDue: (rem, text) => due.push({ r: rem, text }) });
  runner.stopReminders();
  assert.equal(due.length, 1);
  assert.match(due[0].text, /^Reminder: Arsenal vs Real Madrid\n\(This was due .*while the app was closed/);
  assert.equal(state.reminders[0].status, 'done');
  const msg = state.conversations.find((c) => c.id === 'conv-a').messages.at(-1);
  assert.equal(msg.reminder.status, 'due');
  assert.match(msg.content, /^It’s time ⏰\n\(This was due/);
  assert.equal(state.conversations.find((c) => c.id === 'conv-b').messages.length, 0);
});

test('delivered once only; a missing or private chat falls back to the active one; cancel stops it', () => {
  state = fresh();
  const due = [];
  runner.startReminders({ onChange: () => undefined, onDue: (r) => due.push(r.id) });
  const a = runner.createReminder({ text: 'From a private chat', inMinutes: 5 }, 'conv-p');
  const b = runner.createReminder({ text: 'Cancel me', inMinutes: 5 }, 'conv-a');
  assert.equal(runner.cancelReminder(b.id).status, 'cancelled');
  assert.equal(runner.cancelReminder(b.id), null, 'only once');
  runner.deliverDue(Date.now() + 6 * 60_000);
  runner.deliverDue(Date.now() + 7 * 60_000);
  runner.stopReminders();
  assert.deepEqual(due, [a.id]);
  assert.equal(state.conversations.find((c) => c.id === 'conv-p').messages.length, 0);
  assert.equal(state.conversations.find((c) => c.id === 'conv-b').messages.length, 1);
  assert.equal(state.conversations.find((c) => c.id === 'conv-a').messages.length, 0);
});

test('a reminder for a time that passed is refused, with a reason', () => {
  state = fresh();
  const out = runner.createReminder({ text: 'x', at: '2020-01-01 10:00' });
  assert.match(out.error, /already passed/);
  assert.equal(state.reminders.length, 0);
});

test('a repeating reminder is delivered once (even after missing several) and comes back next time', () => {
  state = fresh();
  state.privacy = {};
  const due = [];
  runner.startReminders({ onChange: () => undefined, onDue: (r, text) => due.push({ r, text }) });
  const r = runner.createReminder({ text: 'Vitamins', at: '07:30', repeat: 'daily' }, 'conv-a');
  assert.equal(r.repeat.every, 'day');
  runner.stopReminders();
  // Three days missed while the app was closed
  const first = state.reminders[0].at;
  state.reminders[0].at = first - 3 * 86400_000;
  runner.startReminders({ onChange: () => undefined, onDue: (rem, text) => due.push({ r: rem, text }) });
  runner.stopReminders();
  assert.equal(due.length, 1, 'one reminder, not three');
  const rem = state.reminders[0];
  assert.equal(rem.status, 'scheduled', 'still on');
  assert.ok(rem.at > Date.now() && rem.at - Date.now() <= 86400_000, 'next is within a day');
  assert.equal(new Date(rem.at).getHours(), 7);
  assert.equal(new Date(rem.at).getMinutes(), 30);
  const msg = state.conversations.find((c) => c.id === 'conv-a').messages.at(-1);
  assert.equal(msg.reminder.status, 'due');
  assert.equal(msg.reminder.repeat.every, 'day');
  // Cancel stops all of it
  runner.startReminders({ onChange: () => undefined, onDue: () => undefined });
  runner.cancelReminder(rem.id);
  runner.stopReminders();
  assert.equal(state.reminders[0].status, 'cancelled');
});

test('what the chat passes for "half an hour before X at 22:00" (event time in ms + minutesBefore)', () => {
  state = fresh();
  const event = Date.now() + 3 * 3600_000;
  const r = runner.createReminder({ text: 'Game', at: event, minutesBefore: 30 }, 'conv-a');
  assert.equal(r.at, event - 30 * 60_000);
  assert.equal(r.eventAt, event);
});

test('an "unless they reply" reminder: a reply closes it quietly; no reply or no way to tell reminds', async () => {
  state = fresh();
  const due = [];
  let answer = true;
  runner.startReminders({ onChange: () => undefined, onDue: (r, text) => due.push(text), checkReply: async () => answer });
  const who = { chatId: 'c1', chatName: 'Dani', source: 'whatsapp' };
  const a = runner.createReminder({ text: 'Contract', inMinutes: 5 }, 'conv-a', { unlessReply: who });
  assert.equal(a.unlessReply.chatName, 'Dani');
  const later = Date.now() + 6 * 60_000;
  assert.equal((await runner.settleReplied(later)).length, 1);
  runner.deliverDue(later);
  assert.equal(due.length, 0, 'replied: no notification');
  assert.equal(state.reminders[0].status, 'done');
  assert.match(state.conversations.find((c) => c.id === 'conv-a').messages.at(-1).content, /^Dani replied, so no reminder: Contract/);

  answer = null; // can't read the chat now
  runner.createReminder({ text: 'Invoice', inMinutes: 5 }, 'conv-a', { unlessReply: who });
  assert.equal((await runner.settleReplied(later)).length, 0);
  runner.deliverDue(later);
  runner.stopReminders();
  assert.equal(due.length, 1);
  assert.match(due[0], /^Reminder: Invoice\nDani hasn't replied yet\./);
});

test('a timer is kept like a reminder: it survives a restart, can be cancelled, and says time is up', () => {
  state = fresh();
  const due = [];
  runner.startReminders({ onChange: () => undefined, onDue: (r, text) => due.push({ r, text }) });
  const t = runner.createReminder({ text: 'Pasta', inMinutes: 10 }, 'conv-a', { timer: { minutes: 10 } });
  assert.deepEqual(t.timer, { minutes: 10 });
  const t2 = runner.createReminder({ text: 'Tea', inMinutes: 4 }, 'conv-a', { timer: { minutes: 4 } });
  assert.equal(runner.cancelReminder(t2.id).status, 'cancelled');
  runner.stopReminders();
  state = JSON.parse(saved);
  runner.startReminders({ onChange: () => undefined, onDue: (r, text) => due.push({ r, text }) });
  runner.deliverDue(Date.now() + 11 * 60_000);
  runner.stopReminders();
  assert.equal(due.length, 1);
  assert.equal(due[0].r.timer.minutes, 10);
  assert.match(due[0].text, /^Timer: Pasta \(10 min\)/);
  assert.match(state.conversations.find((c) => c.id === 'conv-a').messages.at(-1).content, /^Time’s up ⏲/);
});

test('the same reminder asked twice (a second tap, a retry) is the one already set', () => {
  state = fresh();
  runner.startReminders({ onChange: () => undefined, onDue: () => undefined });
  const at = new Date(Date.now() + 3 * 3600_000);
  const stamp = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')} ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  const a = runner.createReminder({ text: 'Real Ávila vs Real Madrid', at: stamp, minutesBefore: 30 }, 'conv-a');
  const b = runner.createReminder({ text: 'Real Ávila vs Real Madrid', at: stamp, minutesBefore: 30 }, 'conv-a');
  assert.equal(b.id, a.id);
  assert.equal(state.reminders.filter((r) => r.status === 'scheduled').length, 1);
  // A different time is a different reminder
  const c = runner.createReminder({ text: 'Real Ávila vs Real Madrid', at: stamp, minutesBefore: 60 }, 'conv-a');
  assert.notEqual(c.id, a.id);
  runner.stopReminders();
});
