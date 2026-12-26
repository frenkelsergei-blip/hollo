const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { cardLabelExample, isLabelable, recordCardLabel, CARD_LABELS_FILE } = require('../dist-electron/engine/cardLabels');

const card = (o = {}) => ({
  id: 'c1', source: 'whatsapp', kind: 'group_event', chatId: 'g', chatName: 'גן הדס', status: 'new', at: 1765800000000, createdAt: 1765800000000,
  title: 'טיול לפארק. להביא: כובע', sourceText: 'ביום רביעי נצא לטיול, נא להביא כובע', event: { title: 'טיול לפארק', date: '2026-12-16' }, bring: ['כובע'],
  ...o,
});
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hollo-labels-'));
const lines = (dir) => fs.readFileSync(path.join(dir, CARD_LABELS_FILE), 'utf8').trim().split('\n').map((l) => JSON.parse(l));

test('only cards Hollo found by itself in a group get a verdict', () => {
  assert.ok(isLabelable({ kind: 'group_event' }) && isLabelable({ kind: 'group_note' }));
  assert.ok(!isLabelable({ kind: 'reply_nudge' }) && !isLabelable({ kind: 'pick' }));
});

test('"right, but not needed" is not counted as a mistake; "wrong" is', () => {
  assert.equal(cardLabelExample(card(), 'not_needed').modelCorrect, true);
  assert.equal(cardLabelExample(card(), 'accept', { action: 'remind' }).modelCorrect, true);
  assert.equal(cardLabelExample(card(), 'wrong').modelCorrect, false);
});

test('an example holds what Hollo read and what it made of it', () => {
  const ex = cardLabelExample(card(), 'accept', { action: 'both', now: 0 });
  assert.equal(ex.input.text, 'ביום רביעי נצא לטיול, נא להביא כובע');
  assert.deepEqual(ex.output, { kind: 'group_event', title: 'טיול לפארק. להביא: כובע', event: { title: 'טיול לפארק', date: '2026-12-16' }, bring: ['כובע'] });
  assert.equal(ex.action, 'both');
  assert.equal(ex.at, '1970-01-01T00:00:00.000Z');
  assert.equal(cardLabelExample(card(), 'wrong', { action: 'remind' }).action, undefined);
});

test('nothing is written while the setting is off (the default)', () => {
  const dir = tmp();
  assert.equal(recordCardLabel(dir, undefined, card(), 'wrong'), false);
  assert.equal(recordCardLabel(dir, false, card(), 'wrong'), false);
  assert.ok(!fs.existsSync(path.join(dir, CARD_LABELS_FILE)));
});

test('when on, each verdict is one line in the data folder; other kinds are skipped', () => {
  const dir = tmp();
  assert.equal(recordCardLabel(dir, true, card(), 'wrong'), true);
  assert.equal(recordCardLabel(dir, true, card({ id: 'c2', kind: 'group_note' }), 'not_needed'), true);
  assert.equal(recordCardLabel(dir, true, card({ id: 'r', kind: 'reply_nudge' }), 'not_needed'), false);
  assert.equal(recordCardLabel(dir, true, card({ id: 'p', kind: 'pick' }), 'accept'), false);
  assert.deepEqual(lines(dir).map((l) => [l.itemId, l.label]), [['c1', 'wrong'], ['c2', 'not_needed']]);
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(dir, CARD_LABELS_FILE)).mode & 0o777, 0o600);
});

test('one example per card: tapping again (or another button) replaces it instead of adding a line', () => {
  const dir = tmp();
  for (let i = 0; i < 3; i++) assert.equal(recordCardLabel(dir, true, card(), 'accept', { action: 'calendar' }), true);
  assert.equal(recordCardLabel(dir, true, card({ id: 'c2' }), 'wrong'), true);
  assert.deepEqual(lines(dir).map((l) => [l.itemId, l.label]), [['c1', 'accept'], ['c2', 'wrong']]);
  // A later verdict on the same card is the one kept
  assert.equal(recordCardLabel(dir, true, card(), 'not_needed'), true);
  assert.deepEqual(lines(dir).map((l) => [l.itemId, l.label]), [['c2', 'wrong'], ['c1', 'not_needed']]);
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(dir, CARD_LABELS_FILE)).mode & 0o777, 0o600);
});
