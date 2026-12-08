/**
 * Model usage: what one call looks like in the local usage log, what it costs, and the reports the
 * Usage screen shows (day / week / month, by model, by feature, by route). Pure: no Node, no files,
 * so the screen (and its preview) can use the same code as the app.
 *
 * Nothing from the conversation is ever stored here: only which model ran, for what, how many
 * tokens, how long it took and what it cost.
 */

/** Where a call came from: the app's features, for the "what uses your models" split. */
export type UsageFeature =
  | 'chat' | 'voice' | 'brief' | 'routines' | 'watches' | 'helpers' | 'vision' | 'files' | 'memory'
  | 'discover' | 'messages' | 'meetings' | 'coding' | 'research' | 'plugins' | 'english' | 'stt' | 'tts' | 'other';

export const FEATURE_LABELS: Record<UsageFeature, string> = {
  chat: 'Chat',
  voice: 'Voice chat',
  brief: 'Morning brief',
  routines: 'Routines',
  watches: 'Watches',
  helpers: 'Helpers',
  vision: 'Pictures',
  files: 'Files',
  memory: 'Memory',
  discover: 'Discover',
  messages: 'Messages',
  meetings: 'Meetings',
  coding: 'Coding jobs',
  research: 'Deep research',
  plugins: 'Plugins',
  english: 'English practice',
  stt: 'Listening',
  tts: 'Speaking',
  other: 'Other',
};

/** What kind of work the call was */
export type UsageKind = 'text' | 'vision' | 'agent' | 'stt' | 'tts';

/** How the router got to this model: the first choice, a retry with more context, a stronger model after a weak answer, or the next one after a failure. */
export type UsageStep = 'main' | 'retry' | 'escalation' | 'fallback';

export interface UsageEvent {
  /** When the call ended (ms) */
  at: number;
  /** ollama | lmstudio | claude | codex | gemini | openrouter | whisper | azure | edge | kokoro | elevenlabs | openai … */
  provider: string;
  model: string;
  feature: UsageFeature;
  kind: UsageKind;
  /** The routing rule's category for this message (chat, research, coding…), when the router picked the model */
  route?: string;
  step?: UsageStep;
  tokensIn: number;
  tokensOut: number;
  /** Tokens counted from the text (the model didn't report them) */
  estimated?: boolean;
  latencyMs: number;
  ok: boolean;
  error?: string;
  /** What this call cost you (0 on this computer, on free models, and on a subscription) */
  costUsd: number;
  /** Ran through a CLI you sign in to (Claude Code, Codex, Gemini): paid by your plan, not per token */
  viaPlan?: boolean;
  /** What the same call would have cost on the pay-per-token API (subscription calls) */
  apiCostUsd?: number;
  /** Speech: seconds of audio heard */
  audioSec?: number;
  /** Speech: characters spoken */
  chars?: number;
}

// ---------- Where it ran ----------

export const LOCAL_PROVIDERS = new Set(['ollama', 'lmstudio', 'whisper', 'kokoro', 'local']);
export const isLocalUsage = (e: Pick<UsageEvent, 'provider'>) => LOCAL_PROVIDERS.has(e.provider);

const PROVIDER_LABELS: Record<string, string> = {
  ollama: 'Ollama', lmstudio: 'LM Studio', claude: 'Claude', codex: 'OpenAI', gemini: 'Gemini', openrouter: 'OpenRouter',
  whisper: 'Whisper', kokoro: 'Kokoro', azure: 'Azure Speech', edge: 'Edge voices', elevenlabs: 'ElevenLabs', openai: 'OpenAI',
  server: 'Speech server', voicestudio: 'Voice Studio', antigravity: 'Antigravity', local: 'This computer',
};
export const providerLabel = (p: string) => PROVIDER_LABELS[p] || p;

/** A short, readable model name: "google/gemma-4-12b" → "Gemma 4 12B", "claude-sonnet-5-5" → "Claude Sonnet 5.5" */
export function modelLabel(model: string): string {
  let m = (model || '').trim();
  if (!m) return 'Unknown';
  m = m.replace(/\s*\((low|medium|high)\)$/i, '').replace(/:free$/, '').replace(/^.*\//, '').replace(/[-_](instruct|it|gguf|mlx|q\d.*|latest)$/gi, '');
  if (/^(sonnet|opus|haiku|fable)$/i.test(m)) m = `claude-${m}`;
  if (m === 'claude-cli') return 'Claude Code';
  if (m === 'codex-cli') return 'Codex';
  const words = m.split(/[-_: ]+/).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const next = words[i + 1];
    // "5-5" → "5.5", "2-5" → "2.5"
    if (/^\d$/.test(w) && next && /^\d$/.test(next)) { out.push(`${w}.${next}`); i++; continue; }
    if (/^\d+(\.\d+)?b$/i.test(w)) { out.push(w.toUpperCase()); continue; }
    if (/^gpt$/i.test(w)) { out.push('GPT'); continue; }
    out.push(/^\d/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1));
  }
  return out.join(' ').replace(/^GPT (\d)/, 'GPT-$1');
}

const TTS_NAMES: Record<string, string> = { azure: 'Azure voices', kokoro: 'Kokoro voices', edge: 'Edge voices', elevenlabs: 'ElevenLabs', openai: 'OpenAI voices', gemini: 'Gemini voices', voicestudio: 'Voice Studio' };
const STT_NAMES: Record<string, string> = { whisper: 'Whisper', azure: 'Azure listening', openai: 'OpenAI Whisper', server: 'Speech server' };

/** The name a call's model is shown under: speech engines by engine, not by voice id. */
export function displayModel(e: Pick<UsageEvent, 'provider' | 'model' | 'kind'>): string {
  if (e.kind === 'tts') return TTS_NAMES[e.provider] || `${providerLabel(e.provider)} voice`;
  if (e.kind === 'stt') return STT_NAMES[e.provider] || providerLabel(e.provider);
  return modelLabel(e.model);
}

// ---------- Prices ----------

/** USD per million tokens, list prices (Dec 2026). A model that isn't listed counts as unpriced (0), never guessed high. */
const TOKEN_PRICES: Array<{ provider: string; match: RegExp; in: number; out: number }> = [
  // Anthropic
  { provider: 'claude', match: /fable|mythos/i, in: 8, out: 40 },
  { provider: 'claude', match: /opus/i, in: 4, out: 20 },
  { provider: 'claude', match: /sonnet/i, in: 2, out: 10 },
  { provider: 'claude', match: /haiku-4/i, in: 1, out: 5 },
  { provider: 'claude', match: /haiku/i, in: 0.1, out: 0.5 },
  { provider: 'claude', match: /claude-cli|^$/i, in: 2, out: 10 },
  // Google
  { provider: 'gemini', match: /flash-lite/i, in: 0.1, out: 0.4 },
  { provider: 'gemini', match: /3.*flash/i, in: 0.5, out: 3 },
  { provider: 'gemini', match: /flash/i, in: 0.3, out: 2.5 },
  { provider: 'gemini', match: /3.*pro/i, in: 2, out: 12 },
  { provider: 'gemini', match: /pro/i, in: 1.25, out: 10 },
  // OpenAI
  { provider: 'codex', match: /nano/i, in: 0.1, out: 0.4 },
  { provider: 'codex', match: /4\.1-mini|4o-mini/i, in: 0.4, out: 1.6 },
  { provider: 'codex', match: /5[.\d]*-mini/i, in: 0.25, out: 2 },
  { provider: 'codex', match: /gpt-5|codex/i, in: 1.25, out: 10 },
  { provider: 'codex', match: /gpt-4\.1|gpt-4o/i, in: 2, out: 8 },
];

/** Speech: USD per million characters spoken, and per hour heard. */
const TTS_PER_M_CHARS: Record<string, number> = { azure: 15, openai: 15 };
const STT_PER_HOUR: Record<string, number> = { azure: 1, openai: 0.36 };

export function tokenPrice(provider: string, model: string): { in: number; out: number } | null {
  if (LOCAL_PROVIDERS.has(provider)) return { in: 0, out: 0 };
  if (provider === 'openrouter') return /:free$|^openrouter\/free$/.test(model) ? { in: 0, out: 0 } : null;
  const hit = TOKEN_PRICES.find((p) => p.provider === provider && p.match.test(model || ''));
  return hit ? { in: hit.in, out: hit.out } : null;
}

/** What a call costs, and what it would have cost on the API when your plan paid for it. */
export function priceCall(e: Pick<UsageEvent, 'provider' | 'model' | 'kind' | 'tokensIn' | 'tokensOut' | 'viaPlan' | 'chars' | 'audioSec'>): { costUsd: number; apiCostUsd?: number } {
  let usd = 0;
  if (e.kind === 'tts') usd = ((e.chars || 0) / 1e6) * (TTS_PER_M_CHARS[e.provider] || 0);
  else if (e.kind === 'stt') usd = ((e.audioSec || 0) / 3600) * (STT_PER_HOUR[e.provider] || 0);
  else {
    const p = tokenPrice(e.provider, e.model);
    usd = p ? (e.tokensIn / 1e6) * p.in + (e.tokensOut / 1e6) * p.out : 0;
  }
  return e.viaPlan ? { costUsd: 0, apiCostUsd: usd } : { costUsd: usd };
}

/** Tokens in text the model didn't count for us: ~4 characters a token in English, ~2.5 in Hebrew. */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  const hebrew = (text.match(/[֐-׿]/g) || []).length;
  return Math.max(1, Math.round(hebrew / 2.5 + (text.length - hebrew) / 4));
}

// ---------- Reports ----------

export type UsageRange = 'day' | 'week' | 'month';

export interface UsageTotals {
  calls: number;
  errors: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  /** What your subscription calls would have cost on the API */
  planApiUsd: number;
  localCalls: number;
  localTokens: number;
  /** What the local calls would have cost on the reference cloud model */
  localSavedUsd: number;
  avgLatencyMs: number;
  audioSec: number;
  chars: number;
}

export interface UsageSlice {
  key: string;
  label: string;
  sub?: string;
  local?: boolean;
  calls: number;
  tokens: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  planApiUsd: number;
  avgLatencyMs: number;
  errors: number;
  /** Speech: seconds heard / characters spoken */
  audioSec: number;
  chars: number;
  /** Share of all calls in the period, 0..1 */
  share: number;
  /** Share of this slice's calls that ran on this computer */
  localShare: number;
}

/** One place your models run (LM Studio, Gemini, Claude…), with its own models. */
export interface UsageSource {
  provider: string;
  label: string;
  group: 'local' | 'cloud' | 'voice';
  /** Set up in Settings (shown even when it wasn't used in this period) */
  connected: boolean;
  calls: number;
  tokens: number;
  costUsd: number;
  planApiUsd: number;
  avgLatencyMs: number;
  errors: number;
  audioSec: number;
  chars: number;
  share: number;
  viaPlan: boolean;
  models: UsageSlice[];
}

export interface UsageRoute {
  feature: UsageFeature;
  featureLabel: string;
  model: string;
  modelLabel: string;
  local: boolean;
  calls: number;
  share: number;
}

export interface UsageBucket {
  start: number;
  label: string;
  localTokens: number;
  cloudTokens: number;
  calls: number;
  costUsd: number;
}

export interface UsageReport {
  range: UsageRange;
  start: number;
  end: number;
  label: string;
  totals: UsageTotals;
  previous: UsageTotals;
  buckets: UsageBucket[];
  models: UsageSlice[];
  providers: UsageSlice[];
  /** Every place models run: the ones set up in Settings and any that were used */
  sources: UsageSource[];
  features: UsageSlice[];
  routes: UsageRoute[];
  steps: Record<UsageStep, number>;
  /** The router's rule categories (chat, research, coding…) by calls */
  categories: Array<{ key: string; calls: number; share: number }>;
  /** Cloud model used to price "saved by running locally" */
  referenceModel: string;
  /** Any events at all (to show the empty state) */
  empty: boolean;
}

const DAY = 86_400_000;

function startOfDay(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** The period that holds `now`, moved back `offset` periods (0 = this one). */
export function periodBounds(range: UsageRange, now: number, offset = 0, weekStart = 0): { start: number; end: number } {
  if (range === 'day') {
    const d = new Date(startOfDay(now));
    d.setDate(d.getDate() - offset);
    const e = new Date(d);
    e.setDate(e.getDate() + 1);
    return { start: d.getTime(), end: e.getTime() };
  }
  if (range === 'week') {
    const d = new Date(startOfDay(now));
    d.setDate(d.getDate() - ((d.getDay() - weekStart + 7) % 7) - offset * 7);
    const e = new Date(d);
    e.setDate(e.getDate() + 7);
    return { start: d.getTime(), end: e.getTime() };
  }
  const d = new Date(now);
  const s = new Date(d.getFullYear(), d.getMonth() - offset, 1);
  return { start: s.getTime(), end: new Date(s.getFullYear(), s.getMonth() + 1, 1).getTime() };
}

function periodLabel(range: UsageRange, start: number, now: number, weekStart: number, locale?: string): string {
  const cur = periodBounds(range, now, 0, weekStart).start;
  const prev = periodBounds(range, now, 1, weekStart).start;
  if (range === 'day') {
    if (start === cur) return 'Today';
    if (start === prev) return 'Yesterday';
    return new Date(start).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'short' });
  }
  if (range === 'week') {
    if (start === cur) return 'This week';
    if (start === prev) return 'Last week';
    const end = start + 6 * DAY;
    const f = (t: number) => new Date(t).toLocaleDateString(locale, { day: 'numeric', month: 'short' });
    return `${f(start)} – ${f(end)}`;
  }
  if (start === cur) return 'This month';
  return new Date(start).toLocaleDateString(locale, { month: 'long', year: 'numeric' });
}

const emptyTotals = (): UsageTotals => ({
  calls: 0, errors: 0, tokensIn: 0, tokensOut: 0, costUsd: 0, planApiUsd: 0, localCalls: 0, localTokens: 0, localSavedUsd: 0, avgLatencyMs: 0, audioSec: 0, chars: 0,
});

function totalsOf(events: UsageEvent[], ref: { in: number; out: number }): UsageTotals {
  const t = emptyTotals();
  let latency = 0;
  let timed = 0;
  for (const e of events) {
    t.calls++;
    if (!e.ok) t.errors++;
    t.tokensIn += e.tokensIn;
    t.tokensOut += e.tokensOut;
    t.costUsd += e.costUsd;
    t.planApiUsd += e.viaPlan ? e.apiCostUsd || 0 : 0;
    t.audioSec += e.audioSec || 0;
    t.chars += e.chars || 0;
    if (isLocalUsage(e)) {
      t.localCalls++;
      t.localTokens += e.tokensIn + e.tokensOut;
      if (e.kind === 'text' || e.kind === 'vision') t.localSavedUsd += (e.tokensIn / 1e6) * ref.in + (e.tokensOut / 1e6) * ref.out;
    }
    if (e.ok && e.latencyMs > 0 && e.kind !== 'agent') { latency += e.latencyMs; timed++; }
  }
  t.avgLatencyMs = timed ? Math.round(latency / timed) : 0;
  return t;
}

function slices(events: UsageEvent[], keyOf: (e: UsageEvent) => string, describe: (e: UsageEvent) => { label: string; sub?: string; local?: boolean }): UsageSlice[] {
  const map = new Map<string, { first: UsageEvent; list: UsageEvent[] }>();
  for (const e of events) {
    const k = keyOf(e);
    const hit = map.get(k);
    if (hit) hit.list.push(e);
    else map.set(k, { first: e, list: [e] });
  }
  const total = events.length || 1;
  return [...map.entries()]
    .map(([key, { first, list }]) => {
      const t = totalsOf(list, { in: 0, out: 0 });
      return {
        key,
        ...describe(first),
        calls: t.calls,
        tokens: t.tokensIn + t.tokensOut,
        tokensIn: t.tokensIn,
        tokensOut: t.tokensOut,
        costUsd: t.costUsd,
        planApiUsd: t.planApiUsd,
        avgLatencyMs: t.avgLatencyMs,
        errors: t.errors,
        audioSec: t.audioSec,
        chars: t.chars,
        share: t.calls / total,
        localShare: t.calls ? t.localCalls / t.calls : 0,
      };
    })
    .sort((a, b) => b.calls - a.calls || b.tokens - a.tokens);
}

function buckets(range: UsageRange, start: number, end: number, events: UsageEvent[], locale?: string): UsageBucket[] {
  const out: UsageBucket[] = [];
  if (range === 'day') {
    for (let h = 0; h < 24; h++) {
      const d = new Date(start);
      d.setHours(h);
      out.push({ start: d.getTime(), label: String(h).padStart(2, '0'), localTokens: 0, cloudTokens: 0, calls: 0, costUsd: 0 });
    }
  } else {
    for (let d = new Date(start); d.getTime() < end; d.setDate(d.getDate() + 1)) {
      const label = range === 'week' ? d.toLocaleDateString(locale, { weekday: 'short' }) : String(d.getDate());
      out.push({ start: d.getTime(), label, localTokens: 0, cloudTokens: 0, calls: 0, costUsd: 0 });
    }
  }
  for (const e of events) {
    let i = out.length - 1;
    while (i > 0 && out[i].start > e.at) i--;
    const b = out[i];
    const tokens = e.tokensIn + e.tokensOut;
    if (isLocalUsage(e)) b.localTokens += tokens;
    else b.cloudTokens += tokens;
    b.calls++;
    b.costUsd += e.costUsd;
  }
  return out;
}

export interface UsageReportOptions {
  range: UsageRange;
  now?: number;
  offset?: number;
  /** 0 = Sunday, 1 = Monday */
  weekStart?: number;
  locale?: string;
  /** The cloud model local calls are priced against for "saved" (default Claude Sonnet) */
  referenceModel?: { provider: string; model: string };
  /** Providers set up in Settings (e.g. ['lmstudio', 'gemini']): listed under Sources even when unused */
  connected?: string[];
}

/** The report for one day / week / month. `events` may hold more than the period: it is filtered here. */
export function buildUsageReport(events: UsageEvent[], opts: UsageReportOptions): UsageReport {
  const now = opts.now ?? Date.now();
  const weekStart = opts.weekStart ?? 0;
  const { start, end } = periodBounds(opts.range, now, opts.offset ?? 0, weekStart);
  const prevBounds = periodBounds(opts.range, now, (opts.offset ?? 0) + 1, weekStart);
  const refModel = opts.referenceModel ?? { provider: 'claude', model: 'sonnet' };
  const ref = tokenPrice(refModel.provider, refModel.model) ?? { in: 2, out: 10 };

  const inPeriod = events.filter((e) => e.at >= start && e.at < end).sort((a, b) => a.at - b.at);
  // The previous period only up to the same point, so "this week so far" compares fairly
  const elapsed = Math.min(now, end) - start;
  const prev = events.filter((e) => e.at >= prevBounds.start && e.at < Math.min(prevBounds.end, prevBounds.start + elapsed));

  const models = slices(inPeriod, (e) => `${e.provider}|${displayModel(e)}`, (e) => ({
    label: displayModel(e),
    sub: e.viaPlan ? `${providerLabel(e.provider)} · your plan` : providerLabel(e.provider),
    local: isLocalUsage(e),
  }));
  const providers = slices(inPeriod, (e) => e.provider, (e) => ({ label: providerLabel(e.provider), local: isLocalUsage(e) }));
  // Sources: by provider, speech engines on their own (Azure voices aren't Claude's neighbours)
  const isSpeech = (e: UsageEvent) => e.kind === 'stt' || e.kind === 'tts';
  const sourceKey = (e: UsageEvent) => `${isSpeech(e) ? 'voice' : isLocalUsage(e) ? 'local' : 'cloud'}|${e.provider}`;
  const connected = new Set(opts.connected || []);
  const sourceMap = new Map<string, UsageEvent[]>();
  for (const e of inPeriod) sourceMap.set(sourceKey(e), [...(sourceMap.get(sourceKey(e)) || []), e]);
  for (const p of connected) {
    const group = LOCAL_PROVIDERS.has(p) ? 'local' : 'cloud';
    if (![...sourceMap.keys()].some((k) => k.endsWith(`|${p}`))) sourceMap.set(`${group}|${p}`, []);
  }
  const groupOrder = { local: 0, cloud: 1, voice: 2 } as const;
  const sources: UsageSource[] = [...sourceMap.entries()].map(([key, list]) => {
    const [group, provider] = key.split('|') as [UsageSource['group'], string];
    const t = totalsOf(list, { in: 0, out: 0 });
    const ms = slices(list, (e) => displayModel(e), (e) => ({ label: displayModel(e), local: isLocalUsage(e) }));
    return {
      provider, group, label: providerLabel(provider), connected: connected.has(provider) || list.length > 0,
      calls: t.calls, tokens: t.tokensIn + t.tokensOut, costUsd: t.costUsd, planApiUsd: t.planApiUsd, avgLatencyMs: t.avgLatencyMs,
      errors: t.errors, audioSec: t.audioSec, chars: t.chars, share: t.calls / (inPeriod.length || 1),
      viaPlan: list.length > 0 && list.every((e) => e.viaPlan), models: ms,
    };
  }).sort((a, b) => groupOrder[a.group] - groupOrder[b.group] || b.calls - a.calls);
  const features = slices(inPeriod, (e) => e.feature, (e) => ({ label: FEATURE_LABELS[e.feature] || e.feature }));
  for (const f of features) {
    const top = models.find((m) => inPeriod.some((e) => e.feature === f.key && `${e.provider}|${displayModel(e)}` === m.key));
    if (top) f.sub = top.label;
  }

  const routeMap = new Map<string, UsageRoute>();
  for (const e of inPeriod) {
    const k = `${e.feature}|${e.provider}|${displayModel(e)}`;
    const r = routeMap.get(k);
    if (r) r.calls++;
    else routeMap.set(k, { feature: e.feature, featureLabel: FEATURE_LABELS[e.feature] || e.feature, model: e.model, modelLabel: displayModel(e), local: isLocalUsage(e), calls: 1, share: 0 });
  }
  const routes = [...routeMap.values()].sort((a, b) => b.calls - a.calls).slice(0, 8);
  for (const r of routes) r.share = r.calls / (inPeriod.length || 1);

  const steps: Record<UsageStep, number> = { main: 0, retry: 0, escalation: 0, fallback: 0 };
  const cats = new Map<string, number>();
  for (const e of inPeriod) {
    steps[e.step || 'main']++;
    if (e.route) cats.set(e.route, (cats.get(e.route) || 0) + 1);
  }
  const catTotal = [...cats.values()].reduce((a, b) => a + b, 0) || 1;

  return {
    range: opts.range,
    start,
    end,
    label: periodLabel(opts.range, start, now, weekStart, opts.locale),
    totals: totalsOf(inPeriod, ref),
    previous: totalsOf(prev, ref),
    buckets: buckets(opts.range, start, end, inPeriod, opts.locale),
    models,
    providers,
    sources,
    features,
    routes,
    steps,
    categories: [...cats.entries()].map(([key, calls]) => ({ key, calls, share: calls / catTotal })).sort((a, b) => b.calls - a.calls),
    referenceModel: modelLabel(refModel.model),
    empty: events.length === 0,
  };
}

/** One line per call, for "Export CSV". */
export function usageCsv(events: UsageEvent[]): string {
  const head = 'time,provider,model,feature,route,step,kind,tokens_in,tokens_out,estimated,latency_ms,ok,cost_usd,via_plan,api_cost_usd,audio_sec,chars';
  const q = (s: unknown) => {
    const v = s === undefined || s === null ? '' : String(s);
    return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  };
  const rows = events.map((e) => [
    new Date(e.at).toISOString(), e.provider, e.model, e.feature, e.route, e.step, e.kind, e.tokensIn, e.tokensOut, e.estimated ? 1 : 0,
    e.latencyMs, e.ok ? 1 : 0, e.costUsd.toFixed(6), e.viaPlan ? 1 : 0, e.apiCostUsd?.toFixed(6), e.audioSec, e.chars,
  ].map(q).join(','));
  return [head, ...rows].join('\n');
}
