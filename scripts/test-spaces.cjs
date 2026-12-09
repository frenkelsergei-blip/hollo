const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseUserPlugin, pluginDataConnectorId } = require('../dist-electron/engine/userPluginManifest');
const { applyRecordsOp, parseRecordsOp, parseDataSpec, localDate } = require('../dist-electron/engine/pluginRecords');
const { pluginRecordsOp } = require('../dist-electron/engine/pluginRecordsStore');
const { spaceScreenHtml, parseSpaceViews } = require('../dist-electron/engine/spaceScreen');
const { reviewPlugin, SPACE_SYSTEM, PLUGIN_WIZARD_SYSTEM } = require('../dist-electron/engine/pluginWizard');

const space = {
  apiVersion: 1, id: 'half-marathon', name: 'Half marathon', description: 'Training for March',
  data: { collections: [{ name: 'runs', label: 'Runs', fields: [
    { name: 'date', type: 'date', default: 'today' },
    { name: 'km', type: 'number', unit: 'km', required: true },
    { name: 'minutes', type: 'number' },
    { name: 'feeling', type: 'choice', options: ['great', 'ok', 'hard'] },
    { name: 'notes', type: 'string' },
  ] }] },
  screen: { label: 'Half marathon', template: 'tracker', views: [
    { type: 'stat', collection: 'runs', field: 'km', agg: 'max', goal: 21.1, label: 'Longest run' },
    { type: 'chart', collection: 'runs', field: 'km', agg: 'sum', by: 'week' },
    { type: 'table', collection: 'runs' },
  ] },
};

const NOW = new Date(2026, 11, 8, 10, 0).getTime();
let n = 0;
const ids = () => `r${++n}`;

test('a Space parses: records, a ready-made screen and its data connector', () => {
  const p = parseUserPlugin(space, 'f').plugin;
  assert.ok(p, 'parses');
  assert.equal(p.data.collections[0].fields.find((f) => f.name === 'notes').type, 'text', 'type aliases are read');
  assert.equal(p.screen.template, 'tracker');
  assert.equal(p.screen.file, undefined);
  assert.deepEqual(p.connectors, [pluginDataConnectorId('half-marathon')]);
  assert.deepEqual(p.nav, [{ view: 'plugin:half-marathon', label: 'Half marathon' }]);
  const review = JSON.stringify(reviewPlugin(p));
  assert.match(review, /Records of your own/);
  assert.match(review, /Calls nothing on the internet/);
});

test('a data-only plugin is valid; bad specs are refused with a reason', () => {
  assert.ok(parseUserPlugin({ apiVersion: 1, id: 'books', name: 'Books', data: { collections: [{ name: 'books', fields: [{ name: 'title' }] }] } }, 'f').plugin);
  const bad = (data, screen) => parseUserPlugin({ apiVersion: 1, id: 'x-y', name: 'X', data, screen }, 'f').error;
  assert.match(bad({ collections: [] }), /at least one/);
  assert.match(bad({ collections: [{ name: 'Runs', fields: [{ name: 'a' }] }] }), /lowercase/);
  assert.match(bad({ collections: [{ name: 'runs', fields: [{ name: 'id' }] }] }), /kept by Hollo/);
  assert.match(bad({ collections: [{ name: 'runs', fields: [{ name: 'mood', type: 'choice' }] }] }), /options/);
  assert.match(bad({ collections: [{ name: 'runs', fields: [{ name: 'a', type: 'blob' }] }] }), /use text, number/);
  const d = { collections: [{ name: 'runs', fields: [{ name: 'note' }] }] };
  assert.match(bad(d, { template: 'tracker', views: [{ type: 'stat', collection: 'runs', field: 'note', agg: 'sum' }] }), /number field/);
  assert.match(bad(d, { template: 'tracker', views: [{ type: 'checklist', collection: 'runs' }] }), /bool field/);
  assert.match(bad(d, { template: 'tracker', views: [{ type: 'pie', collection: 'runs' }] }), /Unknown view/);
  assert.match(bad(undefined, { template: 'tracker' }), /add "data"/);
  assert.match(bad(d, { template: 'fancy' }), /template must be/);
});

test('views left out: a table for each collection', () => {
  const data = parseDataSpec({ collections: [{ name: 'a', fields: [{ name: 'x' }] }, { name: 'b', fields: [{ name: 'y' }] }] }).data;
  assert.deepEqual(parseSpaceViews(undefined, data).views.map((v) => `${v.type}:${v.collection}`), ['table:a', 'table:b']);
});

test('records: add with defaults and coercion, refuse unknown or missing fields', () => {
  const data = parseUserPlugin(space, 'f').plugin.data;
  const add = (store, raw) => applyRecordsOp(store, data, parseRecordsOp({ op: 'add', ...raw }, data), NOW, ids);
  // The chat often puts the fields next to "collection"; the only collection may be left out
  const a = add({}, { km: '8,5', minutes: 46, feeling: 'Great' });
  assert.equal(a.result.ok, true);
  const rec = a.next.runs[0];
  assert.equal(rec.km, 8.5);
  assert.equal(rec.date, localDate(NOW));
  assert.equal(rec.feeling, 'great');
  assert.match(a.result.summary, /Added to Runs: Date .*Km 8\.5 km/);
  assert.match(add({}, { values: { minutes: 30 } }).result.error, /Km is missing/);
  assert.match(add({}, { km: 5, pace: 4 }).result.error, /no field "pace"/);
  assert.match(add({}, { km: 'far' }).result.error, /must be a number/);
  assert.match(add({}, { km: 5, feeling: 'meh' }).result.error, /one of: great, ok, hard/);
  assert.equal(add({}, { km: 5, date: 'yesterday' }).next.runs[0].date, localDate(NOW - 86400_000));
});

test('records: list newest first with totals and a date range; update and remove', () => {
  const data = parseUserPlugin(space, 'f').plugin.data;
  const run = (store, raw) => applyRecordsOp(store, data, parseRecordsOp(raw, data), NOW, ids);
  let store = {};
  for (const [date, km] of [['2026-11-20', 6], ['2026-12-01', 10], ['2026-12-05', 8]]) store = run(store, { op: 'add', collection: 'runs', date, km }).next;
  const all = run(store, { op: 'list', collection: 'runs' }).result.data;
  assert.deepEqual(all.entries.map((e) => e.date), ['2026-12-05', '2026-12-01', '2026-11-20']);
  assert.deepEqual(all.stats.km, { sum: 24, avg: 8, min: 6, max: 10, count: 3 });
  const dec = run(store, { op: 'list', collection: 'runs', from: '2026-12-01', to: '2026-12-31' }).result.data;
  assert.equal(dec.total, 2);
  assert.equal(dec.stats.km.sum, 18);
  const id = all.entries[0].id;
  const up = run(store, { op: 'update', collection: 'runs', id, km: 9 });
  assert.equal(up.next.runs.find((r) => r.id === id).km, 9);
  assert.equal(up.next.runs.find((r) => r.id === id).date, '2026-12-05', 'an update keeps the other fields');
  assert.match(parseRecordsOp({ op: 'update', collection: 'runs', km: 9 }, data).error, /Which entry/);
  const rm = run(store, { op: 'remove', collection: 'runs', id });
  assert.equal(rm.next.runs.length, 2);
  assert.match(parseRecordsOp({ op: 'add', collection: 'shoes' }, data).error, /No collection called "shoes"/);
});

test('records are saved to a file and read back', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hollo-records-'));
  const data = parseUserPlugin(space, 'f').plugin.data;
  const r = pluginRecordsOp(dir, 'half-marathon', data, { op: 'add', km: 12 }, NOW);
  assert.equal(r.ok, true);
  assert.equal(r.changed, true);
  const back = pluginRecordsOp(dir, 'half-marathon', data, { op: 'list' }, NOW);
  assert.equal(back.data.total, 1);
  assert.ok(fs.existsSync(path.join(dir, 'half-marathon.records.json')));
  assert.equal(pluginRecordsOp(dir, '../evil', data, { op: 'list' }).ok, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the ready-made screen carries the spec safely and reaches records only through hollo.data', () => {
  const p = parseUserPlugin({ ...space, name: 'Runs</script><script>alert(1)</script>' }, 'f').plugin;
  const html = spaceScreenHtml({ name: p.name, description: p.description, data: p.data, views: p.screen.views }, 'Orion');
  assert.ok(!html.includes('</script><script>alert(1)'), 'a name cannot close the script');
  assert.match(html, /\\u003c\/script>/);
  assert.match(html, /hollo\.data\.list/);
  assert.match(html, /hollo\.onChange/);
  assert.ok(!/innerHTML|fetch\(|XMLHttpRequest|eval\(/.test(html), 'no HTML injection or network');
  // The page's script is valid JavaScript
  const script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
  assert.doesNotThrow(() => new Function(script));
});

test('the wizard and the chat know how to make a Space', () => {
  assert.match(PLUGIN_WIZARD_SYSTEM, /"template": "tracker"/);
  assert.match(SPACE_SYSTEM, /No "http"/);
  assert.match(SPACE_SYSTEM, /"collections"/);
});

test('an icon Hollo does not have becomes the closest one it has', () => {
  const { closestPluginIcon } = require('../dist-electron/engine/pluginIcons');
  assert.equal(closestPluginIcon('running'), 'dumbbell');
  assert.equal(closestPluginIcon('Running_Shoe'), 'dumbbell');
  assert.equal(closestPluginIcon('book-open'), 'book');
  assert.equal(closestPluginIcon('plants'), 'leaf');
  assert.equal(closestPluginIcon('wallet'), 'wallet');
  assert.equal(closestPluginIcon('xyzzy'), undefined);
  const p = parseUserPlugin({ ...space, icon: 'running' }, 'f').plugin;
  assert.equal(p.icon, 'dumbbell');
  assert.equal(p.ignored, undefined);
  assert.match(parseUserPlugin({ ...space, icon: 'xyzzy' }, 'f').plugin.ignored.join(' '), /not one of Hollo's plugin icons/);
  assert.match(SPACE_SYSTEM, /dumbbell/);
});

test('changing a Space keeps its id and records, and refuses changes that would lose them', () => {
  const { prepareSpaceEdit, SPACE_EDIT_SYSTEM, spaceEditUser } = require('../dist-electron/engine/pluginWizard');
  const old = { ...space, icon: 'dumbbell', version: '1.0.0' };
  const added = JSON.parse(JSON.stringify(space));
  added.id = 'something-else';
  added.http = { baseUrl: 'https://x.test', actions: [] };
  added.data.collections[0].fields.push({ name: 'heart_rate', type: 'number', unit: 'bpm' });
  const ok = prepareSpaceEdit(old, added);
  assert.ok(ok.manifest, 'accepted');
  assert.equal(ok.manifest.id, 'half-marathon');
  assert.equal(ok.manifest.version, '1.0.1');
  assert.equal(ok.manifest.icon, 'dumbbell');
  assert.equal(ok.manifest.http, undefined);
  assert.ok(parseUserPlugin(ok.manifest, 'f').plugin, 'still a valid Space');
  const dropped = JSON.parse(JSON.stringify(space));
  dropped.data.collections[0].name = 'workouts';
  dropped.screen.views = [];
  assert.match(prepareSpaceEdit(old, dropped).error, /drop "runs"/);
  const retyped = JSON.parse(JSON.stringify(space));
  retyped.data.collections[0].fields[1].type = 'text';
  assert.match(prepareSpaceEdit(old, retyped).error, /"km" from number into text/);
  const less = JSON.parse(JSON.stringify(space));
  less.data.collections[0].fields = less.data.collections[0].fields.filter((f) => f.name !== 'notes');
  assert.ok(prepareSpaceEdit(old, less).manifest, 'leaving a field out is fine');
  assert.match(SPACE_EDIT_SYSTEM, /CHANGING an existing Space/);
  assert.match(spaceEditUser(old, 'add heart rate'), /add heart rate/);
});

test('the Space screen: edit in place, and Hebrew text right to left', () => {
  const p = parseUserPlugin(space, 'f').plugin;
  const html = spaceScreenHtml({ name: p.name, data: p.data, views: p.screen.views || parseSpaceViews(undefined, p.data).views });
  assert.match(html, /hollo\.data\.update\(c\.name,rec\.id/);
  assert.match(html, /Tap an entry to change it/);
  const he = JSON.parse(JSON.stringify(space));
  he.name = 'חצי מרתון';
  he.data.collections[0].label = 'ריצות';
  const ph = parseUserPlugin(he, 'f').plugin;
  const page = spaceScreenHtml({ name: ph.name, data: ph.data, views: parseSpaceViews(he.screen.views, ph.data).views });
  assert.match(page, /documentElement\.dir='rtl'/);
  assert.match(page, /חצי מרתון/);
});

test('numbers: thousands separators are not decimal points, and a damaged file is never wiped', () => {
  const { numberText } = require('../dist-electron/engine/pluginRecords');
  assert.equal(Number(numberText('1,200')), 1200);
  assert.equal(Number(numberText('8,5')), 8.5);
  assert.equal(Number(numberText('1.200,50')), 1200.5);
  assert.equal(Number(numberText('1,200.50')), 1200.5);
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const { pluginRecordsOp } = require('../dist-electron/engine/pluginRecordsStore');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hollo-rec-'));
  const file = path.join(dir, 'half-marathon.records.json');
  fs.writeFileSync(file, '{"items": [ broken');
  const data = parseUserPlugin(space, 'f').plugin.data;
  const r = pluginRecordsOp(dir, 'half-marathon', data, { op: 'add', km: 12 }, NOW);
  assert.equal(r.ok, false);
  assert.equal(fs.readFileSync(file, 'utf-8'), '{"items": [ broken');
  assert.ok(fs.readdirSync(dir).some((f) => f.includes('.damaged-')));
  fs.rmSync(dir, { recursive: true, force: true });
});
