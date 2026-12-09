// A plugin screen's pictures (http.images + hollo.image) and calendar events ("calendar")
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { parseUserPlugin } = require('../dist-electron/engine/userPluginManifest');
const { reviewPlugin } = require('../dist-electron/engine/pluginWizard');
const img = require('../dist-electron/engine/pluginImages');
const cal = require('../dist-electron/engine/pluginCalendar');

const base = {
  apiVersion: 1, id: 'my-teams', name: 'My teams', screen: { label: 'My teams', file: 'screen.html' },
  http: { baseUrl: 'https://site.api.espn.com', actions: [{ name: 'team', method: 'GET', path: '/x' }] },
};

test('http.images: https sites only, at most 4, kept as origins and named in the review', () => {
  const p = parseUserPlugin({ ...base, http: { ...base.http, images: ['https://a.espncdn.com', 'https://r2.thesportsdb.com/'] } }, '/x/plugin.json').plugin;
  assert.deepEqual(p.http.images, ['https://a.espncdn.com', 'https://r2.thesportsdb.com']);
  assert.match(reviewPlugin(p).access.join('\n'), /pictures from a\.espncdn\.com, r2\.thesportsdb\.com/);
  assert.match(parseUserPlugin({ ...base, http: { ...base.http, images: ['http://a.espncdn.com'] } }, '/x').error, /https sites only/);
  assert.match(parseUserPlugin({ ...base, http: { ...base.http, images: ['https://a.espncdn.com/i/teamlogos'] } }, '/x').error, /no paths/);
  assert.match(parseUserPlugin({ ...base, http: { ...base.http, images: ['https://a.x', 'https://b.x', 'https://c.x', 'https://d.x', 'https://e.x'] } }, '/x').error, /at most 4/);
  assert.equal(parseUserPlugin(base, '/x').plugin.http.images, undefined);
});

test('hollo.image: only from the named sites, only pictures, not too big, as a data: URL, cached', async () => {
  const sites = ['https://a.espncdn.com'];
  assert.equal(img.allowedImageUrl(sites, 'https://a.espncdn.com/i/teamlogos/nba/500/por.png'), 'https://a.espncdn.com/i/teamlogos/nba/500/por.png');
  assert.equal(img.allowedImageUrl(sites, 'http://a.espncdn.com/x.png'), null);
  assert.equal(img.allowedImageUrl(sites, 'https://evil.com/x.png'), null);
  assert.equal(img.allowedImageUrl(sites, 'https://user:pw@a.espncdn.com/x.png'), null);
  assert.equal(img.allowedImageUrl(undefined, 'https://a.espncdn.com/x.png'), null);
  let calls = 0;
  const png = (type = 'image/png', size = 10) => async () => { calls++; return { ok: true, status: 200, type, bytes: new Uint8Array(size) }; };
  const r = await img.pluginImage(sites, 'https://a.espncdn.com/a.png', png());
  assert.equal(r.ok, true);
  assert.match(r.data, /^data:image\/png;base64,/);
  await img.pluginImage(sites, 'https://a.espncdn.com/a.png', png());
  assert.equal(calls, 1, 'second time from the cache');
  assert.match((await img.pluginImage(sites, 'https://a.espncdn.com/b.html', png('text/html'))).error, /not a picture/);
  assert.match((await img.pluginImage(sites, 'https://a.espncdn.com/c.png', png('image/png', img.IMAGE_MAX_BYTES + 1))).error, /too big/);
  assert.match((await img.pluginImage(sites, 'https://other.com/c.png', png())).error, /http\.images/);
  assert.match((await img.pluginImage(sites, 'https://a.espncdn.com/d.png', async () => ({ ok: false, status: 404, type: '', bytes: new Uint8Array() }))).error, /404/);
});

test('calendar events from a screen: checked, past ones dropped, end filled in, keys kept', () => {
  const now = new Date(2026, 11, 9, 18, 0).getTime();
  const r = cal.readPluginEvents([
    { title: 'Maccabi Haifa at Hapoel Ramat Gan', start: '2026-12-12 20:00', end: '2026-12-12 21:55', location: 'Ramat Gan Stadium', key: 'g1' },
    { title: 'Haifa vs Maccabi Tel Aviv', start: '2026-12-19 20:30', key: 'g2' },
    { title: 'Old game', start: '2026-12-01 20:00', key: 'g0' },
  ], now);
  assert.equal(r.events.length, 2);
  assert.equal(r.events[1].end, '2026-12-19 22:30');
  assert.equal(r.events[0].location, 'Ramat Gan Stadium');
  assert.match(cal.readPluginEvents([{ title: 'x', start: '12/12/2026 20:00' }], now).error, /a title and a start/);
  assert.match(cal.readPluginEvents([], now).error, /No events/);
  assert.match(cal.readPluginEvents(Array.from({ length: cal.MAX_CALENDAR_EVENTS + 1 }, (_, i) => ({ title: 't', start: '2026-12-20 10:00', key: String(i) })), now).error, /At most/);
  // added before to this calendar: skipped; to another calendar: added there too
  assert.deepEqual(cal.newEvents(r.events, { g1: 'google' }, 'google').map((e) => e.key), ['g2']);
  assert.deepEqual(cal.newEvents(r.events, { g1: 'google' }, 'computer').map((e) => e.key), ['g1', 'g2']);
  const q = cal.calendarQuestion('My teams', 'Google Calendar', r.events);
  assert.match(q.message, /My teams wants to add 2 events to Google Calendar/);
  assert.match(q.detail, /Hapoel Ramat Gan, 2026-12-12 20:00/);
});

test('"calendar" is a capability a screen asks for, and the review says Hollo asks first', () => {
  const p = parseUserPlugin({ ...base, capabilities: ['remind', 'calendar'] }, '/x').plugin;
  assert.deepEqual(p.capabilities, ['remind', 'calendar']);
  assert.match(reviewPlugin(p).access.join('\n'), /add events to a calendar you choose.*asks you each time/);
});
