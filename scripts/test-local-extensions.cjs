// Extensions kept in a folder on the computer (electron/extensions.ts): found, loaded with Hollo's own
// modules, broken ones skipped, and "start off" ones switched off the first time only.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ext = require('../dist-electron/extensions');

function folder(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hollo-ext-'));
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), typeof content === 'string' ? content : JSON.stringify(content));
  }
  return dir;
}

test('loads an extension folder, sharing Hollo modules through hollo/electron/<path>', () => {
  const dir = folder({
    'demo/extension.json': { apiVersion: 1, id: 'demo', name: 'Demo', version: '1.0.0', main: 'main.js', renderer: 'renderer.js', style: 'renderer.css', startOff: true },
    // JSON.stringify: a Windows path's backslashes must not be read as escapes
    'demo/main.js': `const plugins = require('hollo/electron/engine/plugins'); exports.extensions = [{ id: 'demo', plugins: [{ apiVersion: 1, id: 'demo', name: 'Demo', description: '', version: '1.0.0', defaultEnabled: true }], connectors: [{ id: 'demo_c' }], shared: plugins.pluginEnabled === require(${JSON.stringify(path.resolve(__dirname, '../dist-electron/engine/plugins'))}).pluginEnabled }];`,
    'demo/renderer.js': 'window.__holloHost.register([{ id: "demo" }]);',
    'demo/renderer.css': '.demo{}',
  });
  const list = ext.loadLocalExtensionsForTest(dir);
  assert.deepStrictEqual(list.map((x) => x.id), ['demo']);
  assert.strictEqual(list[0].shared, true, 'the extension gets the same module instance as the app');
  const [info] = ext.localExtensions();
  assert.strictEqual(info.loaded, true);
  const bundles = ext.localRendererBundles();
  assert.strictEqual(bundles.length, 1);
  assert.match(bundles[0].code, /register/);
  assert.strictEqual(bundles[0].css, '.demo{}');
});

test('broken or unsafe folders are reported and skipped', () => {
  const dir = folder({
    'a/extension.json': { apiVersion: 1, id: 'Bad Id', main: 'main.js' },
    'b/extension.json': { apiVersion: 99, id: 'future' },
    'c/extension.json': { apiVersion: 1, id: 'escape', main: '../outside.js' },
    'd/extension.json': { apiVersion: 1, id: 'throws', main: 'main.js' },
    'd/main.js': 'throw new Error("boom")',
    'e/readme.txt': 'no manifest',
    'f/extension.json': { apiVersion: 1, id: 'sneaky', main: 'main.js' },
    'f/main.js': "require('hollo/electron/../package.json'); exports.extensions = [{ id: 'sneaky' }];",
  });
  const list = ext.loadLocalExtensionsForTest(dir);
  assert.deepStrictEqual(list, []);
  const byDir = Object.fromEntries(ext.localExtensions().map((x) => [path.basename(x.dir), x]));
  assert.match(byDir.a.problem, /lowercase/);
  assert.match(byDir.b.problem, /API 99/);
  assert.match(byDir.c.problem, /missing/);
  assert.match(byDir.d.problem, /boom/);
  assert.match(byDir.e.problem, /No extension.json/);
  assert.match(byDir.f.problem, /Bad Hollo module path/);
});

test('start-off extensions are switched off only the first time they are found', () => {
  const list = [{ id: 'team-hub', plugins: [{ id: 'team-hub' }], connectors: [{ id: 'team_c' }] }, { id: 'home-hub', plugins: [{ id: 'home-hub' }], connectors: [{ id: 'home_c' }] }];
  const found = [
    { id: 'team-hub', loaded: true, startOff: true, extensionIds: ['team-hub'] },
    { id: 'home-hub', loaded: true, startOff: false, extensionIds: ['home-hub'] },
  ];
  const first = ext.firstSeenOff(undefined, found, list);
  assert.deepStrictEqual(first, { plugins: ['team-hub'], connectors: ['team_c'], seen: ['team-hub', 'home-hub'] });
  const again = ext.firstSeenOff(first.seen, found, list);
  assert.deepStrictEqual(again, { plugins: [], connectors: [], seen: ['team-hub', 'home-hub'] });
});
