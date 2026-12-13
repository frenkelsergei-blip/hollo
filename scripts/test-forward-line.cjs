const assert = require('node:assert/strict');
const { test } = require('node:test');

const mock = (p, exports) => { require.cache[require.resolve(p)] = { exports }; };
mock('../dist-electron/store', { getStore: () => ({ getState: () => ({ connectorConfigs: {}, conversations: [] }), updateState: () => undefined }) });
mock('../dist-electron/engine/providers', { buildExecEnv: () => process.env, resolveCliBinary: () => null });
mock('../dist-electron/engine/codingJobs', { onJobFinished: () => undefined });
mock('../dist-electron/voice/stt', { transcribeSpeech: async () => ({ ok: false }) });
const { telegramForwardOf, forwardPrompt, ForwardBatch } = require('../dist-electron/engine/forwardLine');
const { sameNumber, parseLineMessage, toWhatsappText, approvalMessage, relayUploadForm } = require('../dist-electron/engine/whatsappLine');
const { RELAY_WORKER_SOURCE } = require('../dist-electron/engine/whatsappRelayWorker');

test('Telegram forwards say who wrote them and in which group', () => {
  assert.deepEqual(telegramForwardOf({ forward_origin: { type: 'user', date: 1765600000, sender_user: { first_name: 'Dana', last_name: 'L' } } }), { from: 'Dana L', at: 1765600000000 });
  assert.deepEqual(telegramForwardOf({ forward_origin: { type: 'chat', date: 1, sender_chat: { title: 'Parents' } } }), { from: undefined, chat: 'Parents', at: 1000 });
  assert.deepEqual(telegramForwardOf({ forward_origin: { type: 'hidden_user', date: 1, sender_user_name: 'Ron' } }), { from: 'Ron', at: 1000 });
  assert.equal(telegramForwardOf({ text: 'hi' }), null);
});

test('the request lists each message with its source and your note', () => {
  const p = forwardPrompt([{ text: 'Trip on Thursday', from: 'Dana', chat: 'Class 3', at: new Date(2026, 11, 13, 9, 5).getTime() }, { text: 'Pay 45' }], 'only the trip');
  assert.match(p, /forwarded you 2 messages/);
  assert.match(p, /Never save anything without my OK/);
  assert.match(p, /My note: only the trip/);
  assert.match(p, /Message 1 \(from Dana, in Class 3, written 2026-12-13 09:05\) ---\nTrip on Thursday/);
  assert.match(p, /Message 2 ---\nPay 45/);
});

test('forwards sent together become one batch; your words after them are the note', async () => {
  const got = [];
  const b = new ForwardBatch((items, note) => got.push({ n: items.length, note }), 30);
  b.add({ text: 'a' });
  b.add({ text: 'b' });
  assert.equal(got.length, 0);
  assert.equal(b.note('only a'), true);
  assert.deepEqual(got, [{ n: 2, note: 'only a' }]);
  assert.equal(b.note('plain question'), false);
  b.add({ text: 'c' });
  await new Promise((r) => setTimeout(r, 60));
  assert.deepEqual(got[1], { n: 1, note: '' });
  b.add({ text: '   ' });
  assert.equal(b.open, false);
});

test('only your own number counts, however it is written', () => {
  assert.equal(sameNumber('972501234567', '+972 50-123-4567'), true);
  assert.equal(sameNumber('972501234567', '050-1234567'), true);
  assert.equal(sameNumber('972501234568', '050-1234567'), false);
  assert.equal(sameNumber('972501234567', ''), false);
});

test('WhatsApp webhook messages are read: text, forwarded, buttons, voice', () => {
  const t = parseLineMessage({ message: { id: 'w1', from: '9725', timestamp: '1765600000', type: 'text', text: { body: 'hi' }, context: { forwarded: true } } });
  assert.deepEqual(t, { id: 'w1', from: '9725', at: 1765600000000, forwarded: true, kind: 'text', text: 'hi' });
  const b = parseLineMessage({ message: { id: 'w2', from: '9725', timestamp: '1', type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: 'y:abc', title: 'Yes' } } } });
  assert.equal(b.kind, 'button');
  assert.equal(b.buttonId, 'y:abc');
  const v = parseLineMessage({ message: { id: 'w3', from: '9725', timestamp: '1', type: 'audio', audio: { id: 'm1', mime_type: 'audio/ogg' } } });
  assert.equal(v.kind, 'voice');
  assert.equal(v.mediaId, 'm1');
  assert.equal(parseLineMessage({ message: { from: 'x' } }), null);
  assert.equal(parseLineMessage(null), null);
});

test('replies use WhatsApp formatting and approvals are two short buttons', () => {
  assert.equal(toWhatsappText('## Found\n**Trip** - [map](https://x.y)\n- one'), '*Found*\n*Trip* - map (https://x.y)\n• one');
  const m = approvalMessage('9725', 'Add “Trip” to calendar', 'Thu', 'tok', true);
  const buttons = m.interactive.action.buttons;
  assert.equal(buttons.length, 2);
  assert.ok(buttons.every((x) => x.reply.title.length <= 20));
  assert.equal(buttons[0].reply.id, 'y:tok');
  assert.match(m.interactive.body.text, /Trip/);
});

test('the relay checks Meta’s signature and keeps only messages', async () => {
  assert.match(RELAY_WORKER_SOURCE, /x-hub-signature-256/);
  assert.match(RELAY_WORKER_SOURCE, /value\.messages/);
  assert.doesNotMatch(RELAY_WORKER_SOURCE, /value\.statuses/);
  const form = relayUploadForm({ appSecret: 'a', verifyToken: 'v', relaySecret: 'r' }, true);
  const meta = JSON.parse(await form.get('metadata').text());
  assert.equal(meta.main_module, 'worker.js');
  assert.deepEqual(meta.migrations, { new_tag: 'v1', new_sqlite_classes: ['Box'] });
  assert.deepEqual(meta.bindings.map((b) => b.name), ['BOX', 'APP_SECRET', 'VERIFY_TOKEN', 'RELAY_SECRET']);
  const again = JSON.parse(await relayUploadForm({ appSecret: 'a', verifyToken: 'v', relaySecret: 'r' }, false).get('metadata').text());
  assert.equal(again.migrations, undefined);
});
