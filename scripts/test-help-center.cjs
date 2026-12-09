const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const {
  HELP_FEATURES, HELP_PLACES, CONNECT_HOW, splitGuide, pickSections, featuresFor, parseHelpAnswer, featureState, statusBlock, helpSystem, helpUser,
} = require('../dist-electron/engine/helpCenter');
const { workshopTask, readWorkshopResults, ensureWorkshop, copyServer, WORKSHOP_GUIDE } = require('../dist-electron/engine/pluginWorkshop');
const { BUILTIN_PLUGINS } = require('../dist-electron/engine/plugins');

const docs = path.join(__dirname, '../docs');
const guide = [
  ...splitGuide(fs.readFileSync(path.join(docs, 'USER_GUIDE.md'), 'utf-8'), 'user guide'),
  ...splitGuide(fs.readFileSync(path.join(docs, 'PLUGINS.md'), 'utf-8'), 'plugin guide'),
];

test('the guides split into sections at their headings, code blocks left whole', () => {
  const s = splitGuide('intro\n## One\ntext\n```\n## not a heading\n```\n### Two\nmore\n## Empty\n', 'd');
  assert.deepEqual(s.map((x) => x.heading), ['One', 'Two']);
  assert.match(s[0].text, /## not a heading/);
  assert.ok(guide.length > 20);
});

test('every feature points at a real guide section and a real place', () => {
  const headings = new Set(guide.map((s) => s.heading));
  for (const f of HELP_FEATURES) {
    assert.ok(headings.has(f.guide), `${f.id}: no section "${f.guide}"`);
    if (f.place) assert.ok(HELP_PLACES[f.place], `${f.id}: unknown place ${f.place}`);
    for (const n of f.needs || []) if (n.plugin) assert.ok(BUILTIN_PLUGINS.some((p) => p.id === n.plugin), `${f.id}: unknown plugin ${n.plugin}`);
  }
  for (const id of Object.keys(CONNECT_HOW)) assert.match(id, /^[a-z_]+$/);
});

test('questions find the right part of the guides, in English and Hebrew', () => {
  assert.match(pickSections('How do I use Hollo on my phone with Tailscale?', guide)[0].heading, /phone|Tailscale/);
  assert.match(pickSections('add an MCP server', guide).map((s) => s.heading).join('|'), /MCP/);
  assert.match(pickSections('איך מחברים פלאגין חדש?', guide).map((s) => s.heading).join('|'), /Apps|Plugins/);
  assert.match(pickSections('איך מחברים טלגרם?', guide).map((s) => s.heading).join('|'), /Telegram/);
  assert.deepEqual(featuresFor('איך אני מדבר עם הולו בקול?').map((f) => f.id).slice(0, 1), ['voice']);
  assert.ok(pickSections('xyzzy plugh', guide).length === 0);
});

test('the helper’s buttons are read out of its answer, and unknown ones are dropped', () => {
  const r = parseHelpAnswer('1. Open Connections.\n2. Add the token.\n[[open:connections]]\n[[open:nowhere]]\n[[install:wikipedia]]\n[[install:evil]]\n[[build]]\n[[try: Set a timer for 5 minutes]]', ['wikipedia']);
  assert.equal(r.text, '1. Open Connections.\n2. Add the token.');
  assert.deepEqual(r.actions.map((a) => a.kind), ['open', 'install', 'build', 'try']);
  assert.equal(r.actions[0].view, 'connections');
  assert.equal(r.actions[3].text, 'Set a timer for 5 minutes');
  assert.equal(parseHelpAnswer('[[open:settings:plugins]] [[open:settings:plugins]]').actions.length, 1);
  assert.equal(parseHelpAnswer('Plain answer').actions.length, 0);
});

test('a feature is ready when one of its needs is met, and hidden on another OS', () => {
  const coding = HELP_FEATURES.find((f) => f.id === 'coding');
  const mac = HELP_FEATURES.find((f) => f.id === 'mac-apps');
  const research = HELP_FEATURES.find((f) => f.id === 'research');
  const ctx = { platform: 'win32', activePlugins: ['projects'], enabledConnectors: [], codingAgents: ['codex'] };
  assert.deepEqual(featureState(coding, ctx), { ready: true, supported: true });
  assert.equal(featureState(mac, ctx).supported, false);
  assert.equal(featureState(research, ctx).ready, false);
  assert.equal(featureState(research, { ...ctx, codingAgents: ['claude'] }).ready, true);
});

test('the helper’s prompt carries the status, the guide and the allowed buttons', () => {
  const status = statusBlock({ platform: 'darwin', plugins: [{ id: 'projects', name: 'Projects', state: 'On', source: 'builtin' }], catalog: [{ id: 'wikipedia', name: 'Wikipedia', description: 'Look things up' }], connectors: [{ id: 'telegram', name: 'Telegram Bot', enabled: false, status: 'disconnected' }], codingAgents: ['claude'] });
  assert.match(status, /macOS/);
  assert.match(status, /Telegram Bot \[telegram\] \(off\)/);
  assert.match(helpSystem('Nova'), /You are Nova/);
  assert.match(helpSystem('Nova'), /settings:plugins/);
  const user = helpUser('how?', guide.slice(0, 1), status, HELP_FEATURES, [{ role: 'user', text: 'earlier' }]);
  assert.match(user, /QUESTION\nhow\?/);
  assert.match(user, /EARLIER IN THIS HELP CHAT\nUser: earlier/);
});

test('the workshop task asks for one plugin and names the ids in use', () => {
  const t = workshopTask('  Show tide times  ', ['hacker-news']);
  assert.match(t, /WORKSHOP\.md/);
  assert.match(t, /hacker-news/);
  assert.match(t, /Show tide times$/);
  assert.match(WORKSHOP_GUIDE, /no npm dependencies/);
});

test('the workshop repository is made once, and what a job leaves is read back', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hollo-workshop-'));
  const run = (args, cwd) => execFileSync('git', args, { cwd, stdio: 'ignore' });
  ensureWorkshop(dir, '# Plugins guide', run);
  ensureWorkshop(dir, '# Plugins guide', run);
  const log = execFileSync('git', ['log', '--oneline'], { cwd: dir, encoding: 'utf-8' }).trim().split('\n');
  assert.equal(log.length, 1);
  ensureWorkshop(dir, '# Plugins guide, v2', run);
  assert.equal(execFileSync('git', ['log', '--oneline'], { cwd: dir, encoding: 'utf-8' }).trim().split('\n').length, 2);

  fs.mkdirSync(path.join(dir, 'plugins/tides'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'plugins/tides/plugin.json'), '{"apiVersion":1,"id":"tides","name":"Tides"}');
  fs.mkdirSync(path.join(dir, 'plugins/broken'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'plugins/broken/plugin.json'), '{nope');
  fs.mkdirSync(path.join(dir, 'servers/csv-reader/node_modules'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'servers/csv-reader/server.mjs'), '// server');
  fs.writeFileSync(path.join(dir, 'servers/csv-reader/node_modules/x.js'), '');
  fs.writeFileSync(path.join(dir, 'servers/csv-reader/mcp.json'), '{"name":"CSV reader","entry":"server.mjs","env":["API_KEY","bad key"]}');
  fs.mkdirSync(path.join(dir, 'servers/escape'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'servers/escape/mcp.json'), '{"name":"x","entry":"../../etc/passwd"}');

  const r = readWorkshopResults(dir);
  assert.deepEqual(r.plugins.map((p) => p.id), ['tides']);
  assert.deepEqual(r.servers.map((s) => [s.id, s.name, s.env]), [['csv-reader', 'CSV reader', ['API_KEY']]]);
  assert.equal(r.problems.length, 2);

  const home = path.join(dir, 'home');
  const copied = copyServer(r.servers[0], home);
  assert.ok(fs.existsSync(path.join(copied, 'server.mjs')));
  assert.ok(!fs.existsSync(path.join(copied, 'node_modules')));
  fs.rmSync(dir, { recursive: true, force: true });
});
