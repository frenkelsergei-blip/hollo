import { HolloConnector } from '../types';
import { itemsForModel, pending, summaryText } from '../../engine/chatFiles';
import { chatFilesFolder, chatFilesState, keepChatFiles, scanChatFiles, skipChatFiles } from '../../private/chatFilesRunner';
import fs from 'fs';
import { shell } from 'electron';

/**
 * Chat files (a plugin from the store): photos and documents people sent on WhatsApp and Telegram.
 * Hollo asks about each one; a kept one is copied to a folder on this computer. What the chats hold
 * is private: these results go to local models only (PRIVATE_TOOL_ACTIONS in main.ts).
 */
const keysOf = (params: Record<string, unknown>): string[] | 'all' => {
  const raw = params.keys ?? params.key;
  if (raw === 'all') return 'all';
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[,\s]+/) : [];
  return list.map(String).filter(Boolean);
};

export const chatFilesConnector: HolloConnector = {
  id: 'chat_files',
  name: 'Chat files',
  category: 'productivity',
  tier: 'official',
  description: 'Photos and documents people sent you on WhatsApp and Telegram: keep the ones you want in a folder on this computer.',
  sidebarView: { id: 'chatfiles', label: 'Chat files' },
  configSchema: [],
  actions: [
    { name: 'list', permission: 'read', description: 'Photos and documents from the chats that wait for the user to keep or skip, each with its key' },
    { name: 'scan', permission: 'read', description: 'Look through the chats now for new photos and documents' },
    { name: 'keep', permission: 'write', description: 'Keep these (copy to the Chat files folder on this computer); keys from list, or "all"', paramsSchema: { keys: 'string[] | "all"' } },
    { name: 'skip', permission: 'write', description: 'Skip these (nothing is copied); keys from list, or "all"', paramsSchema: { keys: 'string[] | "all"' } },
    { name: 'open_folder', permission: 'write', description: 'Open the Chat files folder' },
  ],
  promptInstructions: () => [
    'For photos or documents someone sent in WhatsApp or Telegram ("what files did I get?", "save the PDF Dana sent"), use chat_files.list (chat_files.scan to look again). Keep or skip only the ones the user names, by key; never keep everything unless they say so.',
  ],
  async healthCheck() {
    const n = pending(chatFilesState()).length;
    return { status: 'online', detail: n ? `${n} waiting for you` : 'Nothing waiting' };
  },
  async execute(action, params) {
    switch (action) {
      case 'list': {
        const items = pending(chatFilesState());
        if (!items.length) return { ok: true, summary: 'Nothing from the chats is waiting.', data: 'Nothing waiting.' };
        return { ok: true, summary: `${items.length} waiting: ${summaryText(items)}`, data: itemsForModel(items) };
      }
      case 'scan': {
        const added = await scanChatFiles();
        const items = pending(chatFilesState());
        return { ok: true, summary: added.length ? `New: ${summaryText(added)}` : 'Nothing new in the chats.', data: items.length ? itemsForModel(items) : 'Nothing waiting.' };
      }
      case 'keep': {
        const keys = keysOf(params);
        if (keys !== 'all' && !keys.length) return { ok: false, summary: 'Say which ones to keep (their keys from chat_files.list).' };
        const r = await keepChatFiles(keys);
        const parts = [
          r.kept.length ? `Kept ${r.kept.length} in ${chatFilesFolder()}` : '',
          r.waiting.length ? `${r.waiting.length} only on the phone so far: open that chat in WhatsApp on this Mac to download, then keep again` : '',
          r.failed.length ? `${r.failed.length} could not be saved` : '',
        ].filter(Boolean);
        return { ok: r.kept.length > 0 || (!r.failed.length && !r.waiting.length), summary: parts.join('. ') || 'Nothing to keep.' };
      }
      case 'skip': {
        const keys = keysOf(params);
        if (keys !== 'all' && !keys.length) return { ok: false, summary: 'Say which ones to skip.' };
        const n = skipChatFiles(keys);
        return { ok: true, summary: n ? `Skipped ${n}.` : 'Nothing to skip.' };
      }
      case 'open_folder': {
        await fs.promises.mkdir(chatFilesFolder(), { recursive: true });
        const err = await shell.openPath(chatFilesFolder());
        return err ? { ok: false, summary: err } : { ok: true, summary: 'Opened the Chat files folder.' };
      }
      default:
        return { ok: false, summary: `Unknown action ${action}` };
    }
  },
};
