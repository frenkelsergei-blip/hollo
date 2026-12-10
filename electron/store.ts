import crypto from 'crypto';
import { hostAppName } from './hostApp';
import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { app, safeStorage } from 'electron';
import { isFreeOpenRouterModel } from './engine/openrouterFree';
import { isModelRoutingMode } from './engine/modelMode';
import { pruneUnchosenNudges } from './engine/replyRules';
import { extensionConnectorDefaults, extensionStateDefaults } from './extensions';
import {
  HolloAppState,
  ModelConfig,
  RoutingRule,
  Conversation,
  Mission,
  MemoryItem,
  AutomationRule,
  PersonaSettings,
  VoiceSettings,
  HomeLayout,
  HomeWidget,
  UserProfile,
  AppearanceSettings,
  BrainSettings,
  PrivacySettings,
} from './types';

export const DEFAULT_MODELS: ModelConfig[] = [
  {
    id: 'ollama:qwen2.5-coder',
    provider: 'ollama',
    modelName: 'qwen2.5-coder:14b',
    displayName: 'Qwen 2.5 Coder (Local)',
    tier: 'local',
    enabled: true,
    contextWindow: 32768,
    costPer1kTokens: 0,
    strengths: ['coding', 'quick_chat', 'automation'],
  },
  {
    // Not a particular model: whichever chat model this LM Studio has, best first (see localPick.ts).
    // Nobody has to have a given model, and a better one is used as soon as it is installed.
    id: 'lmstudio:local',
    provider: 'lmstudio',
    modelName: 'local-model',
    displayName: 'Best local model (LM Studio)',
    tier: 'local',
    enabled: true,
    contextWindow: 32768,
    costPer1kTokens: 0,
    strengths: ['quick_chat', 'home_family', 'messaging', 'automation', 'research'],
  },
  {
    id: 'ollama:local',
    provider: 'ollama',
    modelName: 'local-model',
    displayName: 'Best local model (Ollama)',
    tier: 'local',
    enabled: true,
    contextWindow: 32768,
    costPer1kTokens: 0,
    strengths: ['quick_chat', 'home_family', 'messaging', 'automation', 'research'],
  },
  {
    id: 'claude:sonnet',
    provider: 'claude',
    modelName: 'sonnet',
    displayName: 'Claude Sonnet (Anthropic / CLI)',
    tier: 'frontier',
    enabled: true,
    useCli: true,
    contextWindow: 200000,
    costPer1kTokens: 0.003,
    strengths: ['architecture', 'coding', 'creative', 'mission_delegation'],
  },
  {
    id: 'claude:haiku',
    provider: 'claude',
    modelName: 'haiku',
    displayName: 'Claude Haiku (fast · CLI)',
    tier: 'fast',
    enabled: true,
    useCli: true,
    contextWindow: 200000,
    costPer1kTokens: 0.001,
    strengths: ['quick_chat', 'research', 'home_family', 'messaging'],
  },
  {
    id: 'codex:gpt',
    provider: 'codex',
    modelName: 'gpt-4.1',
    displayName: 'Codex / GPT-4.1 (OpenAI / CLI)',
    tier: 'coding',
    enabled: true,
    useCli: true,
    contextWindow: 128000,
    costPer1kTokens: 0.002,
    strengths: ['coding', 'automation', 'architecture'],
  },
  {
    id: 'gemini:pro',
    provider: 'gemini',
    modelName: 'gemini-2.5-pro',
    displayName: 'Gemini Pro (Antigravity / API)',
    tier: 'frontier',
    enabled: true,
    useCli: false,
    contextWindow: 1000000,
    costPer1kTokens: 0.00125,
    strengths: ['research', 'mission_delegation', 'architecture', 'creative'],
  },
  {
    id: 'gemini:flash',
    provider: 'gemini',
    modelName: 'gemini-2.5-flash',
    displayName: 'Gemini Flash (Fast)',
    tier: 'fast',
    enabled: true,
    useCli: false,
    contextWindow: 1000000,
    costPer1kTokens: 0.00015,
    strengths: ['quick_chat', 'messaging', 'home_family', 'automation'],
  },
  {
    // Free on OpenRouter (50 calls a day, 1000 once $10 of credit was ever bought). Picked in a Nov 2026
    // benchmark: best free model at answering from web results, ~5 s. Backups are sent along with it.
    id: 'openrouter:free',
    provider: 'openrouter',
    modelName: 'nvidia/nemotron-3.5-super-vl:free',
    displayName: 'OpenRouter Free (Nemotron)',
    tier: 'fast',
    enabled: true,
    contextWindow: 200000,
    costPer1kTokens: 0,
    strengths: ['quick_chat', 'research', 'home_family', 'messaging'],
  },
];

export const DEFAULT_ROUTING_RULES: RoutingRule[] = [
  {
    category: 'quick_chat',
    label: 'Quick Chat & Voice',
    primaryModelId: 'lmstudio:local',
    fallbackModelIds: ['ollama:local', 'claude:haiku', 'openrouter:free', 'gemini:flash', 'claude:sonnet'],
    allowCloud: true,
  },
  {
    category: 'coding',
    label: 'Code & Debugging',
    primaryModelId: 'codex:gpt',
    fallbackModelIds: ['claude:sonnet', 'ollama:qwen2.5-coder', 'gemini:pro'],
    allowCloud: true,
  },
  {
    category: 'architecture',
    label: 'Architecture & Deep Reasoning',
    primaryModelId: 'claude:sonnet',
    fallbackModelIds: ['gemini:pro', 'codex:gpt', 'ollama:qwen2.5-coder'],
    allowCloud: true,
  },
  {
    category: 'research',
    label: 'Research & Synthesis',
    primaryModelId: 'gemini:pro',
    fallbackModelIds: ['claude:haiku', 'openrouter:free', 'claude:sonnet', 'gemini:flash', 'lmstudio:local'],
    allowCloud: true,
  },
  {
    category: 'home_family',
    label: 'Calendar, Home & Family',
    primaryModelId: 'lmstudio:local',
    fallbackModelIds: ['ollama:local', 'claude:haiku', 'openrouter:free', 'gemini:flash', 'claude:sonnet'],
    allowCloud: true,
  },
  {
    category: 'messaging',
    label: 'Mail, Telegram & WhatsApp',
    primaryModelId: 'gemini:flash',
    fallbackModelIds: ['lmstudio:local', 'claude:haiku', 'openrouter:free', 'claude:sonnet', 'codex:gpt'],
    allowCloud: true,
  },
  {
    category: 'automation',
    label: 'Automations & Workflows',
    primaryModelId: 'codex:gpt',
    fallbackModelIds: ['ollama:qwen2.5-coder', 'gemini:flash', 'claude:sonnet'],
    allowCloud: true,
  },
  {
    category: 'creative',
    label: 'Writing & Creative',
    primaryModelId: 'claude:sonnet',
    fallbackModelIds: ['gemini:pro', 'lmstudio:local', 'codex:gpt'],
    allowCloud: true,
  },
  {
    category: 'mission_delegation',
    label: 'Multi-Agent Mission Delegation',
    primaryModelId: 'claude:sonnet',
    fallbackModelIds: ['gemini:pro', 'codex:gpt', 'ollama:qwen2.5-coder'],
    allowCloud: true,
  },
];


const DEFAULT_MEMORIES: MemoryItem[] = [];

const DEFAULT_AUTOMATIONS: AutomationRule[] = [
  {
    id: 'auto-1',
    name: 'Morning Executive Brief',
    description: 'Combines live weather, your calendar, tasks, and top headlines into a concise morning digest.',
    trigger: 'schedule',
    schedule: '0 8 * * *',
    connectorIds: ['weather', 'web_search'],
    promptTemplate: 'Generate my morning brief with weather, schedule, tasks, and key updates.',
    kind: 'morning_brief',
    preferredModelId: 'lmstudio:local',
    enabled: true,
  },
  {
    id: 'auto-2',
    name: 'Evening Wrap-Up',
    description: 'Reviews what happened today and prepares tomorrow’s schedule and reminders.',
    trigger: 'schedule',
    schedule: '0 21 * * *',
    connectorIds: ['weather'],
    promptTemplate: 'Summarize tomorrow’s weather, schedule, and any open tasks or reminders.',
    preferredModelId: 'lmstudio:local',
    enabled: false,
  },
];

const INITIAL_CONVERSATION: Conversation = {
  id: 'conv-welcome',
  title: 'Hollo Command Session',
  createdAt: Date.now(),
  updatedAt: Date.now(),
  messages: [
    {
      id: 'msg-welcome',
      role: 'assistant',
      content:
        'Welcome! Hollo is online with voice, local-first memory, a multi-model router (**Ollama, LM Studio, Claude, Codex, Gemini, OpenRouter**), and extensible plugins.\n\nAsk me anything, play music, set timers, search the web, or turn on plugins like **YouTube & X Feeds**, **Google Calendar & Gmail**, **Home Assistant**, or **MCP servers** in **Connections**.',
      timestamp: Date.now(),
    },
  ],
};

const INITIAL_MISSIONS: Mission[] = [];

export const STATE_SCHEMA_VERSION = 20;

export const DEFAULT_VOICE: VoiceSettings = {
  ttsEnabled: true,
  autoSpeakReplies: true,
  sttContinuous: false,
  voiceName: '',
  rate: 1.04,
  pitch: 1.0,
  ttsProvider: 'auto',
  voiceHe: 'he-IL-AvriNeural',
  voiceEn: 'en-GB-RyanNeural',
  // "Daniel" — a premade British male ElevenLabs voice
  elevenVoiceId: 'onwK4e9ZLuTAKqWW03F9',
  elevenModelId: 'eleven_v3',
  signatureWithEleven: true,
  sttLang: 'auto',
  vadEngine: 'silero',
  bargeIn: false,
};

export const DEFAULT_HOME: HomeLayout = {
  hero: 'compact',
  widgets: [
    { id: 'w-briefing', type: 'briefing', size: 'l', grid: { x: 0, y: 0, w: 12, h: 2 } },
    { id: 'w-foryou', type: 'foryou', size: 'm', grid: { x: 0, y: 0, w: 6, h: 6 } },
    { id: 'w-inbox', type: 'inbox', size: 'm', grid: { x: 6, y: 0, w: 6, h: 6 } },
    { id: 'w-weather', type: 'weather', size: 's', grid: { x: 0, y: 6, w: 4, h: 6 } },
    { id: 'w-memory', type: 'memory', size: 's', grid: { x: 4, y: 6, w: 4, h: 6 } },
    { id: 'w-quick', type: 'quick_actions', size: 's', grid: { x: 8, y: 6, w: 4, h: 6 } },
    { id: 'w-news', type: 'news', size: 's', grid: { x: 0, y: 12, w: 4, h: 6 } },
    { id: 'w-sports', type: 'sports', size: 's', grid: { x: 4, y: 12, w: 4, h: 6 } },
    { id: 'w-markets', type: 'markets', size: 's', grid: { x: 8, y: 12, w: 4, h: 6 } },
    { id: 'w-automations', type: 'automations', size: 's', grid: { x: 0, y: 18, w: 4, h: 5 } },
    { id: 'w-system', type: 'system', size: 's', grid: { x: 4, y: 18, w: 4, h: 5 } },
    { id: 'w-conversations', type: 'conversations', size: 's', grid: { x: 8, y: 18, w: 4, h: 5 } },
  ],
};

export const DEFAULT_PROFILE: UserProfile = {
  city: '',
  teams: [],
  newsEdition: 'he',
  interests: '',
};

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  font: 'studio',
  textScale: 1,
  density: 'comfortable',
  radius: 18,
  glass: 0.78,
  background: 'aurora',
  motion: 'full',
  glow: 0.6,
  mode: 'dark',
};

/** Where code usually lives: the first of the common folders that exists (Visual Studio's on Windows) */
function defaultProjectsFolder(): string {
  const home = os.homedir();
  const common = ['git', 'code', 'Code', 'Projects', 'Developer', 'src', 'repos', path.join('source', 'repos'), 'GitHub', path.join('Documents', 'GitHub')];
  for (const name of common) {
    const dir = path.join(home, name);
    if (fs.existsSync(dir)) return dir;
  }
  return path.join(home, 'Projects');
}

export const DEFAULT_BRAIN: BrainSettings = {
  folder: path.join(os.homedir(), 'Documents', 'Hollo Brain'),
  projectsFolder: defaultProjectsFolder(),
  autoLearn: true,
  interviewDone: [],
};

export const DEFAULT_PERSONA: PersonaSettings = {
  // New installs: the warm, conversational style (existing settings are kept as they are)
  style: 'companion',
  addressAsEn: '',
  addressAsHe: '',
  hebrewAddressForm: 'masculine',
  humor: 'light',
  replyLength: 'brief',
  greetOnLaunch: true,
  thinkingAcks: true,
};

/**
 * v2: the chat/voice routes pointed at `ollama:gemma4`, which is not installed in Ollama
 * (Gemma 4 lives in LM Studio). The old provider code then silently fell back to the first
 * Ollama model — a coding model. Re-point those routes at LM Studio's Gemma 4.
 */
function migrateState(state: HolloAppState): HolloAppState {
  const version = state.schemaVersion || 1;
  // The calendar/home task category was named after one source: same rules under a general name
  const renameCategory = (c: string) => (c.startsWith('home_') ? 'home_family' : c) as HolloAppState['routingRules'][number]['category'];
  state.routingRules = (state.routingRules || []).map((r) => ({ ...r, category: renameCategory(r.category) }));
  state.models = (state.models || []).map((m) => ({ ...m, strengths: (m.strengths || []).map(renameCategory) }));
  // Cards that extensions bring were core widget types before
  const renameWidget = (t: string) => (t === 'agenda' || t === 'agents' ? `ext:${t}` : t) as HomeWidget['type'];
  if (state.home?.widgets) state.home.widgets = state.home.widgets.map((w) => ({ ...w, type: renameWidget(w.type) }));
  if (version < 2) {
    const remap = (id: string) => (id === 'ollama:gemma4' ? 'lmstudio:gemma-4-12b' : id);
    state.routingRules = state.routingRules.map((r) => ({
      ...r,
      primaryModelId: remap(r.primaryModelId),
      fallbackModelIds: Array.from(new Set(r.fallbackModelIds.map(remap))),
    }));
    state.automations = state.automations.map((a) => ({
      ...a,
      preferredModelId: a.preferredModelId ? remap(a.preferredModelId) : a.preferredModelId,
    }));
    state.models = state.models.map((m) => {
      if (m.id === 'ollama:gemma4') return { ...m, enabled: false };
      if (m.id === 'ollama:qwen2.5-coder' && m.modelName === 'qwen2.5-coder:latest') {
        return { ...m, modelName: 'qwen2.5-coder:14b' };
      }
      return m;
    });
  }
  if (version < 3) {
    // v3: speech recognition gained bilingual auto-detection
    if (state.voice.sttLang === 'en-US') state.voice.sttLang = 'auto';
  }
  if (version < 4) {
    // v4: web search can render JavaScript pages (live scores) — on by default
    state.connectorConfigs.web_search = { renderJsPages: true, ...(state.connectorConfigs.web_search || {}) };
  }
  if (version < 5) {
    // v5: Claude Sonnet 4 was retired — use the CLI/API alias that always tracks the current Sonnet
    state.models = state.models.map((m) =>
      m.provider === 'claude' && /^claude-(sonnet|opus|haiku)-4/.test(m.modelName) ? { ...m, modelName: m.modelName.split('-')[1] } : m
    );
  }
  if (version < 6) {
    // v6: interests move into one profile; the team the dashboard showed becomes a profile team
    const sports = state.home?.widgets.find((w) => w.type === 'sports');
    if (sports?.config?.team && state.profile.teams.length === 0) {
      state.profile.teams = [{ name: sports.config.team, nameHe: sports.config.teamHe }];
      sports.config = {};
    }
    const weather = state.home?.widgets.find((w) => w.type === 'weather');
    const weatherCity = weather?.config?.city || String(state.connectorConfigs.weather?.defaultCity || '');
    if (weatherCity && !state.profile.city) state.profile.city = weatherCity;
    if (weather) weather.config = {};
    const news = state.home?.widgets.find((w) => w.type === 'news');
    if (news?.config) news.config = {};
  }
  if (version < 7) {
    // v7: the two notes that shipped with the app are starter notes, not things the user added
    const starters: Record<string, 'projects' | 'preferences'> = { 'Ecosystem Architecture': 'projects', 'Communication Style': 'preferences' };
    state.memories = state.memories.map((m) =>
      starters[m.title] && !m.source ? { ...m, category: m.category || starters[m.title], source: 'import' } : m
    );
  }
  if (version < 8) {
    // v8: Claude Haiku (fast, via the signed-in Claude CLI) backs up the local model for everyday questions
    const fastCats = new Set(['quick_chat', 'home_family', 'messaging', 'research']);
    state.routingRules = state.routingRules.map((r) => {
      if (!fastCats.has(r.category) || r.fallbackModelIds.includes('claude:haiku')) return r;
      const fb = [...r.fallbackModelIds];
      const firstCloud = fb.findIndex((id) => !id.startsWith('lmstudio:') && !id.startsWith('ollama:'));
      fb.splice(firstCloud < 0 ? fb.length : firstCloud, 0, 'claude:haiku');
      return { ...r, fallbackModelIds: fb };
    });
  }
  if (version < 9 && state.home && !state.home.widgets.some((w) => w.type === 'foryou')) {
    // v9: "For you today" suggestions join the dashboard, right under "Your day"
    state.home.widgets.splice(1, 0, { id: 'w-foryou', type: 'foryou', size: 'l', grid: { x: 0, y: 2, w: 12, h: 6 }, config: {} });
  }
  if (version < 10) {
    // v10: OpenRouter's free models back up Haiku for everyday questions (used only once a key is added)
    const fastCats = new Set(['quick_chat', 'home_family', 'messaging', 'research']);
    state.routingRules = state.routingRules.map((r) => {
      if (!fastCats.has(r.category) || r.fallbackModelIds.includes('openrouter:free')) return r;
      const fb = [...r.fallbackModelIds];
      const at = fb.indexOf('claude:haiku');
      fb.splice(at < 0 ? fb.length : at + 1, 0, 'openrouter:free');
      return { ...r, fallbackModelIds: fb };
    });
  }
  if (version < 11) {
    // v11: the free slot uses the benchmark winner, and Gemini Flash-Lite backs it up
    state.models = state.models.map((m) =>
      m.id === 'openrouter:free' && m.modelName === 'openrouter/free'
        ? { ...m, modelName: 'nvidia/nemotron-3.5-super-vl:free', displayName: 'OpenRouter Free (Nemotron)' }
        : m
    );
    state.routingRules = state.routingRules.map((r) => {
      const at = r.fallbackModelIds.indexOf('openrouter:free');
      if (at < 0 || r.fallbackModelIds.includes('openrouter:flash-lite')) return r;
      const fb = [...r.fallbackModelIds];
      fb.splice(at + 1, 0);
      return { ...r, fallbackModelIds: fb };
    });
  }
  if (version < 12) {
    // v12: OpenRouter is used for FREE models only — the paid OpenRouter slots go away
    const paid = new Set(['openrouter:flash-lite', 'openrouter:auto', 'openrouter:claude-sonnet', 'openrouter:deepseek-r1', 'openrouter:custom']);
    state.models = state.models.filter((m) => !paid.has(m.id));
    state.routingRules = state.routingRules.map((r) => ({
      ...r,
      primaryModelId: paid.has(r.primaryModelId) ? r.fallbackModelIds.find((id) => !paid.has(id)) || 'lmstudio:local' : r.primaryModelId,
      fallbackModelIds: r.fallbackModelIds.filter((id) => !paid.has(id)),
      ...(r.primaryProvider === 'openrouter' && r.primaryModelName && !isFreeOpenRouterModel(r.primaryModelName)
        ? { primaryProvider: undefined, primaryModelName: undefined }
        : {}),
    }));
    if (!isFreeOpenRouterModel(state.credentials.openrouterCustomModel || '')) state.credentials.openrouterCustomModel = '';
  }
  if (version < 13 && state.home && !state.home.widgets.some((w) => w.type === 'inbox')) {
    // v13: "Needs you" (replies you owe, group events, channel picks) joins the dashboard under "For you"
    const anchor = state.home.widgets.find((w) => w.type === 'foryou')?.grid;
    const y = anchor ? anchor.y + anchor.h : 0;
    const h = 5;
    state.home.widgets = state.home.widgets.map((w) => (w.grid && w.grid.y >= y ? { ...w, grid: { ...w.grid, y: w.grid.y + h } } : w));
    const at = state.home.widgets.findIndex((w) => w.type === 'foryou') + 1;
    state.home.widgets.splice(at, 0, { id: 'w-inbox', type: 'inbox', size: 'l', grid: { x: 0, y, w: 12, h }, config: {} });
  }
  // There is one look now: older installs that picked another one move onto it
  state.theme = 'studio';
  if (state.accent && state.accent.preset !== 'custom') state.accent = { ...state.accent, preset: 'default' };
  if (version < 15 && state.home && state.connectorEnabled?.feeds && !state.home.widgets.some((w) => w.type === 'feeds')) {
    // v15: surface the YouTube, X & Podcasts card automatically if the user already connected Feeds
    const bottom = state.home.widgets.reduce((m, w) => Math.max(m, (w.grid?.y || 0) + (w.grid?.h || 0)), 0);
    state.home.widgets.push({ id: 'w-feeds', type: 'feeds', size: 'm', grid: { x: 0, y: bottom, w: 8, h: 6 }, config: {} });
  }
  if (version < 16 && state.home && Array.isArray(state.home.widgets)) {
    // v16: pair For You + Needs You side by side (6+6), and place YouTube/X/Podcasts alongside Recent chats with zero orphan rows
    const idealW: Record<string, number> = { foryou: 6, inbox: 6, feeds: 8, news: 4 };
    const idealH: Record<string, number> = {
      briefing: 2, foryou: 6, inbox: 6, weather: 6, agenda: 6, news: 6, feeds: 6, sports: 6, markets: 6,
      quick_actions: 5, automations: 5, agents: 5, system: 5, conversations: 6, memory: 5, connections: 5, clock: 5,
    };
    const briefing = state.home.widgets.find((w) => w.type === 'briefing');
    const rest = state.home.widgets.filter((w) => w.type !== 'briefing');
    const fIdx = rest.findIndex((w) => w.type === 'feeds');
    const cIdx = rest.findIndex((w) => w.type === 'conversations');
    if (fIdx >= 0 && cIdx >= 0 && Math.abs(fIdx - cIdx) > 1) {
      const [feedsCard] = rest.splice(fIdx, 1);
      const nextCIdx = rest.findIndex((w) => w.type === 'conversations');
      rest.splice(nextCIdx, 0, feedsCard);
    }
    const rows: typeof rest[] = [];
    let cur: typeof rest = [];
    let rw = 0;
    for (const w of rest) {
      const gw = idealW[w.type] ?? (w.size === 'l' ? 12 : w.size === 'm' ? 6 : 4);
      if (rw + gw > 12 && cur.length > 0) {
        rows.push(cur);
        cur = [];
        rw = 0;
      }
      cur.push(w);
      rw += gw;
    }
    if (cur.length > 0) rows.push(cur);
    const packed: typeof rest = [];
    if (briefing) packed.push({ ...briefing, grid: { x: 0, y: 0, w: 12, h: 2 } });
    let y = 0;
    for (const row of rows) {
      const widths = row.map((w) => idealW[w.type] ?? (w.size === 'l' ? 12 : w.size === 'm' ? 6 : 4));
      let total = widths.reduce((a, b) => a + b, 0);
      let i = 0;
      while (total < 12) {
        widths[i % widths.length] += 1;
        total += 1;
        i += 1;
      }
      const rowH = Math.max(...row.map((w) => idealH[w.type] || 5));
      let x = 0;
      row.forEach((w, idx) => {
        packed.push({ ...w, grid: { x, y, w: widths[idx], h: rowH } });
        x += widths[idx];
      });
      y += rowH;
    }
    state.home.widgets = packed;
  }
  if (version < 17 && state.privacy && state.inbox && Array.isArray(state.inbox.items)) {
    // v17: reply reminders only for people you chose. An app you explicitly set to Everyone stays
    // so; every other app is Only chosen, and reminders about people you didn't choose are dropped.
    state.inbox.items = pruneUnchosenNudges(state.inbox.items, { ...state.privacy, importantChats: state.privacy.importantChats || [] });
  }
  if (version < 18 && state.assistantName === 'Orion') {
    // v18: installs from before the rename kept "Orion"; the assistant is called Hollo now.
    // A name the user chose themselves (anything but the old default) stays.
    state.assistantName = 'Hollo';
  }
  if (version < 20) {
    // v20: chat, voice and home use "the best local model on this computer" (LM Studio, then
    // Ollama) instead of a model named in the code: Gemma 4 12B until v18, gpt-oss 20B in v19.
    // A route the user pointed at another model stays as it is.
    for (const id of ['lmstudio:local', 'ollama:local']) {
      const def = DEFAULT_MODELS.find((m) => m.id === id);
      if (!def) continue;
      const had = state.models.find((m) => m.id === id);
      state.models = had
        ? state.models.map((m) => (m.id === id && m.modelName === 'local-model' ? { ...m, displayName: def.displayName, strengths: def.strengths } : m))
        : [...state.models, { ...def }];
    }
    const named = new Set(['lmstudio:gemma-4-12b', 'lmstudio:gpt-oss-20b', 'lmstudio:local']);
    state.routingRules = state.routingRules.map((r) =>
      (r.category === 'quick_chat' || r.category === 'home_family') && named.has(r.primaryModelId)
        ? { ...r, primaryModelId: 'lmstudio:local', fallbackModelIds: ['ollama:local', ...r.fallbackModelIds.filter((id) => !named.has(id) && id !== 'ollama:local')] }
        : r
    );
  }
  // Watches, Reminders, Helpers, Spaces, Activity, Memory, Files and Computer care are part of Hollo (core): always on, never a switch in Connections
  for (const id of ['watches', 'reminders', 'calendar', 'helpers', 'spaces', 'activity', 'memory', 'files', 'computer']) state.connectorEnabled[id] = true;
  // Its plugin turns it on and off
  state.connectorEnabled.chat_files ??= true;
  state.schemaVersion = STATE_SCHEMA_VERSION;
  return state;
}

export const DEFAULT_PRIVACY: PrivacySettings = {
  whatsappEnabled: false,
  telegramEnabled: false,
  pickChannels: [],
  pickInterests: '',
  replyNudgeHours: 3,
  importantChats: [],
  watchedGroups: [],
  notify: true,
  quietFrom: '22:30',
  quietTo: '07:30',
};

function createDefaultState(): HolloAppState {
  return {
    userName: '',
    theme: 'studio',
    accent: {
      preset: 'default',
      primaryColor: '#4fd1a5',
      secondaryColor: '#f2c078',
    },
    routingPolicy: 'balanced',
    modelRoutingMode: 'auto',
    models: DEFAULT_MODELS,
    routingRules: DEFAULT_ROUTING_RULES,
    credentials: {
      ollamaUrl: 'http://127.0.0.1:11434',
      lmstudioUrl: 'http://127.0.0.1:1234',
      openrouterApiKey: process.env.OPENROUTER_API_KEY || '',
      openrouterCustomModel: '',
      anthropicApiKey: process.env.ANTHROPIC_API_KEY || '',
      claudeCliPath: 'claude',
      preferClaudeCli: true,
      openaiApiKey: process.env.OPENAI_API_KEY || '',
      codexCliPath: 'codex',
      preferCodexCli: false,
      geminiApiKey: process.env.GEMINI_API_KEY || '',
      antigravityCliPath: 'agy',
      preferAntigravityCli: false,
      azureSpeechKey: process.env.AZURE_SPEECH_KEY || '',
      azureSpeechRegion: process.env.AZURE_SPEECH_REGION || '',
      azureSpeechResource: '',
      azureSpeechResourceGroup: '',
      elevenLabsApiKey: process.env.ELEVENLABS_API_KEY || '',
    },
    voice: DEFAULT_VOICE,
    persona: DEFAULT_PERSONA,
    home: DEFAULT_HOME,
    profile: DEFAULT_PROFILE,
    appearance: DEFAULT_APPEARANCE,
    brain: DEFAULT_BRAIN,
    remote: { enabled: false, port: 4321, openAtLogin: false },
    privacy: DEFAULT_PRIVACY,
    inbox: { whatsapp: { status: 'off', detail: '', checkedAt: 0 }, telegram: { status: 'off', detail: '', checkedAt: 0 }, chats: [], items: [], groupCursor: {} },
    packages: [],
    watches: [],
    reminders: [],
    schemaVersion: STATE_SCHEMA_VERSION,
    conversations: [INITIAL_CONVERSATION],
    activeConversationId: INITIAL_CONVERSATION.id,
    hostPlatform: process.platform,
    hostAppName: hostAppName(),
    missions: INITIAL_MISSIONS,
    memories: DEFAULT_MEMORIES,
    automations: DEFAULT_AUTOMATIONS,
    connectorConfigs: {
      web_search: { maxResults: 5, renderJsPages: true },
      weather: { defaultCity: '', units: 'celsius' },
      mac_system: { allowAppleScript: true },
      music: { defaultService: 'youtube_music' },
      feeds: { youtubeChannels: '', rssFeeds: '', useSignedInYouTube: false, useSignedInX: false, xFeedUrl: 'https://x.com/home' },
      google_workspace: { calendarIcsUrl: '', clientId: '', clientSecret: '', refreshToken: '' },
      home_assistant: { baseUrl: '', apiKey: '' },
      telegram: { botToken: '', defaultChatId: '' },
      email: { smtpHost: '', smtpPort: 587, smtpUser: '', smtpPass: '', fromAddress: '', imapHost: '' },
      whatsapp: { mode: 'webhook', apiUrl: '', apiToken: '', phoneNumberId: '', defaultRecipient: '' },
      ...Object.fromEntries(extensionConnectorDefaults().map(([id, d]) => [id, d.config])),
    },
    connectorEnabled: {
      web_search: true,
      weather: true,
      mac_system: true,
      watches: true,
      reminders: true,
      activity: true,
      memory: true,
      files: true,
      computer: true,
      // Helpers are part of Hollo (like Watches): on unless you turn them off
      helpers: true,
      spaces: true,
      projects: true,
      meetings: true,
      // The Chat files plugin decides (it starts in the store, not installed)
      chat_files: true,
      music: true,
      feeds: false,
      google_workspace: false,
      home_assistant: false,
      telegram: false,
      email: false,
      whatsapp: false,
      ...Object.fromEntries(extensionConnectorDefaults().map(([id, d]) => [id, d.enabled])),
    },
    mcpServers: [
      {
        id: 'mcp-filesystem-example',
        name: 'Local Filesystem MCP (Template)',
        transport: 'stdio',
        command: 'npx',
        args: ['-y', '@modelcontextprotocol/server-filesystem', path.join(os.homedir(), 'Documents')],
        enabled: false,
        status: 'disconnected',
        tools: [],
      },
    ],
    customConnectors: [],
    // Extensions keep their own data in the saved state (see electron/extensions.ts)
    ...extensionStateDefaults(),
  };
}

// ---------- Secrets: API keys, tokens and passwords are encrypted with the macOS Keychain ----------

/** Keys, tokens, passwords and pairing codes: sealed with the system keychain, never written in the clear on Mac or Windows */
const SECRET_FIELD = /(key|token|pass|secret|paircode)$/i;
type SecretMap = Record<string, string>;
const serializeSecrets = (secrets: SecretMap) => JSON.stringify(secrets, Object.keys(secrets).sort());

function canEncrypt(): boolean {
  try {
    return app.isReady() && safeStorage.isEncryptionAvailable();
  } catch {
    return false;
  }
}

/** Copy of the state with secrets removed, plus the secrets keyed by their path. */
function splitSecrets(state: HolloAppState): { clean: HolloAppState; secrets: SecretMap } {
  const clean = JSON.parse(JSON.stringify(state)) as HolloAppState;
  const secrets: SecretMap = {};
  const creds = clean.credentials as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(creds)) {
    if (SECRET_FIELD.test(k) && typeof v === 'string' && v) {
      secrets[`credentials.${k}`] = v;
      creds[k] = '';
    }
  }
  for (const [connectorId, cfg] of Object.entries(clean.connectorConfigs || {})) {
    for (const [k, v] of Object.entries(cfg || {})) {
      if (SECRET_FIELD.test(k) && typeof v === 'string' && v) {
        secrets[`connectorConfigs.${connectorId}.${k}`] = v;
        cfg[k] = '';
      }
    }
  }
  // MCP servers' environment variables and headers are where their API keys live: all of them are
  // treated as secrets (key names stay readable, values are encrypted)
  for (const srv of clean.mcpServers || []) {
    for (const field of ['env', 'headers'] as const) {
      for (const [k, v] of Object.entries(srv[field] || {})) {
        if (typeof v === 'string' && v) {
          secrets[`mcpServers\u0000${srv.id}\u0000${field}\u0000${k}`] = v;
          (srv[field] as Record<string, string>)[k] = '';
        }
      }
    }
  }
  return { clean, secrets };
}

function applySecrets(state: HolloAppState, secrets: SecretMap): void {
  for (const [p, value] of Object.entries(secrets)) {
    const parts = p.split('.');
    if (parts[0] === 'credentials' && parts.length === 2) {
      (state.credentials as unknown as Record<string, unknown>)[parts[1]] = value;
    } else if (p.startsWith('mcpServers\u0000')) {
      const [, id, field, key] = p.split('\u0000');
      const srv = (state.mcpServers || []).find((x) => x.id === id);
      if (srv && (field === 'env' || field === 'headers')) srv[field] = { ...(srv[field] || {}), [key]: value };
    } else if (parts[0] === 'connectorConfigs' && parts.length === 3) {
      state.connectorConfigs[parts[1]] = { ...(state.connectorConfigs[parts[1]] || {}), [parts[2]]: value };
    }
  }
}

export function normalizeAssistantName(name: unknown): string {
  const clean = String(name ?? '').replace(/\s+/g, ' ').trim();
  return Array.from(clean).slice(0, 24).join('').trim() || 'Hollo';
}

class HolloStore {
  /** Encrypted keys we could not open yet (Keychain unavailable) — preserved as-is, never dropped. */
  private lockedSecrets: string | null = null;
  private sealedSecrets: { serialized: string; encrypted: string } | null = null;
  private state: HolloAppState;
  private filePath: string;

  constructor() {
    const dir = app.getPath('userData');
    this.filePath = path.join(dir, 'orion-state.json');
    this.state = this.load();
    // On a Mac the keys are opened in the background: macOS may ask you to allow Keychain access
    // (after every update of an app that is not signed with a fixed identity), and asking while
    // the app starts would hold it with no window until you answer.
    if (this.lockedSecrets) this.unlocking = this.unlockKeys(this.lockedSecrets);
  }

  private unlocking: Promise<void> = Promise.resolve();
  /** Wait (at most `ms`) for the saved keys to open, so a normal start has them from the first moment. */
  public keysOpened(ms: number): Promise<void> {
    return Promise.race([this.unlocking.catch(() => undefined), new Promise<void>((r) => setTimeout(r, ms))]);
  }

  /** True while saved encrypted secrets are still waiting for macOS Keychain to unlock them. */
  public hasLockedSecrets(): boolean {
    return Boolean(this.lockedSecrets);
  }

  private async unlockKeys(sealed: string): Promise<void> {
    if (process.platform === 'darwin') {
      try {
        await app.whenReady();
        const { result } = await safeStorage.decryptStringAsync(Buffer.from(sealed, 'base64'));
        if (this.lockedSecrets !== sealed) return;
        const secrets = JSON.parse(result) as SecretMap;
        applySecrets(this.state, secrets);
        this.lockedSecrets = null;
        this.sealedSecrets = { serialized: serializeSecrets(secrets), encrypted: sealed };
        // Keys typed while they were still locked are sealed now with the rest
        this.save();
        console.log('[HolloStore] Opened the saved keys.');
        keysUnlockedListener?.();
        return;
      } catch (err) {
        console.warn('[HolloStore] Could not open the saved keys with this app\'s Keychain item:', err);
      }
    }
    await this.unlockLegacyKeys(sealed);
  }

  private async unlockLegacyKeys(sealed: string): Promise<void> {
    const text = await decryptWithLegacyKeychain(sealed);
    if (!text || this.lockedSecrets !== sealed) return;
    applySecrets(this.state, JSON.parse(text) as SecretMap);
    // Seal them again with this app's own key. If this app can't encrypt right now, the file keeps
    // the old sealed copy (never written in the clear) and the keys still work for this session.
    if (process.platform === 'darwin') {
      // Until the new seal is ready the file keeps the old sealed copy
      try {
        const secrets = JSON.parse(text) as SecretMap;
        const serialized = serializeSecrets(secrets);
        const encrypted = (await safeStorage.encryptStringAsync(serialized)).toString('base64');
        if (this.lockedSecrets === sealed) {
          this.lockedSecrets = null;
          this.sealedSecrets = { serialized, encrypted };
          this.save();
        }
      } catch (err) {
        console.warn('[HolloStore] Could not seal the old keys again:', err);
      }
    } else if (canEncrypt()) {
      this.lockedSecrets = null;
      this.sealedSecrets = null;
      this.save();
    }
    console.log('[HolloStore] Opened the keys saved before the rename and sealed them again.');
    keysUnlockedListener?.();
  }

  private load(): HolloAppState {
    const defaults = createDefaultState();
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<HolloAppState> & { _secrets?: string };
        if (parsed._secrets && process.platform === 'darwin') {
          // Opened in the background (see the constructor), so a Keychain prompt can't hold the start
          this.lockedSecrets = parsed._secrets;
          delete parsed._secrets;
        } else if (parsed._secrets) {
          try {
            const secrets = JSON.parse(safeStorage.decryptString(Buffer.from(parsed._secrets, 'base64'))) as SecretMap;
            applySecrets(parsed as HolloAppState, secrets);
            this.sealedSecrets = { serialized: serializeSecrets(secrets), encrypted: parsed._secrets };
          } catch (err) {
            console.error('[HolloStore] Could not decrypt saved keys (Keychain) — keeping them untouched:', err);
            this.lockedSecrets = parsed._secrets;
          }
          delete parsed._secrets;
        }
        const existingModels = parsed.models && parsed.models.length > 0 ? parsed.models : defaults.models;
        // Merge in newly introduced default models (e.g. OpenRouter) for upgraded configs
        const mergedModels = [...existingModels];
        for (const defModel of defaults.models) {
          if (!mergedModels.some((m) => m.id === defModel.id)) {
            mergedModels.push(defModel);
          }
        }
        return migrateState({
          ...defaults,
          ...parsed,
          persona: { ...defaults.persona, ...(parsed.persona || {}) },
          home: parsed.home && Array.isArray(parsed.home.widgets) ? parsed.home : defaults.home,
          profile: { ...defaults.profile, ...(parsed.profile || {}) },
          appearance: { ...defaults.appearance, ...(parsed.appearance || {}) },
          brain: { ...defaults.brain, ...(parsed.brain || {}) },
          remote: { ...defaults.remote, ...(parsed.remote || {}) },
          privacy: { ...defaults.privacy, ...(parsed.privacy || {}) },
          inbox: { ...defaults.inbox, ...(parsed.inbox || {}) },
          packages: Array.isArray(parsed.packages) ? parsed.packages : [],
          watches: Array.isArray(parsed.watches) ? parsed.watches : [],
          reminders: Array.isArray(parsed.reminders) ? parsed.reminders : [],
          actionLog: Array.isArray(parsed.actionLog) ? parsed.actionLog : [],
          schemaVersion: parsed.schemaVersion || 1,
          accent: { ...defaults.accent, ...(parsed.accent || {}) },
          credentials: { ...defaults.credentials, ...(parsed.credentials || {}) },
          voice: { ...defaults.voice, ...(parsed.voice || {}) },
          connectorConfigs: { ...defaults.connectorConfigs, ...(parsed.connectorConfigs || {}) },
          connectorEnabled: { ...defaults.connectorEnabled, ...(parsed.connectorEnabled || {}) },
          ...Object.fromEntries(Object.entries(extensionStateDefaults()).map(([key, value]) => {
            const saved = (parsed as unknown as Record<string, unknown>)[key];
            const both = value && typeof value === 'object' && !Array.isArray(value) && saved && typeof saved === 'object';
            return [key, both ? { ...(value as object), ...(saved as object) } : saved ?? value];
          })),
          models: mergedModels,
          modelRoutingMode: isModelRoutingMode(parsed.modelRoutingMode) ? parsed.modelRoutingMode :
            parsed.routingPolicy === 'privacy_strict' ? 'local_only' : defaults.modelRoutingMode,
          routingPolicy: parsed.routingPolicy === 'privacy_strict' ? 'balanced' : parsed.routingPolicy ?? defaults.routingPolicy,
          routingRules:
            parsed.routingRules && parsed.routingRules.length > 0
              ? parsed.routingRules
              : defaults.routingRules,
          hostPlatform: process.platform,
          hostAppName: hostAppName(),
          assistantName: parsed.assistantName || 'Hollo',
        });
      }
    } catch (err) {
      console.error('[HolloStore] Failed to load state, using defaults:', err);
    }
    return defaults;
  }

  public getState(): HolloAppState {
    return this.state;
  }

  public updateState(updater: (draft: HolloAppState) => HolloAppState | void): HolloAppState {
    const result = updater(this.state);
    if (result) {
      this.state = result;
    }
    this.save();
    return this.state;
  }

  /** What the user calls the assistant: trimmed, at most 24 characters, "Hollo" when empty. */
  public setAssistantName(name: string): HolloAppState {
    return this.updateState((d) => {
      d.assistantName = normalizeAssistantName(name);
    });
  }

  /** First-run setup finished — the app stops showing the setup flow. */
  public completeSetup(): HolloAppState {
    return this.updateState((d) => {
      d.setupCompletedAt = Date.now();
    });
  }

  private sealing: string | null = null;
  /** Mac: seal changed keys in the background (Keychain may ask first), then save again. */
  private sealLater(serialized: string): void {
    if (this.sealing === serialized) return;
    this.sealing = serialized;
    void (async () => {
      try {
        await app.whenReady();
        const encrypted = (await safeStorage.encryptStringAsync(serialized)).toString('base64');
        if (this.sealing !== serialized) return;
        this.sealedSecrets = { serialized, encrypted };
        this.sealing = null;
        this.save();
      } catch (err) {
        if (this.sealing === serialized) this.sealing = null;
        console.error('[HolloStore] Could not seal the keys with Keychain:', err);
      }
    })();
  }

  public save(): void {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      let payload: unknown = this.state;
      const { clean, secrets } = splitSecrets(this.state);
      if (this.lockedSecrets) {
        // A failed unlock is retried on the next launch, when the user can unlock Keychain first.
        payload = { ...clean, _secrets: this.lockedSecrets };
      } else if (Object.keys(secrets).length === 0) {
        this.sealedSecrets = null;
        payload = clean;
      } else {
        const serialized = serializeSecrets(secrets);
        if (serialized !== this.sealedSecrets?.serialized) {
          if (process.platform === 'darwin') this.sealLater(serialized);
          else if (canEncrypt()) this.sealedSecrets = { serialized, encrypted: safeStorage.encryptString(serialized).toString('base64') };
        }
        // Most saves only update settings or caches. Keep the encrypted keys without touching Keychain again.
        if (this.sealedSecrets) payload = { ...clean, _secrets: this.sealedSecrets.encrypted };
        // Mac, first keys still being sealed: never write them in the clear meanwhile
        else if (this.sealing) payload = clean;
      }
      const tmp = `${this.filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), { encoding: 'utf-8', mode: 0o600 });
      fs.renameSync(tmp, this.filePath); // atomic: a crash mid-write can't corrupt the state file
    } catch (err) {
      console.error('[HolloStore] Failed to persist state:', err);
    }
  }
}

/**
 * Keys saved by the app when it was still called Orion are sealed with the Keychain item
 * "Orion Safe Storage"; after the rename Electron looks for "Hollo Safe Storage", so they can't be
 * opened and every saved key (models, connections…) looks missing. Open them once with the old item
 * (macOS asks you to allow it) the way Chromium seals them: "v10" + AES-128-CBC, key from PBKDF2.
 */
async function decryptWithLegacyKeychain(sealed: string): Promise<string | null> {
  if (process.platform !== 'darwin') return null;
  const buf = Buffer.from(sealed, 'base64');
  if (buf.subarray(0, 3).toString() !== 'v10') return null;
  // Electron names the item after the app's name at the time: the package name first (what this app
  // was really called before the rename), then plain Electron (dev runs), then "Orion"
  const items: Array<[service: string, account: string]> = [
    ['orion-personal-assistant Safe Storage', 'orion-personal-assistant Key'],
    ['Electron Safe Storage', 'Electron Key'],
    ['Orion Safe Storage', 'Orion Key'],
    ['Orion Safe Storage', 'Orion'],
  ];
  for (const [service, account] of items) {
    try {
      const { stdout } = await execFileAsync('/usr/bin/security', ['find-generic-password', '-w', '-s', service, '-a', account],
        { encoding: 'utf8', timeout: 10 * 60_000 });
      const password = stdout.trim();
      if (!password) continue;
      const key = crypto.pbkdf2Sync(password, 'saltysalt', 1003, 16, 'sha1');
      const decipher = crypto.createDecipheriv('aes-128-cbc', key, Buffer.alloc(16, ' '));
      const text = Buffer.concat([decipher.update(buf.subarray(3)), decipher.final()]).toString('utf8');
      JSON.parse(text);
      return text;
    } catch {
      /* not this one */
    }
  }
  return null;
}

const execFileAsync = promisify(execFile);
let keysUnlockedListener: (() => void) | null = null;
/** Called when keys saved before the rename have been opened (to refresh the windows). */
export function onKeysUnlocked(listener: () => void): void {
  keysUnlockedListener = listener;
}

let singleton: HolloStore | null = null;
export function getStore(): HolloStore {
  if (!singleton) {
    singleton = new HolloStore();
  }
  return singleton;
}
