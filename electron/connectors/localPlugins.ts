/**
 * Plugins you add yourself: ~/.hollo/plugins/<id>/plugin.json (or a single ~/.hollo/plugins/<id>.json).
 * Outside the app, so updates never touch them, and kept out of the open-source repo. Read here,
 * checked by engine/userPluginManifest.ts; a plugin that can't load is listed with the reason.
 * A plugin's HTTP actions become a connector ("local-<id>") that runs only while the plugin is on.
 */
import fs from 'fs';
import os from 'os';
import { APP_HOME } from '../platform';
import path from 'path';
import { HolloConnector } from './types';
import { BUILTIN_PLUGINS, type PluginManifest } from '../engine/plugins';
import { extensions } from '../extensions';
import { parseUserPlugin, pluginActionUrl, pluginAuthHeader, pluginConnectorId, pluginDataConnectorId, type UserPlugin } from '../engine/userPluginManifest';
import { localDate, type DataField } from '../engine/pluginRecords';
import { pluginRecordsOp } from '../engine/pluginRecordsStore';
import { getStore } from '../store';

export const LOCAL_PLUGINS_DIR = path.join(APP_HOME, 'plugins');
/** Plugins' own saved things: screen settings (<id>.json) and records (<id>.records.json) */
export const PLUGIN_DATA_DIR = path.join(APP_HOME, 'plugin-data');

const dataListeners: Array<(id: string) => void> = [];
/** Called after a plugin's records change (from chat or its screen), so its open screen redraws */
export function onPluginDataChanged(fn: (id: string) => void): void {
  dataListeners.push(fn);
}

/** Run one records request for a plugin (list, add, update, remove) and tell open screens */
export function runPluginRecords(plugin: UserPlugin, request: unknown) {
  if (!plugin.data) return { ok: false as const, error: `${plugin.name} keeps no records` };
  const r = pluginRecordsOp(PLUGIN_DATA_DIR, plugin.id, plugin.data, request);
  if (r.ok && r.changed) for (const fn of dataListeners) fn(plugin.id);
  return r;
}

export interface PluginLoadError {
  file: string;
  id?: string;
  name?: string;
  reason: string;
}

let cache: { at: number; plugins: UserPlugin[]; errors: PluginLoadError[] } | null = null;

/** Forget what was read, so the folder is read again (Settings → Plugins → Reload). */
export function reloadUserPlugins() {
  cache = null;
}

export function loadUserPlugins(): { plugins: UserPlugin[]; errors: PluginLoadError[] } {
  if (cache && Date.now() - cache.at < 10_000) return cache;
  const plugins: UserPlugin[] = [];
  const errors: PluginLoadError[] = [];
  try {
    if (fs.existsSync(LOCAL_PLUGINS_DIR)) {
      for (const entry of fs.readdirSync(LOCAL_PLUGINS_DIR, { withFileTypes: true })) {
        let file: string | null = null;
        if (entry.isFile() && entry.name.endsWith('.json')) file = path.join(LOCAL_PLUGINS_DIR, entry.name);
        else if (entry.isDirectory()) {
          const candidate = path.join(LOCAL_PLUGINS_DIR, entry.name, 'plugin.json');
          if (fs.existsSync(candidate)) file = candidate;
        }
        if (!file) continue;
        let json: unknown;
        try {
          json = JSON.parse(fs.readFileSync(file, 'utf-8'));
        } catch (err) {
          errors.push({ file, reason: `Not valid JSON: ${err instanceof Error ? err.message.slice(0, 120) : 'unreadable'}` });
          continue;
        }
        const parsed = parseUserPlugin(json, file);
        if ('error' in parsed) errors.push({ file, id: parsed.id, name: parsed.name, reason: parsed.error });
        else if (plugins.some((p) => p.id === parsed.plugin.id)) errors.push({ file, id: parsed.plugin.id, name: parsed.plugin.name, reason: `Another plugin already uses the id "${parsed.plugin.id}"` });
        else plugins.push(parsed.plugin);
      }
    }
  } catch {
    // An unreadable folder means no plugins of yours, not a broken Hollo
  }
  cache = { at: Date.now(), plugins, errors };
  return cache;
}

const installListeners: Array<(id: string, open: boolean) => void> = [];
/** Called after a plugin is installed or saved (main.ts refreshes every window, and opens its screen when asked) */
export function onPluginInstalled(fn: (id: string, open: boolean) => void): void {
  installListeners.push(fn);
}

/**
 * Install a plugin (from the wizard, a file, the catalog or the chat), or save an edit of one you
 * added (replace). Its screen page, when it brings one, goes next to plugin.json. A new install
 * starts off unless asked for on (a switch kept from an earlier install of the same id doesn't
 * count); editing one keeps its switch as it was.
 */
export function installUserPlugin(raw: unknown, opts: { enable?: boolean; replace?: boolean; screenHtml?: string; open?: boolean } = {}): { ok: true; id: string } | { ok: false; error: string } {
  const parsed = parseUserPlugin(raw, '');
  if ('error' in parsed) return { ok: false, error: parsed.error };
  const id = parsed.plugin.id;
  const existing = loadUserPlugins().plugins.find((p) => p.id === id);
  let file = path.join(LOCAL_PLUGINS_DIR, id, 'plugin.json');
  if (existing && opts.replace) file = existing.file;
  else if (existing || fs.existsSync(path.dirname(file)) || allPlugins().some((p) => p.id === id)) {
    return { ok: false, error: `A plugin with the id "${id}" is already installed. Change the id, or uninstall the old one first.` };
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(raw, null, 2) + '\n');
  if (parsed.plugin.screen?.file && typeof opts.screenHtml === 'string' && opts.screenHtml.length < 500_000) {
    fs.writeFileSync(path.join(path.dirname(file), parsed.plugin.screen.file), opts.screenHtml);
  }
  reloadUserPlugins();
  if (opts.enable || !existing) {
    getStore().updateState((d) => {
      d.plugins = { ...(d.plugins || {}), [id]: Boolean(opts.enable) };
    });
  }
  for (const fn of installListeners) fn(id, Boolean(opts.open && parsed.plugin.screen));
  return { ok: true, id };
}

/** An id no plugin uses yet: the one asked for, else with -2, -3… */
export function freePluginId(wanted: string): string {
  const base = (wanted.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'space').slice(0, 36).replace(/-+$/, '');
  const taken = (id: string) => allPlugins().some((p) => p.id === id) || fs.existsSync(path.join(LOCAL_PLUGINS_DIR, id));
  const first = base.length >= 2 ? base : `${base}-space`;
  if (!taken(first)) return first;
  for (let n = 2; n < 100; n++) if (!taken(`${first}-${n}`)) return `${first}-${n}`;
  return `${first}-${Date.now().toString(36)}`;
}

/** Built-in plugins and the ones you added. */
export function allPlugins(): PluginManifest[] {
  return [...BUILTIN_PLUGINS, ...extensions().flatMap((x) => x.plugins || []), ...loadUserPlugins().plugins];
}

/** The most of an answer a plugin action keeps */
export const PLUGIN_RESPONSE_MAX = 3_000_000;

function connectorFor(plugin: UserPlugin): HolloConnector {
  const http = plugin.http!;
  const id = pluginConnectorId(plugin.id);
  return {
    id,
    name: plugin.name,
    category: 'custom',
    tier: 'local',
    description: plugin.description || 'A plugin you added (~/.hollo/plugins)',
    configSchema: [
      ...(http.baseUrl ? [] : [{ key: 'baseUrl', label: 'Address', type: 'url' as const, placeholder: 'http://localhost:8080' }]),
      {
        key: 'apiKey',
        label: http.authHeader ? `API key (${http.authHeader})` : 'API key / token (optional)',
        type: 'password' as const,
        placeholder: http.authHeader ? `Sent in ${http.authHeader} header` : 'Sent as a Bearer token',
      },
    ],
    actions: http.actions.map((a) => ({ name: a.name, description: a.description, paramsSchema: a.paramsSchema })),
    promptInstructions: () =>
      http.actions.map((a) => `- connector="${id}", action="${a.name}", params=${JSON.stringify(a.paramsSchema || {})} — ${a.description} (plugin "${plugin.name}")`),
    async healthCheck(config) {
      const base = http.baseUrl || String(config.baseUrl || '').trim().replace(/\/$/, '');
      if (!base) return { status: 'configured', detail: 'Set the address' };
      const probe = pluginActionUrl(http, { name: 'health', description: '', method: 'GET', path: http.healthEndpoint || '' }, config.baseUrl);
      if (typeof probe !== 'string') return { status: 'error', detail: probe.error };
      try {
        const headers: Record<string, string> = { ...(http.headers || {}), ...pluginAuthHeader(http, config.apiKey) };
        const res = await fetch(probe, { headers, signal: AbortSignal.timeout(2500) });
        return res.ok ? { status: 'online', detail: `Connected (${new URL(probe).host})` } : { status: 'error', detail: `HTTP ${res.status}` };
      } catch (err) {
        return { status: 'configured', detail: err instanceof Error ? err.message : 'Unreachable' };
      }
    },
    async execute(actionName, params, config) {
      const spec = http.actions.find((a) => a.name === actionName);
      // Only what the manifest declares
      if (!spec) return { ok: false, summary: `${plugin.name} has no action "${actionName}"` };
      const url = pluginActionUrl(http, spec, config.baseUrl, params);
      if (typeof url !== 'string') return { ok: false, summary: `${plugin.name}: ${url.error}` };
      const method = spec.method || 'POST';
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(spec.site ? {} : http.headers || {}),
        // The key belongs to the main site: never sent to the other sites a plugin names
        ...(spec.site ? {} : pluginAuthHeader(http, config.apiKey)),
      };
      try {
        const res = await fetch(url, { method, headers, body: method === 'GET' ? undefined : JSON.stringify(params || {}), signal: AbortSignal.timeout(10000), redirect: 'error' });
        // Up to 3 MB: a season's schedule or a league table is a few hundred KB (what the model sees is cut later)
        const text = (await res.text()).slice(0, PLUGIN_RESPONSE_MAX);
        let data: unknown = text;
        try {
          data = JSON.parse(text);
        } catch {
          // plain text
        }
        return res.ok ? { ok: true, summary: `${plugin.name} · ${spec.name}`, data } : { ok: false, summary: `${plugin.name} returned HTTP ${res.status}`, data };
      } catch (err) {
        return { ok: false, summary: `${plugin.name}: the call failed`, error: err instanceof Error ? err.message : String(err) };
      }
    },
  };
}

const fieldText = (f: DataField) =>
  `${f.name} (${f.type === 'choice' ? `one of ${f.options?.join('/')}` : f.type === 'date' ? 'YYYY-MM-DD' : f.type}${f.unit ? `, ${f.unit}` : ''}${f.required ? ', required' : ''}${f.default !== undefined ? `, default ${String(f.default)}` : ''})`;

/** A Space's records in chat: list, add, change and delete entries ("data-<id>"). Adding and
 *  changing are ordinary writes (from the phone they wait for your OK); deleting always asks. */
function dataConnectorFor(plugin: UserPlugin): HolloConnector {
  const data = plugin.data!;
  const id = pluginDataConnectorId(plugin.id);
  const run = async (request: Record<string, unknown>) => {
    const r = runPluginRecords(plugin, request);
    return r.ok ? { ok: true, summary: r.summary || `${plugin.name}: done`, data: r.data } : { ok: false, summary: `${plugin.name}: ${r.error}` };
  };
  return {
    id,
    name: plugin.name,
    category: 'custom',
    tier: 'local',
    description: `${plugin.name}: your own records (${data.collections.map((c) => c.label).join(', ')})`,
    configSchema: [],
    actions: [
      { name: 'list_entries', permission: 'read', description: `Read entries of ${plugin.name}, newest first, with totals of the number fields`, paramsSchema: { collection: 'string', from: 'YYYY-MM-DD?', to: 'YYYY-MM-DD?', limit: 'number?' } },
      { name: 'add_entry', permission: 'write', description: `Add an entry to ${plugin.name}`, paramsSchema: { collection: 'string', '<field>': 'value' } },
      { name: 'update_entry', permission: 'write', description: `Change an entry of ${plugin.name}`, paramsSchema: { collection: 'string', id: 'string', '<field>': 'value' } },
      { name: 'delete_entry', permission: 'destructive', description: `Delete an entry of ${plugin.name}`, paramsSchema: { collection: 'string', id: 'string' } },
    ],
    promptInstructions: () => [
      `The user's Space "${plugin.name}"${plugin.description ? ` (${plugin.description})` : ''} keeps records. Today is ${localDate()}. When the user tells you something that belongs in it (something they did, measured, read, bought or need to do), add it there; when they ask about it, read it first and answer from the entries and totals.`,
      ...data.collections.map((c) => `  Collection "${c.name}" (${c.label}): ${c.fields.map(fieldText).join(', ')}`),
      `- connector="${id}", action="add_entry", params={"collection":"${data.collections[0].name}", ${data.collections[0].fields.slice(0, 3).map((f) => `"${f.name}":…`).join(', ')}} — Add one entry (one action per entry)`,
      `- connector="${id}", action="list_entries", params={"collection":"…","from":"YYYY-MM-DD"?,"to":"YYYY-MM-DD"?} — Read entries, newest first, with totals (stats) of number fields`,
      `- connector="${id}", action="update_entry" | "delete_entry", params={"collection":"…","id":"…", fields to change} — Change or delete one entry (list first to find its id)`,
    ],
    async healthCheck() {
      return { status: 'online', detail: 'Records on this computer' };
    },
    async execute(action, params) {
      const p = params && typeof params === 'object' ? params : {};
      switch (action) {
        case 'list_entries':
          return run({ ...p, op: 'list' });
        case 'add_entry':
          return run({ ...p, op: 'add' });
        case 'update_entry':
          return run({ ...p, op: 'update' });
        case 'delete_entry':
          return run({ ...p, op: 'remove' });
        default:
          return { ok: false, summary: `${plugin.name} has no action "${action}"` };
      }
    },
  };
}

/** The connectors of your plugins: HTTP actions, and records (they run only while the plugin is on). */
export function loadLocalPlugins(): HolloConnector[] {
  const plugins = loadUserPlugins().plugins;
  return [...plugins.filter((p) => p.http).map(connectorFor), ...plugins.filter((p) => p.data).map(dataConnectorFor)];
}
