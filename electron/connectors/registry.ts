import { resolvePermission } from '../engine/permissions';
import { gateAction, refusalText } from '../engine/capabilities';
import { addLogEntry, shouldLog } from '../engine/actionLog';
import { isMac } from '../platform';
import { pluginBlockingAction } from '../engine/plugins';
import { ConnectorSummary, CustomConnectorDefinition, PluginTier } from '../types';
import { getStore } from '../store';
import { ConnectorActionResult, HolloConnector } from './types';
import { telegramConnector } from './builtin/telegram';
import { emailConnector } from './builtin/email';
import { whatsappConnector } from './builtin/whatsapp';
import { macSystemConnector } from './builtin/macSystem';
import { weatherConnector } from './builtin/weather';
import { webSearchConnector } from './builtin/webSearch';
import { musicConnector } from './builtin/music';
import { feedsConnector } from './builtin/feeds';
import { youtubeMusicAccountConnector } from './builtin/youtubeMusicAccount';
import { spotifyConnector } from './builtin/spotify';
import { appleMusicConnector } from './builtin/appleMusic';
import { netflixConnector } from './builtin/netflix';
import { streamingGuideConnector } from './builtin/streamingGuide';
import { homeAssistantConnector } from './builtin/homeAssistant';
import { googleWorkspaceConnector } from './builtin/googleWorkspace';
import { projectsConnector } from './builtin/projects';
import { meetingsConnector } from './builtin/meetings';
import { chatFilesConnector } from './builtin/chatFiles';
import { whatsappSelfConnector } from './builtin/whatsappSelf';
import { whatsappLineConnector } from './builtin/whatsappLine';
import { watchesConnector } from './builtin/watches';
import { spacesConnector } from './builtin/spaces';
import { helpersConnector } from './builtin/helpers';
import { remindersConnector } from './builtin/reminders';
import { calendarConnector } from './builtin/calendar';
import { activityConnector } from './builtin/activity';
import { memoryConnector } from './builtin/memory';
import { filesConnector } from './builtin/files';
import { computerConnector } from './builtin/computer';
import { microsoft365Connector } from './builtin/microsoft365';
import { sportsConnector } from './builtin/sports';
import { discoverConnector } from './builtin/discover';
import { allPlugins, loadLocalPlugins } from './localPlugins';
import { extensions } from '../extensions';

const CORE_CONNECTORS: HolloConnector[] = [
  // Core (always on unless you turn them off)
  webSearchConnector,
  weatherConnector,
  macSystemConnector,
  watchesConnector,
  remindersConnector,
  calendarConnector,
  sportsConnector,
  discoverConnector,
  activityConnector,
  memoryConnector,
  filesConnector,
  computerConnector,
  spacesConnector,
  helpersConnector,
  // Official universal plugins (opt-in)
  projectsConnector,
  meetingsConnector,
  chatFilesConnector,
  musicConnector,
  youtubeMusicAccountConnector,
  spotifyConnector,
  // The Music app can be scripted on macOS only
  ...(isMac ? [appleMusicConnector] : []),
  netflixConnector,
  streamingGuideConnector,
  feedsConnector,
  googleWorkspaceConnector,
  microsoft365Connector,
  homeAssistantConnector,
  whatsappConnector,
  // Answers in WhatsApp by pressing keys in the Mac app: macOS only
  ...(isMac ? [whatsappSelfConnector] : []),
  // Your own WhatsApp Business number as a line to Hollo: any computer
  whatsappLineConnector,
  telegramConnector,
  emailConnector,
];

/** The bundled connectors plus the ones this build's extensions bring (optional, off by default). */
const BUILTIN_CONNECTORS: HolloConnector[] = [...CORE_CONNECTORS, ...extensions().flatMap((x) => x.connectors || [])];

const DEFAULT_TIER: Record<string, PluginTier> = {
  web_search: 'core',
  weather: 'core',
  mac_system: 'core',
  watches: 'core',
  reminders: 'core',
  sports: 'core',
  discover: 'core',
  spaces: 'core',
  helpers: 'core',
  projects: 'official',
  meetings: 'official',
  chat_files: 'official',
  music: 'official',
  youtube_music: 'official',
  spotify: 'official',
  apple_music: 'official',
  netflix: 'official',
  streaming_guide: 'official',
  feeds: 'official',
  google_workspace: 'official',
  home_assistant: 'official',
  whatsapp: 'official',
  whatsapp_self: 'official',
  whatsapp_line: 'official',
  telegram: 'official',
  email: 'official',
  ...Object.fromEntries(extensions().flatMap((x) => (x.connectors || []).map((c) => [c.id, c.tier || 'optional']))),
};

function wrapCustomConnector(def: CustomConnectorDefinition): HolloConnector {
  return {
    id: def.id,
    name: def.name,
    category: def.category,
    description: def.description,
    configSchema: [
      { key: 'baseUrl', label: 'Endpoint URL', type: 'url', placeholder: def.baseUrl, required: true },
    ],
    actions: [{ name: def.actionName || 'invoke', description: def.actionDescription || 'Invoke custom connector webhook/API' }],
    async healthCheck(config) {
      const target = String(config.baseUrl || def.baseUrl || '').trim();
      if (!target) return { status: 'disconnected', detail: 'No URL configured' };
      if (def.healthEndpoint) {
        try {
          const res = await fetch(def.healthEndpoint, { headers: def.headers, signal: AbortSignal.timeout(2500) });
          return res.ok
            ? { status: 'online', detail: `Healthy (${target})` }
            : { status: 'error', detail: `Health check HTTP ${res.status}` };
        } catch (err) {
          return { status: 'error', detail: err instanceof Error ? err.message : 'Unreachable' };
        }
      }
      return { status: 'configured', detail: `Custom ${def.method} -> ${target}` };
    },
    async execute(_action, params, config) {
      const target = String(config.baseUrl || def.baseUrl || '').trim();
      if (!target) return { ok: false, summary: 'Custom connector URL missing' };
      try {
        const res = await fetch(target, {
          method: def.method || 'POST',
          headers: { 'Content-Type': 'application/json', ...(def.headers || {}) },
          body: def.method === 'GET' ? undefined : JSON.stringify(params),
          signal: AbortSignal.timeout(10000),
        });
        const text = await res.text();
        let parsed: unknown = text;
        try {
          parsed = JSON.parse(text);
        } catch {
          // plain text response
        }
        if (!res.ok) {
          return { ok: false, summary: `${def.name} returned HTTP ${res.status}`, data: parsed };
        }
        return { ok: true, summary: `${def.name} executed successfully`, data: parsed };
      } catch (err) {
        return { ok: false, summary: `${def.name} call failed`, error: err instanceof Error ? err.message : String(err) };
      }
    },
  };
}

export function getAllConnectors(): Array<{ connector: HolloConnector; isCustom: boolean }> {
  const custom = getStore().getState().customConnectors.map((def) => ({
    connector: wrapCustomConnector(def),
    isCustom: true,
  }));
  const local = loadLocalPlugins().map((connector) => ({ connector, isCustom: false }));
  return [...BUILTIN_CONNECTORS.map((connector) => ({ connector, isCustom: false })), ...local, ...custom];
}

export async function listConnectorSummaries(): Promise<ConnectorSummary[]> {
  const state = getStore().getState();
  const entries = getAllConnectors();

  return Promise.all(
    entries.map(async ({ connector, isCustom }) => {
      const config = state.connectorConfigs[connector.id] || {};
      const enabled =
        isCustom
          ? state.customConnectors.find((c) => c.id === connector.id)?.enabled ?? true
          : connector.tier === 'local'
            ? !pluginBlockingAction(state, connector.id, '', allPlugins())
            : state.connectorEnabled[connector.id] ?? (connector.id === 'music' ? true : false);

      let status: ConnectorSummary['status'] = 'disconnected';
      let statusDetail = 'Disabled';
      if (enabled) {
        const health = await connector.healthCheck(config);
        status = health.status;
        statusDetail = health.detail;
      }

      return {
        id: connector.id,
        name: connector.name,
        category: connector.category,
        tier: connector.tier || DEFAULT_TIER[connector.id] || (isCustom ? 'local' : 'official'),
        description: connector.description,
        enabled,
        status,
        statusDetail,
        // Every action carries its level, declared or derived (third-party ones always ask)
        actions: connector.actions.map((a) => ({ ...a, permission: resolvePermission(connector.id, a.name, a.permission) })),
        configSchema: connector.configSchema,
        config,
        isCustom,
        sidebarView: connector.sidebarView,
      };
    })
  );
}

export async function executeConnectorAction(
  connectorId: string,
  action: string,
  params: Record<string, unknown> = {}
): Promise<ConnectorActionResult> {
  const entry = getAllConnectors().find((e) => e.connector.id === connectorId);
  if (!entry) {
    return { ok: false, summary: `Connector "${connectorId}" not found` };
  }
  const state = getStore().getState();
  const blockedBy = pluginBlockingAction(state, connectorId, action, allPlugins());
  if (blockedBy) {
    return { ok: false, summary: `${blockedBy.name} is turned off (Settings → Plugins).`, data: { status: 'plugin_off', plugin: blockedBy.id } };
  }
  if (connectorId === 'mac_system' && action === 'play_music' && !state.connectorEnabled.mac_system) {
    return { ok: false, summary: 'Mac Local Hub is disabled in Hollo settings.', data: { status: 'disabled' } };
  }
  const config = state.connectorConfigs[connectorId] || {};
  // Settings → Features / Permissions: the same check for chat, routines, helpers, plugin screens and the phone
  const level = connectorId.startsWith('mcp:') ? resolvePermission(connectorId, action) : resolvePermission(connectorId, action, entry.connector.actions.find((a) => a.name === action)?.permission);
  const gate = gateAction(state.capabilities, connectorId, action, level);
  if (gate.verdict === 'refuse') {
    return { ok: false, summary: refusalText(gate), data: { status: 'not_allowed', setting: gate.setting } };
  }
  const permission = connectorId.startsWith('mcp:') ? resolvePermission(connectorId, action) : resolvePermission(connectorId, action, entry.connector.actions.find((a) => a.name === action)?.permission);
  if (!shouldLog(connectorId, action, permission)) return entry.connector.execute(action, params, config);
  let result: ConnectorActionResult;
  try {
    result = await entry.connector.execute(action, params, config);
  } catch (err) {
    recordAction(connectorId, action, permission, false, `${entry.connector.name} · ${action}: ${err instanceof Error ? err.message : String(err)}`);
    throw err;
  }
  recordAction(connectorId, action, permission, Boolean(result?.ok), result?.summary || `${entry.connector.name} · ${action}`);
  return result;
}

/** Notes what was done (engine/actionLog.ts): never in the way of the action itself */
function recordAction(connector: string, action: string, permission: string, ok: boolean, summary: string): void {
  try {
    const at = Date.now();
    getStore().updateState((d) => {
      d.actionLog = addLogEntry(d.actionLog, { at, connector, action, permission, ok, summary });
    });
  } catch (err) {
    console.warn('[Hollo] action log:', err);
  }
}
