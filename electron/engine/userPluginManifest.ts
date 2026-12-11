/**
 * Reading a plugin you added yourself (~/.hollo/plugins/<id>/plugin.json). Pure, so it is tested.
 *
 * A plugin you add is a manifest: it can add Discover topics, HTTP actions on the sites named in
 * the manifest, a screen of its own, and records of its own ("data": what makes it a Space). It
 * can be turned off from its ··· menu in Apps, every one of its HTTP actions asks for your
 * OK in chat, and it can't add phone methods or use other connectors. Manifests in the older
 * connector-only format (no apiVersion) still load.
 */
import { BUILTIN_PLUGINS, manifestProblem, type PluginManifest } from './plugins';
import { closestPluginIcon } from './pluginIcons';
import { PLUGIN_CAPABILITIES, type PluginCapability } from './pluginCapabilities';
import { parseDataSpec, type PluginData } from './pluginRecords';
import { parseSpaceViews, SPACE_TEMPLATES, type SpaceView } from './spaceScreen';

export interface PluginHttpAction {
  name: string;
  description: string;
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** Path on the plugin's site, like "/search" or "/teams/{team}/schedule"; never a full address.
   *  A {name} in it is filled from the call's params (and not sent again as ?name=). */
  path?: string;
  paramsSchema?: Record<string, string>;
  /** Which of the plugin's sites it calls (a key of http.sites); the main site when left out */
  site?: string;
}

export interface PluginHttp {
  /** The one site this plugin may call. Without it, you set the address in Connections. */
  baseUrl?: string;
  /** Up to MAX_EXTRA_SITES more sites, by a short name ("tsdb": "https://www.thesportsdb.com"),
   *  for plugins that need data from more than one place. Shown in the review before installing. */
  sites?: Record<string, string>;
  healthEndpoint?: string;
  headers?: Record<string, string>;
  /** Custom header name for the plugin's API key (e.g. "X-API-Key", "Api-Key"). Defaults to "Authorization" with "Bearer ". */
  authHeader?: string;
  /** Optional prefix before the API key value (defaults to "Bearer " when authHeader is omitted, or "" for custom headers). */
  authPrefix?: string;
  /** Up to MAX_IMAGE_SITES https sites its screen may show pictures from (team logos, covers),
   *  fetched by Hollo with hollo.image(url): the screen itself still has no network */
  images?: string[];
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
  /** Its own records (a Space): collections of entries the chat and its screen read and write */
  data?: PluginData;
  /** What its screen may ask beyond reading: notifications, reminders (engine/pluginCapabilities.ts) */
  capabilities?: PluginCapability[];
  /** Parts of the manifest that were left out, in words */
  ignored?: string[];
}

export interface PluginScreenSpec {
  label: string;
  /** The page, next to plugin.json (a screen of its own) */
  file?: string;
  /** Or a ready-made screen Hollo draws from the plugin's records (engine/spaceScreen.ts) */
  template?: (typeof SPACE_TEMPLATES)[number];
  views?: SpaceView[];
}

/** The view a plugin's own screen opens as */
export const pluginScreenView = (id: string) => `plugin:${id}` as const;

export type ParsedPlugin = { plugin: UserPlugin } | { error: string; id?: string; name?: string };

/** The connector id a plugin's HTTP actions run under (and its settings are kept under). */
export const pluginConnectorId = (id: string) => `local-${id}`;
/** The connector id of a plugin's own records (list, add, update, delete from chat) */
export const pluginDataConnectorId = (id: string) => `data-${id}`;

const ACTION_NAME = /^[a-z][a-z0-9_]{0,40}$/;
const SITE_NAME = /^[a-z][a-z0-9_-]{0,20}$/;
const AUTH_HEADER_NAME = /^[A-Za-z][A-Za-z0-9-]{1,39}$/;
const FORBIDDEN_AUTH_HEADER = /^(host|cookie|content-length|transfer-encoding)$/i;

/** Builds the auth header entry for an HTTP plugin request using Bearer by default or a declared API-key header. */
export function pluginAuthHeader(http: Pick<PluginHttp, 'authHeader' | 'authPrefix'>, apiKey: unknown): Record<string, string> {
  const key = String(apiKey || '').trim();
  if (!key) return {};
  if (http.authHeader) {
    const prefix = http.authPrefix ?? '';
    return { [http.authHeader]: `${prefix}${key}` };
  }
  const prefix = http.authPrefix ?? 'Bearer ';
  return { Authorization: `${prefix}${key}` };
}
export const MAX_EXTRA_SITES = 3;
/** Sites a screen may show pictures from (http.images) */
export const MAX_IMAGE_SITES = 4;
const PATH_PARAM = /\{([A-Za-z_][A-Za-z0-9_]{0,40})\}/g;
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
  // An icon Hollo doesn't have ("running") becomes the closest one it has (dumbbell)
  const icon = closestPluginIcon(raw.icon);
  if (raw.icon !== undefined && !icon) ignored.push(`icon "${String(raw.icon).slice(0, 30)}" (not one of Hollo's plugin icons; it shows the puzzle piece, and you can pick one)`);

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
    let sites: Record<string, string> | undefined;
    if (h.sites !== undefined) {
      if (!h.sites || typeof h.sites !== 'object' || Array.isArray(h.sites)) return fail('http.sites must be { "name": "https://…" }');
      const entries = Object.entries(h.sites as Record<string, unknown>);
      if (entries.length > MAX_EXTRA_SITES) return fail(`A plugin may name at most ${MAX_EXTRA_SITES} more sites in http.sites`);
      sites = {};
      for (const [k, v] of entries) {
        if (!SITE_NAME.test(k)) return fail(`Site name "${k}" must be short lowercase letters, digits, - and _`);
        const u = httpUrl(v);
        if (!u) return fail(`http.sites.${k} must be an http(s) address`);
        sites[k] = u;
      }
    }
    if (!Array.isArray(h.actions) || !h.actions.length) return fail('http.actions must list at least one action');
    const actions: PluginHttpAction[] = [];
    for (const a of h.actions.slice(0, 32) as Array<Record<string, unknown>>) {
      const an = String(a?.name || '');
      if (!ACTION_NAME.test(an)) return fail(`Action name "${an}" must be lowercase letters, digits and _`);
      const method = String(a.method || 'POST').toUpperCase();
      if (!METHODS.has(method)) return fail(`Action "${an}": method must be GET, POST, PUT or DELETE`);
      const p = a.path === undefined ? '' : String(a.path);
      if (/^[a-z]+:|^\/\/|\.\./i.test(p)) return fail(`Action "${an}": path must be a path on the plugin's site, like "/search"`);
      const site = a.site === undefined || a.site === '' ? undefined : String(a.site);
      if (site !== undefined && !sites?.[site]) return fail(`Action "${an}": site "${site.slice(0, 30)}" is not one of http.sites`);
      if (site === undefined && !baseUrl && sites && !h.baseUrl) return fail(`Action "${an}": name its site, or set http.baseUrl`);
      actions.push({
        name: an,
        description: String(a.description || an).slice(0, 300),
        method: method as PluginHttpAction['method'],
        path: p,
        paramsSchema: a.paramsSchema && typeof a.paramsSchema === 'object' ? (a.paramsSchema as Record<string, string>) : undefined,
        site,
      });
    }
    let images: string[] | undefined;
    if (h.images !== undefined) {
      if (!Array.isArray(h.images)) return fail('http.images must be a list of https sites, like ["https://a.espncdn.com"]');
      if (h.images.length > MAX_IMAGE_SITES) return fail(`A plugin may name at most ${MAX_IMAGE_SITES} picture sites in http.images`);
      images = [];
      for (const v of h.images) {
        const u = httpUrl(v);
        if (!u || !u.startsWith('https://') || new URL(u).pathname !== '/') return fail('http.images must list https sites only (no paths), like "https://a.espncdn.com"');
        images.push(new URL(u).origin);
      }
    }
    const health = typeof h.healthEndpoint === 'string' && !/^[a-z]+:|^\/\/|\.\./i.test(h.healthEndpoint) ? h.healthEndpoint : undefined;
    let authHeader: string | undefined;
    if (h.authHeader !== undefined) {
      const ah = String(h.authHeader).trim();
      if (!AUTH_HEADER_NAME.test(ah) || FORBIDDEN_AUTH_HEADER.test(ah)) {
        return fail('http.authHeader must be a valid HTTP header name like "X-API-Key"');
      }
      authHeader = ah;
    }
    const authPrefix = typeof h.authPrefix === 'string' ? h.authPrefix.slice(0, 32) : undefined;
    http = {
      baseUrl,
      sites,
      healthEndpoint: health,
      headers,
      ...(authHeader ? { authHeader } : {}),
      ...(authPrefix !== undefined ? { authPrefix } : {}),
      ...(images?.length ? { images } : {}),
      actions,
    };
  }

  let data: PluginData | undefined;
  if (raw.data !== undefined) {
    const d = parseDataSpec(raw.data);
    if ('error' in d) return fail(d.error);
    data = d.data;
  }

  let screen: PluginScreenSpec | undefined;
  if (raw.screen !== undefined) {
    const sc = raw.screen as { label?: unknown; file?: unknown; template?: unknown; views?: unknown } | null;
    if (!sc || typeof sc !== 'object') return fail('screen must be { "label": "…", "file": "screen.html" }');
    const label = typeof sc.label === 'string' && sc.label.trim() ? sc.label.trim().slice(0, 30) : String(name || id);
    if (sc.template !== undefined) {
      if (!SPACE_TEMPLATES.includes(sc.template as 'tracker')) return fail(`screen.template must be ${SPACE_TEMPLATES.map((t) => `"${t}"`).join(' or ')}`);
      if (!data) return fail('A ready-made screen ("template") shows the plugin\'s records: add "data" with its collections');
      const v = parseSpaceViews(sc.views, data);
      if ('error' in v) return fail(v.error);
      screen = { label, template: sc.template as 'tracker', views: v.views };
    } else {
      const file = sc.file === undefined ? 'screen.html' : String(sc.file);
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,60}\.html$/.test(file)) return fail('screen.file must be an .html file next to plugin.json, like "screen.html"');
      screen = { label, file };
    }
  }

  let capabilities: PluginCapability[] | undefined;
  if (raw.capabilities !== undefined) {
    if (!Array.isArray(raw.capabilities)) return fail('capabilities must be a list, like ["notify", "remind"]');
    const known = raw.capabilities.filter((c): c is PluginCapability => PLUGIN_CAPABILITIES.includes(c as PluginCapability));
    const unknown = raw.capabilities.filter((c) => !PLUGIN_CAPABILITIES.includes(c as PluginCapability)).map((c) => String(c).slice(0, 20));
    if (unknown.length) ignored.push(`capabilities ${unknown.map((c) => `"${c}"`).join(', ')} (Hollo offers ${PLUGIN_CAPABILITIES.map((c) => `"${c}"`).join(' and ')})`);
    if (known.length && !screen) ignored.push('capabilities (they are for a screen, and this plugin has none)');
    else if (known.length) capabilities = [...new Set(known)];
  }

  if (!http && !discoverTopics?.length && !screen && !data) return fail('The plugin adds nothing: give it "discoverTopics", "http" actions, "data" or a "screen"');

  return {
    plugin: {
      apiVersion: Number(raw.apiVersion),
      id: id!,
      name: name!,
      description: String(raw.description || '').slice(0, 400),
      version: String(raw.version || '0.0.0'),
      icon,
      // A plugin dropped into the folder never turns itself on
      defaultEnabled: false,
      discoverTopics,
      nav: screen ? [{ view: pluginScreenView(id!), label: screen.label }] : undefined,
      screen,
      connectors: http || data ? [...(http ? [pluginConnectorId(id!)] : []), ...(data ? [pluginDataConnectorId(id!)] : [])] : undefined,
      source: 'user',
      file,
      http,
      data,
      capabilities,
      ignored: ignored.length ? ignored : undefined,
    },
  };
}

/** Every site a plugin may call, for the review before installing: the main one first */
export function pluginSites(http: PluginHttp): string[] {
  return [...(http.baseUrl ? [http.baseUrl] : []), ...Object.values(http.sites || {})];
}

/**
 * The address for one action: on that action's own site only (the main site, or one named in
 * http.sites). The manifest's site wins over the one in settings; the result must stay on that site
 * (no "../", no other host). {name} in the path is filled from params, as one path segment.
 */
export function pluginActionUrl(http: PluginHttp, action: PluginHttpAction, configBase: unknown, params: Record<string, unknown> = {}): string | { error: string } {
  const base = action.site ? http.sites?.[action.site] : http.baseUrl || httpUrl(String(configBase || '').trim());
  if (!base) return { error: action.site ? `No site named "${action.site}"` : 'Set the address in Connections first' };
  const used = new Set<string>();
  let missing = '';
  const path = (action.path || '').replace(PATH_PARAM, (_m, name: string) => {
    used.add(name);
    const v = params[name];
    if (v === undefined || v === null || v === '' || typeof v === 'object') {
      missing = missing || name;
      return '';
    }
    return encodeURIComponent(String(v));
  });
  if (missing) return { error: `Missing "${missing}"` };
  const url = new URL(`${base}${path ? (path.startsWith('/') ? '' : '/') + path : ''}`);
  if (url.origin !== new URL(base).origin) return { error: 'That address is outside the plugin’s site' };
  if ((action.method || 'POST') === 'GET') {
    for (const [k, v] of Object.entries(params)) if (!used.has(k) && v !== undefined && v !== null && typeof v !== 'object') url.searchParams.set(k, String(v));
  }
  return url.toString();
}
