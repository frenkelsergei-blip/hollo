/**
 * What an add-on lets a paired phone do. By default nothing: `invokeExtension` is for the computer only
 * (engine/phoneAccess.ts). An add-on whose screen also makes sense on the phone gives a handler of its
 * own for it, so it decides call by call, and may name a small server of its own on this computer
 * whose pictures and sounds the phone needs. Nothing else of that server is reachable through Hollo.
 */
export interface PhoneAccess {
  handler: (...args: unknown[]) => unknown;
  /** Where its pictures and sounds are, e.g. http://127.0.0.1:4870. The phone gets them under /ext/<name>/ */
  files?: () => string;
}

const open = new Map<string, PhoneAccess>();

export function openToPhone(name: string, access: PhoneAccess): void {
  open.set(name, access);
}

export const phoneExtension = (name: unknown): PhoneAccess | undefined => (typeof name === 'string' ? open.get(name) : undefined);

/** "/ext/sample/art/cat.webp" → the same file on the add-on's own server, or null when it isn't one */
export function extensionFile(path: string): string | null {
  const m = /^\/ext\/([\w-]{1,40})(\/[\w./%-]+)$/.exec(path);
  const base = m && open.get(m[1])?.files?.();
  if (!m || !base) return null;
  let from: URL;
  let to: URL;
  try {
    from = new URL(base);
    to = new URL(m[2], from);
  } catch {
    return null;
  }
  if (from.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(from.hostname)) return null;
  // never its API, and never an address elsewhere ("//other.host/…")
  if (to.origin !== from.origin || /^\/+api(\/|$)/i.test(decodeURIComponent(to.pathname))) return null;
  return to.href;
}

/** Only pictures and sounds: a page or a script would run with Hollo's own address */
export const extensionFileType = (type: string | null): boolean => /^(image\/(?!svg)|audio\/)/i.test(type || '');
