/**
 * Keeps the models Hollo uses loaded in LM Studio, so a reply does not wait for a model to load.
 *
 * A model LM Studio loads by itself when a request names it ("just in time") is taken out of
 * memory again as soon as it loads another model that way, which is its default. Hollo's memory
 * search asks the small embedding model before most replies, so every voice reply unloaded the
 * chat model and then waited for it to load again (Dec 2026, Qwen 3.5 9B on a 24 GB Mac: 8 s to
 * load and 9 s to read the prompt again, out of 17 s to the first word). A model loaded on
 * purpose, through LM Studio's REST API, stays until someone unloads it.
 *
 * Hollo loads a model this way only when it is not in memory at all, and unloads what it loaded
 * once it has not used it for 15 minutes, and when it quits: memory is not held for nothing, and
 * another app or model can have it. When LM Studio cannot say (an older version without the REST API), the request
 * goes on as before and LM Studio loads it by itself.
 */
async function fetchJsonWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Models Hollo loaded and keeps loaded, by server */
const resident = new Map<string, Set<string>>();
/** When Hollo last asked for each model it keeps loaded */
const lastUsed = new Map<string, number>();
/** Not used for this long: unloaded, so the memory is free for something else */
export const IDLE_MS = 15 * 60_000;
let idleTimer: ReturnType<typeof setInterval> | null = null;

async function unload(baseUrl: string, model: string): Promise<void> {
  await fetchJsonWithTimeout(`${baseUrl}/api/v1/models/unload`, {
    method: 'POST',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ instance_id: model }),
  }, 3000).catch(() => undefined);
}

/** Unload what Hollo loaded and has not used for IDLE_MS (checked every minute) */
export async function unloadIdle(now = Date.now()): Promise<string[]> {
  const idle: Array<{ baseUrl: string; model: string }> = [];
  for (const [baseUrl, models] of resident) {
    for (const model of models) {
      if (now - (lastUsed.get(`${baseUrl} ${model}`) || 0) >= IDLE_MS) idle.push({ baseUrl, model });
    }
  }
  for (const { baseUrl, model } of idle) {
    resident.get(baseUrl)?.delete(model);
    lastUsed.delete(`${baseUrl} ${model}`);
  }
  if (!keepsAnyLoaded() && idleTimer) {
    clearInterval(idleTimer);
    idleTimer = null;
  }
  await Promise.all(idle.map(({ baseUrl, model }) => unload(baseUrl, model)));
  return idle.map((x) => x.model);
}
/** A load in progress, so two requests at once do not load two copies */
const loading = new Map<string, Promise<KeepResult>>();
/** A model LM Studio would not load stays out of this for a while */
const failedUntil = new Map<string, number>();
const RETRY_AFTER_MS = 10 * 60_000;

async function loadedIds(baseUrl: string): Promise<Set<string> | null> {
  try {
    const res = await fetchJsonWithTimeout(`${baseUrl}/api/v0/models`, { redirect: 'error' }, 1500);
    if (!res.ok) return null;
    const data = (await res.json()) as { data?: Array<{ id: string; state?: string }> };
    return new Set((data.data || []).filter((m) => m.state === 'loaded').map((m) => m.id));
  } catch {
    return null;
  }
}

/** In memory, LM Studio refused to load it (not enough memory), or it could not say */
export type KeepResult = 'loaded' | 'refused' | 'unknown';

/** LM Studio's answer when another model holds the memory */
export const LOAD_REFUSED = /insufficient system resources|not enough memory|out of memory|failed to load model|guardrail/i;

/** Make sure `model` is in memory and stays there. */
export async function keepLoaded(baseUrl: string, model: string): Promise<KeepResult> {
  const key = `${baseUrl} ${model}`;
  lastUsed.set(key, Date.now());
  if (resident.get(baseUrl)?.has(model)) {
    // Someone may have unloaded it in LM Studio since: check, it is cheap
    const now = await loadedIds(baseUrl);
    if (!now) return 'unknown';
    if (now.has(model)) return 'loaded';
    resident.get(baseUrl)!.delete(model);
  }
  if ((failedUntil.get(key) || 0) > Date.now()) return 'unknown';
  const pending = loading.get(key);
  if (pending) return pending;
  const run = (async (): Promise<KeepResult> => {
    const now = await loadedIds(baseUrl);
    if (!now) return 'unknown';
    // Already in memory (LM Studio loaded it for an earlier request): leave it as it is, so it is
    // not loaded a second time next to itself
    if (now.has(model)) return 'loaded';
    try {
      const res = await fetchJsonWithTimeout(`${baseUrl}/api/v1/models/load`, {
        method: 'POST',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model }),
      }, 120_000);
      if (!res.ok) {
        failedUntil.set(key, Date.now() + RETRY_AFTER_MS);
        return LOAD_REFUSED.test(await res.text().catch(() => '')) ? 'refused' : 'unknown';
      }
      if (!resident.has(baseUrl)) resident.set(baseUrl, new Set());
      resident.get(baseUrl)!.add(model);
      lastUsed.set(key, Date.now());
      if (!idleTimer) {
        idleTimer = setInterval(() => void unloadIdle(), 60_000);
        idleTimer.unref?.();
      }
      return 'loaded';
    } catch {
      failedUntil.set(key, Date.now() + RETRY_AFTER_MS);
      return 'unknown';
    }
  })().finally(() => loading.delete(key));
  loading.set(key, run);
  return run;
}

/** Models Hollo loaded and keeps loaded (for tests and Settings) */
export function residentModels(baseUrl: string): string[] {
  return [...(resident.get(baseUrl) || [])];
}

/** Whether Hollo keeps any model loaded */
export function keepsAnyLoaded(): boolean {
  return [...resident.values()].some((models) => models.size > 0);
}

/** On quit: unload what Hollo loaded, so the memory is free when Hollo is not running */
export async function releaseLoaded(): Promise<void> {
  const all = [...resident.entries()].flatMap(([baseUrl, models]) => [...models].map((m) => ({ baseUrl, m })));
  resident.clear();
  lastUsed.clear();
  if (idleTimer) {
    clearInterval(idleTimer);
    idleTimer = null;
  }
  await Promise.all(all.map(({ baseUrl, m }) => unload(baseUrl, m)));
}
