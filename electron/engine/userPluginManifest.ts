/**
 * Reading a plugin you added yourself (~/.hollo/plugins/<id>/plugin.json). Pure, so it is tested.
 *
 * A plugin you add is a manifest, no code: it can add Discover topics and HTTP actions to ONE
 * site named in the manifest. It starts off until you turn it on in Settings → Plugins, every one
 * of its actions asks for your OK in chat, and it can't add screens, phone methods or use other
 * connectors. Manifests in the older connector-only format (no apiVersion) still load.
 */
import { BUILTIN_PLUGINS, manifestProblem, type PluginManifest } from './plugins';
import { isPluginIcon } from './pluginIcons';

export interface PluginHttpAction {
  name: string;
  description: string;
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** Path on the plugin's site, like "/search"; never a full address */
  path?: string;
  paramsSchema?: Record<string, string>;
}

export interface PluginHttp {
  /** The one site this plugin may call. Without it, you set the address in Connections. */
  baseUrl?: string;
  healthEndpoint?: string;
  headers?: Record<string, string>;
  actions: PluginHttpAction[];
}

export interface UserPlugin extends PluginManifest {
  source: 'user';
  /** Where it was read from */
  file: string;
  http?: PluginHttp;
  /** Its own screen: an HTML page next to plugin.json, shown in a sandbox (no network, no access
   *  to Hollo); it can only call this plugin's own GET actions through Hollo */
  screen?: PluginScreenSpec;
  /** Parts of the manifest that were left out, in words */
  ignored?: string[];
}

export interface PluginScreenSpec {
  label: string;
  /** The page, next to plugin.json */
  file: string;
}

/** The view a plugin's own screen opens as */
export const pluginScreenView = (id: string) => `plugin:${id}` as const;

export type ParsedPlugin = { plugin: UserPlugin } | { error: string; id?: string; name?: string };

/** The connector id a plugin's HTTP actions run under (and its settings are kept under). */
export const pluginConnectorId = (id: string) => `local-${id}`;

const ACTION_NAME = /^[a-z][a-z0-9_]{0,40}$/;
const METHODS = new Set(['GET', 'POST', 'PUT', 'DELETE']);
/** Secrets belong in the plugin's settings (kept with your other keys), not in a file anyone can read. */
const SECRET_HEADER = /^(authorization|cookie|proxy-authorization|x-api-key)$/i;

function httpUrl(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' || u.protocol === 'http:' ? v.replace(/\/+$/, '') : null;
  } catch {
    return null;
  }
}

/** Turns the older connector-only format into the current one. */
function fromLegacy(raw: Record<string, unknown>): Record<string, unknown> {
  if (raw.apiVersion !== undefined) return raw;
  return {
    apiVersion: 1,
    id: String(raw.id || '').toLowerCase().replace(/^local-/, '').replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, ''),
    name: raw.name,
    description: raw.description || '',
    version: '0.0.0',
    http: {
      baseUrl: raw.baseUrl,
      healthEndpoint: raw.healthEndpoint,
      headers: raw.headers,
      actions: Array.isArray(raw.actions) && raw.actions.length ? raw.actions : [{ name: 'invoke', description: `Call ${raw.name}`, method: 'POST', path: '' }],
    },
  };
}

export function parseUserPlugin(input: unknown, file: string): ParsedPlugin {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: 'Not a plugin manifest (expected a JSON object)' };
  const raw = fromLegacy(input as Record<string, unknown>);
  const id = typeof raw.id === 'string' ? raw.id : undefined;
  const name = typeof raw.name === 'string' ? raw.name : undefined;
  const fail = (error: string): ParsedPlugin => ({ error, id, name });

  const problem = manifestProblem(raw as Partial<PluginManifest>);
  if (problem) return fail(problem);
  if (BUILTIN_PLUGINS.some((b) => b.id === id)) return fail(`"${id}" is the id of a built-in plugin`);
  if (raw.connectors !== undefined || raw.actions !== undefined) {
    return fail('A plugin you add can only use its own HTTP actions ("http"), not other connectors');
  }

  const ignored: string[] = [];
  for (const key of ['nav', 'widgets', 'phoneMethods'] as const) {
    if (raw[key] !== undefined) ignored.push(`${key} (a plugin you add gets a screen with "screen"; cards and phone methods are for built-in plugins)`);
  }
  if (raw.icon !== undefined && !isPluginIcon(raw.icon)) ignored.push(`icon "${String(raw.icon).slice(0, 30)}" (not one of Hollo's plugin icons; it shows the puzzle piece, and you can pick one)`);

  let discoverTopics: UserPlugin['discoverTopics'];
  if (raw.discoverTopics !== undefined) {
    if (!Array.isArray(raw.discoverTopics)) return fail('discoverTopics must be a list');
    discoverTopics = [];
    for (const t of raw.discoverTopics.slice(0, 12)) {
      if (typeof t === 'string' && t.trim() && t.length <= 60) discoverTopics.push(t.trim());
      else if (t && typeof t === 'object' && typeof (t as { label?: unknown }).label === 'string' && typeof (t as { query?: unknown }).query === 'string') {
        const o = t as { label: string; query: string; terms?: unknown };
        discoverTopics.push({
          label: o.label.trim().slice(0, 60),
          query: o.query.trim().slice(0, 200),
          terms: Array.isArray(o.terms) ? o.terms.filter((x): x is string => typeof x === 'string').slice(0, 20) : undefined,
        });
      } else return fail('Each Discover topic is a name, or { "label", "query" }');
    }
    if (raw.discoverTopics.length > 12) ignored.push('Discover topics after the first 12');
  }

  let http: PluginHttp | undefined;
  if (raw.http !== undefined) {
    const h = raw.http as Record<string, unknown>;
    if (!h || typeof h !== 'object') return fail('http must be an object');
    const baseUrl = h.baseUrl === undefined || h.baseUrl === '' ? undefined : httpUrl(h.baseUrl);
    if (baseUrl === null) return fail('http.baseUrl must be an http(s) address');
    const headers: Record<string, string> = {};
    if (h.headers && typeof h.headers === 'object') {
      for (const [k, v] of Object.entries(h.headers as Record<string, unknown>)) {
        if (SECRET_HEADER.test(k)) return fail(`The header "${k}" carries a secret: put the key in the plugin's settings instead`);
        if (typeof v === 'string') headers[k] = v;
      }
    }
    if (!Array.isArray(h.actions) || !h.actions.length) return fail('http.actions must list at least one action');
    const actions: PluginHttpAction[] = [];
    for (const a of h.actions.slice(0, 20) as Array<Record<string, unknown>>) {
      const an = String(a?.name || '');
      if (!ACTION_NAME.test(an)) return fail(`Action name "${an}" must be lowercase letters, digits and _`);
      const method = String(a.method || 'POST').toUpperCase();
      if (!METHODS.has(method)) return fail(`Action "${an}": method must be GET, POST, PUT or DELETE`);
      const p = a.path === undefined ? '' : String(a.path);
      if (/^[a-z]+:|^\/\/|\.\./i.test(p)) return fail(`Action "${an}": path must be a path on the plugin's site, like "/search"`);
      actions.push({
        name: an,
        description: String(a.description || an).slice(0, 300),
        method: method as PluginHttpAction['method'],
        path: p,
        paramsSchema: a.paramsSchema && typeof a.paramsSchema === 'object' ? (a.paramsSchema as Record<string, string>) : undefined,
      });
    }
    const health = typeof h.healthEndpoint === 'string' && !/^[a-z]+:|^\/\/|\.\./i.test(h.healthEndpoint) ? h.healthEndpoint : undefined;
    http = { baseUrl, healthEndpoint: health, headers, actions };
  }

  let screen: PluginScreenSpec | undefined;
  if (raw.screen !== undefined) {
    const sc = raw.screen as { label?: unknown; file?: unknown } | null;
    if (!sc || typeof sc !== 'object') return fail('screen must be { "label": "…", "file": "screen.html" }');
    const label = typeof sc.label === 'string' && sc.label.trim() ? sc.label.trim().slice(0, 30) : String(name || id);
    const file = sc.file === undefined ? 'screen.html' : String(sc.file);
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,60}\.html$/.test(file)) return fail('screen.file must be an .html file next to plugin.json, like "screen.html"');
    screen = { label, file };
  }

  if (!http && !discoverTopics?.length && !screen) return fail('The plugin adds nothing: give it "discoverTopics", "http" actions or a "screen"');

  return {
    plugin: {
      apiVersion: Number(raw.apiVersion),
      id: id!,
      name: name!,
      description: String(raw.description || '').slice(0, 400),
      version: String(raw.version || '0.0.0'),
      icon: isPluginIcon(raw.icon) ? raw.icon : undefined,
      // A plugin dropped into the folder never turns itself on
      defaultEnabled: false,
      discoverTopics,
      nav: screen ? [{ view: pluginScreenView(id!), label: screen.label }] : undefined,
      screen,
      connectors: http ? [pluginConnectorId(id!)] : undefined,
      source: 'user',
      file,
      http,
      ignored: ignored.length ? ignored : undefined,
    },
  };
}

/**
 * The address for one action: on the plugin's own site only. The manifest's site wins over the
 * one in settings; the result must stay on that site (no "../", no other host).
 */
export function pluginActionUrl(http: PluginHttp, action: PluginHttpAction, configBase: unknown, params: Record<string, unknown> = {}): string | { error: string } {
  const base = http.baseUrl || httpUrl(String(configBase || '').trim());
  if (!base) return { error: 'Set the address in Connections first' };
  const url = new URL(`${base}${action.path ? (action.path.startsWith('/') ? '' : '/') + action.path : ''}`);
  if (url.origin !== new URL(base).origin) return { error: 'That address is outside the plugin’s site' };
  if ((action.method || 'POST') === 'GET') {
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && typeof v !== 'object') url.searchParams.set(k, String(v));
  }
  return url.toString();
}
