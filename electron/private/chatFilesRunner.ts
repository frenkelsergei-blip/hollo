/**
 * Chat files plugin, the part that reads the chats (engine/chatFiles.ts is the pure part).
 * Reads only chats you did not turn off, in the apps you turned on in Settings → Messages, never
 * channels unless you ask, and copies a file only when you keep it.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { getStore } from '../store';
import { markDownloaded } from '../engine/quarantine';
import { PrivateChatInfo } from '../types';
import {
  ChatFileItem, ChatFilesState, emptyChatFiles, FIRST_LOOK_DAYS, freeName, keepable, mergeFound, pending, readConfig, savePathFor,
} from '../engine/chatFiles';
import { whatsappAccess, whatsappMedia } from './whatsapp';
import { telegramDownload, telegramMedia } from './telegram';

export const CHAT_FILES_CONNECTOR = 'chat_files';
const MAX_CHATS_PER_LOOK = 40;

export function chatFilesConfig() {
  return readConfig(getStore().getState().connectorConfigs[CHAT_FILES_CONNECTOR] as Record<string, unknown> | undefined);
}

export function chatFilesFolder(): string {
  return chatFilesConfig().folder || path.join(os.homedir(), 'Hollo Chat Files');
}

export function chatFilesState(): ChatFilesState {
  return getStore().getState().chatFiles || emptyChatFiles();
}

let running: Promise<ChatFileItem[]> | null = null;

/** Look through the chats for new photos and files. Returns what is new. */
export function scanChatFiles(): Promise<ChatFileItem[]> {
  if (running) return running;
  running = (async () => {
    const state = getStore().getState();
    const cfg = chatFilesConfig();
    const now = Date.now();
    const files = state.chatFiles || emptyChatFiles();
    const off = new Set(state.privacy.offChats || []);
    const waOn = Boolean(state.privacy.whatsappEnabled) && whatsappAccess().status === 'ok';
    const tgOn = Boolean(state.privacy.telegramEnabled);
    const firstLook = now - FIRST_LOOK_DAYS * 86400000;
    const since = (c: PrivateChatInfo) => files.cursors[c.id] || firstLook;
    const chats = state.inbox.chats
      .filter((c) => !off.has(c.id) && (cfg.channels || !c.isChannel) && c.lastAt > since(c) && !c.lastFromMe)
      .filter((c) => (c.source === 'telegram' ? tgOn : waOn))
      .sort((a, b) => b.lastAt - a.lastAt)
      .slice(0, MAX_CHATS_PER_LOOK);
    const name = new Map(chats.map((c) => [c.id, c.name]));
    const found: Array<Omit<ChatFileItem, 'status' | 'key'>> = [];

    const wa = chats.filter((c) => c.source !== 'telegram');
    if (wa.length) {
      try {
        const oldest = Math.min(...wa.map(since));
        for (const m of whatsappMedia(wa.map((c) => c.id), oldest)) {
          if (m.at <= (files.cursors[m.chatId] || firstLook)) continue;
          found.push({ source: 'whatsapp', chatId: m.chatId, chatName: name.get(m.chatId) || m.sender, msgId: m.pk, at: m.at, sender: m.sender, kind: m.kind, size: m.size, ...(m.name ? { name: m.name } : {}), ...(m.caption ? { caption: m.caption } : {}), ...(m.file ? { localFile: m.file } : {}) });
        }
      } catch {
        /* WhatsApp's database is busy or locked: next time */
      }
    }
    for (const c of chats.filter((x) => x.source === 'telegram')) {
      try {
        for (const m of await telegramMedia(c.id, since(c))) {
          found.push({ source: 'telegram', chatId: c.id, chatName: c.name, msgId: m.msgId, at: m.at, sender: m.sender, kind: m.kind, size: m.size, ...(m.name ? { name: m.name } : {}), ...(m.caption ? { caption: m.caption } : {}), ...(m.mime ? { mime: m.mime } : {}) });
        }
      } catch {
        /* one chat failing does not stop the others */
      }
    }

    const wanted = found.filter((f) => cfg.kinds.includes(f.kind));
    const merged = mergeFound(files, wanted, now);
    const cursors = { ...files.cursors };
    for (const c of chats) cursors[c.id] = now;
    getStore().updateState((d) => {
      d.chatFiles = { ...merged.state, cursors, lastScan: now };
    });
    // Documents you said to keep on their own
    if (cfg.autoKeepDocuments) {
      const docs = merged.added.filter((i) => i.kind === 'document' && keepable(i)).map((i) => i.key);
      if (docs.length) await keepChatFiles(docs);
    }
    return merged.added.filter((i) => !(cfg.autoKeepDocuments && i.kind === 'document' && keepable(i)));
  })().finally(() => {
    running = null;
  });
  return running;
}

/** Copy (WhatsApp) or download (Telegram) the chosen items into the folder */
export async function keepChatFiles(keys: string[] | 'all'): Promise<{ kept: ChatFileItem[]; waiting: ChatFileItem[]; failed: ChatFileItem[] }> {
  const st = chatFilesState();
  const chosen = keys === 'all' ? pending(st) : st.items.filter((i) => keys.includes(i.key) && i.status !== 'kept');
  const base = chatFilesFolder();
  const kept: ChatFileItem[] = [];
  const waiting: ChatFileItem[] = [];
  const failed: ChatFileItem[] = [];
  for (const item of chosen) {
    if (!keepable(item)) {
      waiting.push(item);
      continue;
    }
    const localExt = item.localFile ? (path.extname(item.localFile).slice(1) || undefined) : undefined;
    const dest = freeName(savePathFor(item, base, localExt), (p) => fs.existsSync(p));
    try {
      await fs.promises.mkdir(path.dirname(dest), { recursive: true });
      if (item.source === 'whatsapp') await fs.promises.copyFile(item.localFile!, dest, fs.constants.COPYFILE_EXCL);
      else if (!(await telegramDownload(item.chatId, item.msgId, dest))) throw new Error('download failed');
      // Someone else sent it: macOS checks it before anything in it runs
      await markDownloaded(dest);
      kept.push({ ...item, status: 'kept', savedTo: dest, decidedAt: Date.now() });
    } catch {
      failed.push(item);
    }
  }
  if (kept.length) {
    const byKey = new Map(kept.map((k) => [k.key, k]));
    getStore().updateState((d) => {
      const cur = d.chatFiles || emptyChatFiles();
      d.chatFiles = { ...cur, items: cur.items.map((i) => byKey.get(i.key) || i) };
    });
  }
  return { kept, waiting, failed };
}

export function skipChatFiles(keys: string[] | 'all'): number {
  let n = 0;
  getStore().updateState((d) => {
    const cur = d.chatFiles || emptyChatFiles();
    d.chatFiles = {
      ...cur,
      items: cur.items.map((i) => {
        if (i.status !== 'new' || (keys !== 'all' && !keys.includes(i.key))) return i;
        n += 1;
        return { ...i, status: 'skipped' as const, decidedAt: Date.now() };
      }),
    };
  });
  return n;
}
