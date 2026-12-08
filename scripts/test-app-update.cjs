const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  compareVersions, isVersion, releasesFromGitHub, previousRelease, releaseDownloadBase, pickMacInstaller,
  backupId, backupsToPrune, shouldAutoDownload, backupForVersion, onLaunch, onHealthy, shouldOfferRollback, updateMode, cleanPrefs, shortNotes,
} = require('../dist-electron/engine/appUpdate');

test('versions compare like semver, pre-releases before their release', () => {
  assert.equal(compareVersions('1.0.0', '1.0.1'), -1);
  assert.equal(compareVersions('v1.10.0', '1.9.9'), 1);
  assert.equal(compareVersions('1.2.0', '1.2.0'), 0);
  assert.equal(compareVersions('1.2.0-beta.1', '1.2.0'), -1);
  assert.equal(compareVersions('1.2.0-beta.2', '1.2.0-beta.10'), -1);
  assert.equal(compareVersions('1.2.0-alpha', '1.2.0-beta'), -1);
  assert.equal(isVersion('1.2'), false);
  assert.equal(isVersion('v2.0.0-rc.1'), true);
});

const GH = [
  { tag_name: 'v1.2.0', draft: false, prerelease: false, body: '## New\n- Updates', html_url: 'https://x/1.2.0' },
  { tag_name: 'v1.3.0-beta.1', draft: false, prerelease: true },
  { tag_name: 'v1.1.0', draft: false, prerelease: false },
  { tag_name: 'v1.4.0', draft: true, prerelease: false },
  { tag_name: 'nightly', draft: false },
  { tag_name: 'v1.0.0', draft: false, prerelease: false },
];

test('GitHub releases: drafts and odd tags left out, newest first', () => {
  const list = releasesFromGitHub(GH);
  assert.deepEqual(list.map((r) => r.version), ['1.3.0-beta.1', '1.2.0', '1.1.0', '1.0.0']);
  assert.equal(releasesFromGitHub({ message: 'rate limited' }).length, 0);
});

test('"Go back" picks the newest release older than this one, betas only on the beta channel', () => {
  const list = releasesFromGitHub(GH);
  assert.equal(previousRelease('1.2.0', list, 'stable').version, '1.1.0');
  assert.equal(previousRelease('1.3.0', list, 'stable').version, '1.2.0');
  assert.equal(previousRelease('1.3.0', list, 'beta').version, '1.3.0-beta.1');
  assert.equal(previousRelease('1.0.0', list, 'stable'), null);
  assert.equal(releaseDownloadBase('v1.1.0'), 'https://github.com/frenkelsergei-blip/hollo/releases/download/v1.1.0');
});

test('the Mac installer matches the processor', () => {
  const files = [{ url: 'Hollo-1.2.0-arm64-mac.zip' }, { url: 'Hollo-1.2.0-arm64.dmg', sha512: 'a' }, { url: 'Hollo-1.2.0.dmg', sha512: 'b' }];
  assert.equal(pickMacInstaller(files, 'arm64').url, 'Hollo-1.2.0-arm64.dmg');
  assert.equal(pickMacInstaller(files, 'x64').url, 'Hollo-1.2.0.dmg');
  assert.equal(pickMacInstaller([{ url: 'Hollo-1.2.0.dmg' }], 'arm64').url, 'Hollo-1.2.0.dmg');
  assert.equal(pickMacInstaller([{ url: 'Hollo.zip' }], 'arm64'), null);
});

test('backups: newest five kept, restore picks the newest of that version', () => {
  const b = (version, day) => ({ id: backupId(version, new Date(`2026-12-0${day}T10:00:00Z`)), version, takenAt: `2026-12-0${day}T10:00:00.000Z`, reason: '' });
  const all = [b('1.0.0', 1), b('1.0.0', 2), b('1.1.0', 3), b('1.1.0', 4), b('1.2.0', 5), b('1.2.0', 6), b('1.2.0', 7)];
  assert.deepEqual(backupsToPrune(all, 5), [all[1].id, all[0].id]);
  assert.equal(backupForVersion(all, '1.1.0').id, all[3].id);
  assert.equal(backupForVersion(all, '0.9.0'), null);
  assert.match(all[0].id, /^1\.0\.0__2026-12-01T10-00-00-000Z$/);
});

test('start-up guard: two failed starts after an update offer to go back', () => {
  let g = onLaunch({ version: '1.1.0', failedStarts: 0 }, '1.2.0');
  assert.equal(g.previousVersion, '1.1.0');
  assert.equal(shouldOfferRollback(g), false); // first start of 1.2.0
  g = onLaunch(g, '1.2.0');
  assert.equal(shouldOfferRollback(g), false); // one failed start
  g = onLaunch(g, '1.2.0');
  assert.equal(shouldOfferRollback(g), true); // two failed starts, this is the third try
  g = onHealthy(g);
  assert.equal(g.failedStarts, 0);
  assert.equal(shouldOfferRollback(onLaunch(g, '1.2.0')), false);
  // a fresh install has nothing to go back to
  const fresh = onLaunch(onLaunch(onLaunch(null, '1.0.0'), '1.0.0'), '1.0.0');
  assert.equal(shouldOfferRollback(fresh), false);
});

test('update mode and preferences', () => {
  assert.equal(updateMode({ packaged: false, platform: 'win32', macSigned: false }), 'source');
  assert.equal(updateMode({ packaged: true, platform: 'win32', macSigned: false }), 'auto');
  assert.equal(updateMode({ packaged: true, platform: 'darwin', macSigned: false }), 'assisted');
  assert.equal(updateMode({ packaged: true, platform: 'darwin', macSigned: true }), 'auto');
  assert.deepEqual(cleanPrefs(null), { auto: true, channel: 'stable' });
  assert.deepEqual(cleanPrefs({ auto: false, channel: 'nightly' }), { auto: false, channel: 'stable' });
  assert.deepEqual(cleanPrefs({ auto: true, channel: 'beta', skip: '1.2.0' }), { auto: true, channel: 'beta', skip: '1.2.0' });
  // after going back from 1.2.0, 1.2.0 is offered but not downloaded on its own; 1.2.1 is
  const prefs = cleanPrefs({ auto: true, skip: '1.2.0' });
  assert.equal(shouldAutoDownload(prefs, 'auto', '1.2.0'), false);
  assert.equal(shouldAutoDownload(prefs, 'auto', '1.2.1'), true);
  assert.equal(shouldAutoDownload(cleanPrefs({ auto: false }), 'auto', '1.2.1'), false);
  assert.equal(shouldAutoDownload(cleanPrefs({}), 'source', '1.2.1'), false);
  assert.equal(shortNotes('<p>## Fixes</p>\n\n\n\n- one'), 'Fixes\n\n- one');
  assert.equal(shortNotes('x'.repeat(700)).length, 600);
});
