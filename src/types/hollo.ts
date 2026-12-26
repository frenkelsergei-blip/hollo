import type { ProjectJobRequest } from '../../electron/types';
export type { ProjectJobRequest };

/** The app's look: warm paper by day, deep ink at night (the companion's Ember / Lantern palettes sit on top). */
export type HolloTheme = 'studio';

export type AccentPreset = 'default' | 'custom';

export interface ThemeAccentConfig {
  preset: AccentPreset;
  primaryColor: string;
  secondaryColor: string;
}

export type ProviderId = 'ollama' | 'lmstudio' | 'openrouter' | 'claude' | 'codex' | 'gemini';

export type ReasoningEffort = 'low' | 'medium' | 'high';

export type ModelRoutingMode = 'auto' | 'local_only' | 'cloud_only';

export type RoutingPolicy =
  | 'balanced'
  | 'local_first'
  | 'frontier_max'
  | 'privacy_strict'
  | 'cost_saver';

export type TaskCategory =
  | 'quick_chat'
  | 'coding'
  | 'architecture'
  | 'research'
  | 'home_family'
  | 'messaging'
  | 'automation'
  | 'creative'
  | 'mission_delegation';

export type OrbStatus = 'idle' | 'listening' | 'thinking' | 'speaking' | 'delegating' | 'working' | 'sleeping';

export type { HelpAction, HelpTurn } from '../../electron/engine/helpCenter';
import type { HelpAction, HelpTurn } from '../../electron/engine/helpCenter';
import type { PartsCatalog, PrintLayer, UserCharacter, WardrobeItem } from '../../electron/engine/characterData';
import type { CharacterLibrary } from '../../electron/engine/characters';
export type { PartsCatalog, PrintLayer, UserCharacter, WardrobeItem, CharacterLibrary };
import type { DndState } from '../../electron/engine/dnd';
import type { MailInboxState } from '../../electron/engine/mailTriage';
import type { WorkshopResults } from '../../electron/engine/pluginWorkshop';
import type { UsageRange, UsageReport } from '../../electron/engine/usageStats';

export type NavView =
  | 'home'
  /** The Hollo calendar: your events, connected calendars, apps and holidays */
  | 'calendar'
  /** Apps you made for yourself (records, trackers, your own screens) */
  | 'spaces'
  /** "Needs you": the private inbox as its own screen */
  | 'needs'
  | 'dashboard'
  | 'discover'
  | 'profile'
  | 'brain'
  | 'brain_settings'
  | 'conversations'
  | 'projects'
  /** The Meetings plugin: recordings, transcripts and notes */
  | 'meetings'
  | 'router'
  | 'connections'
  | 'automations'
  /** Background watches ("tell me when…") */
  | 'watches'
  /** Helpers: named sub-assistants that report to Hollo */
  | 'helpers'
  /** Every plugin screen as an icon grid, to open or pin to the panel's tabs */
  | 'plugins'
  | 'knowledge'
  | 'system'
  /** Settings → Messages (WhatsApp & Telegram) */
  | 'messages_settings'
  /** Usage: calls, tokens and cost of every model, by day / week / month */
  | 'usage'
  /** Computer care: disk space, cleanup, installed apps (This Mac / This PC) */
  | 'computer'
  /** The Chat files plugin: photos and documents from WhatsApp and Telegram to keep or skip */
  | 'chatfiles'
  /** Help: what Hollo can do, every plugin and how to connect it, and the helper */
  | 'help'
  /** A Settings section opened from Help ("settings:plugins") */
  | `settings:${string}`
  /** A screen an extension adds (see src/extensions.ts) */
  | `ext:${string}`
  /** The screen of a plugin you added (its manifest "screen") */
  | `plugin:${string}`;

export interface ModelConfig {
  id: string;
  provider: ProviderId;
  modelName: string;
  displayName: string;
  tier: 'local' | 'fast' | 'frontier' | 'coding';
  enabled: boolean;
  useCli?: boolean;
  contextWindow: number;
  costPer1kTokens: number;
  strengths: TaskCategory[];
}

export interface ProviderCredentials {
  ollamaUrl: string;
  lmstudioUrl: string;
  openrouterApiKey: string;
  openrouterCustomModel: string;
  anthropicApiKey: string;
  claudeCliPath: string;
  preferClaudeCli: boolean;
  openaiApiKey: string;
  codexCliPath: string;
  preferCodexCli: boolean;
  geminiApiKey: string;
  antigravityCliPath: string;
  preferAntigravityCli: boolean;
  azureSpeechKey: string;
  azureSpeechRegion: string;
  /** Name of the Azure Speech resource; Hollo can fetch its key via the Azure CLI. */
  azureSpeechResource: string;
  azureSpeechResourceGroup: string;
  elevenLabsApiKey: string;
  /** Optional key for a local ElevenLabs-compatible server (VoiceStudio) */
  voiceStudioApiKey?: string;
  /** Remote (phone) access: pairing PIN and cookie-signing key. Kept encrypted. */
  remotePinSecret?: string;
  remoteSecret?: string;
}

export interface RoutingRule {
  category: TaskCategory;
  label: string;
  primaryModelId: string;
  primaryProvider?: ProviderId;
  primaryModelName?: string;
  reasoningEffort?: ReasoningEffort;
  fallbackModelIds: string[];
  allowCloud: boolean;
}

export interface PrivacyScanResult {
  hasSensitiveData: boolean;
  reasons: string[];
  forceLocal: boolean;
}

export interface TaskClassification {
  category: TaskCategory;
  complexity: 'low' | 'medium' | 'high';
  estimatedTokens: number;
  shouldDelegate: boolean;
  suggestedConnectors: string[];
  confidence: number;
  signals: string[];
}

export interface RoutingDecision {
  selectedModel: ModelConfig | null;
  candidateChain: string[];
  fallbacksAttempted: Array<{ modelId: string; error: string }>;
  policy: RoutingPolicy;
  reasoningEffort?: ReasoningEffort;
  classification: TaskClassification;
  privacy: PrivacyScanResult;
  reason: string;
  manualOverride?: boolean;
  latencyMs?: number;
  /** A local answer looked weak, so a stronger model answered instead */
  escalatedFrom?: { modelId: string; reason: string };
}

export interface ProviderHealth {
  provider: ProviderId;
  status: 'online' | 'degraded' | 'offline' | 'unconfigured';
  latencyMs?: number;
  discoveredModels: string[];
  remoteModels?: string[];
  detail: string;
  mode: 'api' | 'cli' | 'local';
}

export interface EnglishPracticeReview {
  recap: string;
  focus: string;
  corrections: Array<{ original: string; improved: string; tip: string }>;
  vocabulary: Array<{ word: string; meaning: string }>;
}

export interface EnglishPracticeSession {
  id: string;
  conversationId: string;
  topic: string;
  private?: boolean;
  startedAt: number;
  endedAt?: number;
  turns: number;
  spokenTurns: number;
  review?: EnglishPracticeReview;
}

export interface EnglishTracker {
  notes: string;
  sessions: EnglishPracticeSession[];
}

/** A picture attached in the chat: scaled to ~1600 px (base64, no data: prefix) plus a small preview data URL */
export interface ChatImagePayload {
  mime: string;
  data: string;
  thumb?: string;
}

/** A file attached in the chat (PDF, Excel, Word, CSV, text), read into text on the computer */
export interface ChatFilePayload {
  name: string;
  mime: string;
  data: string;
}

export interface ChatMessage {
  englishPractice?: { sessionId: string; kind: 'turn' | 'saved' | 'unavailable' };
  automationDraft?: { kind: 'x'; handle?: string; timing?: { schedule?: string } } | { kind: 'routine'; prompt: string };
  id: string;
  role: 'user' | 'assistant' | 'system';
  /** The story (Chats) this message belongs to, when you continued one; otherwise found from its topic */
  threadId?: string;
  /** You pressed stop before the answer came */
  stopped?: boolean;
  /** Tidied away as noise (a stopped message nobody answered, a "test", a double send): hidden, deleted after 30 days */
  noise?: { at: number; why: NoiseReason };
  /** You chose Undo on a tidied message: never tidy it again */
  keep?: boolean;
  /** "Back to an earlier chat": a card in the chat (not sent to the model) when you continue a story */
  resume?: { threadId: string; title: string; summary?: string; chips: string[]; lastAt?: number };
  content: string;
  timestamp: number;
  /** A short topic label Hollo gives a question (1–3 words), so one long conversation can be browsed by topic */
  topic?: string;
  routing?: RoutingDecision;
  missionId?: string;
  /** A coding job this message follows live */
  codingJob?: CodingJob;
  /** Hollo asked which project a coding request is for; the next answer picks it */
  codingDraft?: { task: string; tool?: string };
  /** Actions that need the user's OK before they run (sending messages, external writes) */
  pendingActions?: PendingAction[];
  /** A reminder this message set or delivers (shown as a small card) */
  reminder?: { id: string; text: string; at: number; eventAt?: number; repeat?: ReminderRepeat; status: 'set' | 'due' };
  /** A helper's report that Hollo passes on (shown as a card with the helper's character) */
  helperReport?: HelperReport & { helperId: string; name: string; role: string; look?: string; lookParts?: CompanionLook; status?: 'reported' | 'checked' };
  /** Web pages the answer was based on, numbered like the [n] citations in the text */
  sources?: Array<{ title: string; url: string }>;
  /** Pictures you attached (a small preview here; the full picture is kept on this computer by id) */
  images?: Array<{ id: string; thumb: string }>;
  /** This answer looked at pictures: which model, and whether it ran on this computer */
  vision?: { label: string; local: boolean; imageIds: string[]; fileIds?: string[] };
  /** Files you attached (PDF, Excel, Word, CSV, text); the text read from them is kept on this computer by id */
  files?: Array<{ id: string; name: string; kind: string; error?: string }>;
  toolTrace?: Array<{
    connectorId: string;
    action: string;
    status: 'ok' | 'error';
    summary: string;
  }>;
}

/** One line of what a coding job did ("Edit src/App.tsx", "Run npm test", a sentence it wrote) */
export interface CodingJobStep {
  at: number;
  kind: 'tool' | 'text' | 'info' | 'error';
  text: string;
}

/** A coding agent (Claude Code, Codex, Antigravity, or Codex on a local model) working on a project */
export interface CodingJob {
  id: string;
  tool: 'claude' | 'codex' | 'antigravity' | 'local';
  /** The project's name */
  project: string;
  projectPath: string;
  /** Where it works: its own git worktree, or the project folder when it is not a git repository */
  workdir: string;
  /** The new branch the work goes on */
  branch?: string;
  baseCommit?: string;
  task: string;
  status: 'starting' | 'running' | 'done' | 'error' | 'stopped';
  startedAt: number;
  updatedAt: number;
  endedAt?: number;
  /** The agent's own conversation id, to continue it */
  sessionId?: string;
  model?: string;
  reasoningEffort?: ReasoningEffort;
  steps: CodingJobStep[];
  /** The agent's closing message */
  summary?: string;
  /** "3 files changed, 40 insertions(+)…" and the files */
  changes?: string;
  costUsd?: number;
  turns: number;
  conversationId?: string;
  messageId?: string;
  /** A helper gave it this job: it reports in the helper's name when the job ends */
  helperId?: string;
}

/** One project in the Projects plugin */
export interface ProjectInfo {
  id: string;
  name: string;
  folder: string;
  /** Empty for a repository that is only on GitHub */
  path: string;
  summary?: string;
  isGit: boolean;
  branch?: string;
  changedFiles: number;
  localChanges?: string[];
  ahead: number;
  behind: number;
  lastCommitAt?: number;
  lastCommit?: string;
  remote?: string;
  github?: { fullName: string; url: string; private: boolean; openIssues: number; pushedAt?: string };
  jobs: Array<{ id: string; tool: CodingJob['tool']; status: CodingJob['status']; task: string; startedAt: number; branch?: string }>;
}

export interface PendingAction {
  id: string;
  connector: string;
  action: string;
  params: Record<string, unknown>;
  /** Human description, e.g. "Send a Telegram message" */
  label: string;
  /** Short preview of what will be sent / changed */
  preview: string;
  status: 'pending' | 'running' | 'done' | 'error' | 'cancelled';
  result?: string;
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
  /** Holds private messages (WhatsApp…): every turn of it stays on local models */
  private?: boolean;
  /** Hollo read your mail, files, notes or meetings here: answers stay on local models (actions still work) */
  localOnly?: boolean;
  /** The story you are continuing in this chat ("In: Athens trip" by the input); new messages join it */
  threadId?: string;
}

export type NoiseReason = 'stopped' | 'sent_twice' | 'test' | 'test_reply' | 'stray';

/** One thing a story left open ("Book the flight"), ticked off by you or by Hollo when it is done */
export interface ThreadOpenItem { id: string; text: string; why?: string; done?: boolean; at: number }

/**
 * A story in Chats: one subject you talked about over days, maybe across several chats (a trip, a party,
 * a project). Built by the second brain from the topics of your questions; links to related stories.
 */
export interface ChatThread {
  id: string;
  title: string;
  /** The topic labels (lower case) and chat ids whose messages belong here */
  keys: string[];
  /** 0–4: the story's colour in Chats */
  color: number;
  tags: string[];
  /** People (and helpers) it involves, as you call them */
  people: string[];
  createdAt: number;
  updatedAt: number;
  /** Your questions in it, oldest first */
  refs: Array<{ convId: string; msgId: string; at: number }>;
  summary?: string;
  open?: ThreadOpenItem[];
  links?: Array<{ threadId: string; why: string }>;
  /** Marked done: kept, shown lower */
  done?: boolean;
  /** When the summary was last written, and how many questions it had then */
  summarizedAt?: number;
  summarizedRefs?: number;
}

export interface AgentSubTask {
  id: string;
  agentName: string;
  agentRole: string;
  modelId: string;
  provider: ProviderId;
  prompt: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  progress: number;
  output?: string;
  startedAt?: number;
  completedAt?: number;
  error?: string;
}

export interface Mission {
  id: string;
  title: string;
  goal: string;
  status: 'planning' | 'running' | 'completed' | 'failed';
  createdAt: number;
  updatedAt: number;
  /** 'orion', or the extension that ran it */
  source: string;
  subtasks: AgentSubTask[];
  synthesis?: string;
}

export interface ConnectorConfigField {
  key: string;
  label: string;
  type: 'text' | 'password' | 'url' | 'number' | 'boolean' | 'select';
  placeholder?: string;
  required?: boolean;
  options?: string[];
}

export type PluginTier = 'core' | 'official' | 'optional' | 'local';

export interface ConnectorSummary {
  id: string;
  name: string;
  category: 'messaging' | 'ecosystem' | 'productivity' | 'system' | 'media' | 'smarthome' | 'mcp' | 'custom';
  tier?: PluginTier;
  description: string;
  enabled: boolean;
  status: 'online' | 'configured' | 'disconnected' | 'error';
  statusDetail: string;
  actions: Array<{
    name: string;
    description: string;
    paramsSchema?: Record<string, string>;
    /** read: looks things up · write: changes something · send: speaks for you · destructive: can't be undone. Missing: read for get/list/search-style names, write otherwise */
    permission?: 'read' | 'write' | 'send' | 'destructive';
  }>;
  configSchema: ConnectorConfigField[];
  config: Record<string, unknown>;
  isCustom?: boolean;
  /** Optional sidebar view unlocked when this plugin is enabled */
  sidebarView?: { id: string; label: string };
}

export interface McpServerConfig {
  id: string;
  name: string;
  transport: 'stdio' | 'http';
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  /** HTTP servers: sent with every request (e.g. Authorization). Values are kept encrypted */
  headers?: Record<string, string>;
  enabled: boolean;
  status?: 'connected' | 'disconnected' | 'error';
  lastError?: string;
  tools?: Array<{
    name: string;
    description?: string;
    inputSchema?: Record<string, unknown>;
  }>;
}

export interface CustomConnectorDefinition {
  id: string;
  name: string;
  description: string;
  category: 'messaging' | 'ecosystem' | 'productivity' | 'custom';
  baseUrl: string;
  method: 'GET' | 'POST' | 'PUT';
  headers: Record<string, string>;
  healthEndpoint?: string;
  actionName: string;
  actionDescription: string;
  enabled: boolean;
}

export type MemoryCategory =
  | 'identity'
  | 'family'
  | 'work'
  | 'projects'
  | 'routine'
  | 'preferences'
  | 'health'
  | 'interests'
  | 'goals'
  | 'other';

export interface MemoryItem {
  id: string;
  title: string;
  content: string;
  tags: string[];
  /** Pinned memories are always in Hollo's context; others are recalled when relevant */
  pinned: boolean;
  createdAt: number;
  category?: MemoryCategory;
  /** Where Hollo learned it */
  /** Where it came from; extensions may add their own (e.g. a family hub) */
  source?: 'manual' | 'interview' | 'conversation' | 'projects' | 'import' | 'chatgpt' | 'wiki' | (string & {});
  updatedAt?: number;
}

export interface AppearanceSettings {
  hiddenNavigation?: NavView[];
  /** Plugin screens pinned to the panel's tabs (at most PIN_LIMIT); unset = the plugins' own default */
  pinnedTabs?: NavView[];
  /** Items in the panel's tab bar, More included: phone 2–5 (default 5), computer 2–7 (default 7) */
  tabBar?: { phone?: number; desktop?: number };
  /** The menu-bar widget: Hollo's suggestions there (default on) and the shortcuts in its footer (default: all) */
  widget?: { suggestions?: boolean; shortcuts?: string[] };
  /** Font id — see FONT_OPTIONS in the renderer (rubik, heebo, orbitron, …) */
  font: string;
  /** Text scale, 0.9–1.2 */
  textScale: number;
  density: 'compact' | 'comfortable' | 'spacious';
  /** Corner roundness in px for cards */
  radius: number;
  /** Glass panel opacity 0.4–1 */
  glass: number;
  /** Animated ambient background */
  background: 'aurora' | 'grid' | 'stars' | 'plain' | 'flow' | 'silk' | 'deepspace';
  /** Night (dark), morning (light), or follow the time of day */
  /** 'auto' follows the time of day, 'system' follows the computer's own light/dark setting */
  mode?: 'dark' | 'light' | 'auto' | 'system';
  /** Interface language & layout direction ('en' LTR or 'he' RTL) */
  uiLanguage?: 'en' | 'he';
  motion: 'full' | 'reduced';
  /** Glow intensity on borders/accents, 0–1 */
  glow: number;
  /** Home-screen avatar: 'orb' (glass orb), 'core' (holographic AI core), 'particles' (voice point cloud) */
  /** The companion character's look */
  companion?: CompanionLook;
  /** Calendar-driven scenes for the main companion */
  companionHolidays?: 'off' | 'background' | 'ask' | 'full';
  companionHolidayChoice?: { occurrence: string; wear: boolean };
  companionNightSky?: boolean;
  companionNightStyle?: 'classic' | 'moonlit' | 'starfield';
  companionHolidayBackgrounds?: boolean;
  companionHolidayOutfits?: 'off' | 'ask' | 'full';
  /** Companion layout: the day background gradient (see src/components/companion/palettes.ts) */
  canvas?: string;
  /** How the companion is drawn: soft 3D, 3D with an ink outline (hybrid), or flat 2D */
  companionStyle?: 'soft' | 'hybrid' | 'flat';
  /** Weather around the companion: a minute of it then calm (default), always moving, only still traces, or off */
  weather?: 'moments' | 'always' | 'still' | 'off';
}

/** Hollo's soft 3D companion: body shape, colours and accessories (see Settings → Appearance → Avatar). */
export interface CompanionLook {
  /** Ready-made character this started from, if any */
  preset?: string;
  shape: string;
  color: string;
  ears: string;
  material: string;
  markings: string;
  iris: string;
  head: string;
  face: string;
  neck: string;
  /** A shirt: one that comes with Hollo ("hollo-tee") or one of yours ("w:<id>"); "none" or absent for none */
  shirt?: string;
  footwear?: string;
  /** Footwear colour, when you changed it */
  footwearColor?: string;
  /** Gloves, and their colour when you changed it */
  gloves?: string;
  glovesColor?: string;
  capeColor?: string;
  /** The neck piece's colour, when you changed it */
  neckColor?: string;
  lantern?: string;
  /** What it carries in its hand by day and by night (held.ts); "none" or absent for nothing */
  held?: string;
  /** The shirt's colour, when you changed it */
  shirtColor?: string;
  /** The hat's or cap's colour, when you changed it */
  headColor?: string;
  /** A cap's size: small and perched on top, or big over the whole top of the head */
  capFit?: 'small' | 'big';
  /** Glasses' frame shape: round, oval, square, cat-eye, heart or aviator */
  faceStyle?: string;
  /** Glasses' frame colour, when you changed it */
  faceColor?: string;
  /** Your own words printed on the shirt (up to 16 letters) */
  shirtText?: string;
  /** Where your words go: under the print on the front, or across the back */
  shirtTextAt?: 'front' | 'back';
  /** How dark or light spots and stripes are: "0" (ash) to "100" (palest cream); unset = the marking's own shade */
  markShade?: string;
}

/** Use Hollo from the phone: a small web server on this computer, paired with a PIN. */
export interface RemoteAccessSettings {
  enabled: boolean;
  port: number;
  /** Start Hollo when you log in to the computer, so it is always reachable */
  openAtLogin: boolean;
}

export interface RemoteAccessStatus {
  enabled: boolean;
  running: boolean;
  port: number;
  pin: string;
  urls: Array<{ label: string; url: string; kind: 'lan' | 'tailscale' | 'tailscale_https' }>;
  tailscale: 'running' | 'stopped' | 'not_installed';
  pairedDevices: number;
  error?: string;
}

export interface BrainSettings {
  /** Folder with Hollo's Markdown knowledge base (Obsidian-compatible) */
  folder: string;
  /** Folder whose project READMEs Hollo can learn from */
  projectsFolder: string;
  /** Learn facts about you from conversations automatically */
  autoLearn: boolean;
  learningMode?: 'local_only' | 'local_first';
  lastProjectsScan?: number;
  /** Per project folder: a fingerprint of its last scan (commit + newest file), so only changed projects are re-read */
  projectStamps?: Record<string, string>;
  /** Per project folder: the page title (custom rename or README title) */
  projectTitles?: Record<string, string>;
  /** Local-only folders the user explicitly opted into Projects */
  includedLocalProjects?: string[];
  /** Project folders the user hid from the main Projects list */
  hiddenProjects?: string[];
  /** Last import from ChatGPT or another assistant */
  lastImportAt?: number;
  /** When Hollo first read the whole conversation history */
  historyDigestedAt?: number;
  /** 1 = knowledge kept as maintained wiki pages (not one note per fact) */
  pagesVersion?: number;
  interviewDone?: string[];
  /** Daily tending: hour of day (0–23) to tend the brain */
  tendHour?: number;
  lastTendedAt?: number;
  journal?: BrainJournalEntry[];
  /** Background steps that failed last time (shown on the Brain page) */
  entitiesAt?: number;
  /** People, places and things with a page in Entities/, and the pages that mention each (for the People tab) */
  entityPages?: Array<{ name: string; kind: 'person' | 'place' | 'organization' | 'product' | 'thing'; about?: string; pages: string[] }>;
  status?: Partial<Record<'portrait' | 'extraction' | 'embeddings' | 'lint' | 'entities', BrainStepStatus>>;
}

export interface BrainStepStatus {
  ok: boolean;
  /** When this outcome was last seen */
  at: number;
  note: string;
}

export interface MacInfo {
  model: string;
  chip: string;
  macos: string;
  hostname: string;
  uptimeHours: number;
  battery?: { percent: number; charging: boolean; source: string; timeRemaining?: string };
  network: { wifi?: string; localIp?: string; online: boolean };
  storage: { totalGb: number; usedGb: number; freeGb: number; percent: number };
  memory: { totalGb: number; usedGb: number; percent: number };
  cpu: { percent: number; cores: number; load: number[] };
  topProcesses: Array<{ name: string; cpu: number; memMb: number }>;
  localAi: { lmstudio: { running: boolean; loaded: string[]; available: number }; ollama: { running: boolean; models: string[] } };
  permissions: { microphone: string; notifications: boolean };
  orion: { dataMb: number; ttsCacheMb: number; dataFolder: string };
}

export interface AutomationRule {
  id: string;
  name: string;
  description: string;
  trigger: 'manual' | 'schedule' | 'event';
  schedule?: string;
  connectorIds: string[];
  promptTemplate: string;
  /** Built-in behaviour this rule stands for (the morning brief is delivered from today's brief). */
  kind?: 'morning_brief';
  preferredModelId?: string;
  /** The helper that runs this routine and reports in its name */
  helperId?: string;
  enabled: boolean;
  startsAt?: number;
  lastRunAt?: number;
  lastResult?: string;
  lastError?: string;
  /** The last 10 runs, newest first */
  runs?: AutomationRun[];
  xProfile?: {
    /** Primary handle (always handles[0]) for backwards compatibility */
    handle: string;
    /** All X handles watched by this rule (supports watching multiple people in one routine) */
    handles?: string[];
    since: number;
    hebrew: boolean;
    latestPostId?: string;
    /** Per-handle newest seen post id (lowercase handle -> status id) */
    latestPostIds?: Record<string, string>;
    items?: Array<{ title: string; url: string; author?: string; published?: string; excerpt?: string; thumb?: string }>;
  };
}

export type AutomationSettings = Pick<AutomationRule, 'name' | 'description' | 'trigger' | 'schedule' |
  'connectorIds' | 'promptTemplate' | 'enabled' | 'startsAt'> & {
  xHandle?: string;
  xHandles?: string[];
  /** '' = automatic (the task rules decide) */
  preferredModelId?: string;
  /** '' = no helper; else the helper that runs it and reports in its name */
  helperId?: string;
};

export interface AutomationRun {
  at: number;
  ok: boolean;
  /** Up to 2000 characters */
  output?: string;
  error?: string;
  /** The model that answered */
  model?: string;
  /** Ran by hand ("Run now") rather than on schedule */
  manual?: boolean;
}


export interface SystemTelemetry {
  hostname: string;
  platform: string;
  arch: string;
  cpuPercent: number;
  ramPercent: number;
  ramUsedGb: number;
  ramTotalGb: number;
  diskPercent: number;
  uptimeHours: number;
  ollamaRunning: boolean;
  ollamaModels: string[];
  tailscaleConnected: boolean;
  tailscaleIp?: string;
}

export type TtsProviderId = 'auto' | 'kokoro' | 'azure' | 'edge' | 'elevenlabs' | 'openai' | 'gemini' | 'voicestudio' | 'system';
export type SpeechLang = 'he' | 'en';
export type SignatureKind =
  | 'wake'
  | 'ack'
  | 'greeting_morning'
  | 'greeting_afternoon'
  | 'greeting_evening'
  | 'greeting_night'
  | 'call_open'
  | 'done'
  | 'error';

export type LocalModelId = 'kokoro' | 'wakeword' | 'whisper';
export interface LocalModelStatus {
  id: LocalModelId;
  installed: boolean;
  sizeMb: number;
  /** 0..1 while downloading */
  progress?: number;
  error?: string;
}
export interface WakeStartResult {
  ok: boolean;
  phrases?: string[];
  rejected?: string[];
  /** 'off' | 'not-installed' | a message */
  error?: string;
}

export interface VoiceSettings {
  ttsEnabled: boolean;
  autoSpeakReplies: boolean;
  sttContinuous: boolean;
  /** macOS system voice, used only by the offline 'system' fallback */
  voiceName: string;
  rate: number;
  pitch: number;
  ttsProvider: TtsProviderId;
  voiceHe: string;
  voiceEn: string;
  elevenVoiceId: string;
  elevenModelId: string;
  /** Use ElevenLabs (if a key is set) for short cached phrases: greetings, acknowledgements */
  signatureWithEleven: boolean;
  /** OpenAI voice (alloy, ash, coral, sage…) and model; uses the OpenAI API key */
  openaiTtsVoice?: string;
  openaiTtsModel?: string;
  /** Gemini voice (Kore, Puck, Charon…) and model; uses the Gemini API key */
  geminiTtsVoice?: string;
  geminiTtsModel?: string;
  /** A local ElevenLabs-compatible server (VoiceStudio): base URL and voice id; off unless chosen */
  voiceStudioUrl?: string;
  voiceStudioVoiceId?: string;
  /** 'auto' recognizes Hebrew and English in parallel and keeps the more confident one */
  sttLang: 'auto' | 'en-US' | 'he-IL';
  /** End-of-speech detection in a voice call: the Silero model, or the older loudness detector */
  vadEngine?: 'silero' | 'energy';
  /** In a call, talking over Hollo interrupts it (best with headphones: no echo to mistake for you) */
  bargeIn?: boolean;
  /** A speech-to-text server with the OpenAI API (/v1/audio/transcriptions), used when local Whisper isn't running */
  sttServerUrl?: string;
  sttServerModel?: string;
  /** Kokoro (offline English voice): a voice id to use instead of the character's own ('' = the character's) */
  kokoroVoice?: string;
  /** Listen for the wake phrase ("Hey Hollo") whenever the app is open and idle. Off by default */
  wakeWord?: boolean;
  /** The wake phrase(s), comma-separated; empty = "Hey <assistant name>" */
  wakePhrase?: string;
  /** How readily the wake phrase fires: 'strict' (fewer false starts) to 'easy' (hears softer voices) */
  wakeSensitivity?: 'strict' | 'normal' | 'easy';
}

export type WidgetType =
  | 'briefing'
  | 'discover'
  | 'foryou'
  | 'inbox'
  | 'weather'
  | 'news'
  | 'feeds'
  | 'sports'
  | 'markets'
  | 'quick_actions'
  | 'automations'
  | 'system'
  | 'conversations'
  | 'memory'
  | 'connections'
  | 'clock'
  /** Coming up: every connected calendar together */
  | 'calendar'
  /** A card an extension adds (see electron/extensions.ts, src/extensions.ts) */
  | `ext:${string}`;

export interface HomeWidget {
  id: string;
  type: WidgetType;
  /** legacy size hint (s/m/l) — the grid position below is what's used */
  size: 's' | 'm' | 'l';
  /** Position on the 12-column dashboard grid */
  grid?: { x: number; y: number; w: number; h: number };
  config?: Record<string, string>;
}

/** What Hollo knows about you — used by the dashboard and by Hollo's answers. */
export interface DiscoverPreferences {
  feedback?: Array<{ url: string; topic?: string; author?: string; vote: 'more' | 'hide' }>;
  skippedTopics?: string[];
  lastTopicPromptAt?: number;
}

export type DiscoverAction =
  | { type: 'more' | 'hide'; url: string; topic?: string; author?: string }
  | { type: 'follow' | 'skip'; topic: string; suggested?: boolean };

export interface UserProfile {
  city: string;
  teams: Array<{ name: string; nameHe?: string }>;
  newsEdition: 'he' | 'en';
  /** Comma-separated topics you care about */
  interests: string;
  discover?: DiscoverPreferences;
  /** Stock / ETF symbols you follow on the dashboard (Yahoo Finance symbols, e.g. NVDA, TEVA.TA) */
  stocks?: string[];
  role?: string;
  workplace?: string;
  /** Who you live with — partner, kids (names/ages), pets */
  household?: string;
  languages?: string;
  birthday?: string;
  wakeTime?: string;
  sleepTime?: string;
  /** The evening summary: on unless switched off; at this time (default 1.5 h before sleepTime, else 21:00) */
  eveningSummaryOn?: boolean;
  eveningTime?: string;
  /** Anything else, in your own words */
  about?: string;
  /** Optional profile photo (square JPEG/PNG/WebP data URL) */
  avatar?: string;
  /** Hollo's own written picture of you, refreshed by the daily tending */
  portrait?: { text: string; gaps: string[]; at: number };
}

export interface BrainGraph {
  nodes: Array<{
    id: string;
    label: string;
    /** entity: a person, place or thing the pages mention (Entities/ in the brain folder) */
    type: 'me' | 'category' | 'memory' | 'entity';
    category?: MemoryCategory;
    content?: string;
    source?: string;
    pinned?: boolean;
    createdAt?: number;
  }>;
  links: Array<{ source: string; target: string; kind: 'category' | 'related' | 'part'; strength?: number }>;
}

export interface BrainJournalEntry {
  date: string;
  learned: number;
  linked: number;
  summary: string;
}

export interface HomeLayout {
  /** focus = big orb on top; compact = small orb row, more room for widgets */
  hero: 'focus' | 'compact';
  widgets: HomeWidget[];
  dashboardVersion?: number;
  phoneOrder?: string[];
  /** Set once the dashboard was edited after Coming up arrived (until then it shows by default) */
  calendarChosen?: boolean;
}

export type PersonaStyle = 'companion' | 'jarvis' | 'friendly' | 'minimal';

export interface PersonaSettings {
  style: PersonaStyle;
  addressAsEn: string;
  addressAsHe: string;
  hebrewAddressForm: 'masculine' | 'feminine';
  humor: 'off' | 'light' | 'dry';
  replyLength: 'brief' | 'balanced' | 'detailed';
  greetOnLaunch: boolean;
  thinkingAcks: boolean;
  /** Suggestions Hollo brings up in the chat during the day (absent = 'often') */
  proactive?: 'off' | 'few' | 'often';
}

export interface TtsResult {
  ok: boolean;
  audio?: Uint8Array;
  mime?: string;
  lang: SpeechLang;
  provider?: Exclude<TtsProviderId, 'auto'>;
  voice?: string;
  cached?: boolean;
  error?: string;
  /** The words spoken (signature phrases), for the on-screen caption */
  text?: string;
}

/** Private sources (WhatsApp, Telegram): read on this computer, only ever handled by local models */
export interface PrivacySettings {
  whatsappEnabled: boolean;
  /** Your own Telegram account (signed in on this computer), read-only */
  telegramEnabled: boolean;
  /** Channels/groups Hollo scans for things you'd like (deals, news) — picks by your interests */
  pickChannels: string[];
  /** What you're looking for in those channels ("headphones, LEGO, flights to Europe…") */
  pickInterests: string;
  /** Remind me when someone has waited this many hours for my reply */
  replyNudgeHours: number;
  /** Reply reminders only for these chats (ids). Empty = every one-to-one chat */
  importantChats: string[];
  /** Groups Hollo reads for dates, requests and things I shouldn't miss */
  watchedGroups: string[];
  /** Chats turned Off: never read — no reminders, no scans, not used to answer questions */
  offChats?: string[];
  /** Reply reminders per app: everyone you talk to, or only the people you chose */
  replyReminders?: Partial<Record<'whatsapp' | 'telegram', 'everyone' | 'chosen'>>;
  /** All reply reminders on hold */
  replyPaused?: boolean;
  /** macOS notifications for new items */
  notify: boolean;
  /** No notifications between these times (HH:MM) */
  quietFrom: string;
  quietTo: string;
  /** Smart inbox: read the mail on this computer / Gmail and bring up only what needs you (opt-in) */
  mailInbox?: boolean;
  /** People whose mail always matters (names or addresses) */
  mailVips?: string[];
  /** Reminders from group cards also go to the computer's to-do app (Apple Reminders / Outlook tasks) as a copy. Hollo keeps its own either way. Off by default */
  copyRemindersToTasks?: boolean;
  /** Source ids hidden from Inbox → For you (like Calendar layers, e.g. ['x', 'automations']) */
  hiddenSources?: string[];
}

/** 'off' = not tracked (the default); 'never' = Off: never read */
export type PrivateChatMode = 'off' | 'never' | 'reply' | 'dates' | 'deals';
export type MessagePreferences = Pick<PrivacySettings, 'replyNudgeHours' | 'pickInterests' | 'notify' | 'quietFrom' | 'quietTo' | 'replyReminders' | 'replyPaused' | 'mailInbox' | 'hiddenSources' | 'copyRemindersToTasks'>;

export interface PrivateChatInfo {
  /** WhatsApp ids as WhatsApp has them; Telegram ids start with "tg:" */
  id: string;
  source: 'whatsapp' | 'telegram';
  /** A broadcast channel (Telegram) — posts, no conversation */
  isChannel?: boolean;
  name: string;
  isGroup: boolean;
  unread: number;
  lastAt: number;
  lastFromMe: boolean;
}

export type InboxKind = 'reply_nudge' | 'group_event' | 'group_note' | 'pick';

export interface InboxItem {
  id: string;
  source: 'whatsapp' | 'telegram' | (string & {});
  kind: InboxKind;
  chatId: string;
  chatName: string;
  /** Short line shown and spoken ("Mom has waited 3 hours for your reply") */
  title: string;
  detail?: string;
  /** Who sent the underlying message (in groups/channels, when known) */
  sender?: string;
  /** Full original message text kept locally for the detail view */
  sourceText?: string;
  /** First real external deal/article URL extracted from a channel post */
  dealUrl?: string;
  /** When the message(s) behind it were sent */
  at: number;
  /** group_event: what could go on the calendar */
  /** said: the words the message used for the day; sentAt: when that message was sent (the day is counted from it) */
  event?: { title: string; date?: string; time?: string; said?: string; sentAt?: number };
  /** group_note: the day it is about or due, when the message named one (after it, the note is old news) */
  due?: string;
  /** What the message asks to bring, wear or prepare */
  bring?: string[];
  /** pick: open the post */
  link?: string;
  /** What you already said yes to, so trying again after a failure doesn't add it twice */
  added?: { reminder?: boolean; calendar?: boolean };
  status: 'new' | 'dismissed' | 'done';
  createdAt: number;
}

export interface PrivateInbox {
  /** accessAlertedAt: you were told macOS stopped letting Hollo read it (cleared when it can again) */
  whatsapp: { status: 'off' | 'ok' | 'needs_access' | 'not_installed' | 'error'; detail: string; checkedAt: number; accessAlertedAt?: number };
  telegram: { status: 'off' | 'ok' | 'needs_login' | 'error'; detail: string; checkedAt: number; account?: string };
  chats: PrivateChatInfo[];
  items: InboxItem[];
  /** Per watched group: time of the last message already read */
  groupCursor: Record<string, number>;
  /** Which way of reading groups went over them last (a better one reads the last days again, once) */
  groupScanVersion?: number;
}

/** A parcel you asked Hollo to follow (by tracking number) */
export interface DailyBrief {
  /** Local date YYYY-MM-DD */
  date: string;
  text: string;
  at: number;
  lang: 'he' | 'en';
  spokenAt?: number;
  /** Optional clickable links (AI/tech news & stories) surfaced alongside the brief */
  links?: Array<{ title: string; url: string }>;
}

/** One check of a watch: what Hollo found and whether the condition was met */
export interface WatchCheck {
  at: number;
  met: boolean;
  /** The figure or fact being followed, short ("$284, Wizz Air, 14 Feb") */
  value?: string;
  summary?: string;
  sources?: Array<{ title: string; url: string }>;
  error?: string;
  /** This check sent you an alert */
  alerted?: boolean;
}

/**
 * A watch: a long-running background task you set in chat ("tell me when flights to Rome drop under
 * $300"). Hollo checks it on its own schedule with web search (or deep research), keeps what it
 * found, and alerts you (notification + Telegram) when the condition is met.
 */
/**
 * A reminder at a clock time ("remind me half an hour before the game"): kept with the state, so it
 * survives a restart; one that came due while the app was closed is delivered when it is back.
 */
export interface Reminder {
  id: string;
  text: string;
  /** When to remind (ms) */
  at: number;
  /** The event's own time, when it was "N minutes before" it */
  eventAt?: number;
  createdAt: number;
  /** The chat it was set in: the reminder comes back there */
  conversationId?: string;
  lang?: 'he' | 'en';
  status: 'scheduled' | 'done' | 'cancelled';
  firedAt?: number;
  cancelledAt?: number;
  /** Comes back on a schedule ("every Sunday at 08:00"); `at` is then the next time */
  repeat?: ReminderRepeat;
  /** "Remind me if Dani hasn't replied by 18:00": skipped when this chat wrote after the reminder was set */
  unlessReply?: ReplyCondition;
  /** Set by a plugin's screen (hollo.remind): it comes in the plugin's name, and the plugin sees only its own */
  pluginId?: string;
  pluginName?: string;
  /** A countdown ("timer for 10 minutes"): kept like a reminder, so it survives a restart and can be listed and cancelled */
  timer?: { minutes: number };
  /** Set in a private chat: it comes back in that chat and as a notification on this computer, never on Telegram */
  private?: boolean;
}

/** One thing Hollo did that changed something (engine/actionLog.ts) */
export interface ActionLogEntry {
  id: string;
  at: number;
  connector: string;
  action: string;
  permission: string;
  ok: boolean;
  /** What happened, in words (the action's own result line) */
  summary: string;
}

/** The chat whose reply makes a reminder unnecessary */
export interface ReplyCondition {
  chatId: string;
  chatName: string;
  source: 'whatsapp' | 'telegram';
}

/** How a reminder repeats (same as electron/types.ts) */
export interface ReminderRepeat {
  every: 'day' | 'week' | 'month' | 'year' | 'minutes';
  days?: number[];
  dayOfMonth?: number;
  month?: number;
  minutes?: number;
  until?: number;
}

export interface Watch {
  id: string;
  /** Short name for lists ("Flights to Rome under $300") */
  title: string;
  /** What you asked, in your words */
  goal: string;
  /** When to alert, in plain words ("a round trip under $300") */
  condition: string;
  /** What to search for on each check */
  query: string;
  /** Minutes between checks */
  everyMinutes: number;
  /** Deep research (Claude Code) instead of a quick web search, when available */
  deep?: boolean;
  /** Stop after the first alert (default) or keep watching for new changes */
  untilHit: boolean;
  status: 'active' | 'paused' | 'done';
  /** Why it ended: hit, expired, stopped by you */
  doneReason?: 'hit' | 'expired' | 'stopped';
  lang: 'he' | 'en';
  createdAt: number;
  /** Stops by itself after this time (default 30 days), so a forgotten watch doesn't run forever */
  expiresAt?: number;
  lastCheckedAt?: number;
  lastValue?: string;
  lastSummary?: string;
  lastError?: string;
  /** The value of the last alert, so the same finding never alerts twice */
  alertedValue?: string;
  alertedAt?: number;
  /** Where it was asked (the Telegram chat gets its alerts there too) */
  conversationId?: string;
  /** Newest first, the last 20 */
  checks: WatchCheck[];
  /** The helper this watch belongs to: it checks with the helper's model and reports in its name */
  helperId?: string;
  /**
   * Read these chats (WhatsApp / Telegram ids) instead of searching the web. Their messages stay on
   * this computer: only local models read them.
   */
  chats?: string[];
  /** Per chat: time of the last message already read */
  chatCursor?: Record<string, number>;
}

/** A line in a helper's notebook: what it found, so the next check knows what is new */
export interface HelperNote {
  at: number;
  text: string;
}

/** What a helper last told Hollo */
export interface HelperReport {
  at: number;
  /** The watch or routine it came from */
  jobId?: string;
  jobTitle?: string;
  value?: string;
  summary: string;
  sources?: Array<{ title: string; url: string }>;
}

/**
 * A helper: a named sub-assistant that works in the background and reports to Hollo ("Zip, the flight
 * hunter"). It is a persona over watches (and routines): a name, a job in your words, a character, the
 * model it thinks with, what it may read, and a notebook of what it already found.
 */
export interface Helper {
  id: string;
  name: string;
  /** Short role for lists ("Flight hunter") */
  role: string;
  /** Its job, in your words */
  job: string;
  /** A character preset (Zip, Moss…); none = an initial */
  look?: string;
  /** Its own character, made in the character editor (shape, colour, ears, accessories…); wins over look */
  lookParts?: CompanionLook;
  /** The model it thinks with; empty = Hollo picks (local first) */
  modelId?: string;
  /** Only models on this computer (set for helpers that read private chats) */
  localOnly?: boolean;
  /** What it may read: web search, chats you picked (WhatsApp / Telegram, local models only), coding jobs */
  sources: Array<'web' | 'chats' | 'code'>;
  /** found: only when it finds something · every: after every check · brief: quietly, into the morning brief */
  reportStyle: 'found' | 'every' | 'brief';
  status: 'active' | 'paused';
  lang: 'he' | 'en';
  createdAt: number;
  /** Where it was made: its reports come back to this conversation */
  conversationId?: string;
  /** Newest first, the last 30 */
  notes: HelperNote[];
  lastReport?: HelperReport;
}

export interface TrackedPackage {
  number: string;
  /** What's inside / where it's from, if you said ("AliExpress headphones") */
  label?: string;
  addedAt: number;
  checkedAt: number;
  /** Latest status line from the carrier, e.g. "Arrived in destination country" */
  status: string;
  lastEventAt: number;
  delivered: boolean;
  /** Newest first, a few lines */
  events: Array<{ at: number; text: string }>;
  error?: string;
}

/** One app in the Gallery's list (electron/engine/gallery.ts GalleryApp) */
export interface GalleryAppInfo {
  id: string; name: string; description: string; icon?: string; version: string; author: string; category?: string;
  sites: string[]; capabilities: string[]; screen: boolean; records: boolean; added?: string; updated?: string;
  suggestFor?: { topics?: string[]; connectors?: string[] };
}

export interface HolloAppState {
  /** process.platform of the computer the app runs on (set at every start, not a preference) */
  hostPlatform?: string;
  /** Name of the running app in macOS privacy lists (Hollo, or Electron from source) */
  hostAppName?: string;
  englishTracker?: EnglishTracker;
  userName: string;
  /** What the user calls the assistant (absent = "Hollo"; the app itself stays "Hollo"). */
  assistantName?: string;
  /** When the first-run setup was finished (absent = show the setup flow). */
  setupCompletedAt?: number;
  theme: HolloTheme;
  accent: ThemeAccentConfig;
  routingPolicy: RoutingPolicy;
  modelRoutingMode: ModelRoutingMode;
  models: ModelConfig[];
  routingRules: RoutingRule[];
  credentials: ProviderCredentials;
  voice: VoiceSettings;
  persona: PersonaSettings;
  home: HomeLayout;
  profile: UserProfile;
  appearance: AppearanceSettings;
  /** Settings → Features and Permissions (electron/engine/capabilities.ts): absent = defaults */
  capabilities?: import('../../electron/engine/capabilities').CapabilitySettings;
  /** Settings → Suggestions (electron/engine/suggestions.ts) */
  suggestionPrefs?: import('../../electron/engine/suggestions').SuggestionPrefs;
  suggestionStats?: import('../../electron/engine/suggestions').SuggestionStats;
  pluginSuggestionInbox?: import('../../electron/engine/suggestions').PluginSuggestion[];
  brain: BrainSettings;
  remote: RemoteAccessSettings;
  privacy: PrivacySettings;
  inbox: PrivateInbox;
  packages: TrackedPackage[];
  /** Background watches you set in chat ("tell me when…") */
  watches?: Watch[];
  /** Reminders at a clock time ("remind me at 21:30…") */
  /** The Hollo calendar (engine/calendar.ts): your own calendars and events, which accounts and apps are shown, holidays you follow */
  calendar?: import('../../electron/engine/calendar').CalendarState;
  reminders?: Reminder[];
  /** What Hollo did that changed something, last 30 days (engine/actionLog.ts) */
  actionLog?: ActionLogEntry[];
  /** Chat files plugin: photos and files people sent, waiting for keep / skip */
  chatFiles?: import('../../electron/engine/chatFiles').ChatFilesState;
  /** Helpers: named sub-assistants that run watches and report to you through Hollo */
  helpers?: Helper[];
  /** Today's morning brief (written early by a local model, spoken the first time you talk) */
  dailyBrief?: DailyBrief;
  /** Tonight's evening summary (engine/evening.ts) */
  eveningSummary?: DailyBrief;
  /** The smart inbox's mail (engine/mailTriage.ts) */
  mailInbox?: MailInboxState;
  /** Do not disturb, while on (engine/dnd.ts) */
  dnd?: DndState;
  schemaVersion?: number;
  conversations: Conversation[];
  /** Stories in Chats (see ChatThread), kept up by the second brain */
  chatThreads?: ChatThread[];
  activeConversationId: string;
  missions: Mission[];
  /** Coding jobs started from Hollo, newest first */
  codingJobs?: CodingJob[];
  memories: MemoryItem[];
  automations: AutomationRule[];
  connectorConfigs: Record<string, Record<string, unknown>>;
  connectorEnabled: Record<string, boolean>;
  /** Plugins you turned on or off (Settings → Plugins); missing = the plugin's default */
  plugins?: Record<string, boolean>;
  /** Per plugin: may Hollo bring up its things in the chat (absent = yes) */
  pluginSuggestions?: Record<string, boolean>;
  /** Icons you picked for plugins (Settings → Plugins), by plugin id */
  pluginIcons?: Record<string, string>;
  /** Plugins that come with Hollo which you removed (they wait in the Gallery) */
  pluginsRemoved?: string[];
  /** Plugins that come with Hollo but start in the store, which you added */
  pluginsAdded?: string[];
  /** Apps you added from a file someone shared (not built by you); their tiles say so */
  pluginsFromFile?: string[];
  /** Apps added from the Gallery, with the version added (so an update can be offered) */
  pluginsFromGallery?: Record<string, string>;
  /** Gallery apps that were turned off because the Gallery took them out (each told once) */
  galleryBlockedSeen?: string[];
  /** The Discover topic packs were carried over into topics you follow */
  topicPacksRetired?: boolean;
  mcpServers: McpServerConfig[];
  customConnectors: CustomConnectorDefinition[];
}

export interface StreamEvent {
  streamId: string;
  conversationId: string;
  /** Full visible text so far (not just the delta). */
  text: string;
  phase: 'answer' | 'final';
  done: boolean;
}

// ---------- Meetings plugin (mirrors electron/engine/meetingNotes.ts) ----------

export type MeetingSource = 'live' | 'import' | 'folder' | 'phone' | 'call-note';
export type MeetingStatus = 'recording' | 'transcribing' | 'summarizing' | 'done' | 'failed' | 'needs-audio';

export interface MeetingActionItem {
  text: string;
  owner?: string;
  due?: string;
  added?: boolean;
}

export interface MeetingRecord {
  id: string;
  title: string;
  source: MeetingSource;
  status: MeetingStatus;
  startedAt: number;
  endedAt?: number;
  duration: number;
  transcribed: number;
  /** Pieces of audio the speech engine failed on: the audio is kept so nothing is lost */
  failedPieces?: number;
  pending?: number;
  lang?: 'he' | 'en';
  summary?: { title: string; summary: string; decisions: string[]; actionItems: MeetingActionItem[]; people: string[]; facts: string[] };
  notePath?: string;
  audioKept?: boolean;
  error?: string;
  engine?: string;
  file?: string;
}

export interface MeetingSettings {
  systemAudio?: boolean;
  keepAudio?: boolean;
  allowCloudTranscription?: boolean;
  allowCloudSummary?: boolean;
  watchFolder?: string;
  watchCallNotes?: boolean;
  remindersList?: string;
  consentAcknowledgedAt?: number;
}

/** Settings → Updates; mirrors electron/engine/appUpdate.ts */
export interface AppUpdateStatus {
  mode: 'auto' | 'assisted' | 'source';
  current: string;
  phase: 'idle' | 'checking' | 'up-to-date' | 'available' | 'downloading' | 'ready' | 'error';
  prefs: { auto: boolean; channel: 'stable' | 'beta'; skip?: string };
  version?: string;
  notes?: string;
  percent?: number;
  previous?: string;
  downgrade?: boolean;
  checkedAt?: string;
  error?: string;
  backups: number;
}

export interface AppUpdatesBridge {
  status: () => Promise<AppUpdateStatus>;
  check: () => Promise<AppUpdateStatus>;
  download: () => Promise<AppUpdateStatus>;
  install: () => Promise<AppUpdateStatus>;
  rollback: () => Promise<AppUpdateStatus>;
  setPrefs: (patch: Partial<AppUpdateStatus['prefs']>) => Promise<AppUpdateStatus>;
  openBackups: () => Promise<void>;
  onStatus: (cb: (status: AppUpdateStatus) => void) => () => void;
}

export interface HolloBridge {
  getState: () => Promise<HolloAppState>;
  /** Missing on a paired phone and in older builds */
  updates?: AppUpdatesBridge;
  setPluginEnabled: (id: string, enabled: boolean) => Promise<HolloAppState>;
  setPluginSuggests: (id: string, on: boolean) => Promise<HolloAppState>;
  setPluginIcon: (id: string, icon: string | null) => Promise<HolloAppState>;
  setBuiltinInstalled: (id: string, installed: boolean) => Promise<HolloAppState>;
  pluginScreen: (id: string) => Promise<string | null>;
  runPluginAction: (id: string, action: string, params?: Record<string, unknown>) => Promise<{ ok: boolean; summary: string; data?: unknown; error?: string }>;
  /** A plugin screen's own settings: { op: 'get' | 'set' | 'remove' | 'keys', key?, value? } */
  pluginStorage?: (id: string, request: unknown) => Promise<{ ok: boolean; data?: unknown; error?: string }>;
  /** A Space's records (hollo.data in its screen) */
  pluginRecords?: (id: string, request: unknown) => Promise<{ ok: boolean; data?: unknown; error?: string }>;
  /** What a screen may ask beyond reading, if its plugin.json named it: { op: 'notify' | 'remind' | 'reminders' | 'cancel', … } */
  /** What Hollo did (Usage → Actions) between two times, newest first */
  actionLog?: (opts: { from?: number; to?: number }) => Promise<ActionLogEntry[]>;
  pluginCapability?: (id: string, request: unknown) => Promise<{ ok: boolean; data?: unknown; error?: string }>;
  pluginImage?: (id: string, url: string) => Promise<{ ok: boolean; data?: string; error?: string }>;
  onPluginDataChanged?: (cb: (id: string) => void) => () => void;
  listPlugins: () => Promise<PluginList>;
  /** Screens and cards of the extensions in the extensions folder on the computer (code + styles) */
  extensionBundles?: () => Promise<Array<{ id: string; code: string; css?: string }>>;
  /** The extension folders found on the computer, and whether each loaded */
  localExtensions?: () => Promise<Array<{ id: string; name: string; version: string; loaded: boolean; problem?: string }>>;
  reloadPlugins: () => Promise<boolean>;
  openPluginsFolder: () => Promise<string>;
  draftPlugin: (description: string) => Promise<{ ok: boolean; json?: string; error?: string }>;
  installPlugin: (json: string, opts?: { enable?: boolean; replace?: boolean; screenHtml?: string; fromFile?: boolean; fromGallery?: string }) => Promise<{ ok: boolean; id?: string; error?: string }>;
  /** The Gallery's signed list of community apps (engine/gallery.ts) */
  galleryList?: (force?: boolean) => Promise<{ ok: boolean; apps?: GalleryAppInfo[]; generated?: string; fetchedAt?: number; installed?: Record<string, string>; error?: string }>;
  /** One Gallery app's file, checked against the list, for the review before Add */
  galleryGet?: (id: string) => Promise<{ ok: boolean; text?: string; version?: string; error?: string }>;
  pluginFile: (id: string) => Promise<string | null>;
  /** Save a Space as a plugin file to share (asks where) */
  sharePlugin?: (id: string) => Promise<{ ok: boolean; path?: string; error?: string; canceled?: boolean }>;
  /** Install a plugin that brings its own code (one-file bundle); needs a restart */
  installExtensionFile?: (text: string) => Promise<{ ok: boolean; id?: string; name?: string; version?: string; replaced?: string; error?: string }>;
  /** Pick a plugin folder (extension.json…): returns it packed, for the same review as a file */
  installExtensionFolder?: () => Promise<{ ok: boolean; text?: string; name?: string; version?: string; error?: string; canceled?: boolean }>;
  relaunchApp?: () => Promise<void>;
  uninstallPlugin: (id: string, deleteData?: boolean) => Promise<{ ok: boolean; error?: string; restart?: boolean }>;
  /** Characters and clothes you made, kept in <app home>/characters */
  characterLibrary?: () => Promise<CharacterLibrary>;
  saveCharacter?: (character: UserCharacter) => Promise<{ ok: boolean; character?: UserCharacter; error?: string }>;
  saveWear?: (item: WardrobeItem) => Promise<{ ok: boolean; item?: WardrobeItem; error?: string }>;
  deleteCharacterItem?: (kind: 'character' | 'wear', id: string) => Promise<{ ok: boolean; error?: string }>;
  openCharactersFolder?: () => Promise<string>;
  /** Describe a character or something to wear; a model picks the parts or draws the print */
  designCharacter?: (kind: 'character' | 'wear', description: string, parts: PartsCatalog) => Promise<{ ok: boolean; kind?: 'character' | 'wear'; result?: UserCharacter | WardrobeItem; error?: string }>;
  /** Help: this computer's platform and the coding agents installed */
  helpInfo: () => Promise<{ platform: string; codingAgents: string[]; workshop: string }>;
  /** Help: the helper answers from the guides and what is set up */
  helpAsk: (question: string, history?: HelpTurn[], connectors?: Array<{ id: string; name: string; enabled: boolean; status: string }>) => Promise<{ ok: boolean; text?: string; actions?: HelpAction[]; sections?: Array<{ heading: string; doc: string; text: string }>; error?: string }>;
  /** Help: a coding agent builds a plugin in the plugin workshop */
  buildPlugin: (description: string, tool?: 'claude' | 'codex' | 'antigravity' | 'local') => Promise<{ ok: boolean; summary: string; jobId?: string }>;
  pluginBuildResults: (jobId: string) => Promise<WorkshopResults>;
  installBuiltServer: (jobId: string, serverId: string) => Promise<{ ok: boolean; error?: string; needsKeys?: string[] }>;
  setAccent: (accent: ThemeAccentConfig) => Promise<HolloAppState>;
  setUserName: (name: string) => Promise<HolloAppState>;
  /** Trimmed, 1–24 chars; empty falls back to "Hollo". */
  setAssistantName: (name: string) => Promise<HolloAppState>;
  /** Marks the first-run setup as done (setupCompletedAt = now). */
  completeSetup: () => Promise<HolloAppState>;
  updateVoice: (patch: Partial<VoiceSettings>) => Promise<VoiceSettings>;
  updateCredentials: (patch: Partial<ProviderCredentials>) => Promise<ProviderCredentials>;
  updatePersona: (patch: Partial<PersonaSettings>) => Promise<PersonaSettings>;
  widgetData: (type: string, config?: Record<string, unknown>, force?: boolean) => Promise<{ ok: boolean; data?: unknown; error?: string; at: number }>;
  updateHome: (home: HomeLayout) => Promise<HomeLayout>;
  updateDiscover: (action: DiscoverAction) => Promise<UserProfile>;
  updateProfile: (patch: Partial<UserProfile>) => Promise<UserProfile>;
  macInfo: () => Promise<MacInfo>;
  updateAppearance: (patch: Partial<AppearanceSettings>) => Promise<AppearanceSettings>;
  updateCapabilities?: (next: import('../../electron/engine/capabilities').CapabilitySettings) => Promise<import('../../electron/engine/capabilities').CapabilitySettings>;
  /** Settings → Suggestions and the "…" menu: saves the settings and/or what was learned */
  calendarView?: (from: string, to: string, refresh?: boolean) => Promise<import('../../electron/calendarHub').CalendarView>;
  calendarAdd?: (input: import('../../electron/calendarHub').EventInput) => Promise<{ event: import('../../electron/engine/calendar').HolloEvent; problem?: string } | { error: string }>;
  calendarUpdate?: (id: string, patch: Partial<import('../../electron/calendarHub').EventInput>) => Promise<{ event: import('../../electron/engine/calendar').HolloEvent; problem?: string } | { error: string }>;
  calendarDelete?: (id: string) => Promise<{ ok: true; problem?: string } | { error: string }>;
  calendarSettings?: (patch: import('../../electron/calendarHub').CalendarSettingsPatch) => Promise<import('../../electron/engine/calendar').CalendarState>;
  updateSuggestions?: (next: { prefs?: import('../../electron/engine/suggestions').SuggestionPrefs; stats?: import('../../electron/engine/suggestions').SuggestionStats; doneIds?: string[] }) => Promise<{ prefs: import('../../electron/engine/suggestions').SuggestionPrefs; stats: import('../../electron/engine/suggestions').SuggestionStats }>;
  updateBrain: (patch: Partial<BrainSettings>) => Promise<BrainSettings>;
  updatePrivacy: (patch: Partial<PrivacySettings>) => Promise<PrivacySettings>;
  setPrivateChatMode: (chatId: string, mode: PrivateChatMode) => Promise<{ ok: boolean; summary: string; privacy?: PrivacySettings }>;
  updateMessagePreferences: (patch: Partial<MessagePreferences>) => Promise<PrivacySettings>;
  inboxScan: () => Promise<PrivateInbox>;
  telegramSendCode: (apiId: string, apiHash: string, phone: string) => Promise<{ ok: boolean; detail: string }>;
  telegramSignIn: (code: string, password?: string) => Promise<{ ok: boolean; needPassword?: boolean; detail: string }>;
  telegramSignOut: () => Promise<{ ok: boolean }>;
  packagesRefresh: () => Promise<TrackedPackage[]>;
  packageAdd: (numbers: string[], label?: string) => Promise<TrackedPackage[]>;
  packageRemove: (number: string) => Promise<TrackedPackage[]>;
  openFullDiskAccess?: () => Promise<void>;
  openAutomationSettings?: () => Promise<void>;
  inboxAction: (id: string, action: 'dismiss' | 'calendar' | 'remind' | 'both' | 'open', opts?: { remindAt?: string }) => Promise<{ ok: boolean; summary: string }>;
  remoteStatus: () => Promise<RemoteAccessStatus>;
  updateRemote: (patch: Partial<RemoteAccessSettings>) => Promise<RemoteAccessStatus>;
  rotateRemotePin: () => Promise<RemoteAccessStatus>;
  remoteEnableHttps: () => Promise<{ ok: boolean; detail: string; link?: string; status: RemoteAccessStatus }>;
  brainPage: (title: string) => Promise<{ file: string; text: string } | null>;
  brainImport: (kind: 'text' | 'chatgpt', text?: string) => Promise<{ ok: boolean; added: number; updated: number; sources: number; detail: string }>;
  personaPreview: (question: string, personaPatch?: Partial<PersonaSettings>, voiceMode?: boolean) => Promise<{ text: string; model: string }>;
  openFolder: (which: 'data' | 'brain' | 'projects') => Promise<string>;
  clearTtsCache: () => Promise<{ removed: number }>;
  brainSaveFacts: (facts: Array<{ title: string; content: string; category?: MemoryCategory }>, source?: MemoryItem['source'], pinned?: boolean) => Promise<{ added: number; updated: number }>;
  brainScanProjects: () => Promise<{ ok: boolean; projects: number; detail: string }>;
  brainSync: () => Promise<{ file: string }>;
  brainGraph: () => Promise<BrainGraph>;
  brainPortrait: () => Promise<{ text: string; gaps: string[]; at: number } | null>;
  brainTend: () => Promise<BrainJournalEntry>;
  updateMemory: (memId: string, patch: Partial<MemoryItem>) => Promise<MemoryItem[]>;
  onBrainProgress: (cb: (ev: { done: number; total: number; name: string }) => void) => () => void;
  onBrainLearned: (cb: (ev: { count: number }) => void) => () => void;
  ttsSynthesize: (text: string, opts?: { lang?: SpeechLang }) => Promise<TtsResult>;
  ttsSignature: (kind: SignatureKind, lang: SpeechLang) => Promise<TtsResult>;
  ttsTest: (provider: Exclude<TtsProviderId, 'auto'>) => Promise<{ ok: boolean; detail: string }>;
  azureConnect: () => Promise<{ ok: boolean; detail: string }>;
  resolveAction: (conversationId: string, messageId: string, actionId: string, approve: boolean) => Promise<{ ok: boolean; summary?: string; error?: string }>;
  ensureMic: () => Promise<{ status: string }>;
  openMicSettings: () => Promise<void>;
  unfollowSource?: (platform: 'youtube' | 'x', target: string) => Promise<{ ok: boolean }>;
  sttTranscribe: (wav: Uint8Array, language?: 'en-US') => Promise<{ ok: boolean; text?: string; lang?: string; confidence?: number; error?: string }>;
  /** Stop a reply that is being written (it isn't saved) */
  cancelMessage?: (requestId: string) => Promise<void>;
  sttStatus?: () => Promise<LocalWhisperStatus>;
  localModelsStatus?: () => Promise<Record<LocalModelId, LocalModelStatus>>;
  localModelDownload?: (id: LocalModelId) => Promise<LocalModelStatus | null>;
  localModelRemove?: (id: LocalModelId) => Promise<LocalModelStatus | null>;
  onLocalModelProgress?: (cb: (ev: LocalModelStatus) => void) => () => void;
  /** "Hey Hollo": start/stop the spotter; audio is 16 kHz mono, ~100 ms per call */
  wakeStart?: () => Promise<WakeStartResult>;
  wakeReset?: () => Promise<void>;
  wakeStop?: () => Promise<void>;
  wakeAudio?: (samples: Float32Array) => void;
  onWakeHeard?: (cb: (ev: { phrase: string }) => void) => () => void;
  sttRestart?: () => Promise<LocalWhisperStatus>;
  sttInstall?: () => Promise<LocalWhisperStatus>;
  updateRoutingPolicy: (policy: RoutingPolicy) => Promise<HolloAppState>;
  setModelRoutingMode: (mode: ModelRoutingMode) => Promise<ModelRoutingMode>;
  updateRoutingRule: (rule: RoutingRule) => Promise<HolloAppState>;
  toggleModel: (modelId: string, enabled: boolean) => Promise<HolloAppState>;
  getProviderHealth: (forceRefresh?: boolean) => Promise<Record<ProviderId, ProviderHealth>>;
  startLmStudio: () => Promise<{ ok: boolean; detail: string }>;
  simulateRoute: (
    prompt: string,
    overrideModelId?: string,
    overrideProvider?: ProviderId,
    overrideModelName?: string,
    reasoningEffort?: ReasoningEffort
  ) => Promise<RoutingDecision>;

  beginEnglishPractice: (conversationId: string, topic?: string) => Promise<{ session: EnglishPracticeSession; opening: ChatMessage }>;
  englishPracticeTurn: (sessionId: string, text: string, spoken: boolean, requestId: string) => Promise<ChatMessage>;
  finishEnglishPractice: (sessionId: string) => Promise<EnglishPracticeSession>;
  saveEnglishNotes: (notes: string) => Promise<void>;

  createConversation: (title?: string) => Promise<Conversation>;
  renameConversation: (id: string, title: string) => Promise<HolloAppState>;
  selectConversation: (convId: string) => Promise<HolloAppState>;
  /** Chats: continue a story, leave it, mark it done, tick an open thing, undo a tidy, regroup now */
  chatsContinue?: (threadId: string) => Promise<HolloAppState>;
  chatsLeave?: (convId: string) => Promise<HolloAppState>;
  chatsSetDone?: (threadId: string, done: boolean) => Promise<HolloAppState>;
  chatsToggleItem?: (threadId: string, itemId: string) => Promise<HolloAppState>;
  chatsRestore?: (ids: string[]) => Promise<HolloAppState>;
  chatsTend?: () => Promise<HolloAppState>;
  deleteConversation: (convId: string) => Promise<HolloAppState>;
  sendMessage: (payload: {
    prompt: string;
    projectJob?: ProjectJobRequest;
    conversationId?: string;
    overrideModelId?: string;
    overrideProvider?: ProviderId;
    overrideModelName?: string;
    reasoningEffort?: ReasoningEffort;
    forceDelegate?: boolean;
    voiceMode?: boolean;
    requestId?: string;
    liveCall?: boolean;
    images?: ChatImagePayload[];
    files?: ChatFilePayload[];
  }) => Promise<ChatMessage>;

  /** The operating system of the computer (absent on the phone) */
  platform?: string;
  /** Calls a handler that an extension registered (electron/extensions.ts) */
  invokeExtension: (name: string, ...args: unknown[]) => Promise<unknown>;

  // Usage: calls, tokens, time and cost of every model (electron/engine/usageLog.ts)
  usageReport: (opts: { range: UsageRange; offset?: number; weekStart?: number; locale?: string }) => Promise<UsageReport>;
  /** Every logged call as CSV text */
  usageCsv: () => Promise<string>;

  /** Computer care (electron/engine/computerCare.ts): report, apps, bigFiles, reveal, clean, trash_file, remove_app, open_apps_settings */
  care?: (op: string, arg?: unknown) => Promise<unknown>;
  /** Chat files plugin: state, scan, keep, skip, thumb, reveal, openFolder, pickFolder, setConfig */
  chatFiles?: (op: string, arg?: unknown) => Promise<unknown>;

  // Meetings plugin
  meetingsList: () => Promise<MeetingRecord[]>;
  meetingsGet: (id: string) => Promise<{ meeting: MeetingRecord; transcript: string } | null>;
  meetingsBegin: (opts: { title?: string; source: 'live' | 'import' | 'folder' | 'phone'; file?: string; startedAt?: number }) => Promise<MeetingRecord>;
  meetingsAudio: (id: string, pcm: Uint8Array, at: number) => Promise<MeetingRecord | null>;
  meetingsFinish: (id: string, duration?: number) => Promise<boolean>;
  meetingsSummarize: (id: string) => Promise<boolean>;
  meetingsRename: (id: string, title: string) => Promise<MeetingRecord | null>;
  meetingsDelete: (id: string, withNote?: boolean) => Promise<boolean>;
  meetingsAddTasks: (id: string, indexes: number[]) => Promise<{ ok: boolean; added: number; summary: string }>;
  meetingsSettings: (patch?: Partial<MeetingSettings>) => Promise<MeetingSettings>;
  meetingsPickFiles: () => Promise<Array<{ path: string; name: string; size: number }>>;
  meetingsPickFolder: () => Promise<MeetingSettings>;
  meetingsPendingFiles: () => Promise<Array<{ path: string; name: string; size: number; modified: number }>>;
  meetingsReadFile: (file: string) => Promise<Uint8Array>;
  meetingsSkipFile: (file: string) => Promise<boolean>;
  meetingsShowNote: (id: string) => Promise<boolean>;
  meetingsCaptureStatus: () => Promise<{ platform: string; microphone: string; screen: string }>;
  meetingsOpenCaptureSettings: () => Promise<void>;
  onMeetingsChanged: (cb: () => void) => () => void;
  onMeetingsCommand: (cb: (cmd: { action: 'start' | 'stop'; title?: string }) => void) => () => void;
  onMeetingsFiles: (cb: () => void) => () => void;

  listConnectors: () => Promise<ConnectorSummary[]>;
  updateConnector: (
    connectorId: string,
    enabled: boolean,
    config: Record<string, unknown>
  ) => Promise<ConnectorSummary[]>;
  executeConnector: (
    connectorId: string,
    action: string,
    params?: Record<string, unknown>
  ) => Promise<{ ok: boolean; summary: string; data?: unknown; error?: string }>;
  addCustomConnector: (def: CustomConnectorDefinition) => Promise<ConnectorSummary[]>;
  deleteCustomConnector: (connectorId: string) => Promise<ConnectorSummary[]>;

  addMcpServer: (server: Omit<McpServerConfig, 'id'>) => Promise<McpServerConfig[]>;
  removeMcpServer: (serverId: string) => Promise<McpServerConfig[]>;
  discoverMcpTools: (serverId: string) => Promise<{ ok: boolean; tools?: McpServerConfig['tools']; error?: string }>;
  callMcpTool: (
    serverId: string,
    toolName: string,
    args: Record<string, unknown>
  ) => Promise<{ ok: boolean; result?: unknown; error?: string }>;

  addMemory: (item: Omit<MemoryItem, 'id' | 'createdAt'>) => Promise<MemoryItem[]>;
  togglePinMemory: (memId: string) => Promise<MemoryItem[]>;
  deleteMemory: (memId: string) => Promise<MemoryItem[]>;

  updateAutomation: (id: string, settings: AutomationSettings) => Promise<AutomationRule[]>;
  addAutomation: (rule: AutomationSettings) => Promise<AutomationRule[]>;
  toggleAutomation: (ruleId: string) => Promise<AutomationRule[]>;
  deleteAutomation: (ruleId: string) => Promise<AutomationRule[]>;
  runAutomation: (ruleId: string) => Promise<{ ok: boolean; output?: string; error?: string }>;

  getTelemetry: () => Promise<SystemTelemetry>;
  toggleWidget: () => Promise<boolean>;
  hideWidget: () => Promise<boolean>;
  /** Keep the floating widget above other windows (pin) or let it sink like a normal window */
  setWidgetPinned?: (pinned: boolean) => Promise<boolean>;
  isWidgetPinned?: () => Promise<boolean>;
  openMainWindow: (view?: string) => Promise<boolean>;

  onStateChanged: (cb: (state: HolloAppState) => void) => () => void;
  onMissionUpdate: (cb: (mission: Mission) => void) => () => void;
  onNavigate: (cb: (view: string) => void) => () => void;
  onStream: (cb: (ev: StreamEvent) => void) => () => void;
  onAutomationResult: (cb: (ev: { ruleId: string; name: string; output: string; isBrief?: boolean; isEvening?: boolean; idleSeconds?: number }) => void) => () => void;
  onNotice?: (cb: (ev: { title: string; body: string; kind: string }) => void) => () => void;
  /** Fresh "For you" suggestions built in the background */
  onRecommendations?: (cb: (set: unknown) => void) => () => void;
  morningBrief?: (opts?: { onlyIfDue?: boolean; force?: boolean }) => Promise<{ due: boolean; brief?: DailyBrief }>;
  markBriefSpoken?: () => Promise<boolean>;
  eveningSummary?: (opts?: { force?: boolean }) => Promise<{ summary?: DailyBrief }>;
  markEveningSpoken?: () => Promise<boolean>;
  mailScan?: () => Promise<import('../../electron/engine/mailTriage').MailInboxState | undefined>;
  mailAction?: (id: string, action: 'done' | 'dismiss') => Promise<{ ok: boolean; summary: string }>;
  setDnd?: (opts: { minutes?: number; until?: number; off?: boolean }) => Promise<DndState | null>;
}

declare global {
  interface Window {
    hollo?: HolloBridge;
    /** Fades out the boot splash in index.html (no-op once it's gone) */
    __orionBootDone?: () => void;
  }
}

/** Local Whisper speech recognition (Settings → Voice) */
export interface LocalWhisperStatus {
  installed: boolean;
  running: boolean;
  restarts: number;
  lastError?: string;
  home: string;
  supported?: boolean;
  installing?: { step: 'python' | 'models'; progress: number };
  installError?: string;
}

/** Settings → Plugins: every plugin's status, and the plugins you added that couldn't load. */
export interface PluginList {
  plugins: import('../../electron/engine/plugins').PluginStatus[];
  errors: Array<{ file: string; id?: string; name?: string; reason: string }>;
  folder: string;
  /** Topics Discover follows now (profile, Brain, packs that are on), to tell which packs add something */
  discoverTopics?: string[];
}
