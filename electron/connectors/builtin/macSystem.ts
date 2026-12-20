import { clipboard, Notification, shell } from 'electron';
import { findContactsInDb, isDenied, nameVariants } from '../../engine/contactsDb';
import { mailIndexFile, readMailDb } from '../../engine/mailDb';
import { holloNotification } from '../../notify';
import { deliver } from '../../engine/deliver';
import os from 'os';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { ConnectorActionResult, HolloConnector } from '../types';
import { outlookCalendarScript, outlookContactsScript, outlookErrorMessage, outlookEvents, outlookMailScript, outlookTasksScript, parseOutlookJson, powershellArgs } from '../../engine/outlookData';
import { appleErrorMessage, calendarScript, CalEvent, contactsScript, dayWindow, expandRecurring, formatEvents, mailScript, notesSearchScript, parseScriptJson, remindersScript } from '../../engine/appleData';
import { SystemTelemetry } from '../../types';
import { createReminder } from '../../engine/reminderRunner';
import { dueText, FoundTask, macCompleteTaskScript, macCreateTaskScript, macFindTasksScript, outlookCompleteTaskScript, outlookCreateTaskScript, outlookFindTasksScript, pickTask, readTaskParams, TaskDraft } from '../../engine/tasksWrite';
import { EventDraft, eventWhen, FoundEvent, macAddEventScript, macCancelEventScript, macFindEventsScript, macMoveEventScript, outlookAddEventScript, outlookCancelEventScript, outlookFindEventsScript, outlookMoveEventScript, pickEvent, readEventParams, readMove, searchWindow } from '../../engine/calendarWrite';
import { setText } from '../../engine/reminders';
import { controlYouTubeMusic, playYouTubeMusic } from './youtubeMusic';
import { filesConnector } from './files';
import { mailtoUrl, noteFileName } from '../../engine/fileAccess';
import fs from 'fs';
import path from 'path';
import { computerName, isMac, isWindows, tailscaleBin } from '../../platform';

const execFileAsync = promisify(execFile);

let prevCpu = os.cpus().map((c) => c.times);

function sampleCpuPercent(): number {
  const curr = os.cpus().map((c) => c.times);
  let idleDiff = 0;
  let totalDiff = 0;
  for (let i = 0; i < curr.length; i++) {
    const p = prevCpu[i] || curr[i];
    const c = curr[i];
    const pTotal = p.user + p.nice + p.sys + p.idle + p.irq;
    const cTotal = c.user + c.nice + c.sys + c.idle + c.irq;
    idleDiff += c.idle - p.idle;
    totalDiff += cTotal - pTotal;
  }
  prevCpu = curr;
  if (totalDiff <= 0) return Math.min(95, Math.max(4, Math.round(os.loadavg()[0] * 12)));
  return Math.max(1, Math.min(100, Math.round((1 - idleDiff / totalDiff) * 100)));
}

async function sampleMacMemory(totalBytes: number): Promise<{ usedBytes: number; percent: number }> {
  try {
    const { stdout } = await execFileAsync('vm_stat', [], { timeout: 2000 });
    const pageSizeMatch = stdout.match(/page size of (\d+) bytes/i);
    const pageSize = pageSizeMatch ? parseInt(pageSizeMatch[1], 10) : 16384;

    const getPages = (label: string): number => {
      const m = stdout.match(new RegExp(`${label}:\\s+(\\d+)\\.`));
      return m ? parseInt(m[1], 10) : 0;
    };

    const anonymous = getPages('Anonymous pages');
    const purgeable = getPages('Pages purgeable');
    const wired = getPages('Pages wired down');
    const compressed = getPages('Pages occupied by compressor');

    // Matches macOS Activity Monitor "Memory Used" = App Memory + Wired + Compressed
    const appPages = Math.max(0, anonymous - purgeable);
    const usedPages = appPages + wired + compressed;
    if (usedPages > 0) {
      const usedBytes = Math.min(totalBytes, usedPages * pageSize);
      const percent = Math.max(1, Math.min(100, Math.round((usedBytes / totalBytes) * 100)));
      return { usedBytes, percent };
    }
  } catch {
    // fallback below
  }
  const usedBytes = totalBytes - os.freemem();
  return { usedBytes, percent: Math.round((usedBytes / totalBytes) * 100) };
}

async function sampleDiskPercent(): Promise<number> {
  // On macOS APFS, / is the sealed read-only OS snapshot (~5%); real user storage is /System/Volumes/Data.
  // On Windows the drive that holds the user's files.
  const target = isMac ? '/System/Volumes/Data' : isWindows ? path.parse(os.homedir()).root : '/';
  try {
    const st = await fs.promises.statfs(target);
    const total = st.blocks * st.bsize;
    const avail = st.bavail * st.bsize;
    if (total > 0) return Math.max(1, Math.min(100, Math.round(((total - avail) / total) * 100)));
  } catch {
    // unknown below
  }
  return 0;
}

export async function collectSystemTelemetry(ollamaUrl = 'http://127.0.0.1:11434'): Promise<SystemTelemetry> {
  const totalMem = os.totalmem();
  const [mem, diskPercent] = await Promise.all([
    isMac
      ? sampleMacMemory(totalMem)
      : Promise.resolve({
          usedBytes: totalMem - os.freemem(),
          percent: Math.round(((totalMem - os.freemem()) / totalMem) * 100),
        }),
    sampleDiskPercent(),
  ]);

  let ollamaRunning = false;
  let ollamaModels: string[] = [];
  try {
    const res = await fetch(`${ollamaUrl.replace(/\/$/, '')}/api/tags`, {
      signal: AbortSignal.timeout(1500),
    });
    if (res.ok) {
      const data = (await res.json()) as { models?: Array<{ name: string }> };
      ollamaRunning = true;
      ollamaModels = (data.models || []).map((m) => m.name);
    }
  } catch {
    // Ollama not currently running
  }

  let tailscaleConnected = false;
  let tailscaleIp: string | undefined;
  try {
    const bin = tailscaleBin();
    if (!bin) throw new Error('no tailscale');
    const { stdout } = await execFileAsync(bin, ['ip', '-4'], { timeout: 1500, windowsHide: true });
    const ip = stdout.trim().split('\n')[0];
    if (ip && /^\d+\.\d+\.\d+\.\d+$/.test(ip)) {
      tailscaleConnected = true;
      tailscaleIp = ip;
    }
  } catch {
    // Tailscale CLI unavailable or logged out
  }

  return {
    hostname: os.hostname().replace(/\.local$/, ''),
    platform: os.platform(),
    arch: os.arch(),
    cpuPercent: sampleCpuPercent(),
    ramPercent: mem.percent,
    ramUsedGb: Number((mem.usedBytes / 1024 ** 3).toFixed(1)),
    ramTotalGb: Number((totalMem / 1024 ** 3).toFixed(1)),
    diskPercent,
    uptimeHours: Number((os.uptime() / 3600).toFixed(1)),
    ollamaRunning,
    ollamaModels,
    tailscaleConnected,
    tailscaleIp,
  };
}

export const macSystemConnector: HolloConnector = {
  id: 'mac_system',
  name: isMac ? 'Mac Control & Hub' : `${computerName === 'PC' ? 'PC' : 'Computer'} Control & Hub`,
  category: 'system',
  tier: 'core',
  description: isMac
    ? 'Real macOS actions: open apps/URLs, timers, Apple Notes & Reminders, macOS Shortcuts, Spotlight file search, clipboard, volume, and live telemetry.'
    : 'Actions on this computer: open apps and web pages, timers, file search in your home folder, clipboard, music, and live telemetry.',
  configSchema: [
    { key: 'allowAppleScript', label: isMac ? 'Allow macOS App Launch & AppleScript Actions' : 'Allow opening apps on this computer', type: 'boolean' },
    ...(isMac ? [{ key: 'calendarInToday', label: 'Show Apple Calendar in Today (with the Google and iCloud calendars added on this Mac)', type: 'boolean' as const }] : []),
    ...(isWindows ? [{ key: 'calendarInToday', label: 'Show your Outlook calendar in Today (the Outlook app on this PC)', type: 'boolean' as const }] : []),
  ],
  get actions() {
    return ALL_ACTIONS.filter((a) => isMac || !MAC_ONLY_ACTIONS.has(a.name) || (isWindows && WINDOWS_READS[a.name])).map((a) =>
      isWindows && WINDOWS_READS[a.name] ? { ...a, description: WINDOWS_DESCRIPTIONS[a.name] || a.description } : a
    );
  },
  async healthCheck() {
    return { status: 'online', detail: `${os.hostname().replace(/\.local$/, '')} (${os.arch()})` };
  },
  async execute(action, params, config) {
    if (isWindows && WINDOWS_READS[action]) {
      if (config?.allowAppleScript === false) return { ok: false, summary: 'Reading apps on this computer is turned off in settings' };
      return WINDOWS_READS[action](params);
    }
    if (!isMac && MAC_ONLY_ACTIONS.has(action)) return { ok: false, summary: 'This works on a Mac only.' };
    return execute(action, params, config);
  },
};

/** What needs macOS (AppleScript, Shortcuts, the Apple apps); hidden elsewhere */
const MAC_ONLY_ACTIONS = new Set(['create_note', 'append_note', 'create_reminder', 'run_shortcut', 'set_volume', 'calendar_events', 'list_reminders', 'search_notes', 'find_contact', 'read_mail', 'complete_reminder', 'add_event', 'move_event', 'cancel_event']);

const ALL_ACTIONS: HolloConnector['actions'] = [
    { name: 'telemetry', permission: 'read', description: 'Get live CPU, RAM, Disk, Ollama, and Tailscale status' },
    { name: 'open_app', permission: 'write', description: 'Launch an application on this computer by name', paramsSchema: { appName: 'string' } },
    { name: 'open_url', permission: 'write', description: 'Open a web page in the default browser', paramsSchema: { url: 'string' } },
    { name: 'set_timer', permission: 'write', description: 'Set a countdown timer with a notification when done', paramsSchema: { minutes: 'number', label: 'string?' } },
    { name: 'create_note', permission: 'write', description: 'Create a new note in Apple Notes', paramsSchema: { title: 'string', body: 'string' } },
    { name: 'append_note', permission: 'write', description: 'Append text to an existing Apple Note by title (creates it if not found)', paramsSchema: { title: 'string', text: 'string' } },
    { name: 'create_reminder', permission: 'write', description: 'Add a to-do to Apple Reminders (synced to the iPhone): due = "YYYY-MM-DD" or "YYYY-MM-DD HH:mm" (a time also alerts), list, notes, priority high|medium|low', paramsSchema: { title: 'string', due: 'string?', list: 'string?', notes: 'string?', priority: 'string?' } },
    { name: 'complete_reminder', permission: 'write', description: 'Mark an open Apple Reminders to-do as done: title = words of it, list optional', paramsSchema: { title: 'string', list: 'string?' } },
    { name: 'run_shortcut', permission: 'destructive', description: 'Run a macOS Shortcut by name', paramsSchema: { name: 'string', input: 'string?' } },
    { name: 'find_files', permission: 'read', description: 'Find files in your home folder by name or words inside (same as Files → search)', paramsSchema: { query: 'string' } },
    { name: 'read_file', permission: 'read', description: 'Read the text of a file in your home folder (PDF, Word, Excel/CSV, text). Private: answered by a local model only', paramsSchema: { path: 'string' } },
    { name: 'draft_email', permission: 'write', description: 'Open a new email draft in your own mail app (nothing is sent)', paramsSchema: { to: 'string?', cc: 'string?', subject: 'string?', body: 'string' } },
    { name: 'clipboard_read', permission: 'read', description: 'Read current text from the clipboard' },
    { name: 'clipboard_write', permission: 'write', description: 'Copy text to the clipboard', paramsSchema: { text: 'string' } },
    { name: 'play_music', permission: 'write', description: 'Find and play a song/artist (YouTube Music, Spotify or Apple Music)', paramsSchema: { query: 'string', service: 'string?' } },
    { name: 'media', permission: 'write', description: 'Control playback in YouTube Music/Spotify/Apple Music: play, pause, playpause, next, previous', paramsSchema: { command: 'string' } },
    { name: 'set_volume', permission: 'write', description: 'Set the Mac output volume (0–100)', paramsSchema: { level: 'number' } },
    { name: 'calendar_events', permission: 'read', description: 'Read events from Apple Calendar (all calendars synced to this computer, incl. iCloud/Google/Exchange): day "today" or "tomorrow", or days = how many days ahead', paramsSchema: { day: 'string?', days: 'number?' } },
    { name: 'add_event', permission: 'write', description: 'Add an event to Apple Calendar (local time "YYYY-MM-DD HH:mm"; a date alone = all day; 60 minutes unless end or durationMinutes)', paramsSchema: { title: 'string', start: 'string', end: 'string?', durationMinutes: 'number?', allDay: 'boolean?', location: 'string?', notes: 'string?', calendar: 'string?' } },
    { name: 'move_event', permission: 'write', description: 'Move an Apple Calendar event: event = words of its title, on = its day (optional), newStart = new local time (or just "HH:mm" for the same day), newEnd/durationMinutes optional', paramsSchema: { event: 'string', on: 'string?', newStart: 'string?', newEnd: 'string?', durationMinutes: 'number?' } },
    { name: 'cancel_event', permission: 'destructive', description: 'Delete an event from Apple Calendar: event = words of its title, on = its day (optional)', paramsSchema: { event: 'string', on: 'string?' } },
    { name: 'list_reminders', permission: 'read', description: 'Read open (not completed) Apple Reminders, optionally from one list', paramsSchema: { list: 'string?' } },
    { name: 'search_notes', permission: 'read', description: 'Search Apple Notes by words in the title or text', paramsSchema: { query: 'string' } },
    { name: 'find_contact', permission: 'read', description: 'Find a person in Apple Contacts: phone numbers, emails, birthday', paramsSchema: { name: 'string' } },
    { name: 'read_mail', permission: 'read', description: 'Read the newest messages in the Apple Mail inbox (sender, subject, preview). Private: answered by a local model only', paramsSchema: { count: 'number?', unreadOnly: 'boolean?' } },
];

async function execute(action: string, params: Record<string, unknown>, config: Record<string, unknown>): Promise<ConnectorActionResult> {
  if (action === 'telemetry') {
    const stats = await collectSystemTelemetry();
    return { ok: true, summary: `CPU ${stats.cpuPercent}% · RAM ${stats.ramPercent}% · Disk ${stats.diskPercent}%`, data: stats };
  }
  if (action === 'open_app') {
    if (config.allowAppleScript === false) {
      return { ok: false, summary: 'Opening apps is turned off in settings' };
    }
    const appName = String(params.appName || '').trim();
    if (!appName || !/^[\p{L}\p{N} ._()+'-]{1,80}$/u.test(appName)) {
      return { ok: false, summary: 'Invalid application name' };
    }
    try {
      if (isMac) await execFileAsync('open', ['-a', appName], { timeout: 3000 });
      // Windows: `start` finds apps registered by name (notepad, chrome, spotify…)
      else if (isWindows) await execFileAsync('cmd.exe', ['/d', '/s', '/c', `start "" "${appName}"`], { timeout: 5000, windowsHide: true, windowsVerbatimArguments: true });
      else await execFileAsync(appName.toLowerCase().replace(/\s+/g, '-'), [], { timeout: 3000 });
      return { ok: true, summary: `Opened ${appName}` };
    } catch (err) {
      return { ok: false, summary: `Failed to open ${appName}`, error: err instanceof Error ? err.message : String(err) };
    }
  }
  if (action === 'open_url') {
    let url = String(params.url || '').trim();
    if (url && !/^https?:\/\//i.test(url) && /^[\w.-]+\.[a-z]{2,}(\/.*)?$/i.test(url)) url = `https://${url}`;
    if (!/^https?:\/\/[^\s]+$/i.test(url)) return { ok: false, summary: 'A valid web address is required' };
    await shell.openExternal(url);
    return { ok: true, summary: `Opened ${url}` };
  }
  if (action === 'play_music') {
    const query = String(params.query || '').trim();
    if (!query) return { ok: false, summary: 'What should I play?' };
    if (query.length > 300) return { ok: false, summary: 'Enter a song title, artist, or YouTube link (up to 300 characters).' };
    const service = String(params.service || config.musicService || 'youtube_music').toLowerCase();
    return playMusic(query, service);
  }
  if (action === 'media') {
    return mediaCommand(String(params.command || 'playpause').toLowerCase());
  }
  if (action === 'set_volume') {
    const level = Math.max(0, Math.min(100, Math.round(Number(params.level))));
    if (Number.isNaN(level)) return { ok: false, summary: 'Volume level 0–100 is required' };
    await execFileAsync('osascript', ['-e', `set volume output volume ${level}`], { timeout: 4000 });
    return { ok: true, summary: `Volume set to ${level}%` };
  }
  const apple = APPLE_READS[action];
  if (apple) {
    if (config.allowAppleScript === false) return { ok: false, summary: 'macOS AppleScript actions are disabled in settings' };
    return apple(params);
  }
  if (action === 'set_timer') {
    const minutes = Number(params.minutes);
    // Longer than 12 hours is a reminder at a time, not a countdown: Hollo keeps it (across restarts too)
    if (Number.isFinite(minutes) && minutes > 720) {
      const r = createReminder({ text: String(params.label || 'Timer').trim(), inMinutes: minutes }, String(params.conversationId ?? '').trim() || undefined);
      if ('error' in r) return { ok: false, summary: r.error };
      return { ok: true, summary: setText(r), data: { id: r.id, text: r.text, at: r.at, status: 'set' } };
    }
    if (!Number.isFinite(minutes) || minutes <= 0) {
      return { ok: false, summary: 'Timer duration must be more than 0 minutes.' };
    }
    const label = String(params.label || 'Timer').trim().slice(0, 80);
    // Kept with the reminders: it survives a restart, and "what timers do I have?" / "cancel the timer" work
    const r = createReminder({ text: label, inMinutes: minutes }, String(params.conversationId ?? '').trim() || undefined, { timer: { minutes } });
    if ('error' in r) return { ok: false, summary: r.error };
    return { ok: true, summary: `Timer set: “${label}” for ${minutes} minute${minutes === 1 ? '' : 's'}.`, data: { id: r.id, text: r.text, at: r.at, status: 'set', timer: true } };
  }
  if (action === 'create_note') {
    if (config.allowAppleScript === false) return { ok: false, summary: 'macOS AppleScript actions are disabled in settings' };
    const title = String(params.title || 'Hollo Note').trim().slice(0, 140);
    const body = String(params.body || '').trim().slice(0, 4000);
    if (!body) return { ok: false, summary: 'Note body is required' };
    try {
      const html = `<h1>${title.replace(/</g, '&lt;')}</h1><p>${body.replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>`;
      // Use the default account's default folder (works on Hebrew and all localized macOS systems, not hardcoded "Notes")
      await osa(`tell application "Notes" to make new note at default folder of default account with properties {body:${asString(html)}}`);
      return { ok: true, summary: `Created Apple Note “${title}”` };
    } catch (err) {
      return { ok: false, summary: 'Could not create Apple Note (check Automation permissions in macOS Privacy settings)', error: err instanceof Error ? err.message : String(err) };
    }
  }
  if (action === 'append_note') {
    if (config.allowAppleScript === false) return { ok: false, summary: 'macOS AppleScript actions are disabled in settings' };
    const title = String(params.title || '').trim().slice(0, 140);
    const text = String(params.text || params.body || '').trim().slice(0, 4000);
    if (!title || !text) return { ok: false, summary: 'Note title and text to append are required' };
    try {
      const addition = `<p>${text.replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>`;
      const script = `
        const app = Application('Notes');
        const want = ${JSON.stringify(title.toLowerCase())};
        const notes = app.notes();
        const hit = notes.find((n) => String(n.name() || '').toLowerCase() === want) || notes.find((n) => String(n.name() || '').toLowerCase().includes(want));
        if (hit) {
          hit.body = String(hit.body() || '') + ${JSON.stringify(addition)};
          JSON.stringify({ updated: true, name: hit.name() });
        } else {
          const folder = app.defaultAccount().defaultFolder();
          const created = app.Note({ body: ${JSON.stringify(`<h1>${title.replace(/</g, '&lt;')}</h1>${addition}`)} });
          folder.notes.push(created);
          JSON.stringify({ updated: false, name: ${JSON.stringify(title)} });
        }
      `;
      const res = JSON.parse(await jxa(script, 20000)) as { updated: boolean; name: string };
      return {
        ok: true,
        summary: res.updated ? `Appended to Apple Note “${res.name}”` : `Created Apple Note “${res.name}” (no existing match found)`,
      };
    } catch (err) {
      return { ok: false, summary: 'Could not update Apple Note (check Automation permissions in macOS Privacy settings)', error: err instanceof Error ? err.message : String(err) };
    }
  }
  if (action === 'run_shortcut') {
    if (config.allowAppleScript === false) return { ok: false, summary: 'macOS actions are disabled in settings' };
    const name = String(params.name || '').trim();
    if (!name || /[;&|`$]/.test(name)) return { ok: false, summary: 'Valid Shortcut name is required' };
    try {
      const args = ['run', name];
      const { stdout } = await execFileAsync('shortcuts', args, { timeout: 15000 });
      return { ok: true, summary: `Ran macOS Shortcut “${name}”${stdout.trim() ? `: ${stdout.trim().slice(0, 140)}` : ''}`, data: stdout.trim() };
    } catch (err) {
      return { ok: false, summary: `Failed to run Shortcut “${name}”`, error: err instanceof Error ? err.message : String(err) };
    }
  }
  if (action === 'find_files') {
    // Kept for automations made before the Files tool: same search (name or words inside)
    return filesConnector.execute('search', params, {});
  }
  if (action === 'read_file') {
    // Same reader as Files → read (same safety checks, more of the text reaches the model)
    return filesConnector.execute('read', params, {});
  }
  if (action === 'draft_email') {
    const url = mailtoUrl(params);
    if (typeof url !== 'string') return { ok: false, summary: url.error };
    await shell.openExternal(url);
    const to = String(params.to ?? '').trim();
    return { ok: true, summary: `Opened an email draft${to ? ` to ${to}` : ''} in your mail app. Nothing is sent until you press Send there.` };
  }
  if (action === 'clipboard_read') {
    const text = String(await clipboard.readText()).slice(0, 2000);
    return { ok: true, summary: text ? `Clipboard (${text.length} chars)` : 'Clipboard is empty', data: { text } };
  }
  if (action === 'clipboard_write') {
    const text = String(params.text || '');
    if (!text) return { ok: false, summary: 'Text to copy is required' };
    clipboard.writeText(text);
    return { ok: true, summary: `Copied ${text.length} characters to clipboard` };
  }
  return { ok: false, summary: `Unknown action: ${action}` };
}

/** File search where there is no Spotlight: a bounded walk of the home folder (skips app data and code deps) */
// ---------- Music & media ----------

/** Quote a value for use inside an AppleScript string literal. */
/** Runs a JavaScript-for-Automation script and returns what it printed. */
async function jxa(script: string, timeoutMs = 25000): Promise<string> {
  const { stdout } = await execFileAsync('osascript', ['-l', 'JavaScript', '-e', script], { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 });
  return stdout.trim();
}

/**
 * Events between two moments from this computer's own calendar (Apple Calendar / Outlook), for the
 * Hollo Calendar screen. Same opt-in as Today. Cached 10 minutes per window.
 */
const rangeCache = new Map<string, { at: number; events: CalEvent[] }>();
export async function computerCalendarBetween(config: Record<string, unknown> | undefined, from: Date, to: Date, refresh = false): Promise<CalEvent[] | null> {
  if (!(isMac || isWindows) || !config?.calendarInToday || config.allowAppleScript === false) return null;
  const key = `${from.getTime()}-${to.getTime()}`;
  const hit = rangeCache.get(key);
  if (!refresh && hit && Date.now() - hit.at < 10 * 60_000) return hit.events;
  const events = isMac ? expandRecurring(parseScriptJson<CalEvent>(await jxa(calendarScript(from, to), 40000)), from, to) : outlookEvents(await powershell(outlookCalendarScript(from, to), 40000));
  if (rangeCache.size > 12) rangeCache.clear();
  rangeCache.set(key, { at: Date.now(), events });
  return events;
}

/**
 * Today's "Coming up" from this computer's own calendar: Apple Calendar on a Mac (which also holds the
 * Google / iCloud / Exchange calendars added there), the Outlook app on Windows. Only when you turned
 * it on (the first read asks macOS for permission). Cached for 10 minutes.
 */
let calendarDayCache: { at: number; day: { source: string; live: boolean; events: Array<{ date?: string; time?: string; title: string }>; tasks: Array<{ title: string }> } } | null = null;
export async function computerCalendarDay(config: Record<string, unknown> | undefined, refresh = false) {
  if (!(isMac || isWindows) || !config?.calendarInToday || config.allowAppleScript === false) return null;
  if (!refresh && calendarDayCache && Date.now() - calendarDayCache.at < 10 * 60_000) return calendarDayCache.day;
  const from = new Date(); from.setHours(0, 0, 0, 0);
  const to = new Date(from); to.setDate(to.getDate() + 7);
  const raw = isMac ? expandRecurring(parseScriptJson<CalEvent>(await jxa(calendarScript(from, to), 40000)), from, to) : outlookEvents(await powershell(outlookCalendarScript(from, to), 40000));
  const pad = (n: number) => String(n).padStart(2, '0');
  const events = raw
    .sort((a, b) => a.start.localeCompare(b.start))
    .map((e) => {
      const d = new Date(e.start);
      return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: e.allDay ? undefined : `${pad(d.getHours())}:${pad(d.getMinutes())}`, title: e.title };
    });
  const tasks = await (isMac
    ? jxa(remindersScript('', 12), 12000)
        .then((out) => parseScriptJson<{ title: string; due?: string }>(out).map((r) => ({ title: r.due ? `${r.title} (${r.due.slice(0, 10)})` : r.title })))
        .catch(() => [] as Array<{ title: string }>)
    : powershell(outlookTasksScript(12), 12000)
        .then((out) => parseOutlookJson<{ title: string; due?: string }>(out).map((r) => ({ title: r.due ? `${r.title} (${r.due.slice(0, 10)})` : r.title })))
        .catch(() => [] as Array<{ title: string }>));
  const day = { source: isMac ? 'Apple Calendar' : 'Outlook', live: true, events, tasks };
  calendarDayCache = { at: Date.now(), day };
  return day;
}
/** @deprecated the old name, kept for callers */
export const appleCalendarDay = computerCalendarDay;

/** Runs a PowerShell script (Windows) and returns what it printed. */
async function powershell(script: string, timeoutMs = 25000): Promise<string> {
  const { stdout } = await execFileAsync('powershell.exe', powershellArgs(script), { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, windowsHide: true });
  return stdout;
}

interface CalendarBackend {
  app: string;
  add(ev: EventDraft): Promise<{ id: string; calendar: string }>;
  find(from: number, to: number): Promise<FoundEvent[]>;
  move(ev: FoundEvent, start: number, end: number): Promise<void>;
  cancel(ev: FoundEvent): Promise<void>;
  error(err: unknown): string;
}

/** add_event / move_event / cancel_event on one calendar app; the parts that need no app are in engine/calendarWrite.ts */
function calendarWriteActions(b: CalendarBackend): Record<string, (params: Record<string, unknown>) => Promise<ConnectorActionResult>> {
  const he = (s: string) => /[\u0590-\u05FF]/.test(s);
  const find = async (params: Record<string, unknown>): Promise<{ event: FoundEvent } | { result: ConnectorActionResult }> => {
    const query = String(params.event ?? params.title ?? params.query ?? '').trim().slice(0, 120);
    if (!query) return { result: { ok: false, summary: 'Which event? Give words from its title.' } };
    const now = new Date();
    const win = searchWindow(params, now);
    const picked = pickEvent(await b.find(win.from, win.to), query, now.getTime());
    if ('error' in picked) return { result: { ok: false, summary: picked.error, data: picked.candidates.length ? { candidates: picked.candidates.slice(0, 5) } : undefined } };
    if (picked.event.recurring) {
      return { result: { ok: false, summary: he(query) ? `"${picked.event.title}" הוא אירוע חוזר. כדי לא לשנות את כל הסדרה, שנה אותו ב-${b.app}.` : `"${picked.event.title}" repeats. So the whole series isn't changed by mistake, change it in ${b.app}.` } };
    }
    return { event: picked.event };
  };
  return {
    async add_event(params) {
      const ev = readEventParams(params, new Date());
      if ('error' in ev) return { ok: false, summary: ev.error };
      try {
        const made = await b.add(ev);
        calendarDayCache = null;
        rangeCache.clear();
        const when = eventWhen(ev.start, ev.allDay, he(ev.title));
        return { ok: true, summary: he(ev.title) ? `"${ev.title}" נוסף ל-${b.app}: ${when}` : `Added "${ev.title}" to ${b.app}: ${when}`, data: { id: made?.id, calendar: made?.calendar, title: ev.title, start: new Date(ev.start).toISOString(), end: new Date(ev.end).toISOString(), allDay: ev.allDay } };
      } catch (err) {
        return { ok: false, summary: b.error(err) };
      }
    },
    async move_event(params) {
      try {
        const found = await find(params);
        if ('result' in found) return found.result;
        const ev = found.event;
        const to = readMove(params, ev, new Date());
        if ('error' in to) return { ok: false, summary: to.error };
        await b.move(ev, to.start, to.end);
        calendarDayCache = null;
        rangeCache.clear();
        const when = eventWhen(to.start, ev.allDay, he(ev.title));
        return { ok: true, summary: he(ev.title) ? `"${ev.title}" הוזז ל-${when}` : `Moved "${ev.title}" to ${when}`, data: { title: ev.title, from: ev.start, start: new Date(to.start).toISOString(), end: new Date(to.end).toISOString() } };
      } catch (err) {
        return { ok: false, summary: b.error(err) };
      }
    },
    async cancel_event(params) {
      try {
        const found = await find(params);
        if ('result' in found) return found.result;
        const ev = found.event;
        await b.cancel(ev);
        calendarDayCache = null;
        rangeCache.clear();
        const when = eventWhen(new Date(ev.start).getTime(), ev.allDay, he(ev.title));
        return { ok: true, summary: he(ev.title) ? `"${ev.title}" (${when}) נמחק מ-${b.app}` : `Deleted "${ev.title}" (${when}) from ${b.app}`, data: { title: ev.title, start: ev.start } };
      } catch (err) {
        return { ok: false, summary: b.error(err) };
      }
    },
  };
}

interface TaskBackend {
  app: string;
  create(t: TaskDraft): Promise<{ id: string; list: string } | undefined>;
  find(list: string): Promise<FoundTask[]>;
  complete(t: FoundTask): Promise<void>;
  error(err: unknown): string;
}

/** create_reminder / complete_reminder on one to-do app; the parts that need no app are in engine/tasksWrite.ts */
function taskActions(b: TaskBackend): Record<string, (params: Record<string, unknown>) => Promise<ConnectorActionResult>> {
  const he = (s: string) => /[\u0590-\u05FF]/.test(s);
  return {
    async create_reminder(params) {
      const t = readTaskParams(params, new Date());
      if ('error' in t) return { ok: false, summary: t.error };
      try {
        const made = await b.create(t);
        const due = t.due !== undefined ? dueText(t, he(t.title)) : '';
        const where = made?.list || t.list || b.app;
        return { ok: true, summary: he(t.title) ? `"${t.title}" נוסף ל-${where}${due ? `, עד ${due}` : ''}` : `Added "${t.title}" to ${where}${due ? `, due ${due}` : ''}`, data: { id: made?.id, list: where, title: t.title, due: t.due !== undefined ? new Date(t.due).toISOString() : '' } };
      } catch (err) {
        return { ok: false, summary: b.error(err) };
      }
    },
    async complete_reminder(params) {
      const query = String(params.title ?? params.task ?? params.query ?? '').trim().slice(0, 120);
      if (!query) return { ok: false, summary: 'Which to-do? Give words from it.' };
      try {
        const picked = pickTask(await b.find(String(params.list ?? '').trim().slice(0, 80)), query);
        if ('error' in picked) return { ok: false, summary: picked.error, data: picked.candidates.length ? { candidates: picked.candidates.slice(0, 5) } : undefined };
        await b.complete(picked.task);
        return { ok: true, summary: he(query) ? `"${picked.task.title}" סומן כבוצע` : `Marked "${picked.task.title}" done`, data: { title: picked.task.title, list: picked.task.list } };
      } catch (err) {
        return { ok: false, summary: b.error(err) };
      }
    },
  };
}

/** The same reads on Windows, from the Outlook app (Notes has no Windows counterpart, so it stays Mac-only). */
const WINDOWS_DESCRIPTIONS: Record<string, string> = {
  create_note: 'Save a note as a Markdown file in Documents\\Hollo Notes',
  calendar_events: 'Read events from the Outlook calendar on this PC: day "today" or "tomorrow", or days = how many days ahead',
  list_reminders: 'Read open (not completed) Outlook tasks (the same list as Microsoft To Do when it syncs)',
  find_contact: 'Find a person in Outlook contacts: phone numbers, emails, birthday',
  read_mail: 'Read the newest messages in the Outlook inbox (sender, subject, preview). Private: answered by a local model only',
  create_reminder: 'Add an Outlook task (the same list as Microsoft To Do when it syncs): due = "YYYY-MM-DD" or "YYYY-MM-DD HH:mm" (a time also sets an alert), notes, priority high|medium|low',
  complete_reminder: 'Mark an open Outlook task as done: title = words of it',
  add_event: 'Add an event to the Outlook calendar on this PC (local time "YYYY-MM-DD HH:mm"; a date alone = all day; 60 minutes unless end or durationMinutes)',
  move_event: 'Move an Outlook calendar event: event = words of its title, on = its day (optional), newStart = new local time (or just "HH:mm" for the same day), newEnd/durationMinutes optional',
  cancel_event: 'Delete an event from the Outlook calendar: event = words of its title, on = its day (optional)',
};
const WINDOWS_READS: Record<string, (params: Record<string, unknown>) => Promise<ConnectorActionResult>> = {
  // No Apple Notes on Windows: a Markdown file in Documents\Hollo Notes
  async create_note(params) {
    const title = String(params.title || '').trim().slice(0, 140);
    const body = String(params.body || '').trim().slice(0, 20000);
    if (!body) return { ok: false, summary: 'Note body is required' };
    try {
      const dir = path.join(os.homedir(), 'Documents', 'Hollo Notes');
      await fs.promises.mkdir(dir, { recursive: true });
      let file = path.join(dir, noteFileName(title));
      if (fs.existsSync(file)) file = file.replace(/\.md$/, ` (${Date.now().toString(36)}).md`);
      await fs.promises.writeFile(file, `${title ? `# ${title}\n\n` : ''}${body}\n`, 'utf-8');
      return { ok: true, summary: `Saved the note “${title || path.basename(file, '.md')}” in Documents\\Hollo Notes`, data: { file } };
    } catch (err) {
      return { ok: false, summary: 'Could not save the note', error: err instanceof Error ? err.message : String(err) };
    }
  },
  ...calendarWriteActions({
    app: 'Outlook',
    add: async (ev) => parseOutlookJson<{ id: string; calendar: string }>(await powershell(outlookAddEventScript(ev), 40000))[0],
    find: async (from, to) => parseOutlookJson<FoundEvent>(await powershell(outlookFindEventsScript(from, to), 40000)),
    move: async (ev, start, end) => { await powershell(outlookMoveEventScript(ev.id, start, end), 40000); },
    cancel: async (ev) => { await powershell(outlookCancelEventScript(ev.id), 40000); },
    error: (err) => outlookErrorMessage('calendar', err),
  }),
  ...taskActions({
    app: 'Outlook tasks',
    create: async (t) => parseOutlookJson<{ id: string; list: string }>(await powershell(outlookCreateTaskScript(t), 40000))[0],
    find: async () => parseOutlookJson<FoundTask>(await powershell(outlookFindTasksScript(), 40000)),
    complete: async (t) => { await powershell(outlookCompleteTaskScript(t.id), 40000); },
    error: (err) => outlookErrorMessage('tasks', err),
  }),
  async calendar_events(params) {
    const win = dayWindow(params);
    try {
      const events = outlookEvents(await powershell(outlookCalendarScript(win.from, win.to), 40000));
      return { ok: true, summary: events.length ? `${events.length} event${events.length === 1 ? '' : 's'} in Outlook ${win.label}` : `Nothing in Outlook ${win.label}`, data: { window: win.label, events: formatEvents(events) || 'none' } };
    } catch (err) {
      return { ok: false, summary: outlookErrorMessage('calendar', err) };
    }
  },
  async list_reminders() {
    try {
      const items = parseOutlookJson<{ list: string; title: string; due: string; notes: string }>(await powershell(outlookTasksScript(40)));
      items.sort((a, b) => (a.due || '9').localeCompare(b.due || '9'));
      return { ok: true, summary: items.length ? `${items.length} open task${items.length === 1 ? '' : 's'}` : 'No open tasks', data: items };
    } catch (err) {
      return { ok: false, summary: outlookErrorMessage('tasks', err) };
    }
  },
  async find_contact(params) {
    const name = String(params.name || '').trim().slice(0, 80);
    if (!name) return { ok: false, summary: 'Whose details should I look up?' };
    try {
      const people = parseOutlookJson<{ name: string }>(await powershell(outlookContactsScript(name, 5), 40000));
      return { ok: true, summary: people.length ? `Found ${people.map((p) => p.name).join(', ')}` : `No contact named “${name}”`, data: people };
    } catch (err) {
      return { ok: false, summary: outlookErrorMessage('contacts', err) };
    }
  },
  async read_mail(params) {
    const count = Math.max(1, Math.min(20, Math.round(Number(params.count) || 8)));
    try {
      const mail = parseOutlookJson<{ subject: string }>(await powershell(outlookMailScript(count, params.unreadOnly === true || params.unreadOnly === 'true'), 40000));
      return { ok: true, summary: mail.length ? `${mail.length} message${mail.length === 1 ? '' : 's'} in the inbox` : 'The inbox is empty', data: mail };
    } catch (err) {
      return { ok: false, summary: outlookErrorMessage('mail', err) };
    }
  },
};

/** Reading Calendar, Reminders, Notes, Contacts and Mail (read-only; the first use asks macOS for permission). */
const APPLE_READS: Record<string, (params: Record<string, unknown>) => Promise<ConnectorActionResult>> = {
  ...calendarWriteActions({
    app: 'Apple Calendar',
    add: async (ev) => JSON.parse(await jxa(macAddEventScript(ev), 40000)) as { id: string; calendar: string },
    find: async (from, to) => parseScriptJson<FoundEvent>(await jxa(macFindEventsScript(from, to), 60000)),
    move: async (ev, start, end) => { await jxa(macMoveEventScript(ev.id, ev.calendar, start, end), 40000); },
    cancel: async (ev) => { await jxa(macCancelEventScript(ev.id, ev.calendar), 40000); },
    error: (err) => appleErrorMessage('Calendar', err),
  }),
  ...taskActions({
    app: 'Apple Reminders',
    create: async (t) => JSON.parse(await jxa(macCreateTaskScript(t), 40000)) as { id: string; list: string },
    find: async (list) => parseScriptJson<FoundTask>(await jxa(macFindTasksScript(list), 60000)),
    complete: async (t) => { await jxa(macCompleteTaskScript(t.id, t.list), 40000); },
    error: (err) => appleErrorMessage('Reminders', err),
  }),
  async calendar_events(params) {
    const win = dayWindow(params);
    try {
      const raw = parseScriptJson<CalEvent>(await jxa(calendarScript(win.from, win.to), 40000));
      const events = expandRecurring(raw, win.from, win.to);
      return { ok: true, summary: events.length ? `${events.length} event${events.length === 1 ? '' : 's'} in Apple Calendar ${win.label}` : `Nothing in Apple Calendar ${win.label}`, data: { window: win.label, events: formatEvents(events) || 'none' } };
    } catch (err) {
      return { ok: false, summary: appleErrorMessage('Calendar', err) };
    }
  },
  async list_reminders(params) {
    const list = String(params.list || '').trim().slice(0, 80);
    try {
      const items = parseScriptJson<{ list: string; title: string; due: string; notes: string }>(await jxa(remindersScript(list, 40)));
      items.sort((a, b) => (a.due || '9').localeCompare(b.due || '9'));
      return { ok: true, summary: items.length ? `${items.length} open reminder${items.length === 1 ? '' : 's'}${list ? ` in ${list}` : ''}` : 'No open reminders', data: items };
    } catch (err) {
      return { ok: false, summary: appleErrorMessage('Reminders', err) };
    }
  },
  async search_notes(params) {
    const query = String(params.query || '').trim().slice(0, 100);
    if (!query) return { ok: false, summary: 'What should I look for in your notes?' };
    try {
      const notes = parseScriptJson<{ title: string }>(await jxa(notesSearchScript(query, 8)));
      return { ok: true, summary: notes.length ? `${notes.length} note${notes.length === 1 ? '' : 's'} mention “${query}”` : `No Apple Note mentions “${query}”`, data: notes };
    } catch (err) {
      return { ok: false, summary: appleErrorMessage('Notes', err) };
    }
  },
  async find_contact(params) {
    const name = String(params.name || '').trim().slice(0, 80);
    if (!name) return { ok: false, summary: 'Whose details should I look up?' };
    // First the address book files (fast, no prompt; needs Full Disk Access), then the Contacts app
    try {
      const people = findContactsInDb(name, 5);
      if (people) return { ok: true, summary: people.length ? `Found ${people.map((p) => p.name).join(', ')}` : `No contact named “${name}”`, data: people };
    } catch (err) {
      if (!isDenied(err)) console.warn('[contacts] address book read failed, asking the Contacts app:', (err as Error).message);
    }
    try {
      let people: Array<{ name: string }> = [];
      // "Dad" → also the card saved as "אבא" (a few tries at most: each asks the Contacts app)
      for (const variant of nameVariants(name).slice(0, 4)) {
        people = parseScriptJson<{ name: string }>(await jxa(contactsScript(variant, 5)));
        if (people.length) break;
      }
      return { ok: true, summary: people.length ? `Found ${people.map((p) => p.name).join(', ')}` : `No contact named “${name}”`, data: people };
    } catch (err) {
      return { ok: false, summary: appleErrorMessage('Contacts', err) };
    }
  },
  async read_mail(params) {
    const count = Math.max(1, Math.min(40, Math.round(Number(params.count) || 8)));
    const unreadOnly = params.unreadOnly === true || params.unreadOnly === 'true';
    // Mail's index only gets new mail while the Mail app runs: closed, it keeps showing the same old inbox
    // and nothing new ever "needs you". Open it in the background (hidden, not in front) and give it a moment.
    const reopened = mailSetUp() && !(await isAppRunning('Mail')) && await openMailHidden();
    const note = reopened ? ' (Apple Mail was closed, so Hollo opened it in the background to get new mail)' : '';
    // Straight from Mail's own index when macOS allows it (Full Disk Access): instant, whatever the mailbox size
    try {
      const mail = readMailDb(count, unreadOnly);
      if (mail) return { ok: true, summary: (mail.length ? `${mail.length} message${mail.length === 1 ? '' : 's'} in the inbox` : unreadOnly ? 'No unread mail in the inbox' : 'The inbox is empty') + note, data: mail };
    } catch (err) {
      console.warn('[mail] index not read, asking the Mail app:', isDenied(err) ? 'no Full Disk Access' : (err as Error).message);
    }
    try {
      const mail = parseScriptJson<{ subject: string }>(await jxa(mailScript(Math.min(20, count), unreadOnly), 40000));
      return { ok: true, summary: mail.length ? `${mail.length} message${mail.length === 1 ? '' : 's'} in the inbox` : 'The inbox is empty', data: mail };
    } catch (err) {
      return { ok: false, summary: appleErrorMessage('Mail', err) };
    }
  },
};

function asString(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

async function osa(script: string): Promise<string> {
  const { stdout } = await execFileAsync('osascript', ['-e', script], { timeout: 8000 });
  return stdout.trim();
}

/** Mail has been set up on this Mac (no Full Disk Access to tell: assume it has) */
function mailSetUp(): boolean {
  try {
    return mailIndexFile() !== null;
  } catch {
    return true;
  }
}

/** Starts Apple Mail hidden and waits for it to fetch. False when it could not be started. */
async function openMailHidden(): Promise<boolean> {
  try {
    await execFileAsync('open', ['-g', '-j', '-a', 'Mail'], { timeout: 10000 });
  } catch (err) {
    console.warn('[mail] Apple Mail could not be opened:', (err as Error).message);
    return false;
  }
  await new Promise((r) => setTimeout(r, 30_000));
  return true;
}

async function isAppRunning(name: string): Promise<boolean> {
  try {
    return (await osa(`application ${asString(name)} is running`)) === 'true';
  } catch {
    return false;
  }
}

async function playMusic(query: string, service: string) {
  try {
    if (service.includes('spotify')) {
      await shell.openExternal(`spotify:search:${encodeURIComponent(query)}`);
      return { ok: true, summary: `Opened Spotify search for "${query}" — press play on the top result` };
    }
    if (service.includes('apple') && isMac) {
      // Play from the user's library when there's a match, otherwise open Apple Music search
      try {
        const played = await osa(
          `tell application "Music"\n set hits to (every track of library playlist 1 whose name contains ${asString(query)} or artist contains ${asString(query)})\n if (count of hits) > 0 then\n play item 1 of hits\n return "ok"\n end if\n return "none"\nend tell`
        );
        if (played === 'ok') return { ok: true, summary: `Playing "${query}" from your Apple Music library` };
      } catch {
        // fall through to search
      }
      await shell.openExternal(`music://music.apple.com/search?term=${encodeURIComponent(query)}`);
      return { ok: true, summary: `Opened Apple Music search for "${query}"` };
    }
    return playYouTubeMusic(query);
  } catch (err) {
    return { ok: false, summary: `Couldn't play "${query}"`, error: err instanceof Error ? err.message : String(err) };
  }
}

async function mediaCommand(command: string) {
  const verbs: Record<string, string> = {
    play: 'play',
    pause: 'pause',
    playpause: 'playpause',
    toggle: 'playpause',
    next: 'next track',
    previous: 'previous track',
    back: 'previous track',
  };
  const verb = verbs[command];
  if (!verb) return { ok: false, summary: `Unknown media command "${command}"` };
  const ytCmd = (command === 'toggle' ? 'playpause' : command === 'back' ? 'previous' : command) as
    | 'play'
    | 'pause'
    | 'playpause'
    | 'next'
    | 'previous';
  const ytRes = await controlYouTubeMusic(ytCmd);
  if (ytRes) return ytRes;
  for (const app of isMac ? ['Spotify', 'Music'] : []) {
    if (await isAppRunning(app)) {
      try {
        await osa(`tell application ${asString(app)} to ${verb}`);
        return { ok: true, summary: `${app}: ${command}` };
      } catch (err) {
        return { ok: false, summary: `${app} didn't respond`, error: err instanceof Error ? err.message : String(err) };
      }
    }
  }
  return { ok: false, summary: isMac ? 'No music app is playing (Spotify / Music). Music in the browser can be controlled with the keyboard media keys.' : 'Only YouTube Music in the app’s player can be controlled from here. Use the keyboard media keys for other players.' };
}
