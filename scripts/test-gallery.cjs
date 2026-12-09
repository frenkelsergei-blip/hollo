const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createHash, generateKeyPairSync, sign } = require('crypto');
const { checkAppFile, newerVersion, parseRegistry, safeGalleryPath, verifyRegistry, GALLERY_PUBLIC_KEY } = require('../dist-electron/engine/gallery');

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const pub = publicKey.export({ type: 'spki', format: 'pem' });
const bundle = Buffer.from(JSON.stringify({ holloPlugin: 1, plugin: { apiVersion: 1, id: 'tide-times', name: 'Tide times', version: '1.2.0' } }));
const entry = { id: 'tide-times', name: 'Tide times', description: 'High and low tide', version: '1.2.0', author: 'someone', sites: ['api.tides.example'], capabilities: [], screen: true, records: false, file: 'apps/tide-times/tide-times-1.2.0.hollo-plugin.json', sha256: createHash('sha256').update(bundle).digest('hex'), size: bundle.length };

test('only a list signed with the Gallery key is trusted', () => {
  const bytes = Buffer.from(JSON.stringify({ format: 1, generated: 'now', apps: [entry], blocked: [] }));
  const sig = sign(null, bytes, privateKey).toString('base64');
  assert.equal(verifyRegistry(bytes, sig, pub), true);
  assert.equal(verifyRegistry(Buffer.concat([bytes, Buffer.from(' ')]), sig, pub), false, 'a changed list fails');
  assert.equal(verifyRegistry(bytes, sig), false, 'another key fails');
  assert.equal(verifyRegistry(bytes, 'nonsense', pub), false);
  assert.match(GALLERY_PUBLIC_KEY, /BEGIN PUBLIC KEY/);
});

test('the list keeps well-formed apps and drops the rest, and blocked apps are not offered', () => {
  const reg = parseRegistry({
    format: 1, generated: 'now',
    apps: [entry, { ...entry, id: 'Bad Id' }, { ...entry, id: 'x2', file: 'https://evil.example/x' }, { ...entry, id: 'x3', file: 'apps/x3/../../etc' }, { ...entry, id: 'x4', file: 'apps/x4/a.json', size: 99999999 }, { ...entry, id: 'gone', file: 'apps/gone/g.json' }],
    blocked: [{ id: 'gone', reason: 'broken' }],
  });
  assert.deepEqual(reg.apps.map((a) => a.id), ['tide-times']);
  assert.deepEqual(reg.blocked, [{ id: 'gone', reason: 'broken' }]);
  assert.match(parseRegistry({ format: 2, apps: [] }).error, /another version/);
  assert.equal(safeGalleryPath('apps/a/b.json', 'a'), 'apps/a/b.json');
  assert.equal(safeGalleryPath('apps/b/b.json', 'a'), null);
});

test('an app file must match its list entry exactly', () => {
  assert.ok('text' in checkAppFile(bundle, entry));
  assert.match(checkAppFile(Buffer.concat([bundle, Buffer.from(' ')]), entry).error, /did not download completely/);
  const other = Buffer.from(JSON.stringify({ holloPlugin: 1, plugin: { id: 'tide-times', version: '1.3.0' } }));
  assert.match(checkAppFile(other, { ...entry, size: other.length, sha256: createHash('sha256').update(other).digest('hex') }).error, /not the app the Gallery lists/);
  const bent = Buffer.from(bundle);
  bent[bent.length - 2] = 32;
  assert.match(checkAppFile(bent, entry).error, /does not match/);
});

test('versions compare part by part', () => {
  assert.equal(newerVersion('1.10.0', '1.9.3'), true);
  assert.equal(newerVersion('1.0.0', '1.0.0'), false);
  assert.equal(newerVersion('0.9.9', '1.0.0'), false);
});
