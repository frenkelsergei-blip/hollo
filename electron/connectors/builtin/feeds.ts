/// <reference lib="dom" />

import { cleanXAuthor, FeedKind, feedFailureNote } from '../../engine/feedHealth';
import { FollowPlatform, withoutChannel, xHandleOf } from '../../engine/unfollowIntent';
import { BrowserWindow } from 'electron';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { getStore } from '../../store';
import { HolloConnector } from '../types';

const execFileAsync = promisify(execFile);

export interface PodcastSearchResult {
  name: string;
  artist: string;
  feedUrl: string;
  artwork?: string;
}

/** Search any podcast by name (Hebrew or English) via Apple's free iTunes Search API. */
export async function searchPodcasts(query: string): Promise<PodcastSearchResult[]> {
  const q = query.trim();
  if (!q) return [];
  try {
    const show = q.match(/^https:\/\/podcasts\.apple\.com\/([a-z]{2})\/podcast\/[^?#]*\bid(\d+)(?:[?#]|$)/i);
    const endpoint = show
      ? `https://itunes.apple.com/lookup?entity=podcast&country=${show[1]}&id=${show[2]}`
      : `https://itunes.apple.com/search?media=podcast&limit=8&country=${/[֐-׿]/.test(q) ? 'IL' : 'US'}&term=${encodeURIComponent(q)}`;
    const res = await fetch(endpoint, {
      headers: { 'User-Agent': 'Hollo-Assistant/1.0' },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      results?: Array<{ collectionName?: string; trackName?: string; artistName?: string; feedUrl?: string; artworkUrl60?: string; artworkUrl100?: string }>;
    };
    return (data.results || [])
      .filter((r) => Boolean(r.feedUrl))
      .map((r) => ({
        name: (r.collectionName || r.trackName || 'Podcast').trim(),
        artist: (r.artistName || '').trim(),
        feedUrl: String(r.feedUrl),
        artwork: r.artworkUrl100 || r.artworkUrl60,
      }));
  } catch {
    return [];
  }
}

/** Read subscribed podcasts from the local macOS Apple Podcasts library (read-only). */
async function readApplePodcastsMac(): Promise<{ ok: boolean; podcasts: Array<{ title: string; feedUrl: string; priority?: number }>; error?: string }> {
  if (process.platform !== 'darwin') return { ok: false, podcasts: [], error: 'The Apple Podcasts library can be imported on a Mac only. Add shows by name in Connections.' };
  const dbPath = path.join(os.homedir(), 'Library/Group Containers/243LU875E5.groups.com.apple.podcasts/Documents/MTLibrary.sqlite');
  const query = async (sql: string) => {
    const { stdout } = await execFileAsync('/usr/bin/sqlite3', ['-readonly', '-json', dbPath, sql], { timeout: 6000 });
    return JSON.parse(stdout.trim() || '[]');
  };
  try {
    await fs.promises.access(dbPath, fs.constants.R_OK);
    const columns = new Set((await query('PRAGMA table_info(ZMTPODCAST)') as Array<{ name: string }>).map((row) => row.name));
    const follow = columns.has('ZSUBSCRIBED') ? 'ZSUBSCRIBED' : columns.has('ZFOLLOWED') ? 'ZFOLLOWED' : undefined;
    if (!follow || !columns.has('ZFEEDURL') || !columns.has('ZTITLE')) {
      return { ok: false, podcasts: [], error: 'Hollo could not identify followed shows in this Apple Podcasts library. You can add shows by name in Connections.' };
    }
    const hidden = columns.has('ZISHIDDEN') ? ' AND COALESCE(P.ZISHIDDEN, 0) = 0' : '';
    const ep = new Set((await query('PRAGMA table_info(ZMTEPISODE)') as Array<{ name: string }>).map(({ name }) => name));
    const lastPlayed = ['ZLASTDATEPLAYED', 'ZLASTPLAYEDDATE'].find((name) => ep.has(name));
    const playback = lastPlayed && ep.has('ZPODCAST') && columns.has('Z_PK')
      ? `COALESCE((SELECT MAX(E.${lastPlayed}) FROM ZMTEPISODE E WHERE E.ZPODCAST = P.Z_PK), 0)`
      : '0';
    const since = Date.now() / 1000 - Date.UTC(2001, 0, 1) / 1000 - 90 * 86_400;
    const rows = await query(`SELECT COALESCE(P.ZTITLE, '') AS title, P.ZFEEDURL AS feedUrl, ${playback} AS played
      FROM ZMTPODCAST P WHERE P.${follow} = 1 AND P.ZFEEDURL IS NOT NULL${hidden} ORDER BY played DESC, P.ZTITLE`) as Array<{ title: string; feedUrl: string; played: number }>;
    const podcasts = rows
      .filter(({ feedUrl }) => /^https?:\/\//i.test(feedUrl.trim()))
      .map(({ title, feedUrl, played }) => ({ title: title.trim() || 'Podcast', feedUrl: feedUrl.trim(), priority: played > since ? 5 : 0 }));
    return { ok: true, podcasts };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      podcasts: [],
      error: /authorization|operation not permitted|permission|EPERM|EACCES|unable to open database/i.test(msg)
        ? 'macOS denied Hollo access to the Apple Podcasts library. Allow access on the computer or add shows by name in Connections.'
        : /ENOENT/i.test(msg) ? 'The Apple Podcasts library is not available on this computer. Open Apple Podcasts and check that Sync Library is enabled.'
          : 'Hollo could not read the Apple Podcasts library. Try again or add shows by name in Connections.',
    };
  }
}

export interface FeedItem {
  source: 'youtube' | 'x' | 'rss';
  title: string;
  author?: string;
  url: string;
  published?: string;
  publishedLabel?: string;
  thumb?: string;
  duration?: string;
  accountFeed?: boolean;
  explicitFollow?: boolean;
  libraryPriority?: number;
  excerpt?: string;
}

const FRESHNESS_DAYS = { x: 7, rss: 30 } as const;
const DAY_MS = 86_400_000;

function recentDatedItems(items: FeedItem[], source: 'x' | 'rss', now: number): FeedItem[] {
  const oldest = now - FRESHNESS_DAYS[source] * DAY_MS;
  return items
    .map((item) => ({ item, date: Date.parse(item.published || '') }))
    .filter(({ date }) => date >= oldest && date <= now)
    .sort((a, b) => b.date - a.date)
    .map(({ item, date }) => ({ ...item, published: new Date(date).toISOString() }));
}

const YT_PARTITION = 'persist:orion-youtube';
const X_PARTITION = 'persist:orion-x';

let ytWindow: BrowserWindow | null = null;
let xWindow: BrowserWindow | null = null;

function decodeXml(s: string): string {
  return s
    .replace(/<!\[CDATA\[|\]\]>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function createAuthWindow(title: string, partition: string, show: boolean): BrowserWindow {
  const win = new BrowserWindow({
    title,
    width: 1120,
    height: 760,
    show,
    webPreferences: {
      partition,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  return win;
}

function getYouTubeWindow(show = false): BrowserWindow {
  if (ytWindow && !ytWindow.isDestroyed()) {
    if (show) {
      ytWindow.show();
      ytWindow.focus();
    }
    return ytWindow;
  }
  const win = createAuthWindow('YouTube — Hollo Feed Session', YT_PARTITION, show);
  win.once('closed', () => {
    if (ytWindow === win) ytWindow = null;
  });
  ytWindow = win;
  return win;
}

function getXWindow(show = false): BrowserWindow {
  if (xWindow && !xWindow.isDestroyed()) {
    if (show) {
      xWindow.show();
      xWindow.focus();
    }
    return xWindow;
  }
  const win = createAuthWindow('X — Hollo Feed Session', X_PARTITION, show);
  win.once('closed', () => {
    if (xWindow === win) xWindow = null;
  });
  xWindow = win;
  return win;
}

export async function resolveYouTubeChannelFeed(entry: string): Promise<string | null> {
  const clean = entry.trim();
  if (!clean) return null;
  if (clean.includes('/feeds/videos.xml')) return clean;
  const idMatch = clean.match(/UC[\w-]{22}/);
  if (idMatch) return `https://www.youtube.com/feeds/videos.xml?channel_id=${idMatch[0]}`;
  const url = /^https?:\/\//i.test(clean)
    ? clean
    : `https://www.youtube.com/${clean.startsWith('@') ? clean : `@${clean}`}`;
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36' },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return null;
    const html = await res.text();
    const rss = html.match(/https:\/\/www\.youtube\.com\/feeds\/videos\.xml\?channel_id=UC[\w-]{22}/)?.[0];
    if (rss) return rss;
    const cid = html.match(/"channelId":"(UC[\w-]{22})"/)?.[1];
    return cid ? `https://www.youtube.com/feeds/videos.xml?channel_id=${cid}` : null;
  } catch {
    return null;
  }
}

function feedExcerpt(value: string): string | undefined {
  const plain = decodeXml(decodeXml(value).replace(/<[^>]+>/g, ' '));
  return plain.slice(0, 1200) || undefined;
}

/** Feeds whose last fetch failed (url → kind), for the "didn't load" note */
const failedFeeds = new Map<string, FeedKind>();

/** How many feeds of each kind failed on their last fetch, among those still followed */
export function feedFailures(urls?: Set<string>): Partial<Record<FeedKind, number>> {
  const out: Partial<Record<FeedKind, number>> = {};
  for (const [url, kind] of failedFeeds) if (!urls || urls.has(url)) out[kind] = (out[kind] || 0) + 1;
  return out;
}

async function parseFeedXml(url: string, source: 'youtube' | 'rss'): Promise<FeedItem[]> {
  const items = await parseFeedXmlInner(url, source);
  if (items === null) failedFeeds.set(url, source);
  else failedFeeds.delete(url);
  return items || [];
}

/** null: the feed could not be fetched (not the same as a feed with nothing new) */
async function parseFeedXmlInner(url: string, source: 'youtube' | 'rss'): Promise<FeedItem[] | null> {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Hollo-Assistant/1.0', Accept: 'application/atom+xml, application/rss+xml, text/xml' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const xml = await res.text();
    const out: FeedItem[] = [];

    // Atom (<entry>) — YouTube & modern feeds
    const entries = Array.from(xml.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/g));
    for (const m of entries) {
      const block = m[1];
      const title = decodeXml(block.match(/<title[^>]*>([\s\S]*?)<\/title>/)?.[1] || '');
      const link = block.match(/<link[^>]+href="([^"]+)"/)?.[1] || '';
      const author = decodeXml(block.match(/<author>[\s\S]*?<name>([\s\S]*?)<\/name>/)?.[1] || '');
      const published = decodeXml(block.match(/<published\b[^>]*>([\s\S]*?)<\/published>/i)?.[1] || '');
      const ytId = link.match(/[?&]v=([\w-]{11})/)?.[1];
      const thumb = ytId ? `https://i.ytimg.com/vi/${ytId}/mqdefault.jpg` : block.match(/<media:thumbnail[^>]+url="([^"]+)"/)?.[1];
      const excerpt = feedExcerpt(block.match(/<(?:media:description|summary)\b[^>]*>([\s\S]*?)<\/(?:media:description|summary)>/i)?.[1] || '');
      if (title && link) out.push({ source, title, author: author || undefined, url: link, published, thumb, excerpt });
    }
    if (out.length > 0) return source === 'rss' ? recentDatedItems(out, source, Date.now()).slice(0, 6) : out.slice(0, 6);

    // RSS 2.0 (<item>) — Podcasts, Substacks, blogs
    const feedTitle = decodeXml(xml.match(/<channel>[\s\S]*?<title[^>]*>([\s\S]*?)<\/title>/)?.[1] || '');
    const channelLink = decodeXml(xml.match(/<channel>[\s\S]*?<link[^>]*>([\s\S]*?)<\/link>/)?.[1] || '');
    const channelThumb = xml.match(/<itunes:image[^>]+href="([^"]+)"/)?.[1] || xml.match(/<image>[\s\S]*?<url>([\s\S]*?)<\/url>/)?.[1]?.trim();
    const items = Array.from(xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/g));
    for (const m of items) {
      const block = m[1];
      const title = decodeXml(block.match(/<title[^>]*>([\s\S]*?)<\/title>/)?.[1] || '');
      const link =
        decodeXml(block.match(/<link[^>]*>([\s\S]*?)<\/link>/)?.[1] || '') ||
        block.match(/<enclosure[^>]+url="([^"]+)"/)?.[1] ||
        channelLink;
      const published = decodeXml(
        block.match(/<pubDate\b[^>]*>([\s\S]*?)<\/pubDate>/i)?.[1]
        || block.match(/<dc:date\b[^>]*>([\s\S]*?)<\/dc:date>/i)?.[1]
        || '',
      );
      const thumb = block.match(/<itunes:image[^>]+href="([^"]+)"/)?.[1] || channelThumb;
      const excerpt = feedExcerpt(block.match(/<(?:description|itunes:summary)\b[^>]*>([\s\S]*?)<\/(?:description|itunes:summary)>/i)?.[1]
        || block.match(/<content:encoded\b[^>]*>([\s\S]*?)<\/content:encoded>/i)?.[1] || '');
      if (title && link) out.push({ source, title, author: feedTitle || undefined, url: link, published, thumb, excerpt });
    }
    return source === 'rss' ? recentDatedItems(out, source, Date.now()).slice(0, 6) : out.slice(0, 6);
  } catch {
    return null;
  }
}

/** Wait for the page to render without blocking the feed on an unavailable source. */
async function waitForValue<T>(read: () => Promise<T>, ready: (value: T) => boolean, timeout = 7500): Promise<T> {
  const end = Date.now() + timeout;
  let value = await read();
  while (!ready(value) && Date.now() < end) {
    await delay(300);
    value = await read();
  }
  return value;
}

async function loadFeedPage(win: BrowserWindow, target: string): Promise<void> {
  const controller = new AbortController();
  try {
    await Promise.race([
      win.loadURL(target),
      delay(12000, undefined, { signal: controller.signal }).then(() => { throw new Error('Feed did not load'); }),
    ]);
  } finally {
    controller.abort();
  }
}

function youtubePublishDate(labels: string[], now = Date.now()) {
  const units: Record<string, number> = {
    minute: 60_000, hour: 3_600_000, day: DAY_MS, week: 7 * DAY_MS, month: 30 * DAY_MS, year: 365 * DAY_MS,
    'דקה': 60_000, 'דקות': 60_000, 'שעה': 3_600_000, 'שעות': 3_600_000,
    'יום': DAY_MS, 'ימים': DAY_MS, 'שבוע': 7 * DAY_MS, 'שבועות': 7 * DAY_MS,
    'חודש': 30 * DAY_MS, 'חודשים': 30 * DAY_MS, 'שנה': 365 * DAY_MS, 'שנים': 365 * DAY_MS,
  };
  for (const raw of labels) {
    const label = raw.replace(/[\u200e\u200f]/g, '').trim();
    const en = label.match(/^(?:(?:streamed|premiered) )?(\d+|an?) (minute|hour|day|week|month|year)s? ago$/i);
    const he = label.match(/^לפני (?:(\d+) )?(דקה|דקות|שעה|שעות|יום|ימים|שבוע|שבועות|חודש|חודשים|שנה|שנים)$/u);
    const match = en || he;
    if (!match) continue;
    const count = /^\d+$/.test(match[1] || '') ? Number(match[1]) : 1;
    const age = count * units[match[2].toLowerCase()];
    if (Number.isFinite(age) && age < now) return { published: new Date(now - age).toISOString(), publishedLabel: label };
  }
  return {};
}

/** Read the chosen page from the local signed-in YouTube session. */
async function readSignedInYouTube(mode: 'home' | 'subscriptions' = 'home'): Promise<FeedItem[]> {
  const win = createAuthWindow('YouTube — Hollo Feed Session', YT_PARTITION, false);
  const target = mode === 'subscriptions' ? 'https://www.youtube.com/feed/subscriptions' : 'https://www.youtube.com/';
  try {
    await loadFeedPage(win, target);
    const items = await waitForValue(() => win.webContents.executeJavaScript(
      `(() => {
        const out = [];
        if (${mode === 'subscriptions'} && !['/feed/subscriptions', '/feed/subscriptions/'].includes(location.pathname)) return out;
        const seen = new Set();
        const isDurationOnly = (s) => /^(\\d{1,2}:)?\\d{1,2}:\\d{2}$/.test(s) || /^(now playing|shorts|live|upcoming|mix)$/i.test(s);
        // Prefer dedicated title anchors (supports both classic ytd-rich-item-renderer and 2025/2026 yt-lockup-view-model)
        const titleSelectors = [
          'a#video-title-link',
          'a#video-title',
          'a.yt-lockup-metadata-view-model__title',
          'a.yt-lockup-metadata-view-model-wiz__title',
          'h3 a[href*="/watch?v="]',
          'yt-lockup-metadata-view-model a[href*="/watch?v="]'
        ].join(', ');
        const root = ${mode === 'subscriptions'} ? document.querySelector('ytd-browse[page-subtype="subscriptions"]') || document.querySelector('#page-manager ytd-browse:not([hidden])') : document;
        const candidates = Array.from(root?.querySelectorAll(titleSelectors) || []);
        for (const a of candidates) {
          if (a.id === 'thumbnail' || a.closest('ytd-thumbnail, yt-thumbnail-view-model, ytd-promoted-sparkles-web-renderer, ytd-ad-slot-renderer')) continue;
          const href = a.getAttribute('href') || '';
          const m = href.match(/\\/watch\\?v=([\\w-]{11})/);
          if (!m || seen.has(m[1])) continue;
          const rawTitle = (
            a.getAttribute('title') ||
            a.querySelector('yt-formatted-string, span')?.textContent ||
            a.textContent ||
            ''
          ).replace(/\\s+/g, ' ').trim();
          if (!rawTitle || rawTitle.length < 3 || isDurationOnly(rawTitle)) continue;
          seen.add(m[1]);
          const card = a.closest('ytd-rich-item-renderer, ytd-grid-video-renderer, ytd-video-renderer, yt-lockup-view-model');
          const channel = (
            card?.querySelector('ytd-channel-name a, #channel-name a, .yt-content-metadata-view-model-wiz__metadata-row a, .yt-content-metadata-view-model__metadata-row a, a[href^="/@"]')?.textContent ||
            ''
          ).replace(/\\s+/g, ' ').trim();
          const durRaw = (
            card?.querySelector('ytd-thumbnail-overlay-time-status-renderer #text, badge-shape .badge-shape-wiz__text, .yt-badge-shape__text')?.textContent ||
            ''
          ).replace(/\\s+/g, ' ').trim();
          const duration = /^(\\d{1,2}:)?\\d{1,2}:\\d{2}$/.test(durRaw) ? durRaw : undefined;
          out.push({
            source: 'youtube',
            title: rawTitle.slice(0, 140),
            author: channel || undefined,
            duration,
            publication: Array.from(card?.querySelectorAll(
              '#metadata-line > span, .yt-content-metadata-view-model-wiz__metadata-text, .yt-content-metadata-view-model__metadata-text'
            ) || [], node => node.textContent || ''),
            excerpt: card?.querySelector('#description-text, #description-inline-expander')?.textContent?.trim().slice(0, 1200) || undefined,
            thumb: 'https://i.ytimg.com/vi/' + m[1] + '/mqdefault.jpg',
            url: 'https://www.youtube.com/watch?v=' + m[1],
          });
          if (out.length >= (${mode === 'subscriptions'} ? 48 : 12)) break;
        }
        return out;
      })()`,
    ) as Promise<Array<FeedItem & { publication?: string[] }>>, (value) => value.length > 0);
    return items.map(({ publication, ...item }) => ({ ...item, ...youtubePublishDate(publication || []) }));
  } catch {
    return [];
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
}


/** Read posts directly from the user's signed-in X session on this computer (For You / Bookmarks / List). */
async function readSignedInX(urlOverride?: string, profile?: string, following = false): Promise<FeedItem[]> {
  const win = createAuthWindow('X — Hollo Feed Session', X_PARTITION, false);
  const target = profile ? `https://x.com/${profile}` : urlOverride && /^https:\/\/(x|twitter)\.com\//i.test(urlOverride) ? urlOverride : 'https://x.com/home';
  try {
    await loadFeedPage(win, target);
    let previousPosts: string[] = [];
    if (following) {
      const selected = await waitForValue(() => win.webContents.executeJavaScript(`(() => {
        if (location.pathname !== '/home') return null;
        const labels = /^(following|מעקב|במעקב|עוקב|siguiendo|abonnements|gefolgt|segue già|フォロー中|팔로잉|正在关注|正在關注)$/iu;
        const tabs = [...document.querySelectorAll('main [role="tablist"] [role="tab"]')];
        const tab = tabs.find((item) => labels.test((item.textContent || '').trim()));
        if (!tab) return null;
        const previous = tab.getAttribute('aria-selected') === 'true' ? []
          : [...document.querySelectorAll('main article[data-testid="tweet"] time')].map((time) => time.closest('a')?.getAttribute('href')).filter(Boolean);
        if (tab.getAttribute('aria-selected') !== 'true') tab.click();
        return { previous };
      })()`) as Promise<{ previous: string[] } | null>, (value) => value !== null);
      if (!selected) return [];
      previousPosts = selected.previous;
    }
    const items = await waitForValue(() => win.webContents.executeJavaScript(
      `(() => {
        const out = [];
        const seen = new Set();
        if (${following} && (location.pathname !== '/home' ||
          ![...document.querySelectorAll('main [role="tablist"] [role="tab"][aria-selected="true"]')].some((tab) =>
            /^(following|מעקב|במעקב|עוקב|siguiendo|abonnements|gefolgt|segue già|フォロー中|팔로잉|正在关注|正在關注)$/iu.test((tab.textContent || '').trim())))) return out;
        const profile = ${JSON.stringify(profile ?? '')};
        const articles = document.querySelectorAll('main article[data-testid="tweet"]');
        for (const art of Array.from(articles)) {
          if (art.closest('[data-testid="placementTracking"]') || art.querySelector('[data-testid="adLabel"]')) continue;
          const textEl = art.querySelector('[data-testid="tweetText"]');
          const text = (textEl?.textContent || '').replace(/\\s+/g, ' ').trim();
          const time = art.querySelector('time');
          const statusLink = time?.closest('a[href*="/status/"]')
            || (profile ? null : art.querySelector('a[href*="/status/"]'));
          const href = statusLink?.getAttribute?.('href') || '';
          const image = art.querySelector('[data-testid="tweetPhoto"] img[src^="https://pbs.twimg.com/media/"]');
          const thumb = image?.currentSrc || image?.src;
          if (!href || seen.has(href) || (!text && !thumb)) continue;
          if (profile && !new RegExp('^/' + profile + '/status/[0-9]+$', 'i').test(href)) continue;
          seen.add(href);
          const author = art.querySelector('[data-testid="User-Name"]')?.textContent?.split('·')[0]?.replace(/\\s+/g, ' ').trim() || '';
          const shortName = author.includes('@') && author.lastIndexOf('@') > 0 ? author.slice(0, author.lastIndexOf('@')).trim() : author;
          out.push({
            source: 'x', title: text.slice(0, 180) || (shortName ? 'Photo from ' + shortName : 'Photo on X'), author: author || undefined,
            thumb,
            excerpt: text.slice(0, 1600) || undefined,
            url: 'https://x.com' + href, published: time?.dateTime || undefined
          });
          if (out.length >= (${following} ? 36 : 12)) break;
        }
        return out;
      })()`,
    ) as Promise<FeedItem[]>, (value) =>
      value.some((item) => !previousPosts.includes(new URL(item.url).pathname)));
    // X's name block reads "Tibo@thsottiaux" as text: show "Tibo (@thsottiaux)"
    const named = items.map((item) => ({ ...item, author: cleanXAuthor(item.author) }));
    return named.some((item) => !previousPosts.includes(new URL(item.url).pathname)) ? named : [];
  } catch {
    return [];
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
}

/** Read an explicit profile without changing the configured X feed or sign-in window. */
const profileReads = new Map<string, Promise<FeedItem[]>>();

export function readXProfile(handle: string): Promise<FeedItem[]> {
  if (!/^[a-z0-9_]{1,15}$/i.test(handle)) return Promise.resolve([]);
  const active = profileReads.get(handle);
  if (active) return active;
  const result = readSignedInX(undefined, handle).finally(() => profileReads.delete(handle));
  profileReads.set(handle, result);
  return result;
}

const splitList = (raw: unknown) =>
  String(raw || '')
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);

function curatedXUrl(raw: unknown): string | undefined {
  try {
    const url = new URL(String(raw || ''));
    if (url.protocol !== 'https:' || !/^(?:www\.)?(?:x|twitter)\.com$/i.test(url.hostname)) return;
    if (!/^\/[a-z0-9_]{1,15}\/?$/i.test(url.pathname)
      && !/^\/i\/(?:bookmarks|lists\/[0-9]+)\/?$/i.test(url.pathname)) return;
    if (/^\/(?:home|explore|search|notifications|messages|i|login|signup|settings)\/?$/i.test(url.pathname)) return;
    url.hostname = 'x.com';
    return url.href;
  } catch {
    return undefined;
  }
}

export async function followYouTubeChannel(channel: string): Promise<boolean> {
  if (!await resolveYouTubeChannelFeed(channel)) return false;
  const key = (value: string) => value.toLowerCase().replace(/^https?:\/\/(?:www\.|m\.)?youtube\.com\//, '').replace(/\/$/, '');
  getStore().updateState((draft) => {
    const config = draft.connectorConfigs.feeds ||= {};
    const channels = splitList(config.youtubeChannels);
    if (!channels.some((entry) => key(entry) === key(channel))) channels.push(channel);
    config.youtubeChannels = channels.join(', ');
    draft.connectorEnabled.feeds = true;
  });
  return true;
}

/**
 * Stop following a YouTube channel or an X profile (or whichever has that name, when the platform
 * isn't given). X follows are watch rules in Automations; they are removed with the follow.
 */
export function unfollowSource(platform: FollowPlatform | undefined, target: string): { youtube: string[]; x: string[] } {
  const out = { youtube: [] as string[], x: [] as string[] };
  getStore().updateState((draft) => {
    const config = draft.connectorConfigs.feeds ||= {};
    if (platform !== 'x') {
      const { channels, removed } = withoutChannel(splitList(config.youtubeChannels), target);
      if (removed.length) config.youtubeChannels = channels.join(', ');
      out.youtube = removed;
    }
    if (platform !== 'youtube') {
      const handle = xHandleOf(target);
      const watching = draft.automations.filter((rule) => rule.xProfile?.handle?.toLowerCase() === handle);
      if (watching.length) {
        draft.automations = draft.automations.filter((rule) => !watching.includes(rule));
        out.x.push(`@${handle}`);
      }
      if (typeof config.xFeedUrl === 'string' && new RegExp(`^(?:https?://)?(?:www\\.)?(?:x|twitter)\\.com/${handle}/?$`, 'i').test(config.xFeedUrl.trim())) {
        config.xFeedUrl = '';
        if (!out.x.length) out.x.push(`@${handle}`);
      }
    }
  });
  return out;
}

export function mergeFeedItems(batches: FeedItem[][], limit = 24): FeedItem[] {
  const result: FeedItem[] = [];
  const seen = new Set<string>();
  for (let round = 0; round < Math.max(0, ...batches.map((items) => items.length)) && result.length < limit; round++) {
    for (const items of batches) {
      const item = items[round];
      if (item && !seen.has(item.url)) {
        result.push(item);
        seen.add(item.url);
        if (result.length === limit) break;
      }
    }
  }
  return result;
}

let appleLibraryRefresh: Promise<Awaited<ReturnType<typeof readApplePodcastsMac>>> | undefined;
let lastAppleLibraryAttempt = 0;

function syncAppleLibrary() {
  if (appleLibraryRefresh) return appleLibraryRefresh;
  lastAppleLibraryAttempt = Date.now();
  appleLibraryRefresh = (async () => {
    const result = await readApplePodcastsMac();
    getStore().updateState((draft) => {
      const config = draft.connectorConfigs.feeds ||= {};
      config.applePodcastsError = result.error || '';
      if (result.ok) {
        draft.connectorEnabled.feeds = true;
        config.applePodcastsSyncedAt = Date.now();
        config.applePodcastFeeds = [...new Set(result.podcasts.map((show) => show.feedUrl))].join(', ');
        config.applePodcastShows = result.podcasts.map((show) => ({ name: show.title, feedUrl: show.feedUrl, priority: Boolean(show.priority) }));
        config.applePriorityFeeds = result.podcasts.filter((show) => show.priority).map((show) => show.feedUrl).join('\n');
      }
    });
    return result;
  })().finally(() => { appleLibraryRefresh = undefined; });
  return appleLibraryRefresh;
}

const normalizeShowName = (value: string) => value.normalize('NFKC').toLowerCase()
  .replace(/[’'׳״"]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const preferredShowCache = new Map<string, { url?: string; at: number }>();

async function preferredPodcastUrl(name: string) {
  const key = normalizeShowName(name);
  const cached = preferredShowCache.get(key);
  if (cached && Date.now() - cached.at < 3_600_000) return cached.url;
  const results = await searchPodcasts(name);
  const exact = results.find((show) => normalizeShowName(show.name) === key);
  const subtitle = results.find((show) => normalizeShowName(show.name).startsWith(key + ' '));
  const url = (exact || subtitle)?.feedUrl;
  preferredShowCache.set(key, { url, at: Date.now() });
  return url;
}

const markAccountFeed = (items: FeedItem[]) => items.map((item) => ({ ...item, accountFeed: true }));

/** Pull explicit sources. The account's recommendations are read only by an explicit request. */
export async function fetchFeedsDigest(
  config: Record<string, unknown>,
  opts: { source?: FeedItem['source']; includeAccountHome?: boolean; includeAccountFollowing?: boolean; refreshWatched?: boolean; limit?: number; filter?: (items: FeedItem[]) => FeedItem[] } = {},
): Promise<FeedItem[]> {
  const attempted = new Set<string>();
  const bySource = async (source: FeedItem['source']) => {
    const batches: Array<Promise<FeedItem[]>> = [];
    if (source === 'youtube') {
      for (const channel of splitList(config.youtubeChannels)) {
        attempted.add(channel);
        batches.push(resolveYouTubeChannelFeed(channel).then((url) => {
          if (!url) {
            failedFeeds.set(channel, 'youtube');
            return [];
          }
          failedFeeds.delete(channel);
          attempted.add(url);
          return parseFeedXml(url, 'youtube').then((items) => items.map((item) => ({ ...item, explicitFollow: true })));
        }));
      }
      if (opts.includeAccountFollowing && config.useSignedInYouTube) batches.push(readSignedInYouTube('subscriptions').then(markAccountFeed));
      if (opts.includeAccountHome && config.useSignedInYouTube) batches.push(readSignedInYouTube('home'));
    } else if (source === 'rss') {
      const syncDue = Number(config.applePodcastsSyncedAt) > 0 &&
        Date.now() - Math.max(lastAppleLibraryAttempt, Number(config.applePodcastsSyncedAt)) >= 3600000;
      const updated = syncDue ? await syncAppleLibrary() : undefined;
      const appleFeeds = updated?.ok ? updated.podcasts.map((show) => show.feedUrl) : splitList(config.applePodcastFeeds);
      const priorityFeeds = new Set(updated?.ok ? updated.podcasts.filter((show) => show.priority).map((show) => show.feedUrl) : String(config.applePriorityFeeds || '').split('\n'));
      const preferredShows = opts.filter ? splitList(config.preferredPodcastShows).slice(0, 15) : [];
      const favoriteShows = preferredShows.map(normalizeShowName).filter(Boolean);
      const manual = new Set([...splitList(config.rssFeeds), ...splitList(config.podcastFeeds), ...splitList(config.newsFeeds)]);
      const configured = new Set([...manual, ...appleFeeds]);
      const preferredFeeds = new Set((await Promise.all(preferredShows.map(preferredPodcastUrl)))
        .filter((url): url is string => Boolean(url)));
      for (const url of new Set([...configured, ...preferredFeeds])) {
        if (/^https?:\/\//i.test(url)) attempted.add(url);
        if (/^https?:\/\//i.test(url)) batches.push(parseFeedXml(url, 'rss').then((items) => items.map((item) => ({
          ...item, explicitFollow: manual.has(url), libraryPriority: preferredFeeds.has(url) || (item.author && favoriteShows.some((show) => normalizeShowName(item.author || '').includes(show)))
            ? 12 : priorityFeeds.has(url) ? 5 : undefined,
        }))));
      }
    } else if (config.useSignedInX) {
      const url = curatedXUrl(config.xFeedUrl);
      if (url) batches.push(readSignedInX(url).then((items) => items.map((item) => ({ ...item, explicitFollow: true }))));
      if (opts.includeAccountFollowing) batches.push(readSignedInX(undefined, undefined, true).then(markAccountFeed));
      if (opts.includeAccountHome) batches.push(readSignedInX());
      for (const rule of getStore().getState().automations) {
        if (!rule.enabled || !rule.xProfile) continue;
        const { handle, items = [] } = rule.xProfile;
        const watched = opts.refreshWatched ? readXProfile(handle) : Promise.resolve(items.map((item) => ({ ...item, source: 'x' as const })));
        batches.push(watched.then((posts) => posts.map((post) => ({ ...post, explicitFollow: true }))));
      }
    }
    const fetched = await Promise.all(batches);
    const candidates = source === 'youtube' ? mergeFeedItems(fetched, opts.filter ? 200 : 24)
      : recentDatedItems(fetched.flat(), source, Date.now());
    if (opts.filter) return opts.filter(candidates);
    return mergeFeedItems([candidates]);
  };
  const sources: FeedItem['source'][] = opts.source ? [opts.source] : ['youtube', 'x', 'rss'];
  const merged = mergeFeedItems(await Promise.all(sources.map(bySource)), opts.limit);
  // A YouTube channel counts once: its handle when it couldn't be found, else its feed
  const failures = feedFailures(attempted);
  if (!opts.source) lastDigestNote = feedFailureNote(failures);
  return merged;
}

let lastDigestNote: string | undefined;
/** "3 podcast feeds didn't load…" from the last full fetch, if any failed */
export function lastFeedFailureNote(): string | undefined {
  return lastDigestNote;
}

export const feedsConnector: HolloConnector = {
  id: 'feeds',
  name: 'YouTube, X & Podcasts',
  category: 'media',
  tier: 'official',
  description: 'See videos, posts, and podcasts from the channels, X profiles, and feeds you choose.',
  configSchema: [
    { key: 'youtubeChannels', label: 'YouTube channels (@handle or URL, comma separated)', type: 'text', placeholder: '@MKBHD, @3blue1brown, @Fireship' },
    { key: 'preferredPodcastShows', label: 'Priority podcast shows (comma separated)', type: 'text', placeholder: 'Show names from your library' },
    { key: 'podcastFeeds', label: 'Podcast RSS / Apple / Spotify show URLs (comma separated)', type: 'text', placeholder: 'https://feeds.simplecast.com/…' },
    { key: 'newsFeeds', label: 'News, blogs & Substack RSS URLs (comma separated)', type: 'text', placeholder: 'https://example.substack.com/feed' },
    { key: 'rssFeeds', label: 'Additional RSS URLs (legacy, comma separated)', type: 'text', placeholder: 'https://...' },
    { key: 'useSignedInYouTube', label: 'Include subscriptions from my signed-in YouTube account', type: 'boolean' },
    { key: 'useSignedInX', label: 'Include Following and watched profiles from my signed-in X account', type: 'boolean' },
    { key: 'xFeedUrl', label: 'Optional curated X List, bookmarks, or profile URL', type: 'url', placeholder: 'https://x.com/i/lists/…' },
  ],
  actions: [
    { name: 'get_digest', permission: 'read', description: 'Fetch latest items from YouTube, X, podcasts, and news feeds' },
    { name: 'open_youtube', permission: 'write', description: 'Open YouTube sign-in window on this computer so Hollo can read your personal feed' },
    { name: 'open_x', permission: 'write', description: 'Open X sign-in window on this computer so Hollo can read your personal feed or bookmarks' },
    { name: 'fetch_youtube', permission: 'read', description: 'Read videos from your signed-in YouTube account or channels' },
    { name: 'fetch_x', permission: 'read', description: 'Read posts from your signed-in X feed, list, or bookmarks' },
    { name: 'fetch_podcasts', permission: 'read', description: 'Fetch latest episodes from your followed podcasts (Apple Podcasts & RSS)' },
    { name: 'fetch_news', permission: 'read', description: 'Fetch latest posts from your followed news sites, blogs and Substacks' },
    { name: 'search_podcasts', permission: 'read', description: 'Search Apple Podcasts directory by name to follow a podcast without needing its RSS URL' },
    { name: 'sync_apple_podcasts', permission: 'write', description: 'Import subscribed podcasts from the Apple Podcasts app on this computer' },
  ],
  promptInstructions: () => [
    '- connector="feeds", action="get_digest", params={} — Fetch posts, videos, podcasts and news from account subscriptions and followed sources.',
    '- connector="feeds", action="fetch_youtube", params={} — Fetch videos from YouTube subscriptions and channels followed in Hollo. Set includeAccountHome=true only if the user explicitly asks for their YouTube Home recommendations.',
    '- connector="feeds", action="fetch_x", params={} — Fetch posts from X Following, watched profiles and the configured X List. Set includeAccountHome=true only if the user explicitly asks for X Home.',
    '- connector="feeds", action="fetch_podcasts", params={} — Fetch latest episodes from the user\'s followed podcasts.',
    '- connector="feeds", action="fetch_news", params={} — Fetch latest articles from the user\'s followed news/blog/Substack feeds.',
  ],
  async healthCheck(config) {
    const parts: string[] = [];
    const ytCount = splitList(config.youtubeChannels).length;
    const podCount = new Set([...splitList(config.podcastFeeds), ...splitList(config.applePodcastFeeds), ...splitList(config.preferredPodcastShows)]).size;
    const newsCount = new Set([...splitList(config.newsFeeds), ...splitList(config.rssFeeds)]).size;
    if (config.useSignedInYouTube) parts.push('YouTube session');
    if (ytCount) parts.push(`${ytCount} YT channel${ytCount === 1 ? '' : 's'}`);
    if (config.useSignedInX || curatedXUrl(config.xFeedUrl)) parts.push('X session');
    if (podCount) parts.push(`${podCount} podcast${podCount === 1 ? '' : 's'}`);
    if (newsCount) parts.push(`${newsCount} news feed${newsCount === 1 ? '' : 's'}`);
    if (parts.length === 0) return { status: 'configured', detail: 'Add channels, podcasts, or news feeds to get started' };
    return { status: 'online', detail: parts.join(' · ') };
  },
  async execute(action, params, config) {
    if (action === 'search_podcasts') {
      const q = String(params?.query || '').trim();
      const results = await searchPodcasts(q);
      return {
        ok: true,
        summary: results.length ? `Found ${results.length} podcasts for “${q}”` : `No podcasts found for “${q}”`,
        data: results,
      };
    }
    if (action === 'sync_apple_podcasts') {
      const res = await syncAppleLibrary();
      if (!res.ok) return { ok: false, summary: res.error || 'Could not read Apple Podcasts.' };
      const count = res.podcasts.length;
      return {
        ok: true,
        summary: count ? `Synced ${count} followed shows from Apple Podcasts.`
          : 'Apple Podcasts has no followed shows with an RSS feed on this computer. Check that Sync Library is enabled in Apple Podcasts.',
        data: res.podcasts.map((p) => ({ title: p.title, url: p.feedUrl, priority: Boolean(p.priority) })),
      };
    }
    if (action === 'fetch_podcasts') {
      const podOnlyConfig = { ...config, newsFeeds: '', rssFeeds: '' };
      const items = await fetchFeedsDigest(podOnlyConfig, { source: 'rss' });
      if (items.length === 0) {
        return { ok: false, summary: 'No podcast episodes found yet. Search for a show or import your Apple Podcasts library.' };
      }
      return {
        ok: true,
        summary: `Loaded ${items.length} recent podcast episodes.`,
        data: items.slice(0, 12).map((i) => ({ title: i.title, author: i.author, published: i.published, url: i.url })),
      };
    }
    if (action === 'fetch_news') {
      const newsUrls = [...splitList(config.newsFeeds), ...splitList(config.rssFeeds)];
      if (newsUrls.length === 0) {
        return { ok: false, summary: 'No news or blog RSS feeds added yet. Paste a Substack, blog or news RSS URL below.' };
      }
      const newsOnlyConfig = { ...config, podcastFeeds: '', applePodcastFeeds: '', preferredPodcastShows: '', applePodcastsSyncedAt: 0 };
      const items = await fetchFeedsDigest(newsOnlyConfig, { source: 'rss' });
      if (items.length === 0) {
        return { ok: false, summary: 'Could not load articles from those RSS feeds — check the feed URLs.' };
      }
      return {
        ok: true,
        summary: `Loaded ${items.length} recent articles from ${newsUrls.length} feed${newsUrls.length === 1 ? '' : 's'}.`,
        data: items.slice(0, 12).map((i) => ({ title: i.title, author: i.author, published: i.published, url: i.url })),
      };
    }
    if (action === 'open_youtube') {
      const win = getYouTubeWindow(true);
      await win.loadURL('https://www.youtube.com/').catch(() => undefined);
      return { ok: true, summary: 'Opened YouTube. Sign in to see your YouTube subscriptions on the Dashboard.' };
    }
    if (action === 'open_x') {
      const win = getXWindow(true);
      await win.loadURL(String(config.xFeedUrl || 'https://x.com/home')).catch(() => undefined);
      return { ok: true, summary: 'Opened X. Sign in to see posts from your Following timeline on the Dashboard.' };
    }
    if (action === 'fetch_youtube') {
      const items = await fetchFeedsDigest(config, { source: 'youtube', includeAccountFollowing: params.includeAccountHome !== true, includeAccountHome: params.includeAccountHome === true });
      if (items.length === 0) {
        return { ok: false, summary: 'No videos found from your followed YouTube channels. Add an @handle or channel link.' };
      }
      return {
        ok: true,
        summary: `Fetched ${items.length} YouTube picks: ${items.slice(0, 4).map((i) => i.title).join(' | ')}`,
        data: items,
      };
    }
    if (action === 'fetch_x') {
      if (!config.useSignedInX) {
        return { ok: false, summary: 'Sign in to X in Connections → YouTube, X & Podcasts and allow Hollo to read watched profiles.' };
      }
      const items = await fetchFeedsDigest(config, { source: 'x', includeAccountFollowing: params.includeAccountHome !== true, includeAccountHome: params.includeAccountHome === true, refreshWatched: true });
      if (items.length === 0) {
        return { ok: false, summary: 'No posts found from your watched X profiles or curated list. Check your X sign-in and followed sources.' };
      }
      return {
        ok: true,
        summary: `Fetched ${items.length} X posts from selected sources.`,
        data: items,
      };
    }
    if (action === 'get_digest') {
      const items = await fetchFeedsDigest(config, { includeAccountFollowing: true });
      if (items.length === 0) {
        return { ok: false, summary: 'No items from followed sources yet. Add a YouTube channel, X profile, or podcast feed.' };
      }
      return {
        ok: true,
        summary: `Loaded ${items.length} items from followed sources.`,
        data: items,
      };
    }
    return { ok: false, summary: `Unknown feeds action: ${action}` };
  },
};
