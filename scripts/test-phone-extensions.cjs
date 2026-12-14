const assert = require('node:assert/strict');
const { test } = require('node:test');
const { openToPhone, phoneExtension, extensionFile, extensionFileType } = require('../dist-electron/engine/phoneExtensions');

test('an add-on is closed to the phone until it opens a handler of its own', () => {
  assert.equal(phoneExtension('sample'), undefined);
  assert.equal(phoneExtension(undefined), undefined);
  openToPhone('sample', { handler: () => 'hi', files: () => 'http://127.0.0.1:4999' });
  assert.equal(phoneExtension('sample').handler(), 'hi');
  assert.equal(phoneExtension('other'), undefined);
});

test('its files: only from its own server on this computer, never its API', () => {
  assert.equal(extensionFile('/ext/sample/art/cat.webp'), 'http://127.0.0.1:4999/art/cat.webp');
  for (const p of ['/ext/other/a.webp', '/ext/sample', '/ext/sample//evil.example/a.webp', '/ext/sample/api/host/call', '/ext/sample/art/../api/x', '/ext/sample/%61pi/x', '/ext/sample//api/x']) assert.equal(extensionFile(p), null, p);
  openToPhone('away', { handler: () => null, files: () => 'http://192.168.1.5:80' });
  assert.equal(extensionFile('/ext/away/a.webp'), null);
  openToPhone('off', { handler: () => null, files: () => '' });
  assert.equal(extensionFile('/ext/off/a.webp'), null);
});

test('only pictures and sounds are passed on', () => {
  assert.ok(extensionFileType('image/webp') && extensionFileType('audio/mpeg'));
  for (const t of ['text/html', 'image/svg+xml', 'application/javascript', null]) assert.ok(!extensionFileType(t), String(t));
});

test('through the phone server: a paired phone reaches what was opened, an unpaired one nothing', async (t) => {
  const http = require('node:http');
  const os = require('node:os');
  const Module = require('node:module');
  const load = Module._load;
  Module._load = function (request, ...rest) {
    return request === 'electron' ? { app: { getPath: () => os.tmpdir(), getVersion: () => '0', isPackaged: false, on() {} }, ipcMain: { handle() {} }, BrowserWindow: class {}, Notification: class {}, shell: {}, safeStorage: {}, net: {}, nativeImage: {}, clipboard: {} } : load.call(this, request, ...rest);
  };
  t.after(() => { Module._load = load; });
  const { startRemoteServer, stopRemoteServer } = require('../dist-electron/remote/server');
  const own = http.createServer((req, res) => {
    const type = req.url.endsWith('.html') ? 'text/html' : 'audio/mpeg';
    const part = req.headers.range === 'bytes=0-1';
    res.writeHead(part ? 206 : 200, { 'content-type': type, ...(part ? { 'content-range': 'bytes 0-1/4' } : {}) });
    res.end(part ? 'ab' : 'abcd');
  });
  await new Promise((r) => own.listen(0, '127.0.0.1', r));
  const port = 20000 + Math.floor(Math.random() * 20000);
  await startRemoteServer({ handlers: new Map([['orion:ext:shut', () => 'no']]), distDir: os.tmpdir(), preloadPath: require.resolve('../dist-electron/preload.js'), getPinSecret: () => '123456', getSigningKey: () => 'k'.repeat(32), rotatePin() {} }, port);
  t.after(() => { stopRemoteServer(); own.close(); });
  openToPhone('demo', { handler: (a, b) => ({ a, b }), files: () => `http://127.0.0.1:${own.address().port}` });
  const at = `http://127.0.0.1:${port}`;
  const call = (args, cookie) => fetch(`${at}/api/call`, { method: 'POST', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify({ method: 'invokeExtension', args }) });
  assert.equal((await call(['demo', 'x'])).status, 401);
  const pair = await fetch(`${at}/pair`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'pin=123456' });
  const cookie = (pair.headers.get('set-cookie') || '').split(';')[0];
  assert.ok(cookie, 'paired');
  assert.deepEqual(await (await call(['demo', 'x', { n: 1 }], cookie)).json(), { result: { a: 'x', b: { n: 1 } } });
  assert.equal((await call(['shut'], cookie)).status, 403);
  assert.notEqual((await fetch(`${at}/ext/demo/a.mp3`, { redirect: 'manual' })).status, 200);
  const sound = await fetch(`${at}/ext/demo/a.mp3`, { headers: { cookie, range: 'bytes=0-1' } });
  assert.deepEqual([sound.status, await sound.text()], [206, 'ab']);
  assert.equal((await fetch(`${at}/ext/demo/a.html`, { headers: { cookie } })).status, 404);
});
