// Action tags in a model's reply: several in one tag, and leftovers that must not show
const Module = require('module');
const load = Module._load;
Module._load = function (req, ...rest) {
  if (req === 'electron') {
    const fn = new Proxy(function () {}, { get: () => () => {} });
    return new Proxy({}, { get: (_t, k) => (k === 'app' ? { getPath: () => require('os').tmpdir(), isPackaged: false, getVersion: () => '0' } : fn) });
  }
  return load.call(this, req, ...rest);
};
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { extractAndStripActions, stripStrayActionJson } = require('../dist-electron/engine/actionExecutor');

test('the live-test leak: two actions in one tag are both read and nothing raw shows', () => {
  const reply = 'Sure. [[ORION_ACTION:{"connector":"mac_system","action":"find_contact","params":{"name":"Dad"}},{"connector":"email","action":"send_email","params":{"toName":"Dad","body":"The test is at 22:00 tomorrow"}}]] I\'ll look for Dad…';
  const { cleanText, actions } = extractAndStripActions(reply);
  assert.equal(cleanText, 'Sure. I\'ll look for Dad…');
  assert.deepEqual(actions.map((a) => `${a.connector}.${a.action}`), ['mac_system.find_contact', 'email.send_email']);
});

test('an array in one tag', () => {
  const { cleanText, actions } = extractAndStripActions('Ok [[ORION_ACTION:[{"connector":"a","action":"b","params":{}},{"connector":"c","action":"d"}]]] done');
  assert.equal(cleanText, 'Ok done');
  assert.equal(actions.length, 2);
});

test('action JSON outside a tag is hidden but never run; other JSON stays', () => {
  const { cleanText, actions } = extractAndStripActions(',{"connector":"email","action":"send_email","params":{"toName":"Dad"}}] I\'ll look for Dad…');
  assert.equal(cleanText, 'I\'ll look for Dad…');
  assert.equal(actions.length, 0);
  assert.equal(stripStrayActionJson('Use {"x": 1} here'), 'Use {"x": 1} here');
  assert.equal(stripStrayActionJson('Done [[ORION_ACTION:]]').trim(), 'Done');
});

test('one plain tag still works', () => {
  const { cleanText, actions } = extractAndStripActions('Setting it. [[ORION_ACTION:{"connector":"reminders","action":"remind_at","params":{"text":"x","at":"22:00"}}]]');
  assert.equal(cleanText, 'Setting it.');
  assert.equal(actions[0].params.at, '22:00');
});

test('a Mac app that never answered (permission dialog waiting) says how to allow it', () => {
  const { appleErrorMessage } = require('../dist-electron/engine/appleData');
  const err = Object.assign(new Error('Command failed: osascript -l JavaScript -e …'), { killed: true, signal: 'SIGTERM' });
  const msg = appleErrorMessage('Contacts', err);
  assert.match(msg, /allow/);
  assert.match(msg, /Privacy & Security/);
  assert.match(appleErrorMessage('Contacts', new Error('Not authorized to send Apple events to Contacts. (-1743)')), /Automation/);
});

test('a streamed reply that goes quiet gives up (so the next model is tried) instead of hanging', async () => {
  process.env.HOLLO_STREAM_FIRST_MS = '150';
  process.env.HOLLO_STREAM_IDLE_MS = '150';
  const { readStreamText } = require('../dist-electron/engine/providers');
  const enc = new TextEncoder();
  const silent = new Response(new ReadableStream({ start() {} }));
  await assert.rejects(readStreamText(silent, 'sse', (j) => j.choices?.[0]?.delta?.content, () => {}), /stopped answering/);
  const stopsHalfway = new Response(new ReadableStream({ start(c) { c.enqueue(enc.encode('data: {"choices":[{"delta":{"content":"Hi"}}]}\n')); } }));
  await assert.rejects(readStreamText(stopsHalfway, 'sse', (j) => j.choices?.[0]?.delta?.content, () => {}), /stopped answering/);
  const fine = new Response(new ReadableStream({ start(c) { c.enqueue(enc.encode('data: {"choices":[{"delta":{"content":"Hi"}}]}\n')); c.enqueue(enc.encode('data: [DONE]\n')); c.close(); } }));
  assert.equal(await readStreamText(fine, 'sse', (j) => j.choices?.[0]?.delta?.content, () => {}), 'Hi');
  delete process.env.HOLLO_STREAM_FIRST_MS;
  delete process.env.HOLLO_STREAM_IDLE_MS;
});
