const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const care = require('../dist-electron/engine/computerCare');
const { describeCareAction } = require('../dist-electron/engine/careLabels');
const { classifyTask } = require('../dist-electron/engine/taskClassifier');

test('each system gets only its own cleanup rows', () => {
  assert.deepEqual(Object.keys(care.cleanupPlaces('mac', '/Users/d')).sort(), ['caches', 'downloads_old', 'installers', 'trash', 'xcode']);
  assert.deepEqual(Object.keys(care.cleanupPlaces('windows', 'C:\\Users\\d', { TEMP: 'C:\\Users\\d\\AppData\\Local\\Temp' })).sort(), ['downloads_old', 'installers', 'temp', 'trash']);
  assert.equal(care.isInstaller('Setup.exe', 'windows'), true);
  assert.equal(care.isInstaller('Setup.exe', 'mac'), false);
  assert.equal(care.isInstaller('Zoom.pkg', 'mac'), true);
  assert.equal(care.carePlatform('darwin'), 'mac');
  assert.equal(care.carePlatform('win32'), 'windows');
});

test('old downloads: neither changed nor opened for 90 days; installers are their own row', () => {
  const now = Date.parse('2026-12-09');
  const old = now - 120 * 86400000;
  assert.equal(care.isOldDownload('trip.pdf', { mtimeMs: old, atimeMs: old }, 'mac', now), true);
  assert.equal(care.isOldDownload('trip.pdf', { mtimeMs: old, atimeMs: now - 86400000 }, 'mac', now), false, 'opened yesterday');
  assert.equal(care.isOldDownload('Zoom.dmg', { mtimeMs: old, atimeMs: old }, 'mac', now), false);
});

test('a real Downloads folder', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'hollo-care-'));
  const dl = path.join(home, 'Downloads');
  fs.mkdirSync(dl);
  fs.writeFileSync(path.join(dl, 'old.pdf'), Buffer.alloc(3000));
  fs.writeFileSync(path.join(dl, 'new.pdf'), Buffer.alloc(1000));
  fs.writeFileSync(path.join(dl, 'Setup.dmg'), Buffer.alloc(5000));
  const t = Date.now() / 1000 - 200 * 86400;
  fs.utimesSync(path.join(dl, 'old.pdf'), t, t);
  const oldScan = await care.cleanupScan('downloads_old', 'mac', home);
  assert.deepEqual(oldScan.files.map((f) => path.basename(f)), ['old.pdf']);
  assert.equal(oldScan.bytes, 3000);
  const inst = await care.cleanupScan('installers', 'mac', home);
  assert.deepEqual(inst.files.map((f) => path.basename(f)), ['Setup.dmg']);
  const folders = await care.homeFolders('other', home, 3000);
  assert.equal(folders[0].name, 'Downloads');
  assert.equal(folders[0].bytes, 9000);
  fs.rmSync(home, { recursive: true, force: true });
});

test('Windows apps from the registry: no updates, no system parts, one per name', () => {
  const apps = care.windowsAppsFromRegistry([
    { DisplayName: 'Spotify', EstimatedSize: 300000, InstallDate: '20260105', Publisher: 'Spotify AB' },
    { DisplayName: 'Spotify', EstimatedSize: 100 },
    { DisplayName: 'Update for Windows (KB5001)' },
    { DisplayName: 'Driver part', SystemComponent: 1 },
    { DisplayName: 'Office add-in', ParentKeyName: 'Office' },
    { DisplayName: '' },
  ]);
  assert.equal(apps.length, 1);
  assert.equal(apps[0].bytes, 300000 * 1024);
  assert.equal(new Date(apps[0].installed).toISOString().slice(0, 10), '2026-01-05');
});

test('Mac: last-used dates, unused apps, which apps may go to the Trash', () => {
  const t = care.parseMdlsDate('2026-11-30 08:12:44 +0000');
  assert.equal(new Date(t).toISOString(), '2026-11-30T08:12:44.000Z');
  assert.equal(care.parseMdlsDate('(null)'), undefined);
  const now = Date.parse('2026-12-09');
  const list = care.unusedApps([{ name: 'A', bytes: 1, lastUsed: now - 200 * 86400000 }, { name: 'B', bytes: 1, lastUsed: now }, { name: 'C', bytes: 1 }], 90, now);
  assert.deepEqual(list.map((a) => a.name), ['A']);
  assert.equal(care.macAppPathOk('/Applications/Zoom.app', '/Users/d'), true);
  assert.equal(care.macAppPathOk('/Users/d/Applications/Tool.app', '/Users/d'), true);
  assert.equal(care.macAppPathOk('/Applications/Safari.app', '/Users/d'), false);
  assert.equal(care.macAppPathOk('/Applications/Utilities/Terminal.app', '/Users/d'), false);
  assert.equal(care.macAppPathOk('/System/Applications/Notes.app', '/Users/d'), false);
  assert.equal(care.macAppPathOk('/Applications/../etc/x.app', '/Users/d'), false);
  assert.equal(care.macAppPathOk('/Applications/Zoom', '/Users/d'), false);
});

test('cards say what goes and whether it can come back', () => {
  assert.match(describeCareAction('clean', { item: 'trash' }, 'darwin').preview, /can't be undone/);
  assert.equal(describeCareAction('clean', { item: 'trash' }, 'win32').label, 'Empty the Recycle Bin');
  assert.match(describeCareAction('clean', { item: 'installers' }, 'win32').label, /\.exe/);
  assert.match(describeCareAction('clean', { item: 'installers' }, 'darwin').label, /\.dmg/);
  assert.match(describeCareAction('trash_file', { path: '/Users/d/x.iso' }, 'darwin').label, /x\.iso/);
});

test('sizes and routing', () => {
  assert.equal(care.bytesText(61.4e9), '61 GB');
  assert.equal(care.bytesText(1.25e9), '1.3 GB');
  for (const ask of ['כמה מקום נשאר לי במחשב?', 'what can I clean up on my mac', 'תנקה לי את המחשב', 'which installed apps do I never use']) {
    const c = classifyTask(ask);
    assert.ok(c.suggestedConnectors.includes('computer'), ask);
    assert.ok(!c.suggestedConnectors.includes('web_search'), ask);
  }
});
