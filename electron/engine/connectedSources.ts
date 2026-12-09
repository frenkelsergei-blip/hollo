/**
 * What Hollo can see right now, said plainly to the model, so it never answers "I don't have your
 * calendar" while a calendar is connected. Pure: the caller passes which connectors are on.
 */
const COVERS: Record<string, string> = {
  google_workspace: 'Google Workspace — Gmail, Google Calendar and Drive.',
  weather: 'Weather — current conditions and the forecast.',
  web_search: 'Web search — news, scores, prices, facts.',
  feeds: 'Feeds — the YouTube channels, X accounts and podcasts the user follows.',
  music: 'Music — playback on the computer (YouTube Music, Spotify, Apple Music).',
  youtube_music: 'YouTube Music account — listening history, liked songs, playlists.',
  spotify: 'Spotify account — recent plays, top songs and artists, playlists, playing on Spotify devices.',
  apple_music: 'Apple Music library on this Mac — playlists, recent and most played.',
  netflix: 'Netflix — what the user watched and their My List.',
  streaming_guide: 'Movies & TV guide — new on the user\'s streaming services, where to watch, similar titles.',
  home_assistant: 'Home Assistant — lights and devices at home.',
  email: 'Email.',
  mac_system: 'This computer — apps, timers, notes, reminders, files.',
};

/** Extensions describe their own connectors (see electron/extensions.ts); calendar ones are marked. */
const CALENDAR_SOURCES = new Set(['google_workspace']);
export function registerSourceDescription(connectorId: string, text: string, isCalendar = false): void {
  COVERS[connectorId] = text;
  if (isCalendar) CALENDAR_SOURCES.add(connectorId);
}

export function connectedSourcesNote(enabled: Record<string, boolean | undefined>, extra: { messages?: string[]; mcp?: string[] } = {}): string {
  const lines = Object.entries(COVERS)
    .filter(([id]) => enabled[id] ?? (id === 'web_search' || id === 'weather' || id === 'mac_system' || id === 'music'))
    .map(([, text]) => `- ${text}`);
  if (extra.messages?.length) lines.push(`- ${extra.messages.join(' and ')} — read on this computer (local models only).`);
  if (extra.mcp?.length) lines.push(`- MCP servers: ${extra.mcp.join(', ')}.`);
  if (lines.length === 0) return '';
  const calendar = [...CALENDAR_SOURCES].some((id) => enabled[id]);
  return [
    'Connected sources (what you can see and use right now):',
    ...lines,
    calendar
      ? '- Questions about the user\'s day, schedule, calendar, meetings or "מה הלו"ז" are answered from the calendar above (its data is in the Live Tool Context, or fetch it). Never say you have no access to their calendar.'
      : '- No calendar is connected: if asked about their schedule, say so and offer to connect Google Calendar.',
  ].join('\n');
}
