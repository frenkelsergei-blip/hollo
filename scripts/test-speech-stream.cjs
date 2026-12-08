// Speaking while a reply is written: which text is ready to say, and when to hold back.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { takeSentences, holdStreamedSpeech } = require('../dist-electron/engine/speechStream');

test('the first short sentence goes out at once; later ones are grouped', () => {
  assert.deepEqual(takeSentences('Sure thing! The forecast', true), { pieces: ['Sure thing! '], used: 12 });
  assert.deepEqual(takeSentences('Sure thing', true), { pieces: [], used: 0 }, 'an unfinished sentence waits');
  const later = takeSentences('It is sunny. Highs of 23. Light wind from the west this afternoon. More', false);
  assert.equal(later.pieces.length, 1);
  assert.equal(later.pieces[0], 'It is sunny. Highs of 23. Light wind from the west this afternoon. ');
});

test('decimals and abbreviations do not end a sentence', () => {
  assert.deepEqual(takeSentences('It costs 3.5 dollars. Next', true).pieces, ['It costs 3.5 dollars. ']);
  assert.deepEqual(takeSentences('Bring snacks, e.g. fruit or nuts. And', true).pieces, ['Bring snacks, e.g. fruit or nuts. ']);
  assert.deepEqual(takeSentences('See hollo.app for more. Then', true).pieces, ['See hollo.app for more. ']);
});

test('a line break ends a piece; short list items are grouped, nothing is skipped', () => {
  const r = takeSentences('Three things to pack\n- an umbrella\n- a hat', true);
  assert.deepEqual(r.pieces, ['Three things to pack\n']);
  assert.equal(r.used, 21, 'the unfinished group stays pending');
  const all = takeSentences('Intro line.\n- one\n- two\n- three\n- four\n- five\n- six\n- seven\n- eight\n- nine\n- ten\nEnd', false);
  assert.equal(all.pieces.join(''), 'Intro line.\n- one\n- two\n- three\n- four\n- five\n- six\n- seven\n- eight\n- nine\n- ten\n'.slice(0, all.used));
});

test('answers the router will redo are held back', () => {
  assert.equal(holdStreamedSpeech("I don't have access to real-time weather data.", 'What is the weather in Haifa?'), true);
  assert.equal(holdStreamedSpeech('אין לי גישה למידע עדכני.', 'מה מזג האוויר?'), true);
  assert.equal(holdStreamedSpeech('The weather today is [Temperature]', 'weather?'), true);
  assert.equal(holdStreamedSpeech('Sure, here is the forecast for', 'מה מזג האוויר בחיפה?'), true, 'English to a Hebrew question');
  assert.equal(holdStreamedSpeech('Sunny and 23 degrees in Haifa.', 'What is the weather in Haifa?'), false);
  assert.equal(holdStreamedSpeech('בחיפה שמשי ו־23 מעלות.', 'מה מזג האוויר בחיפה?'), false);
  assert.equal(holdStreamedSpeech('OK', 'hi'), false);
});

test('blank lines between paragraphs do not stall the voice', () => {
  const r = takeSentences('Here is the plan.\n\nFirst we pack the car, check the tyres and fill up the tank on the way. Then', true);
  assert.equal(r.pieces.length, 2);
  assert.match(r.pieces[1], /First we pack the car/);
});
