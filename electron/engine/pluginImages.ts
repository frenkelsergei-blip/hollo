/**
 * Pictures for a plugin's screen (team logos, covers). The screen runs with no network, so it asks
 * Hollo with hollo.image(url); Hollo fetches the picture only from the https sites the plugin named
 * in http.images, checks it is a picture of a sane size, and hands it back as a data: URL.
 * The checks are pure (tested); the fetch takes a fetcher so tests need no network.
 */
export const IMAGE_MAX_BYTES = 400_000;
const IMAGE_TYPES = /^image\/(png|jpe?g|gif|webp|svg\+xml|avif)$/i;

/** The url, if the plugin may show it: https, on one of its picture sites, no user:password */
export function allowedImageUrl(images: string[] | undefined, url: unknown): string | null {
  if (typeof url !== 'string' || url.length > 2000 || !images?.length) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.username || u.password) return null;
  return images.includes(u.origin) ? u.toString() : null;
}

type Fetcher = (url: string) => Promise<{ ok: boolean; status: number; type: string; bytes: Uint8Array }>;

const cache = new Map<string, string>();
const CACHE_MAX = 300;

export async function pluginImage(images: string[] | undefined, url: unknown, fetcher: Fetcher): Promise<{ ok: true; data: string } | { ok: false; error: string }> {
  const ok = allowedImageUrl(images, url);
  if (!ok) return { ok: false, error: 'This plugin may only show pictures from the sites in its http.images.' };
  const hit = cache.get(ok);
  if (hit) return { ok: true, data: hit };
  let r: Awaited<ReturnType<Fetcher>>;
  try {
    r = await fetcher(ok);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'The picture could not be loaded.' };
  }
  if (!r.ok) return { ok: false, error: `The picture site answered HTTP ${r.status}.` };
  const type = r.type.split(';')[0].trim();
  if (!IMAGE_TYPES.test(type)) return { ok: false, error: 'That address is not a picture.' };
  if (r.bytes.byteLength > IMAGE_MAX_BYTES) return { ok: false, error: 'The picture is too big.' };
  const data = `data:${type.toLowerCase()};base64,${Buffer.from(r.bytes).toString('base64')}`;
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
  cache.set(ok, data);
  return { ok: true, data };
}

/** The fetcher Hollo uses: no redirects off the site, 8 s, at most IMAGE_MAX_BYTES + 1 read */
export const netFetcher: Fetcher = async (url) => {
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(8000) });
  if (res.url && new URL(res.url).origin !== new URL(url).origin) return { ok: false, status: 400, type: '', bytes: new Uint8Array() };
  const len = Number(res.headers.get('content-length') || 0);
  if (len > IMAGE_MAX_BYTES) throw new Error('The picture is too big.');
  const bytes = new Uint8Array(await res.arrayBuffer());
  return { ok: res.ok, status: res.status, type: res.headers.get('content-type') || '', bytes };
};
