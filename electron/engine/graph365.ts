/**
 * Microsoft 365 through Microsoft Graph: the calendar, To Do and Outlook mail of a work, school or
 * personal Microsoft account. For Windows PCs with the new Outlook (which has no COM to script) and
 * for anyone whose calendar lives in Microsoft 365. Sign-in is the device-code flow: Hollo shows a
 * code, you enter it at microsoft.com/devicelogin, and Hollo keeps the refresh token.
 * Pure (requests, bodies, parsing), so it is tested; connectors/builtin/microsoft365.ts sends them.
 */
import type { EventDraft, FoundEvent } from './calendarWrite';
import type { FoundTask, TaskDraft } from './tasksWrite';

export const GRAPH = 'https://graph.microsoft.com/v1.0';
export const GRAPH_SCOPES = 'offline_access User.Read Calendars.ReadWrite Tasks.ReadWrite Mail.Read';

export const authority = (tenant?: unknown) => `https://login.microsoftonline.com/${/^[A-Za-z0-9.-]{1,80}$/.test(String(tenant || '')) ? String(tenant) : 'common'}/oauth2/v2.0`;

export function deviceCodeBody(clientId: string): URLSearchParams {
  return new URLSearchParams({ client_id: clientId, scope: GRAPH_SCOPES });
}

export function deviceTokenBody(clientId: string, deviceCode: string): URLSearchParams {
  return new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:device_code', client_id: clientId, device_code: deviceCode });
}

export function refreshBody(clientId: string, refreshToken: string): URLSearchParams {
  return new URLSearchParams({ grant_type: 'refresh_token', client_id: clientId, refresh_token: refreshToken, scope: GRAPH_SCOPES });
}

/** One poll of the device-code sign-in: done, keep waiting (maybe slower), or stop with a reason */
export function readDevicePoll(status: number, body: Record<string, unknown>): { done: { accessToken: string; refreshToken: string; expiresIn: number } } | { wait: true; slower?: boolean } | { stop: string } {
  if (status === 200 && typeof body.access_token === 'string') {
    return { done: { accessToken: body.access_token, refreshToken: String(body.refresh_token || ''), expiresIn: Number(body.expires_in) || 3600 } };
  }
  const err = String(body.error || '');
  if (err === 'authorization_pending') return { wait: true };
  if (err === 'slow_down') return { wait: true, slower: true };
  if (err === 'authorization_declined') return { stop: 'The sign-in was declined.' };
  if (err === 'expired_token' || err === 'code_expired') return { stop: 'The code expired before it was entered. Ask to sign in again.' };
  return { stop: String(body.error_description || err || `Sign-in failed (HTTP ${status})`).split('\n')[0].slice(0, 200) };
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Graph's local date-time ("2026-12-10T14:00:00"), read with the time zone sent next to it */
export function localDateTime(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
}

export function eventBody(ev: EventDraft, timeZone: string): Record<string, unknown> {
  return {
    subject: ev.title,
    start: { dateTime: localDateTime(ev.start), timeZone },
    end: { dateTime: localDateTime(ev.end), timeZone },
    isAllDay: ev.allDay,
    ...(ev.location ? { location: { displayName: ev.location } } : {}),
    ...(ev.notes ? { body: { contentType: 'text', content: ev.notes } } : {}),
  };
}

export function moveBody(start: number, end: number, timeZone: string): Record<string, unknown> {
  return { start: { dateTime: localDateTime(start), timeZone }, end: { dateTime: localDateTime(end), timeZone } };
}

/** calendarView, asked with Prefer: outlook.timezone="UTC" */
export function calendarViewPath(from: number, to: number): string {
  const q = new URLSearchParams({
    startDateTime: new Date(from).toISOString(),
    endDateTime: new Date(to).toISOString(),
    $select: 'id,subject,start,end,isAllDay,location,type',
    $orderby: 'start/dateTime',
    $top: '200',
  });
  return `/me/calendarView?${q.toString()}`;
}

interface GraphEvent { id?: string; subject?: string; start?: { dateTime?: string }; end?: { dateTime?: string }; isAllDay?: boolean; type?: string; location?: { displayName?: string } }

const utc = (s: string | undefined) => (s ? new Date(/Z|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`).toISOString() : '');

export function parseEvents(body: { value?: GraphEvent[] }): Array<FoundEvent & { location?: string }> {
  return (body.value || []).filter((e) => e.id && e.start?.dateTime).map((e) => ({
    id: String(e.id),
    calendar: 'Microsoft 365',
    title: String(e.subject || '(no title)'),
    start: utc(e.start?.dateTime),
    end: utc(e.end?.dateTime || e.start?.dateTime),
    allDay: Boolean(e.isAllDay),
    // An occurrence of a series (or the series itself) is changed in Outlook, not from here
    recurring: e.type === 'occurrence' || e.type === 'seriesMaster' || e.type === 'exception',
    location: e.location?.displayName || undefined,
  }));
}

export function taskBody(t: TaskDraft, timeZone: string): Record<string, unknown> {
  const due = t.due !== undefined ? new Date(t.due) : null;
  return {
    title: t.title,
    ...(t.notes ? { body: { contentType: 'text', content: t.notes } } : {}),
    ...(t.priority ? { importance: t.priority === 'medium' ? 'normal' : t.priority } : {}),
    ...(due ? { dueDateTime: { dateTime: `${due.getFullYear()}-${pad(due.getMonth() + 1)}-${pad(due.getDate())}T00:00:00`, timeZone } } : {}),
    ...(due && t.dueHasTime ? { isReminderOn: true, reminderDateTime: { dateTime: localDateTime(t.due!), timeZone } } : {}),
  };
}

interface GraphTask { id?: string; title?: string; status?: string; dueDateTime?: { dateTime?: string } }

export function parseTasks(body: { value?: GraphTask[] }, list: string): FoundTask[] {
  return (body.value || []).filter((t) => t.id && t.status !== 'completed').map((t) => ({ id: String(t.id), list, title: String(t.title || ''), due: t.dueDateTime?.dateTime ? utc(t.dueDateTime.dateTime) : '' }));
}

interface GraphMail { from?: { emailAddress?: { name?: string; address?: string } }; subject?: string; receivedDateTime?: string; isRead?: boolean; bodyPreview?: string }

export function mailPath(count: number, unreadOnly: boolean): string {
  const q = new URLSearchParams({ $top: String(Math.max(1, Math.min(20, count))), $select: 'from,subject,receivedDateTime,isRead,bodyPreview', $orderby: 'receivedDateTime desc' });
  if (unreadOnly) q.set('$filter', 'isRead eq false');
  return `/me/mailFolders/inbox/messages?${q.toString()}`;
}

export function parseMail(body: { value?: GraphMail[] }): Array<{ from: string; subject: string; date: string; unread: boolean; preview: string }> {
  return (body.value || []).map((m) => ({
    from: m.from?.emailAddress?.name || m.from?.emailAddress?.address || '',
    subject: String(m.subject || ''),
    date: m.receivedDateTime || '',
    unread: m.isRead === false,
    preview: String(m.bodyPreview || '').slice(0, 400),
  }));
}

/** A Graph error, in words */
export function graphError(status: number, body: unknown): string {
  const e = (body as { error?: { code?: string; message?: string } })?.error;
  if (status === 401) return 'Microsoft 365 sign-in has expired. Ask me to sign in to Microsoft again.';
  if (status === 403) return 'Microsoft 365 refused: the account did not allow this (check the app registration\'s permissions).';
  if (status === 404) return 'Microsoft 365 could not find that item any more.';
  return `Microsoft 365: ${e?.message || e?.code || `HTTP ${status}`}`.slice(0, 240);
}
