/**
 * The Gallery: free apps people share, kept in the public repository
 * github.com/frenkelsergei-blip/hollo-gallery. Every app there was checked by its CI (schema, loads in
 * Hollo, its screen runs) and merged by a maintainer. On each merge the repository publishes
 * `registry.json` (the list) signed with the Gallery's key (`registry.sig`), and one file per app
 * (`apps/<id>/<id>-<version>.hollo-plugin.json`, the same format as "Share… → Send it as a file").
 *
 * Hollo trusts only a list whose signature matches the public key below, and only an app file whose
 * sha256 and size match the list. Pure: the fetching and installing are in main.ts.
 */
import { createHash, createPublicKey, verify } from 'crypto';

export const GALLERY_REPO = 'https://github.com/frenkelsergei-blip/hollo-gallery';
export const GALLERY_URL = 'https://frenkelsergei-blip.github.io/hollo-gallery/';
/** The Gallery's signing key (its private half is a secret of the gallery repository) */
export const GALLERY_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAEZLgJTTRDHNJvWB3XAk8zhgeQDiwIIir9B1r+lmAWk4=
-----END PUBLIC KEY-----`;
export const GALLERY_FORMAT = 1;
/** An app file larger than this is refused (a manifest and one page) */
export const GALLERY_MAX_APP_BYTES = 1024 * 1024;
/** How long a fetched list is used before asking again */
export const GALLERY_REFRESH_MS = 60 * 60 * 1000;

export interface GalleryApp {
  id: string;
  name: string;
  description: string;
  icon?: string;
  version: string;
  /** GitHub login of the person who shared it */
  author: string;
  category?: string;
  /** Sites it may call */
  sites: string[];
  capabilities: string[];
  screen: boolean;
  records: boolean;
  /** Path of its file, relative to GALLERY_URL */
  file: string;
  sha256: string;
  size: number;
  added?: string;
  updated?: string;
  suggestFor?: { topics?: string[]; connectors?: string[] };
}

export interface GalleryRegistry {
  format: number;
  generated: string;
  apps: GalleryApp[];
  /** Apps taken out of the Gallery (broken or unsafe): Hollo turns them off where they were added */
  blocked: Array<{ id: string; reason: string }>;
}

const ID = /^[a-z0-9][a-z0-9-]{1,40}$/;
const VERSION = /^\d+\.\d+\.\d+$/;
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const strs = (v: unknown, max = 20) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, max) : []);

/** Does the list carry the Gallery's signature? (Ed25519 over the exact bytes of registry.json) */
export function verifyRegistry(bytes: Buffer | string, signatureBase64: string, publicKeyPem = GALLERY_PUBLIC_KEY): boolean {
  try {
    const sig = Buffer.from(String(signatureBase64 || '').trim(), 'base64');
    if (sig.length !== 64) return false;
    return verify(null, Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes, 'utf-8'), createPublicKey(publicKeyPem), sig);
  } catch {
    return false;
  }
}

/** A safe relative path under the Gallery site: apps/<id>/<file> */
export function safeGalleryPath(p: unknown, id: string): string | null {
  const s = typeof p === 'string' ? p : '';
  if (!s.startsWith(`apps/${id}/`) || s.includes('..') || s.includes('\\') || /^[a-z]+:|^\//i.test(s) || !/^[\w./-]+$/.test(s)) return null;
  return s;
}

/** The list, with every entry checked; anything malformed is left out rather than trusted */
export function parseRegistry(input: unknown): GalleryRegistry | { error: string } {
  if (!input || typeof input !== 'object') return { error: 'The Gallery list is not readable' };
  const r = input as Record<string, unknown>;
  if (r.format !== GALLERY_FORMAT) return { error: 'This Gallery list is for another version of Hollo. Update Hollo to see it.' };
  const apps: GalleryApp[] = [];
  for (const raw of Array.isArray(r.apps) ? r.apps : []) {
    if (!raw || typeof raw !== 'object') continue;
    const a = raw as Record<string, unknown>;
    const id = str(a.id, 41);
    const file = safeGalleryPath(a.file, id);
    if (!ID.test(id) || !VERSION.test(str(a.version, 20)) || !file || !/^[a-f0-9]{64}$/.test(str(a.sha256, 64))) continue;
    const size = Number(a.size);
    if (!Number.isFinite(size) || size <= 0 || size > GALLERY_MAX_APP_BYTES) continue;
    if (apps.some((x) => x.id === id)) continue;
    const sf = a.suggestFor && typeof a.suggestFor === 'object' ? (a.suggestFor as Record<string, unknown>) : undefined;
    apps.push({
      id,
      name: str(a.name, 60) || id,
      description: str(a.description, 400),
      icon: str(a.icon, 40) || undefined,
      version: str(a.version, 20),
      author: str(a.author, 40).replace(/[^\w-]/g, ''),
      category: str(a.category, 30) || undefined,
      sites: strs(a.sites, 6),
      capabilities: strs(a.capabilities, 6),
      screen: a.screen === true,
      records: a.records === true,
      file,
      sha256: str(a.sha256, 64),
      size,
      added: str(a.added, 30) || undefined,
      updated: str(a.updated, 30) || undefined,
      suggestFor: sf ? { topics: strs(sf.topics), connectors: strs(sf.connectors) } : undefined,
    });
  }
  const blocked = (Array.isArray(r.blocked) ? r.blocked : [])
    .map((b) => (b && typeof b === 'object' ? { id: str((b as Record<string, unknown>).id, 41), reason: str((b as Record<string, unknown>).reason, 200) } : null))
    .filter((b): b is { id: string; reason: string } => Boolean(b && ID.test(b.id)));
  return { format: GALLERY_FORMAT, generated: str(r.generated, 40), apps: apps.filter((a) => !blocked.some((b) => b.id === a.id)), blocked };
}

/** An app file from the Gallery, checked against its list entry; returns its text for the review */
export function checkAppFile(bytes: Buffer, app: GalleryApp): { text: string } | { error: string } {
  if (bytes.length !== app.size || bytes.length > GALLERY_MAX_APP_BYTES) return { error: `${app.name} did not download completely. Try again.` };
  if (createHash('sha256').update(bytes).digest('hex') !== app.sha256) return { error: `${app.name} does not match the Gallery list, so it was not added.` };
  const text = bytes.toString('utf-8');
  try {
    const v = JSON.parse(text) as { holloPlugin?: number; plugin?: { id?: unknown; version?: unknown } };
    if (v.holloPlugin !== 1 || !v.plugin || v.plugin.id !== app.id || v.plugin.version !== app.version) return { error: `${app.name}'s file is not the app the Gallery lists.` };
  } catch {
    return { error: `${app.name}'s file is not readable.` };
  }
  return { text };
}

/** Is version a newer than b? (x.y.z) */
export function newerVersion(a: string, b: string): boolean {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  }
  return false;
}
