const assert = require('node:assert/strict');
const { test } = require('node:test');
const o = require('../dist-electron/engine/outlookData');
const plugins = require('../dist-electron/engine/plugins');

test('Windows reads: scripts are safe and run encoded', () => {
  const s = o.outlookContactsScript("O'Brien; Remove-Item C:\\", 5);
  assert.match(s, /\$q = 'O''Brien; Remove-Item C:\\'/); // a name is only ever a quoted string
  const args = o.powershellArgs('Write-Output "שלום"');
  assert.equal(args[args.length - 2], '-EncodedCommand');
  assert.equal(Buffer.from(args[args.length - 1], 'base64').toString('utf16le'), 'Write-Output "שלום"');
  for (const script of [o.outlookCalendarScript(new Date(), new Date(Date.now() + 864e5)), o.outlookTasksScript(10), o.outlookMailScript(5, true)]) {
    assert.match(script, /OutputEncoding = \[System\.Text\.Encoding\]::UTF8/);
    assert.match(script, /ConvertTo-Json -InputObject @\(/);
  }
});

test('Windows reads: answers become the same shapes as on the Mac', () => {
  assert.deepEqual(o.parseOutlookJson(''), []);
  assert.deepEqual(o.parseOutlookJson('not json'), []);
  assert.equal(o.parseOutlookJson('\uFEFF{"title":"a"}').length, 1);
  const ev = o.outlookEvents('[{"calendar":"Outlook","title":"חוג","start":"2026-12-07T14:45:00.000Z","end":"2026-12-07T15:45:00.000Z","allDay":false,"location":""},{"title":""}]');
  assert.equal(ev.length, 1);
  assert.equal(ev[0].location, undefined);
  assert.match(o.outlookErrorMessage('calendar', new Error('Retrieving the COM class factory failed: 80040154 Class not registered')), /isn't installed/);
});

test('Computer apps plugin is on both Mac and Windows', () => {
  const m = plugins.BUILTIN_PLUGINS.find((p) => p.id === 'mac-apps');
  assert.deepEqual(m.platforms, ['darwin', 'win32']);
  assert.equal(plugins.pluginOnThisPlatform({ hostPlatform: 'win32' }, m), true);
  assert.equal(plugins.pluginOnThisPlatform({ hostPlatform: 'linux' }, m), false);
});
