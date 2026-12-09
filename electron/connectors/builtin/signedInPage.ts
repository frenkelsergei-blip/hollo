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
  /** A cookie that exists only while signed in */
  cookie: { url: string; names: string[] };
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

/** Show the site's sign-in page in its own window. */
export async function openSignIn(site: SignedInSite): Promise<void> {
  const win = windowFor(site, true);
  await win.loadURL(site.signInUrl).catch(() => undefined);
}

/**
 * Load `path` in the hidden window and run `fn` in the page until it returns something that isn't
 * null (pages render after load), or give up after `waitMs`.
 */
export async function readSignedInPage<T>(site: SignedInSite, path: string, fn: (input: string) => T | null, input = '', waitMs = 12000): Promise<T | null> {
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
}

/** Where the hidden window ended up, e.g. a login page after a signed-out read. */
export function currentUrl(site: SignedInSite): string {
  const win = windows.get(site.partition);
  return win && !win.isDestroyed() ? win.webContents.getURL() : '';
}
