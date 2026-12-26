/**
 * Extensions: bundled add-ons that need more than a manifest (their own connector, background work,
 * chat context, screens). The app works without any. A build can ship extra ones in
 * electron/personal/index.ts (exporting `extensions: HolloExtension[]`); that folder is optional and
 * is not part of the public source, so it is loaded only if it is there.
 *
 * Declarative plugins (~/.hollo/plugins, docs/PLUGINS.md) are the way for everyone else to extend
 * the app; extensions are for features that ship inside a particular build.
 */
import { permissionMode, sourceAllows } from './engine/capabilities';
import type { ConnectorActionResult, HolloConnector } from './connectors/types';
import type { PluginManifest } from './engine/plugins';
import type { Mission, HolloAppState, TaskCategory, ToolTraceEntry } from './types';
import { registerClassifierRules } from './engine/taskClassifier';
import { registerSourceDescription } from './engine/connectedSources';
import { registerAssistantAliases } from './engine/assistantNames';
import { APP_HOME } from './platform';
import type { PhoneAccess } from './engine/phoneExtensions';
import fs from 'fs';
import path from 'path';

/** The user's day from a calendar/tasks source: for the morning brief, automations and suggestions. */
export interface DayAgenda {
  /** Where it comes from, said to the model ("Family hub") */
  source: string;
  /** false when the source can't be reached and this is cached data */
  live: boolean;
  /** `who`: the people it is for, when not everyone (a family calendar: "Noa") */
  events: Array<{ date?: string; time?: string; title: string; who?: string }>;
  /** Open tasks only */
  tasks: Array<{ title: string }>;
  /** Said to the model with the data (e.g. "completion is not reported") */
  note?: string;
  /** The screen that shows it in full (a NavView, e.g. "ext:family") */
  view?: string;
}

export interface ClassifierRule {
  category: TaskCategory;
  patterns: RegExp[];
  weight: number;
  connectors?: string[];
}

export interface ExtensionHost {
  /** Show a notice in the app (and a system notification) */
  notify: (n: { title: string; body: string }) => void;
  broadcastState: () => void;
  broadcast: (channel: string, payload: unknown) => void;
  /**
   * Register an IPC handler that the renderer calls with `window.hollo.invokeExtension(name, ...)`.
   * A paired phone can't call it, unless `phone` gives a handler for that (see engine/phoneExtensions.ts).
   */
  handle: (channel: string, handler: (...args: unknown[]) => unknown, phone?: PhoneAccess) => void;
  executeConnectorAction: (connectorId: string, action: string, params?: Record<string, unknown>) => Promise<ConnectorActionResult>;
  /**
   * Bring something up in the chat on its own: { kind, source?, text, title?, sub?, actions?: [{ label, prompt }],
   * importance?, expires? }. `kind` is one of the plugin's manifest `suggestions` ids. It shows only if
   * the person's Settings → Suggestions allow it (level, Always/Normal/Less/Never, what they hid), and
   * at Hollo's pace. Returns false when the plugin is off or told to be quiet.
   */
  suggest?: (plugin: string, s: Record<string, unknown>) => boolean;
}

export interface HolloExtension {
  id: string;
  /** Connectors it brings (listed in Connections) */
  connectors?: HolloConnector[];
  /** Feature manifests it brings (Settings → Plugins), like the built-in ones */
  plugins?: PluginManifest[];
  /** First-run config and on/off for its connectors */
  connectorDefaults?: Record<string, { config: Record<string, unknown>; enabled: boolean }>;
  /** Extra keys it keeps in the saved state, with their defaults (merged on load) */
  stateDefaults?: Record<string, unknown>;
  /** Words the classifier should route to one of its connectors */
  classifierRules?: ClassifierRule[];
  /** "What Hollo can see" lines for its connectors, by connector id */
  sourceDescriptions?: Record<string, string>;
  /** Memory sources it writes (its facts go through the same wiki ingest as chat facts) */
  memorySources?: string[];
  /** Other spellings of an assistant name, used while the assistant has that name ({ orion: ['אוריון'] }) */
  assistantAliases?: Record<string, string[]>;
  /** Speech-to-text fixes for names it uses (e.g. a product name heard as two words) */
  sttFixes?: Array<[RegExp, string]>;
  /** Connectors a private conversation may use (with your OK) */
  privateSafeConnectors?: string[];
  /** Phone access: connectors a paired phone may read, and connector.action writes its screens make */
  phone?: { readConnectors?: string[]; writes?: string[] };
  /** Extra action lines for the model while one of its connectors is on */
  actionPrompt?: (state: HolloAppState) => string[];
  /** Names of people it knows (family members…), offered to the model for assignments */
  peopleNames?: (state: HolloAppState) => string[];
  /** Your day (events + open tasks); refresh = fetch fresh data first */
  myDay?: (state: HolloAppState, refresh: boolean) => Promise<DayAgenda | null>;
  /** A live context block for a chat turn when the classifier suggested one of its connectors */
  chatContext?: (state: HolloAppState, suggested: string[], userLabel: string) => Promise<{ block: string; trace?: ToolTraceEntry } | null>;
  /**
   * Everything on its calendar between two days (YYYY-MM-DD, inclusive), for the Calendar screen: the
   * whole calendar, not only "mine" (`who` says whom an event is for). Without it, the Calendar shows myDay.
   */
  calendarEvents?: (state: HolloAppState, fromIso: string, toIso: string, refresh: boolean) => Promise<Array<{ date: string; time?: string; title: string; who?: string }>>;
  /**
   * Put an event on its calendar ("Add to calendar" on a message). `who`: whom it went on; `ownerUnknown`:
   * it came from a group whose person is not known, so it went on the default one
   */
  addCalendarEvent?: (ev: { title: string; date?: string; time?: string; allDay?: boolean; note?: string; /** the group it came from, to put it on the right person */ chat?: string }) => Promise<ConnectorActionResult & { who?: string; ownerUnknown?: boolean }>;
  /** Dashboard widget data by widget type */
  widgetData?: Record<string, (state: HolloAppState, config: Record<string, unknown>) => unknown>;
  /** Multi-agent missions: run a goal across several agents */
  delegate?: (goal: string, title: string | undefined, onUpdate: (m: Mission) => void) => Promise<Mission>;
  /** A connector of its own was turned on or off */
  onConnectorChanged?: (connectorId: string, enabled: boolean) => Promise<void> | void;
  /** Background work after launch, and cleanup before quit */
  start?: (host: ExtensionHost) => void;
  stop?: () => void;
}

/**
 * An extension in a folder on this computer: ~/.hollo/extensions/<id>/, installed from one file with
 * Apps → Gallery → "Add from a file" (see installExtensionBundle). It is yours alone: the app
 * updates never touch that folder, and nothing in it is part of the public source.
 *
 *   extension.json  { "apiVersion": 1, "id": "family-hub", "name": "Family hub", "version": "1.0.0",
 *                     "main": "main.js", "renderer": "renderer.js", "style": "renderer.css", "startOff": false }
 *   main.js         CommonJS, `exports.extensions = [HolloExtension…]`. Hollo's own modules are reached
 *                   as require('hollo/electron/<path>') (e.g. 'hollo/electron/store'), so it shares them.
 *   renderer.js     A script that calls `window.__holloHost.register([RendererExtension…])`. React and
 *                   Hollo's screen kit come from `window.__holloHost.modules` (see src/extensionHost.ts).
 *
 * `startOff`: the first time Hollo finds it, its plugins start switched off (Plugins → turn it on).
 */
export interface LocalExtensionInfo {
  id: string;
  name: string;
  version: string;
  dir: string;
  /** Loaded and running (false: found, but it could not load; see `problem`) */
  loaded: boolean;
  startOff: boolean;
  problem?: string;
  renderer?: string;
  style?: string;
  /** The extensions its main.js brought (by HolloExtension id) */
  extensionIds: string[];
}

export const LOCAL_EXTENSIONS_DIR = path.join(APP_HOME, 'extensions');
const LOCAL_API_VERSION = 1;
let localInfo: LocalExtensionInfo[] = [];

/** Let an extension's main.js require Hollo's own modules as 'hollo/electron/<path>'. */
let resolverInstalled = false;
function installHostResolver(): void {
  if (resolverInstalled) return;
  resolverInstalled = true;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Module = require('module') as { _resolveFilename: (request: string, ...rest: unknown[]) => string };
  const original = Module._resolveFilename;
  Module._resolveFilename = function (request: string, ...rest: unknown[]) {
    if (typeof request === 'string' && request.startsWith('hollo/electron/')) {
      const rel = request.slice('hollo/electron/'.length);
      if (rel.split(/[\\/]/).includes('..')) throw new Error(`Bad Hollo module path: ${request}`);
      return original.call(this, path.join(__dirname, rel), ...rest);
    }
    return original.call(this, request, ...rest);
  };
}

/** The extension folders on this computer, read but not loaded. */
export function scanLocalExtensions(dir = LOCAL_EXTENSIONS_DIR): Array<{ dir: string; meta: Record<string, unknown> | null; problem?: string }> {
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => d.name).sort();
  } catch {
    return [];
  }
  return names.map((name) => {
    const folder = path.join(dir, name);
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(folder, 'extension.json'), 'utf8')) as Record<string, unknown>;
      if (!meta || typeof meta !== 'object') return { dir: folder, meta: null, problem: 'extension.json is not an object' };
      if (typeof meta.id !== 'string' || !/^[a-z0-9][a-z0-9-]{1,40}$/.test(meta.id)) return { dir: folder, meta, problem: 'The id must be lowercase letters, digits and dashes' };
      if (typeof meta.apiVersion !== 'number' || meta.apiVersion > LOCAL_API_VERSION) return { dir: folder, meta, problem: `Needs extension API ${String(meta.apiVersion)}; this Hollo has ${LOCAL_API_VERSION}` };
      return { dir: folder, meta };
    } catch (err) {
      return { dir: folder, meta: null, problem: (err as { code?: string }).code === 'ENOENT' ? 'No extension.json' : 'extension.json could not be read' };
    }
  });
}

/** A file inside the extension's own folder (never outside it). */
function inside(dir: string, file: unknown): string | undefined {
  if (typeof file !== 'string' || !file) return undefined;
  const full = path.resolve(dir, file);
  return full.startsWith(path.resolve(dir) + path.sep) && fs.existsSync(full) ? full : undefined;
}

function loadLocal(taken: Set<string>, dir = LOCAL_EXTENSIONS_DIR): HolloExtension[] {
  const out: HolloExtension[] = [];
  localInfo = [];
  for (const found of scanLocalExtensions(dir)) {
    const meta = found.meta || {};
    const info: LocalExtensionInfo = {
      id: String(meta.id || path.basename(found.dir)),
      name: String(meta.name || meta.id || path.basename(found.dir)),
      version: String(meta.version || '0.0.0'),
      dir: found.dir,
      loaded: false,
      startOff: meta.startOff === true,
      renderer: inside(found.dir, meta.renderer),
      style: inside(found.dir, meta.style),
      problem: found.problem,
      extensionIds: [],
    };
    localInfo.push(info);
    if (info.problem) continue;
    // This build already has it (a developer build with electron/personal): the build's copy wins
    if (taken.has(info.id)) {
      info.problem = 'Already part of this build';
      continue;
    }
    const main = inside(found.dir, meta.main);
    if (!main) {
      // A screen-only extension is fine; one that names a main file that isn't there is not
      if (meta.main) info.problem = `${String(meta.main)} is missing`;
      else info.loaded = true;
      continue;
    }
    try {
      installHostResolver();
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require(main) as { extensions?: HolloExtension[] };
      const list = Array.isArray(mod.extensions) ? mod.extensions : [];
      for (const x of list) if (x && typeof x.id === 'string' && !taken.has(x.id)) { out.push(x); taken.add(x.id); info.extensionIds.push(x.id); }
      info.loaded = true;
    } catch (err) {
      info.problem = err instanceof Error ? err.message : String(err);
      console.error(`[extensions] ${info.id} could not load`, err);
    }
  }
  return out;
}

function loadBuild(): HolloExtension[] {
  try {
    // Optional folder: missing in the public source, so the require stays dynamic
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('./personal') as { extensions?: HolloExtension[] };
    return Array.isArray(mod.extensions) ? mod.extensions : [];
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code !== 'MODULE_NOT_FOUND') console.error('[extensions] could not load', err);
    return [];
  }
}

function load(): HolloExtension[] {
  const build = loadBuild();
  const taken = new Set(build.map((x) => x.id));
  return [...build, ...loadLocal(taken)];
}

/** The extension folders found on this computer, and whether each loaded. */
export function localExtensions(): LocalExtensionInfo[] {
  extensions();
  return localInfo;
}

/** For tests: load the extensions in another folder (and nothing from the build). */
export function loadLocalExtensionsForTest(dir: string): HolloExtension[] {
  loaded = loadLocal(new Set(), dir);
  return loaded;
}

/** The screens, cards and styles of the extensions on this computer, for the windows (and the phone). */
export interface RendererBundle { id: string; code: string; css: string | undefined }
export function localRendererBundles(): RendererBundle[] {
  return localExtensions()
    .filter((x) => x.loaded && x.renderer)
    .map((x) => {
      try {
        return <RendererBundle | null>{ id: x.id, code: fs.readFileSync(x.renderer!, 'utf8'), css: x.style ? fs.readFileSync(x.style, 'utf8') : undefined };
      } catch {
        return null;
      }
    })
    .filter((x): x is RendererBundle => Boolean(x));
}

/**
 * Extensions found for the first time that ask to start switched off: the plugins and connectors to
 * turn off, and the folder ids to remember as seen. Pure, for main.ts and the tests.
 */
export function firstSeenOff(seen: string[] | undefined, found: Array<Pick<LocalExtensionInfo, 'id' | 'loaded' | 'startOff' | 'extensionIds'>>, list: HolloExtension[]):
  { plugins: string[]; connectors: string[]; seen: string[] } {
  const known = new Set(seen || []);
  const fresh = found.filter((x) => x.loaded && !known.has(x.id));
  const off = list.filter((x) => fresh.some((f) => f.startOff && f.extensionIds.includes(x.id)));
  return {
    plugins: off.flatMap((x) => (x.plugins || []).map((m) => m.id)),
    connectors: off.flatMap((x) => (x.connectors || []).map((c) => c.id)),
    seen: [...known, ...fresh.map((x) => x.id)],
  };
}

let loaded: HolloExtension[] | null = null;

/** The extensions in this build (none in the public source). */
export function extensions(): HolloExtension[] {
  if (!loaded) {
    loaded = load();
    // Teach the pure helpers about them once
    for (const x of loaded) {
      if (x.classifierRules?.length) registerClassifierRules(x.classifierRules);
      if (x.assistantAliases) registerAssistantAliases(x.assistantAliases);
      for (const [id, text] of Object.entries(x.sourceDescriptions || {})) registerSourceDescription(id, text, Boolean(x.myDay));
    }
  }
  return loaded;
}

/** For tests: use these extensions instead of the build's. */
export function setExtensionsForTest(list: HolloExtension[]): void {
  loaded = list;
}

/** The extension that owns a connector id. */
export function extensionForConnector(connectorId: string): HolloExtension | undefined {
  return extensions().find((x) => x.connectors?.some((c) => c.id === connectorId));
}

/** First-run config and on/off of every extension connector: [connectorId, defaults]. */
export function extensionConnectorDefaults(): Array<[string, { config: Record<string, unknown>; enabled: boolean }]> {
  return extensions().flatMap((x) => Object.entries(x.connectorDefaults || {}));
}

/** Extra saved-state keys with their defaults. */
export function extensionStateDefaults(): Record<string, unknown> {
  return Object.assign({}, ...extensions().map((x) => x.stateDefaults || {}));
}

function calendarFromSystem(state: HolloAppState): boolean {
  return sourceAllows(state.capabilities, 'calendar', ['apple_calendar', 'outlook_app']) && permissionMode(state.capabilities, 'calendar.read') !== 'never';
}

async function holloDay(state: HolloAppState): Promise<DayAgenda | null> {
  const [{ holloWeek }, { userWritesHebrew }] = await Promise.all([import('./calendarHub'), import('./engine/recommendations')]);
  const week = holloWeek(state, userWritesHebrew());
  return week.events.length ? { source: 'Hollo calendar', live: true, events: week.events, tasks: [], view: 'calendar' } : null;
}

/** Your day from the first extension that has one (null when no calendar source is connected). */
export async function myDay(state: HolloAppState, refresh: boolean): Promise<DayAgenda | null> {
  // Every calendar together: each extension that brings one (e.g. a family hub) and Apple Calendar
  // (which holds the Google / iCloud / Exchange calendars added on the Mac), when it is on for Today
  const { computerCalendarDay } = await import('./connectors/builtin/macSystem');
  const days = (await Promise.all([
    ...extensions().filter((x) => x.myDay).map((x) => x.myDay!(state, refresh).catch(() => null)),
    // Only while Calendar is on in Connections, through the system app (or no way chosen), and reading is allowed
    calendarFromSystem(state)
      ? computerCalendarDay(state.connectorEnabled?.mac_system === false ? undefined : state.connectorConfigs?.mac_system, refresh).catch(() => null)
      : Promise.resolve(null),
    // Your own Hollo events and the holidays you follow (calendarHub.ts)
    holloDay(state).catch(() => null),
  ])).filter((d): d is DayAgenda => Boolean(d));
  if (!days.length) return null;
  if (days.length === 1) return days[0];
  const seen = new Set<string>();
  const events = days.flatMap((d) => d.events).filter((e) => {
    const key = `${e.date || ''}|${e.time || ''}|${e.title.trim().toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).sort((a, b) => `${a.date || ''} ${a.time || '00:00'}`.localeCompare(`${b.date || ''} ${b.time || '00:00'}`));
  return {
    source: days.map((d) => d.source).join(' + '),
    live: days.every((d) => d.live),
    events,
    tasks: days.flatMap((d) => d.tasks),
    note: days.map((d) => d.note).filter(Boolean).join(' ') || undefined,
    view: days.find((d) => d.view)?.view,
  };
}

// ---------- One-file extension bundles ("Add from file" in Plugins) ----------

/**
 * An extension packed into one file, so it can be installed from Apps → Gallery → "Add from a
 * file" like any shared plugin, with no folder to find:
 *   { "holloExtension": 1, "extension": {…extension.json…}, "files": { "main.js": "…", "renderer.js": "…" } }
 * Files are flat names only (.js, .css, .json, .md, .txt), at most 12 MB in all (a plugin with pictures and sounds carries them as text).
 */
export interface ExtensionBundle {
  meta: Record<string, unknown> & { id: string; name: string; version: string };
  files: Record<string, string>;
}

const BUNDLE_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.(js|cjs|css|json|md|txt)$/;
const BUNDLE_MAX = 12 * 1024 * 1024;

/** Read and check a bundle; throws an Error with a sentence for the user. */
export function parseExtensionBundle(text: string): ExtensionBundle {
  if (text.length > BUNDLE_MAX * 1.5) throw new Error('This file is too big for a plugin.');
  let v: { holloExtension?: unknown; extension?: unknown; files?: unknown };
  try {
    v = JSON.parse(text);
  } catch {
    throw new Error('This isn’t a Hollo plugin file.');
  }
  if (!v || v.holloExtension !== 1 || !v.extension || typeof v.extension !== 'object' || !v.files || typeof v.files !== 'object') {
    throw new Error('This isn’t a Hollo plugin file.');
  }
  const meta = { ...(v.extension as Record<string, unknown>) };
  if (typeof meta.id !== 'string' || !/^[a-z0-9][a-z0-9-]{1,40}$/.test(meta.id)) throw new Error('The plugin’s id must be lowercase letters, digits and dashes.');
  if (typeof meta.apiVersion !== 'number' || meta.apiVersion > LOCAL_API_VERSION) throw new Error(`This plugin needs a newer Hollo (extension API ${String(meta.apiVersion)}).`);
  const files: Record<string, string> = {};
  let size = 0;
  for (const [name, body] of Object.entries(v.files as Record<string, unknown>)) {
    if (name === 'extension.json') continue; // written from `extension`
    if (!BUNDLE_FILE.test(name) || typeof body !== 'string') throw new Error(`The plugin file has a file Hollo won’t install: ${name.slice(0, 60)}`);
    size += Buffer.byteLength(body);
    files[name] = body;
  }
  if (size > BUNDLE_MAX) throw new Error('This plugin is bigger than 12 MB.');
  for (const key of ['main', 'renderer', 'style'] as const) {
    if (meta[key] !== undefined && (typeof meta[key] !== 'string' || !(meta[key] as string in files))) throw new Error(`The plugin names ${String(meta[key])}, but that file isn’t in it.`);
  }
  return { meta: { ...meta, id: meta.id, name: String(meta.name || meta.id), version: String(meta.version || '0.0.0') }, files };
}

/** Pack an extension folder (extension.json + its files) into one bundle file's text. */
export function packExtensionFolder(folder: string): string {
  const meta = JSON.parse(fs.readFileSync(path.join(folder, 'extension.json'), 'utf8')) as Record<string, unknown>;
  const files: Record<string, string> = {};
  for (const name of fs.readdirSync(folder)) {
    if (name === 'extension.json' || !BUNDLE_FILE.test(name)) continue;
    if (!fs.statSync(path.join(folder, name)).isFile()) continue;
    files[name] = fs.readFileSync(path.join(folder, name), 'utf8');
  }
  const text = JSON.stringify({ holloExtension: 1, extension: meta, files });
  parseExtensionBundle(text); // same checks as installing
  return text;
}

/**
 * Install (or update) a bundle into <Hollo folder>/extensions/<id>/. The copy it replaces is kept in
 * extensions-previous/. Takes effect after a restart.
 */
export function installExtensionBundle(text: string, dir = LOCAL_EXTENSIONS_DIR): { id: string; name: string; version: string; replaced?: string } {
  const { meta, files } = parseExtensionBundle(text);
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, meta.id);
  const incoming = path.join(dir, `.incoming-${meta.id}-${Date.now()}`);
  fs.mkdirSync(incoming);
  try {
    fs.writeFileSync(path.join(incoming, 'extension.json'), JSON.stringify(meta, null, 2));
    for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(incoming, name), body);
    let replaced: string | undefined;
    if (fs.existsSync(target)) {
      try {
        replaced = String((JSON.parse(fs.readFileSync(path.join(target, 'extension.json'), 'utf8')) as { version?: unknown }).version || '');
      } catch { replaced = ''; }
      const keep = path.join(path.dirname(dir), 'extensions-previous');
      fs.mkdirSync(keep, { recursive: true });
      fs.renameSync(target, path.join(keep, `${meta.id}-${new Date().toISOString().replace(/[:.]/g, '-')}`));
    }
    fs.renameSync(incoming, target);
    return { id: meta.id, name: meta.name, version: meta.version, replaced };
  } finally {
    fs.rmSync(incoming, { recursive: true, force: true });
  }
}

/** The extension folder on this computer that brings this plugin, if any. */
export function localExtensionOfPlugin(pluginId: string): LocalExtensionInfo | undefined {
  const byExt = new Map<string, HolloExtension>(extensions().map((x) => [x.id, x]));
  return localInfo.find((info) => info.extensionIds.some((xid) => (byExt.get(xid)?.plugins || []).some((p) => p.id === pluginId)));
}
