/**
 * Spotify, the account, through the Spotify Web API with your own app's Client ID (free, made in
 * the Spotify developer dashboard; see docs/CONNECTIONS.md). Sign-in is OAuth with PKCE: no secret,
 * the browser comes back to http://127.0.0.1:43821/callback on this computer. Since 2026 Spotify's
 * development-mode apps need a Premium account.
 */
import { createHash, randomBytes } from 'crypto';
import http from 'http';
import { shell } from 'electron';
import { HolloConnector } from '../types';
import { getStore } from '../../store';

const ID = 'spotify';
export const SPOTIFY_REDIRECT = 'http://127.0.0.1:43821/callback';
const SCOPES = [
  'user-read-recently-played',
  'user-top-read',
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-read-currently-playing',
  'playlist-read-private',
  'playlist-modify-public',
  'playlist-modify-private',
  'user-library-read',
];

const cfg = () => getStore().getState().connectorConfigs[ID] || {};
function saveConfig(patch: Record<string, unknown>): void {
  getStore().updateState((d) => {
    d.connectorConfigs[ID] = { ...(d.connectorConfigs[ID] || {}), ...patch };
  });
}

let access: { token: string; until: number } | null = null;
let waiting: http.Server | null = null;

/** PKCE pair (RFC 7636). Pure, for tests. */
export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(48).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

export function authorizeUrl(clientId: string, challenge: string, state: string): string {
  const u = new URL('https://accounts.spotify.com/authorize');
  u.search = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: SPOTIFY_REDIRECT,
    code_challenge_method: 'S256',
    code_challenge: challenge,
    scope: SCOPES.join(' '),
    state,
  }).toString();
  return u.href;
}

async function tokenRequest(body: Record<string, string>): Promise<Record<string, unknown>> {
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(String(json.error_description || json.error || `Spotify sign-in failed (${res.status})`));
  return json;
}

function keep(json: Record<string, unknown>): string {
  access = { token: String(json.access_token), until: Date.now() + (Number(json.expires_in) || 3600) * 1000 };
  // Spotify may rotate the refresh token: keep the newest
  if (typeof json.refresh_token === 'string') saveConfig({ refreshToken: json.refresh_token, signedInAt: Date.now() });
  return access.token;
}

async function token(): Promise<string> {
  if (access && access.until > Date.now() + 60_000) return access.token;
  const c = cfg();
  const clientId = String(c.clientId || '').trim();
  const refresh = String(c.refreshToken || '');
  if (!clientId || !refresh) throw new Error('Spotify is not signed in. Open Connections → Spotify → Sign in.');
  return keep(await tokenRequest({ grant_type: 'refresh_token', refresh_token: refresh, client_id: clientId }));
}

async function api<T = Record<string, unknown>>(path: string, init: { method?: string; body?: unknown } = {}): Promise<{ status: number; body: T | null }> {
  const res = await fetch(`https://api.spotify.com/v1${path}`, {
    method: init.method || 'GET',
    headers: { Authorization: `Bearer ${await token()}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  if (res.status === 204) return { status: 204, body: null };
  const body = (await res.json().catch(() => null)) as T | null;
  if (res.status === 403 && /premium/i.test(JSON.stringify(body))) throw new Error('Spotify needs a Premium account for this.');
  if (res.status === 404 && path.startsWith('/me/player')) throw new Error('No Spotify device is active. Open Spotify on a device first.');
  if (!res.ok) throw new Error(`Spotify answered ${res.status}`);
  return { status: res.status, body };
}

/** Wait for the browser to come back with ?code, once. */
function startSignIn(clientId: string): Promise<string> {
  waiting?.close();
  const { verifier, challenge } = pkcePair();
  const state = randomBytes(12).toString('hex');
  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      const url = new URL(req.url || '/', SPOTIFY_REDIRECT);
      if (url.pathname !== '/callback') {
        res.writeHead(404).end();
        return;
      }
      const done = (text: string) => {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html><meta charset="utf-8"><body style="font:16px system-ui;padding:48px;text-align:center">${text}</body>`);
        server.close();
        if (waiting === server) waiting = null;
      };
      if (url.searchParams.get('state') !== state) return done('This sign-in link is out of date. Start again from Hollo.');
      const code = url.searchParams.get('code');
      if (!code) return done(`Spotify said: ${url.searchParams.get('error') || 'no code'}. You can close this tab.`);
      try {
        keep(await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: SPOTIFY_REDIRECT, client_id: clientId, code_verifier: verifier }));
        getStore().updateState((d) => {
          d.connectorEnabled[ID] = true;
        });
        done('Spotify is connected to Hollo. You can close this tab.');
      } catch (err) {
        done(`Spotify sign-in failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    });
    server.once('error', (err) => reject(new Error(`Could not open Spotify sign-in callback port 43821: ${err.message}`)));
    server.listen(43821, '127.0.0.1', () => {
      // Give up after ten minutes
      setTimeout(() => server.close(), 10 * 60_000).unref?.();
      waiting = server;
      resolve(authorizeUrl(clientId, challenge, state));
    });
  });
}

type Artist = { name: string };
type Track = { name: string; uri: string; artists?: Artist[]; album?: { name: string } };
const trackLine = (t: Track) => `${t.name} — ${(t.artists || []).map((a) => a.name).join(', ')}`;

export const spotifyConnector: HolloConnector = {
  id: ID,
  name: 'Spotify',
  category: 'media',
  tier: 'official',
  description: 'Your Spotify account: what you played lately, your top songs and artists, playlists, and playing on your Spotify devices.',
  configSchema: [{ key: 'clientId', label: 'Spotify app Client ID', type: 'text', placeholder: 'From developer.spotify.com → Dashboard → your app' }],
  actions: [
    { name: 'sign_in', permission: 'write', description: 'Sign in with Spotify in the browser' },
    { name: 'sign_out', permission: 'write', description: 'Sign out of Spotify on this computer' },
    { name: 'now_playing', permission: 'read', description: 'What is playing on Spotify now' },
    { name: 'recently_played', permission: 'read', description: 'Songs you played lately', paramsSchema: { limit: 'number?' } },
    { name: 'top', permission: 'read', description: 'Your top tracks or artists', paramsSchema: { type: 'tracks|artists?', range: 'short_term|medium_term|long_term?' } },
    { name: 'playlists', permission: 'read', description: 'Your playlists' },
    { name: 'create_playlist', permission: 'write', description: 'Create a new Spotify playlist and optionally add songs to it', paramsSchema: { name: 'string', description: 'string?', tracks: 'string[]? (song names or spotify:track URIs)', public: 'boolean?' } },
    { name: 'add_to_playlist', permission: 'write', description: 'Add songs to an existing Spotify playlist by name or playlist id', paramsSchema: { playlist: 'string', tracks: 'string[] (song names or spotify:track URIs)' } },
    { name: 'search', permission: 'read', description: 'Search Spotify for songs, artists, albums or playlists', paramsSchema: { query: 'string', type: 'track|artist|album|playlist?' } },
    { name: 'play', permission: 'write', description: 'Play a song, album, artist or playlist on your active Spotify device (Premium)', paramsSchema: { query: 'string?', uri: 'string?' } },
    { name: 'control', permission: 'write', description: 'Pause, resume, next or previous on Spotify (Premium)', paramsSchema: { command: 'play|pause|next|previous' } },
  ],
  promptInstructions: () => [
    '- connector="spotify", action="recently_played" | "now_playing" | "playlists", params={} — The user\'s Spotify listening.',
    '- connector="spotify", action="top", params={"type":"tracks|artists","range":"short_term|medium_term|long_term"} — Their top songs or artists (short_term = ~4 weeks).',
    '- connector="spotify", action="create_playlist", params={"name":"Workout Mix","tracks":["Song 1 - Artist","Song 2 - Artist"]} — Create a Spotify playlist and add songs.',
    '- connector="spotify", action="add_to_playlist", params={"playlist":"Workout Mix","tracks":["Song - Artist"]} — Add songs to an existing Spotify playlist.',
    '- connector="spotify", action="play", params={"query":"song, artist or playlist"} — Play on their active Spotify device.',
  ],
  async healthCheck(config) {
    if (!String(config.clientId || '').trim()) return { status: 'disconnected', detail: 'Add your Spotify app Client ID, then sign in' };
    if (!config.refreshToken) return { status: 'configured', detail: 'Client ID saved · Sign in with Spotify' };
    try {
      const me = await api<{ display_name?: string; product?: string }>('/me');
      return { status: 'online', detail: `Signed in as ${me.body?.display_name || 'you'}${me.body?.product ? ` · ${me.body.product}` : ''}` };
    } catch (err) {
      return { status: 'error', detail: err instanceof Error ? err.message : 'Spotify error' };
    }
  },
  async execute(action, params, config) {
    try {
      if (action === 'sign_in') {
        const clientId = String(config.clientId || cfg().clientId || '').trim();
        if (!clientId) return { ok: false, summary: 'Paste your Spotify app Client ID first and save.' };
        await shell.openExternal(await startSignIn(clientId));
        return { ok: true, summary: 'Opened Spotify in your browser. Allow access there; Hollo finishes the sign-in by itself.' };
      }
      if (action === 'sign_out') {
        access = null;
        saveConfig({ refreshToken: '', signedInAt: undefined });
        return { ok: true, summary: 'Signed out of Spotify on this computer.' };
      }
      if (action === 'now_playing') {
        const r = await api<{ is_playing?: boolean; item?: Track; device?: { name: string } }>('/me/player');
        if (!r.body?.item) return { ok: true, summary: 'Nothing is playing on Spotify right now.' };
        return { ok: true, summary: `${r.body.is_playing ? 'Playing' : 'Paused'} on Spotify${r.body.device ? ` (${r.body.device.name})` : ''}: ${trackLine(r.body.item)}`, data: r.body.item };
      }
      if (action === 'recently_played') {
        const limit = Math.min(50, Math.max(1, Number(params.limit) || 30));
        const r = await api<{ items: Array<{ track: Track; played_at: string }> }>(`/me/player/recently-played?limit=${limit}`);
        const items = r.body?.items || [];
        if (!items.length) return { ok: true, summary: 'No recent plays on Spotify.' };
        return { ok: true, summary: `Played lately on Spotify:\n${items.map((i) => `- ${trackLine(i.track)} (${i.played_at.slice(0, 10)})`).join('\n')}`, data: items };
      }
      if (action === 'top') {
        const type = params.type === 'artists' ? 'artists' : 'tracks';
        const range = ['short_term', 'medium_term', 'long_term'].includes(String(params.range)) ? String(params.range) : 'medium_term';
        const r = await api<{ items: Array<Track & Artist> }>(`/me/top/${type}?time_range=${range}&limit=20`);
        const items = r.body?.items || [];
        return { ok: true, summary: `Your top ${type} on Spotify:\n${items.map((i, n) => `${n + 1}. ${type === 'tracks' ? trackLine(i) : i.name}`).join('\n')}`, data: items };
      }
      if (action === 'playlists') {
        const r = await api<{ items: Array<{ id: string; name: string; uri: string; items?: { total: number }; tracks?: { total: number } }> }>('/me/playlists?limit=50');
        const items = r.body?.items || [];
        return { ok: true, summary: `Your Spotify playlists:\n${items.map((p) => `- ${p.name} (${p.items?.total ?? p.tracks?.total ?? '?'} songs) [${p.uri}]`).join('\n')}`, data: items };
      }
      if (action === 'create_playlist' || action === 'add_to_playlist') {
        const rawTracks = Array.isArray(params.tracks)
          ? params.tracks.map(String)
          : typeof params.tracks === 'string' && params.tracks.trim()
            ? params.tracks.split(/[\n,]/).map((s) => s.trim())
            : [];
        const resolveUris = async (queries: string[]): Promise<{ uris: string[]; matched: string[] }> => {
          const uris: string[] = [];
          const matched: string[] = [];
          for (const q of queries.filter(Boolean).slice(0, 30)) {
            if (/^spotify:track:[\w]+$/.test(q)) {
              uris.push(q);
              matched.push(q);
              continue;
            }
            const r = await api<{ tracks?: { items?: Track[] } }>(`/search?q=${encodeURIComponent(q)}&type=track&limit=1`);
            const hit = r.body?.tracks?.items?.[0];
            if (hit?.uri) {
              uris.push(hit.uri);
              matched.push(trackLine(hit));
            }
          }
          return { uris, matched };
        };

        if (action === 'create_playlist') {
          const name = String(params.name || '').trim();
          if (!name) return { ok: false, summary: 'What should the playlist be called?' };
          const me = await api<{ id: string }>('/me');
          if (!me.body?.id) return { ok: false, summary: 'Could not read your Spotify user id.' };
          const made = await api<{ id: string; name: string; uri: string }>(`/users/${encodeURIComponent(me.body.id)}/playlists`, {
            method: 'POST',
            body: { name, description: String(params.description || 'Created by Hollo'), public: Boolean(params.public) },
          });
          if (!made.body?.id) return { ok: false, summary: 'Spotify did not create the playlist. If you signed in earlier, click Sign in again to grant playlist permissions.' };
          const { uris, matched } = rawTracks.length ? await resolveUris(rawTracks) : { uris: [], matched: [] };
          if (uris.length) {
            await api(`/playlists/${encodeURIComponent(made.body.id)}/tracks`, { method: 'POST', body: { uris } });
          }
          return {
            ok: true,
            summary: `Created Spotify playlist “${made.body.name}”${matched.length ? ` with ${matched.length} song(s)` : ''}.`,
            data: { id: made.body.id, name: made.body.name, uri: made.body.uri, added: matched },
          };
        }

        const want = String(params.playlist || params.name || '').trim();
        if (!want) return { ok: false, summary: 'Which Spotify playlist should I add to?' };
        if (!rawTracks.length) return { ok: false, summary: 'Tell me which songs to add.' };
        const lists = await api<{ items: Array<{ id: string; name: string }> }>('/me/playlists?limit=50');
        const hit = (lists.body?.items || []).find((p) => p.id === want || p.name.toLowerCase() === want.toLowerCase()) ||
          (lists.body?.items || []).find((p) => p.name.toLowerCase().includes(want.toLowerCase()));
        if (!hit) return { ok: false, summary: `Could not find a Spotify playlist named “${want}”.` };
        const { uris, matched } = await resolveUris(rawTracks);
        if (!uris.length) return { ok: false, summary: 'Could not match any of those songs on Spotify.' };
        await api(`/playlists/${encodeURIComponent(hit.id)}/tracks`, { method: 'POST', body: { uris } });
        return { ok: true, summary: `Added ${matched.length} song(s) to Spotify playlist “${hit.name}”.`, data: { playlist: hit.name, added: matched } };
      }
      if (action === 'search' || (action === 'play' && !params.uri)) {
        const query = String(params.query || '').trim();
        if (!query) return { ok: false, summary: 'Tell me what to look for on Spotify.' };
        const type = ['track', 'artist', 'album', 'playlist'].includes(String(params.type)) ? String(params.type) : action === 'play' ? 'track,playlist' : 'track,artist,album';
        // Spotify allows at most 10 results per type since 2026
        const r = await api<Record<string, { items: Array<{ name: string; uri: string; artists?: Artist[]; owner?: { display_name?: string } } | null> }>>(`/search?q=${encodeURIComponent(query)}&type=${type}&limit=5`);
        const found = Object.entries(r.body || {}).flatMap(([kind, v]) => (v?.items || []).filter(Boolean).map((i) => ({ kind: kind.replace(/s$/, ''), ...i! })));
        if (action === 'search') {
          if (!found.length) return { ok: true, summary: `Nothing on Spotify for “${query}”.` };
          return { ok: true, summary: found.map((f) => `- ${f.kind}: ${f.name}${f.artists ? ` — ${f.artists.map((a) => a.name).join(', ')}` : ''} [${f.uri}]`).join('\n'), data: found };
        }
        const pick = found.find((f) => f.kind === 'playlist' && f.name.toLowerCase() === query.toLowerCase()) || found.find((f) => f.kind === 'track') || found[0];
        if (!pick) return { ok: false, summary: `Nothing on Spotify for “${query}”.` };
        params = { uri: pick.uri, label: pick.name };
      }
      if (action === 'play') {
        const uri = String(params.uri || '');
        if (!/^spotify:(track|album|artist|playlist|show|episode):[\w]+$/.test(uri)) return { ok: false, summary: 'That is not a Spotify link I can play.' };
        await api('/me/player/play', { method: 'PUT', body: uri.startsWith('spotify:track:') || uri.startsWith('spotify:episode:') ? { uris: [uri] } : { context_uri: uri } });
        return { ok: true, summary: `Playing ${params.label || uri} on Spotify.` };
      }
      if (action === 'control') {
        const cmd = String(params.command || '');
        const call: Record<string, [string, string]> = { play: ['PUT', '/me/player/play'], pause: ['PUT', '/me/player/pause'], next: ['POST', '/me/player/next'], previous: ['POST', '/me/player/previous'] };
        if (!call[cmd]) return { ok: false, summary: `Unknown Spotify command “${cmd}”.` };
        await api(call[cmd][1], { method: call[cmd][0] });
        return { ok: true, summary: `Spotify: ${cmd}` };
      }
      return { ok: false, summary: `Unknown Spotify action: ${action}` };
    } catch (err) {
      return { ok: false, summary: err instanceof Error ? err.message : 'Spotify error' };
    }
  },
};

/** Used by the music player: true when Spotify can be driven through the account. */
export const spotifySignedIn = () => Boolean(cfg().clientId && cfg().refreshToken);
