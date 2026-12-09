const assert = require('node:assert/strict');
const { test } = require('node:test');
const r = require('../dist-electron/engine/replyNeed');

const m = (at, fromMe, text) => ({ at, fromMe, text });

test('a photo, sticker or thanks on its own needs no reply', () => {
  assert.equal(r.obviouslyNoReply([m(1, true, 'Where are you?'), m(2, false, '[photo]')]), true);
  assert.equal(r.obviouslyNoReply([m(1, false, '[sticker]'), m(2, false, '👍')]), true);
  assert.equal(r.obviouslyNoReply([m(1, false, 'תודה רבה!')]), true);
  assert.equal(r.obviouslyNoReply([m(1, false, 'לילה טוב ❤️')]), false); // words plus a heart: let the model judge
  assert.equal(r.obviouslyNoReply([m(1, false, '❤️')]), true);
});

test('a question, words, or a voice message may need one', () => {
  assert.equal(r.obviouslyNoReply([m(1, false, '[photo]'), m(2, false, 'מה דעתך?')]), false);
  assert.equal(r.obviouslyNoReply([m(1, false, 'Can you pick up milk')]), false);
  assert.equal(r.obviouslyNoReply([m(1, false, '[voice message]')]), false);
  assert.equal(r.obviouslyNoReply([m(1, false, 'ok?')]), false);
  assert.equal(r.obviouslyNoReply([]), false);
});

test('only what came after my last message counts; the wait starts at their first one', () => {
  const msgs = [m(1, false, 'Can you call?'), m(2, true, 'sure'), m(3, false, '[photo]'), m(4, false, 'thanks')];
  assert.deepEqual(r.sinceMyLast(msgs).map((x) => x.at), [3, 4]);
  assert.equal(r.obviouslyNoReply(msgs), true);
  assert.equal(r.waitingSince(msgs, 99), 3);
  assert.equal(r.waitingSince([], 99), 99);
});

test('a readable preview instead of [photo]', () => {
  assert.equal(r.readablePreview('[photo]', true), '📷 תמונה');
  assert.equal(r.readablePreview('[photo]', false), '📷 Photo');
  assert.equal(r.readablePreview('hello', true), 'hello');
});
