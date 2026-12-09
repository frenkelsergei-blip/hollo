/**
 * The "Add plugin" wizard (Settings → Plugins → Add plugin): you describe what you want, the AI on
 * this computer writes a manifest, Hollo shows you a review, and nothing is installed until you
 * press Install. Installed plugins still start off. Pure (prompt, reading the answer, the review),
 * so it is tested; the model call and writing the file happen in main.ts.
 */
import { PLUGIN_API_VERSION } from './plugins';
import type { UserPlugin } from './userPluginManifest';
import { PLUGIN_ICON_NAMES } from './pluginIcons';
import { capabilityLines } from './pluginCapabilities';

const HOLLO_NAME = 'Hollo';

/** A Space: a plugin that keeps the user's own records, with a ready-made screen. Shared by the
 *  wizard and by "build me a … tracker" in chat. */
export const SPACE_RULES = `
When the user wants to keep track of something of their own (a tracker, a log, a list, a goal: runs, expenses, books, habits, shopping), give the plugin records and a ready-made screen instead of http:
  "data": { "collections": [ { "name": "runs", "label": "Runs", "fields": [
    { "name": "date", "type": "date", "default": "today" },
    { "name": "km", "type": "number", "unit": "km", "required": true },
    { "name": "minutes", "type": "number", "unit": "min" },
    { "name": "feeling", "type": "choice", "options": ["great", "ok", "hard"] },
    { "name": "notes", "type": "text" } ] } ] },
  "screen": { "label": "Half marathon", "template": "tracker", "views": [
    { "type": "stat", "collection": "runs", "field": "km", "agg": "max", "goal": 21.1, "label": "Longest run" },
    { "type": "stat", "collection": "runs", "field": "km", "agg": "sum", "period": "week", "label": "Distance" },
    { "type": "chart", "collection": "runs", "field": "km", "agg": "sum", "by": "week", "label": "Km per week" },
    { "type": "table", "collection": "runs", "label": "Runs" } ] }
- Field types: text, number, date, bool, choice (with "options"). Names are lowercase_with_underscores. Give a date field "default": "today" when entries happen on a day. Units go in "unit".
- Views: "stat" (a number: agg sum, count, avg, max, min or last; optional "goal" draws a progress bar; optional "period" week or month), "chart" (bars by day, week or month), "table" (entries with an add form), "checklist" (a collection with a text field and a bool field, like a to-do or shopping list). Put the 1 to 3 most useful stats first, then a chart if numbers change over time, then the table.
- Up to 6 collections and 20 fields each; usually one collection is enough. Labels and option values may be in the user's language.`;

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
- Write names and descriptions in English; topics may use the user's language.
${SPACE_RULES}`;

export const SPACE_SYSTEM = `You make "Spaces" for Hollo, a personal assistant app: a small tracker or list the user fills in, kept on their computer. Answer with ONE JSON object only (a plugin manifest): no prose, no markdown fences.
{ "apiVersion": ${PLUGIN_API_VERSION}, "id": "lowercase-with-dashes (2-40 chars, in English)", "name": "Short name (the user's language is fine)", "description": "One sentence", "version": "1.0.0", "icon": "exactly one of these names: ${PLUGIN_ICON_NAMES.join(', ')}", "data": { … }, "screen": { "label": "…", "template": "tracker", "views": [ … ] } }
No "http" and no "discoverTopics". The icon must be one of the names listed (for running or the gym use "dumbbell", for money "wallet", for a list "inbox"); no other icon names exist.
${SPACE_RULES}`;

/** Changing a Space you have: the same rules, plus what must stay so its records still fit */
export const SPACE_EDIT_SYSTEM = `${SPACE_SYSTEM}

You are CHANGING an existing Space (its manifest comes first, then what the user wants). Answer with the whole new manifest:
- Keep "id", and keep every collection and field name that exists (the user's records use them). Don't change a field's type.
- You may add fields, collections and views, change labels, goals, units, options and the description.
- Remove a field or a view only when the user asks. Never remove a collection.`;

export const spaceEditUser = (manifest: unknown, request: string) =>
  `The Space now:\n${JSON.stringify(manifest).slice(0, 12000)}\n\nWhat the user wants:\n${request.trim().slice(0, 1500)}`;

type RawCollection = { name?: unknown; fields?: Array<{ name?: unknown; type?: unknown }> };
const collectionsOf = (m: Record<string, unknown>): RawCollection[] => {
  const d = m.data as { collections?: unknown } | undefined;
  return Array.isArray(d?.collections) ? (d!.collections as RawCollection[]) : [];
};

/**
 * Takes a model's changed Space and makes it safe to install over the old one: same id, nothing
 * that reaches the internet, a newer version. Refuses a change that would lose records (a
 * collection gone) or misread them (a field's type changed). A field left out is fine: its values
 * stay in the records file and come back if the field does.
 */
export function prepareSpaceEdit(old: Record<string, unknown>, next: Record<string, unknown>): { manifest: Record<string, unknown> } | { error: string } {
  const out: Record<string, unknown> = { ...next, apiVersion: PLUGIN_API_VERSION, id: old.id };
  delete out.http;
  delete out.discoverTopics;
  const [a, b, c] = String(old.version || '1.0.0').split('.').map((n) => Number(n) || 0);
  out.version = `${a || 1}.${b}.${c + 1}`;
  if (!out.icon && old.icon) out.icon = old.icon;
  const now = collectionsOf(out);
  for (const col of collectionsOf(old)) {
    const same = now.find((x) => x.name === col.name);
    if (!same) return { error: `The change would drop "${String(col.name)}" and its records, so I left the Space as it was.` };
    for (const f of col.fields || []) {
      const g = (same.fields || []).find((x) => x.name === f.name);
      const t = (v: unknown) => String(v || 'text').replace(/^string$/, 'text');
      if (g && t(g.type) !== t(f.type)) return { error: `The change would turn "${String(f.name)}" from ${t(f.type)} into ${t(g.type)}, which would misread its records, so I left the Space as it was.` };
    }
  }
  return { manifest: out };
}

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
  if (p.data) adds.push(`Records of your own, kept on this computer: ${p.data.collections.map((c) => `${c.label} (${c.fields.map((f) => f.label).join(', ')})`).join('; ')}. ${HOLLO_NAME} can add, read and change them from chat`);
  if (p.screen) adds.push(p.screen.template ? `A ready-made screen, “${p.screen.label}” (${p.screen.views?.map((v) => v.label).join(', ')}; in Apps, and you can pin it)` : `A screen of its own, “${p.screen.label}” (in Apps; you can pin it)`);
  if (p.http) {
    for (const a of p.http.actions) adds.push(`Chat action "${a.name}": ${a.description}`);
    const hosts = [...(p.http.baseUrl ? [new URL(p.http.baseUrl).host] : p.http.actions.some((a) => !a.site) ? ['an address you set in Connections'] : []), ...Object.values(p.http.sites || {}).map((u) => new URL(u).host)];
    const site = hosts.length > 1 ? `${hosts.slice(0, -1).join(', ')} and ${hosts.at(-1)}` : hosts[0];
    access.push(`Calls ${site} only, and only with the ${p.http.actions.length === 1 ? 'action' : `${p.http.actions.length} actions`} above (${p.http.actions.map((a) => `${a.method || 'POST'} ${a.path || '/'}`).join(', ')}).`);
    if (p.http.images?.length && p.screen) access.push(`Its screen may show pictures from ${p.http.images.map((u) => new URL(u).host).join(', ')} (fetched by Hollo; nothing is sent there but the picture's address).`);
    access.push(p.screen ? 'From chat, each call waits for your OK. Its screen can only read (GET actions), through Hollo.' : 'Each call waits for your OK in chat.');
  } else {
    access.push(p.screen || p.data ? 'Calls nothing on the internet.' : 'Calls nothing: it only adds topics to Discover.');
  }
  if (p.data) access.push('Its records stay in a file on this computer; deleting an entry from chat waits for your OK. Uninstalling with “Also delete its data” removes them.');
  if (p.screen) access.push('Its screen runs closed off: no internet of its own and no access to the rest of Hollo. It can keep its own settings (up to 64 KB), which are deleted when you uninstall it.');
  access.push(...capabilityLines(p.capabilities));
  access.push('You can turn it on or off, or remove it, from its ··· menu in My apps (one you make starts turned off).');
  if (p.ignored?.length) access.push(`Left out: ${p.ignored.join('; ')}.`);
  return { title: `${p.name} ${p.version}`, adds, access };
}
