const assert = require('node:assert/strict');
const { test } = require('node:test');
const mt = require('../dist-electron/engine/memoryTools');

const m = (id, title, content, extra = {}) => ({ id, title, content, tags: [], pinned: false, createdAt: 1, ...extra });
const memories = [
  m('m1', 'Dani birthday', 'Dani was born on 21 March', { pinned: true }),
  m('m2', 'Work', 'Works as a product manager at a startup in Haifa'),
  m('m3', 'Home address', 'Lives on Herzl street 10, Haifa'),
  m('m4', 'כתובת ישנה', 'גרנו ברחוב הרצל 10 בחיפה עד 2024'),
  m('m5', 'Old address', 'Lived on Herzl street 10 before 2024'),
];

test('search finds by words in the title or text, best first', () => {
  const hits = mt.searchMemories(memories, 'Dani birthday');
  assert.equal(hits[0].id, 'm1');
  assert.ok(mt.searchMemories(memories, 'work haifa').some((h) => h.id === 'm2'));
  assert.equal(mt.searchMemories(memories, 'כתובת').map((h) => h.id)[0], 'm4');
  assert.deepEqual(mt.searchMemories(memories, 'pizza recipe'), []);
  assert.match(mt.searchText(mt.searchMemories(memories, 'Dani'), false), /^- m1 "Dani birthday" \(pinned\): Dani was born/);
});

test('the memory to change: by id, by a clear match, or ask when several match', () => {
  assert.equal(mt.findMemory(memories, 'm3').memory.id, 'm3');
  assert.equal(mt.findMemory(memories, 'Dani birthday').memory.id, 'm1');
  assert.equal(mt.findMemory(memories, 'old address').memory.id, 'm5');
  const two = mt.findMemory(memories, 'Herzl street');
  assert.match(two.error, /Several memories match/);
  assert.ok(two.candidates.length >= 2);
  assert.match(mt.findMemory(memories, 'פיצה').error, /לא מצאתי בזיכרון/);
});

test('a change needs something to change', () => {
  assert.deepEqual(mt.memoryPatch({ content: ' Born on 12 March ' }), { content: 'Born on 12 March' });
  assert.deepEqual(mt.memoryPatch({ pinned: 'true', title: 'Birthday' }), { title: 'Birthday', pinned: true });
  assert.deepEqual(mt.memoryPatch({ append: 'Also likes chess' }), {});
  assert.match(mt.memoryPatch({}).error, /What should change/);
});
