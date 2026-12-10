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

function readViewingActivity(limitText: string): Watched[] | null {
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
  return out.length ? out : null;
}

function readMyList(): string[] | null {
  const names: string[] = [];
  const cards = Array.from(
    document.querySelectorAll<HTMLElement>(
      '.title-card a[aria-label], .title-card .fallback-text, [data-uia="title-card"] a[aria-label], [data-uia="title-card"] .fallback-text, .galleryLockups a[aria-label], .ptrack-content a[aria-label], .slider-item a[aria-label], [data-uia="title-card"] img[alt], .title-card img[alt]',
    ),
  );
  for (const el of cards) {
    const text = (el.getAttribute('aria-label') || el.getAttribute('alt') || el.innerText || '').trim();
    if (text && !/^play$/i.test(text) && !/^more info$/i.test(text)) names.push(text);
  }
  return names.length ? Array.from(new Set(names)) : null;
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

const notSignedIn = { ok: false, summary: 'Netflix is not signed in yet. Open Connections → Netflix → Sign in.' };
const gate = () => {
  const url = currentUrl(NETFLIX_SITE);
  if (/\/login/.test(url)) return 'Netflix asked to sign in again. Open Connections → Netflix → Sign in.';
  if (/\/profiles|ProfilesGate/i.test(url)) return 'Netflix wants you to pick a profile first. Open Connections → Netflix → Sign in and choose your profile.';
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
    return (await isSignedIn(NETFLIX_SITE))
      ? { status: 'online', detail: 'Signed in · viewing activity and My List' }
      : { status: 'disconnected', detail: 'Sign in to Netflix on this computer' };
  },
  async execute(action, params) {
    if (action === 'sign_in') {
      const r = await openSignIn(NETFLIX_SITE, { force: Boolean(params.force) });
      return r.signedIn
        ? { ok: true, summary: 'Signed in to Netflix. If you have several profiles, Hollo reads the one you picked last on this computer.' }
        : { ok: false, summary: 'Not signed in to Netflix yet. Try again and finish signing in in the window.' };
    }
    if (action === 'sign_out') {
      await signOut(NETFLIX_SITE);
      return { ok: true, summary: 'Netflix is signed out in Hollo on this computer.' };
    }
    if (!(await isSignedIn(NETFLIX_SITE))) return notSignedIn;
    if (action === 'history') {
      const limit = String(Math.min(200, Math.max(1, Number(params.limit) || 40)));
      const rows = await readSignedInPage(NETFLIX_SITE, '/viewingactivity', readViewingActivity, limit);
      if (!rows) return { ok: false, summary: gate() || 'No viewing activity found on Netflix.' };
      const shows = foldByShow(rows);
      return {
        ok: true,
        summary: `Watched lately on Netflix:\n${shows.map((s) => `- ${s.title} (last ${s.last}${s.episodes > 1 ? `, ${s.episodes} episodes` : ''})`).join('\n')}`,
        data: { shows, rows },
      };
    }
    if (action === 'my_list') {
      const names = await readSignedInPage(NETFLIX_SITE, '/browse/my-list', readMyList);
      if (!names) return { ok: false, summary: gate() || 'My List looks empty on Netflix.' };
      return { ok: true, summary: `Your Netflix My List:\n${names.map((n) => `- ${n}`).join('\n')}`, data: names };
    }
    return { ok: false, summary: `Unknown Netflix action: ${action}` };
  },
};
