import { createHash, randomBytes } from 'crypto';
import http from 'http';
import { shell } from 'electron';
import { parseClock } from '../../engine/reminders';
import { getStore } from '../../store';
import { HolloConnector } from '../types';

const ID = 'google_workspace';
export const GOOGLE_REDIRECT = 'http://127.0.0.1:43822/callback';
const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/calendar',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
];

let waitingOAuth: http.Server | null = null;
const cfg = () => getStore().getState().connectorConfigs[ID] || {};
function saveConfig(patch: Record<string, unknown>): void {
  getStore().updateState((d) => {
    d.connectorConfigs[ID] = { ...(d.connectorConfigs[ID] || {}), ...patch };
  });
}

function googlePkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(48).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

function startGoogleSignIn(clientId: string, clientSecret: string): Promise<string> {
  waitingOAuth?.close();
  const { verifier, challenge } = googlePkce();
  const state = randomBytes(12).toString('hex');
  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      const url = new URL(req.url || '/', GOOGLE_REDIRECT);
      if (url.pathname !== '/callback') {
        res.writeHead(404).end();
        return;
      }
      const done = (text: string) => {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html><meta charset="utf-8"><body style="font:16px system-ui;padding:48px;text-align:center">${text}</body>`);
        server.close();
        if (waitingOAuth === server) waitingOAuth = null;
      };
      if (url.searchParams.get('state') !== state) return done('This sign-in link is out of date. Start again from Hollo.');
      const code = url.searchParams.get('code');
      if (!code) return done(`Google said: ${url.searchParams.get('error') || 'no code'}. You can close this tab.`);
      try {
        const body: Record<string, string> = {
          code,
          client_id: clientId,
          redirect_uri: GOOGLE_REDIRECT,
          grant_type: 'authorization_code',
          code_verifier: verifier,
        };
        if (clientSecret) body.client_secret = clientSecret;
        const tokRes = await fetch('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams(body),
          signal: AbortSignal.timeout(10000),
        });
        const tokJson = (await tokRes.json().catch(() => ({}))) as { refresh_token?: string; access_token?: string; error_description?: string; error?: string };
        if (!tokRes.ok || !tokJson.access_token) throw new Error(tokJson.error_description || tokJson.error || `HTTP ${tokRes.status}`);
        if (tokJson.refresh_token) {
          saveConfig({ refreshToken: tokJson.refresh_token, signedInAt: Date.now() });
        } else {
          saveConfig({ signedInAt: Date.now() });
        }
        getStore().updateState((d) => {
          d.connectorEnabled[ID] = true;
        });
        done('Google Calendar & Gmail are connected to Hollo. You can close this tab.');
      } catch (err) {
        done(`Google sign-in failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    });
    server.once('error', (err) => {
      reject(new Error(`Could not open local sign-in callback port 43822: ${err.message}`));
    });
    server.listen(43822, '127.0.0.1', () => {
      setTimeout(() => server.close(), 10 * 60_000).unref?.();
      waitingOAuth = server;
      const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      u.search = new URLSearchParams({
        client_id: clientId,
        redirect_uri: GOOGLE_REDIRECT,
        response_type: 'code',
        scope: GOOGLE_SCOPES.join(' '),
        access_type: 'offline',
        prompt: 'consent',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        state,
      }).toString();
      resolve(u.href);
    });
  });
}

function decodeGmailBody(payload?: { mimeType?: string; body?: { data?: string }; parts?: unknown[] }): string {
  if (!payload) return '';
  const decode = (b64: string) => Buffer.from(b64.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  if (payload.mimeType === 'text/plain' && payload.body?.data) return decode(payload.body.data).trim();
  const parts = (payload.parts || []) as Array<{ mimeType?: string; body?: { data?: string }; parts?: unknown[] }>;
  for (const p of parts) {
    if (p.mimeType === 'text/plain' && p.body?.data) return decode(p.body.data).trim();
  }
  for (const p of parts) {
    const nested = decodeGmailBody(p);
    if (nested) return nested;
  }
  if (payload.mimeType === 'text/html' && payload.body?.data) {
    return decode(payload.body.data).replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }
  return '';
}

interface CalendarEvent {
  title: string;
  start: string;
  end?: string;
  location?: string;
  allDay?: boolean;
  id?: string;
}

/** Events between two moments from the primary Google Calendar (OAuth) or its secret iCal link, for the Hollo Calendar screen */
export async function googleEventsBetween(config: Record<string, unknown>, from: number, to: number): Promise<CalendarEvent[] | null> {
  const ics = String(config.calendarIcsUrl || '').trim();
  if (config.clientId && config.refreshToken) {
    const token = await getGoogleAccessToken(config);
    const res = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events?singleEvents=true&orderBy=startTime&timeMin=${encodeURIComponent(new Date(from).toISOString())}&timeMax=${encodeURIComponent(new Date(to).toISOString())}&maxResults=250`,
      { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10000) }
    );
    if (!res.ok) throw new Error(`Google Calendar HTTP ${res.status}`);
    const json = (await res.json()) as { items?: Array<{ id?: string; summary?: string; start?: { dateTime?: string; date?: string }; end?: { dateTime?: string; date?: string }; location?: string }> };
    return (json.items || []).filter((e) => e.start?.dateTime || e.start?.date).map((e) => {
      const allDay = !e.start?.dateTime;
      const at = (v?: { dateTime?: string; date?: string }) => (v?.dateTime ? new Date(v.dateTime).toISOString() : v?.date ? new Date(`${v.date}T00:00:00`).toISOString() : undefined);
      return { id: e.id, title: e.summary || 'Untitled', start: at(e.start)!, end: at(e.end), location: e.location, ...(allDay ? { allDay } : {}) };
    });
  }
  if (!ics) return null;
  const res = await fetch(ics, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`Calendar iCal HTTP ${res.status}`);
  return parseIcsBetween(await res.text(), from, to);
}

/** Parse basic VEVENT blocks from a Google Calendar private iCal (.ics) URL — zero OAuth setup required. */
function parseIcsEvents(ics: string, daysAhead = 7): CalendarEvent[] {
  return parseIcsBetween(ics, Date.now() - 3600_000, Date.now() + daysAhead * 86400_000).slice(0, 20);
}

/** VEVENT blocks between two moments, expanding basic DAILY/WEEKLY/MONTHLY/YEARLY RRULE recurrences. */
function parseIcsBetween(ics: string, from: number, limit: number): CalendarEvent[] {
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
    const rrule = block.match(/^RRULE:(.+)$/m)?.[1]?.trim();
    if (!summary || !dtStart) continue;
    const startDate = parseIcsDate(dtStart);
    if (!startDate || Number.isNaN(startDate.getTime())) continue;
    const endDate = dtEnd ? parseIcsDate(dtEnd) : null;
    const durationMs = endDate && !Number.isNaN(endDate.getTime()) ? Math.max(0, endDate.getTime() - startDate.getTime()) : 0;
    const allDay = /^\d{8}$/.test(dtStart.replace(/^.*:/, ''));
    const cleanTitle = summary.replace(/\\,/g, ',').replace(/\\n/g, ' ');
    const cleanLoc = location?.replace(/\\,/g, ',');

    const pushOccurrence = (d: Date) => {
      const ts = d.getTime();
      if (ts >= from && ts <= limit) {
        out.push({
          title: cleanTitle,
          start: d.toISOString(),
          end: durationMs ? new Date(ts + durationMs).toISOString() : undefined,
          location: cleanLoc,
          ...(allDay ? { allDay: true } : {}),
        });
      }
    };

    if (!rrule) {
      pushOccurrence(startDate);
      continue;
    }
    const freq = rrule.match(/FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)/)?.[1];
    const interval = Math.max(1, Number(rrule.match(/INTERVAL=(\d+)/)?.[1] || 1));
    const count = Number(rrule.match(/COUNT=(\d+)/)?.[1] || 0);
    const untilRaw = rrule.match(/UNTIL=([^;]+)/)?.[1];
    const untilMs = untilRaw ? parseIcsDate(untilRaw)?.getTime() ?? limit : limit;
    const hardStop = Math.min(limit, untilMs);
    if (!freq) {
      pushOccurrence(startDate);
      continue;
    }
    const cur = new Date(startDate.getTime());
    let seen = 0;
    const maxSteps = count ? Math.min(count, 400) : 400;
    while (cur.getTime() <= hardStop && seen < maxSteps) {
      pushOccurrence(cur);
      seen += 1;
      if (freq === 'DAILY') cur.setDate(cur.getDate() + interval);
      else if (freq === 'WEEKLY') cur.setDate(cur.getDate() + 7 * interval);
      else if (freq === 'MONTHLY') cur.setMonth(cur.getMonth() + interval);
      else if (freq === 'YEARLY') cur.setFullYear(cur.getFullYear() + interval);
    }
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}

async function getGoogleAccessToken(config: Record<string, unknown>): Promise<string> {
  const clientId = String(config.clientId || '').trim();
  const clientSecret = String(config.clientSecret || '').trim();
  const refreshToken = String(config.refreshToken || '').trim();
  if (!clientId || !refreshToken) {
    throw new Error('Sign in with Google first (Connections → Google Calendar & Gmail → Sign in with Google).');
  }
  const params: Record<string, string> = {
    client_id: clientId,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  };
  if (clientSecret) params.client_secret = clientSecret;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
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
    { key: 'clientId', label: 'Google OAuth Client ID (for 1-click Gmail & Calendar sign-in)', type: 'text', placeholder: 'Google Cloud → Credentials → Desktop OAuth Client ID' },
    { key: 'clientSecret', label: 'Google OAuth Client Secret (from Desktop OAuth client)', type: 'password', placeholder: 'Optional if public PKCE client' },
  ],
  actions: [
    { name: 'sign_in', permission: 'write', description: 'Sign in with Google in your browser (Calendar + Gmail read/send)' },
    { name: 'sign_out', permission: 'write', description: 'Sign out of Google OAuth on this computer' },
    { name: 'upcoming_events', permission: 'read', description: 'List upcoming Google Calendar events for the next 7 days', paramsSchema: { days: 'number?' } },
    { name: 'search_gmail', permission: 'read', description: 'Search Gmail messages (e.g. flight confirmations, receipts, threads)', paramsSchema: { query: 'string', max: 'number?' } },
    { name: 'read_gmail', permission: 'read', description: 'Read the full text of a Gmail message by id (from search_gmail)', paramsSchema: { id: 'string' } },
    { name: 'send_gmail', permission: 'send', description: 'Send an email from your Gmail account (requires OAuth; always asks first)', paramsSchema: { to: 'string', subject: 'string', body: 'string' } },
    { name: 'create_event', permission: 'send', description: 'Create a new Google Calendar event (requires OAuth; a date alone = all day)', paramsSchema: { title: 'string', start: 'string (local "YYYY-MM-DD HH:mm")', end: 'string?', durationMinutes: 'number?', allDay: 'boolean?', location: 'string?', notes: 'string?' } },
    { name: 'update_event', permission: 'send', description: 'Change a Google Calendar event by its id (used for copies of Hollo events)', paramsSchema: { id: 'string', title: 'string', start: 'string', end: 'string?', durationMinutes: 'number?', allDay: 'boolean?', location: 'string?', notes: 'string?' } },
    { name: 'delete_event', permission: 'destructive', description: 'Delete a Google Calendar event by its id (used for copies of Hollo events)', paramsSchema: { id: 'string' } },
  ],
  promptInstructions: (config) => {
    const lines = ['- connector="google_workspace", action="upcoming_events", params={"days":7} — Check upcoming Google Calendar events (returns event ids too).'];
    if (config.refreshToken) {
      lines.push(
        '- connector="google_workspace", action="search_gmail", params={"query":"flight OR confirmation"} — Search the user’s Gmail.',
        '- connector="google_workspace", action="read_gmail", params={"id":"message id from search_gmail"} — Read the full body of a Gmail message.',
        '- connector="google_workspace", action="send_gmail", params={"to":"name@example.com","subject":"...","body":"..."} — Send an email from the user’s Gmail (always asks first).',
        '- connector="google_workspace", action="create_event", params={"title":"...","start":"YYYY-MM-DD HH:mm","durationMinutes":60} — Create an event straight in Google Calendar, only when the user names Google ("start" is LOCAL time; no Z, no UTC). Otherwise use calendar.add_event.'
      );
    }
    return lines;
  },
  async healthCheck(config) {
    const ics = String(config.calendarIcsUrl || '').trim();
    const hasOAuth = Boolean(config.clientId && config.refreshToken);
    if (!ics && !hasOAuth) {
      if (config.clientId) return { status: 'configured', detail: 'Client ID saved · click Sign in with Google' };
      return { status: 'disconnected', detail: 'Add a Calendar secret iCal URL or sign in with Google' };
    }
    if (hasOAuth) {
      try {
        await getGoogleAccessToken(config);
        return { status: 'online', detail: 'Signed in · Google Calendar + Gmail' };
      } catch (err) {
        return { status: 'error', detail: err instanceof Error ? err.message : 'OAuth error' };
      }
    }
    return { status: 'online', detail: 'Connected · Google Calendar (iCal read-only — Gmail needs Sign in)' };
  },
  async execute(action, params, config) {
    const ics = String(config.calendarIcsUrl || '').trim();
    const hasOAuth = Boolean(config.clientId && config.refreshToken);

    try {
      if (action === 'sign_in') {
        const clientId = String(config.clientId || cfg().clientId || '').trim();
        const clientSecret = String(config.clientSecret || cfg().clientSecret || '').trim();
        if (!clientId) return { ok: false, summary: 'Paste your Google OAuth Client ID first and save, then click Sign in with Google.' };
        const authUrl = await startGoogleSignIn(clientId, clientSecret);
        await shell.openExternal(authUrl);
        return { ok: true, summary: 'Opened Google sign-in in your browser. Allow access there; Hollo finishes connecting Calendar and Gmail automatically.' };
      }
      if (action === 'sign_out') {
        saveConfig({ refreshToken: '', signedInAt: undefined });
        return { ok: true, summary: 'Signed out of Google OAuth on this computer.' };
      }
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
          const json = (await res.json()) as { items?: Array<{ id?: string; summary?: string; start?: { dateTime?: string; date?: string }; location?: string }> };
          const events = (json.items || []).map((e) => ({
            id: e.id,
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
        if (!ics) return { ok: false, summary: 'Configure a Google Calendar secret iCal URL or sign in with Google first.' };
        const res = await fetch(ics, { signal: AbortSignal.timeout(8000) });
        if (!res.ok) throw new Error(`Calendar iCal HTTP ${res.status}`);
        const events = parseIcsEvents(await res.text(), days);
        return {
          ok: true,
          summary: `${events.length} upcoming Google Calendar event(s): ${events.slice(0, 4).map((e) => `${e.title} (${e.start.slice(0, 16)})`).join('; ') || 'none'}`,
          data: events,
        };
      }

      if (action === 'read_gmail') {
        const id = String(params.id || '').trim();
        if (!/^[A-Za-z0-9_-]{4,128}$/.test(id)) return { ok: false, summary: 'A valid Gmail message id (from search_gmail) is required.' };
        const token = await getGoogleAccessToken(config);
        const r = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=full`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(8000),
        });
        if (!r.ok) throw new Error(`Gmail read HTTP ${r.status}`);
        const d = (await r.json()) as { snippet?: string; payload?: { mimeType?: string; headers?: Array<{ name: string; value: string }>; body?: { data?: string }; parts?: unknown[] } };
        const hdr = (n: string) => d.payload?.headers?.find((h) => h.name.toLowerCase() === n.toLowerCase())?.value || '';
        const body = (decodeGmailBody(d.payload) || d.snippet || '').slice(0, 6000);
        return {
          ok: true,
          summary: `Gmail from ${hdr('From')}: ${hdr('Subject')}\n${body.slice(0, 400)}`,
          data: { id, from: hdr('From'), subject: hdr('Subject'), date: hdr('Date'), body },
        };
      }

      if (action === 'send_gmail') {
        const to = String(params.to || '').trim();
        const subject = String(params.subject || '').trim();
        const body = String(params.body || params.text || '').trim();
        if (!to || !body) return { ok: false, summary: 'Recipient (to) and message body are required.' };
        const token = await getGoogleAccessToken(config);
        const encodedSubject = /[^\x20-\x7E]/.test(subject) ? `=?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=` : subject;
        const mime = [
          `To: ${to}`,
          `Subject: ${encodedSubject || '(No subject)'}`,
          'MIME-Version: 1.0',
          'Content-Type: text/plain; charset=UTF-8',
          '',
          body,
        ].join('\r\n');
        const raw = Buffer.from(mime, 'utf8').toString('base64url');
        const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ raw }),
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) throw new Error(`Gmail send HTTP ${res.status}`);
        const sent = (await res.json().catch(() => ({}))) as { id?: string };
        return { ok: true, summary: `Sent Gmail to ${to}: “${subject || '(No subject)'}”`, data: { id: sent.id } };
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

      if (action === 'create_event' || action === 'update_event') {
        const title = String(params.title || '').trim();
        const id = String(params.id || '').trim();
        if (action === 'update_event' && !/^[A-Za-z0-9_-]{1,1024}$/.test(id)) return { ok: false, summary: 'Which Google event? Its id is needed.' };
        const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
        // A date alone ("2026-12-10") is an all-day event
        const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(String(params.start || '').trim());
        const allDay = Boolean(params.allDay) || dateOnly;
        let start: Record<string, string>, end: Record<string, string>, startMs: number;
        if (allDay) {
          const day = String(params.start || '').trim().slice(0, 10);
          if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return { ok: false, summary: 'A title and a day ("YYYY-MM-DD") are needed.' };
          const last = /^\d{4}-\d{2}-\d{2}/.test(String(params.end || '')) ? String(params.end).slice(0, 10) : day;
          const after = new Date(`${last}T12:00:00`); after.setDate(after.getDate() + 1);
          const pad = (n: number) => String(n).padStart(2, '0');
          start = { date: day };
          end = { date: `${after.getFullYear()}-${pad(after.getMonth() + 1)}-${pad(after.getDate())}` };
          startMs = new Date(`${day}T00:00:00`).getTime();
        } else {
          // Local time ("2026-12-10 14:00") is read as this computer's time; a time with a zone is kept
          const s0 = parseClock(params.start, new Date());
          if (!title || s0 === null) return { ok: false, summary: 'A title and a start time ("YYYY-MM-DD HH:mm", local) are needed.' };
          const minutes = Number(params.durationMinutes) > 0 ? Number(params.durationMinutes) : 60;
          const endMs = params.end ? parseClock(params.end, new Date(s0)) : s0 + minutes * 60_000;
          if (endMs === null || endMs <= s0) return { ok: false, summary: 'The end time must be after the start.' };
          start = { dateTime: new Date(s0).toISOString(), timeZone };
          end = { dateTime: new Date(endMs).toISOString(), timeZone };
          startMs = s0;
        }
        const token = await getGoogleAccessToken(config);
        const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events${action === 'update_event' ? `/${id}` : ''}`, {
          method: action === 'update_event' ? 'PATCH' : 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            summary: title,
            location: params.location ? String(params.location) : undefined,
            description: params.notes ? String(params.notes).slice(0, 4000) : undefined,
            start,
            end,
          }),
          signal: AbortSignal.timeout(7000),
        });
        if (!res.ok) throw new Error(`${action === 'update_event' ? 'Update' : 'Create'} event HTTP ${res.status}`);
        const made = (await res.json().catch(() => ({}))) as { id?: string };
        const when = new Date(startMs).toLocaleString('en-GB', allDay ? { weekday: 'short', day: 'numeric', month: 'short' } : { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        return { ok: true, summary: `${action === 'update_event' ? 'Updated' : 'Created'} Google Calendar event “${title}” on ${when}`, data: { id: made.id || id } };
      }

      if (action === 'delete_event') {
        const id = String(params.id || '').trim();
        if (!/^[A-Za-z0-9_-]{1,1024}$/.test(id)) return { ok: false, summary: 'Which Google event? Its id is needed.' };
        const token = await getGoogleAccessToken(config);
        const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${id}`, {
          method: 'DELETE', headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(7000),
        });
        // Already gone counts as done
        if (!res.ok && res.status !== 404 && res.status !== 410) throw new Error(`Delete event HTTP ${res.status}`);
        return { ok: true, summary: 'Removed the event from Google Calendar' };
      }

      return { ok: false, summary: `Unknown Google Workspace action: ${action}` };
    } catch (err) {
      return { ok: false, summary: 'Google Workspace request failed', error: err instanceof Error ? err.message : String(err) };
    }
  },
};
