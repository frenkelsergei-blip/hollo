/**
 * Entity pages: one page for every person, place, organisation or thing that the brain's pages
 * talk about (a product you build, your computer, a team you follow, a family member…), with every page that mentions it
 * linked back. This is the layer of an LLM wiki that turns separate notes into one web: open
 * a name and see every project, routine and preference it touches.
 *
 * The model only names the entities (once a day, local first). Which page mentions which entity is
 * found here, by matching names and aliases, so pages stay right on every sync without a model.
 * Pure, so it is tested.
 */

export type EntityKind = 'person' | 'place' | 'organization' | 'product' | 'thing';

export interface WikiEntity {
  /** Canonical name, as the user says it ("Acme App", "דנה") */
  name: string;
  kind: EntityKind;
  /** Other spellings that mean the same ("Acme", "acme app") */
  aliases: string[];
  /** One line on what it is, from the model */
  about?: string;
}

const KINDS: EntityKind[] = ['person', 'place', 'organization', 'product', 'thing'];

export const ENTITY_SYSTEM = [
  'You read pages from a personal knowledge base and list the named entities they talk about:',
  'people, places, organisations, products, teams, devices, services. Skip generic words (work, music, family),',
  'programming languages and libraries, and the user themself.',
  'Answer with one line per entity and nothing else, in this form:',
  'name | kind | other spellings separated by ; | what it is in at most 8 words',
  'kind is one of: person, place, organization, product, thing. Leave a field empty if unknown.',
  'Use the name exactly as written in the pages, in its own language (Hebrew stays Hebrew). At most 25 lines.',
].join(' ');

/** The model's answer, cleaned: valid kinds, no duplicates, no one-letter or generic names. */
export function parseEntities(raw: string | null | undefined): WikiEntity[] {
  if (!raw) return [];
  let list: unknown = null;
  const json = raw.match(/\{[\s\S]*\}/)?.[0];
  if (json) {
    try {
      list = (JSON.parse(json) as { entities?: unknown }).entities;
    } catch {
      list = null;
    }
  }
  // The compact form (far fewer tokens, so a local model answers in seconds): name | kind | aliases | about
  if (!Array.isArray(list)) {
    list = raw
      .split('\n')
      .map((l) => l.replace(/^\s*(?:[-*]|\d+[.)])\s*/, '').trim())
      .filter((l) => l.includes('|') && !/^name\s*\|/i.test(l) && !/^[-|\s]+$/.test(l))
      .map((l) => {
        const [name, kind, aliases, about] = l.split('|').map((x) => x.trim());
        return { name, kind: (kind || '').toLowerCase(), aliases: (aliases || '').split(/[;,]/).map((a) => a.trim()).filter(Boolean), about };
      });
  }
  if (!Array.isArray(list)) return [];
  const out: WikiEntity[] = [];
  const seen = new Set<string>();
  for (const e of list as Array<Record<string, unknown>>) {
    const name = typeof e?.name === 'string' ? e.name.replace(/[[\]|#]/g, '').trim() : '';
    if (name.length < 2 || name.length > 60 || GENERIC.has(name.toLowerCase())) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const k = String(e.kind || '').toLowerCase();
    const kind = KINDS.includes(k as EntityKind) ? (k as EntityKind) : KIND_SYNONYMS[k] || 'thing';
    const aliases = Array.isArray(e.aliases)
      ? [...new Set((e.aliases as unknown[]).filter((a): a is string => typeof a === 'string').map((a) => a.replace(/[[\]|#]/g, '').trim()))]
          .filter((a) => a.length >= 2 && a.toLowerCase() !== key)
          .slice(0, 6)
      : [];
    const about = typeof e.about === 'string' ? e.about.trim().slice(0, 160) : undefined;
    out.push({ name, kind, aliases, ...(about ? { about } : {}) });
  }
  return out.slice(0, 60);
}

const KIND_SYNONYMS: Record<string, EntityKind> = {
  team: 'organization', club: 'organization', company: 'organization', band: 'organization', league: 'organization', school: 'organization',
  city: 'place', country: 'place', town: 'place', venue: 'place', neighborhood: 'place',
  app: 'product', service: 'product', tool: 'product', device: 'product', software: 'product', platform: 'product',
  people: 'person', man: 'person', woman: 'person', child: 'person',
};

/** Entities that are already pages of their own (projects): no second page for them. */
export function withoutOwnPages(entities: WikiEntity[], pageNames: string[]): WikiEntity[] {
  // "Rift Arena" is the page "Project: rift-arena": compare letters and digits only
  const slug = (n: string) => n.toLowerCase().replace(/^project:\s*/, '').replace(/[^\p{L}\p{N}]+/gu, '');
  const own = new Set(pageNames.map(slug).filter(Boolean));
  return entities.filter((e) => !own.has(slug(e.name)));
}

/** The product name a project page opens with ("Simora is a software project…" → Simora). */
export function leadingName(content: string): string | null {
  const m = content.trim().match(/^([\p{Lu}][\p{L}\p{N} .'’-]{1,40}?)\s+(?:is|are|—|-)\s/u);
  return m ? m[1].trim() : null;
}

const GENERIC = new Set([
  'work', 'family', 'music', 'sports', 'sport', 'home', 'the user', 'user', 'me', 'projects', 'project', 'game', 'games', 'app',
  'typescript', 'javascript', 'node.js', 'react', 'vite', 'python', 'css', 'html', 'ai', 'llm', 'news', 'morning', 'משפחה', 'עבודה',
]);

/**
 * Entities kept from earlier runs plus the new ones: a known entity keeps its name and gains
 * aliases; an entity no longer mentioned anywhere is dropped later by `entityMentions`.
 */
export function mergeEntities(known: WikiEntity[], fresh: WikiEntity[]): WikiEntity[] {
  const out = known.map((e) => ({ ...e, aliases: [...e.aliases] }));
  const find = (names: string[]) => {
    const keys = new Set(names.map((n) => n.toLowerCase()));
    return out.find((e) => [e.name, ...e.aliases].some((n) => keys.has(n.toLowerCase())));
  };
  for (const e of fresh) {
    const same = find([e.name, ...e.aliases]);
    if (!same) {
      out.push(e);
      continue;
    }
    for (const a of [e.name, ...e.aliases]) {
      if (a.toLowerCase() !== same.name.toLowerCase() && !same.aliases.some((x) => x.toLowerCase() === a.toLowerCase())) same.aliases.push(a);
    }
    same.aliases = same.aliases.slice(0, 8);
    if (!same.about && e.about) same.about = e.about;
  }
  return out;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Hebrew glues "and/the/in/to/from/that/like" to the front of a word: ובבית, לבאיית
const HE_PREFIX = '(?:[והבלמשכ]{0,3})';

/** A regex that finds the name as a whole word (Latin), or with Hebrew prefixes (Hebrew). */
export function nameMatcher(name: string): RegExp {
  const n = escape(name.trim());
  if (/[֐-׿]/.test(name)) return new RegExp(`(?:^|[^\\p{L}])${HE_PREFIX}${n}(?![\\p{L}])`, 'u');
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])${n}(?![\\p{L}\\p{N}])`, 'iu');
}

export interface PageLike {
  id: string;
  title: string;
  content: string;
}

/** For each entity, the pages that mention it (by name or alias), most mentions first. */
export function entityMentions(entities: WikiEntity[], pages: PageLike[]): Map<string, Array<{ page: PageLike; lines: string[] }>> {
  const out = new Map<string, Array<{ page: PageLike; lines: string[] }>>();
  for (const e of entities) {
    const matchers = [e.name, ...e.aliases].map(nameMatcher);
    const hits: Array<{ page: PageLike; lines: string[] }> = [];
    for (const p of pages) {
      const text = `${p.title}\n${p.content}`;
      if (!matchers.some((m) => m.test(text))) continue;
      const lines = p.content
        .split('\n')
        .map((l) => l.replace(/^\s*[-*]\s+/, '').trim())
        .filter((l) => l && !l.startsWith('#') && matchers.some((m) => m.test(l)))
        .slice(0, 4);
      hits.push({ page: p, lines });
    }
    hits.sort((a, b) => b.lines.length - a.lines.length);
    if (hits.length) out.set(e.name, hits);
  }
  return out;
}

const KIND_LABEL: Record<EntityKind, string> = {
  person: 'Person',
  place: 'Place',
  organization: 'Organisation',
  product: 'Product',
  thing: 'Thing',
};

/** The Markdown page of one entity: what it is, what the brain says about it, and where. */
export function entityPage(
  e: WikiEntity,
  mentions: Array<{ page: PageLike; lines: string[] }>,
  linkTo: (page: PageLike) => string
): string {
  const yamlList = (xs: string[]) => `[${xs.map((x) => JSON.stringify(x)).join(', ')}]`;
  const said = mentions.flatMap((m) => m.lines.map((l) => `- ${l.slice(0, 280)} (${linkTo(m.page)})`)).slice(0, 12);
  return [
    '---',
    'type: entity',
    `kind: ${e.kind}`,
    e.aliases.length ? `aliases: ${yamlList(e.aliases)}` : null,
    '---',
    '',
    `# ${e.name}`,
    '',
    `${KIND_LABEL[e.kind]}${e.about ? ` · ${e.about}` : ''}`,
    '',
    said.length ? '## What the brain knows' : null,
    said.length ? '' : null,
    ...said,
    said.length ? '' : null,
    '## Mentioned in',
    '',
    ...mentions.map((m) => `- ${linkTo(m.page)}`),
    '',
    'Part of [[People & things]] · [[About me]]',
    '',
  ]
    .filter((l) => l !== null)
    .join('\n');
}

const HUB_HEADING: Record<EntityKind, string> = { person: 'People', place: 'Places', organization: 'Organisations', product: 'Products', thing: 'Other' };

/** The hub page that lists every entity, by kind. */
export function entityHub(entities: Array<WikiEntity & { count: number }>, link: (e: WikiEntity) => string): string {
  const lines = ['# People & things', '', 'Everyone and everything the brain talks about. Each page links to the notes that mention it.', ''];
  for (const kind of KINDS) {
    const of = entities.filter((e) => e.kind === kind).sort((a, b) => b.count - a.count);
    if (!of.length) continue;
    lines.push(`## ${HUB_HEADING[kind]}`, '');
    for (const e of of) lines.push(`- ${link(e)}${e.about ? ` — ${e.about}` : ''} · ${e.count} page${e.count === 1 ? '' : 's'}`);
    lines.push('');
  }
  lines.push('Part of [[About me]]', '');
  return lines.join('\n');
}

/** SCHEMA.md: how the brain folder is laid out, for you, for Obsidian and for any model reading it. */
export const BRAIN_SCHEMA = `# How this brain is organised

Hollo keeps what it knows about you here as plain Markdown, linked like a wiki. Open the folder in
Obsidian to browse it as a graph.

## Folders

| Folder | What is in it | Who writes it |
|---|---|---|
| \`Sources/\` | Raw material: each day's conversations (\`Sources/Hollo/<date>.md\`), imports (\`Sources/ChatGPT/\`). Never rewritten; a second pass the same day is appended. | Hollo |
| \`Projects/\` | One page per project in your projects folder. **These pages are the source:** edit them and Hollo learns the change. | Hollo and you |
| \`Notes/\` | One page per thing Hollo knows (preferences, routines, work…). | Hollo (edit in the app) |
| \`Entities/\` | One page per person, place, organisation or product the notes talk about, linking back to every note that mentions it. | Hollo |
| \`Topics/\` | One page per topic, listing its notes. | Hollo |
| \`Journal/\` | What Hollo learned each day. | Hollo |
| \`Archive/\` | Older versions. Hollo never deletes a page: when one goes away it moves here. | Hollo |

## Files

- \`index.md\` — every page with a one-line summary. Hollo reads it to find pages when it answers you.
- \`log.md\` — every change Hollo made, newest last.
- \`About me.md\` — the hub: your profile, portrait and topics.
- \`People & things.md\` — the hub of \`Entities/\`.

## Rules Hollo follows

1. Facts stay in the language you said them in.
2. A failed or empty pass never overwrites a good page.
3. Links point at pages that exist (\`[[Projects/Hollo]]\`, \`[[Entities/Acme App]]\`); broken ones are repaired.
4. Nothing is deleted: replaced pages go to \`Archive/\`.
`;
