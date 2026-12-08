/**
 * The local usage log: one JSON line per model call, in <userData>/usage/YYYY-MM.jsonl.
 * Which model, for which feature, tokens in/out, time and cost. Never the prompt or the answer.
 *
 * Which feature a call belongs to comes from `withUsage({ feature })` around the work (it follows
 * the async calls inside it), else from the file that asked for the model.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'fs';
import path from 'path';
import type { HolloAppState } from '../types';
import { buildUsageReport, estimateTokens, priceCall, usageCsv, type UsageEvent, type UsageFeature, type UsageReport, type UsageReportOptions, type UsageStep } from './usageStats';

export interface UsageTag {
  feature?: UsageFeature;
  /** The router's rule category (chat, research, coding…) */
  route?: string;
  step?: UsageStep;
}

const context = new AsyncLocalStorage<UsageTag>();

/** Runs `fn` with these tags on every model call made inside it (merged over the outer ones). */
export function withUsage<T>(tag: UsageTag, fn: () => T): T {
  const outer = context.getStore();
  return context.run({ ...outer, ...Object.fromEntries(Object.entries(tag).filter(([, v]) => v !== undefined)) }, fn);
}

export const currentUsageTag = (): UsageTag => context.getStore() ?? {};

/** The file that asked for the model → the feature (when nothing tagged the call). */
const FILE_FEATURES: Array<[RegExp, UsageFeature]> = [
  [/helperRunner|[/\\]helpers\./, 'helpers'],
  [/watchRunner|[/\\]watches\./, 'watches'],
  [/morning/, 'brief'],
  [/scheduler|automation/, 'routines'],
  [/vision/, 'vision'],
  [/attachments/, 'files'],
  [/brain|wiki|memory/i, 'memory'],
  [/topics|recommendations|widgetData|discover|feeds/i, 'discover'],
  [/inbox|whatsapp|telegram/i, 'messages'],
  [/meeting/i, 'meetings'],
  [/coding|workshop|agent/i, 'coding'],
  [/deepResearch/, 'research'],
  [/plugin|spaces/i, 'plugins'],
  [/english/i, 'english'],
  [/[/\\]voice[/\\]stt|localWhisper/, 'stt'],
  [/[/\\]voice[/\\]tts/, 'tts'],
];

export function featureFromStack(stack = new Error().stack || ''): UsageFeature {
  const files = stack.split('\n').slice(1).map((l) => (l.match(/\(?([^()\s]+\.(?:js|ts|cjs|mjs)):\d+:\d+\)?\s*$/) || [])[1]).filter((f): f is string => Boolean(f));
  for (const file of files) {
    if (/usageLog|usageStats|modelRouter|providers|node:|node_modules/.test(file)) continue;
    const hit = FILE_FEATURES.find(([re]) => re.test(file));
    if (hit) return hit[1];
  }
  return 'chat';
}

// ---------- the file ----------

let dir: string | null = null;
let pending: string[] = [];
let flushTimer: NodeJS.Timeout | null = null;
/** Calls kept in memory since the app started (the report reads the files, then these) */
let recent: UsageEvent[] = [];

/** Where the log lives; until this is called nothing is written (tests, preview). */
export function initUsageLog(folder: string): void {
  dir = folder;
  try { fs.mkdirSync(dir, { recursive: true }); } catch { /* reported on write */ }
}

const fileFor = (t: number) => {
  const d = new Date(t);
  return path.join(dir as string, `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}.jsonl`);
};

function flush(): void {
  flushTimer = null;
  if (!dir || !pending.length) return;
  const lines = pending;
  pending = [];
  // group by month file (a batch can straddle midnight at month end)
  const byFile = new Map<string, string[]>();
  for (const line of lines) {
    const at = Number(line.slice(6, line.indexOf(',')));
    const f = fileFor(Number.isFinite(at) ? at : Date.now());
    byFile.set(f, [...(byFile.get(f) || []), line]);
  }
  for (const [f, ls] of byFile) {
    try { fs.appendFileSync(f, `${ls.join('\n')}\n`); } catch (err) { console.warn('[Hollo usage] could not write the log:', err); }
  }
}

/** Write what's waiting now (app quitting). */
export function flushUsageLog(): void {
  if (flushTimer) clearTimeout(flushTimer);
  flush();
}

/** Note one finished call. Cost is worked out here from the tokens. */
export function recordUsage(e: Omit<UsageEvent, 'costUsd' | 'apiCostUsd' | 'feature'> & { feature?: UsageFeature }): UsageEvent {
  const tag = currentUsageTag();
  const ev: UsageEvent = {
    ...e,
    feature: e.feature || tag.feature || featureFromStack(),
    route: e.route ?? tag.route,
    step: e.step ?? tag.step,
    costUsd: 0,
  };
  Object.assign(ev, priceCall(ev));
  if (!ev.route) delete ev.route;
  if (!ev.step || ev.step === 'main') delete ev.step;
  if (!ev.estimated) delete ev.estimated;
  if (!ev.viaPlan) { delete ev.viaPlan; delete ev.apiCostUsd; }
  if (ev.error) ev.error = ev.error.slice(0, 140);
  recent.push(ev);
  if (recent.length > 5000) recent = recent.slice(-4000);
  if (dir) {
    // `at` first, so flush() can find the month without parsing
    const { at, ...rest } = ev;
    pending.push(JSON.stringify({ at, ...rest }));
    if (!flushTimer) flushTimer = setTimeout(flush, 2000);
  }
  return ev;
}

/** A model call: tokens from the provider when it reported them, else counted from the text. */
export function recordModelCall(c: {
  provider: string;
  model: string;
  kind?: UsageEvent['kind'];
  inputText: string;
  outputText: string;
  usage?: { in?: number; out?: number } | null;
  latencyMs: number;
  ok: boolean;
  error?: string;
  viaPlan?: boolean;
  feature?: UsageFeature;
  /** Added to the counted input when the model didn't report tokens (pictures) */
  estimatedExtraIn?: number;
}): UsageEvent {
  const reported = Boolean(c.usage && (c.usage.in || c.usage.out));
  return recordUsage({
    at: Date.now(),
    provider: c.provider,
    model: c.model,
    kind: c.kind || 'text',
    feature: c.feature,
    tokensIn: reported ? c.usage?.in || 0 : estimateTokens(c.inputText) + (c.estimatedExtraIn || 0),
    tokensOut: reported ? c.usage?.out || 0 : c.ok ? estimateTokens(c.outputText) : 0,
    estimated: !reported,
    latencyMs: c.latencyMs,
    ok: c.ok,
    error: c.error,
    viaPlan: c.viaPlan,
  });
}

// ---------- reading ----------

function readMonth(file: string): UsageEvent[] {
  try {
    return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).flatMap((l) => {
      try {
        const e = JSON.parse(l) as UsageEvent;
        return typeof e.at === 'number' && e.provider ? [e] : [];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
}

/** Every logged call from `since` on (files plus what hasn't been written yet). */
export function readUsage(since = 0): UsageEvent[] {
  const fromFiles: UsageEvent[] = [];
  if (dir) {
    let names: string[] = [];
    try { names = fs.readdirSync(dir).filter((n) => /^\d{4}-\d{2}\.jsonl$/.test(n)).sort(); } catch { /* none yet */ }
    const sinceKey = since ? fileFor(since).slice(-13) : '';
    for (const n of names) if (!sinceKey || n >= sinceKey) fromFiles.push(...readMonth(path.join(dir, n)));
    // what's still waiting to be written
    for (const l of pending) { try { fromFiles.push(JSON.parse(l)); } catch { /* skip */ } }
    return fromFiles.filter((e) => e.at >= since);
  }
  return recent.filter((e) => e.at >= since);
}

/** The Usage screen's report: reads two periods back (for the comparison). */
export function usageReport(opts: UsageReportOptions, referenceModel?: { provider: string; model: string }): UsageReport {
  const now = opts.now ?? Date.now();
  const lookback = opts.range === 'month' ? 70 : opts.range === 'week' ? 16 : 3;
  const since = new Date(now);
  since.setDate(since.getDate() - lookback - (opts.offset ?? 0) * (opts.range === 'month' ? 31 : opts.range === 'week' ? 7 : 1));
  const events = readUsage(since.getTime());
  const report = buildUsageReport(events, { ...opts, now, referenceModel });
  // "nothing yet" means nothing ever, not just nothing lately
  if (events.length === 0) report.empty = !hasAnyUsage();
  return report;
}

function hasAnyUsage(): boolean {
  if (recent.length) return true;
  if (!dir) return false;
  try { return fs.readdirSync(dir).some((n) => n.endsWith('.jsonl')); } catch { return false; }
}

/** The model and voice providers set up in Settings: an enabled model and a key or a CLI to reach it. */
export function connectedProviders(state: Pick<HolloAppState, 'models' | 'credentials' | 'voice'>): string[] {
  const c = state.credentials || ({} as HolloAppState['credentials']);
  const enabled = new Set((state.models || []).filter((m) => m.enabled).map((m) => m.provider));
  const reach: Record<string, boolean> = {
    lmstudio: true,
    ollama: true,
    claude: Boolean(c.anthropicApiKey || c.claudeCliPath),
    codex: Boolean(c.openaiApiKey || c.codexCliPath),
    gemini: Boolean(c.geminiApiKey || c.antigravityCliPath),
    openrouter: Boolean(c.openrouterApiKey),
  };
  const out: string[] = [...enabled].filter((p) => reach[p]);
  if (c.azureSpeechKey && c.azureSpeechRegion) out.push('azure');
  if (c.elevenLabsApiKey) out.push('elevenlabs');
  return out;
}

export const usageCsvAll = () => usageCsv(readUsage(0));
