/**
 * Wikilinks in the brain folder: where each memory's page actually lives, and repairing links
 * that point nowhere. Pure (files are passed in), so it can be tested.
 *
 * Project pages live in Projects/<name>.md, every other memory in Notes/<name>.md. Links used to
 * be built from the memory title for both, so "[[Project- Hollo]]" pointed at a file that never
 * existed.
 */

interface MemoryLike {
  id: string;
  title: string;
  source?: string;
  category?: string;
}

export const isProjectMemory = (m: MemoryLike) => m.source === 'wiki' && /^Project:\s/i.test(m.title);

/**
 * The link target for every memory (`Projects/Hollo`, or the note's file name in Notes/), plus a
 * lookup from the old, title-based spelling to the right target for repairs.
 */
export function linkTargets(
  memories: MemoryLike[],
  safeName: (s: string) => string,
  noteNames: Map<string, string>
): { byId: Map<string, string>; byOldName: Map<string, string> } {
  const byId = new Map<string, string>();
  const byOldName = new Map<string, string>();
  for (const m of memories) {
    const target = isProjectMemory(m) ? `Projects/${safeName(m.title.replace(/^Project:\s*/i, ''))}` : noteNames.get(m.id) || safeName(m.title);
    byId.set(m.id, target);
    byOldName.set(safeName(m.title).toLowerCase(), target);
    if (isProjectMemory(m)) byOldName.set(safeName(m.title.replace(/^Project:\s*/i, '')).toLowerCase(), target);
  }
  return { byId, byOldName };
}

/** "[[Target]]", or "[[Target|Label]]" when the page's title isn't its file name. */
export function wikiLink(target: string, label?: string): string {
  const base = target.split('/').pop() || target;
  return label && label !== base ? `[[${target}|${label}]]` : `[[${target}]]`;
}

const LINK = /\[\[([^\]|#]+)((?:#[^\]|]*)?)(\|[^\]]*)?\]\]/g;

/**
 * Points links that lead nowhere at the page they meant. `exists` says whether a target (a file
 * name or a vault path, without .md, any case) is a page. Links nobody can place are left as they
 * are and counted.
 */
export function repairLinks(
  text: string,
  exists: (target: string) => boolean,
  byOldName: Map<string, string>,
  /** Links nobody can place become plain text (Hollo's own journal: the fact now lives inside a page) */
  unlinkLost = false
): { text: string; fixed: number; broken: number } {
  let fixed = 0;
  let broken = 0;
  const out = text.replace(LINK, (whole, target: string, anchor: string, alias: string | undefined) => {
    const t = target.trim();
    if (exists(t)) return whole;
    // "Project- X", or a fact once filed as "X- something" that now lives on project X's page
    const right = byOldName.get(t.toLowerCase()) ?? byOldName.get(t.match(/^(.+?)-\s/)?.[1]?.trim().toLowerCase() || '');
    if (right && exists(right)) {
      fixed += 1;
      const label = alias ? alias.slice(1) : /^Project-\s/i.test(t) ? `Project: ${t.replace(/^Project-\s*/i, '')}` : t;
      return `[[${right}${anchor || ''}|${label}]]`;
    }
    if (unlinkLost) {
      fixed += 1;
      return alias ? alias.slice(1) : t;
    }
    broken += 1;
    return whole;
  });
  return { text: out, fixed, broken };
}

/** Whether a link target names one of the vault's pages (by file name or by path, any case). */
export function pageExists(pages: Iterable<string>): (target: string) => boolean {
  const names = new Set<string>();
  for (const p of pages) {
    const rel = p.replace(/\\/g, '/').replace(/\.md$/i, '').toLowerCase();
    names.add(rel);
    names.add(rel.split('/').pop() as string);
  }
  return (target) => names.has(target.trim().replace(/\.md$/i, '').toLowerCase());
}

const bulletsOf = (t: string) => t.split('\n').filter((l) => /^\s*[-*]\s+\S/.test(l)).map((l) => l.replace(/^\s*[-*]\s+/, '').trim().toLowerCase());
const sectionsOf = (t: string) => t.split('\n').filter((l) => /^##\s/.test(l)).length;

/**
 * What a lint pass did to a page, in words ("13 → 11 bullets, 2 merged, 3 sections"), or null
 * when nothing but spacing changed. The log used to say "13 → 13" for real rewrites and for none.
 */
export function describePageChange(before: string, after: string): string | null {
  const norm = (t: string) => t.replace(/\s+/g, ' ').trim();
  if (norm(before) === norm(after)) return null;
  const a = bulletsOf(before);
  const b = bulletsOf(after);
  const parts: string[] = [];
  if (a.length !== b.length) parts.push(`${a.length} → ${b.length} bullets`);
  const kept = new Set(b);
  const reworded = a.filter((x) => !kept.has(x)).length;
  if (a.length > b.length) parts.push(`${a.length - b.length} merged`);
  else if (reworded) parts.push(`${reworded} reworded`);
  const sa = sectionsOf(before);
  const sb = sectionsOf(after);
  if (sa !== sb) parts.push(`${sa} → ${sb} sections`);
  return parts.length ? parts.join(', ') : 'reordered';
}
