const assert = require('node:assert/strict');
const { test } = require('node:test');
const { fixHebrewSoundAlikes: fix } = require('../dist-electron/engine/sttPrior');

test('"מכר" heard for "מחר" is fixed when the sentence is about time or weather', () => {
  assert.equal(fix('מה מזג האוויר מכר בחיפה?'), 'מה מזג האוויר מחר בחיפה?');
  assert.equal(fix('תזכיר לי מכר בבוקר'), 'תזכיר לי מחר בבוקר');
  assert.equal(fix('יש לי פגישה ומכר משחק'), 'יש לי פגישה ומחר משחק');
});

test('the word "מכר" stays where it means an acquaintance or sold', () => {
  assert.equal(fix('הוא מכר את הרכב'), 'הוא מכר את הרכב');
  assert.equal(fix('הוא מכר את הרכב היום'), 'הוא מכר את הרכב היום');
  assert.equal(fix('מכר לי את הטלפון אתמול'), 'מכר לי את הטלפון אתמול');
  assert.equal(fix('פגשתי מכר ותיק'), 'פגשתי מכר ותיק');
  assert.equal(fix('מכרתי את האופניים היום'), 'מכרתי את האופניים היום');
});
