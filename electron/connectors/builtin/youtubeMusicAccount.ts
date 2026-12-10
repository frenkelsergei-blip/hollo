/// <reference lib="dom" />
/**
 * YouTube Music, the account: what you listened to, your liked songs and your playlists. Read from
 * music.youtube.com in the same signed-in session the player uses (there is no public API), so one
 * sign-in serves both. Playing goes through the player in youtubeMusic.ts.
 */
import { HolloConnector } from '../types';
import { canShareSignIn, currentUrl, isSignedIn, openSignIn, readSignedInPage, shareSignIn, SignedInSite, signOut } from './signedInPage';
import { playYouTubeMusicList } from './youtubeMusic';

export const YT_MUSIC_SITE: SignedInSite = {
  title: 'YouTube Music',
  origin: 'https://music.youtube.com',
  // The player's partition: signing in once covers playing and reading
  partition: 'persist:orion-youtube-music',
  signInUrl: 'https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fmusic.youtube.com%2F',
  readyUrl: /^https:\/\/music\.youtube\.com\//i,
  cookie: { url: 'https://music.youtube.com', names: ['SAPISID', '__Secure-3PAPISID', 'SID'] },
  // Signed in to YouTube under News & feeds? Same Google account, offered only as an explicit choice
  shareFrom: {
    partition: 'persist:orion-youtube',
    label: 'YouTube',
    cookie: { url: 'https://www.youtube.com', names: ['SAPISID', '__Secure-3PAPISID', 'SID'] },
    domains: /(^|\.)(google\.com|youtube\.com)$/,
  },
};

export interface MusicRow {
  title: string;
  subtitle: string;
  videoId?: string;
  section?: string;
}
export interface PlaylistTile {
  title: string;
  subtitle: string;
  listId: string;
}

// ---- These run in the page and only read what YouTube Music shows ----
function readSongRows(limitText: string): MusicRow[] | null {
  type Runs = { runs?: Array<{ text: string }> };
  type Row = HTMLElement & {
    data?: {
      flexColumns?: Array<{ musicResponsiveListItemFlexColumnRenderer?: { text?: Runs } }>;
      playlistItemData?: { videoId?: string };
    };
  };
  const limit = Number(limitText) || 30;
  const rows = Array.from(document.querySelectorAll<Row>('ytmusic-responsive-list-item-renderer'));
  if (!rows.length) return null;
  const out: MusicRow[] = [];
  for (const row of rows) {
    const cols = row.data?.flexColumns || [];
    const text = (i: number) => (cols[i]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || []).map((r) => r.text).join('').trim();
    const title = text(0) || row.querySelector<HTMLElement>('.title')?.innerText.trim() || '';
    if (!title) continue;
    const subtitle = [text(1), text(2)].filter(Boolean).join(' · ') || row.querySelector<HTMLElement>('.secondary-flex-columns')?.innerText.replace(/\s+/g, ' ').trim() || '';
    const shelf = row.closest('ytmusic-shelf-renderer')?.querySelector<HTMLElement>('.title, h2')?.innerText.trim();
    const href = row.querySelector<HTMLAnchorElement>('a[href*="watch?v="]')?.href || '';
    const videoId = row.data?.playlistItemData?.videoId || href.match(/[?&]v=([\w-]{11})/)?.[1];
    out.push({ title, subtitle, videoId, section: shelf || undefined });
    if (out.length >= limit) break;
  }
  return out.length ? out : null;
}

function readPlaylistTiles(): PlaylistTile[] | null {
  const tiles = Array.from(document.querySelectorAll<HTMLElement>('ytmusic-two-row-item-renderer'));
  if (!tiles.length) return null;
  const out: PlaylistTile[] = [];
  for (const tile of tiles) {
    const link = tile.querySelector<HTMLAnchorElement>('a[href*="list="], a[href*="playlist"]');
    const listId = (link?.href || '').match(/[?&]list=([\w-]+)/)?.[1];
    const title = tile.querySelector<HTMLElement>('.title')?.innerText.trim() || '';
    if (!listId || !title) continue;
    const subtitle = tile.querySelector<HTMLElement>('.subtitle')?.innerText.replace(/\s+/g, ' ').trim() || '';
    out.push({ title, subtitle, listId });
  }
  return out.length ? out : null;
}

const line = (r: MusicRow) => `${r.title}${r.subtitle ? ` — ${r.subtitle}` : ''}`;
const notSignedIn = { ok: false, summary: 'YouTube Music is not signed in yet. Open Connections → YouTube Music → Sign in.' };

export const youtubeMusicAccountConnector: HolloConnector = {
  id: 'youtube_music',
  name: 'YouTube Music',
  category: 'media',
  tier: 'official',
  description: 'Your YouTube Music account: what you listened to lately, liked songs and playlists. Ask in chat, e.g. “what did I listen to this week?” or “play my workout playlist”.',
  configSchema: [],
  actions: [
    { name: 'sign_in', permission: 'write', description: 'Open YouTube Music to sign in on this computer' },
    { name: 'use_youtube_signin', permission: 'write', description: 'Use the Google account you signed in with for YouTube (only when the person chooses it)' },
    { name: 'sign_out', permission: 'write', description: 'Sign YouTube Music out on this computer (YouTube stays signed in)' },
    { name: 'sign_in_options', permission: 'read', description: 'Whether YouTube Music is signed in and whether the YouTube sign-in can be used' },
    { name: 'history', permission: 'read', description: 'Songs you played lately (newest first)', paramsSchema: { limit: 'number?' } },
    { name: 'liked', permission: 'read', description: 'Your liked songs', paramsSchema: { limit: 'number?' } },
    { name: 'playlists', permission: 'read', description: 'Your playlists and saved albums, with their ids' },
    { name: 'play_playlist', permission: 'write', description: 'Play one of your playlists by name or id (LM = Liked music)', paramsSchema: { name: 'string?', listId: 'string?' } },
  ],
  promptInstructions: () => [
    '- connector="youtube_music", action="history", params={"limit":30} — What the user listened to lately on YouTube Music.',
    '- connector="youtube_music", action="liked" | "playlists", params={} — Their liked songs / playlists.',
    '- connector="youtube_music", action="play_playlist", params={"name":"playlist name"} — Play one of their playlists. To play a single song use connector="music", action="play".',
  ],
  async healthCheck() {
    return (await isSignedIn(YT_MUSIC_SITE))
      ? { status: 'online', detail: 'Signed in · history, likes and playlists' }
      : { status: 'disconnected', detail: 'Sign in to YouTube Music on this computer' };
  },
  async execute(action, params) {
    if (action === 'sign_in_options') {
      const signedIn = await isSignedIn(YT_MUSIC_SITE);
      const youtube = await canShareSignIn(YT_MUSIC_SITE);
      return { ok: true, summary: signedIn ? 'YouTube Music is signed in.' : youtube ? 'YouTube is signed in; that sign-in can be used for YouTube Music if you choose.' : 'YouTube Music is not signed in.', data: { signedIn, youtube } };
    }
    if (action === 'sign_in') {
      const r = await openSignIn(YT_MUSIC_SITE, { force: Boolean(params.force) });
      if (r.signedIn) return { ok: true, summary: 'Signed in to YouTube Music.' };
      return { ok: false, summary: 'Not signed in yet. If Google asks for a passkey, choose “Try another way” and use your password or your phone.' };
    }
    if (action === 'use_youtube_signin') {
      if (!(await canShareSignIn(YT_MUSIC_SITE))) return { ok: false, summary: 'YouTube is not signed in in Hollo, so there is no sign-in to use. Sign in to YouTube Music instead.' };
      await shareSignIn(YT_MUSIC_SITE);
      return (await isSignedIn(YT_MUSIC_SITE))
        ? { ok: true, summary: 'YouTube Music now uses the Google account you signed in with for YouTube. Each keeps its own sign-in: turning one off leaves the other on.' }
        : { ok: false, summary: 'That sign-in did not work for YouTube Music. Sign in to YouTube Music instead.' };
    }
    if (action === 'sign_out') {
      await signOut(YT_MUSIC_SITE);
      return { ok: true, summary: 'YouTube Music is signed out on this computer. YouTube is still signed in.' };
    }
    if (!(await isSignedIn(YT_MUSIC_SITE))) return notSignedIn;
    const limit = String(Math.min(100, Math.max(1, Number(params.limit) || 30)));

    const gate = () => {
      const u = currentUrl(YT_MUSIC_SITE);
      if (/accounts\.google\.com|consent\.youtube\.com/i.test(u)) return 'YouTube Music asked to sign in again. Open Connections → YouTube Music → Sign in again.';
      return '';
    };
    if (action === 'history' || action === 'liked') {
      const path = action === 'history' ? '/history' : '/playlist?list=LM';
      const rows = await readSignedInPage(YT_MUSIC_SITE, path, readSongRows, limit);
      if (!rows) return { ok: false, summary: gate() || (action === 'history' ? 'No listening history found on YouTube Music.' : 'No liked songs found on YouTube Music.') };
      const label = action === 'history' ? 'Played lately' : 'Liked songs';
      return { ok: true, summary: `${label} on YouTube Music:\n${rows.map((r) => `- ${r.section && action === 'history' ? `[${r.section}] ` : ''}${line(r)}`).join('\n')}`, data: rows };
    }

    if (action === 'playlists' || action === 'play_playlist') {
      const tiles = (await readSignedInPage(YT_MUSIC_SITE, '/library/playlists', readPlaylistTiles)) || [];
      if (action === 'playlists') {
        if (!tiles.length) return { ok: false, summary: gate() || 'No playlists found on YouTube Music.' };
        return { ok: true, summary: `Your YouTube Music playlists:\n${tiles.map((t) => `- ${t.title}${t.subtitle ? ` (${t.subtitle})` : ''} [${t.listId}]`).join('\n')}`, data: tiles };
      }
      let listId = String(params.listId || '').trim();
      const name = String(params.name || '').trim().toLowerCase();
      if (!listId && /^(liked|liked music|לייקים|אהבתי)/.test(name)) listId = 'LM';
      if (!listId && name) {
        const hit = tiles.find((t) => t.title.toLowerCase() === name) || tiles.find((t) => t.title.toLowerCase().includes(name));
        listId = hit?.listId || '';
      }
      if (!listId) return { ok: false, summary: `I couldn't find a playlist called “${params.name}”.`, data: tiles };
      return playYouTubeMusicList(listId);
    }
    return { ok: false, summary: `Unknown YouTube Music action: ${action}` };
  },
};
