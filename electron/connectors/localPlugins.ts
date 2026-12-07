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
import { parseUserPlugin, pluginActionUrl, pluginConnectorId, type UserPlugin } from '../engine/userPluginManifest';

export const LOCAL_PLUGINS_DIR = path.join(APP_HOME, 'plugins');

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

/** Built-in plugins and the ones you added. */
export function allPlugins(): PluginManifest[] {
  return [...BUILTIN_PLUGINS, ...extensions().flatMap((x) => x.plugins || []), ...loadUserPlugins().plugins];
}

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
      { key: 'apiKey', label: 'API key / token (optional)', type: 'password' as const, placeholder: 'Sent as a Bearer token' },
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
        const headers: Record<string, string> = { ...(http.headers || {}) };
        if (config.apiKey) headers.Authorization = `Bearer ${String(config.apiKey)}`;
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
      const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(http.headers || {}) };
      if (config.apiKey) headers.Authorization = `Bearer ${String(config.apiKey)}`;
      try {
        const res = await fetch(url, { method, headers, body: method === 'GET' ? undefined : JSON.stringify(params || {}), signal: AbortSignal.timeout(10000), redirect: 'error' });
        const text = (await res.text()).slice(0, 200_000);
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

/** The connectors of your plugins that have HTTP actions (they run only while the plugin is on). */
export function loadLocalPlugins(): HolloConnector[] {
  return loadUserPlugins().plugins.filter((p) => p.http).map(connectorFor);
}
