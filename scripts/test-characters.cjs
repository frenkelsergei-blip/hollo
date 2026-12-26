// Characters and clothes you make (electron/engine/characterData.ts, characters.ts): what a file or a
// model may hold, and the files in <app home>/characters.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const data = require('../dist-electron/engine/characterData');
const lib = require('../dist-electron/engine/characters');

test('a wardrobe item keeps only what can be drawn', () => {
  const item = data.cleanWardrobeItem({
    name: 'Turtles jersey', style: 'jersey', color: '#1F6B4F', trim: 'red',
    print: [
      { type: 'text', value: 'TURTLES', y: 9, size: 0.08, font: 'block', arc: 0.3 },
      { type: 'logo', value: 'mark:comet' },
      { type: 'logo', value: 'mark:not-a-mark' },
      { type: 'logo', value: 'path:M0 0 L48 48 Z' },
      { type: 'logo', value: 'path:<script>' },
      { type: 'logo', value: 'emoji:🐢' },
      { type: 'logo', value: 'image:data:image/svg+xml;base64,AAAA' },
      { type: 'number', value: '1234' },
    ],
  });
  assert.strictEqual(item.slot, 'shirt');
  assert.strictEqual(item.color, '#1f6b4f');
  assert.strictEqual(item.trim, undefined, 'not a hex colour');
  assert.deepStrictEqual(item.print.map((l) => l.value), ['TURTLES', 'mark:comet', 'path:M0 0 L48 48 Z', 'emoji:🐢', '123']);
  assert.strictEqual(item.print[0].y, 0.6, 'kept on the chest');
  assert.strictEqual(data.cleanWardrobeItem({ style: 'hoodie' }), null);
  assert.strictEqual(data.cleanWardrobeItem({ style: 'baseball' }).slot, 'head');
  const striped = data.cleanWardrobeItem({ style: 'jersey', fit: 'full', print: [{ type: 'stripe', value: '#e03a3e, red, #ffffff' }, { type: 'text', value: 'RIP', font: 'condensed' }] });
  assert.strictEqual(striped.print[0].value, '#e03a3e,#ffffff', 'stripe keeps only hex colours');
  assert.strictEqual(striped.print[1].font, 'condensed');
  assert.strictEqual(striped.fit, undefined, 'only caps have a fit');
  assert.strictEqual(data.cleanWardrobeItem({ style: 'baseball', fit: 'full' }).fit, 'full');
});

test('a character needs a name and a look; unknown keys are dropped', () => {
  assert.strictEqual(data.cleanCharacter({ name: 'X' }), null);
  const c = data.cleanCharacter({ name: 'Juniper', look: { shape: 'drop', color: '#4d9e8e', shirt: 'w:my-tee', evil: 'x', head: '<b>' } });
  assert.deepStrictEqual(c.look, { shape: 'drop', color: '#4d9e8e', shirt: 'w:my-tee' });
  assert.strictEqual(c.id, 'juniper');
});

test('a model answer is read from its first JSON object', () => {
  assert.deepStrictEqual(data.parseModelJson('Sure! {"a":1} hope that helps'), { a: 1 });
  assert.strictEqual(data.parseModelJson('no json'), null);
});

test('saved to and read back from the characters folder; broken files are skipped', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hollo-chars-'));
  const a = lib.saveUserCharacter(dir, { name: 'Pip', look: { shape: 'egg', color: '#f8886c' } });
  const b = lib.saveUserCharacter(dir, { name: 'Pip', look: { shape: 'round', color: '#5b8ec9' } });
  assert.ok(a.ok && b.ok);
  assert.notStrictEqual(a.character.id, b.character.id, 'a second Pip gets its own file');
  const w = lib.saveWardrobeItem(dir, { name: 'My cap', style: 'baseball', color: '#34507d' });
  assert.ok(fs.existsSync(path.join(dir, 'wardrobe', `${w.item.id}.json`)));
  fs.writeFileSync(path.join(dir, 'broken.json'), '{nope');
  const all = lib.listCharacterLibrary(dir);
  assert.strictEqual(all.characters.length, 2);
  assert.strictEqual(all.wardrobe.length, 1);
  // saving with a known id replaces it
  lib.saveWardrobeItem(dir, { ...w.item, color: '#ec5a32' });
  assert.strictEqual(lib.listCharacterLibrary(dir).wardrobe[0].color, '#ec5a32');
  assert.ok(lib.deleteLibraryFile(dir, 'wear', w.item.id).ok);
  assert.strictEqual(lib.deleteLibraryFile(dir, 'wear', '../x').ok, false);
  assert.strictEqual(lib.listCharacterLibrary(dir).wardrobe.length, 0);
});

test('a character keeps its glasses, cap size, footwear colour and own words on the shirt', () => {
  const c = data.cleanCharacter({
    name: 'Pip',
    look: { shape: 'egg', color: '#5b8ec9', face: 'glasses', faceStyle: 'cat', faceColor: '#e0483c', capFit: 'big', stitch: 'quiet', shirt: 'hollo-tee', footwear: 'rain', footwearColor: '#e8b630', shirtText: '  Hey there, Pip!\n too long for a shirt', shirtTextAt: 'back', markings: 'spots', markShade: '15' },
  });
  assert.strictEqual(c.look.markShade, '15', 'the shade of spots is kept');
  assert.strictEqual(c.look.faceStyle, 'cat');
  assert.strictEqual(c.look.faceColor, '#e0483c');
  assert.strictEqual(c.look.capFit, 'big');
  assert.strictEqual(c.look.stitch, 'quiet');
  assert.strictEqual(c.look.footwear, 'rain');
  assert.strictEqual(c.look.footwearColor, '#e8b630');
  assert.strictEqual(c.look.shirtTextAt, 'back');
  assert.strictEqual(c.look.shirtText, 'Hey there, Pip!', 'kept to 16 letters, spaces and punctuation allowed');
});

// The characters are made in hollo-engine. A change made only here is said aloud, but does not fail: whoever sends one from outside can't reach the engine.
test('the characters are as they came from the engine', async (t) => {
  const { changedHere, warning } = await import('./engine.mjs');
  const list = changedHere();
  if (list.length) t.diagnostic(warning(list));
});
