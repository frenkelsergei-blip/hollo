/**
 * The plugin registry (docs/PLUGINS.md). A plugin is described by a manifest: what it adds (screens,
 * dashboard cards, phone tabs) and what it needs connected to show. It appears only when it is
 * turned on (your choice, Settings → Plugins) and available (what it needs is connected). Turning
 * one off hides it; nothing is deleted. Pure, shared by the Mac and the windows, so it is tested.
 */

/** The plugin API this core speaks. Plugins written for this version or the one before load. */
export const PLUGIN_API_VERSION = 1;

export type PluginRequirement = { connector: string } | { source: 'whatsapp' | 'telegram' };

export interface PluginManifest {
  apiVersion: number;
  id: string;
  name: string;
  description: string;
  version: string;
  defaultEnabled: boolean;
  /** Shows only when at least one of these is connected (none listed = always available) */
  requires?: PluginRequirement[];
  /** Screens it adds (sidebar, phone menu); `phoneTab` also puts it in the phone's bottom bar */
  nav?: Array<{ view: string; label: string; phoneTab?: boolean }>;
  /** Dashboard widgets it adds (widget types) */
  widgets?: string[];
  /** Connectors whose actions it brings: all of them, and only while the plugin is on */
  connectors?: string[];
  /** Operating systems it works on (process.platform values); every one when left out */
  platforms?: string[];
  /** Single actions it brings ("connector.action"), when the connector itself is shared */
  actions?: string[];
  /** Topics it adds to Discover: a known topic name ("Tech") or a search of its own */
  discoverTopics?: Array<string | { label: string; query: string; terms?: string[] }>;
  /** Bridge methods a paired phone may call for it */
  phoneMethods?: string[];
  /** Said in Settings when it is on but waiting for a source */
  waitingFor?: string;
  /** The source it waits for, short ("WhatsApp or Telegram"), for the status chip */
  waitingShort?: string;
  /** 'user' for a plugin you added (~/.hollo/plugins); built-in otherwise */
  source?: 'builtin' | 'user';
  /** Parts of the manifest that were left out, in words */
  ignored?: string[];
}

/** Built-in plugins: features of Hollo that not everyone uses. */
export const BUILTIN_PLUGINS: PluginManifest[] = [
  {
    apiVersion: 1,
    id: 'needs-you',
    name: 'Needs you',
    description: 'Who is waiting for your reply, what came up in the groups you follow, and picks from your channels. Read on this computer by local models only.',
    version: '1.0.0',
    defaultEnabled: true,
    requires: [{ source: 'whatsapp' }, { source: 'telegram' }],
    nav: [{ view: 'needs', label: 'Needs you', phoneTab: true }],
    widgets: ['inbox'],
    phoneMethods: ['inboxScan', 'inboxAction', 'updateMessagePreferences'],
    waitingFor: 'Shows when WhatsApp or Telegram is turned on (Settings → Messages privacy).',
    waitingShort: 'WhatsApp or Telegram',
  },
  {
    apiVersion: 1,
    id: 'projects',
    name: 'Projects',
    description: 'All your projects in one place (this computer and GitHub) with their status. Ask about any project, and hand coding jobs to Claude Code, Codex, Antigravity or a local model; each works on a new branch in its own folder.',
    version: '1.0.0',
    defaultEnabled: true,
    nav: [{ view: 'projects', label: 'Projects' }],
    connectors: ['projects'],
  },
  {
    apiVersion: 1,
    id: 'mac-apps',
    name: 'Mac apps',
    description: 'Lets Hollo read your Calendar, Reminders, Notes, Contacts and Mail on this computer when you ask (“what’s on tomorrow?”). Mail is answered by local models only. macOS asks before the first use of each app.',
    version: '1.0.0',
    defaultEnabled: true,
    requires: [{ connector: 'mac_system' }],
    platforms: ['darwin'],
    actions: ['mac_system.calendar_events', 'mac_system.list_reminders', 'mac_system.search_notes', 'mac_system.find_contact', 'mac_system.read_mail'],
    waitingFor: 'Shows when Mac Control is on (Connections).',
    waitingShort: 'Mac Control',
  },
];

/** The parts of Hollo's state that decide whether a plugin shows. */
export interface PluginStateLike {
  plugins?: Record<string, boolean>;
  connectorEnabled?: Record<string, boolean>;
  privacy?: { whatsappEnabled?: boolean; telegramEnabled?: boolean };
  /** process.platform of the computer the app runs on */
  hostPlatform?: string;
}

/** Why a manifest can't be loaded by this core, or null when it can. */
export function manifestProblem(m: Partial<PluginManifest>): string | null {
  if (!m || typeof m !== 'object') return 'Not a plugin manifest';
  if (!m.id || !/^[a-z0-9][a-z0-9-]{1,40}$/.test(m.id)) return 'The id must be lowercase letters, digits and dashes';
  if (!m.name) return 'The plugin has no name';
  if (typeof m.apiVersion !== 'number') return 'apiVersion is missing';
  if (m.apiVersion > PLUGIN_API_VERSION) return `Needs plugin API ${m.apiVersion}; this Hollo has ${PLUGIN_API_VERSION}`;
  if (m.apiVersion < PLUGIN_API_VERSION - 1) return `Written for plugin API ${m.apiVersion}, which this Hollo no longer supports`;
  return null;
}

/** Turned on: your choice, else the manifest's default. */
export const pluginEnabled = (state: PluginStateLike, m: PluginManifest) => state.plugins?.[m.id] ?? m.defaultEnabled;

/** What it needs is connected (any one of `requires`). */
/** False for a plugin made for another operating system (it is then not listed at all) */
export const pluginOnThisPlatform = (state: PluginStateLike, m: PluginManifest) => !m.platforms?.length || !state.hostPlatform || m.platforms.includes(state.hostPlatform);

export function pluginAvailable(state: PluginStateLike, m: PluginManifest): boolean {
  if (!pluginOnThisPlatform(state, m)) return false;
  if (!m.requires?.length) return true;
  return m.requires.some((r) =>
    'connector' in r
      ? Boolean(state.connectorEnabled?.[r.connector])
      : r.source === 'whatsapp'
        ? Boolean(state.privacy?.whatsappEnabled)
        : Boolean(state.privacy?.telegramEnabled)
  );
}

export const pluginActive = (state: PluginStateLike, m: PluginManifest) => pluginEnabled(state, m) && pluginAvailable(state, m);

export interface PluginStatus {
  id: string;
  name: string;
  description: string;
  version: string;
  enabled: boolean;
  available: boolean;
  active: boolean;
  /** One line for Settings: what it adds, or what it is waiting for */
  note: string;
  source: 'builtin' | 'user';
  ignored?: string[];
  /** "Waiting for WhatsApp or Telegram" */
  waitingShort?: string;
  /** Details: the site it may call, its actions, its Discover topics, where its file is */
  site?: string;
  actions?: string[];
  topics?: string[];
  file?: string;
}

/** What a plugin reaches and adds, for its details in Settings. */
function pluginDetails(m: PluginManifest): Pick<PluginStatus, 'site' | 'actions' | 'topics' | 'file'> {
  const http = (m as { http?: { baseUrl?: string; actions?: Array<{ name: string; method?: string; path?: string }> } }).http;
  let site: string | undefined;
  try {
    site = http ? (http.baseUrl ? new URL(http.baseUrl).host : 'an address you set in Connections') : undefined;
  } catch {
    site = undefined;
  }
  return {
    site,
    actions: http?.actions?.map((a) => `${a.name} (${a.method || 'POST'} ${(a.path || '/').split('?')[0]})`) ?? m.actions?.map((a) => a.split('.')[1]),
    topics: m.discoverTopics?.map((t) => (typeof t === 'string' ? t : t.label)),
    file: (m as { file?: string }).file,
  };
}

export function pluginStatuses(state: PluginStateLike, plugins: PluginManifest[] = BUILTIN_PLUGINS): PluginStatus[] {
  return plugins.filter((m) => pluginOnThisPlatform(state, m)).map((m) => {
    const enabled = pluginEnabled(state, m);
    const available = pluginAvailable(state, m);
    const adds = [
      ...(m.nav || []).map((n) => `the ${n.label} screen`),
      ...(m.widgets?.length ? ['a dashboard card'] : []),
      ...(m.actions?.length || m.connectors?.length ? ['actions Hollo can use in chat'] : []),
      ...(m.discoverTopics?.length ? [`${m.discoverTopics.length} Discover topics (${m.discoverTopics.map((t) => (typeof t === 'string' ? t : t.label)).join(', ')})`] : []),
    ];
    const note = !enabled ? (m.nav?.length || m.widgets?.length ? 'Off: its screens and cards are hidden. Nothing is deleted.' : m.discoverTopics?.length ? 'Off.' : 'Off: Hollo doesn’t use it. Nothing is deleted.') : !available ? m.waitingFor || 'Waiting for its source to be connected.' : adds.length ? `Adds ${adds.join(' and ')}.` : 'On.';
    return { id: m.id, name: m.name, description: m.description, version: m.version, enabled, available, active: enabled && available, note, source: m.source || 'builtin', ignored: m.ignored, waitingShort: m.waitingShort,
      ...pluginDetails(m),
    };
  });
}

/** Screens of plugins that are off or waiting: hidden from the sidebar, phone tabs and menus. */
export function pluginHiddenViews(state: PluginStateLike, plugins: PluginManifest[] = BUILTIN_PLUGINS): string[] {
  return plugins.filter((m) => !pluginActive(state, m)).flatMap((m) => (m.nav || []).map((n) => n.view));
}

/** Dashboard widget types of plugins that are off or waiting. */
export function pluginHiddenWidgets(state: PluginStateLike, plugins: PluginManifest[] = BUILTIN_PLUGINS): string[] {
  return plugins.filter((m) => !pluginActive(state, m)).flatMap((m) => m.widgets || []);
}

/**
 * The plugin that brings this action, when that plugin is off or waiting: Hollo doesn't offer the
 * action to the model and refuses to run it. Null when no plugin owns it or its plugin is active.
 */
export function pluginBlockingAction(state: PluginStateLike, connector: string, action: string, plugins: PluginManifest[] = BUILTIN_PLUGINS): PluginManifest | null {
  const owner = plugins.find((m) => m.connectors?.includes(connector) || m.actions?.includes(`${connector}.${action}`));
  return owner && !pluginActive(state, owner) ? owner : null;
}

/** Discover topics added by the plugins that are on. */
export function pluginDiscoverTopics(state: PluginStateLike, plugins: PluginManifest[] = BUILTIN_PLUGINS): Array<string | { label: string; query: string; terms?: string[] }> {
  return plugins.filter((m) => pluginActive(state, m)).flatMap((m) => m.discoverTopics || []);
}
