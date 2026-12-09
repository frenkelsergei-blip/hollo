/**
 * Inbox (the plugin for WhatsApp and Telegram): the one check every read of your chats goes through.
 * The reply reminders, the group and channel scan, chat files, chat questions about your messages
 * and helpers that read chats all ask here first, so "Read your messages" in Settings → Permissions
 * means the same thing everywhere.
 *
 *  allow  reads in the background and when you ask
 *  ask    reads only when you start it yourself (Look now, Check now, a question in chat)
 *  never  doesn't read at all, and chat is told it's off and where to turn it on
 *
 * What is read stays on local models: INBOX_PRIVATE_CONNECTORS are the tool results that keep a
 * conversation local after them (main.ts isPrivateRead).
 *
 * Pure (no store, no electron): the renderer imports it too.
 */
import { type CapabilitySettings, permissionMode } from './capabilities';

/** The plugin id stays "needs-you" so it keeps whether you turned it on or off */
export const INBOX_PLUGIN_ID = 'needs-you';
/** The old Chat files plugin, now part of Inbox */
export const OLD_CHAT_FILES_PLUGIN_ID = 'chat-files';

/** Results from these connectors are your chats: local models only, and the conversation stays local */
export const INBOX_PRIVATE_CONNECTORS = ['chat_files', 'whatsapp', 'whatsapp_self', 'messages'] as const;

export type InboxRead = { ok: true } | { ok: false; reason: string; setting: string };

/** May Hollo read your chats now? `byYou` = you started it (a button, a question in chat). */
export function inboxMayRead(capabilities: CapabilitySettings | undefined, byYou: boolean): InboxRead {
  const mode = permissionMode(capabilities, 'messages.read');
  if (mode === 'never') return { ok: false, reason: 'Reading your messages is turned off.', setting: 'Settings → Permissions → Read your messages' };
  if (mode === 'ask' && !byYou) return { ok: false, reason: 'Reading your messages waits for you (Ask first).', setting: 'Settings → Permissions → Read your messages' };
  return { ok: true };
}

/** What chat is told when it may not read your messages */
export function inboxRefusalForPrompt(read: Exclude<InboxRead, { ok: true }>): string {
  return `The user's WhatsApp and Telegram are NOT read: ${read.reason} Tell the user that, and that they can change it in ${read.setting}. Do not guess what their messages say.`;
}

/**
 * Once, after the update: Chat files was its own plugin, now it is Inbox → Files. If you had added
 * it, files stay on (and Inbox comes back if you had removed it); its pinned tab becomes Inbox's.
 * Returns what to change, or null when there is nothing to move.
 */
export function migrateChatFilesPlugin(s: {
  pluginsAdded?: string[];
  pluginsRemoved?: string[];
  pinnedTabs?: string[];
  chatFilesConfig?: Record<string, unknown>;
}): { pluginsAdded: string[]; pluginsRemoved: string[]; pinnedTabs?: string[]; chatFilesConfig: Record<string, unknown> } | null {
  const added = s.pluginsAdded || [];
  const pinned = s.pinnedTabs;
  const hadPlugin = added.includes(OLD_CHAT_FILES_PLUGIN_ID);
  const hadPin = Boolean(pinned?.includes('chatfiles'));
  if (!hadPlugin && !hadPin) return null;
  const cfg = { ...(s.chatFilesConfig || {}) };
  if (hadPlugin && cfg.on === undefined) cfg.on = true;
  return {
    pluginsAdded: added.filter((id) => id !== OLD_CHAT_FILES_PLUGIN_ID),
    pluginsRemoved: hadPlugin ? (s.pluginsRemoved || []).filter((id) => id !== INBOX_PLUGIN_ID && id !== OLD_CHAT_FILES_PLUGIN_ID) : s.pluginsRemoved || [],
    ...(pinned ? { pinnedTabs: [...new Set(pinned.map((v) => (v === 'chatfiles' ? 'needs' : v)))] } : {}),
    chatFilesConfig: cfg,
  };
}
