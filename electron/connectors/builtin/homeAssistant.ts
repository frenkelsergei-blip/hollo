import { HolloConnector } from '../types';

interface HaState {
  entity_id: string;
  state: string;
  attributes?: { friendly_name?: string; brightness?: number; current_temperature?: number; temperature?: number; unit_of_measurement?: string };
}

function haHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

async function haRequest(baseUrl: string, token: string, endpoint: string, init?: RequestInit) {
  const url = `${baseUrl.replace(/\/$/, '')}${endpoint}`;
  const res = await fetch(url, {
    ...init,
    headers: { ...haHeaders(token), ...(init?.headers || {}) },
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Home Assistant HTTP ${res.status}: ${body.slice(0, 120)}`);
  }
  return res.json();
}

const CONTROLLABLE_DOMAINS = new Set(['light', 'switch', 'climate', 'scene', 'cover', 'fan', 'media_player', 'lock']);
/** "light.living_room": a known domain and a plain object id, nothing that changes the request path */
const ENTITY_ID = /^[a-z0-9_]+\.[a-z0-9_]+$/;

/** The entity's domain when the entity may be controlled here, else null (scripts, automations, the system) */
export function controllableDomain(entityId: string): string | null {
  const id = String(entityId || '').trim().toLowerCase();
  if (!ENTITY_ID.test(id)) return null;
  const domain = id.split('.')[0];
  return CONTROLLABLE_DOMAINS.has(domain) ? domain : null;
}

/** Unlocking a door or opening a garage is not a light switch: it always waits for your OK */
export function isHighStakesControl(params: Record<string, unknown> | undefined): boolean {
  const domain = controllableDomain(String(params?.entityId ?? ''));
  return domain === 'lock' || domain === 'cover';
}

export const homeAssistantConnector: HolloConnector = {
  id: 'home_assistant',
  name: 'Home Assistant',
  category: 'smarthome',
  tier: 'official',
  description: 'Control lights, AC/climate, switches, blinds, and scenes in your smart home via Home Assistant.',
  configSchema: [
    { key: 'baseUrl', label: 'Home Assistant URL', type: 'url', placeholder: 'http://homeassistant.local:8123', required: true },
    { key: 'apiKey', label: 'Long-Lived Access Token', type: 'password', placeholder: 'Profile → Security → Long-Lived Access Tokens', required: true },
  ],
  actions: [
    { name: 'home_summary', permission: 'read', description: 'Check which lights/devices are on and room temperatures' },
    { name: 'list_entities', permission: 'read', description: 'List controllable smart home entities', paramsSchema: { domain: 'light|switch|climate|scene?' } },
    { name: 'control_device', permission: 'write', description: 'Turn on/off/toggle a device or set brightness, temperature, HVAC mode, or media volume', paramsSchema: { entityId: 'string', command: 'turn_on|turn_off|toggle|open|close|stop|lock|unlock?', brightness: 'number?', temperature: 'number?', hvacMode: 'cool|heat|auto|dry|fan_only|off?', volume: 'number? (0-100)' } },
    { name: 'activate_scene', permission: 'write', description: 'Activate a Home Assistant scene', paramsSchema: { entityId: 'string' } },
  ],
  promptInstructions: () => [
    '- connector="home_assistant", action="home_summary", params={} — Check smart home lights, switches, and climate.',
    '- connector="home_assistant", action="list_entities", params={"domain":"light|switch|climate|scene|cover|lock|media_player?"} — List smart home entity ids.',
    '- connector="home_assistant", action="control_device", params={"entityId":"light.living_room","command":"turn_on|turn_off|toggle","brightness":80,"temperature":22,"hvacMode":"cool","volume":40} — Control a Home Assistant device.',
    '- connector="home_assistant", action="activate_scene", params={"entityId":"scene.movie_night"} — Trigger a smart home scene.',
  ],
  async healthCheck(config) {
    const baseUrl = String(config.baseUrl || '').trim();
    const token = String(config.apiKey || '').trim();
    if (!baseUrl || !token) return { status: 'disconnected', detail: 'Enter Home Assistant URL and Long-Lived Access Token' };
    try {
      await haRequest(baseUrl, token, '/api/');
      return { status: 'online', detail: `Connected (${baseUrl})` };
    } catch (err) {
      return { status: 'error', detail: err instanceof Error ? err.message : 'Unreachable' };
    }
  },
  async execute(action, params, config) {
    const baseUrl = String(config.baseUrl || '').trim();
    const token = String(config.apiKey || '').trim();
    if (!baseUrl || !token) return { ok: false, summary: 'Home Assistant URL and token are required in Connections.' };

    try {
      if (action === 'home_summary' || action === 'list_entities') {
        const domainFilter = String(params.domain || '').trim().toLowerCase();
        const states = (await haRequest(baseUrl, token, '/api/states')) as HaState[];
        const filtered = states.filter((s) => {
          const dom = s.entity_id.split('.')[0];
          if (domainFilter) return dom === domainFilter;
          return CONTROLLABLE_DOMAINS.has(dom);
        });
        const active = filtered.filter((s) => ['on', 'open', 'heat', 'cool', 'auto', 'playing'].includes(s.state));
        const items = filtered.slice(0, 60).map((s) => ({
          id: s.entity_id,
          name: s.attributes?.friendly_name || s.entity_id,
          state: s.state,
          temp: s.attributes?.current_temperature,
        }));
        return {
          ok: true,
          summary: `${active.length} active device(s) out of ${filtered.length}: ${active.slice(0, 6).map((a) => `${a.attributes?.friendly_name || a.entity_id} (${a.state})`).join(', ') || 'all off'}`,
          data: items,
        };
      }

      if (action === 'activate_scene') {
        const entityId = String(params.entityId || params.sceneId || '').trim();
        if (!entityId) return { ok: false, summary: 'scene entityId is required (e.g. scene.evening)' };
        if (controllableDomain(entityId) !== 'scene') return { ok: false, summary: `${entityId} is not a scene (e.g. scene.evening)` };
        await haRequest(baseUrl, token, '/api/services/scene/turn_on', {
          method: 'POST',
          body: JSON.stringify({ entity_id: entityId }),
        });
        return { ok: true, summary: `Activated scene ${entityId}` };
      }

      if (action === 'control_device') {
        const entityId = String(params.entityId || '').trim();
        const command = String(params.command || 'toggle').trim().toLowerCase();
        if (!entityId || !entityId.includes('.')) return { ok: false, summary: 'Valid entityId is required (e.g. light.living_room)' };
        const domain = controllableDomain(entityId);
        if (!domain || domain === 'scene') return { ok: false, summary: `Hollo controls lights, switches, climate, covers, fans, media players and locks; ${entityId} is not one of them` };
        if (domain === 'climate' && typeof params.hvacMode === 'string' && params.hvacMode.trim()) {
          const mode = params.hvacMode.trim().toLowerCase();
          await haRequest(baseUrl, token, '/api/services/climate/set_hvac_mode', {
            method: 'POST',
            body: JSON.stringify({ entity_id: entityId, hvac_mode: mode }),
          });
          if (typeof params.temperature === 'number') {
            await haRequest(baseUrl, token, '/api/services/climate/set_temperature', {
              method: 'POST',
              body: JSON.stringify({ entity_id: entityId, temperature: params.temperature }),
            });
            return { ok: true, summary: `Set ${entityId} to ${mode} at ${params.temperature}°` };
          }
          return { ok: true, summary: `Set ${entityId} mode to ${mode}` };
        }
        if (domain === 'climate' && typeof params.temperature === 'number') {
          await haRequest(baseUrl, token, '/api/services/climate/set_temperature', {
            method: 'POST',
            body: JSON.stringify({ entity_id: entityId, temperature: params.temperature }),
          });
          return { ok: true, summary: `Set ${entityId} temperature to ${params.temperature}°` };
        }
        if (domain === 'media_player' && typeof params.volume === 'number') {
          const pct = Math.max(0, Math.min(100, params.volume > 1 ? params.volume : Math.round(params.volume * 100)));
          await haRequest(baseUrl, token, '/api/services/media_player/volume_set', {
            method: 'POST',
            body: JSON.stringify({ entity_id: entityId, volume_level: Number((pct / 100).toFixed(2)) }),
          });
          return { ok: true, summary: `Set ${entityId} volume to ${pct}%` };
        }
        let service = ['turn_on', 'turn_off', 'toggle'].includes(command) ? command : 'toggle';
        if (domain === 'lock') {
          service = command === 'turn_on' || command === 'lock' ? 'lock' : 'unlock';
        } else if (domain === 'cover') {
          service = command === 'stop' || command === 'stop_cover'
            ? 'stop_cover'
            : command === 'turn_on' || command === 'open' || command === 'open_cover'
              ? 'open_cover'
              : command === 'turn_off' || command === 'close' || command === 'close_cover'
                ? 'close_cover'
                : 'toggle';
        }
        const body: Record<string, unknown> = { entity_id: entityId };
        if (domain === 'light' && service === 'turn_on' && typeof params.brightness === 'number') {
          body.brightness_pct = Math.max(1, Math.min(100, Math.round(params.brightness)));
        }
        await haRequest(baseUrl, token, `/api/services/${domain}/${service}`, {
          method: 'POST',
          body: JSON.stringify(body),
        });
        return { ok: true, summary: `${entityId}: ${service.replace(/_/g, ' ')}` };
      }

      return { ok: false, summary: `Unknown Home Assistant action: ${action}` };
    } catch (err) {
      return { ok: false, summary: 'Home Assistant request failed', error: err instanceof Error ? err.message : String(err) };
    }
  },
};
