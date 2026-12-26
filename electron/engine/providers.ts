import { BEST_LOCAL, KNOWN_FAMILY_SCORE, bestLocalChatModel, localChatScore, rankLocalChatModels } from './localPick';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { execCli, executableNames, extraBinDirs, findExecutable, isMac, isWindows } from '../platform';
import { ModelConfig, HolloAppState, ProviderCredentials, ProviderHealth, ProviderId, ReasoningEffort } from '../types';
import { hasLocalModelEndpoint } from './modelMode';
import { repairMixedScript } from './speechText';
import { DEFAULT_FREE_OPENROUTER_MODEL, isFreeOpenRouterModel } from './openrouterFree';
import { recordModelCall } from './usageLog';
import { collectToolCalls, declareActions, toolCallsToTags, type ToolCall } from './localTools';
import { readModelObject } from './modelJson';
import { keepLoaded } from './lmStudioResident';

const execFileAsync = promisify(execFile);

/** Folders the CLIs install into that a GUI app's PATH may lack (macOS), plus LM Studio's own */
const EXTRA_BIN_DIRS = [
  path.join(os.homedir(), '.lmstudio', 'bin'),
  ...(isMac ? ['/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin', '/Applications/Antigravity.app/Contents/Resources/app/bin'] : []),
  ...(isWindows && process.env.LOCALAPPDATA ? [path.join(process.env.LOCALAPPDATA, 'Programs', 'Antigravity', 'bin')] : []),
  ...extraBinDirs(),
];

export function buildExecEnv(): NodeJS.ProcessEnv {
  const existing = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const merged = Array.from(new Set([...EXTRA_BIN_DIRS, ...existing]));
  return { ...process.env, PATH: merged.join(path.delimiter) };
}

/** A command by name (looked up like the shell would, plus the folders above) or by full path */
export function resolveCliBinary(preferred: string, fallbacks: string[] = []): string | null {
  const candidates = [preferred, ...fallbacks].map((c) => c.trim()).filter(Boolean);
  for (const cand of candidates) {
    if (cand.includes('/') || cand.includes('\\')) {
      if (fs.existsSync(cand)) return cand;
    } else {
      const found = findExecutable(cand, EXTRA_BIN_DIRS.flatMap((dir) => executableNames(cand).map((f) => path.join(dir, f))));
      if (found) return found;
    }
  }
  return null;
}

async function detectLmStudioPortFromCli(): Promise<number | null> {
  const lms = resolveCliBinary('lms');
  if (!lms) return null;
  try {
    const { stdout } = await execCli(lms, ['status'], { timeout: 2500, env: buildExecEnv() });
    const match = stdout.match(/Server:\s*ON\s*\(port:\s*(\d+)\)/i);
    if (match) return parseInt(match[1], 10);
  } catch {
    // ignore
  }
  return null;
}

let lmStudioCache: { at: number; configuredUrl?: string; value: { baseUrl: string; models: string[] } } | null = null;

export async function resolveLiveLmStudio(
  configuredUrl?: string
): Promise<{ baseUrl: string; models: string[] } | null> {
  // Avoid spawning `lms status` + probing ports on every single message
  if (lmStudioCache && lmStudioCache.configuredUrl === configuredUrl && Date.now() - lmStudioCache.at < 30000) return lmStudioCache.value;
  const value = await probeLmStudio(configuredUrl);
  lmStudioCache = value ? { at: Date.now(), configuredUrl, value } : null;
  return value;
}

function pickLmStudioModel(requested: string, available: string[]): string {
  if (requested && available.includes(requested)) return requested;
  if (requested && requested !== BEST_LOCAL) {
    throw new Error(`LM Studio model "${requested}" is not available (available: ${available.join(', ')})`);
  }
  const best = bestLocalChatModel(available);
  if (best) return best;
  throw new Error('LM Studio has no chat model available');
}

/** Models LM Studio just refused to load (not enough memory next to the loaded one): skipped for a while */
const lmsLoadFailedUntil = new Map<string, number>();
const LMS_LOAD_COOLDOWN_MS = 30 * 60_000;
/** Not loaded for lack of memory, or loaded and then refusing the prompt for the same reason ("prefill memory guard") */
const LMS_LOAD_REFUSED = /failed to load model|insufficient system resources|not enough memory|memory guard|out of memory/i;

/** For tests and after the user frees memory */
export function clearLmStudioLoadFailures(): void {
  lmsLoadFailedUntil.clear();
}

interface LmStudioModel {
  id: string;
  state?: string;
  capabilities?: string[];
}

/** What LM Studio says about its models (its REST API), or null when it cannot say */
async function lmStudioModels(baseUrl: string): Promise<LmStudioModel[] | null> {
  try {
    const res = await fetchJsonWithTimeout(`${baseUrl}/api/v0/models`, { redirect: 'error' }, 1500);
    if (!res.ok) return null;
    return ((await res.json()) as { data?: LmStudioModel[] }).data || [];
  } catch {
    return null;
  }
}

/** Which models LM Studio has in memory now, or null when it cannot say */
async function loadedLmStudioModels(baseUrl: string): Promise<Set<string> | null> {
  const models = await lmStudioModels(baseUrl);
  return models && new Set(models.filter((m) => m.state === 'loaded').map((m) => m.id));
}

/** Waits before asking a loaded model again after it refused a prompt for memory: about a minute in all */
let MEMORY_RETRY_WAITS_MS = [10_000, 20_000, 30_000];
/** For tests: shorter waits */
export function setMemoryRetryWaits(ms: number[]): void {
  MEMORY_RETRY_WAITS_MS = ms;
}

/**
 * What to do when LM Studio has no memory for a prompt. A loaded model: ask it again after a wait, a few
 * times (memory is often tight only for a moment). A model that could not load: switch only to one that
 * is already in memory, so nothing is loaded at its full context. Nothing left: give up for this time.
 */
export function onMemoryRefusal(model: string, loaded: Set<string> | null, tries: number, next?: string): { retryAfterMs?: number; switchTo?: string } {
  if (loaded?.has(model)) return tries < MEMORY_RETRY_WAITS_MS.length ? { retryAfterMs: MEMORY_RETRY_WAITS_MS[tries] } : {};
  if (next && next !== model && loaded?.has(next)) return { switchTo: next };
  return {};
}

/**
 * "The best local model" in LM Studio: prefer a good general chat model that is ALREADY loaded
 * in RAM (no slow model swap, no OOM refusal next to it), unless nothing good is loaded — then
 * pick the highest-ranked usable model.
 */
export async function pickBestLmStudioModel(baseUrl: string, available: string[], loaded?: Set<string> | null): Promise<string> {
  const now = Date.now();
  const ranked = rankLocalChatModels(available);
  const refused = ranked.filter((m) => (lmsLoadFailedUntil.get(m) || 0) > now);
  const usable = ranked.filter((m) => !refused.includes(m));
  const inMemory = loaded === undefined ? await loadedLmStudioModels(baseUrl) : loaded;
  if (inMemory && inMemory.size > 0) {
    // Prefer an already-loaded non-coder/non-vision chat model first to avoid slow swaps or memory guardrails
    // ...from a family Hollo knows: a test model or a retrained copy someone loaded is not a reason to use it
    const loadedGeneral = usable.find((m) => inMemory.has(m) && localChatScore(m) < KNOWN_FAMILY_SCORE && !/coder|code|-vl\b|-vl-|vision|llava|ocr/i.test(m));
    if (loadedGeneral) return loadedGeneral;
    if (refused.length) {
      const loadedAny = usable.find((m) => inMemory.has(m));
      if (loadedAny) return loadedAny;
    }
  }
  if (usable[0]) return usable[0];
  if (ranked[0]) return ranked[0];
  throw new Error('LM Studio has no chat model available');
}

/** Remove <think>…</think> blocks some local reasoning models leak into content. */
export function stripThinking(text: string): string {
  const out = harmonyToActions(text)
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^[\s\S]*?<\/think>/i, '')
    .trim();
  // gpt-oss sometimes writes a Latin letter inside a Hebrew word ("לfוקס")
  return repairMixedScript(out);
}

/**
 * gpt-oss writes its tool calls in its own "harmony" form, and LM Studio passes them through as
 * text when no tools were declared:
 *   <|channel|>commentary to=memory.search <|constrain|>json<|message|>{"query":"my work"}
 *   <|channel|>commentary to=ORION_ACTION <|constrain|>json<|message|>{"connector":…,"action":…,"params":…}
 * In a Dec 2026 test it picked the right tool for most everyday requests this way, and Hollo
 * saw none of them. Turn each into the [[ORION_ACTION:…]] tag Hollo reads, and drop the other
 * harmony markers (an analysis channel, <|end|>…) so they never reach the chat.
 */
export function harmonyToActions(text: string): string {
  if (!text.includes('<|')) return text;
  const head = /<\|start\|>[^<]*|<\|channel\|>\s*(\w+)([^<]*?)(?:<\|constrain\|>\s*\w*\s*)?<\|message\|>\s*/g;
  let out = '';
  let cursor = 0;
  let m: RegExpExecArray | null;
  while ((m = head.exec(text))) {
    out += text.slice(cursor, m.index);
    cursor = m.index + m[0].length;
    if (!m[1]) continue; // <|start|>assistant
    const channel = m[1].toLowerCase();
    const recipient = /\bto=([^\s<]+)/.exec(m[2] || '')?.[1] || '';
    const named = /\baction=([\w.:-]+)/.exec(m[2] || '')?.[1] || '';
    const body = readModelObject(text, cursor);
    if (recipient && body) {
      let call: { connector?: unknown; action?: unknown; params?: unknown } | null = null;
      try {
        const parsed = JSON.parse(body.json) as Record<string, unknown>;
        const target = (named.includes('.') ? named : recipient).replace(/^functions\./, '');
        if (parsed.connector && parsed.action) call = parsed;
        else if (target.includes('.') && !/^orion_action$/i.test(target)) {
          const dot = target.indexOf('.');
          call = { connector: target.slice(0, dot), action: target.slice(dot + 1), params: parsed };
        }
      } catch {
        // not JSON after all: leave the text as it is
      }
      if (call) {
        out += `[[ORION_ACTION:${JSON.stringify({ connector: call.connector, action: call.action, params: call.params || {} })}]]`;
        cursor = body.end;
        continue;
      }
    }
    if (channel === 'analysis') {
      // Its private reasoning: skip up to the next marker
      const next = text.indexOf('<|', cursor);
      cursor = next < 0 ? text.length : next;
    }
  }
  out += text.slice(cursor);
  return out.replace(/<\|(?:end|return|call|start|channel|message|constrain)\|>/g, '');
}

async function probeLmStudio(
  configuredUrl?: string
): Promise<{ baseUrl: string; models: string[] } | null> {
  const candidates = new Set<string>();
  if (configuredUrl?.trim()) candidates.add(configuredUrl.trim().replace(/\/$/, ''));
  const detectedPort = await detectLmStudioPortFromCli();
  if (detectedPort) candidates.add(`http://127.0.0.1:${detectedPort}`);
  candidates.add('http://127.0.0.1:1234');
  candidates.add('http://127.0.0.1:1235');

  for (const base of candidates) {
    try {
      const res = await fetchJsonWithTimeout(`${base}/v1/models`, { redirect: 'error' }, 1800);
      if (!res.ok) continue;
      const data = (await res.json()) as { data?: Array<{ id: string }> };
      const models = (data.data || []).map((m) => m.id);
      return { baseUrl: base, models };
    } catch {
      // try next candidate
    }
  }
  return null;
}

function readCodexCachedModels(): string[] {
  const defaults = ['gpt-5.3-codex', 'gpt-5', 'gpt-4.1', 'o4-mini'];
  try {
    const cachePath = path.join(os.homedir(), '.codex', 'models_cache.json');
    if (fs.existsSync(cachePath)) {
      const parsed = JSON.parse(fs.readFileSync(cachePath, 'utf-8')) as unknown;
      const list = Array.isArray(parsed)
        ? parsed
        : ((parsed as { models?: unknown[]; data?: unknown[] }).models ||
            (parsed as { data?: unknown[] }).data ||
            []);
      const slugs = list
        .map((m) =>
          typeof m === 'string'
            ? m
            : String((m as { slug?: string; id?: string; model?: string }).slug || (m as { id?: string }).id || '')
        )
        .filter((s) => Boolean(s) && !s.includes('reserve'));
      if (slugs.length > 0) return Array.from(new Set(slugs)).slice(0, 14);
    }
  } catch {
    // fallback to defaults
  }
  return defaults;
}

// CLI aliases always point at the current generation; full ids are for the API
const CLAUDE_MODELS = ['sonnet', 'opus', 'haiku', 'claude-fable-5-2', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'];

const CLAUDE_API_IDS: Record<string, string> = {
  fable: 'claude-fable-5-2',
  sonnet: 'claude-sonnet-5-5',
  opus: 'claude-opus-5-5',
  haiku: 'claude-haiku-5-5',
};

/** Gemini CLI needs a one-time sign-in; `--version` works without it, so check the auth setting. */
function geminiCliSignedIn(): boolean {
  if (process.env.GEMINI_API_KEY || process.env.GOOGLE_GENAI_USE_VERTEXAI || process.env.GOOGLE_GENAI_USE_GCA) return true;
  try {
    const p = path.join(os.homedir(), '.gemini', 'settings.json');
    if (!fs.existsSync(p)) return false;
    const cfg = JSON.parse(fs.readFileSync(p, 'utf-8')) as { selectedAuthType?: string; security?: { auth?: { selectedType?: string } } };
    return Boolean(cfg.selectedAuthType || cfg.security?.auth?.selectedType);
  } catch {
    return false;
  }
}

/** Run a CLI with stdin closed (some CLIs wait for piped input otherwise). */
export async function runCli(bin: string, args: string[], timeoutMs = 90000): Promise<string> {
  const p = execCli(bin, args, { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, env: buildExecEnv() });
  p.child.stdin?.end();
  const { stdout } = await p;
  return stdout;
}

const GEMINI_MODELS = [
  'gemini-2.5-pro',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-3-pro-preview',
];

export async function startLmStudioServer(): Promise<{ ok: boolean; detail: string }> {
  const lms = resolveCliBinary('lms');
  if (!lms) {
    return { ok: false, detail: 'LM Studio CLI (lms) not found in ~/.lmstudio/bin' };
  }
  try {
    const { stdout, stderr } = await execCli(lms, ['server', 'start'], {
      timeout: 12000,
      env: buildExecEnv(),
    });
    return { ok: true, detail: (stdout || stderr || 'LM Studio server started').trim().slice(0, 140) };
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message : String(err) };
  }
}

export interface ProviderMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

let openRouterCatalog: { at: number; ids: string[] } | null = null;

/** The free OpenRouter text models (live from OpenRouter, refreshed hourly) for the model pickers. */
async function openRouterModelList(creds: ProviderCredentials): Promise<string[]> {
  if (!openRouterCatalog || Date.now() - openRouterCatalog.at > 3600000) {
    try {
      const res = await fetchJsonWithTimeout('https://openrouter.ai/api/v1/models', undefined, 5000);
      const data = (await res.json()) as {
        data?: Array<{ id: string; architecture?: { input_modalities?: string[]; output_modalities?: string[] } }>;
      };
      const textOnly = (m: { architecture?: { input_modalities?: string[]; output_modalities?: string[] } }) =>
        (m.architecture?.output_modalities || ['text']).includes('text') && (m.architecture?.input_modalities || ['text']).includes('text');
      const free = (data.data || []).filter((m) => isFreeOpenRouterModel(m.id) && textOnly(m)).map((m) => m.id).sort();
      openRouterCatalog = { at: Date.now(), ids: free };
    } catch {
      return [DEFAULT_FREE_OPENROUTER_MODEL, 'openrouter/free']; // offline right now: try again next time
    }
  }
  const chosen = creds.openrouterCustomModel?.trim();
  return Array.from(new Set([DEFAULT_FREE_OPENROUTER_MODEL, ...openRouterCatalog.ids, 'openrouter/free', ...(chosen && isFreeOpenRouterModel(chosen) ? [chosen] : [])]));
}

/** Free OpenRouter models tried after the chosen one (benchmark order, then OpenRouter's own free router). */
const OPENROUTER_FREE_BACKUPS = ['nvidia/nemotron-3-ultra-550b-a55b:free', 'openrouter/free'];

export interface ProviderInvokeResult {
  text: string;
  modelUsed: string;
  latencyMs: number;
}

async function fetchJsonWithTimeout(url: string, init?: RequestInit, timeoutMs = 4500): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function checkProviderHealth(
  provider: ProviderId,
  creds: ProviderCredentials
): Promise<ProviderHealth> {
  const started = Date.now();
  try {
    if (provider === 'ollama') {
      const base = (creds.ollamaUrl || 'http://127.0.0.1:11434').replace(/\/$/, '');
      const res = await fetchJsonWithTimeout(`${base}/api/tags`, { redirect: 'error' }, 2500);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { models?: Array<{ name: string; remote_host?: string; remote_model?: string }> };
      const models = (data.models || []).map((m) => m.name);
      return {
        provider,
        status: models.length > 0 ? 'online' : 'degraded',
        latencyMs: Date.now() - started,
        discoveredModels: models,
        remoteModels: (data.models || []).filter((m) => m.remote_host || m.remote_model).map((m) => m.name),
        detail: models.length > 0 ? `${models.length} local model(s) ready` : 'Ollama running, no models pulled yet',
        mode: 'local',
      };
    }

    if (provider === 'lmstudio') {
      const live = await resolveLiveLmStudio(creds.lmstudioUrl);
      if (live) {
        const portLabel = live.baseUrl.split(':').pop();
        // Best for chat first: Settings shows the first as the one Hollo uses
        const chatModels = rankLocalChatModels(live.models);
        const ordered = chatModels.length > 0 ? chatModels : live.models;
        return {
          provider,
          status: 'online',
          latencyMs: Date.now() - started,
          discoveredModels: ordered,
          detail:
            ordered.length > 0
              ? `${ordered.length} model(s) ready on :${portLabel}`
              : `LM Studio online on :${portLabel}`,
          mode: 'local',
        };
      }
      const lmsBin = resolveCliBinary('lms');
      return {
        provider,
        status: 'offline',
        latencyMs: Date.now() - started,
        discoveredModels: [],
        detail: lmsBin
          ? 'LM Studio Server OFF — click "Start LM Studio" or run `lms server start`'
          : 'LM Studio server not running',
        mode: 'local',
      };
    }

    if (provider === 'openrouter') {
      if (!creds.openrouterApiKey) {
        return {
          provider,
          status: 'unconfigured',
          discoveredModels: [],
          detail: 'Add OpenRouter API key in System Settings',
          mode: 'api',
        };
      }
      try {
        const res = await fetchJsonWithTimeout(
          'https://openrouter.ai/api/v1/auth/key',
          {
            headers: {
              Authorization: `Bearer ${creds.openrouterApiKey}`,
            },
          },
          3500
        );
        if (!res.ok) {
          return {
            provider,
            status: 'degraded',
            latencyMs: Date.now() - started,
            discoveredModels: [DEFAULT_FREE_OPENROUTER_MODEL],
            detail: `OpenRouter key check HTTP ${res.status}`,
            mode: 'api',
          };
        }
        const discovered = await openRouterModelList(creds);
        return {
          provider,
          status: 'online',
          latencyMs: Date.now() - started,
          discoveredModels: discovered,
          detail: 'Free models only',
          mode: 'api',
        };
      } catch {
        return {
          provider,
          status: 'online',
          latencyMs: Date.now() - started,
          discoveredModels: await openRouterModelList(creds),
          detail: 'OpenRouter API key configured',
          mode: 'api',
        };
      }
    }

    if (provider === 'claude') {
      if (creds.anthropicApiKey && !creds.preferClaudeCli) {
        return {
          provider,
          status: 'online',
          latencyMs: Date.now() - started,
          discoveredModels: CLAUDE_MODELS.filter((m) => m.startsWith('claude-')),
          detail: 'Anthropic API key configured',
          mode: 'api',
        };
      }
      const claudeBin = resolveCliBinary(creds.claudeCliPath, ['claude']);
      if (claudeBin) {
        try {
          const { stdout } = await execCli(claudeBin, ['--version'], { timeout: 2500, env: buildExecEnv() });
          return {
            provider,
            status: 'online',
            latencyMs: Date.now() - started,
            discoveredModels: CLAUDE_MODELS,
            detail: `Claude CLI ready (${stdout.trim().slice(0, 32)})`,
            mode: 'cli',
          };
        } catch {
          // fall through
        }
      }
      if (creds.anthropicApiKey) {
        return {
          provider,
          status: 'online',
          latencyMs: Date.now() - started,
          discoveredModels: CLAUDE_MODELS.filter((m) => m.startsWith('claude-')),
          detail: 'Anthropic API key configured',
          mode: 'api',
        };
      }
      return {
        provider,
        status: 'unconfigured',
        discoveredModels: CLAUDE_MODELS,
        detail: 'Add Anthropic API key or verify Claude CLI path',
        mode: 'cli',
      };
    }

    if (provider === 'codex') {
      const codexModels = readCodexCachedModels();
      if (creds.openaiApiKey && !creds.preferCodexCli) {
        return {
          provider,
          status: 'online',
          latencyMs: Date.now() - started,
          discoveredModels: codexModels,
          detail: 'OpenAI / Codex API key configured',
          mode: 'api',
        };
      }
      const codexBin = resolveCliBinary(creds.codexCliPath, ['codex']);
      if (codexBin) {
        try {
          const { stdout } = await execCli(codexBin, ['--version'], { timeout: 2500, env: buildExecEnv() });
          return {
            provider,
            status: 'online',
            latencyMs: Date.now() - started,
            discoveredModels: codexModels,
            detail: `Codex CLI ready (${stdout.trim().slice(0, 32)})`,
            mode: 'cli',
          };
        } catch {
          // fall through
        }
      }
      if (creds.openaiApiKey) {
        return {
          provider,
          status: 'online',
          latencyMs: Date.now() - started,
          discoveredModels: codexModels,
          detail: 'OpenAI / Codex API key configured',
          mode: 'api',
        };
      }
      return {
        provider,
        status: 'unconfigured',
        discoveredModels: codexModels,
        detail: 'Codex CLI not in PATH — set binary path in System or add OpenAI API key',
        mode: 'cli',
      };
    }

    if (provider === 'gemini') {
      if (creds.geminiApiKey && !creds.preferAntigravityCli) {
        return {
          provider,
          status: 'online',
          latencyMs: Date.now() - started,
          discoveredModels: GEMINI_MODELS,
          detail: 'Gemini / Antigravity API key configured',
          mode: 'api',
        };
      }
      const cliBin = resolveCliBinary(creds.antigravityCliPath, ['gemini', 'agy']);
      if (cliBin) {
        try {
          const { stdout } = await execCli(cliBin, ['--version'], { timeout: 3000, env: buildExecEnv() });
          const binName = path.basename(cliBin);
          if (binName === 'gemini' && !geminiCliSignedIn()) {
            return {
              provider,
              status: 'unconfigured',
              latencyMs: Date.now() - started,
              discoveredModels: GEMINI_MODELS,
              detail: 'Gemini CLI is installed but not signed in — run `gemini` once in a terminal, or add a Gemini API key',
              mode: 'cli',
            };
          }
          return {
            provider,
            status: 'online',
            latencyMs: Date.now() - started,
            discoveredModels: GEMINI_MODELS,
            detail: `${binName} CLI ready (${stdout.trim().slice(0, 28)})`,
            mode: 'cli',
          };
        } catch {
          // fall through
        }
      }
      if (creds.geminiApiKey) {
        return {
          provider,
          status: 'online',
          latencyMs: Date.now() - started,
          discoveredModels: GEMINI_MODELS,
          detail: 'Gemini API key configured',
          mode: 'api',
        };
      }
      return {
        provider,
        status: 'unconfigured',
        discoveredModels: GEMINI_MODELS,
        detail: 'Add Gemini API key or set gemini/agy CLI path in System',
        mode: 'cli',
      };
    }
  } catch (err) {
    return {
      provider,
      status: 'offline',
      latencyMs: Date.now() - started,
      discoveredModels: [],
      detail: err instanceof Error ? err.message : 'Unavailable',
      mode: provider === 'ollama' || provider === 'lmstudio' ? 'local' : 'api',
    };
  }

  return {
    provider,
    status: 'offline',
    discoveredModels: [],
    detail: 'Unknown provider',
    mode: 'api',
  };
}

/**
 * Read a streamed HTTP response (SSE `data:` lines or newline-delimited JSON), forwarding each
 * text piece to onDelta and returning the full text.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
/** How long a streamed reply may stay silent: before its first piece (a local model may still be loading) and between pieces */
export function streamLimits(): { firstMs: number; idleMs: number } {
  const n = (v: string | undefined, d: number) => (Number(v) > 0 ? Number(v) : d);
  return { firstMs: n(process.env.HOLLO_STREAM_FIRST_MS, 120_000), idleMs: n(process.env.HOLLO_STREAM_IDLE_MS, 60_000) };
}

export async function readStreamText(res: Response, format: 'sse' | 'ndjson', pick: (json: any) => string | undefined, onDelta: (d: string) => void, meter?: TokenMeter): Promise<string> {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let full = '';
  let refusal = '';
  const handleLine = (rawLine: string) => {
    let line = rawLine.trim();
    if (!line) return;
    if (format === 'sse') {
      if (!line.startsWith('data:')) return;
      line = line.slice(5).trim();
      if (line === '[DONE]') return;
    }
    try {
      const json = JSON.parse(line);
      if (meter) absorbUsage(meter, json);
      // LM Studio answers 200 and then says in the stream that it refused
      if (json?.error) refusal = String(json.error.message || json.error);
      const piece = pick(json);
      if (piece) {
        full += piece;
        onDelta(piece);
      }
    } catch {
      // partial or non-JSON line — ignore
    }
  };
  // A stream that goes quiet (LM Studio busy loading another model, a stuck server) used to hang the
  // chat on "reading…" for good. Give up after a while so the router can try the next model.
  const limits = streamLimits();
  let gotAny = false;
  for (;;) {
    const waitMs = gotAny ? limits.idleMs : limits.firstMs;
    let timer: NodeJS.Timeout | undefined;
    const stalled = new Promise<'stalled'>((resolve) => { timer = setTimeout(() => resolve('stalled'), waitMs); });
    const next = await Promise.race([reader.read(), stalled]).finally(() => clearTimeout(timer));
    if (next === 'stalled') {
      reader.cancel().catch(() => {});
      throw new Error(`The model stopped answering (nothing for ${Math.round(waitMs / 1000)} s)`);
    }
    const { done, value } = next;
    if (done) break;
    gotAny = true;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    lines.forEach(handleLine);
  }
  if (buffer) handleLine(buffer);
  if (refusal && !full) throw new Error(refusal.slice(0, 240));
  return full;
}

/** Tokens a provider reported for one call (filled while the reply is read). */
export interface TokenMeter { in?: number; out?: number }

/**
 * Take the token counts out of any provider's reply (or stream chunk): Ollama (prompt_eval_count),
 * OpenAI-style (usage.prompt_tokens), Anthropic (usage.input_tokens, message_start / message_delta)
 * and Gemini (usageMetadata). Later chunks overwrite earlier ones. Returns the JSON unchanged.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function absorbUsage<T>(meter: TokenMeter, json: T): T {
  const j = json as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!j || typeof j !== 'object') return json;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined);
  if (num(j.prompt_eval_count) !== undefined || num(j.eval_count) !== undefined) {
    meter.in = num(j.prompt_eval_count) ?? meter.in;
    meter.out = num(j.eval_count) ?? meter.out;
  }
  const u = j.usage || j.message?.usage;
  if (u && typeof u === 'object') {
    const cached = (num(u.cache_read_input_tokens) || 0) + (num(u.cache_creation_input_tokens) || 0);
    const inTok = num(u.prompt_tokens) ?? (num(u.input_tokens) !== undefined ? (num(u.input_tokens) as number) + cached : undefined);
    const outTok = num(u.completion_tokens) ?? num(u.output_tokens);
    if (inTok !== undefined && (inTok > 0 || meter.in === undefined)) meter.in = inTok;
    if (outTok !== undefined) meter.out = outTok;
  }
  const g = j.usageMetadata;
  if (g && typeof g === 'object') {
    meter.in = num(g.promptTokenCount) ?? meter.in;
    const out = (num(g.candidatesTokenCount) || 0) + (num(g.thoughtsTokenCount) || 0);
    if (out) meter.out = out;
  }
  return json;
}

/** The CLIs you sign in to (Claude Code, Codex, Gemini): your plan pays, not the API. */
function ranViaCli(model: ModelConfig, creds: ProviderCredentials): boolean {
  if (model.provider === 'claude') return !creds.anthropicApiKey || Boolean(creds.preferClaudeCli);
  if (model.provider === 'codex') return !creds.openaiApiKey || Boolean(creds.preferCodexCli);
  if (model.provider === 'gemini') return !creds.geminiApiKey || Boolean(creds.preferAntigravityCli);
  return false;
}

/**
 * Ask one model. Every call (and every failure) is noted in the local usage log: which model,
 * tokens in/out, time and cost, never the text.
 */
export async function invokeModel(
  model: ModelConfig,
  messages: ProviderMessage[],
  creds: ProviderCredentials,
  discoveredOllamaModels?: string[],
  reasoningEffort: ReasoningEffort = 'medium',
  onDelta?: (delta: string) => void,
  options?: { lowLatency?: boolean; jsonOutput?: boolean; temperature?: number },
): Promise<ProviderInvokeResult> {
  const meter: TokenMeter = {};
  const started = Date.now();
  const inputText = messages.map((m) => m.content).join('\n');
  try {
    const result = await invokeModelInner(model, messages, creds, discoveredOllamaModels, reasoningEffort, onDelta, options, meter);
    recordModelCall({
      provider: model.provider, model: result.modelUsed || model.modelName, inputText, outputText: result.text, usage: meter,
      latencyMs: result.latencyMs, ok: Boolean(result.text), error: result.text ? undefined : 'empty answer', viaPlan: ranViaCli(model, creds),
    });
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // a model that isn't there at all (not installed, no key) didn't really get a call
    if (!/not installed|not configured|not reachable|free models only/i.test(message)) {
      recordModelCall({ provider: model.provider, model: model.modelName, inputText, outputText: '', usage: meter, latencyMs: Date.now() - started, ok: false, error: message, viaPlan: ranViaCli(model, creds) });
    }
    throw err;
  }
}

async function invokeModelInner(
  model: ModelConfig,
  messages: ProviderMessage[],
  creds: ProviderCredentials,
  discoveredOllamaModels: string[] | undefined,
  reasoningEffort: ReasoningEffort,
  /** When given, the reply is streamed and each new piece of text is passed here. */
  onDelta: ((delta: string) => void) | undefined,
  options: { lowLatency?: boolean; jsonOutput?: boolean; temperature?: number } | undefined,
  meter: TokenMeter,
): Promise<ProviderInvokeResult> {
  const started = Date.now();
  const streaming = Boolean(onDelta);

  if (model.provider === 'ollama') {
    const base = (creds.ollamaUrl || 'http://127.0.0.1:11434').replace(/\/$/, '');
    let chosenModel = model.modelName;
    if (model.modelName === BEST_LOCAL) {
      // "The best local model": whichever chat model this Ollama has
      const best = bestLocalChatModel(discoveredOllamaModels);
      if (!best) throw new Error('Ollama has no chat model installed');
      chosenModel = best;
    } else if (discoveredOllamaModels && discoveredOllamaModels.length > 0) {
      const base = model.modelName.split(':')[0];
      const match =
        discoveredOllamaModels.find((m) => m === model.modelName) ||
        discoveredOllamaModels.find((m) => m.split(':')[0] === base);
      if (!match) {
        // Never silently swap to an unrelated model (e.g. a coding model for chat) — let the router fall through.
        throw new Error(
          `Ollama model "${model.modelName}" is not installed (installed: ${discoveredOllamaModels.join(', ')})`
        );
      }
      chosenModel = match;
    }
    const ollamaStreaming = streaming || Boolean(options?.jsonOutput);
    const res = await fetchJsonWithTimeout(
      `${base}/api/chat`,
      {
        method: 'POST',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: chosenModel,
          messages,
          stream: ollamaStreaming,
          keep_alive: '30m',
          think: options?.lowLatency ? false : undefined,
          format: options?.jsonOutput ? 'json' : undefined,
          // Ollama's default context is small and silently truncates long system prompts + tool context
          options: { num_ctx: 16384, temperature: options?.temperature, num_predict: options?.jsonOutput ? 2400 : undefined },
        }),
      },
      90000
    );
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Ollama HTTP ${res.status}: ${errText.slice(0, 140)}`);
    }
    if (ollamaStreaming) {
      const text = await readStreamText(res, 'ndjson', (j) => j?.message?.content, (delta) => onDelta?.(delta), meter);
      return { text: stripThinking(text), modelUsed: chosenModel, latencyMs: Date.now() - started };
    }
    const data = absorbUsage(meter, await res.json()) as { message?: { content?: string } };
    return {
      text: stripThinking(data.message?.content || ''),
      modelUsed: chosenModel,
      latencyMs: Date.now() - started,
    };
  }

  if (model.provider === 'lmstudio') {
    const live = await resolveLiveLmStudio(creds.lmstudioUrl);
    if (!live) {
      throw new Error('LM Studio server is not reachable');
    }
    const best = model.modelName === BEST_LOCAL;
    let chosenModel = best ? await pickBestLmStudioModel(live.baseUrl, live.models) : pickLmStudioModel(model.modelName, live.models);
    const declared = declareActions(messages);
    const answer = async (name: string): Promise<string> => {
      // A model that can call functions is asked that way; the others write Hollo's action tags
      const asFunction = declared && (await lmStudioModels(live.baseUrl))?.find((m) => m.id === name)?.capabilities?.includes('tool_use') ? declared : null;
      const res = await fetchJsonWithTimeout(
        `${live.baseUrl}/v1/chat/completions`,
        {
          method: 'POST',
          redirect: 'error',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: name,
            messages: asFunction?.messages ?? messages,
            ...(asFunction ? { tools: asFunction.tools } : {}),
            temperature: options?.temperature ?? 0.7,
            stream: streaming,
            ...(streaming ? { stream_options: { include_usage: true } } : {}),
            // Gemma 4 / Qwen 3.5 are thinking models: without this they can spend the whole budget
            // "thinking" and return an empty answer. Only allow thinking for high-effort tasks.
            ...(reasoningEffort === 'high' ? {} : { reasoning_effort: 'none' }),
          }),
        },
        90000
      );
      if (!res.ok) throw new Error(`LM Studio HTTP ${res.status}: ${(await res.text().catch(() => '')).slice(0, 240)}`);
      const calls: ToolCall[] = [];
      let text: string;
      if (onDelta) {
        text = await readStreamText(res, 'sse', (j) => {
          collectToolCalls(calls, j?.choices?.[0]?.delta?.tool_calls);
          return j?.choices?.[0]?.delta?.content;
        }, onDelta, meter);
      } else {
        const data = absorbUsage(meter, await res.json()) as { choices?: Array<{ message?: { content?: string; tool_calls?: ToolCall[] } }> };
        const message = data.choices?.[0]?.message;
        calls.push(...(message?.tool_calls || []));
        text = message?.content || '';
      }
      return [stripThinking(text), toolCallsToTags(calls)].filter(Boolean).join('\n');
    };
    // Load it to stay (not just for this request), so the next one does not wait for it to load.
    // LM Studio refusing it for memory is handled below, the same as when a request loads it
    await keepLoaded(live.baseUrl, chosenModel);
    // Not enough memory. A model that is loaded and refused one prompt (memory is tight for a moment,
    // e.g. another local model is starting): wait and ask it again, don't swap it out. One that could
    // not load: another model only if it is already in memory, never one loaded now at its full context.
    const refused = new Set<string>();
    let tries = 0;
    for (;;) {
      try {
        return { text: await answer(chosenModel), modelUsed: chosenModel, latencyMs: Date.now() - started };
      } catch (err) {
        if (!best || !LMS_LOAD_REFUSED.test(err instanceof Error ? err.message : '')) throw err;
        refused.add(chosenModel);
        const loaded = await loadedLmStudioModels(live.baseUrl);
        const next = loaded?.has(chosenModel) ? undefined : await pickBestLmStudioModel(live.baseUrl, live.models, loaded);
        const plan = onMemoryRefusal(chosenModel, loaded, tries, next && !refused.has(next) ? next : undefined);
        if (plan.retryAfterMs !== undefined) {
          tries++;
          console.warn(`[lmstudio] ${chosenModel} has no memory for this prompt now; asking again in ${plan.retryAfterMs / 1000} s`);
          await new Promise((r) => setTimeout(r, plan.retryAfterMs));
          continue;
        }
        if (!plan.switchTo) throw err;
        lmsLoadFailedUntil.set(chosenModel, Date.now() + LMS_LOAD_COOLDOWN_MS);
        console.warn(`[lmstudio] ${chosenModel} could not load; using ${plan.switchTo}, already in memory, for ${LMS_LOAD_COOLDOWN_MS / 60_000} min`);
        chosenModel = plan.switchTo;
      }
    }
  }

  if (model.provider === 'openrouter') {
    if (!creds.openrouterApiKey) {
      throw new Error('OpenRouter API key is not configured');
    }
    // The free model the user picked in Settings → Models replaces the default one
    const chosen = creds.openrouterCustomModel?.trim();
    const targetModel = model.id === 'openrouter:free' && chosen && isFreeOpenRouterModel(chosen) ? chosen : model.modelName;
    if (!isFreeOpenRouterModel(targetModel)) {
      throw new Error(`OpenRouter is set to free models only — "${targetModel}" is a paid model`);
    }

    const res = await fetchJsonWithTimeout(
      'https://openrouter.ai/api/v1/chat/completions',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${creds.openrouterApiKey}`,
          'HTTP-Referer': 'https://orion.local',
          'X-Title': 'Hollo Personal Assistant',
        },
        body: JSON.stringify({
          model: targetModel,
          // Free models get rate-limited upstream now and then: OpenRouter moves on to these by itself
          ...(targetModel.endsWith(':free') ? { models: [targetModel, ...OPENROUTER_FREE_BACKUPS.filter((m) => m !== targetModel)] } : {}),
          messages,
          temperature: 0.6,
          stream: streaming,
          ...(streaming ? { stream_options: { include_usage: true } } : {}),
        }),
      },
      60000
    );
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`OpenRouter HTTP ${res.status}: ${body.slice(0, 140)}`);
    }
    if (onDelta) {
      const text = await readStreamText(res, 'sse', (j) => j?.choices?.[0]?.delta?.content, onDelta, meter);
      return { text: stripThinking(text).trim(), modelUsed: targetModel, latencyMs: Date.now() - started };
    }
    const data = absorbUsage(meter, await res.json()) as {
      model?: string;
      choices?: Array<{ message?: { content?: string } }>;
    };
    return {
      text: stripThinking(data.choices?.[0]?.message?.content || '').trim(),
      modelUsed: data.model || targetModel,
      latencyMs: Date.now() - started,
    };
  }

  if (model.provider === 'claude') {
    if (creds.anthropicApiKey && !creds.preferClaudeCli) {
      const systemMsg = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
      const chatMsgs = messages
        .filter((m) => m.role !== 'system')
        .map((m) => ({ role: m.role, content: m.content }));
      const res = await fetchJsonWithTimeout(
        'https://api.anthropic.com/v1/messages',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': creds.anthropicApiKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model: CLAUDE_API_IDS[model.modelName] || model.modelName,
            max_tokens: 4096,
            system: systemMsg || undefined,
            messages: chatMsgs,
            stream: streaming,
          }),
        },
        60000
      );
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`Anthropic API HTTP ${res.status}: ${body.slice(0, 140)}`);
      }
      if (onDelta) {
        const text = await readStreamText(
          res,
          'sse',
          (j) => (j?.type === 'content_block_delta' ? j?.delta?.text : undefined),
          onDelta, meter
        );
        return { text: text.trim(), modelUsed: model.modelName, latencyMs: Date.now() - started };
      }
      const data = absorbUsage(meter, await res.json()) as { content?: Array<{ type: string; text?: string }> };
      const text = (data.content || [])
        .filter((c) => c.type === 'text')
        .map((c) => c.text || '')
        .join('\n')
        .trim();
      return { text, modelUsed: model.modelName, latencyMs: Date.now() - started };
    }

    const claudeBin = resolveCliBinary(creds.claudeCliPath, ['claude']);
    if (claudeBin) {
      const combinedPrompt = messages
        .map((m) => `${m.role.toUpperCase()}: ${m.content}`)
        .join('\n\n');
      // Let Claude use its own web search/reading for research — far better than scraped snippets.
      // (Read-only tools; no file or shell access is granted.)
      const cliArgs = ['-p', combinedPrompt, '--output-format', 'text', '--allowedTools', 'WebSearch,WebFetch'];
      if (model.modelName && model.modelName !== 'claude-cli') {
        cliArgs.push('--model', model.modelName);
      }
      const stdout = await runCli(claudeBin, cliArgs);
      onDelta?.(stdout.trim());
      return { text: stdout.trim(), modelUsed: model.modelName || 'claude-cli', latencyMs: Date.now() - started };
    }

    throw new Error('Claude is not configured (set Anthropic API key or Claude CLI path)');
  }

  if (model.provider === 'codex') {
    if (creds.openaiApiKey && !creds.preferCodexCli) {
      const res = await fetchJsonWithTimeout(
        'https://api.openai.com/v1/chat/completions',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${creds.openaiApiKey}`,
          },
          body: JSON.stringify({
            model: model.modelName,
            messages,
            temperature: 0.5,
            stream: streaming,
            ...(streaming ? { stream_options: { include_usage: true } } : {}),
          }),
        },
        60000
      );
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`OpenAI API HTTP ${res.status}: ${body.slice(0, 140)}`);
      }
      if (onDelta) {
        const text = await readStreamText(res, 'sse', (j) => j?.choices?.[0]?.delta?.content, onDelta, meter);
        return { text: text.trim(), modelUsed: model.modelName, latencyMs: Date.now() - started };
      }
      const data = absorbUsage(meter, await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      return {
        text: data.choices?.[0]?.message?.content?.trim() || '',
        modelUsed: model.modelName,
        latencyMs: Date.now() - started,
      };
    }

    const codexBin = resolveCliBinary(creds.codexCliPath, ['codex']);
    if (codexBin) {
      const combinedPrompt = messages
        .map((m) => `${m.role.toUpperCase()}: ${m.content}`)
        .join('\n\n');
      const cliArgs = ['exec'];
      if (model.modelName && model.modelName !== 'codex-cli') {
        cliArgs.push('-m', model.modelName);
      }
      cliArgs.push('-c', `model_reasoning_effort="${reasoningEffort}"`, combinedPrompt);
      const stdout = await runCli(codexBin, cliArgs);
      onDelta?.(stdout.trim());
      return {
        text: stdout.trim(),
        modelUsed: `${model.modelName || 'codex-cli'} (${reasoningEffort})`,
        latencyMs: Date.now() - started,
      };
    }

    throw new Error('Codex / OpenAI is not configured (set OpenAI API key or Codex CLI path)');
  }

  if (model.provider === 'gemini') {
    if (creds.geminiApiKey && !creds.preferAntigravityCli) {
      const systemText = messages
        .filter((m) => m.role === 'system')
        .map((m) => m.content)
        .join('\n\n');
      const contents = messages
        .filter((m) => m.role !== 'system')
        .map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }],
        }));
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model.modelName
      )}:${streaming ? 'streamGenerateContent?alt=sse&' : 'generateContent?'}key=${encodeURIComponent(creds.geminiApiKey)}`;
      const res = await fetchJsonWithTimeout(
        endpoint,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: systemText ? { parts: [{ text: systemText }] } : undefined,
            contents,
          }),
        },
        60000
      );
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`Gemini API HTTP ${res.status}: ${body.slice(0, 140)}`);
      }
      if (onDelta) {
        const text = await readStreamText(
          res,
          'sse',
          (j) => (j?.candidates?.[0]?.content?.parts || []).map((p: { text?: string }) => p.text || '').join(''),
          onDelta, meter
        );
        return { text: text.trim(), modelUsed: model.modelName, latencyMs: Date.now() - started };
      }
      const data = absorbUsage(meter, await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = (data.candidates?.[0]?.content?.parts || [])
        .map((p) => p.text || '')
        .join('\n')
        .trim();
      return { text, modelUsed: model.modelName, latencyMs: Date.now() - started };
    }

    const geminiBin = resolveCliBinary(creds.antigravityCliPath, ['gemini', 'agy']);
    if (geminiBin) {
      const combinedPrompt = messages
        .map((m) => `${m.role.toUpperCase()}: ${m.content}`)
        .join('\n\n');
      const cliArgs = ['-p', combinedPrompt];
      if (model.modelName && !model.modelName.endsWith('-cli')) {
        cliArgs.unshift('-m', model.modelName);
      }
      const stdout = await runCli(geminiBin, cliArgs);
      onDelta?.(stdout.trim());
      return {
        text: stdout.trim(),
        modelUsed: model.modelName || `${path.basename(geminiBin)}-cli`,
        latencyMs: Date.now() - started,
      };
    }

    throw new Error('Gemini / Antigravity is not configured (set Gemini API key or gemini/agy CLI path)');
  }

  throw new Error(`Unsupported provider: ${model.provider}`);
}

/**
 * Local text embeddings via LM Studio (e.g. nomic-embed-text). Used by Hollo's memory to recall
 * what is relevant. Returns null when no embedding model is available.
 */
export async function embedTexts(texts: string[], state: HolloAppState, kind: 'query' | 'document'): Promise<number[][] | null> {
  if (texts.length === 0) return [];
  const canEmbedLocally = () => state.modelRoutingMode !== 'cloud_only' && hasLocalModelEndpoint(state, 'lmstudio');
  if (!canEmbedLocally()) return null;
  const live = await resolveLiveLmStudio(state.credentials.lmstudioUrl);
  const model = live?.models.find((m) => /embed/i.test(m));
  if (!live || !model || !canEmbedLocally()) return null;
  // nomic models expect a task prefix
  const prefix = /nomic/i.test(model) ? (kind === 'query' ? 'search_query: ' : 'search_document: ') : '';
  // Loaded on purpose: when LM Studio loads it by itself, it unloads the chat model to make room
  await keepLoaded(live.baseUrl, model);
  try {
    const res = await fetchJsonWithTimeout(
      `${live.baseUrl}/v1/embeddings`,
      { method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model, input: texts.map((t) => prefix + t) }) },
      30000
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { data?: Array<{ embedding: number[]; index: number }> };
    const out = (data.data || []).sort((a, b) => a.index - b.index).map((d) => d.embedding);
    return out.length === texts.length ? out : null;
  } catch {
    return null;
  }
}
