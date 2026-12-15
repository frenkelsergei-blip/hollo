const test = require('node:test');
const assert = require('node:assert');
const { chatOwner } = require('../dist-electron/engine/chatOwner.js');

const people = [
  { id: 'Or', spellings: ['Or', 'אור'] },
  { id: 'Yam', spellings: ['Yam', 'ים'] },
  { id: 'Sergei', spellings: ['Sergei'] },
];
const memories = [{ title: 'Kindergartens', content: 'גן רימון הוא הגן של אור (Or). גן אלה הוא הגן של ים (Yam).' }];

test('a kindergarten group goes to the child it belongs to', () => {
  assert.strictEqual(chatOwner('גן רימון תשפז', memories, people), 'Or');
  assert.strictEqual(chatOwner('הורי גן אלה 2026', memories, people), 'Yam');
});

test('nothing is guessed when no memory names the group, or two people fit', () => {
  assert.strictEqual(chatOwner('ועד הבית', memories, people), undefined);
  assert.strictEqual(chatOwner('גן תשפז', memories, people), undefined);
  assert.strictEqual(chatOwner('גן רימון', [{ content: 'גן רימון: Or and Yam both go there' }], people), undefined);
});
