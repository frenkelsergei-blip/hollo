import type { SuggestionKindSpec } from './suggestions';
import { isPluginIcon, type PluginIconName } from './pluginIcons';
import { catalogEntry } from './pluginCatalog';

/**
 * The plugin registry (docs/PLUGINS.md). A plugin is described by a manifest: what it adds (screens,
 * dashboard cards, phone tabs) and what it needs connected to show. It appears only when it is
 * turned on (your choice, Settings → Plugins) and available (what it needs is connected). Turning
 * one off hides it; nothing is deleted. Pure, shared by the Mac and the windows, so it is tested.
 */

/** The plugin API this core speaks. Plugins written for this version or the one before load. */
export const PLUGIN_API_VERSION = 1;

/** Where a plugin comes from: shipped with Hollo, added by you, or private to this build */
export type PluginSource = 'builtin' | 'user' | 'personal';

export type PluginRequirement = { connector: string } | { source: 'whatsapp' | 'telegram' };

export interface PluginManifest {
  apiVersion: number;
  id: string;
  name: string;
  description: string;
  version: string;
  /** Its icon (one of PLUGIN_ICON_NAMES); you can pick another in Settings → Plugins */
  icon?: PluginIconName;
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
  /** What Hollo brings up from it on its own in the chat (in words). Each such plugin gets a
   *  "Suggest in chat" switch in Settings → Plugins; on unless you turn it off. */
  suggests?: string;
  /** The kinds of things it may bring up (Settings → Suggestions lists each with Always/Normal/Less/Never).
   *  Each suggestion it makes names one of these, and goes through the same rules as Hollo's own
   *  (engine/suggestions.ts). Without this list, `suggests` counts as one kind, "Everything from it". */
  suggestions?: SuggestionKindSpec[];
  /** Bridge methods a paired phone may call for it */
  phoneMethods?: string[];
  /** Said in Settings when it is on but waiting for a source */
  waitingFor?: string;
  /** The source it waits for, short ("WhatsApp or Telegram"), for the status chip */
  waitingShort?: string;
  /** 'user' for a plugin you added (~/.hollo/plugins); 'personal' for one that lives only in this
   *  build (electron/personal, never exported); built-in otherwise */
  source?: PluginSource;
  /** Parts of the manifest that were left out, in words */
  ignored?: string[];
  /** Comes with Hollo but waits in the plugin store until you add it (not installed by default) */
  inStore?: boolean;
}

/** Built-in plugins: features of Hollo that not everyone uses. */
export const BUILTIN_PLUGINS: PluginManifest[] = [
  {
    apiVersion: 1,
    // The id stays 'needs-you' (it was called that), so whether you turned it on or off carries over
    id: 'needs-you',
    inStore: true,
    name: 'Inbox',
    description: 'Your WhatsApp and Telegram in one place: who is waiting for your reply, and what came up in your groups. Read by local models only. WhatsApp needs a Mac.',
    version: '1.0.0',
    icon: 'inbox',
    defaultEnabled: true,
    requires: [{ source: 'whatsapp' }, { source: 'telegram' }],
    nav: [{ view: 'needs', label: 'Inbox', phoneTab: true }],
    widgets: ['inbox'],
    connectors: ['chat_files'],
    phoneMethods: ['inboxScan', 'inboxAction', 'updateMessagePreferences', 'chatFiles', 'setPrivateChatMode'],
    suggests: 'Who is waiting for your reply, events from the groups you follow, deals or posts from your channels, and files from your chats.',
    suggestions: [
      { id: 'reply', label: 'Someone waiting', detail: 'A chat waiting for your reply', importance: 'high', words: ['reply', 'replies', 'answer', 'waiting', 'תשובה', 'תשובות', 'לענות', 'מחכה', 'מחכים'] },
      { id: 'event', label: 'Events from groups', detail: 'Something a group mentioned, to add to the calendar', importance: 'normal', words: ['group', 'groups', 'event', 'events', 'קבוצה', 'קבוצות', 'אירוע', 'אירועים'] },
      { id: 'deal', label: 'Deals', detail: 'A price drop from a channel you follow', importance: 'low', words: ['deal', 'deals', 'sale', 'sales', 'price', 'prices', 'discount', 'discounts', 'coupon', 'מבצע', 'מבצעים', 'הנחה', 'הנחות', 'מחיר', 'מחירים', 'קופון', 'קופונים'] },
      { id: 'post', label: 'Channel posts', detail: 'Something a channel posted that may interest you', importance: 'low', words: ['post', 'posts', 'channel', 'channels', 'news', 'פוסט', 'פוסטים', 'ערוץ', 'ערוצים', 'חדשות'] },
    ],
    waitingFor: 'Shows when WhatsApp or Telegram is turned on (Settings → Messages privacy).',
    waitingShort: 'WhatsApp or Telegram',
  },
  {
    apiVersion: 1,
    id: 'projects',
    inStore: true,
    name: 'Projects',
    description: 'Your projects and their status, from this computer and GitHub. Hand coding jobs to Claude Code, Codex or a local model.',
    version: '1.0.0',
    icon: 'folder',
    defaultEnabled: true,
    nav: [{ view: 'projects', label: 'Projects' }],
    connectors: ['projects'],
  },
  {
    apiVersion: 1,
    id: 'meetings',
    inStore: true,
    name: 'Meetings',
    icon: 'mic',
    description: 'Records or imports a meeting and writes the summary, decisions and to-dos. Stays on this computer unless you allow otherwise.',
    version: '1.0.0',
    defaultEnabled: true,
    nav: [{ view: 'meetings', label: 'Meetings' }],
    connectors: ['meetings'],
    phoneMethods: ['meetingsList', 'meetingsGet', 'meetingsBegin', 'meetingsAudio', 'meetingsFinish'],
  },
  {
    apiVersion: 1,
    id: 'mac-apps',
    inStore: true,
    name: 'Computer apps',
    description: 'Ask about the calendar, reminders, contacts and mail on this computer: Apple’s apps on a Mac, Outlook on Windows.',
    version: '1.0.0',
    icon: 'laptop',
    defaultEnabled: true,
    requires: [{ connector: 'mac_system' }],
    platforms: ['darwin', 'win32'],
    actions: ['mac_system.calendar_events', 'mac_system.list_reminders', 'mac_system.search_notes', 'mac_system.find_contact', 'mac_system.read_mail', 'mac_system.add_event', 'mac_system.move_event', 'mac_system.cancel_event'],
    waitingFor: 'Shows when Computer Control is on (Connections).',
    waitingShort: 'Computer Control',
  },
  {
    apiVersion: 1,
    id: 'discover',
    inStore: true,
    name: 'Discover',
    description: 'News and picks on the topics you care about, on their own screen and on Today.',
    version: '1.0.0',
    icon: 'globe',
    defaultEnabled: true,
    nav: [{ view: 'discover', label: 'Discover' }],
    widgets: ['discover', 'news'],
    connectors: ['discover'],
  },
  {
    apiVersion: 1,
    id: 'this-computer',
    inStore: true,
    name: 'This computer',
    description: 'How this computer is doing: storage, memory and battery, and what could be cleaned up.',
    version: '1.0.0',
    icon: 'zap',
    defaultEnabled: true,
    nav: [{ view: 'computer', label: 'This computer' }],
    widgets: ['system'],
  },
  {
    apiVersion: 1,
    id: 'sports',
    inStore: true,
    name: 'Sports',
    description: 'Your teams: results, next matches and tables, on Today and in chat.',
    version: '1.0.0',
    icon: 'trophy',
    defaultEnabled: true,
    widgets: ['sports'],
    connectors: ['sports'],
  },
  {
    apiVersion: 1,
    id: 'english-practice',
    inStore: true,
    name: 'English Practice',
    description: 'Voice and text conversation practice in English with gentle feedback and progress notes.',
    version: '1.0.0',
    icon: 'graduation',
    defaultEnabled: true,
  },
];

/** These were always there before they became apps you add: whoever already uses Hollo keeps them. */
export const BECAME_APPS = ['needs-you', 'projects', 'meetings', 'mac-apps', 'discover', 'this-computer', 'sports', 'english-practice'];

/** The added-apps list of someone who used Hollo before: all of those, except the ones they removed */
export const keptApps = (state: Pick<PluginStateLike, 'pluginsAdded' | 'pluginsRemoved'>): string[] => [
  ...new Set([...(state.pluginsAdded || []), ...BECAME_APPS.filter((id) => !state.pluginsRemoved?.includes(id))]),
];

/** The parts of Hollo's state that decide whether a plugin shows. */
export interface PluginStateLike {
  plugins?: Record<string, boolean>;
  connectorEnabled?: Record<string, boolean>;
  privacy?: { whatsappEnabled?: boolean; telegramEnabled?: boolean };
  /** process.platform of the computer the app runs on */
  hostPlatform?: string;
  /** Plugins you told not to bring things up in the chat (false = quiet) */
  pluginSuggestions?: Record<string, boolean>;
  /** Icons you picked for plugins (Settings → Plugins) */
  pluginIcons?: Record<string, string>;
  /** Plugins that come with Hollo which you removed: they wait in the plugin store */
  pluginsRemoved?: string[];
  /** Plugins that come with Hollo but start in the store (inStore) which you added */
  pluginsAdded?: string[];
}

/** A plugin that comes with Hollo and is not installed: you removed it, or it starts in the store
 *  and you haven't added it yet. It is then in the store. */
export const pluginRemoved = (state: PluginStateLike, m: Pick<PluginManifest, 'id' | 'source' | 'inStore'>) =>
  (m.source || 'builtin') === 'builtin' &&
  (Boolean(state.pluginsRemoved?.includes(m.id)) || (Boolean(m.inStore) && !state.pluginsAdded?.includes(m.id)));

/** The plugins that come with Hollo which you removed, for the store. */
export function removedBuiltins(state: PluginStateLike, plugins: PluginManifest[] = BUILTIN_PLUGINS): PluginManifest[] {
  return plugins.filter((m) => pluginRemoved(state, m) && pluginOnThisPlatform(state, m));
}

/** The icon a plugin shows: the one you picked, else its own, else the puzzle piece. */
export function pluginIcon(state: PluginStateLike, m: Pick<PluginManifest, 'id' | 'icon'>): PluginIconName {
  const mine = state.pluginIcons?.[m.id];
  return isPluginIcon(mine) ? mine : isPluginIcon(m.icon) ? m.icon : 'puzzle';
}

/** Whether Hollo may bring up this plugin's things in the chat on its own: on, active, and not told to keep quiet. */
export function pluginSuggests(state: PluginStateLike, m: PluginManifest): boolean {
  return Boolean(m.suggests || m.suggestions?.length) && pluginActive(state, m) && state.pluginSuggestions?.[m.id] !== false;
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
export const pluginEnabled = (state: PluginStateLike, m: PluginManifest) => !pluginRemoved(state, m) && (state.plugins?.[m.id] ?? m.defaultEnabled);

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
  source: PluginSource;
  /** Yours: private to this build, or one you made or added from a file (not from the plugin store) */
  personal: boolean;
  /** Its icon: the one you picked, else the manifest's */
  icon: PluginIconName;
  ignored?: string[];
  /** "Waiting for WhatsApp or Telegram" */
  waitingShort?: string;
  /** What it brings up in the chat, and whether it may */
  suggests?: string;
  suggestOn?: boolean;
  /** Details: the site it may call, its actions, its Discover topics, where its file is */
  site?: string;
  actions?: string[];
  topics?: string[];
  file?: string;
  /** Where it shows: the screens it adds, and whether it adds a Today card */
  screens?: string[];
  card?: boolean;
  /** The view of its own screen, for a plugin you added that has one ("plugin:<id>") */
  screenView?: string;
}

/** What a plugin reaches and adds, for its details in Settings. */
function pluginDetails(m: PluginManifest): Pick<PluginStatus, 'site' | 'actions' | 'topics' | 'file' | 'screens' | 'card' | 'screenView'> {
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
    screens: m.nav?.map((n) => n.label),
    card: Boolean(m.widgets?.length),
    screenView: m.nav?.find((n) => n.view.startsWith('plugin:'))?.view,
  };
}

export function pluginStatuses(state: PluginStateLike, plugins: PluginManifest[] = BUILTIN_PLUGINS): PluginStatus[] {
  return plugins.filter((m) => pluginOnThisPlatform(state, m) && !pluginRemoved(state, m)).map((m) => {
    const enabled = pluginEnabled(state, m);
    const available = pluginAvailable(state, m);
    const adds = [
      ...(m.nav || []).map((n) => `the ${n.label} screen`),
      ...(m.widgets?.length ? ['a dashboard card'] : []),
      ...(m.actions?.length || m.connectors?.length ? ['actions Hollo can use in chat'] : []),
      ...(m.discoverTopics?.length ? [`${m.discoverTopics.length} Discover topics (${m.discoverTopics.map((t) => (typeof t === 'string' ? t : t.label)).join(', ')})`] : []),
    ];
    const note = !enabled ? (m.nav?.length || m.widgets?.length ? 'Off: its screens and cards are hidden. Nothing is deleted.' : m.discoverTopics?.length ? 'Off.' : 'Off: Hollo doesn’t use it. Nothing is deleted.') : !available ? m.waitingFor || 'Waiting for its source to be connected.' : adds.length ? `Adds ${adds.join(' and ')}.` : 'On.';
    return { id: m.id, name: m.name, description: m.description, version: m.version, enabled, available, active: enabled && available, note, source: m.source || 'builtin',
      personal: m.source === 'personal' || (m.source === 'user' && !catalogEntry(m.id)),
      icon: pluginIcon(state, m), ignored: m.ignored, waitingShort: m.waitingShort,
      suggests: m.suggests || m.suggestions?.map((k) => k.label).join(', '), suggestOn: m.suggests || m.suggestions?.length ? state.pluginSuggestions?.[m.id] !== false : undefined,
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
