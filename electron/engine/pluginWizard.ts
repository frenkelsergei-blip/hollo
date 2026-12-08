/**
 * The "Add plugin" wizard (Settings → Plugins → Add plugin): you describe what you want, the AI on
 * this computer writes a manifest, Hollo shows you a review, and nothing is installed until you
 * press Install. Installed plugins still start off. Pure (prompt, reading the answer, the review),
 * so it is tested; the model call and writing the file happen in main.ts.
 */
import { PLUGIN_API_VERSION } from './plugins';
import type { UserPlugin } from './userPluginManifest';

export const PLUGIN_WIZARD_SYSTEM = `You write plugins for Hollo, a personal assistant app. A plugin is ONE JSON object (a manifest), no code.
Answer with the JSON object only: no prose, no markdown fences.

The manifest:
{
  "apiVersion": ${PLUGIN_API_VERSION},
  "id": "lowercase-with-dashes (2-40 chars)",
  "name": "Short name",
  "description": "One sentence: what it adds",
  "version": "1.0.0",
  "discoverTopics": [ "a topic name", { "label": "Topic", "query": "news search words", "terms": ["words", "that", "match"] } ],
  "http": {
    "baseUrl": "https://api.example.com",
    "actions": [
      { "name": "snake_case", "description": "what it returns", "method": "GET", "path": "/path", "paramsSchema": { "query": "string" } }
    ]
  }
}

Rules:
- Use "discoverTopics" to add topics to the Discover news feed (up to 12). A query is words for a news search; terms are words a matching headline contains (any language the user writes in).
- Use "http" only for a real, public, documented API you are sure exists and that needs no key, or one the user named. All actions must be on that one baseUrl; paths start with "/". GET parameters go in paramsSchema.
- Never put keys, tokens or passwords in the manifest. If the API needs a key, the user adds it later in Hollo's settings.
- Leave out "http" entirely when only Discover topics are needed. Leave out anything you are unsure of.
- Write names and descriptions in English; topics may use the user's language.`;

export const pluginWizardUser = (description: string) => `What the user wants:\n${description.trim().slice(0, 1500)}`;

/** The first JSON object in a model's answer (it may add fences or a sentence around it). */
export function extractManifest(text: string): Record<string, unknown> | null {
  const t = text.replace(/```(?:json)?/gi, '');
  const start = t.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  for (let i = start; i < t.length; i++) {
    const c = t[i];
    if (inStr) {
      if (c === '\\') i++;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) {
      try {
        const v = JSON.parse(t.slice(start, i + 1));
        return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
      } catch {
        return null;
      }
    }
  }
  return null;
}

export interface PluginReview {
  title: string;
  /** What it adds, one line each */
  adds: string[];
  /** What it may touch, one line each (the part to read carefully) */
  access: string[];
}

/** The review shown before Install: what the plugin adds and what it may reach. */
export function reviewPlugin(p: UserPlugin): PluginReview {
  const adds: string[] = [];
  const access: string[] = [];
  const topics = (p.discoverTopics || []).map((t) => (typeof t === 'string' ? t : t.label));
  if (topics.length) adds.push(`Discover topics: ${topics.join(', ')}`);
  if (p.screen) adds.push(`A screen of its own, “${p.screen.label}” (in Plugins; you can pin it)`);
  if (p.http) {
    for (const a of p.http.actions) adds.push(`Chat action "${a.name}": ${a.description}`);
    const site = p.http.baseUrl ? new URL(p.http.baseUrl).host : 'an address you set in Connections';
    access.push(`Calls ${site} only, and only with the ${p.http.actions.length === 1 ? 'action' : `${p.http.actions.length} actions`} above (${p.http.actions.map((a) => `${a.method || 'POST'} ${a.path || '/'}`).join(', ')}).`);
    access.push(p.screen ? 'From chat, each call waits for your OK. Its screen can only read (GET actions), through Hollo.' : 'Each call waits for your OK in chat.');
  } else {
    access.push(p.screen ? 'Calls nothing.' : 'Calls nothing: it only adds topics to Discover.');
  }
  if (p.screen) access.push('Its screen runs closed off: no internet of its own and no access to the rest of Hollo.');
  access.push('Installed turned off; you turn it on in Settings → Plugins.');
  if (p.ignored?.length) access.push(`Left out: ${p.ignored.join('; ')}.`);
  return { title: `${p.name} ${p.version}`, adds, access };
}
