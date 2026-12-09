// The panel's tab bar: 5 items on the phone and 7 on the computer (More included), lower in Settings.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const path = require('node:path');
const esbuild = require('esbuild');

const load = (file) => {
  const out = esbuild.buildSync({ entryPoints: [path.join(__dirname, '..', file)], bundle: true, format: 'cjs', platform: 'node', write: false });
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require);
  return mod.exports;
};
const { barItems, splitBar, BAR_MAX } = load('src/components/companion/tabBar.ts');

test('the phone shows 5 items and the computer 7 by default', () => {
  assert.equal(barItems(undefined, true), 5);
  assert.equal(barItems({}, false), 7);
  assert.deepEqual(BAR_MAX, { phone: 5, desktop: 7 });
});

test('the phone bar keeps one pinned screen next to Today, Discover, Routines and More', () => {
  assert.deepEqual(splitBar(5, 3, 1), { fixedShown: 3, pinsShown: 1 });
  assert.deepEqual(splitBar(5, 3, 3), { fixedShown: 3, pinsShown: 1 });
  assert.deepEqual(splitBar(7, 3, 5), { fixedShown: 3, pinsShown: 3 });
});

test('a hidden fixed tab gives its place to a pin', () => {
  assert.deepEqual(splitBar(5, 2, 3), { fixedShown: 2, pinsShown: 2 });
});

test('you can choose fewer, down to Today and More, never more than fits', () => {
  assert.equal(barItems({ phone: 2 }, true), 2);
  assert.equal(barItems({ phone: 9 }, true), 5);
  assert.equal(barItems({ desktop: 1 }, false), 2);
  assert.deepEqual(splitBar(2, 3, 2), { fixedShown: 1, pinsShown: 0 });
  assert.deepEqual(splitBar(4, 3, 2), { fixedShown: 3, pinsShown: 0 });
});

const { offeredScreens } = load('src/components/companion/tabBar.ts');
const S = (views) => views.map((view) => ({ view }));
const ids = (xs) => xs.map((x) => x.view);

test('with nothing pinned, three screens are offered', () => {
  assert.deepEqual(ids(offeredScreens(S(['needs', 'projects', 'meetings', 'chatfiles']), [], [], 5)), ['needs', 'projects', 'meetings']);
});

test('a screen you pin does not push an offered one out (Projects stays, in More if the bar is full)', () => {
  const screens = S(['needs', 'projects', 'meetings', 'chatfiles', 'ext:family']);
  assert.deepEqual(ids(offeredScreens(screens, ['ext:family'], [], 5)), ['ext:family', 'needs', 'projects', 'meetings']);
  assert.deepEqual(ids(offeredScreens(screens, ['ext:family', 'chatfiles'], [], 5)), ['ext:family', 'chatfiles', 'needs', 'projects', 'meetings']);
});

test('the limit, hidden screens and autofill off are kept', () => {
  const screens = S(['a', 'b', 'c', 'd', 'e', 'f']);
  assert.equal(offeredScreens(screens, ['d', 'e', 'f'], [], 5).length, 5);
  assert.deepEqual(ids(offeredScreens(screens, ['d'], ['a'], 5)), ['d', 'b', 'c']);
  assert.deepEqual(ids(offeredScreens(screens, ['d'], [], 5, false)), ['d']);
});
