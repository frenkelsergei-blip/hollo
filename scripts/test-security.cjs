// Checks for the fixes from the security review: PowerShell quoting, the public-web guard
const test = require('node:test');
const assert = require('node:assert/strict');

test('PowerShell strings: typographic quotes cannot end the string', () => {
  const { psLit, psEscape } = require('../dist-electron/engine/powershell');
  assert.equal(psLit("it's"), "'it''s'");
  assert.equal(psLit('a\u2019; calc; \u2018'), "'a\u2019\u2019; calc; \u2018\u2018'");
  assert.equal(psEscape('\u201A\u201B'), '\u201A\u201A\u201B\u201B');
  assert.equal(psLit(undefined), "''");
});

test('Windows Search SQL: typographic quotes are escaped too', () => {
  const { windowsSearchSql } = require('../dist-electron/engine/fileSearch');
  const sql = windowsSearchSql({ query: 'x\u2019 OR 1=1', kind: 'any', limit: 5 }, 'C:\\Users\\a');
  assert.ok(!/\u2019(?!')/.test(sql.replace(/''/g, '')), sql);
});

test('fetching pages never reaches this computer or the home network, however the address is written', () => {
  const { isPrivateAddress } = require('../dist-electron/connectors/builtin/webSearch');
  for (const a of ['127.0.0.1', '10.0.0.5', '192.168.1.1', '169.254.169.254', '::1', '::', '::ffff:127.0.0.1', '::ffff:7f00:1',
    '::ffff:c0a8:101', '::127.0.0.1', '64:ff9b::a00:1', '2002:c0a8:101::1', 'fe80::1', 'fd12::1', 'ff02::1', 'nonsense'])
    assert.equal(isPrivateAddress(a), true, a);
  for (const a of ['8.8.8.8', '1.1.1.1', '2606:4700::1111', '::ffff:8.8.8.8', '2a00:1450:4001::200e'])
    assert.equal(isPrivateAddress(a), false, a);
});

test('local AES-256-GCM secret sealing: round-trips, enforces 0600 keyfile, and rejects tampering', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const { LOCAL_SECRET_PREFIX, encryptLocalSecrets, decryptLocalSecrets } = require('../dist-electron/localSecrets');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hollo-sec-'));
  const keyPath = path.join(dir, 'hollo-secret.key');
  const payload = JSON.stringify({ 'credentials.openaiKey': 'sk-test-12345' });
  const sealed = encryptLocalSecrets(payload, keyPath);
  assert.ok(sealed.startsWith(LOCAL_SECRET_PREFIX));
  assert.ok(!sealed.includes('sk-test-12345'));
  assert.equal(decryptLocalSecrets(sealed, keyPath), payload);
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(keyPath).mode & 0o777, 0o600);
  }
  const tampered = sealed.slice(0, -4) + (sealed.endsWith('AAAA') ? 'BBBB' : 'AAAA');
  assert.throws(() => decryptLocalSecrets(tampered, keyPath));
  assert.equal(decryptLocalSecrets('legacy-keychain-blob', keyPath), null);
});
