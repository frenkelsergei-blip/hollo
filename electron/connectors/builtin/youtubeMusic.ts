/// <reference lib="dom" />

import { BrowserWindow } from 'electron';
import { setTimeout as delay } from 'node:timers/promises';
import type { ConnectorActionResult } from '../types';

const ORIGIN = 'https://music.youtube.com';
const PARTITION = 'persist:orion-youtube-music';
const VIDEO_ID = /^[\w-]{11}$/;

type Track = { id: string; title: string; artist: string };
type Playback = Track & { time: number; advancing: boolean; ad: boolean; silent: boolean; unavailable: boolean };
type Status = 'playing' | 'missing' | 'invalid' | 'unavailable' | 'silent' | 'ad' | 'unconfirmed' | 'closed' | 'busy' | 'disabled' | 'error';
export type YouTubeMusicResult = ConnectorActionResult & { data: { status: Status; track?: Track } };

let playerWindow: BrowserWindow | null = null;
let playingRequest = false;

function player(): BrowserWindow {
  if (playerWindow && !playerWindow.isDestroyed()) return playerWindow;
  const win = new BrowserWindow({
    title: 'YouTube Music',
    width: 1080,
    height: 700,
    show: false,
    webPreferences: {
      partition: PARTITION,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      autoplayPolicy: 'no-user-gesture-required',
      backgroundThrottling: false,
    },
  });
  const wc = win.webContents;
  wc.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  wc.session.setPermissionCheckHandler(() => false);
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  const allowedNav = (url: string) =>
    url.startsWith(ORIGIN + '/') ||
    (win.isVisible() && /^https:\/\/(accounts|myaccount|consent)\.google\.com\//i.test(url));
  wc.on('will-navigate', (event, url) => {
    if (!allowedNav(url)) event.preventDefault();
  });
  wc.on('will-redirect', (event, url, _inPlace, isMainFrame) => {
    if (isMainFrame && !allowedNav(url)) event.preventDefault();
  });
  const release = () => {
    if (playerWindow === win) playerWindow = null;
  };
  win.once('close', release);
  win.once('closed', release);
  playerWindow = win;
  return win;
}

async function bounded<T>(operation: Promise<T>, ms: number): Promise<T> {
  const controller = new AbortController();
  try {
    return await Promise.race([
      operation,
      delay(ms, undefined, { signal: controller.signal }).then(() => { throw new Error('YouTube Music timed out'); }),
    ]);
  } finally {
    controller.abort();
  }
}

// Run only fixed page functions. This window has its own browser session and no Hollo preload.
async function readPage<T>(win: BrowserWindow, fn: (input: string) => T, input = ''): Promise<T> {
  if (!win.webContents.getURL().startsWith(ORIGIN + '/')) throw new Error('YouTube Music page changed');
  return bounded(win.webContents.executeJavaScript(
    `location.origin === ${JSON.stringify(ORIGIN)} ? (${fn.toString()})(${JSON.stringify(input)}) : null`,
    true,
  ), 4000);
}

// These functions run in the page, and only use values from the YouTube Music player or search UI.
function filterSongs() {
  const chips = document.querySelectorAll<HTMLElement>('ytmusic-search-page ytmusic-chip-cloud-chip-renderer');
  for (const chip of Array.from(chips)) {
    if (!chip.getClientRects().length || !/^(songs|שירים)$/i.test(chip.innerText.trim())) continue;
    (chip.querySelector<HTMLElement>('a, button') || chip).click();
    return true;
  }
  return false;
}

function startSearchTrack(query: string) {
  type WatchEndpoint = {
    videoId?: string;
    watchEndpointMusicSupportedConfigs?: { watchEndpointMusicConfig?: { musicVideoType?: string } };
  };
  type Column = { musicResponsiveListItemFlexColumnRenderer?: { text?: { runs?: Array<{ text: string }> } } };
  type SongRow = HTMLElement & {
    data?: {
      flexColumns?: Column[];
      overlay?: { musicItemThumbnailOverlayRenderer?: { content?: {
        musicPlayButtonRenderer?: { playNavigationEndpoint?: { watchEndpoint?: WatchEndpoint } };
      } } };
    };
  };
  const normalize = (value: string) => value.toLowerCase().normalize('NFKD')
    .replace(/\p{M}|['’׳]/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const normalizedQuery = normalize(query);
  const wanted = normalizedQuery.split(' ').filter((word) => word && !/^(?:by|של|מאת)$/.test(word));
  if (!wanted.length) return null;
  const page = document.querySelector('ytmusic-search-page');
  const rows = page?.querySelectorAll<SongRow>('ytmusic-responsive-list-item-renderer');
  let best: { button: HTMLElement; id: string; score: number } | undefined;
  for (const row of Array.from(rows || [])) {
    if (!row.getClientRects().length) continue;
    const button = row.querySelector<HTMLElement>('ytmusic-play-button-renderer');
    const watch = row.data?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint;
    const kind = watch?.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig?.musicVideoType;
    if (!button || !watch?.videoId || !/^[\w-]{11}$/.test(watch.videoId) || kind !== 'MUSIC_VIDEO_TYPE_ATV') continue;
    const columns = row.data?.flexColumns;
    const title = normalize(columns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.[0]?.text || '');
    const artist = normalize(columns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.[0]?.text || '');
    if (!title) continue;
    const metadata = `${title} ${artist}`;
    const words = new Set(metadata.split(' '));
    const unmatched = wanted.filter((word) => !words.has(word));
    const exactTitle = ` ${normalizedQuery} `.includes(` ${title} `);
    // YouTube may show an English artist name for a Hebrew query (or the reverse).
    const alternateScript = exactTitle && title.includes(' ') && unmatched.every((word) =>
      (/^[a-z]+$/.test(word) && !/[a-z]/.test(metadata)) || (/^\p{Script=Hebrew}+$/u.test(word) && !/\p{Script=Hebrew}/u.test(metadata)));
    if (unmatched.length && !alternateScript) continue;
    const score = (wanted.length - unmatched.length) * 3 + (exactTitle ? 2 : 0);
    if (!best || score > best.score) best = { button, id: watch.videoId, score };
  }
  best?.button.click();
  return best?.id ?? null;
}

function readPlayback(): Playback {
  const player = document.querySelector<HTMLElement & {
    getVideoData?: () => { video_id?: string; title?: string; author?: string; isPlayable?: boolean; errorCode?: string | number };
  }>('#movie_player');
  const media = player?.querySelector('video');
  const data = player?.getVideoData?.();
  return {
    id: data?.video_id || '',
    title: data?.title || '',
    artist: data?.author || '',
    time: media?.currentTime || 0,
    advancing: !!media && !media.paused && !media.ended && !media.seeking && media.readyState >= 2,
    ad: !!player?.matches('.ad-showing, .ad-interrupting'),
    silent: !!media && (media.muted || media.volume === 0),
    unavailable: data?.isPlayable === false && !!data.errorCode,
  };
}

function videoIdFromUrl(url: URL): string | null {
  const id = url.hostname === 'youtu.be' ? url.pathname.slice(1)
    : ['music.youtube.com', 'www.youtube.com', 'youtube.com', 'm.youtube.com'].includes(url.hostname) && url.pathname === '/watch'
      ? url.searchParams.get('v') : null;
  return id && VIDEO_ID.test(id) ? id : null;
}

async function openPage(win: BrowserWindow, url: URL) {
  const load = () => bounded(win.loadURL(url.href), 12000);
  try {
    await load().catch(async (error) => {
      if (win.isDestroyed() || !(error instanceof Error) || !/ERR_FAILED|ERR_ABORTED/.test(error.message)) throw error;
      await delay(500);
      if (win.isDestroyed()) throw error;
      await load();
    });
  } catch (error) {
    if (!win.isDestroyed()) win.webContents.stop();
    throw error;
  }
}

async function findAndStart(win: BrowserWindow, query: string): Promise<string | null> {
  const url = new URL('/search', ORIGIN);
  url.searchParams.set('q', query);
  url.searchParams.set('hl', 'en');
  await openPage(win, url);

  // The song filter changes the search results asynchronously. Wait for its URL before using them.
  for (let i = 0; i < 8; i++) {
    if (await readPage(win, filterSongs)) {
      for (let j = 0; j < 10; j++) {
        if (new URL(win.webContents.getURL()).searchParams.has('params')) break;
        await delay(200);
      }
      break;
    }
    await delay(250);
  }
  for (let i = 0; i < 16; i++) {
    const id = await readPage(win, startSearchTrack, query);
    if (id) return id;
    await delay(300);
  }
  return null;
}

function result(status: Status, summary: string, track?: Track): YouTubeMusicResult {
  return { ok: status === 'playing', summary, data: { status, ...(track ? { track } : {}) } };
}

async function confirmPlayback(win: BrowserWindow, id: string): Promise<YouTubeMusicResult> {
  const started = performance.now();
  let previous: Playback | undefined;
  let lastAd = false;
  let silent = false;
  let sawAd = false;
  while (performance.now() - started < (sawAd ? 65000 : 14000)) {
    const state = await readPage(win, readPlayback);
    lastAd = state.ad;
    sawAd ||= state.ad;
    if (state.id === id && !state.ad && state.unavailable) return result('unavailable', 'YouTube Music says this track is unavailable.');
    if (state.id === id && state.title && state.advancing && !state.ad) {
      if (previous && state.time - previous.time >= 0.15) {
        if (!state.silent && !win.webContents.isAudioMuted() && win.webContents.isCurrentlyAudible()) {
          const title = state.title.trim().slice(0, 180);
          const artist = state.artist.trim().slice(0, 120);
          return result('playing', `Playing “${title}”${artist ? ` by ${artist}` : ''} on the computer in YouTube Music.`, { id, title, artist });
        }
        silent ||= state.silent || win.webContents.isAudioMuted();
      }
      previous = state;
    } else {
      previous = undefined;
    }
    await delay(400);
  }
  if (lastAd) return result('ad', 'YouTube Music is still playing an ad. The song has not started yet.');
  if (silent) return result('silent', 'The track started, but the YouTube Music player is muted.');
  return result('unconfirmed', 'YouTube Music opened, but I could not confirm playback. Check the player window on the computer.');
}

export async function openYouTubeMusicWindow(): Promise<ConnectorActionResult> {
  try {
    const win = player();
    if (!win.webContents.getURL().startsWith(ORIGIN)) {
      await openPage(win, new URL('/', ORIGIN));
    }
    win.show();
    win.focus();
    return { ok: true, summary: 'Opened YouTube Music player window on this computer (sign in once to sync your playlists and recommendations).' };
  } catch (err) {
    return { ok: false, summary: 'Could not open YouTube Music window', error: err instanceof Error ? err.message : String(err) };
  }
}

export async function readYouTubeMusicNowPlaying(): Promise<Track | null> {
  const win = playerWindow;
  if (!win || win.isDestroyed() || !win.webContents.getURL().startsWith(ORIGIN + '/')) return null;
  try {
    const state = await readPage(win, readPlayback);
    if (!state?.title) return null;
    return { id: state.id, title: state.title.trim(), artist: state.artist.trim() };
  } catch {
    return null;
  }
}

export async function controlYouTubeMusic(command: 'play' | 'pause' | 'playpause' | 'next' | 'previous'): Promise<ConnectorActionResult | null> {
  const win = playerWindow;
  if (!win || win.isDestroyed() || !win.webContents.getURL().startsWith(ORIGIN + '/')) return null;
  try {
    const ok = await readPage(
      win,
      (cmd: string) => {
        const media = document.querySelector<HTMLVideoElement>('#movie_player video');
        if (cmd === 'play') {
          if (media && media.paused) document.querySelector<HTMLElement>('ytmusic-player-bar #play-pause-button')?.click();
          return Boolean(media);
        }
        if (cmd === 'pause') {
          if (media && !media.paused) document.querySelector<HTMLElement>('ytmusic-player-bar #play-pause-button')?.click();
          return Boolean(media);
        }
        if (cmd === 'playpause') {
          const btn = document.querySelector<HTMLElement>('ytmusic-player-bar #play-pause-button');
          btn?.click();
          return Boolean(btn);
        }
        if (cmd === 'next') {
          const btn = document.querySelector<HTMLElement>('ytmusic-player-bar .next-button');
          btn?.click();
          return Boolean(btn);
        }
        if (cmd === 'previous') {
          const btn = document.querySelector<HTMLElement>('ytmusic-player-bar .previous-button');
          btn?.click();
          return Boolean(btn);
        }
        return false;
      },
      command
    );
    if (!ok) return null;
    return { ok: true, summary: `YouTube Music: ${command}` };
  } catch {
    return null;
  }
}

export async function playYouTubeMusic(query: string): Promise<YouTubeMusicResult> {
  if (playingRequest) return result('busy', 'YouTube Music is still starting the previous request.');
  playingRequest = true;
  let win: BrowserWindow | undefined;
  try {
    const isLink = /^https?:\/\//i.test(query);
    const url = isLink ? URL.parse(query) : null;
    const directId = url ? videoIdFromUrl(url) : null;
    if (isLink && !directId) return result('invalid', 'Send a link to a specific YouTube Music song or YouTube video.');
    win = player();
    let id: string | null;
    if (directId) {
      const url = new URL('/watch', ORIGIN);
      url.searchParams.set('v', directId);
      await openPage(win, url);
      id = directId;
    } else {
      id = await findAndStart(win, query);
    }
    win.showInactive();
    if (!id) return result('missing', `I couldn't find a playable song for “${query}” in YouTube Music.`);
    return await confirmPlayback(win, id);
  } catch (error) {
    if (win?.isDestroyed()) return result('closed', 'The YouTube Music window was closed before playback could be confirmed.');
    return {
      ...result('error', 'I couldn’t start YouTube Music. Check the computer’s internet connection and the player window.'),
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    playingRequest = false;
  }
}

/** Start one of the user's playlists (or an album) by its list id, e.g. "LM" for Liked music. */
export async function playYouTubeMusicList(listId: string): Promise<ConnectorActionResult> {
  if (!/^[\w-]{2,64}$/.test(listId)) return { ok: false, summary: 'That is not a YouTube Music playlist id.' };
  try {
    const win = player();
    const url = new URL('/watch', ORIGIN);
    url.searchParams.set('list', listId);
    await openPage(win, url);
    win.showInactive();
    return { ok: true, summary: 'Playing the playlist in YouTube Music.' };
  } catch (err) {
    return { ok: false, summary: 'Could not start the playlist in YouTube Music', error: err instanceof Error ? err.message : String(err) };
  }
}
