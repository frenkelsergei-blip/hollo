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
