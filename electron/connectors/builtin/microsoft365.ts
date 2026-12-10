import { ConnectorActionResult, HolloConnector } from '../types';
import { getStore } from '../../store';
import { deliver } from '../../engine/deliver';
import { dayWindow, formatEvents } from '../../engine/appleData';
import { eventWhen, pickEvent, readEventParams, readMove, searchWindow } from '../../engine/calendarWrite';
import { dueText, pickTask, readTaskParams } from '../../engine/tasksWrite';
import {
  authority, calendarViewPath, deviceCodeBody, deviceTokenBody, eventBody, GRAPH, graphError, mailPath, moveBody, parseEvents, parseMail, parseTasks,
  readDevicePoll, refreshBody, taskBody,
} from '../../engine/graph365';

/**
 * Microsoft 365 (Microsoft Graph): calendar, To Do and Outlook mail, for Windows PCs with the new
 * Outlook and anyone whose calendar is in Microsoft 365. You register a small app once (docs/
 * MICROSOFT365.md) and paste its Client ID; then "sign in to Microsoft" in chat shows a code.
 */
const ID = 'microsoft365';
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const he = (s: string) => /[֐-׿]/.test(s);

let access: { token: string; until: number } | null = null;
let signIn: { code: string; until: number } | null = null;

const cfg = () => getStore().getState().connectorConfigs[ID] || {};

function saveConfig(patch: Record<string, unknown>): void {
  getStore().updateState((d) => {
    d.connectorConfigs[ID] = { ...(d.connectorConfigs[ID] || {}), ...patch };
  });
}

async function postForm(url: string, body: URLSearchParams): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body, signal: AbortSignal.timeout(15000) });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}

async function token(): Promise<string> {
  if (access && access.until > Date.now() + 60_000) return access.token;
  const c = cfg();
  const clientId = String(c.clientId || '').trim();
  const refresh = String(c.refreshToken || '').trim();
  if (!clientId) throw new Error('Add the Client ID of your Microsoft app first (Connections → Microsoft 365).');
  if (!refresh) throw new Error('Not signed in to Microsoft yet. Ask me to "sign in to Microsoft 365".');
  const r = await postForm(`${authority(c.tenant)}/token`, refreshBody(clientId, refresh));
  if (r.status !== 200 || typeof r.body.access_token !== 'string') {
    access = null;
    throw new Error(`Microsoft sign-in has expired (${String(r.body.error || r.status)}). Ask me to sign in to Microsoft 365 again.`);
  }
  access = { token: r.body.access_token, until: Date.now() + (Number(r.body.expires_in) || 3600) * 1000 };
  // Microsoft hands out a new refresh token now and then: keep the newest
  if (typeof r.body.refresh_token === 'string' && r.body.refresh_token !== refresh) saveConfig({ refreshToken: r.body.refresh_token });
  return access.token;
}

async function graph<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${GRAPH}${path}`, {
    method,
    headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json', Prefer: 'outlook.timezone="UTC"' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  const data = res.status === 204 ? {} : await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(graphError(res.status, data));
  return data as T;
}

/** The device-code sign-in: returns the code to show; finishes in the background */
async function startSignIn(): Promise<ConnectorActionResult> {
  const c = cfg();
  const clientId = String(c.clientId || '').trim();
  if (!clientId) return { ok: false, summary: 'First paste the Client ID of your Microsoft app in Connections → Microsoft 365 (docs/MICROSOFT365.md shows how to make one in five minutes).' };
  if (signIn && signIn.until > Date.now()) return { ok: true, summary: `A sign-in is already waiting: go to https://microsoft.com/devicelogin and enter ${signIn.code}.` };
  const start = await postForm(`${authority(c.tenant)}/devicecode`, deviceCodeBody(clientId));
  const code = String(start.body.user_code || '');
  const device = String(start.body.device_code || '');
  if (start.status !== 200 || !code || !device) return { ok: false, summary: `Microsoft didn't start the sign-in: ${String(start.body.error_description || start.body.error || start.status).split('\n')[0].slice(0, 200)}` };
  const url = String(start.body.verification_uri || 'https://microsoft.com/devicelogin');
  const until = Date.now() + (Number(start.body.expires_in) || 900) * 1000;
  signIn = { code, until };
  let every = Math.max(5, Number(start.body.interval) || 5) * 1000;
  const poll = async () => {
    if (!signIn || signIn.code !== code || Date.now() > until) {
      if (signIn?.code === code) signIn = null;
      return;
    }
    const r = await postForm(`${authority(c.tenant)}/token`, deviceTokenBody(clientId, device)).catch(() => ({ status: 0, body: { error: 'authorization_pending' } as Record<string, unknown> }));
    const step = readDevicePoll(r.status, r.body);
    if ('done' in step) {
      signIn = null;
      access = { token: step.done.accessToken, until: Date.now() + step.done.expiresIn * 1000 };
      saveConfig({ refreshToken: step.done.refreshToken, signedInAt: Date.now() });
      getStore().updateState((d) => {
        d.connectorEnabled[ID] = true;
      });
      deliver({ kind: 'plugin', title: 'Microsoft 365', body: 'Signed in. Your calendar, To Do and mail are connected.', telegram: null, open: 'connections' });
      return;
    }
    if ('stop' in step) {
      signIn = null;
      deliver({ kind: 'plugin', title: 'Microsoft 365', body: step.stop, telegram: null, open: 'connections' });
      return;
    }
    if (step.slower) every += 5000;
    setTimeout(() => void poll(), every);
  };
  setTimeout(() => void poll(), every);
  return { ok: true, summary: `To connect Microsoft 365, open ${url} and enter the code ${code}. I'll let you know when it's done.`, data: { url, code } };
}

async function defaultTaskList(): Promise<{ id: string; name: string }> {
  const lists = await graph<{ value?: Array<{ id: string; displayName?: string; wellknownListName?: string }> }>('GET', '/me/todo/lists');
  const l = (lists.value || []).find((x) => x.wellknownListName === 'defaultList') || (lists.value || [])[0];
  if (!l) throw new Error('No To Do list in this Microsoft account.');
  return { id: l.id, name: l.displayName || 'Tasks' };
}

async function findEvent(params: Record<string, unknown>) {
  const query = String(params.event ?? params.title ?? '').trim().slice(0, 120);
  if (!query) return { error: 'Which event? Give words from its title.' } as const;
  const now = new Date();
  const win = searchWindow(params, now);
  const picked = pickEvent(parseEvents(await graph('GET', calendarViewPath(win.from, win.to))), query, now.getTime());
  if ('error' in picked) return { error: picked.error } as const;
  if (picked.event.recurring) return { error: he(query) ? `"${picked.event.title}" הוא אירוע חוזר. כדי לא לשנות את כל הסדרה, שנה אותו ב-Outlook.` : `"${picked.event.title}" repeats. So the whole series isn't changed by mistake, change it in Outlook.` } as const;
  return { event: picked.event } as const;
}

/** Events between two moments, for the Hollo Calendar screen (null when not signed in) */
export async function m365EventsBetween(from: number, to: number): Promise<Array<{ id: string; title: string; start: string; end: string; allDay: boolean; location?: string }> | null> {
  if (!String(cfg().refreshToken || '').trim() || !String(cfg().clientId || '').trim()) return null;
  return parseEvents(await graph('GET', calendarViewPath(from, to))).map((e) => ({ id: e.id, title: e.title, start: new Date(e.start).toISOString(), end: new Date(e.end).toISOString(), allDay: e.allDay, ...(e.location ? { location: e.location } : {}) }));
}

async function run(action: string, params: Record<string, unknown>): Promise<ConnectorActionResult> {
  switch (action) {
    case 'sign_in':
      return startSignIn();
    case 'sign_out':
      access = null;
      signIn = null;
      saveConfig({ refreshToken: '', signedInAt: undefined });
      return { ok: true, summary: 'Signed out of Microsoft 365 on this computer.' };
    case 'calendar_events': {
      const win = dayWindow(params);
      const events = parseEvents(await graph('GET', calendarViewPath(win.from.getTime(), win.to.getTime())));
      return { ok: true, summary: events.length ? `${events.length} event${events.length === 1 ? '' : 's'} in Microsoft 365 ${win.label}` : `Nothing in Microsoft 365 ${win.label}`, data: { window: win.label, events: formatEvents(events) || 'none' } };
    }
    case 'add_event': {
      const ev = readEventParams(params, new Date());
      if ('error' in ev) return { ok: false, summary: ev.error };
      const made = await graph<{ id?: string }>('POST', '/me/events', eventBody(ev, zone()));
      const when = eventWhen(ev.start, ev.allDay, he(ev.title));
      return { ok: true, summary: he(ev.title) ? `"${ev.title}" נוסף ליומן Microsoft 365: ${when}` : `Added "${ev.title}" to your Microsoft 365 calendar: ${when}`, data: { id: made.id } };
    }
    case 'move_event': {
      const f = await findEvent(params);
      if ('error' in f) return { ok: false, summary: f.error ?? '' };
      const to = readMove(params, f.event, new Date());
      if ('error' in to) return { ok: false, summary: to.error };
      await graph('PATCH', `/me/events/${encodeURIComponent(f.event.id)}`, moveBody(to.start, to.end, zone()));
      const when = eventWhen(to.start, f.event.allDay, he(f.event.title));
      return { ok: true, summary: he(f.event.title) ? `"${f.event.title}" הוזז ל-${when}` : `Moved "${f.event.title}" to ${when}` };
    }
    case 'cancel_event': {
      const f = await findEvent(params);
      if ('error' in f) return { ok: false, summary: f.error ?? '' };
      await graph('DELETE', `/me/events/${encodeURIComponent(f.event.id)}`);
      const when = eventWhen(new Date(f.event.start).getTime(), f.event.allDay, he(f.event.title));
      return { ok: true, summary: he(f.event.title) ? `"${f.event.title}" (${when}) נמחק מ-Microsoft 365` : `Deleted "${f.event.title}" (${when}) from Microsoft 365` };
    }
    case 'list_tasks': {
      const list = await defaultTaskList();
      const tasks = parseTasks(await graph('GET', `/me/todo/lists/${encodeURIComponent(list.id)}/tasks?$top=100`), list.name);
      tasks.sort((a, b) => (a.due || '9').localeCompare(b.due || '9'));
      return { ok: true, summary: tasks.length ? `${tasks.length} open task${tasks.length === 1 ? '' : 's'} in To Do` : 'No open tasks in To Do', data: tasks.map(({ title, due, list: l }) => ({ list: l, title, due })) };
    }
    case 'add_task': {
      const t = readTaskParams(params, new Date());
      if ('error' in t) return { ok: false, summary: t.error };
      const list = await defaultTaskList();
      await graph('POST', `/me/todo/lists/${encodeURIComponent(list.id)}/tasks`, taskBody(t, zone()));
      const due = t.due !== undefined ? dueText(t, he(t.title)) : '';
      return { ok: true, summary: he(t.title) ? `"${t.title}" נוסף ל-To Do${due ? `, עד ${due}` : ''}` : `Added "${t.title}" to To Do${due ? `, due ${due}` : ''}` };
    }
    case 'complete_task': {
      const query = String(params.title ?? params.task ?? '').trim().slice(0, 120);
      if (!query) return { ok: false, summary: 'Which task? Give words from it.' };
      const list = await defaultTaskList();
      const picked = pickTask(parseTasks(await graph('GET', `/me/todo/lists/${encodeURIComponent(list.id)}/tasks?$top=100`), list.name), query);
      if ('error' in picked) return { ok: false, summary: picked.error };
      await graph('PATCH', `/me/todo/lists/${encodeURIComponent(list.id)}/tasks/${encodeURIComponent(picked.task.id)}`, { status: 'completed' });
      return { ok: true, summary: he(query) ? `"${picked.task.title}" סומן כבוצע` : `Marked "${picked.task.title}" done` };
    }
    case 'read_mail': {
      const count = Math.round(Number(params.count) || 8);
      const mail = parseMail(await graph('GET', mailPath(count, params.unreadOnly === true || params.unreadOnly === 'true')));
      return { ok: true, summary: mail.length ? `${mail.length} message${mail.length === 1 ? '' : 's'} in the inbox` : 'The inbox is empty', data: mail };
    }
    case 'send_mail': {
      const to = String(params.to || '').trim();
      const subject = String(params.subject || '').trim();
      const body = String(params.body || params.text || '').trim();
      if (!to || !body) return { ok: false, summary: 'Recipient (to) and message body are required.' };
      const recipients = to.split(/[,;]/).map((s) => s.trim()).filter(Boolean).map((address) => ({ emailAddress: { address } }));
      await graph('POST', '/me/sendMail', {
        message: {
          subject: subject || '(No subject)',
          body: { contentType: 'Text', content: body },
          toRecipients: recipients,
        },
        saveToSentItems: true,
      });
      return { ok: true, summary: `Sent Outlook email to ${to}: “${subject || '(No subject)'}”` };
    }
    default:
      return { ok: false, summary: `Unknown Microsoft 365 action: ${action}` };
  }
}

export const microsoft365Connector: HolloConnector = {
  id: ID,
  name: 'Microsoft 365',
  category: 'productivity',
  description: 'Your Microsoft 365 calendar, To Do and Outlook mail (work, school or personal account), through Microsoft Graph. Works with the new Outlook on Windows.',
  configSchema: [
    { key: 'clientId', label: 'Client ID of your Microsoft app (docs/MICROSOFT365.md)', type: 'text', placeholder: '00000000-0000-0000-0000-000000000000' },
    { key: 'tenant', label: 'Tenant (leave empty for "common": any work, school or personal account)', type: 'text', placeholder: 'common' },
  ],
  actions: [
    { name: 'sign_in', permission: 'write', description: 'Sign in to Microsoft 365: shows a code to enter at microsoft.com/devicelogin' },
    { name: 'sign_out', permission: 'write', description: 'Sign out of Microsoft 365 on this computer' },
    { name: 'calendar_events', permission: 'read', description: 'Read Microsoft 365 calendar events: day "today" or "tomorrow", or days ahead', paramsSchema: { day: 'string?', days: 'number?' } },
    { name: 'add_event', permission: 'write', description: 'Add an event to the Microsoft 365 calendar (local "YYYY-MM-DD HH:mm"; a date alone = all day)', paramsSchema: { title: 'string', start: 'string', end: 'string?', durationMinutes: 'number?', allDay: 'boolean?', location: 'string?', notes: 'string?' } },
    { name: 'move_event', permission: 'write', description: 'Move a Microsoft 365 event: event = words of its title, on = its day, newStart', paramsSchema: { event: 'string', on: 'string?', newStart: 'string?', newEnd: 'string?', durationMinutes: 'number?' } },
    { name: 'cancel_event', permission: 'destructive', description: 'Delete a Microsoft 365 event: event = words of its title, on = its day', paramsSchema: { event: 'string', on: 'string?' } },
    { name: 'list_tasks', permission: 'read', description: 'Read open tasks in Microsoft To Do' },
    { name: 'add_task', permission: 'write', description: 'Add a task to Microsoft To Do: due = "YYYY-MM-DD" or "YYYY-MM-DD HH:mm" (a time also alerts)', paramsSchema: { title: 'string', due: 'string?', notes: 'string?', priority: 'string?' } },
    { name: 'complete_task', permission: 'write', description: 'Mark a Microsoft To Do task done: title = words of it', paramsSchema: { title: 'string' } },
    { name: 'read_mail', permission: 'read', description: 'Read the newest Outlook (Microsoft 365) inbox messages. Private: answered by a local model only', paramsSchema: { count: 'number?', unreadOnly: 'boolean?' } },
    { name: 'send_mail', permission: 'send', description: 'Send an email from your Microsoft 365 / Outlook account (always asks first)', paramsSchema: { to: 'string', subject: 'string', body: 'string' } },
  ],
  promptInstructions: () => {
    const signedIn = Boolean(String(cfg().refreshToken || '').trim());
    if (!signedIn) return ['- connector="microsoft365", action="sign_in", params={} — Connect the user\'s Microsoft 365 account when they ask ("connect my Outlook / Microsoft calendar"). Give them the code it returns.'];
    return [
      '- Microsoft 365 is connected: for tasks and mail use connector="microsoft365"; new events go through calendar.add_event (Hollo copies them here when chosen), and the Microsoft 365 actions are for its own events, with the same params as the computer calendar: calendar_events {"day":"today"}, add_event {"title","start":"YYYY-MM-DD HH:mm","durationMinutes"}, move_event {"event","on","newStart"}, cancel_event {"event","on"}, list_tasks, add_task {"title","due"}, complete_task {"title"}, read_mail {"count","unreadOnly"} (private: answered by a local model only), send_mail {"to","subject","body"} (always asks first).',
    ];
  },
  async healthCheck(config) {
    if (!String(config?.clientId || '').trim()) return { status: 'disconnected', detail: 'Add your Microsoft app\'s Client ID' };
    if (!String(config?.refreshToken || '').trim()) return { status: 'disconnected', detail: signIn ? `Waiting for the code ${signIn.code} at microsoft.com/devicelogin` : 'Not signed in: ask Hollo to sign in to Microsoft 365' };
    try {
      await token();
      return { status: 'online', detail: 'Signed in · calendar, To Do, mail' };
    } catch (err) {
      return { status: 'error', detail: err instanceof Error ? err.message : 'Sign-in error' };
    }
  },
  async execute(action, params) {
    try {
      return await run(action, params);
    } catch (err) {
      return { ok: false, summary: err instanceof Error ? err.message : String(err) };
    }
  },
};
