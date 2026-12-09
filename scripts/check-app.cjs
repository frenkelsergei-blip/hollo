#!/usr/bin/env node
/**
 * Check an app before it goes in the Gallery (or before you share it): the same rules Hollo uses
 * when it installs one, plus the Gallery's own, and then it RUNS the app the way Hollo does.
 *
 *   npm run check:app -- <app folder> [--gallery] [--live] [--shots <folder>] [--report <file.json>]
 *
 * An app folder holds plugin.json, its screen page if it has one (screen.html), and, for the Gallery,
 * listing.json and README.md. Checks, in order:
 *   1. Files: only the ones an app may have, small enough, no keys or passwords in them.
 *   2. Hollo reads it: the manifest passes the installer (engine/userPluginManifest.ts parseUserPlugin),
 *      and the review a person sees before Add is built (engine/pluginWizard.ts reviewPlugin).
 *   3. Gallery rules (--gallery): listing.json, a version, a description, the folder named after the id,
 *      not an id Hollo already uses, https sites only.
 *   4. It works (--live): its health address answers, and every GET action that needs no input answers.
 *   5. Its screen runs: in headless Chromium, in exactly the page Hollo builds (pluginScreenDoc.ts: the
 *      same content policy, design kit and `hollo` bridge), with hollo.call answered like Hollo does
 *      (only its own GET actions; real calls with --live, "offline" otherwise), hollo.storage and
 *      hollo.data in memory. Any error on the page, or an empty page, fails. With --shots it saves
 *      day and night pictures, phone and desktop size, for the reviewer.
 *
 * Exit code 1 when anything fails. Needs `npm run build:electron` first (npm run check:app does it),
 * and Playwright for step 5 (`npm i -D playwright && npx playwright install chromium`; skipped with a
 * note when it is missing, unless --gallery, where it is required).
 */
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const dir = path.resolve(args.find((a, i) => !a.startsWith('--') && !['--shots', '--report'].includes(args[i - 1])) || '');
const GALLERY = flag('--gallery');
const LIVE = flag('--live');
const SHOTS = opt('--shots');
const REPORT = opt('--report');

const dist = path.join(__dirname, '..', 'dist-electron', 'engine');
const { parseUserPlugin, pluginActionUrl } = require(path.join(dist, 'userPluginManifest'));
const { reviewPlugin } = require(path.join(dist, 'pluginWizard'));
const { BUILTIN_PLUGINS } = require(path.join(dist, 'plugins'));
const { PLUGIN_CATALOG } = require(path.join(dist, 'pluginCatalog'));
const { applyRecordsOp, parseRecordsOp } = require(path.join(dist, 'pluginRecords'));
const { applyStorageOp, parseStorageOp } = require(path.join(dist, 'pluginStorage'));
const { pluginImage } = require(path.join(dist, 'pluginImages'));

const results = [];
let failed = false;
const pass = (step, msg) => { results.push({ step, ok: true, msg }); console.log(`  ✓ ${msg}`); };
const fail = (step, msg) => { results.push({ step, ok: false, msg }); failed = true; console.log(`  ✗ ${msg}`); };
const note = (step, msg) => { results.push({ step, ok: true, note: true, msg }); console.log(`  · ${msg}`); };
const head = (t) => console.log(`\n${t}`);

const ALLOWED = new Set(['plugin.json', 'listing.json', 'README.md']);
const MAX_FILE = 512 * 1024;
const CATEGORIES = ['Sports', 'News', 'Productivity', 'Learning', 'Health', 'Money', 'Home', 'Fun', 'Tools', 'Travel', 'Music', 'Other'];
// Keys and passwords that must never be in a shared app (the person adds their own key in Connections)
const SECRETS = [
  [/\bsk-[A-Za-z0-9_-]{20,}/, 'an API key (sk-…)'],
  [/\bgh[pousr]_[A-Za-z0-9]{30,}/, 'a GitHub token'],
  [/\bAIza[0-9A-Za-z_-]{30,}/, 'a Google API key'],
  [/\bxox[abpr]-[A-Za-z0-9-]{10,}/, 'a Slack token'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'a private key'],
  [/["']?(api[_-]?key|apikey|token|secret|password|passwd)["']?\s*[:=]\s*["'][^"'\s]{12,}["']/i, 'a key or password written into the app'],
  [/[?&](api[_-]?key|apikey|key|token|access_token)=[A-Za-z0-9._-]{16,}/i, 'a key in an address'],
  [/["']Authorization["']\s*:\s*["'](Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]{8,}/i, 'a fixed Authorization header'],
];

async function main() {
  if (!dir || !fs.existsSync(path.join(dir, 'plugin.json'))) {
    console.error(`No plugin.json in ${dir || '(no folder given)'}.\nUsage: npm run check:app -- <app folder> [--gallery] [--live] [--shots <folder>]`);
    process.exit(2);
  }
  console.log(`Checking ${path.relative(process.cwd(), dir) || dir}`);

  // 1. Files
  head('1. Files');
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(path.join(dir, 'plugin.json'), 'utf-8'));
  } catch (err) {
    fail('files', `plugin.json is not valid JSON: ${err.message}`);
    return done();
  }
  const screenFile = raw && raw.screen && typeof raw.screen === 'object' && !raw.screen.template ? String(raw.screen.file || 'screen.html') : null;
  if (screenFile) ALLOWED.add(screenFile);
  const files = fs.readdirSync(dir, { withFileTypes: true });
  for (const f of files) {
    if (f.name === '.DS_Store') continue;
    if (!f.isFile()) { fail('files', `${f.name}/: an app has no folders`); continue; }
    if (!ALLOWED.has(f.name)) { fail('files', `${f.name}: not a file an app may have (${[...ALLOWED].join(', ')})`); continue; }
    const size = fs.statSync(path.join(dir, f.name)).size;
    if (size > MAX_FILE) fail('files', `${f.name} is ${Math.round(size / 1024)} KB (at most ${MAX_FILE / 1024} KB)`);
    const text = fs.readFileSync(path.join(dir, f.name), 'utf-8');
    for (const [re, what] of SECRETS) if (re.test(text)) fail('files', `${f.name} seems to hold ${what}. Remove it: people add their own key in Connections.`);
  }
  if (raw.holloExtension || raw.extension) fail('files', 'This is an extension with its own code. The Gallery takes apps without code (a manifest and a page), so they run in Hollo\'s sandbox.');
  if (screenFile && !fs.existsSync(path.join(dir, screenFile))) fail('files', `plugin.json names the screen ${screenFile}, but it is not in the folder`);
  if (!results.some((r) => r.step === 'files' && !r.ok)) pass('files', `${files.length} file${files.length === 1 ? '' : 's'}, no keys or passwords`);

  // 2. Hollo reads it
  head('2. Hollo reads it');
  const parsed = parseUserPlugin(raw, path.join(dir, 'plugin.json'));
  if (parsed.error) {
    fail('manifest', `Hollo would not install it: ${parsed.error}`);
    return done();
  }
  const plugin = parsed.plugin;
  pass('manifest', `${plugin.name} ${plugin.version} (${plugin.id}) installs`);
  for (const i of plugin.ignored || []) (GALLERY ? fail : note)('manifest', `Hollo would leave out: ${i}`);
  const review = reviewPlugin(plugin);
  for (const a of review.adds || []) note('manifest', `Adds: ${a}`);
  for (const a of review.access || []) note('manifest', `Reaches: ${a}`);

  // 3. Gallery rules
  if (GALLERY) {
    head('3. Gallery rules');
    if (path.basename(dir) !== plugin.id) fail('gallery', `The folder is ${path.basename(dir)}, but the app's id is ${plugin.id}: name the folder apps/${plugin.id}`);
    if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(plugin.id)) fail('gallery', 'The id must be lowercase letters, digits and dashes (2–41 characters)');
    if (!/^\d+\.\d+\.\d+$/.test(String(raw.version || ''))) fail('gallery', 'Give it a "version" like "1.0.0", and raise it with every change');
    const desc = String(raw.description || '');
    if (desc.length < 20 || desc.length > 300) fail('gallery', 'The "description" says in one or two sentences what it does (20–300 characters)');
    if (BUILTIN_PLUGINS.some((b) => b.id === plugin.id) || (PLUGIN_CATALOG.some((e) => e.manifest.id === plugin.id) && !flag('--team'))) fail('gallery', `"${plugin.id}" is already an app that comes with Hollo: pick another id`);
    const sites = [plugin.http?.baseUrl, ...Object.values(plugin.http?.sites || {}), ...(plugin.http?.images || [])].filter(Boolean);
    for (const s of sites) if (!/^https:\/\//.test(s)) fail('gallery', `${s}: Gallery apps call https sites only`);
    if (plugin.http && !plugin.http.baseUrl && plugin.http.actions.some((a) => !a.site)) fail('gallery', 'Gallery apps name the site they call ("baseUrl"), so people see it before they add the app');
    for (const a of plugin.http?.actions || []) if ((a.method || 'POST') !== 'GET') note('gallery', `Action "${a.name}" is ${a.method || 'POST'}: Hollo asks before each one, and its screen cannot use it`);
    let listing = null;
    try {
      listing = JSON.parse(fs.readFileSync(path.join(dir, 'listing.json'), 'utf-8'));
    } catch {
      fail('gallery', 'listing.json is missing or not valid JSON (see schema/listing.schema.json in the Gallery)');
    }
    if (listing) {
      if (!/^[A-Za-z0-9-]{1,39}$/.test(String(listing.author || ''))) fail('gallery', 'listing.json "author" is your GitHub user name');
      if (!CATEGORIES.includes(listing.category)) fail('gallery', `listing.json "category" is one of ${CATEGORIES.join(', ')}`);
      const extra = Object.keys(listing).filter((k) => !['$schema', 'author', 'category', 'suggestFor'].includes(k));
      if (extra.length) fail('gallery', `listing.json has fields the Gallery doesn't know: ${extra.join(', ')}`);
    }
    if (!fs.existsSync(path.join(dir, 'README.md'))) fail('gallery', 'README.md is missing: say what the app shows and where its data comes from');
    if (!results.some((r) => r.step === 'gallery' && !r.ok)) pass('gallery', 'Follows the Gallery rules');
  }

  // 4. It works
  const call = async (spec, params = {}) => {
    const url = pluginActionUrl(plugin.http, spec, undefined, params);
    if (typeof url !== 'string') return { ok: false, error: url.error };
    const headers = { ...(spec.site ? {} : plugin.http.headers || {}) };
    try {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(15000), redirect: 'error' });
      const text = (await res.text()).slice(0, 3 * 1024 * 1024);
      let data = text;
      try { data = JSON.parse(text); } catch { /* plain text */ }
      return res.ok ? { ok: true, data, status: res.status } : { ok: false, error: `HTTP ${res.status}`, data };
    } catch (err) {
      return { ok: false, error: err.message || String(err) };
    }
  };
  if (plugin.http) {
    head('4. It works');
    if (!LIVE) note('live', 'Not calling the sites (add --live to call them)');
    else if (!plugin.http.baseUrl) note('live', 'No fixed address: the person sets it in Connections, so nothing to call here');
    else {
      if (plugin.http.healthEndpoint) {
        const r = await call({ name: 'health', description: '', method: 'GET', path: plugin.http.healthEndpoint });
        r.ok ? pass('live', `Health address answers (HTTP ${r.status})`) : fail('live', `Health address: ${r.error}`);
      }
      for (const a of plugin.http.actions) {
        if ((a.method || 'POST') !== 'GET') continue;
        const needs = Object.entries(a.paramsSchema || {}).filter(([k, v]) => !/\?/.test(String(v)) && !String(a.path || '').includes(`{${k}}`));
        const inPath = /\{\w+\}/.test(String(a.path || ''));
        if (needs.length || inPath) { note('live', `"${a.name}" needs input, so it was not called`); continue; }
        const r = await call(a);
        r.ok ? pass('live', `"${a.name}" answers (HTTP ${r.status})`) : fail('live', `"${a.name}": ${r.error}`);
      }
    }
  }

  // 5. Its screen runs
  if (screenFile) {
    head('5. Its screen runs');
    await runScreen(plugin, fs.readFileSync(path.join(dir, screenFile), 'utf-8'), call);
  } else if (plugin.screen?.template) {
    note('screen', `A ready-made screen ("${plugin.screen.template}"): Hollo draws it from the records`);
  }
  return done();
}

async function screenDoc(night) {
  const esbuild = require('esbuild');
  const inline = {
    name: 'inline',
    setup(b) {
      b.onResolve({ filter: /\?inline$/ }, (a) => ({ path: require.resolve(a.path.replace(/\?inline$/, ''), { paths: [a.resolveDir] }) }));
    },
  };
  const out = await esbuild.build({
    stdin: { contents: "export { screenKitCss } from './pluginScreenKit'; export { screenDocument } from './pluginScreenDoc';", resolveDir: path.join(__dirname, '..', 'src', 'components', 'views'), loader: 'ts' },
    bundle: true, write: false, format: 'cjs', platform: 'node', plugins: [inline], loader: { '.woff2': 'dataurl' }, logLevel: 'silent',
  });
  const m = { exports: {} };
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require);
  return (page) => m.exports.screenDocument(page, m.exports.screenKitCss(night, night ? '#ffa64d' : '#e8603c'));
}

async function runScreen(plugin, page, call) {
  let chromium;
  try {
    ({ chromium } = require('playwright'));
  } catch {
    (GALLERY ? fail : note)('screen', 'Playwright is not installed, so the screen was not run (npm i -D playwright && npx playwright install chromium)');
    return;
  }
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const storage = {};
  let records = {};
  const host = async (d) => {
    if (d.hollo === 'call') {
      const spec = plugin.http?.actions.find((a) => a.name === d.action);
      if (!spec || (spec.method || 'POST') !== 'GET') return { ok: false, error: `A screen can only read: "${d.action}" is not one of ${plugin.name}'s GET actions.` };
      if (!LIVE) return { ok: false, error: 'Offline (the check runs without --live)' };
      const r = await call(spec, d.params || {});
      return r.ok ? { ok: true, data: r.data } : { ok: false, error: `${plugin.name}: ${r.error}` };
    }
    if (d.hollo === 'storage') {
      const op = parseStorageOp(d.request);
      if (!op) return { ok: false, error: 'Not a storage request' };
      const r = applyStorageOp(storage, op);
      if (r.next) { for (const k of Object.keys(storage)) delete storage[k]; Object.assign(storage, r.next); }
      return r.result;
    }
    if (d.hollo === 'data') {
      if (!plugin.data) return { ok: false, error: 'This app keeps no records' };
      const op = parseRecordsOp(d.request, plugin.data);
      if (op.error) return { ok: false, error: op.error };
      const r = applyRecordsOp(records, plugin.data, op);
      if (r.next) records = r.next;
      return r.result;
    }
    if (d.hollo === 'image') {
      if (!LIVE) return { ok: false, error: 'Offline' };
      return pluginImage(plugin.http?.images, d.url, async (u) => {
        const res = await fetch(u, { signal: AbortSignal.timeout(10000) });
        return { ok: res.ok, status: res.status, type: res.headers.get('content-type') || '', bytes: new Uint8Array(await res.arrayBuffer()) };
      });
    }
    if (d.hollo === 'cap') {
      const op = d.request && d.request.op;
      const need = op === 'notify' ? 'notify' : String(op || '').startsWith('calendar.') ? 'calendar' : 'remind';
      if (!(plugin.capabilities || []).includes(need)) return { ok: false, error: `Not allowed: add "${need}" to "capabilities"` };
      if (op === 'calendar.list') return { ok: true, data: [] };
      if (op === 'calendar.set') return { ok: true, data: { calendar: String(d.request.name || ''), added: (d.request.events || []).length, changed: 0, removed: 0 } };
      return { ok: true, data: op === 'reminders' ? [] : { id: 'check' } };
    }
    return { ok: false, error: 'Unknown request' };
  };
  const sizes = [['phone', 390, 760], ['desktop', 1000, 760]];
  for (const night of [false, true]) {
    const doc = (await screenDoc(night))(page);
    for (const [label, w, h] of SHOTS ? sizes : sizes.slice(0, 1)) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
      const p = await ctx.newPage();
      const errors = [];
      p.on('pageerror', (e) => errors.push(e.message));
      p.on('console', (m) => { if (m.type() === 'error' && !/Content Security Policy|Failed to load resource/.test(m.text())) errors.push(m.text()); });
      const blocked = [];
      p.on('console', (m) => { if (/Content Security Policy/.test(m.text())) blocked.push(m.text().slice(0, 160)); });
      await p.exposeFunction('__holloHost', (d) => host(d));
      // The same frame Hollo uses: sandboxed, scripts only, the page built by pluginScreenDoc
      // Served from a made-up address (a blank page with a sandboxed srcdoc frame crashes Chromium)
      const hostPage = `<!doctype html><html><body style="margin:0;background:${night ? '#1f1613' : '#fbf6ef'}"><iframe id="f" sandbox="allow-scripts" style="border:0;width:100vw;height:100vh;display:block"></iframe><script>
        const f = document.getElementById('f');
        addEventListener('message', async (e) => {
          if (e.source !== f.contentWindow) return;
          const d = e.data || {};
          if (typeof d.id !== 'number') return;
          const r = await window.__holloHost(d).catch((err) => ({ ok: false, error: String(err) }));
          f.contentWindow.postMessage({ hollo: 'result', id: d.id, ok: Boolean(r && r.ok), data: r && r.data, error: r && r.ok ? undefined : (r && (r.error || r.summary)) || 'failed' }, '*');
        });
        f.srcdoc = ${JSON.stringify(doc).replace(/</g, '\\u003c')};
      </script></body></html>`;
      await p.route('http://hollo.check/**', (r) => r.fulfill({ contentType: 'text/html', body: hostPage }));
      await p.goto('http://hollo.check/');
      await p.waitForTimeout(LIVE ? 6000 : 2500);
      const frame = p.frames().find((x) => x !== p.mainFrame());
      const text = frame ? (await frame.evaluate(() => document.body.innerText || '').catch(() => '')).trim() : '';
      const where = `${night ? 'night' : 'day'}, ${label}`;
      if (errors.length) fail('screen', `Errors on the page (${where}): ${[...new Set(errors)].slice(0, 3).join(' | ')}`);
      if (blocked.length) fail('screen', `The page tried to load something from outside (${where}); a screen has no network: use hollo.call / hollo.image. ${blocked[0]}`);
      if (!text) fail('screen', `The page is empty (${where})`);
      else if (!errors.length && !blocked.length) pass('screen', `Runs (${where}): “${text.replace(/\s+/g, ' ').slice(0, 60)}${text.length > 60 ? '…' : ''}”`);
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await p.screenshot({ path: path.join(SHOTS, `${plugin.id}-${night ? 'night' : 'day'}-${label}.png`) });
      }
      await ctx.close();
    }
  }
  await browser.close();
}

function done() {
  console.log(failed ? '\n✗ Not ready: fix the points marked ✗ above.' : '\n✓ Ready.');
  if (REPORT) fs.writeFileSync(REPORT, JSON.stringify({ app: path.basename(dir), ok: !failed, results }, null, 2));
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
