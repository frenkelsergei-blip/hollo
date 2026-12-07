/**
 * Feeds that didn't load, said plainly ("3 podcast feeds didn't load") instead of failing
 * silently. Pure: the caller counts.
 */
export type FeedKind = 'rss' | 'youtube' | 'x';

const NOUN: Record<FeedKind, [string, string]> = {
  rss: ['podcast feed', 'podcast feeds'],
  youtube: ['YouTube channel', 'YouTube channels'],
  x: ['X profile', 'X profiles'],
};

export function feedFailureNote(failed: Partial<Record<FeedKind, number>>): string | undefined {
  const parts = (Object.keys(NOUN) as FeedKind[])
    .filter((k) => (failed[k] || 0) > 0)
    .map((k) => `${failed[k]} ${NOUN[k][failed[k] === 1 ? 0 : 1]}`);
  if (parts.length === 0) return undefined;
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  return `${list} didn't load this time. They'll be tried again on the next refresh.`;
}

/** "Tibo@thsottiaux" (X's name block, glued together) → "Tibo (@thsottiaux)" */
export function cleanXAuthor(raw: string | undefined): string | undefined {
  const text = (raw || '').replace(/\s+/g, ' ').trim();
  if (!text) return undefined;
  const at = text.lastIndexOf('@');
  if (at <= 0) return text;
  const name = text.slice(0, at).trim();
  const handle = text.slice(at + 1).trim().split(/\s/)[0];
  if (!handle) return name;
  return name ? `${name} (@${handle})` : `@${handle}`;
}
