const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
process.env.HOLLO_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-')); // never touch the real home
const { resolveAppHome } = require('../dist-electron/platform');
const { parseExtensionBundle, installExtensionBundle, packExtensionFolder } = require('../dist-electron/extensions');

const home = () => fs.mkdtempSync(path.join(os.tmpdir(), 'home-'));

test('a new computer uses ~/.hollo', () => {
  const h = home();
  assert.equal(resolveAppHome(h, { move: true }), path.join(h, '.hollo'));
  assert.ok(!fs.existsSync(path.join(h, '.orion')));
});

test('~/.orion moves to ~/.hollo once, leaving a link', () => {
  const h = home();
  fs.mkdirSync(path.join(h, '.orion', 'extensions', 'x'), { recursive: true });
  fs.writeFileSync(path.join(h, '.orion', 'extensions', 'x', 'extension.json'), '{}');
  assert.equal(resolveAppHome(h, { move: true }), path.join(h, '.hollo'));
  assert.ok(fs.existsSync(path.join(h, '.hollo', 'extensions', 'x', 'extension.json')));
  assert.ok(fs.lstatSync(path.join(h, '.orion')).isSymbolicLink());
  assert.ok(fs.existsSync(path.join(h, '.orion', 'extensions', 'x', 'extension.json'))); // old paths still work
  // next start: nothing to do
  assert.equal(resolveAppHome(h, { move: true }), path.join(h, '.hollo'));
});

test('an existing ~/.hollo is merged in; only what both have is parked', () => {
  const h = home();
  fs.mkdirSync(path.join(h, '.orion', 'models', 'whisper'), { recursive: true });
  fs.writeFileSync(path.join(h, '.orion', 'models', 'whisper', 'w.bin'), 'old');
  fs.mkdirSync(path.join(h, '.hollo', 'models', 'kokoro'), { recursive: true });
  fs.writeFileSync(path.join(h, '.hollo', 'models', 'kokoro', 'k.onnx'), 'k');
  fs.mkdirSync(path.join(h, '.hollo', 'plugins'), { recursive: true });
  fs.writeFileSync(path.join(h, '.hollo', 'plugins', 'p.json'), '{}');
  fs.writeFileSync(path.join(h, '.orion', 'same.txt'), 'orion');
  fs.writeFileSync(path.join(h, '.hollo', 'same.txt'), 'hollo');
  assert.equal(resolveAppHome(h, { move: true }), path.join(h, '.hollo'));
  assert.ok(fs.existsSync(path.join(h, '.hollo', 'models', 'whisper', 'w.bin')));
  assert.ok(fs.existsSync(path.join(h, '.hollo', 'models', 'kokoro', 'k.onnx')));
  assert.ok(fs.existsSync(path.join(h, '.hollo', 'plugins', 'p.json')));
  assert.equal(fs.readFileSync(path.join(h, '.hollo', 'same.txt'), 'utf8'), 'orion');
  const parked = fs.readdirSync(h).find((n) => n.startsWith('.hollo.before-orion-'));
  assert.deepEqual(fs.readdirSync(path.join(h, parked)), ['same.txt']);
});

test('nothing left to park: the set-aside folder goes away', () => {
  const h = home();
  fs.mkdirSync(path.join(h, '.orion', 'extensions'), { recursive: true });
  fs.mkdirSync(path.join(h, '.hollo', 'models'), { recursive: true });
  resolveAppHome(h, { move: true });
  assert.ok(fs.existsSync(path.join(h, '.hollo', 'models')));
  assert.ok(!fs.readdirSync(h).some((n) => n.startsWith('.hollo.before-orion-')));
});

test('scripts and tests only look: the old folder stays where it is', () => {
  const h = home();
  fs.mkdirSync(path.join(h, '.orion'));
  assert.equal(resolveAppHome(h, { move: false }), path.join(h, '.orion'));
  assert.ok(!fs.existsSync(path.join(h, '.hollo')));
});

const bundle = (over = {}) => JSON.stringify({ holloExtension: 1, extension: { apiVersion: 1, id: 'my-home', name: 'My home', version: '1.0.0', main: 'main.js', renderer: 'renderer.js' }, files: { 'main.js': 'exports.extensions = [];', 'renderer.js': '' }, ...over });

test('a plugin with code installs from one file, and an update keeps the old copy', () => {
  const dir = path.join(home(), 'extensions');
  const r = installExtensionBundle(bundle(), dir);
  assert.deepEqual([r.id, r.version, r.replaced], ['my-home', '1.0.0', undefined]);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'my-home')).sort(), ['extension.json', 'main.js', 'renderer.js']);
  const r2 = installExtensionBundle(bundle({ extension: { apiVersion: 1, id: 'my-home', name: 'My home', version: '1.1.0', main: 'main.js' } }), dir);
  assert.equal(r2.replaced, '1.0.0');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'my-home', 'extension.json'), 'utf8')).version, '1.1.0');
  assert.equal(fs.readdirSync(path.join(path.dirname(dir), 'extensions-previous')).length, 1);
  assert.deepEqual(fs.readdirSync(dir).filter((n) => n.startsWith('.')), []);
});

test('bad bundles are refused with a plain sentence', () => {
  assert.throws(() => parseExtensionBundle('{"holloPlugin":1}'), /isn’t a Hollo plugin file/);
  assert.throws(() => parseExtensionBundle(bundle({ files: { '../evil.js': 'x' } })), /won’t install/);
  assert.throws(() => parseExtensionBundle(bundle({ files: { 'sub/a.js': 'x' } })), /won’t install/);
  assert.throws(() => parseExtensionBundle(bundle({ files: { 'run.sh': 'x' } })), /won’t install/);
  assert.throws(() => parseExtensionBundle(bundle({ files: { 'renderer.js': '' } })), /main.js, but that file isn’t in it/);
  assert.throws(() => parseExtensionBundle(bundle({ extension: { apiVersion: 1, id: 'Bad Id' } })), /lowercase/);
  assert.throws(() => parseExtensionBundle(bundle({ extension: { apiVersion: 99, id: 'ok-id' } })), /newer Hollo/);
});

test('a plugin with many pictures fits, and one past the limit is refused', () => {
  const sized = (mb) => bundle({ files: { 'main.js': 'exports.extensions = [];', 'renderer.js': '', 'files.json': 'x'.repeat(mb * 1024 * 1024) } });
  assert.equal(parseExtensionBundle(sized(11)).meta.id, 'my-home');
  assert.throws(() => parseExtensionBundle(sized(13)), /bigger than 12 MB/);
  assert.throws(() => parseExtensionBundle(sized(19)), /too big for a plugin/);
});

test('a folder packs into a bundle that installs the same files', () => {
  const src = path.join(home(), 'my-home');
  fs.mkdirSync(src);
  fs.writeFileSync(path.join(src, 'extension.json'), JSON.stringify({ apiVersion: 1, id: 'my-home', name: 'My home', version: '2.0.0', main: 'main.js', style: 'renderer.css' }));
  fs.writeFileSync(path.join(src, 'main.js'), 'exports.extensions = [];');
  fs.writeFileSync(path.join(src, 'renderer.css'), '.x{}');
  fs.writeFileSync(path.join(src, 'notes.bin'), 'skipped');
  const dir = path.join(home(), 'extensions');
  installExtensionBundle(packExtensionFolder(src), dir);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'my-home')).sort(), ['extension.json', 'main.js', 'renderer.css']);
});
