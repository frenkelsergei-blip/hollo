import { shell } from 'electron';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { HolloConnector } from '../types';
import { isMac } from '../../platform';
import { spotifyConnector, spotifySignedIn } from './spotify';
import { controlYouTubeMusic, openYouTubeMusicWindow, playYouTubeMusic, readYouTubeMusicNowPlaying } from './youtubeMusic';

const execFileAsync = promisify(execFile);

function asString(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

async function osa(script: string): Promise<string> {
  const { stdout } = await execFileAsync('osascript', ['-e', script], { timeout: 6000 });
  return stdout.trim();
}

async function isAppRunning(name: string): Promise<boolean> {
  // AppleScript is macOS-only; elsewhere Spotify and Apple Music are opened, not controlled
  if (!isMac) return false;
  try {
    return (await osa(`application ${asString(name)} is running`)) === 'true';
  } catch {
    return false;
  }
}

export const musicConnector: HolloConnector = {
  id: 'music',
  name: 'Play music',
  category: 'media',
  tier: 'official',
  description: 'Play songs, control playback (pause, skip, previous), and check what is playing across YouTube Music, Spotify, and Apple Music.',
  configSchema: [
    { key: 'defaultService', label: 'Default music service', type: 'select', options: isMac ? ['youtube_music', 'spotify', 'apple_music'] : ['youtube_music', 'spotify'] },
  ],
  actions: [
    { name: 'play', permission: 'write', description: 'Play a song, artist, or YouTube Music link', paramsSchema: { query: 'string', service: 'youtube_music|spotify|apple_music?' } },
    { name: 'control', permission: 'write', description: 'Control playback: play, pause, playpause, next, previous', paramsSchema: { command: 'play|pause|playpause|next|previous' } },
    { name: 'now_playing', permission: 'read', description: 'Check what track is currently playing' },
    { name: 'open_player', permission: 'write', description: 'Open the YouTube Music / Spotify / Apple Music player window (e.g. to sign in or browse playlists)' },
  ],
  promptInstructions: (config) => [
    `- connector="music", action="play", params={"query":"song and artist","service":"${String(config.defaultService || 'youtube_music')}"} — Play music on this computer.`,
    '- connector="music", action="control", params={"command":"play|pause|playpause|next|previous"} — Control current music playback.',
    '- connector="music", action="now_playing", params={} — Check what song is currently playing.',
  ],
  async healthCheck(config) {
    const svc = String(config.defaultService || 'youtube_music');
    const label = svc === 'spotify' ? 'Spotify' : svc === 'apple_music' ? 'Apple Music' : 'YouTube Music';
    return { status: 'online', detail: `Ready · default ${label}` };
  },
  async execute(action, params, config) {
    const defaultService = String(config.defaultService || 'youtube_music').toLowerCase();

    if (action === 'open_player') {
      const svc = String(params.service || defaultService).toLowerCase();
      if (svc.includes('spotify')) {
        if (isMac) await execFileAsync('open', ['-a', 'Spotify']).catch(() => shell.openExternal('https://open.spotify.com'));
        else await shell.openExternal('spotify:').catch(() => shell.openExternal('https://open.spotify.com'));
        return { ok: true, summary: 'Opened Spotify' };
      }
      if (svc.includes('apple')) {
        if (isMac) await execFileAsync('open', ['-a', 'Music']).catch(() => undefined);
        else await shell.openExternal('https://music.apple.com');
        return { ok: true, summary: 'Opened Apple Music' };
      }
      return openYouTubeMusicWindow();
    }

    if (action === 'now_playing') {
      const yt = await readYouTubeMusicNowPlaying();
      if (yt) return { ok: true, summary: `Now playing on YouTube Music: “${yt.title}”${yt.artist ? ` by ${yt.artist}` : ''}`, data: { service: 'youtube_music', ...yt } };
      for (const app of ['Spotify', 'Music']) {
        if (await isAppRunning(app)) {
          try {
            const info = await osa(
              `tell application ${asString(app)}\n if player state is playing then return (name of current track) & " — " & (artist of current track)\n return ""\nend tell`
            );
            if (info) return { ok: true, summary: `Now playing on ${app}: ${info}`, data: { service: app.toLowerCase(), track: info } };
          } catch {
            // ignore
          }
        }
      }
      return { ok: true, summary: 'Nothing appears to be playing right now.' };
    }

    if (action === 'control') {
      const cmd = String(params.command || 'playpause').toLowerCase();
      const map: Record<string, 'play' | 'pause' | 'playpause' | 'next' | 'previous'> = {
        play: 'play',
        pause: 'pause',
        playpause: 'playpause',
        toggle: 'playpause',
        next: 'next',
        skip: 'next',
        previous: 'previous',
        prev: 'previous',
        back: 'previous',
      };
      const normCmd = map[cmd];
      if (!normCmd) return { ok: false, summary: `Unknown playback command "${cmd}"` };
      const ytRes = await controlYouTubeMusic(normCmd);
      if (ytRes) return ytRes;
      const osaVerb: Record<typeof normCmd, string> = {
        play: 'play',
        pause: 'pause',
        playpause: 'playpause',
        next: 'next track',
        previous: 'previous track',
      };
      for (const app of ['Spotify', 'Music']) {
        if (await isAppRunning(app)) {
          try {
            await osa(`tell application ${asString(app)} to ${osaVerb[normCmd]}`);
            return { ok: true, summary: `${app}: ${normCmd}` };
          } catch (err) {
            return { ok: false, summary: `${app} did not respond`, error: err instanceof Error ? err.message : String(err) };
          }
        }
      }
      return { ok: false, summary: 'No active player found (YouTube Music, Spotify, or Apple Music).' };
    }

    if (action === 'play') {
      const query = String(params.query || '').trim();
      if (!query) return { ok: false, summary: 'Tell me which song or artist to play.' };
      const svc = String(params.service || defaultService).toLowerCase();
      if (svc.includes('spotify') && spotifySignedIn()) {
        // Signed in to the Spotify account: play for real on the active Spotify device
        const res = await spotifyConnector.execute('play', { query }, {});
        if (res.ok) return res;
      }
      if (svc.includes('spotify')) {
        await shell.openExternal(`spotify:search:${encodeURIComponent(query)}`);
        return { ok: true, summary: `Opened Spotify search for “${query}”` };
      }
      if (svc.includes('apple') && !isMac) {
        await shell.openExternal(`https://music.apple.com/search?term=${encodeURIComponent(query)}`);
        return { ok: true, summary: `Opened Apple Music search for “${query}”` };
      }
      if (svc.includes('apple')) {
        try {
          const played = await osa(
            `tell application "Music"\n set hits to (every track of library playlist 1 whose name contains ${asString(query)} or artist contains ${asString(query)})\n if (count of hits) > 0 then\n play item 1 of hits\n return "ok"\n end if\n return "none"\nend tell`
          );
          if (played === 'ok') return { ok: true, summary: `Playing “${query}” in Apple Music` };
        } catch {
          // fall through
        }
        await shell.openExternal(`music://music.apple.com/search?term=${encodeURIComponent(query)}`);
        return { ok: true, summary: `Opened Apple Music search for “${query}”` };
      }
      return playYouTubeMusic(query);
    }

    return { ok: false, summary: `Unknown music action: ${action}` };
  },
};
