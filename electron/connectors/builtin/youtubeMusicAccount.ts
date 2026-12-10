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

async function runYtMusicPlaylistOp(payloadJson: string): Promise<{ ok: boolean; playlistId?: string; added?: string[]; error?: string } | null> {
  const payload = JSON.parse(payloadJson) as { op: 'create' | 'add'; title?: string; description?: string; playlistId?: string; tracks: string[] };
  const ytcfg = (window as unknown as { ytcfg?: { get?: (k: string) => unknown } }).ytcfg;
  const apiKey = String(ytcfg?.get?.('INNERTUBE_API_KEY') || '');
  const context = ytcfg?.get?.('INNERTUBE_CONTEXT') as Record<string, unknown> | undefined;
  if (!apiKey || !context) return null; // page still hydrating ytcfg
  const sapisid = document.cookie.match(/(?:^|;\s*)(?:SAPISID|__Secure-3PAPISID)=([^;]+)/)?.[1] || '';
  if (!sapisid) return { ok: false, error: 'YouTube Music session is not signed in. Open Connections → YouTube Music → Sign in again.' };
  const ts = Math.floor(Date.now() / 1000);
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`${ts} ${sapisid} https://music.youtube.com`));
  const hash = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `SAPISIDHASH ${ts}_${hash}`,
    'X-Origin': 'https://music.youtube.com',
    'X-Goog-AuthUser': '0',
  };
  const post = async (endpoint: string, body: Record<string, unknown>) => {
    const r = await fetch(`/youtubei/v1/${endpoint}?key=${encodeURIComponent(apiKey)}&prettyPrint=false`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({ context, ...body }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j?.error?.message || `YouTube Music HTTP ${r.status}`);
    return j as Record<string, unknown>;
  };

  const findVideoId = async (q: string): Promise<{ id: string; label: string } | null> => {
    if (/^[\w-]{11}$/.test(q)) return { id: q, label: q };
    const sr = await post('search', { query: q, params: 'EgWKAQIIAWoMEAMQBBAJEAoQBRAV' });
    const stack: unknown[] = [sr];
    while (stack.length) {
      const cur = stack.pop();
      if (!cur || typeof cur !== 'object') continue;
      if (Array.isArray(cur)) {
        for (let i = cur.length - 1; i >= 0; i--) stack.push(cur[i]);
        continue;
      }
      const o = cur as Record<string, unknown>;
      const we = o.watchEndpoint as { videoId?: string } | undefined;
      if (we?.videoId && /^[\w-]{11}$/.test(we.videoId)) return { id: we.videoId, label: q };
      for (const v of Object.values(o)) if (v && typeof v === 'object') stack.push(v);
    }
    return null;
  };

  const videoIds: string[] = [];
  const added: string[] = [];
  for (const q of (payload.tracks || []).slice(0, 25)) {
    const hit = await findVideoId(q).catch(() => null);
    if (hit) {
      videoIds.push(hit.id);
      added.push(hit.label);
    }
  }

  if (payload.op === 'create') {
    const created = await post('playlist/create', {
      title: payload.title || 'Hollo Playlist',
      description: payload.description || 'Created by Hollo',
      privacyStatus: 'PRIVATE',
      ...(videoIds.length ? { videoIds } : {}),
    });
    const playlistId = String(created.playlistId || '');
    if (!playlistId) return { ok: false, error: 'YouTube Music did not return a playlist id.' };
    return { ok: true, playlistId, added };
  }

  if (!payload.playlistId) return { ok: false, error: 'Playlist id is required.' };
  if (!videoIds.length) return { ok: false, error: 'Could not find matching songs on YouTube Music.' };
  await post('browse/edit_playlist', {
    playlistId: payload.playlistId,
    actions: videoIds.map((id) => ({ addedVideoId: id, action: 'ACTION_ADD_VIDEO' })),
  });
  return { ok: true, playlistId: payload.playlistId, added };
}

let lastYtSessionIssue = '';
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
    { name: 'create_playlist', permission: 'write', description: 'Create a new YouTube Music playlist and optionally add songs to it', paramsSchema: { name: 'string', description: 'string?', tracks: 'string[]? (song names or 11-char video ids)' } },
    { name: 'add_to_playlist', permission: 'write', description: 'Add songs to an existing YouTube Music playlist by name or listId', paramsSchema: { playlist: 'string?', listId: 'string?', tracks: 'string[] (song names or video ids)' } },
  ],
  promptInstructions: () => [
    '- connector="youtube_music", action="history", params={"limit":30} — What the user listened to lately on YouTube Music.',
    '- connector="youtube_music", action="liked" | "playlists", params={} — Their liked songs / playlists.',
    '- connector="youtube_music", action="play_playlist", params={"name":"playlist name"} — Play one of their playlists. To play a single song use connector="music", action="play".',
    '- connector="youtube_music", action="create_playlist", params={"name":"Running Mix","tracks":["Song 1 - Artist","Song 2 - Artist"]} — Create a new YouTube Music playlist and add songs.',
    '- connector="youtube_music", action="add_to_playlist", params={"playlist":"Running Mix","tracks":["Song - Artist"]} — Add songs to an existing YouTube Music playlist.',
  ],
  async healthCheck() {
    if (!(await isSignedIn(YT_MUSIC_SITE))) {
      lastYtSessionIssue = '';
      return { status: 'disconnected', detail: 'Sign in to YouTube Music on this computer' };
    }
    if (lastYtSessionIssue) return { status: 'error', detail: lastYtSessionIssue };
    return { status: 'online', detail: 'Signed in · history, likes and playlists' };
  },
  async execute(action, params) {
    if (action === 'sign_in_options') {
      const signedIn = await isSignedIn(YT_MUSIC_SITE);
      const youtube = await canShareSignIn(YT_MUSIC_SITE);
      return { ok: true, summary: signedIn ? 'YouTube Music is signed in.' : youtube ? 'YouTube is signed in; that sign-in can be used for YouTube Music if you choose.' : 'YouTube Music is not signed in.', data: { signedIn, youtube } };
    }
    if (action === 'sign_in') {
      const r = await openSignIn(YT_MUSIC_SITE, { force: Boolean(params.force) });
      if (r.signedIn) {
        lastYtSessionIssue = '';
        return { ok: true, summary: 'Signed in to YouTube Music.' };
      }
      return { ok: false, summary: 'Not signed in yet. If Google asks for a passkey, choose “Try another way” and use your password or your phone.' };
    }
    if (action === 'use_youtube_signin') {
      if (!(await canShareSignIn(YT_MUSIC_SITE))) return { ok: false, summary: 'YouTube is not signed in in Hollo, so there is no sign-in to use. Sign in to YouTube Music instead.' };
      await shareSignIn(YT_MUSIC_SITE);
      if (await isSignedIn(YT_MUSIC_SITE)) {
        lastYtSessionIssue = '';
        return { ok: true, summary: 'YouTube Music now uses the Google account you signed in with for YouTube. Each keeps its own sign-in: turning one off leaves the other on.' };
      }
      return { ok: false, summary: 'That sign-in did not work for YouTube Music. Sign in to YouTube Music instead.' };
    }
    if (action === 'sign_out') {
      lastYtSessionIssue = '';
      await signOut(YT_MUSIC_SITE);
      return { ok: true, summary: 'YouTube Music is signed out on this computer. YouTube is still signed in.' };
    }
    if (!(await isSignedIn(YT_MUSIC_SITE))) return notSignedIn;
    const limit = String(Math.min(100, Math.max(1, Number(params.limit) || 30)));

    const gate = () => {
      const u = currentUrl(YT_MUSIC_SITE);
      if (/accounts\.google\.com|consent\.youtube\.com/i.test(u)) {
        lastYtSessionIssue = 'Session expired — click Sign in again';
        return 'YouTube Music asked to sign in again. Open Connections → YouTube Music → Sign in again.';
      }
      return '';
    };
    if (action === 'history' || action === 'liked') {
      const path = action === 'history' ? '/history' : '/playlist?list=LM';
      const rows = await readSignedInPage(YT_MUSIC_SITE, path, readSongRows, limit);
      if (!rows) return { ok: false, summary: gate() || (action === 'history' ? 'No listening history found on YouTube Music.' : 'No liked songs found on YouTube Music.') };
      lastYtSessionIssue = '';
      const label = action === 'history' ? 'Played lately' : 'Liked songs';
      return { ok: true, summary: `${label} on YouTube Music:\n${rows.map((r) => `- ${r.section && action === 'history' ? `[${r.section}] ` : ''}${line(r)}`).join('\n')}`, data: rows };
    }

    if (action === 'create_playlist' || action === 'add_to_playlist') {
      const tracks = Array.isArray(params.tracks)
        ? params.tracks.map(String).filter(Boolean).slice(0, 25)
        : typeof params.tracks === 'string' && params.tracks.trim()
          ? params.tracks.split(/[\n,]/).map((s) => s.trim()).filter(Boolean).slice(0, 25)
          : [];
      if (action === 'create_playlist') {
        const title = String(params.name || '').trim();
        if (!title) return { ok: false, summary: 'What should the playlist be called?' };
        const res = await readSignedInPage(
          YT_MUSIC_SITE,
          '/library/playlists',
          runYtMusicPlaylistOp,
          JSON.stringify({ op: 'create', title, description: String(params.description || ''), tracks }),
          25000,
        );
        if (!res || !res.ok) return { ok: false, summary: gate() || res?.error || 'Could not create YouTube Music playlist.' };
        lastYtSessionIssue = '';
        return {
          ok: true,
          summary: `Created YouTube Music playlist “${title}”${res.added?.length ? ` with ${res.added.length} song(s)` : ''}.`,
          data: { playlistId: res.playlistId, title, added: res.added || [] },
        };
      }
      let listId = String(params.listId || '').trim();
      const wantName = String(params.playlist || params.name || '').trim();
      if (!listId && wantName) {
        const tiles = (await readSignedInPage(YT_MUSIC_SITE, '/library/playlists', readPlaylistTiles)) || [];
        const hit = tiles.find((t) => t.title.toLowerCase() === wantName.toLowerCase()) ||
          tiles.find((t) => t.title.toLowerCase().includes(wantName.toLowerCase()));
        listId = hit?.listId || '';
      }
      if (!listId) return { ok: false, summary: `I couldn't find a YouTube Music playlist called “${wantName}”.` };
      if (!tracks.length) return { ok: false, summary: 'Tell me which songs to add.' };
      const res = await readSignedInPage(
        YT_MUSIC_SITE,
        '/library/playlists',
        runYtMusicPlaylistOp,
        JSON.stringify({ op: 'add', playlistId: listId, tracks }),
        25000,
      );
      if (!res || !res.ok) return { ok: false, summary: gate() || res?.error || 'Could not add songs to YouTube Music playlist.' };
      lastYtSessionIssue = '';
      return { ok: true, summary: `Added ${res.added?.length || 0} song(s) to YouTube Music playlist${wantName ? ` “${wantName}”` : ''}.`, data: res };
    }

    if (action === 'playlists' || action === 'play_playlist') {
      const tiles = (await readSignedInPage(YT_MUSIC_SITE, '/library/playlists', readPlaylistTiles)) || [];
      if (action === 'playlists') {
        if (!tiles.length) return { ok: false, summary: gate() || 'No playlists found on YouTube Music.' };
        lastYtSessionIssue = '';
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
