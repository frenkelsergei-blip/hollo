/**
 * Apple Music, the library in the Music app on this Mac: playlists, what you played lately and most.
 * Read with JavaScript for Automation (no Apple developer account needed). macOS only: the Windows
 * Apple Music app can't be scripted, so the connector isn't offered there.
 */
import { execFile } from 'child_process';
import { promisify } from 'util';
import { HolloConnector } from '../types';

const run = promisify(execFile);

async function jxa<T>(script: string, arg: unknown = null): Promise<T> {
  const program = `function run(argv) { const input = JSON.parse(argv[0]); ${script} }`;
  const { stdout } = await run('osascript', ['-l', 'JavaScript', '-e', program, JSON.stringify(arg)], { timeout: 20000, maxBuffer: 8 * 1024 * 1024 });
  return JSON.parse(stdout.trim() || 'null') as T;
}

type LibTrack = { name: string; artist: string; plays: number; played: string | null };

/** Newest plays first, or most played first. Pure, for tests. */
export function rankTracks(tracks: LibTrack[], by: 'recent' | 'most', limit: number): LibTrack[] {
  const list = by === 'recent'
    ? tracks.filter((t) => t.played).sort((a, b) => String(b.played).localeCompare(String(a.played)))
    : tracks.filter((t) => t.plays > 0).sort((a, b) => b.plays - a.plays);
  return list.slice(0, limit);
}

// Bulk property reads: one Apple Event per property, fast even for a big library
const READ_LIBRARY = `
  const lib = Application('Music').libraryPlaylists[0].tracks;
  const names = lib.name(), artists = lib.artist(), plays = lib.playedCount(), dates = lib.playedDate();
  return JSON.stringify(names.map((n, i) => ({ name: n, artist: artists[i] || '', plays: plays[i] || 0, played: dates[i] ? new Date(dates[i]).toISOString() : null })));
`;

const line = (t: LibTrack) => `${t.name}${t.artist ? ` — ${t.artist}` : ''}`;

export const appleMusicConnector: HolloConnector = {
  id: 'apple_music',
  name: 'Apple Music',
  category: 'media',
  tier: 'official',
  description: 'Your library in the Music app on this Mac: playlists, what you played lately and your most played songs.',
  configSchema: [],
  actions: [
    { name: 'playlists', permission: 'read', description: 'Your playlists in the Music app' },
    { name: 'recently_played', permission: 'read', description: 'Songs you played lately', paramsSchema: { limit: 'number?' } },
    { name: 'most_played', permission: 'read', description: 'Your most played songs', paramsSchema: { limit: 'number?' } },
    { name: 'play_playlist', permission: 'write', description: 'Play one of your playlists in the Music app', paramsSchema: { name: 'string' } },
    { name: 'create_playlist', permission: 'write', description: 'Create a new playlist in the Music app and optionally add matching library songs', paramsSchema: { name: 'string', tracks: 'string[]?' } },
    { name: 'add_to_playlist', permission: 'write', description: 'Add matching library songs to an existing Apple Music playlist', paramsSchema: { playlist: 'string', tracks: 'string[]' } },
  ],
  promptInstructions: () => [
    '- connector="apple_music", action="recently_played" | "most_played" | "playlists", params={} — The user\'s Apple Music library on this Mac.',
    '- connector="apple_music", action="play_playlist", params={"name":"playlist name"} — Play one of their Apple Music playlists.',
    '- connector="apple_music", action="create_playlist", params={"name":"Workout","tracks":["Song 1","Song 2"]} — Create a playlist in the Music app and add matching songs from their library.',
    '- connector="apple_music", action="add_to_playlist", params={"playlist":"Workout","tracks":["Song"]} — Add matching library songs to an Apple Music playlist.',
  ],
  async healthCheck() {
    try {
      // Never launch the Music app during a passive healthCheck — only query count if already running
      const res = await jxa<{ running: boolean; count: number }>(`
        const app = Application('Music');
        if (!app.running()) return JSON.stringify({ running: false, count: 0 });
        return JSON.stringify({ running: true, count: app.userPlaylists.length });
      `);
      return res.running
        ? { status: 'online', detail: `Music app · ${res.count} playlists` }
        : { status: 'online', detail: 'Ready · reads your Music app when asked' };
    } catch {
      return { status: 'error', detail: 'Hollo needs permission to use the Music app (System Settings → Privacy & Security → Automation).' };
    }
  },
  async execute(action, params) {
    try {
      if (action === 'playlists') {
        const names = await jxa<string[]>(`return JSON.stringify(Application('Music').userPlaylists.name());`);
        return { ok: true, summary: `Your Apple Music playlists:\n${names.map((n) => `- ${n}`).join('\n')}`, data: names };
      }
      if (action === 'recently_played' || action === 'most_played') {
        const limit = Math.min(100, Math.max(1, Number(params.limit) || 25));
        const tracks = rankTracks(await jxa<LibTrack[]>(READ_LIBRARY), action === 'recently_played' ? 'recent' : 'most', limit);
        if (!tracks.length) return { ok: true, summary: 'No plays in the Music library yet.' };
        const label = action === 'recently_played' ? 'Played lately' : 'Most played';
        return {
          ok: true,
          summary: `${label} in Apple Music:\n${tracks.map((t) => `- ${line(t)}${action === 'most_played' ? ` (${t.plays} plays)` : t.played ? ` (${t.played.slice(0, 10)})` : ''}`).join('\n')}`,
          data: tracks,
        };
      }
      if (action === 'play_playlist') {
        const name = String(params.name || '').trim();
        if (!name) return { ok: false, summary: 'Which playlist?' };
        const played = await jxa<string | null>(`
          const music = Application('Music');
          const want = input.toLowerCase();
          const names = music.userPlaylists.name();
          const i = names.findIndex((n) => n.toLowerCase() === want) >= 0 ? names.findIndex((n) => n.toLowerCase() === want) : names.findIndex((n) => n.toLowerCase().includes(want));
          if (i < 0) return JSON.stringify(null);
          music.userPlaylists[i].play();
          return JSON.stringify(names[i]);`, name);
        return played ? { ok: true, summary: `Playing “${played}” in Apple Music.` } : { ok: false, summary: `No playlist called “${name}” in Apple Music.` };
      }
      if (action === 'create_playlist' || action === 'add_to_playlist') {
        const name = String(action === 'create_playlist' ? params.name : params.playlist || params.name || '').trim();
        if (!name) return { ok: false, summary: 'Which playlist name?' };
        const tracks = Array.isArray(params.tracks)
          ? params.tracks.map(String).filter(Boolean).slice(0, 30)
          : typeof params.tracks === 'string' && params.tracks.trim()
            ? params.tracks.split(/[\n,]/).map((s) => s.trim()).filter(Boolean).slice(0, 30)
            : [];
        const res = await jxa<{ ok: boolean; name?: string; added?: string[]; error?: string }>(`
          const music = Application('Music');
          let pl = null;
          if (input.create) {
            pl = music.UserPlaylist({ name: input.name }).make();
          } else {
            const want = input.name.toLowerCase();
            const names = music.userPlaylists.name();
            const idx = names.findIndex((n) => n.toLowerCase() === want);
            const i = idx >= 0 ? idx : names.findIndex((n) => n.toLowerCase().includes(want));
            if (i < 0) return JSON.stringify({ ok: false, error: 'No playlist called "' + input.name + '" in Apple Music.' });
            pl = music.userPlaylists[i];
          }
          const added = [];
          if (input.tracks.length) {
            const lib = music.libraryPlaylists[0].tracks;
            const tNames = lib.name(), tArtists = lib.artist();
            for (const q of input.tracks) {
              const words = q.toLowerCase().split(/\\s+/).filter(Boolean);
              const hit = tNames.findIndex((tn, k) => {
                const hay = (tn + ' ' + (tArtists[k] || '')).toLowerCase();
                return words.every((w) => hay.includes(w));
              });
              if (hit >= 0) {
                music.duplicate(lib[hit], { to: pl });
                added.push(tNames[hit] + (tArtists[hit] ? ' — ' + tArtists[hit] : ''));
              }
            }
          }
          return JSON.stringify({ ok: true, name: pl.name(), added });
        `, { create: action === 'create_playlist', name, tracks });
        if (!res.ok) return { ok: false, summary: res.error || 'Could not update Apple Music playlist.' };
        const added = res.added || [];
        return {
          ok: true,
          summary: action === 'create_playlist'
            ? `Created Apple Music playlist “${res.name || name}”${added.length ? ` with ${added.length} song(s) from your library` : ''}.`
            : `Added ${added.length} song(s) to Apple Music playlist “${res.name || name}”.`,
          data: { name: res.name || name, added },
        };
      }
      return { ok: false, summary: `Unknown Apple Music action: ${action}` };
    } catch (err) {
      return { ok: false, summary: 'The Music app did not answer. Check that Hollo may control Music (System Settings → Privacy & Security → Automation).', error: err instanceof Error ? err.message : String(err) };
    }
  },
};
