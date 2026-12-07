/**
 * Hollo uses OpenRouter for FREE models only (the user's choice): ids ending in ":free", or
 * OpenRouter's own free router. Anything else is refused before a request is sent.
 */
export function isFreeOpenRouterModel(id: string): boolean {
  const m = id.trim();
  return m.endsWith(':free') || m === 'openrouter/free';
}

/** The default free model: best free model at answering from web results in the Nov 2026 benchmark. */
export const DEFAULT_FREE_OPENROUTER_MODEL = 'nvidia/nemotron-3.5-super-vl:free';
