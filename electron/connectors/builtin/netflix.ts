/// <reference lib="dom" />
/**
 * Netflix, the account: what you watched (Account → Viewing activity) and My List. Netflix has no
 * public API, so Hollo reads those pages in a window you signed in to once, on this computer.
 */
import { HolloConnector } from '../types';
import { currentUrl, isSignedIn, openSignIn, readSignedInPage, SignedInSite, signOut } from './signedInPage';

export const NETFLIX_SITE: SignedInSite = {
  title: 'Netflix',
  origin: 'https://www.netflix.com',
  partition: 'persist:hollo-netflix',
  signInUrl: 'https://www.netflix.com/login',
  // Wait until user finishes login AND picks a profile (lands on /browse or /viewingactivity, not /login or /ProfilesGate)
  readyUrl: /^https:\/\/www\.netflix\.com\/(browse|viewingactivity|account)/i,
  // Netflix sets a guest NetflixId cookie before login; SecureNetflixId is set only for signed-in sessions
  cookie: { url: 'https://www.netflix.com', names: ['SecureNetflixId'] },
};

export interface Watched {
  date: string;
  title: string;
  /** The show, for an episode ("Show: Season 1: Episode") */
  show?: string;
}

type PageResult<T> = { ok: true; data: T } | { ok: false; gate: 'login' | 'profile' | 'empty' };

function readViewingActivity(limitText: string): PageResult<Watched[]> | null {
  if (document.querySelector('form[data-uia="login-form"], input[name="userLoginId"], .login-form')) return { ok: false, gate: 'login' };
  if (document.querySelector('.choose-profile, [data-uia="profile-gate-container"], .profile-gate-label')) return { ok: false, gate: 'profile' };
  const limit = Number(limitText) || 40;
  const rows = Array.from(document.querySelectorAll<HTMLElement>('li.retableRow, .retable li, [data-uia="viewing-activity-row"]'));
  if (!rows.length) return null;
  const out: Watched[] = [];
  for (const row of rows) {
    const date = row.querySelector<HTMLElement>('.date, .col.date, [data-uia="viewing-activity-date"]')?.innerText.trim() || '';
    const title = row.querySelector<HTMLElement>('.title a, .col.title a, .title, [data-uia="viewing-activity-title"]')?.innerText.trim() || '';
    if (!title) continue;
    const show = title.includes(':') ? title.split(':')[0].trim() : undefined;
    out.push({ date, title, show });
    if (out.length >= limit) break;
  }
  return out.length ? { ok: true, data: out } : null;
}

function readMyList(): PageResult<string[]> | null {
  if (document.querySelector('form[data-uia="login-form"], input[name="userLoginId"], .login-form')) return { ok: false, gate: 'login' };
  if (document.querySelector('.choose-profile, [data-uia="profile-gate-container"], .profile-gate-label')) return { ok: false, gate: 'profile' };

  const names: string[] = [];
  const skip = /^(play|more info|netflix|home|tv shows|movies|my list|browse by languages|new & popular|search|notifications|account|sign out)$/i;
  const add = (raw?: string | null) => {
    const text = String(raw || '').replace(/\s+/g, ' ').trim();
    if (text && text.length > 1 && text.length < 180 && !skip.test(text)) names.push(text);
  };

  // 1. Primary DOM selectors (gallery / grid / slider cards)
  const cards = Array.from(
    document.querySelectorAll<HTMLElement>(
      '.title-card a[aria-label], .title-card .fallback-text, .title-card-container a[aria-label], .title-card-container .fallback-text, [data-uia="title-card"] a[aria-label], [data-uia="title-card"] .fallback-text, .galleryLockups a[aria-label], .ptrack-content a[aria-label], .slider-item a[aria-label], [data-uia="title-card"] img[alt], .title-card img[alt], .boxart-container img[alt], a[href*="/watch/"][aria-label], a[href*="/title/"][aria-label]',
    ),
  );
  for (const el of cards) {
    add(el.getAttribute('aria-label') || el.getAttribute('alt') || el.innerText);
  }

  // 2. Fallback: Netflix's hydrated Falcor cache (resilient to DOM class renames)
  if (!names.length) {
    try {
      const cache = (window as unknown as { netflix?: { falcorCache?: Record<string, Record<string, unknown>> } }).netflix?.falcorCache;
      const mylist = cache?.mylist;
      const videos = cache?.videos as Record<string, { title?: { value?: string }; summary?: { value?: { title?: string } } }> | undefined;
      if (mylist && videos) {
        for (const entry of Object.values(mylist)) {
          const ref = (entry as { value?: unknown[] })?.value;
          const vid = Array.isArray(ref) && ref[0] === 'videos' ? String(ref[1]) : '';
          const v = vid ? videos[vid] : undefined;
          add(v?.title?.value || v?.summary?.value?.title);
        }
      }
      if (!names.length && videos) {
        for (const v of Object.values(videos)) {
          const rec = v as { queue?: { value?: { inQueue?: boolean } }; title?: { value?: string } };
          if (rec?.queue?.value?.inQueue) add(rec.title?.value);
        }
      }
    } catch {
      // ignore page state access issues
    }
  }

  if (names.length) return { ok: true, data: Array.from(new Set(names)) };
  if (document.querySelector('.empty-list, .no-items, [data-uia="empty-my-list"], .gallery-empty')) return { ok: false, gate: 'empty' };
  return null;
}

/** "Show: Season 2: Ep" rows folded into one line per show, newest first. Pure, for tests. */
export function foldByShow(rows: Watched[]): Array<{ title: string; last: string; episodes: number }> {
  const seen = new Map<string, { title: string; last: string; episodes: number }>();
  for (const r of rows) {
    const key = r.show || r.title;
    const hit = seen.get(key);
    if (hit) hit.episodes += 1;
    else seen.set(key, { title: key, last: r.date, episodes: 1 });
  }
  return [...seen.values()];
}

let lastSessionIssue = '';

const notSignedIn = { ok: false, summary: 'Netflix is not signed in yet. Open Connections → Netflix → Sign in.' };
const gateMessage = (kind?: 'login' | 'profile' | 'empty') => {
  const url = currentUrl(NETFLIX_SITE);
  if (kind === 'login' || /\/login/i.test(url)) {
    lastSessionIssue = 'Session expired — click Sign in again';
    return 'Netflix asked to sign in again. Open Connections → Netflix → Sign in.';
  }
  if (kind === 'profile' || /\/profiles|ProfilesGate/i.test(url)) {
    lastSessionIssue = 'Profile picker shown — click Sign in and choose your profile';
    return 'Netflix wants you to pick a profile first. Open Connections → Netflix → Sign in and choose your profile.';
  }
  return '';
};

export const netflixConnector: HolloConnector = {
  id: 'netflix',
  name: 'Netflix',
  category: 'media',
  tier: 'official',
  description: 'What you watched on Netflix and your My List, so Hollo can pick up where you left off and suggest what to watch next.',
  configSchema: [],
  actions: [
    { name: 'sign_in', permission: 'write', description: 'Open Netflix to sign in and choose your profile on this computer' },
    { name: 'sign_out', permission: 'write', description: 'Sign Netflix out in Hollo on this computer' },
    { name: 'history', permission: 'read', description: 'Titles you watched lately, one line per show', paramsSchema: { limit: 'number?' } },
    { name: 'my_list', permission: 'read', description: 'The titles in your My List' },
  ],
  promptInstructions: () => [
    '- connector="netflix", action="history", params={"limit":40} — What the user watched lately on Netflix (one line per show).',
    '- connector="netflix", action="my_list", params={} — The titles saved in their Netflix My List.',
  ],
  async healthCheck() {
    if (!(await isSignedIn(NETFLIX_SITE))) {
      lastSessionIssue = '';
      return { status: 'disconnected', detail: 'Sign in to Netflix on this computer' };
    }
    if (lastSessionIssue) return { status: 'error', detail: lastSessionIssue };
    return { status: 'online', detail: 'Signed in · viewing activity and My List' };
  },
  async execute(action, params) {
    if (action === 'sign_in') {
      const r = await openSignIn(NETFLIX_SITE, { force: Boolean(params.force) });
      if (r.signedIn) lastSessionIssue = '';
      return r.signedIn
        ? { ok: true, summary: 'Signed in to Netflix. If you have several profiles, Hollo reads the one you picked last on this computer.' }
        : { ok: false, summary: 'Not signed in to Netflix yet. Try again and finish signing in in the window.' };
    }
    if (action === 'sign_out') {
      lastSessionIssue = '';
      await signOut(NETFLIX_SITE);
      return { ok: true, summary: 'Netflix is signed out in Hollo on this computer.' };
    }
    if (!(await isSignedIn(NETFLIX_SITE))) return notSignedIn;
    if (action === 'history') {
      const limit = String(Math.min(200, Math.max(1, Number(params.limit) || 40)));
      const res = await readSignedInPage(NETFLIX_SITE, '/viewingactivity', readViewingActivity, limit);
      if (!res || !res.ok) {
        return { ok: false, summary: gateMessage(res && !res.ok ? res.gate : undefined) || 'No viewing activity found on Netflix.' };
      }
      lastSessionIssue = '';
      const shows = foldByShow(res.data);
      return {
        ok: true,
        summary: `Watched lately on Netflix:\n${shows.map((s) => `- ${s.title} (last ${s.last}${s.episodes > 1 ? `, ${s.episodes} episodes` : ''})`).join('\n')}`,
        data: { shows, rows: res.data },
      };
    }
    if (action === 'my_list') {
      const res = await readSignedInPage(NETFLIX_SITE, '/browse/my-list', readMyList);
      if (!res || !res.ok) {
        if (res && !res.ok && res.gate === 'empty') {
          lastSessionIssue = '';
          return { ok: true, summary: 'Your Netflix My List is empty.', data: [] };
        }
        return { ok: false, summary: gateMessage(res && !res.ok ? res.gate : undefined) || 'Could not read My List on Netflix. Try Sign in again and select your profile.' };
      }
      lastSessionIssue = '';
      return { ok: true, summary: `Your Netflix My List:\n${res.data.map((n) => `- ${n}`).join('\n')}`, data: res.data };
    }
    return { ok: false, summary: `Unknown Netflix action: ${action}` };
  },
};
