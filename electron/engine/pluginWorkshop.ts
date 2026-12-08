/**
 * The plugin workshop (Help → Build a plugin): a coding agent (Claude Code, Codex…) builds a plugin
 * from your description. It works like any coding job, in a git repository of its own
 * (~/.hollo/plugin-workshop) on a new branch in a separate folder, so nothing reaches Hollo until
 * you review what it made and press Install:
 * - plugins/<id>/plugin.json: a plugin manifest (Discover topics, actions on one web API);
 * - servers/<id>/: a small MCP server, for anything that needs code. It runs on the Node.js inside
 *   Hollo, so nothing else has to be installed, on macOS and Windows alike.
 * The texts and reading the results are pure enough to test; git and the job runner do the rest.
 */
import fs from 'fs';
import path from 'path';

export const WORKSHOP_GUIDE = `# Hollo plugin workshop

This folder is where coding agents build plugins for Hollo, a personal assistant app, when its user
asks for one. Each job works on its own branch. Hollo reads two kinds of results:

## 1. A plugin manifest (prefer this)

\`plugins/<id>/plugin.json\`: one JSON object, no code. It can add Discover topics and actions on
one web API (plus up to 3 extra sites when one isn't enough). The full format is in HOLLO_PLUGINS.md (section "Plugin manifests"). Rules:

- \`apiVersion\` 1, \`id\` lowercase letters, digits and dashes (2 to 41 characters).
- \`http.baseUrl\` is its main site; action paths start with \`/\`. A \`{name}\` in a path is filled
  from the parameter of that name (\`"/teams/{team}/schedule"\` with \`{ "team": "por" }\`).
- If the data really needs more than one site (for example one API is out of date for one league),
  name up to 3 more in \`"http": { "sites": { "short_name": "https://…" } }\` and put
  \`"site": "short_name"\` on the actions that use it. Prefer one site when one is good enough.
- At most 20 actions: prefer a few general actions with parameters over one action per team or league.
- Never put keys, tokens or passwords in it. If the API needs a key, Hollo asks the user for it
  (sent as \`Authorization: Bearer <key>\`).
- Only use real, documented APIs. Check the API answers the way you expect (WebFetch or curl it) and
  that its data is current for what the user asked about (look at the dates). If one source is stale
  for part of the request, find another for that part rather than shipping old data.

### A screen of its own

When the user wants the plugin to have its own screen, add \`"screen": { "label": "Short name",
"file": "screen.html" }\` to plugin.json and write \`plugins/<id>/screen.html\`: one self-contained
HTML page (inline CSS and JS, no external files, fonts or scripts). Hollo shows it in a sandbox:

- It has no network access of its own. Get data with \`await hollo.call("<action>", { ...params })\`,
  which runs one of this plugin's own GET actions through Hollo and returns the parsed JSON
  (it throws on failure). So the data the screen needs must come from \`http.actions\` with
  \`"method": "GET"\`.
- Use Hollo's design kit, which Hollo puts into every plugin page (fonts, colours for day and night,
  and ready classes). Build the page from these classes rather than your own styles, so it looks
  like the rest of Hollo; add your own CSS only for what they don't cover:
  - page: \`.h-page\` (wrap everything), \`.h-eyebrow\` (small caps label), \`.h-title\` (big serif
    heading), \`.h-lede\` (one line under it), \`.h-section\` (section label)
  - cards: \`.h-card\` (white rounded card; an h2 inside is its heading), \`.h-hero\` (one big accent
    card for the most important thing), \`.h-grid\` (cards side by side), \`.h-stat\` (a big number in
    \`<b>\` and its label in \`<span>\`)
  - lists: \`<ul class="h-list">\` with \`<li>\`, or \`.h-row\` with \`.h-row__main\` (\`<b>\` title,
    \`<span>\` detail) and \`.h-row__end\` (a number or a button); plain \`<table>\` is styled too
  - actions: \`.h-button\`, \`.h-button--ghost\`, \`.h-chip\` (filters; \`.h-chip--on\` when chosen)
  - text: \`.h-muted\`, \`.h-accent\`, \`.h-empty\` (nothing to show / loading), \`.h-note\`
  - variables, if you need them: \`--hollo-bg\`, \`--hollo-card\`, \`--hollo-ink\`, \`--hollo-muted\`,
    \`--hollo-accent\`, \`--hollo-on-accent\`, \`--hollo-rule\`, \`--hollo-tint\`, \`--hollo-font\`, \`--hollo-serif\`.
  Keep it calm: generous spacing, rounded cards, no borders around chosen items, no other fonts.
- It must work from 360px (a phone) to 1000px wide. Show a friendly line while loading and when a call fails.
- \`localStorage\` and cookies don't work in the sandbox. To remember the user's choices (the teams
  they follow, a city, a filter), use \`await hollo.storage.get("key")\` (null when unset),
  \`await hollo.storage.set("key", value)\` (any JSON, 64 KB in all), \`hollo.storage.remove(key)\`.

### Records of its own (a Space)

When the user wants to keep track of something of their own (runs, expenses, books, a shopping
list), give the plugin \`"data": { "collections": [ { "name", "label", "fields": [ { "name", "type",
"label"?, "unit"?, "default"?, "required"?, "options"? } ] } ] }\` (types: text, number, date, bool,
choice). Hollo keeps the records on the user's computer and the chat can add and read them by itself.
If a ready-made screen is enough, use \`"screen": { "label": "…", "template": "tracker", "views": [ … ] }\`
(views: stat, chart, table, checklist; see HOLLO_PLUGINS.md) and write no HTML. For a screen of
your own, read and write the records in screen.html with:
\`await hollo.data.list("runs", { from: "YYYY-MM-DD"?, to?, limit? })\` → \`{ entries, total, stats }\`
(newest first; stats = sum/avg/min/max of number fields), \`hollo.data.add("runs", { km: 8 })\`,
\`hollo.data.update("runs", id, { km: 9 })\`, \`hollo.data.remove("runs", id)\`, and redraw on
\`hollo.onChange(load)\`, which fires when the chat or the phone changes them.

## 2. An MCP server (when it needs code)

When a manifest can't do it (logic, several sites, files on this computer, a local app), write a
small Model Context Protocol server in \`servers/<id>/\`:

- \`servers/<id>/server.mjs\`: speaks MCP over stdio (newline-delimited JSON-RPC 2.0): answers
  \`initialize\` (protocolVersion "2025-06-18", capabilities { tools: {} }, serverInfo),
  ignores notifications, answers \`tools/list\` and \`tools/call\` (result: { content: [{ type: "text",
  text }] }, isError on failure). Write logs to stderr only, never to stdout.
- Use only Node.js 20 built-ins (fetch, fs, path, child_process…): no npm dependencies, because it
  runs on the Node.js inside Hollo. It must work on macOS and Windows (use path.join, no shell
  scripts, no hard-coded /Users paths).
- Read keys from environment variables and list their names in mcp.json; never write a key.
- \`servers/<id>/mcp.json\`: { "name": "Short name", "description": "One sentence",
  "entry": "server.mjs", "env": ["SOME_API_KEY"] }.
- Test it: pipe an initialize, a tools/list and a tools/call into \`node server.mjs\` and check
  the answers.

Write a short README.md in the plugin's folder: what it does and what the user has to set up.
`;

/** The job's task, around the user's own words. */
export function workshopTask(description: string, taken: string[] = []): string {
  return [
    'Build a plugin for Hollo that does what the user asks below. Read WORKSHOP.md first (and HOLLO_PLUGINS.md for the manifest format).',
    'Prefer a plugin manifest in plugins/<id>/plugin.json. Write an MCP server in servers/<id>/ only when a manifest cannot do it.',
    taken.length ? `These ids are already used, pick another: ${taken.slice(0, 40).join(', ')}.` : '',
    'Make exactly one plugin. Check that every JSON file parses. Do not install anything into Hollo yourself: the user reviews it and installs it from the app.',
    'In your closing summary say which kind you made, what it adds, and what the user must set up (keys, accounts).',
    '',
    'What the user wants:',
    description.trim().slice(0, 2000),
  ].filter((l) => l !== '').join('\n');
}

export interface WorkshopPlugin {
  id: string;
  /** The manifest, as written */
  json: string;
  /** Its screen page, when it has one */
  screen?: string;
}

export interface WorkshopServer {
  id: string;
  name: string;
  description: string;
  /** The server's folder in the job's worktree */
  dir: string;
  entry: string;
  env: string[];
}

export interface WorkshopResults {
  plugins: WorkshopPlugin[];
  servers: WorkshopServer[];
  problems: string[];
}

const safeId = (s: string) => /^[a-z0-9][a-z0-9-]{1,40}$/.test(s);

function subdirs(dir: string): string[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && safeId(d.name)).map((d) => d.name);
  } catch {
    return [];
  }
}

/** What a workshop job left in its folder. */
export function readWorkshopResults(workdir: string): WorkshopResults {
  const out: WorkshopResults = { plugins: [], servers: [], problems: [] };
  for (const id of subdirs(path.join(workdir, 'plugins'))) {
    const file = path.join(workdir, 'plugins', id, 'plugin.json');
    if (!fs.existsSync(file)) continue;
    const json = fs.readFileSync(file, 'utf-8');
    try {
      const m = JSON.parse(json) as { screen?: { file?: unknown } };
      const page = m.screen ? path.join(workdir, 'plugins', id, typeof m.screen.file === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,60}\.html$/.test(m.screen.file) ? m.screen.file : 'screen.html') : '';
      if (page && !fs.existsSync(page)) out.problems.push(`plugins/${id}: its screen page is missing`);
      out.plugins.push({ id, json, screen: page && fs.existsSync(page) ? fs.readFileSync(page, 'utf-8').slice(0, 400_000) : undefined });
    } catch {
      out.problems.push(`plugins/${id}/plugin.json isn’t valid JSON`);
    }
  }
  for (const id of subdirs(path.join(workdir, 'servers'))) {
    const dir = path.join(workdir, 'servers', id);
    const file = path.join(dir, 'mcp.json');
    if (!fs.existsSync(file)) continue;
    try {
      const m = JSON.parse(fs.readFileSync(file, 'utf-8')) as { name?: string; description?: string; entry?: string; env?: unknown };
      const entry = String(m.entry || 'server.mjs');
      if (entry.includes('..') || path.isAbsolute(entry) || !fs.existsSync(path.join(dir, entry))) {
        out.problems.push(`servers/${id}: its entry file “${entry}” is missing`);
        continue;
      }
      const env = Array.isArray(m.env) ? m.env.map(String).filter((k) => /^[A-Z][A-Z0-9_]{0,60}$/.test(k)) : [];
      out.servers.push({ id, name: String(m.name || id).slice(0, 60), description: String(m.description || '').slice(0, 300), dir, entry, env });
    } catch {
      out.problems.push(`servers/${id}/mcp.json isn’t valid JSON`);
    }
  }
  return out;
}

/** Copy a server out of the job's folder into Hollo's own (so removing the job's folder keeps it). */
export function copyServer(server: WorkshopServer, serversHome: string): string {
  const target = path.join(serversHome, server.id);
  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(serversHome, { recursive: true });
  fs.cpSync(server.dir, target, { recursive: true, filter: (src) => !/[\\/](node_modules|\.git)([\\/]|$)/.test(src) });
  return target;
}

/**
 * The workshop's git repository, made the first time and kept up to date with the guides, so each
 * job starts from the current plugin format. Throws when git is missing.
 */
export function ensureWorkshop(dir: string, pluginsGuide: string, run: (args: string[], cwd: string) => void): void {
  const fresh = !fs.existsSync(path.join(dir, '.git'));
  fs.mkdirSync(dir, { recursive: true });
  if (fresh) run(['init', '-q'], dir);
  const files: Record<string, string> = {
    'WORKSHOP.md': WORKSHOP_GUIDE,
    'HOLLO_PLUGINS.md': pluginsGuide || 'See https://github.com/frenkelsergei-blip/hollo/blob/main/docs/PLUGINS.md',
    'CLAUDE.md': 'Read WORKSHOP.md before you start: it says what to build and where.\n',
    'AGENTS.md': 'Read WORKSHOP.md before you start: it says what to build and where.\n',
    '.gitignore': 'node_modules/\n.DS_Store\n',
  };
  let changed = fresh;
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(dir, name);
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf-8') === text) continue;
    fs.writeFileSync(file, text);
    changed = true;
  }
  if (!changed) return;
  run(['add', '-A'], dir);
  run(['-c', 'user.name=Hollo', '-c', 'user.email=hollo@localhost', 'commit', '-q', '--allow-empty', '-m', fresh ? 'Plugin workshop' : 'Update the guides'], dir);
}
