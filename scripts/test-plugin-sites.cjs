const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseUserPlugin, pluginActionUrl, pluginSites } = require('../dist-electron/engine/userPluginManifest');
const { applyStorageOp, parseStorageOp, pluginStorageFile, pluginStorageOp, PLUGIN_STORAGE_MAX_BYTES } = require('../dist-electron/engine/pluginStorage');
const { reviewPlugin } = require('../dist-electron/engine/pluginWizard');

const teams = {
  apiVersion: 1, id: 'my-teams', name: 'My teams', screen: { label: 'My teams' },
  http: {
    baseUrl: 'https://site.api.espn.com/apis/site/v2/sports',
    sites: { sportsdb: 'https://www.thesportsdb.com/api/v1/json/123/' },
    actions: [
      { name: 'nba_team', method: 'GET', path: '/basketball/nba/teams/{team}' },
      { name: 'last_games', method: 'GET', site: 'sportsdb', path: '/eventslast.php' },
    ],
  },
};

test('a plugin can name extra sites, and each action runs on its own site', () => {
  const p = parseUserPlugin(teams, 'f').plugin;
  assert.ok(p, 'parses');
  assert.deepEqual(pluginSites(p.http), ['https://site.api.espn.com/apis/site/v2/sports', 'https://www.thesportsdb.com/api/v1/json/123']);
  const last = p.http.actions.find((a) => a.name === 'last_games');
  assert.equal(pluginActionUrl(p.http, last, '', { id: 133604 }), 'https://www.thesportsdb.com/api/v1/json/123/eventslast.php?id=133604');
  const review = reviewPlugin(p);
  assert.match(JSON.stringify(review), /thesportsdb\.com/);
});

test('extra sites are checked: real addresses, at most 3, and actions only name known ones', () => {
  const withSites = (sites, site = undefined) => parseUserPlugin({ ...teams, http: { ...teams.http, sites, actions: [{ name: 'a', method: 'GET', path: '/x', site }] } }, 'f');
  assert.ok(withSites({ a: 'ftp://x.test' }).error);
  assert.ok(withSites({ a: 'https://a.test', b: 'https://b.test', c: 'https://c.test', d: 'https://d.test' }).error);
  assert.ok(withSites({ a: 'https://a.test' }, 'nope').error);
  assert.ok(withSites({ a: 'https://a.test' }, 'a').plugin);
});

test('{name} in a path is filled as one segment, and left out of the query', () => {
  const p = parseUserPlugin(teams, 'f').plugin;
  const nba = p.http.actions.find((a) => a.name === 'nba_team');
  assert.equal(pluginActionUrl(p.http, nba, '', { team: 'por', lang: 'en' }), 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/por?lang=en');
  assert.equal(pluginActionUrl(p.http, nba, '', { team: '../../x' }), 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/..%2F..%2Fx');
  assert.deepEqual(pluginActionUrl(p.http, nba, '', {}), { error: 'Missing "team"' });
});

test('plugin storage: get, set, remove, keys, and a size limit', () => {
  let store = {};
  let r = applyStorageOp(store, { op: 'set', key: 'teams', value: ['Maccabi Haifa', 'Portland'] });
  assert.equal(r.result.ok, true);
  store = r.next;
  assert.deepEqual(applyStorageOp(store, { op: 'get', key: 'teams' }).result.data, ['Maccabi Haifa', 'Portland']);
  assert.equal(applyStorageOp(store, { op: 'get', key: 'none' }).result.data, null);
  assert.deepEqual(applyStorageOp(store, { op: 'keys' }).result.data, ['teams']);
  assert.equal(applyStorageOp(store, { op: 'get', key: 'bad key!' }).result.ok, false);
  assert.equal(applyStorageOp(store, { op: 'set', key: 'big', value: 'x'.repeat(PLUGIN_STORAGE_MAX_BYTES) }).result.ok, false);
  r = applyStorageOp(store, { op: 'remove', key: 'teams' });
  assert.deepEqual(r.next, {});
  assert.equal(parseStorageOp({ op: 'drop' }), null);
  assert.equal(parseStorageOp('x'), null);
  assert.equal(pluginStorageFile('/d', '../etc'), null);
});

test('plugin storage is saved to its own file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hollo-pdata-'));
  assert.deepEqual(pluginStorageOp(dir, 'my-teams', { op: 'set', key: 'teams', value: ['Portland'] }), { ok: true });
  assert.deepEqual(pluginStorageOp(dir, 'my-teams', { op: 'get', key: 'teams' }), { ok: true, data: ['Portland'] });
  assert.ok(fs.existsSync(path.join(dir, 'my-teams.json')));
  assert.equal(pluginStorageOp(dir, 'my-teams', { op: 'nope' }).ok, false);
});

test('the phone page gets the bridge first in <head>, never inside a script', () => {
  const { remoteIndexHtml, REMOTE_BRIDGE_TAG } = require('../dist-electron/remote/remoteIndex');
  const built = '<!doctype html><html><head><meta name="viewport" content="x"><script>/* loads through <link rel="modulepreload"> */ var a = 1;</script><link rel="modulepreload" href="/a.js"></head><body></body></html>';
  const out = remoteIndexHtml(built, '<meta name="theme-color">');
  assert.ok(out.startsWith(`<!doctype html><html><head><meta name="theme-color">${REMOTE_BRIDGE_TAG}<script>`));
  assert.equal(out.split(REMOTE_BRIDGE_TAG).length, 2, 'injected once');
  assert.ok(!/name="viewport"/.test(out), "the computer's viewport tag is replaced");
  const fs = require('fs');
  const path = require('path');
  const real = path.join(__dirname, '../dist/index.html');
  if (fs.existsSync(real)) {
    const page = remoteIndexHtml(fs.readFileSync(real, 'utf8'), '');
    const at = page.indexOf(REMOTE_BRIDGE_TAG);
    const before = page.slice(0, at);
    assert.equal((before.match(/<script\b/gi) || []).length, (before.match(/<\/script>/gi) || []).length, 'not inside a script');
  }
});
