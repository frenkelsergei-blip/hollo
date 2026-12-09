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

// ---- second live test (1.2.6 at 3853d17) ----

test('an email is drafted or sent only to an address you typed or a tool found; example.com is made up', () => {
  const r = require('../dist-electron/engine/recipients');
  assert.deepEqual(r.emailsIn('write to Dani@Work.co.il and x@y.com'), ['dani@work.co.il', 'x@y.com']);
  assert.deepEqual(r.emailsIn({ emails: ['a@b.io'] }), ['a@b.io']);
  for (const a of ['dad@example.com', 'x@mail.example.org', 'a@foo.test', 'b@bar.invalid', 'you@yourdomain.com']) assert.equal(r.isReservedEmail(a), true, a);
  assert.equal(r.isReservedEmail('dad@gmail.com'), false);
  assert.equal(r.madeUpAddress(['dad@example.com'], new Set()), 'dad@example.com');
  assert.equal(r.madeUpAddress(['dad@gmail.com'], new Set(['dad@gmail.com'])), null);
  assert.equal(r.madeUpAddress(['Dad'], new Set()), null, 'a name is looked up, not judged here');
  assert.match(r.madeUpNote('dad@example.com', false), /example address/);
  assert.match(r.madeUpNote('dad@gmail.com', true), /לא מצאתי באנשי הקשר/);
});

test('the live case: "Email Dad…", the lookup found nothing, the model drafted to dad@example.com: stopped', () => {
  const ax = require('../dist-electron/engine/actionExecutor');
  ax.resetRecipientLookups('Email Dad that the test is at 22:00 tomorrow');
  const made = ax.prepareActions([{ connector: 'mac_system', action: 'draft_email', params: { to: 'dad@example.com', subject: 'Test', body: 'The test is at 22:00 tomorrow' } }]);
  assert.equal(made.ready.length, 0);
  assert.match(made.notes[0], /example address/);
  // a draft to a name looks the person up first
  ax.resetRecipientLookups('Draft an email to Dani about lunch');
  const named = ax.prepareActions([{ connector: 'mac_system', action: 'draft_email', params: { to: 'Dani', body: 'Lunch?' } }]);
  assert.deepEqual(named.ready.map((a) => `${a.connector}.${a.action}`), process.platform === 'darwin' || process.platform === 'win32' ? ['mac_system.find_contact'] : []);
  // the address the contact lookup returned is fine; one you typed is fine, even example.com
  ax.resetRecipientLookups('Email Dad that the test is at 22:00 tomorrow');
  ax.trustAddressesFrom([{ name: 'Dad', emails: ['dad@gmail.com'] }]);
  assert.equal(ax.prepareActions([{ connector: 'email', action: 'send_email', params: { to: 'dad@gmail.com', subject: 'x', text: 'y' } }]).ready.length, 1);
  ax.resetRecipientLookups('Draft an email to test@example.com with subject Hollo test');
  assert.equal(ax.prepareActions([{ connector: 'mac_system', action: 'draft_email', params: { to: 'test@example.com', subject: 'Hollo test', body: 'x' } }]).ready.length, 1);
  ax.resetRecipientLookups();
});

test('"I\'ve prepared that email draft" with no tool behind it is caught', () => {
  const c = require('../dist-electron/engine/claims');
  assert.equal(c.asksForAction('Draft an email to test@example.com with subject Hollo test'), true);
  assert.equal(c.asksForAction('תכין טיוטה למייל לדני'), true);
  assert.equal(c.asksForAction('What is the weather tomorrow?'), false);
  for (const s of ["I've prepared that email draft for you.", 'The draft is ready.', 'I opened a new draft in Mail.', 'הכנתי את הטיוטה.', 'המייל מוכן לשליחה.', 'Done!']) assert.equal(c.claimsActionDone(s), true, s);
  for (const s of ['Who should the email go to?', 'It will be sunny.', 'מה לכתוב במייל?']) assert.equal(c.claimsActionDone(s), false, s);
  assert.match(c.notDoneText(false), /no tool ran/);
});

test('deadlines: a model try, the whole answer and a tool all stop in time', async () => {
  const { withDeadline, DeadlineError, limits } = require('../dist-electron/engine/deadline');
  await assert.rejects(withDeadline(new Promise(() => {}), 50, 'mac_system.read_file'), (e) => e instanceof DeadlineError && /mac_system.read_file took too long/.test(e.message));
  assert.equal(await withDeadline(Promise.resolve(7), 50, 'x'), 7);
  const l = limits();
  assert.ok(l.attemptMs < l.answerMs && l.answerMs <= 10 * 60_000, 'nothing waits 15 minutes');
});
