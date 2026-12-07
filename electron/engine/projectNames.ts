/**
 * Naming and de-duplicating projects for the Brain. Pure functions (no store, no files), so the
 * project scan's choices can be tested on their own.
 */

/**
 * The product's name from its README title ("# Hollo — personal assistant" → "Hollo — personal
 * assistant"), or the folder name when there is no usable title. Folder names are often working
 * names ("my-helper", "app-v2"); the README says what the thing is called.
 */
export function productNameFromReadme(readme: string | null | undefined, folder: string): string {
  const h1 = (readme || '').split('\n').map((l) => l.trim()).find((l) => /^#\s+\S/.test(l));
  if (!h1) return folder;
  const name = h1
    .replace(/^#\s+/, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '') // badges and images
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1') // links → their text
    .replace(/<[^>]+>/g, '')
    .replace(/[*_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!name || name.length > 60 || /^(readme|untitled|project|todo|docs?)$/i.test(name)) return folder;
  return name;
}

/** One form for every way to write the same remote (https, ssh, with or without .git). */
export function normalizeRemote(url: string): string {
  const u = url.trim().toLowerCase();
  if (!u) return '';
  return u
    .replace(/^git\+/, '')
    .replace(/^[a-z]+:\/\//, '')
    .replace(/^[^@/]+@/, '')
    .replace(/:(?!\d)/, '/')
    .replace(/\/+$/, '')
    .replace(/\.git$/, '');
}

/**
 * Local clones of the same repository count once. Keeps, per remote, the folder that was scanned
 * before (so its page stays put), otherwise the first one (the list comes newest first).
 */
export function distinctRepos<T extends { name: string; remote: string }>(
  dirs: T[],
  scannedBefore: (name: string) => boolean
): { keep: T[]; skipped: Array<{ name: string; sameAs: string }> } {
  const byRemote = new Map<string, T[]>();
  for (const d of dirs) {
    if (!d.remote) continue;
    byRemote.set(d.remote, [...(byRemote.get(d.remote) || []), d]);
  }
  const drop = new Map<string, string>();
  for (const group of byRemote.values()) {
    if (group.length < 2) continue;
    const winner = group.find((d) => scannedBefore(d.name)) || group[0];
    for (const d of group) if (d !== winner) drop.set(d.name, winner.name);
  }
  return {
    keep: dirs.filter((d) => !drop.has(d.name)),
    skipped: [...drop.entries()].map(([name, sameAs]) => ({ name, sameAs })),
  };
}

/** Bullets of the "From conversations" section of a project page (facts that scans must keep). */
export const FROM_CONVERSATIONS = '## From conversations';

export function conversationSection(page: string): string[] {
  const at = page.indexOf(FROM_CONVERSATIONS);
  if (at < 0) return [];
  const rest = page.slice(at + FROM_CONVERSATIONS.length);
  const end = rest.search(/\n##\s/);
  return (end < 0 ? rest : rest.slice(0, end))
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => /^[-*]\s+\S/.test(l));
}

/** Adds facts to the section (no duplicates), keeping the rest of the page as it is. */
export function withConversationFacts(page: string, facts: string[]): string {
  const have = conversationSection(page);
  const norm = (s: string) => s.replace(/^[-*]\s+/, '').trim().toLowerCase();
  const known = new Set(have.map(norm));
  const added = facts.map((f) => `- ${f.trim()}`).filter((b) => {
    const k = norm(b);
    if (!k || known.has(k)) return false;
    known.add(k);
    return true;
  });
  const bullets = [...have, ...added];
  const section = `${FROM_CONVERSATIONS}\n${bullets.join('\n')}`;
  const at = page.indexOf(FROM_CONVERSATIONS);
  if (at < 0) return [page.trim(), section].filter(Boolean).join('\n\n');
  const rest = page.slice(at + FROM_CONVERSATIONS.length);
  const end = rest.search(/\n##\s/);
  return `${page.slice(0, at)}${section}${end < 0 ? '' : rest.slice(end)}`.trim();
}
