const assert = require('node:assert/strict');
const { test } = require('node:test');
const { briefToldKey, dropAlreadyTold, rememberTold } = require('../dist-electron/engine/briefFacts');

test('news told on an earlier morning is not told again', () => {
  const told = rememberTold({}, ['Real Madrid 5–0 Osasuna (LaLiga)'], '2026-12-14');
  const lines = ['Real Madrid 5–0 Osasuna (LaLiga)', 'AC Milan 1–1 Napoli (Serie A)'];
  assert.deepEqual(dropAlreadyTold(lines, told, '2026-12-15'), ['AC Milan 1–1 Napoli (Serie A)']);
});

test('a brief rewritten the same day may still tell it', () => {
  const told = rememberTold({}, ['Real Madrid 5–0 Osasuna (LaLiga)'], '2026-12-15');
  assert.equal(dropAlreadyTold(['Real Madrid 5–0 Osasuna (LaLiga)'], told, '2026-12-15').length, 1);
});

test('keys ignore case and punctuation, and work in Hebrew', () => {
  assert.equal(briefToldKey('Gemini agent: runs your life!'), briefToldKey('gemini agent runs your life'));
  const told = rememberTold({}, ['מכבי חיפה ניצחה 2–0'], '2026-12-14');
  assert.equal(dropAlreadyTold([{ title: 'מכבי חיפה ניצחה 2-0' }], told, '2026-12-15', (h) => h.title).length, 0);
});

test('the record forgets after a week and keeps the first day told', () => {
  let told = rememberTold({}, ['old news'], '2026-12-01');
  told = rememberTold(told, ['new news'], '2026-12-14');
  told = rememberTold(told, ['new news'], '2026-12-15');
  assert.deepEqual(told, { 'new news': '2026-12-14' });
});
