/**
 * One list of what you can switch in Hollo: the FEATURES (what Hollo has: shown, hidden, or off) and
 * the PERMISSIONS (what Hollo may do: allowed, ask me first, or never). Every connector action maps to
 * one permission, so the same rule holds wherever the action starts: a chat tool, a routine, a helper,
 * a plugin screen or the phone. Pure (no store, no electron, no process): the renderer imports it too.
 *
 *  feature    on      runs and shows its screen
 *             hidden  runs, but its screen is not in the panel or More (chat can still use it)
 *             off     doesn't run in the background, has no screen, and its chat tools refuse
 *
 *  permission allow   just does it (still asks when the request came from the phone or after reading
 *                     text someone else wrote, so a web page can't send or delete in your name)
 *             ask     always shows you what it will do and waits for your OK
 *             never   refuses, in chat too, and the model is told it is off and where to turn it on
 */
import { type ActionContext, type ActionPermission, permissionNeedsConfirmation } from './permissions';

export type FeatureMode = 'on' | 'hidden' | 'off';
export type PermissionMode = 'allow' | 'ask' | 'never';

export interface FeatureDef {
  id: string;
  label: string;
  /** One line, in the user's words */
  detail: string;
  /** Screens this feature owns (NavView ids) */
  screens: string[];
  /** Connectors whose actions belong to this feature: off means their chat tools refuse */
  connectors?: string[];
  /** Some screens can be hidden but not switched off (Settings, Chats, Help) */
  canTurnOff?: boolean;
  group: 'everyday' | 'proactive' | 'yours' | 'app';
}

export interface PermissionDef {
  id: string;
  label: string;
  detail: string;
  group: 'computer' | 'people' | 'apps' | 'outside';
  default: PermissionMode;
  /** Speaks for you or can't be undone: Allow is offered, with a warning, and still asks when the
   *  request came from the phone or after Hollo read text someone else wrote */
  risky?: boolean;
}

export const FEATURES: FeatureDef[] = [
  { id: 'today', label: 'Today', detail: 'Your day at a glance and the morning brief.', screens: ['dashboard'], group: 'everyday', canTurnOff: true },
  { id: 'discover', label: 'Discover', detail: 'News, videos and podcasts on the topics you follow.', screens: ['discover'], connectors: ['feeds'], group: 'everyday', canTurnOff: true },
  { id: 'calendar', label: 'Calendar', detail: 'One calendar for your own events, every connected calendar and the holidays you follow.', screens: ['calendar'], connectors: ['calendar'], group: 'everyday', canTurnOff: true },
  { id: 'inbox', label: 'Inbox', detail: 'One unified inbox for messages, email, tracked sources, files and routine alerts from any connected service.', screens: ['needs'], connectors: ['chat_files'], group: 'everyday', canTurnOff: true },
  { id: 'reminders', label: 'Reminders', detail: 'Reminders at a set time, timers, and repeats.', screens: [], connectors: ['reminders'], group: 'everyday', canTurnOff: true },
  { id: 'routines', label: 'Routines', detail: 'Things Hollo does for you on a schedule.', screens: ['automations'], group: 'proactive', canTurnOff: true },
  { id: 'watches', label: 'Watches', detail: 'Keeps an eye on a page or a topic and tells you when it changes.', screens: ['watches'], connectors: ['watches'], group: 'proactive', canTurnOff: true },
  { id: 'helpers', label: 'Helpers', detail: 'Little agents like Zip that work on a job and report back.', screens: ['helpers'], connectors: ['helpers'], group: 'proactive', canTurnOff: true },
  { id: 'suggestions', label: 'Suggestions in chat', detail: 'Cards and chips about things that may need you.', screens: [], group: 'proactive', canTurnOff: true },
  { id: 'memory', label: 'Memory', detail: 'What Hollo learns and remembers about you.', screens: ['brain'], connectors: ['memory'], group: 'yours', canTurnOff: true },
  { id: 'spaces', label: 'Making apps', detail: 'Trackers, logs and screens you make yourself (Make an app).', screens: ['spaces'], connectors: ['spaces'], group: 'yours', canTurnOff: true },
  { id: 'files', label: 'Files', detail: 'Find your files from chat.', screens: [], connectors: ['files'], group: 'yours', canTurnOff: true },
  { id: 'computer', label: 'Computer care', detail: 'Disk space, cleanup and installed apps.', screens: ['computer'], connectors: ['computer'], group: 'yours', canTurnOff: true },
  { id: 'voice', label: 'Voice', detail: 'Hollo speaks its replies, and listens for "Hey Hollo".', screens: [], group: 'app', canTurnOff: true },
  { id: 'connections', label: 'Connections', detail: 'The accounts and apps Hollo reads from.', screens: ['connections'], group: 'app' },
  { id: 'chats', label: 'Chats', detail: 'Your past conversations.', screens: ['conversations'], group: 'app' },
  { id: 'usage', label: 'Usage', detail: 'Which models did what, and what Hollo did for you.', screens: ['usage'], group: 'app' },
  { id: 'help', label: 'Help', detail: 'How things work, and "Ask Hollo how".', screens: ['help'], group: 'app' },
];

export const PERMISSIONS: PermissionDef[] = [
  // On this computer
  { id: 'files.read', label: 'Look into your files', detail: 'Search your files and read one when you ask. Only local AI sees what is inside.', group: 'computer', default: 'allow' },
  { id: 'files.delete', label: 'Delete files and apps', detail: 'Move files to the Trash, clean up caches, remove apps.', group: 'computer', default: 'ask', risky: true },
  { id: 'apps.control', label: 'Open apps and control the computer', detail: 'Open apps and links, volume, music, clipboard.', group: 'computer', default: 'allow' },
  { id: 'shortcuts.run', label: 'Run Shortcuts and scripts', detail: 'Run your Shortcuts and other automations on this computer.', group: 'computer', default: 'ask', risky: true },
  { id: 'code.run', label: 'Run coding agents', detail: 'Start Claude Code, Codex and others on your projects.', group: 'computer', default: 'ask' },
  { id: 'microphone', label: 'Use the microphone', detail: 'Record meetings and calls.', group: 'computer', default: 'ask' },
  // People
  { id: 'messages.read', label: 'Read your messages', detail: 'WhatsApp and Telegram, read on this computer.', group: 'people', default: 'allow' },
  { id: 'messages.send', label: 'Send messages for you', detail: 'WhatsApp and Telegram in your name.', group: 'people', default: 'ask', risky: true },
  { id: 'mail.read', label: 'Read your mail', detail: 'When you ask about it. Only local AI sees what is inside.', group: 'people', default: 'allow' },
  { id: 'mail.draft', label: 'Write email drafts', detail: 'Opens a draft in your mail app; nothing is sent.', group: 'people', default: 'ask' },
  { id: 'mail.send', label: 'Send email for you', detail: 'Email in your name.', group: 'people', default: 'ask', risky: true },
  { id: 'contacts.read', label: 'Look up your contacts', detail: 'Find a phone number or email by name.', group: 'people', default: 'allow' },
  // Your apps
  { id: 'calendar.read', label: 'See your calendar', detail: 'Your Hollo calendar, Apple Calendar, Outlook, Google.', group: 'apps', default: 'allow' },
  { id: 'calendar.write', label: 'Change your calendar', detail: 'Add, move or cancel events.', group: 'apps', default: 'allow' },
  { id: 'notes.read', label: 'Read your notes and to-dos', detail: 'Search Notes, open Reminders and To Do.', group: 'apps', default: 'allow' },
  { id: 'tasks.write', label: 'Add notes and tasks', detail: 'Notes, Reminders, To Do.', group: 'apps', default: 'allow' },
  { id: 'home.control', label: 'Control your home', detail: 'Lights, scenes and devices in Home Assistant.', group: 'apps', default: 'allow' },
  { id: 'memory.write', label: 'Remember things about you', detail: 'Save, change or forget facts in Memory.', group: 'apps', default: 'allow' },
  // Outside
  { id: 'web', label: 'Search the web', detail: 'Search and read web pages.', group: 'outside', default: 'allow' },
  { id: 'plugins.third_party', label: 'Apps made by others', detail: 'Actions from apps, MCP servers and webhooks you added.', group: 'outside', default: 'ask', risky: true },
];

const FEATURE_BY_ID = new Map(FEATURES.map((f) => [f.id, f]));
export const PERMISSION_BY_ID = new Map(PERMISSIONS.map((p) => [p.id, p]));

/** connector.action (or connector.*) → permission. Reads that belong to no permission are left out. */
const ACTION_PERMISSIONS: Record<string, string> = {
  'files.*': 'files.read',
  'mac_system.find_files': 'files.read',
  'mac_system.read_file': 'files.read',
  'computer.trash_file': 'files.delete',
  'computer.clean': 'files.delete',
  'computer.remove_app': 'files.delete',
  'mac_system.open_app': 'apps.control',
  'mac_system.open_url': 'apps.control',
  'mac_system.clipboard_read': 'apps.control',
  'mac_system.clipboard_write': 'apps.control',
  'mac_system.play_music': 'apps.control',
  'mac_system.media': 'apps.control',
  'mac_system.set_volume': 'apps.control',
  'mac_system.draft_email': 'mail.draft',
  'music.*': 'apps.control',
  'spotify.play': 'apps.control',
  'spotify.control': 'apps.control',
  'apple_music.play_playlist': 'apps.control',
  'mac_system.run_shortcut': 'shortcuts.run',
  'projects.start_job': 'code.run',
  'projects.continue_job': 'code.run',
  'projects.ask_project': 'code.run',
  'projects.remove_worktree': 'code.run',
  'helpers.give_code_task': 'code.run',
  'meetings.start_recording': 'microphone',
  'chat_files.*': 'messages.read',
  'mac_system.read_mail': 'mail.read',
  'microsoft365.read_mail': 'mail.read',
  'google_workspace.search_gmail': 'mail.read',
  'email.send_email': 'mail.send',
  'mac_system.search_notes': 'notes.read',
  'mac_system.list_reminders': 'notes.read',
  'microsoft365.list_tasks': 'notes.read',
  'telegram.get_updates': 'messages.read',
  'whatsapp.send_message': 'messages.send',
  'whatsapp_self.send_test': 'messages.send',
  'whatsapp_line.send_test': 'messages.send',
  'telegram.send_message': 'messages.send',
  'messages.follow_chat': 'messages.read',
  'mac_system.find_contact': 'contacts.read',
  'mac_system.calendar_events': 'calendar.read',
  'microsoft365.calendar_events': 'calendar.read',
  'google_workspace.upcoming_events': 'calendar.read',
  'mac_system.add_event': 'calendar.write',
  'mac_system.move_event': 'calendar.write',
  'mac_system.cancel_event': 'calendar.write',
  'microsoft365.add_event': 'calendar.write',
  'microsoft365.move_event': 'calendar.write',
  'microsoft365.cancel_event': 'calendar.write',
  'google_workspace.create_event': 'calendar.write',
  'google_workspace.update_event': 'calendar.write',
  'google_workspace.delete_event': 'calendar.write',
  'calendar.list_events': 'calendar.read',
  'calendar.add_event': 'calendar.write',
  'calendar.add_events': 'calendar.write',
  'calendar.move_event': 'calendar.write',
  'calendar.cancel_event': 'calendar.write',
  'mac_system.create_note': 'tasks.write',
  'mac_system.create_reminder': 'tasks.write',
  'mac_system.complete_reminder': 'tasks.write',
  'microsoft365.add_task': 'tasks.write',
  'microsoft365.complete_task': 'tasks.write',
  'home_assistant.control_device': 'home.control',
  'home_assistant.activate_scene': 'home.control',
  'memory.save': 'memory.write',
  'memory.update': 'memory.write',
  'memory.forget': 'memory.write',
  'web_search.*': 'web',
};

/** The permission one action falls under, or undefined (a plain read inside Hollo itself). */
export function permissionFor(connector: string, action: string, level?: ActionPermission): string | undefined {
  if (connector.startsWith('custom-') || connector.startsWith('local-') || connector.startsWith('mcp:')) return 'plugins.third_party';
  const direct = ACTION_PERMISSIONS[`${connector}.${action}`] ?? ACTION_PERMISSIONS[`${connector}.*`];
  if (direct) return direct;
  // Undeclared deletes still fall under the strictest switch
  if (level === 'destructive' && /delete|remove|trash|clean|erase/i.test(action)) return 'files.delete';
  return undefined;
}

/** The feature an action belongs to (its connector), if any */
export function featureFor(connector: string): FeatureDef | undefined {
  return FEATURES.find((f) => f.connectors?.includes(connector));
}

export interface CapabilitySettings {
  features?: Record<string, FeatureMode>;
  permissions?: Record<string, PermissionMode>;
  /** Connections → each source (Mail, Calendar…): off, and which way in it uses */
  sources?: Record<string, SourceSetting>;
}

/* ---------- Sources: what Hollo reads, each one a connection of its own ---------- */

export interface SourceSetting {
  /** false = turned off in Connections: no way in may read it */
  on?: boolean;
  /** The chosen way in (a SourceMethod id); unset = whichever is set up */
  method?: string;
}

export interface SourceMethod {
  id: string;
  label: string;
  /** For the "via …" line on its tile, e.g. "Apple Mail" */
  short: string;
  detail: string;
  /** Only offered on this system */
  os?: 'mac' | 'win';
  /** The connector that does the reading */
  connector: string;
  /** connector.action pairs that read or change this source through this way in */
  actions: string[];
}

export interface SourceDef {
  id: string;
  label: string;
  /** What Hollo uses it for, one line */
  detail: string;
  methods: SourceMethod[];
  /** The permission rows shown in its card (ids from PERMISSIONS) */
  permissions: string[];
}

const SYSTEM_MAIL = ['mac_system.read_mail'];
const SYSTEM_CAL = ['mac_system.calendar_events', 'mac_system.add_event', 'mac_system.move_event', 'mac_system.cancel_event'];
const SYSTEM_NOTES = ['mac_system.search_notes', 'mac_system.list_reminders', 'mac_system.create_note', 'mac_system.create_reminder', 'mac_system.complete_reminder'];

export const SOURCES: SourceDef[] = [
  {
    id: 'mail',
    label: 'Mail',
    detail: 'Your inbox, read when you ask.',
    permissions: ['mail.read', 'mail.draft', 'mail.send'],
    methods: [
      { id: 'apple_mail', short: 'Apple Mail', label: 'Apple Mail on this computer', detail: 'Every account added to Mail, Gmail and iCloud included. Nothing leaves the computer.', os: 'mac', connector: 'mac_system', actions: SYSTEM_MAIL },
      { id: 'outlook_app', short: 'Outlook', label: 'The Outlook app on this PC', detail: 'Every account added to Outlook.', os: 'win', connector: 'mac_system', actions: SYSTEM_MAIL },
      { id: 'google', short: 'Gmail', label: 'Google directly (Gmail)', detail: 'Works when the computer is off. Needs Google sign-in.', connector: 'google_workspace', actions: ['google_workspace.search_gmail'] },
      { id: 'm365', short: 'Microsoft 365', label: 'Microsoft 365', detail: 'Outlook.com and work accounts.', connector: 'microsoft365', actions: ['microsoft365.read_mail'] },
    ],
  },
  {
    id: 'calendar',
    label: 'Calendar',
    detail: 'Your events, in Today and in chat.',
    permissions: ['calendar.read', 'calendar.write'],
    methods: [
      { id: 'apple_calendar', short: 'Apple Calendar', label: 'Apple Calendar on this computer', detail: 'Every calendar added there, Google and iCloud included.', os: 'mac', connector: 'mac_system', actions: SYSTEM_CAL },
      { id: 'outlook_app', short: 'Outlook', label: 'The Outlook app on this PC', detail: 'The calendars in Outlook.', os: 'win', connector: 'mac_system', actions: SYSTEM_CAL },
      { id: 'google', short: 'Google Calendar', label: 'Google Calendar directly', detail: 'A private calendar link, or Google sign-in to add events.', connector: 'google_workspace', actions: ['google_workspace.upcoming_events', 'google_workspace.create_event', 'google_workspace.update_event', 'google_workspace.delete_event'] },
      { id: 'm365', short: 'Microsoft 365', label: 'Microsoft 365', detail: 'Outlook.com and work calendars.', connector: 'microsoft365', actions: ['microsoft365.calendar_events', 'microsoft365.add_event', 'microsoft365.move_event', 'microsoft365.cancel_event'] },
    ],
  },
  {
    id: 'contacts',
    label: 'Contacts',
    detail: 'Find a phone number or email by name.',
    permissions: ['contacts.read'],
    methods: [
      { id: 'apple_contacts', short: 'Apple Contacts', label: 'Apple Contacts on this computer', detail: 'With the iCloud and Google contacts added there.', os: 'mac', connector: 'mac_system', actions: ['mac_system.find_contact'] },
      { id: 'outlook_app', short: 'Outlook', label: 'Outlook contacts on this PC', detail: 'The people in Outlook.', os: 'win', connector: 'mac_system', actions: ['mac_system.find_contact'] },
    ],
  },
  {
    id: 'notes',
    label: 'Notes & reminders',
    detail: 'Search your notes, see and add to-dos.',
    permissions: ['notes.read', 'tasks.write'],
    methods: [
      { id: 'apple_notes', short: 'Apple Notes, Reminders', label: 'Apple Notes and Reminders', detail: 'Synced with your iPhone.', os: 'mac', connector: 'mac_system', actions: SYSTEM_NOTES },
      { id: 'outlook_app', short: 'Outlook', label: 'Outlook tasks on this PC', detail: 'Tasks in the Outlook app.', os: 'win', connector: 'mac_system', actions: SYSTEM_NOTES },
      { id: 'm365', short: 'Microsoft To Do', label: 'Microsoft To Do', detail: 'Through Microsoft 365.', connector: 'microsoft365', actions: ['microsoft365.list_tasks', 'microsoft365.add_task', 'microsoft365.complete_task'] },
    ],
  },
  {
    id: 'files',
    label: 'Files',
    detail: 'Find your files and read one when you ask.',
    permissions: ['files.read', 'files.delete'],
    methods: [{ id: 'home_folder', short: 'your home folder', label: 'Your home folder', detail: 'Documents, Desktop, Downloads and the rest of your home folder.', connector: 'files', actions: ['files.*', 'mac_system.find_files', 'mac_system.read_file'] }],
  },
];

const SOURCE_BY_ID = new Map(SOURCES.map((s) => [s.id, s]));

export function sourceOn(settings: CapabilitySettings | undefined, id: string): boolean {
  return settings?.sources?.[id]?.on !== false;
}

/** The source and way in an action reads through, if it reads one */
export function sourceFor(connector: string, action: string): { source: SourceDef; method: SourceMethod } | undefined {
  for (const source of SOURCES) {
    for (const method of source.methods) {
      if (method.actions.includes(`${connector}.${action}`) || method.actions.includes(`${connector}.*`)) return { source, method };
    }
  }
  return undefined;
}

/** May this way in read the source right now? (source on, and it is the chosen way when one is chosen) */
export function sourceAllows(settings: CapabilitySettings | undefined, sourceId: string, methodIds: string[]): boolean {
  if (!sourceOn(settings, sourceId)) return false;
  const chosen = settings?.sources?.[sourceId]?.method;
  return !chosen || methodIds.includes(chosen);
}

export function featureMode(settings: CapabilitySettings | undefined, id: string): FeatureMode {
  const mode = settings?.features?.[id] ?? 'on';
  if (mode === 'off' && !FEATURE_BY_ID.get(id)?.canTurnOff) return 'hidden';
  return mode;
}

/** Mail had no lines of its own before: until it does, it keeps what you chose for messages */
const INHERITS: Record<string, string> = { 'mail.read': 'messages.read', 'mail.send': 'messages.send' };

export function permissionMode(settings: CapabilitySettings | undefined, id: string): PermissionMode {
  const def = PERMISSION_BY_ID.get(id);
  const inherited = INHERITS[id] ? settings?.permissions?.[INHERITS[id]] : undefined;
  return settings?.permissions?.[id] ?? inherited ?? def?.default ?? 'ask';
}

export type Gate =
  | { verdict: 'run' }
  | { verdict: 'ask'; permission: PermissionDef }
  | { verdict: 'refuse'; reason: string; setting: string };

/**
 * The one check every action goes through. 'run' still passes the usual confirmation rules
 * (permissions.ts: phone, untrusted text, sends and deletes always ask).
 */
export function gateAction(settings: CapabilitySettings | undefined, connector: string, action: string, level?: ActionPermission): Gate {
  const feature = featureFor(connector);
  if (feature && featureMode(settings, feature.id) === 'off') {
    return { verdict: 'refuse', reason: `${feature.label} is turned off.`, setting: `Settings → Features → ${feature.label}` };
  }
  const reads = sourceFor(connector, action);
  if (reads && !sourceOn(settings, reads.source.id)) {
    return { verdict: 'refuse', reason: `${reads.source.label} is turned off.`, setting: `Connections → ${reads.source.label}` };
  }
  const chosen = reads && settings?.sources?.[reads.source.id]?.method;
  // Same id on Mac and Windows ("outlook_app" is the system app there), so compare ids
  if (reads && chosen && !reads.source.methods.some((m) => m.id === chosen && (m.actions.includes(`${connector}.${action}`) || m.actions.includes(`${connector}.*`)))) {
    const way = reads.source.methods.find((m) => m.id === chosen)?.label || chosen;
    return { verdict: 'refuse', reason: `${reads.source.label} goes through ${way}, not ${reads.method.label}.`, setting: `Connections → ${reads.source.label}` };
  }
  const id = permissionFor(connector, action, level);
  if (!id) return { verdict: 'run' };
  const def = PERMISSION_BY_ID.get(id)!;
  const mode = permissionMode(settings, id);
  if (mode === 'never') return { verdict: 'refuse', reason: `You don't allow Hollo to ${def.label.charAt(0).toLowerCase()}${def.label.slice(1)}.`, setting: `Settings → Permissions → ${def.label}` };
  if (mode === 'ask') return { verdict: 'ask', permission: def };
  return { verdict: 'run' };
}

/**
 * Signing out and sharing one service's sign-in with another are the person's own clicks on the
 * Connections screen: chat, routines and helpers never do them, even when asked to. (Starting a
 * sign-in from chat is fine: the person finishes it themselves in a window or with a code.)
 */
export function isAccountAction(action: string): boolean {
  return /^(sign_out|use_[a-z_]+_signin|disconnect)$/.test(action);
}

/** Screens to hide: the user's own list plus every screen of a hidden or switched-off feature */
export function hiddenScreens(settings: CapabilitySettings | undefined, ownHidden: string[] = []): string[] {
  const out = new Set(ownHidden);
  for (const f of FEATURES) if (featureMode(settings, f.id) !== 'on') f.screens.forEach((s) => out.add(s));
  return [...out];
}

/** Presets on top of the list: a starting point, every switch can still be changed after */
export const PRESETS: Array<{ id: string; label: string; detail: string; permissions: Record<string, PermissionMode> }> = [
  { id: 'careful', label: 'Careful', detail: 'Hollo looks things up; anything that changes something asks first.', permissions: Object.fromEntries(PERMISSIONS.map((p) => [p.id, p.group === 'outside' && p.id === 'web' ? 'allow' : p.id.endsWith('.read') ? 'allow' : 'ask'])) },
  { id: 'balanced', label: 'Balanced', detail: 'The defaults: everyday things just happen, sending and deleting ask.', permissions: Object.fromEntries(PERMISSIONS.map((p) => [p.id, p.default])) },
  { id: 'hands_free', label: 'Hands-free', detail: 'Everything that may run on its own does; sending and deleting still ask.', permissions: Object.fromEntries(PERMISSIONS.map((p) => [p.id, p.risky ? 'ask' : 'allow'])) },
];

/** For the model's tool list: what it must not try, said so it can tell the user where to change it */
export function refusedForPrompt(settings: CapabilitySettings | undefined): string {
  const offFeatures = FEATURES.filter((f) => f.canTurnOff && featureMode(settings, f.id) === 'off').map((f) => f.label);
  const never = PERMISSIONS.filter((p) => permissionMode(settings, p.id) === 'never').map((p) => p.label.toLowerCase());
  if (!offFeatures.length && !never.length) return '';
  const parts = [
    offFeatures.length ? `Turned off by the user: ${offFeatures.join(', ')}.` : '',
    never.length ? `Not allowed: ${never.join('; ')}.` : '',
  ].filter(Boolean);
  return `${parts.join(' ')} Don't offer or try these. If asked, say it is switched off and that the user can change it in Settings (Features or Permissions). Never turn a permission on yourself.`;
}

/**
 * Does this action wait for your OK? Speaking for you (send) and anything that can't be taken back
 * (destructive) always do, whatever the switch says. Otherwise your choice: Ask me always asks,
 * Never is refused before it gets here, and Allow skips the card except when the request may not be
 * yours (the phone, or after the model read text someone else wrote). Actions under no permission
 * keep the built-in rules.
 */
export function needsOk(settings: CapabilitySettings | undefined, connector: string, action: string, level: ActionPermission, ctx: ActionContext = {}): boolean {
  const gate = gateAction(settings, connector, action, level);
  if (gate.verdict === 'refuse') return false;
  if (level === 'send' || level === 'destructive') return true;
  if (gate.verdict === 'ask') return true;
  const id = permissionFor(connector, action, level);
  if (!id || level === 'read') return permissionNeedsConfirmation(level, ctx);
  return ctx.origin === 'phone' || Boolean(ctx.untrustedContent);
}

/** Connector actions the model must not be offered (Never, or their feature is off) */
export function refusedActions(settings: CapabilitySettings | undefined, actions: Array<{ connector: string; action: string; level?: ActionPermission }>): Set<string> {
  return new Set(actions.filter((a) => gateAction(settings, a.connector, a.action, a.level).verdict === 'refuse').map((a) => `${a.connector}.${a.action}`));
}

/** What the model and the user read when an action is refused */
export function refusalText(gate: Extract<Gate, { verdict: 'refuse' }>): string {
  return `${gate.reason} You can change this in ${gate.setting}.`;
}

/** Keeps only known ids and modes (what comes over IPC is not trusted to be tidy) */
export function cleanCapabilities(input: unknown): CapabilitySettings {
  const raw = (input && typeof input === 'object' ? input : {}) as CapabilitySettings;
  const features: Record<string, FeatureMode> = {};
  for (const [id, mode] of Object.entries(raw.features || {})) {
    if (FEATURE_BY_ID.has(id) && (mode === 'on' || mode === 'hidden' || mode === 'off')) features[id] = mode;
  }
  const permissions: Record<string, PermissionMode> = {};
  for (const [id, mode] of Object.entries(raw.permissions || {})) {
    if (PERMISSION_BY_ID.has(id) && (mode === 'allow' || mode === 'ask' || mode === 'never')) permissions[id] = mode;
  }
  const sources: Record<string, SourceSetting> = {};
  for (const [id, v] of Object.entries(raw.sources || {})) {
    const def = SOURCE_BY_ID.get(id);
    if (!def || !v || typeof v !== 'object') continue;
    const out: SourceSetting = {};
    if (v.on === false) out.on = false;
    if (typeof v.method === 'string' && def.methods.some((m) => m.id === v.method)) out.method = v.method;
    if (Object.keys(out).length) sources[id] = out;
  }
  return { features, permissions, ...(Object.keys(sources).length ? { sources } : {}) };
}

/**
 * Screens hidden before Features existed (appearance.hiddenNavigation) become that feature's Hidden,
 * once: returns the new settings and what stays in the old list (plugin screens), or null if nothing moves.
 */
export function migrateHiddenNavigation(settings: CapabilitySettings | undefined, hidden: string[] | undefined): { capabilities: CapabilitySettings; hidden: string[] } | null {
  if (!hidden?.length) return null;
  const features = { ...(settings?.features || {}) };
  const moved = new Set<string>();
  for (const f of FEATURES) {
    if (!f.screens.length || features[f.id] || !f.screens.every((v) => hidden.includes(v))) continue;
    features[f.id] = 'hidden';
    f.screens.forEach((v) => moved.add(v));
  }
  if (!moved.size) return null;
  return { capabilities: { ...(settings || {}), features }, hidden: hidden.filter((v) => !moved.has(v)) };
}
