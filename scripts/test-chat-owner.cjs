const test = require('node:test');
const assert = require('node:assert');
const { chatOwner } = require('../dist-electron/engine/chatOwner.js');

const people = [
  { id: 'Noa', spellings: ['Noa', 'נועה'] },
  { id: 'Tom', spellings: ['Tom', 'תום'] },
  { id: 'Sergei', spellings: ['Sergei'] },
];
const memories = [{ title: 'Kindergartens', content: 'גן חצב הוא הגן של נועה (Noa). גן ורד הוא הגן של תום (Tom).' }];

test('a kindergarten group goes to the child it belongs to', () => {
  assert.strictEqual(chatOwner('גן חצב תשפז', memories, people), 'Noa');
  assert.strictEqual(chatOwner('הורי גן ורד 2026', memories, people), 'Tom');
});

test('nothing is guessed when no memory names the group, or two people fit', () => {
  assert.strictEqual(chatOwner('ועד הבית', memories, people), undefined);
  assert.strictEqual(chatOwner('גן תשפז', memories, people), undefined);
  assert.strictEqual(chatOwner('גן חצב', [{ content: 'גן חצב: Noa and Tom both go there' }], people), undefined);
});
