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
const { modelJson, readModelObject } = require('../dist-electron/engine/modelJson');
const { extractAndStripActions } = require('../dist-electron/engine/actionExecutor');

test('a Hebrew abbreviation inside a value does not lose the answer', () => {
  assert.deepEqual(modelJson('{"items":[{"title":"תשלום 120 ש"ח לילד","said":"עד יום חמישי"}]}'), { items: [{ title: 'תשלום 120 ש"ח לילד', said: 'עד יום חמישי' }] });
  assert.deepEqual(modelJson('{"a":"סכום של 45 ש"ח","b":"ד"ר לוי, רמב"ם"}'), { a: 'סכום של 45 ש"ח', b: 'ד"ר לוי, רמב"ם' });
});

test('fences, text around it, an extra bracket, a trailing comma, a line break in a string', () => {
  assert.deepEqual(modelJson('Here:\n```json\n{"items":[]}}\n```'), { items: [] });
  assert.deepEqual(modelJson('{"a":[1,2,],}'), { a: [1, 2] });
  assert.deepEqual(modelJson('{"a":"one\ntwo"}'), { a: 'one\ntwo' });
  assert.deepEqual(modelJson('<think>{no}</think>{"a":1}'), { a: 1 });
});

test('valid JSON is untouched, and what is cut off or missing is null', () => {
  const v = { a: 'say \\ "hi", then {go}', b: [{ c: '}' }, 'x\ny'], d: null };
  for (const s of [JSON.stringify(v), JSON.stringify(v, null, 2)]) {
    assert.equal(readModelObject(s, 0).json, s);
    assert.deepEqual(modelJson(s), v);
  }
  assert.equal(modelJson('{"items":[{"title":"x"'), null);
  assert.equal(modelJson('nothing here'), null);
  assert.equal(modelJson(null), null);
});

test('an action tag with ש"ח in it is read, and nothing raw is left in the reply', () => {
  const { cleanText, actions } = extractAndStripActions('רשמתי. [[ORION_ACTION:{"connector":"reminders","action":"remind_at","params":{"text":"לשלם 120 ש"ח לוועד","at":"2026-12-17 19:00"}}]]');
  assert.equal(cleanText, 'רשמתי.');
  assert.equal(actions[0].params.text, 'לשלם 120 ש"ח לוועד');
});
