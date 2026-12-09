import { parseClock } from '../../engine/reminders';
import { HolloConnector } from '../types';

interface CalendarEvent {
  title: string;
  start: string;
  end?: string;
  location?: string;
}

/** Parse basic VEVENT blocks from a Google Calendar private iCal (.ics) URL — zero OAuth setup required. */
function parseIcsEvents(ics: string, daysAhead = 7): CalendarEvent[] {
  const now = Date.now();
  const limit = now + daysAhead * 86400_000;
  const blocks = ics.split('BEGIN:VEVENT').slice(1);
  const out: CalendarEvent[] = [];

  const parseIcsDate = (raw: string): Date | null => {
    const clean = raw.trim().replace(/^.*:/, '');
    const m = clean.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?/);
    if (!m) return null;
    const [, y, mo, d, h = '00', mi = '00', s = '00', z] = m;
    return new Date(`${y}-${mo}-${d}T${h}:${mi}:${s}${z || ''}`);
  };

  for (const rawBlock of blocks) {
    const block = rawBlock.replace(/\r?\n[ \t]/g, '');
    const summary = block.match(/^SUMMARY[^:]*:(.+)$/m)?.[1]?.trim();
    const dtStart = block.match(/^DTSTART[^:]*:(.+)$/m)?.[1]?.trim();
    const dtEnd = block.match(/^DTEND[^:]*:(.+)$/m)?.[1]?.trim();
    const location = block.match(/^LOCATION[^:]*:(.+)$/m)?.[1]?.trim();
    if (!summary || !dtStart) continue;
    const startDate = parseIcsDate(dtStart);
    if (!startDate || Number.isNaN(startDate.getTime())) continue;
    const ts = startDate.getTime();
    if (ts >= now - 3600_000 && ts <= limit) {
      out.push({
        title: summary.replace(/\\,/g, ',').replace(/\\n/g, ' '),
        start: startDate.toISOString(),
        end: dtEnd ? parseIcsDate(dtEnd)?.toISOString() : undefined,
        location: location?.replace(/\\,/g, ','),
      });
    }
  }
  return out.sort((a, b) => a.start.localeCompare(b.start)).slice(0, 20);
}

async function getGoogleAccessToken(config: Record<string, unknown>): Promise<string> {
  const clientId = String(config.clientId || '').trim();
  const clientSecret = String(config.clientSecret || '').trim();
  const refreshToken = String(config.refreshToken || '').trim();
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error('Google OAuth Client ID, Client Secret, and Refresh Token are required for Gmail/write access.');
  }
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
    signal: AbortSignal.timeout(7000),
  });
  const data = (await res.json()) as { access_token?: string; error_description?: string };
  if (!res.ok || !data.access_token) throw new Error(data.error_description || `Google token HTTP ${res.status}`);
  return data.access_token;
}

export const googleWorkspaceConnector: HolloConnector = {
  id: 'google_workspace',
  name: 'Google Calendar & Gmail',
  category: 'productivity',
  tier: 'official',
  description: 'Read upcoming Google Calendar events (via private iCal URL or OAuth), create events, and search Gmail for flights, bookings, and threads.',
  configSchema: [
    { key: 'calendarIcsUrl', label: 'Google Calendar Secret iCal URL (instant read-only)', type: 'url', placeholder: 'https://calendar.google.com/calendar/ical/.../basic.ics' },
    { key: 'clientId', label: 'Google OAuth Client ID (for Gmail & creating events)', type: 'text', placeholder: 'Optional · OAuth 2.0 Client ID' },
    { key: 'clientSecret', label: 'Google OAuth Client Secret', type: 'password', placeholder: 'Optional' },
    { key: 'refreshToken', label: 'Google OAuth Refresh Token', type: 'password', placeholder: 'Optional' },
  ],
  actions: [
    { name: 'upcoming_events', permission: 'read', description: 'List upcoming Google Calendar events for the next 7 days', paramsSchema: { days: 'number?' } },
    { name: 'search_gmail', permission: 'read', description: 'Search Gmail messages (e.g. flight confirmations, receipts, threads)', paramsSchema: { query: 'string', max: 'number?' } },
    { name: 'create_event', permission: 'send', description: 'Create a new Google Calendar event (requires OAuth)', paramsSchema: { title: 'string', start: 'string (local "YYYY-MM-DD HH:mm")', end: 'string?', durationMinutes: 'number?', location: 'string?' } },
  ],
  promptInstructions: (config) => {
    const lines = ['- connector="google_workspace", action="upcoming_events", params={"days":7} — Check upcoming Google Calendar events.'];
    if (config.refreshToken) {
      lines.push(
        '- connector="google_workspace", action="search_gmail", params={"query":"flight OR confirmation"} — Search the user’s Gmail.',
        '- connector="google_workspace", action="create_event", params={"title":"...","start":"YYYY-MM-DD HH:mm","durationMinutes":60} — Create a Google Calendar event ("start" is the user\'s LOCAL time; no Z, no UTC).'
      );
    }
    return lines;
  },
  async healthCheck(config) {
    const ics = String(config.calendarIcsUrl || '').trim();
    const hasOAuth = Boolean(config.clientId && config.clientSecret && config.refreshToken);
    if (!ics && !hasOAuth) return { status: 'disconnected', detail: 'Add a Calendar secret iCal URL or Google OAuth credentials' };
    if (hasOAuth) {
      try {
        await getGoogleAccessToken(config);
        return { status: 'online', detail: 'Connected · Google Calendar + Gmail OAuth' };
      } catch (err) {
        return { status: 'error', detail: err instanceof Error ? err.message : 'OAuth error' };
      }
    }
    return { status: 'online', detail: 'Connected · Google Calendar (iCal sync)' };
  },
  async execute(action, params, config) {
    const ics = String(config.calendarIcsUrl || '').trim();
    const hasOAuth = Boolean(config.clientId && config.clientSecret && config.refreshToken);

    try {
      if (action === 'upcoming_events') {
        const days = Math.max(1, Math.min(30, Number(params.days) || 7));
        if (hasOAuth) {
          const token = await getGoogleAccessToken(config);
          const timeMin = new Date().toISOString();
          const timeMax = new Date(Date.now() + days * 86400_000).toISOString();
          const res = await fetch(
            `https://www.googleapis.com/calendar/v3/calendars/primary/events?singleEvents=true&orderBy=startTime&timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}&maxResults=20`,
            { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(7000) }
          );
          if (!res.ok) throw new Error(`Google Calendar HTTP ${res.status}`);
          const json = (await res.json()) as { items?: Array<{ summary?: string; start?: { dateTime?: string; date?: string }; location?: string }> };
          const events = (json.items || []).map((e) => ({
            title: e.summary || 'Untitled',
            start: e.start?.dateTime || e.start?.date || '',
            location: e.location,
          }));
          return {
            ok: true,
            summary: `${events.length} upcoming Google Calendar event(s): ${events.slice(0, 4).map((e) => `${e.title} (${e.start.slice(0, 16)})`).join('; ') || 'none'}`,
            data: events,
          };
        }
        if (!ics) return { ok: false, summary: 'Configure a Google Calendar secret iCal URL or OAuth credentials first.' };
        const res = await fetch(ics, { signal: AbortSignal.timeout(8000) });
        if (!res.ok) throw new Error(`Calendar iCal HTTP ${res.status}`);
        const events = parseIcsEvents(await res.text(), days);
        return {
          ok: true,
          summary: `${events.length} upcoming Google Calendar event(s): ${events.slice(0, 4).map((e) => `${e.title} (${e.start.slice(0, 16)})`).join('; ') || 'none'}`,
          data: events,
        };
      }

      if (action === 'search_gmail') {
        const q = String(params.query || '').trim() || 'newer_than:7d';
        // The smart inbox reads up to 25 at once; a question from chat stays short
        const max = Math.min(25, Math.max(1, Number(params.max) || 6));
        const token = await getGoogleAccessToken(config);
        const listRes = await fetch(
          `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${encodeURIComponent(q)}&maxResults=${Math.max(8, max)}`,
          { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(7000) }
        );
        if (!listRes.ok) throw new Error(`Gmail HTTP ${listRes.status}`);
        const listJson = (await listRes.json()) as { messages?: Array<{ id: string }> };
        const ids = (listJson.messages || []).slice(0, max).map((m) => m.id);
        const details = await Promise.all(
          ids.map(async (id) => {
            const r = await fetch(
              `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
              { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(6000) }
            );
            if (!r.ok) return null;
            const d = (await r.json()) as { snippet?: string; payload?: { headers?: Array<{ name: string; value: string }> } };
            const hdr = (n: string) => d.payload?.headers?.find((h) => h.name.toLowerCase() === n.toLowerCase())?.value || '';
            return { id, from: hdr('From'), subject: hdr('Subject'), date: hdr('Date'), snippet: d.snippet || '' };
          })
        );
        const items = details.filter(Boolean);
        return {
          ok: true,
          summary: `Found ${items.length} Gmail thread(s) for “${q}”`,
          data: items,
        };
      }

      if (action === 'create_event') {
        const title = String(params.title || '').trim();
        // Local time ("2026-12-10 14:00") is read as this computer's time; a time with a zone is kept
        const startMs = parseClock(params.start, new Date());
        if (!title || startMs === null) return { ok: false, summary: 'A title and a start time ("YYYY-MM-DD HH:mm", local) are needed.' };
        const minutes = Number(params.durationMinutes) > 0 ? Number(params.durationMinutes) : 60;
        const endMs = params.end ? parseClock(params.end, new Date(startMs)) : startMs + minutes * 60_000;
        if (endMs === null || endMs <= startMs) return { ok: false, summary: 'The end time must be after the start.' };
        const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
        const token = await getGoogleAccessToken(config);
        const start = new Date(startMs).toISOString();
        const res = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            summary: title,
            location: params.location ? String(params.location) : undefined,
            start: { dateTime: start, timeZone },
            end: { dateTime: new Date(endMs).toISOString(), timeZone },
          }),
          signal: AbortSignal.timeout(7000),
        });
        if (!res.ok) throw new Error(`Create event HTTP ${res.status}`);
        return { ok: true, summary: `Created Google Calendar event “${title}” on ${new Date(startMs).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` };
      }

      return { ok: false, summary: `Unknown Google Workspace action: ${action}` };
    } catch (err) {
      return { ok: false, summary: 'Google Workspace request failed', error: err instanceof Error ? err.message : String(err) };
    }
  },
};
