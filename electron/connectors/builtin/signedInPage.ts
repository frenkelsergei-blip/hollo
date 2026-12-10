/// <reference lib="dom" />
/**
 * A website the user signs in to once, in its own browser session (partition), that Hollo then reads
 * in a hidden window: YouTube Music's library, Netflix's viewing activity. Only fixed page functions
 * run there; the window has no Hollo preload and never leaves its site.
 */
import { BrowserWindow, session } from 'electron';
import { setTimeout as delay } from 'node:timers/promises';

export interface SignedInSite {
  title: string;
  /** e.g. https://music.youtube.com */
  origin: string;
  partition: string;
  /** Where to send the user to sign in */
  signInUrl: string;
  /** Optional URL pattern the site navigates to once sign-in (and profile picking) is actually complete */
  readyUrl?: RegExp;
  /** A cookie that exists only while signed in */
  cookie: { url: string; names: string[] };
  /**
   * Another Hollo session that may already be signed in to the same account (YouTube in Feeds is
   * the same Google sign-in as YouTube Music). Never used on its own: only when the person presses
   * "Use my YouTube sign-in" for this one service (see shareSignIn).
   */
  shareFrom?: { partition: string; label: string; cookie: { url: string; names: string[] }; domains: RegExp };
}

/** Google turns away sign-ins from browsers that name themselves Electron; look like plain Chrome. */
function plainChrome(partition: string): void {
  const ses = session.fromPartition(partition);
  const ua = ses.getUserAgent().replace(/\s(Electron|hollo|orion[\w-]*|Hollo)\/\S+/gi, '');
  ses.setUserAgent(ua);
}

/** Whether the other session named in shareFrom is signed in (so the explicit offer can be shown). */
export async function canShareSignIn(site: SignedInSite): Promise<boolean> {
  if (!site.shareFrom) return false;
  try {
    const cookies = await session.fromPartition(site.shareFrom.partition).cookies.get({ url: site.shareFrom.cookie.url });
    return cookies.some((c) => site.shareFrom!.cookie.names.includes(c.name) && Boolean(c.value));
  } catch {
    return false;
  }
}

/**
 * Copy the sign-in cookies of shareFrom into this service's own session. Only ever called from an
 * action the person starts by hand ("Use my YouTube sign-in"); the copy is this service's own from
 * then on, so turning one off never signs the other out. Returns how many cookies were copied.
 */
export async function shareSignIn(site: SignedInSite): Promise<number> {
  if (!site.shareFrom) return 0;
  const target = session.fromPartition(site.partition);
  let copied = 0;
  {
    const cookies = await session.fromPartition(site.shareFrom.partition).cookies.get({}).catch(() => []);
    for (const c of cookies) {
      const host = (c.domain || '').replace(/^\./, '');
      if (!site.shareFrom.domains.test(host)) continue;
      await target.cookies
        .set({
          url: `https://${host}${c.path || '/'}`,
          name: c.name,
          value: c.value,
          // host-only and __Host- cookies must not carry a domain
          ...(c.hostOnly || c.name.startsWith('__Host-') ? {} : { domain: c.domain }),
          path: c.path,
          secure: c.secure,
          httpOnly: c.httpOnly,
          expirationDate: c.expirationDate,
          sameSite: c.sameSite,
        })
        .then(() => copied++)
        .catch(() => undefined);
    }
  }
  return copied;
}

const windows = new Map<string, BrowserWindow>();

function windowFor(site: SignedInSite, show: boolean): BrowserWindow {
  const open = windows.get(site.partition);
  if (open && !open.isDestroyed()) {
    if (show) {
      open.show();
      open.focus();
    }
    return open;
  }
  plainChrome(site.partition);
  const win = new BrowserWindow({
    title: site.title,
    width: 1100,
    height: 760,
    show,
    webPreferences: { partition: site.partition, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  const wc = win.webContents;
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.session.setPermissionRequestHandler((_c, _p, callback) => callback(false));
  win.once('closed', () => {
    if (windows.get(site.partition) === win) windows.delete(site.partition);
  });
  windows.set(site.partition, win);
  return win;
}

/** Signed in when the site's login cookie is there. Cheap: no page load. */
export async function isSignedIn(site: SignedInSite): Promise<boolean> {
  try {
    const cookies = await session.fromPartition(site.partition).cookies.get({ url: site.cookie.url });
    return cookies.some((c) => site.cookie.names.includes(c.name) && Boolean(c.value));
  } catch {
    return false;
  }
}

/**
 * Sign in: show the site's sign-in page and wait until the login cookie appears (then the window
 * closes by itself) or the person closes the window. Never borrows another session's sign-in.
 */
export async function openSignIn(site: SignedInSite, opts?: number | { force?: boolean; timeoutMs?: number }): Promise<{ signedIn: boolean }> {
  const timeoutMs = typeof opts === 'number' ? opts : opts?.timeoutMs ?? 5 * 60_000;
  const force = typeof opts === 'object' && Boolean(opts.force);
  if (force) {
    await signOut(site);
  } else if (await isSignedIn(site)) {
    return { signedIn: true };
  }
  const win = windowFor(site, true);
  void win.loadURL(site.signInUrl).catch(() => undefined);
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    await delay(1500);
    if (win.isDestroyed()) return { signedIn: await isSignedIn(site) };
    const url = win.webContents.getURL();
    const urlReady = !site.readyUrl || site.readyUrl.test(url);
    if (urlReady && (await isSignedIn(site))) {
      // Let the site finish its redirect, then get out of the way
      await delay(1500);
      if (!win.isDestroyed()) win.close();
      return { signedIn: true };
    }
  }
  return { signedIn: await isSignedIn(site) };
}

/** Forget the sign-in (Disconnect): only this service's own session. */
export async function signOut(site: SignedInSite): Promise<void> {
  const open = windows.get(site.partition);
  if (open && !open.isDestroyed()) open.close();
  await session.fromPartition(site.partition).clearStorageData({ storages: ['cookies', 'localstorage', 'serviceworkers', 'cachestorage'] }).catch(() => undefined);
}

const readLocks = new Map<string, Promise<unknown>>();

/**
 * Load `path` in the hidden window and run `fn` in the page until it returns something that isn't
 * null (pages render after load), or give up after `waitMs`. Serialized per partition so two
 * concurrent reads (e.g. history + my_list) never clobber each other's navigation.
 */
export async function readSignedInPage<T>(site: SignedInSite, path: string, fn: (input: string) => T | null, input = '', waitMs = 12000): Promise<T | null> {
  const prev = readLocks.get(site.partition) || Promise.resolve();
  const run = prev.catch(() => undefined).then(async () => {
    const win = windowFor(site, false);
    const url = site.origin + path;
    await Promise.race([win.loadURL(url).catch(() => undefined), delay(15000)]);
    const started = Date.now();
    while (Date.now() - started < waitMs) {
      if (win.isDestroyed()) return null;
      if (!win.webContents.getURL().startsWith(site.origin + '/')) return null;
      const value = await win.webContents
        .executeJavaScript(`location.origin === ${JSON.stringify(site.origin)} ? (${fn.toString()})(${JSON.stringify(input)}) : null`, true)
        .catch(() => null);
      if (value !== null && value !== undefined) return value as T;
      await delay(600);
    }
    return null;
  });
  readLocks.set(site.partition, run);
  return run;
}

/** Where the hidden window ended up, e.g. a login page after a signed-out read. */
export function currentUrl(site: SignedInSite): string {
  const win = windows.get(site.partition);
  return win && !win.isDestroyed() ? win.webContents.getURL() : '';
}
