/**
 * Extensions: bundled add-ons that need more than a manifest (their own connector, background work,
 * chat context, screens). The app works without any. A build can ship extra ones in
 * electron/personal/index.ts (exporting `extensions: HolloExtension[]`); that folder is optional and
 * is not part of the public source, so it is loaded only if it is there.
 *
 * Declarative plugins (~/.hollo/plugins, docs/PLUGINS.md) are the way for everyone else to extend
 * the app; extensions are for features that ship inside a particular build.
 */
import type { ConnectorActionResult, HolloConnector } from './connectors/types';
import type { PluginManifest } from './engine/plugins';
import type { Mission, HolloAppState, TaskCategory, ToolTraceEntry } from './types';
import { registerClassifierRules } from './engine/taskClassifier';
import { registerSourceDescription } from './engine/connectedSources';
import { registerAssistantAliases } from './engine/assistantNames';

/** The user's day from a calendar/tasks source: for the morning brief, automations and suggestions. */
export interface DayAgenda {
  /** Where it comes from, said to the model ("Family hub") */
  source: string;
  /** false when the source can't be reached and this is cached data */
  live: boolean;
  events: Array<{ date?: string; time?: string; title: string }>;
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
  /** Register an IPC handler that the renderer calls with `window.hollo.invokeExtension(name, ...)` */
  handle: (channel: string, handler: (...args: unknown[]) => unknown) => void;
  executeConnectorAction: (connectorId: string, action: string, params?: Record<string, unknown>) => Promise<ConnectorActionResult>;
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
  /** Put an event on its calendar ("Add to calendar" on a message) */
  addCalendarEvent?: (ev: { title: string; date?: string; time?: string; allDay?: boolean; note?: string }) => Promise<ConnectorActionResult>;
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

function load(): HolloExtension[] {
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

/** Your day from the first extension that has one (null when no calendar source is connected). */
export async function myDay(state: HolloAppState, refresh: boolean): Promise<DayAgenda | null> {
  // Every calendar together: each extension that brings one (e.g. a family hub) and Apple Calendar
  // (which holds the Google / iCloud / Exchange calendars added on the Mac), when it is on for Today
  const { computerCalendarDay } = await import('./connectors/builtin/macSystem');
  const days = (await Promise.all([
    ...extensions().filter((x) => x.myDay).map((x) => x.myDay!(state, refresh).catch(() => null)),
    computerCalendarDay(state.connectorEnabled?.mac_system === false ? undefined : state.connectorConfigs?.mac_system, refresh).catch(() => null),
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
