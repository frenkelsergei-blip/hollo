/**
 * Inbox → Files, the part that reads the chats (engine/chatFiles.ts is the pure part).
 * Reads only when Inbox may read your messages (engine/inboxAccess.ts), only chats you did not turn
 * off, in the apps you turned on. Each chat's Files setting decides: Auto-save copies on its own, Ask
 * me waits for you, Off skips it; chats you don't follow bring up only files that look important.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { getStore } from '../store';
import { markDownloaded } from '../engine/quarantine';
import { PrivateChatInfo } from '../types';
import {
  ChatFileItem, ChatFilesMode, ChatFilesState, dropUnwanted, emptyChatFiles, filesModeFor, FIRST_LOOK_DAYS, freeName, keepable, kindsFor, mergeFound, pending, readConfig, savePathFor, sortFound,
} from '../engine/chatFiles';
import { inboxMayRead } from '../engine/inboxAccess';
import { featureMode } from '../engine/capabilities';
import { levelOf } from '../engine/suggestions';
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

/** Look through the chats for new photos and files. Returns what now waits for you. */
export function scanChatFiles(opts: { byYou?: boolean } = {}): Promise<ChatFileItem[]> {
  if (running) return running;
  running = (async () => {
    const state = getStore().getState();
    const cfg = chatFilesConfig();
    if (!cfg.on || !inboxMayRead(state.capabilities, Boolean(opts.byYou)).ok) return [];
    const now = Date.now();
    const files = state.chatFiles || emptyChatFiles();
    const off = new Set(state.privacy.offChats || []);
    const followed = new Set([...(state.privacy.importantChats || []), ...(state.privacy.watchedGroups || []), ...(state.privacy.pickChannels || [])]);
    const level = featureMode(state.capabilities, 'suggestions') === 'off' ? 'off' : levelOf(state.suggestionPrefs, state.persona?.proactive);
    const modeOf = new Map(state.inbox.chats.map((c) => [c.id, filesModeFor(cfg, c, followed.has(c.id), off.has(c.id))]));
    const waOn = Boolean(state.privacy.whatsappEnabled) && whatsappAccess().status === 'ok';
    const tgOn = Boolean(state.privacy.telegramEnabled);
    const firstLook = now - FIRST_LOOK_DAYS * 86400000;
    const since = (c: PrivateChatInfo) => files.cursors[c.id] || firstLook;
    const chats = state.inbox.chats
      .filter((c) => (modeOf.get(c.id) || 'off') !== 'off' && !(modeOf.get(c.id) === 'important' && level === 'off'))
      .filter((c) => c.lastAt > since(c) && !c.lastFromMe)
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

    const sorted = sortFound(found, (id) => modeOf.get(id) || 'off', (id) => kindsFor(cfg, id), level, cfg.autoKeepDocuments);
    const autoKeys = new Set(sorted.auto.map((f) => `${f.source}:${f.chatId}:${f.msgId}`));
    // Merged into the list as it is NOW: what you kept or skipped while this look ran stays decided
    let merged: ReturnType<typeof mergeFound> = { state: files, added: [] };
    getStore().updateState((d) => {
      const cur = d.chatFiles || emptyChatFiles();
      merged = mergeFound(cur, [...sorted.auto, ...sorted.ask], now);
      const cursors = { ...cur.cursors };
      for (const c of chats) cursors[c.id] = now;
      d.chatFiles = { ...merged.state, cursors, lastScan: now };
    });
    tidyChatFiles();
    // Chats set to Auto-save (and documents, if you said so): copied now. What can't be copied yet
    // (WhatsApp still only on the phone) waits like any other.
    const toKeep = merged.added.filter((i) => autoKeys.has(i.key) && keepable(i)).map((i) => i.key);
    if (toKeep.length) await keepChatFiles(toKeep, { auto: true });
    const keptNow = new Set(toKeep);
    return merged.added.filter((i) => !keptNow.has(i.key));
  })().finally(() => {
    running = null;
  });
  return running;
}

/** The mode each chat has now (Inbox → Following), as the scan uses it */
export function chatFilesModes(): (chatId: string) => ChatFilesMode | 'important' {
  const state = getStore().getState();
  const cfg = chatFilesConfig();
  const off = new Set(state.privacy.offChats || []);
  const followed = new Set([...(state.privacy.importantChats || []), ...(state.privacy.watchedGroups || []), ...(state.privacy.pickChannels || [])]);
  const chats = new Map(state.inbox.chats.map((c) => [c.id, c]));
  return (id) => {
    const c = chats.get(id);
    return filesModeFor(cfg, c || { id }, followed.has(id), off.has(id));
  };
}

/** Set aside what waits from chats that no longer want files (see dropUnwanted). Returns how many. */
export function tidyChatFiles(): number {
  const cur = getStore().getState().chatFiles;
  if (!cur?.items.some((i) => i.status === 'new')) return 0;
  const r = dropUnwanted(cur, chatFilesModes());
  if (!r.dropped) return 0;
  getStore().updateState((d) => {
    const now = d.chatFiles || emptyChatFiles();
    d.chatFiles = dropUnwanted(now, chatFilesModes()).state;
  });
  return r.dropped;
}

/** What was saved on its own since a time (for one line in chat) */
export function autoSavedSince(t: number): ChatFileItem[] {
  return chatFilesState().items.filter((i) => i.status === 'kept' && i.auto && (i.decidedAt || 0) >= t);
}

/** Copy (WhatsApp) or download (Telegram) the chosen items into the folder */
export async function keepChatFiles(keys: string[] | 'all', opts: { auto?: boolean } = {}): Promise<{ kept: ChatFileItem[]; waiting: ChatFileItem[]; failed: ChatFileItem[]; permissionBlocked: boolean }> {
  const st = chatFilesState();
  const chosen = keys === 'all' ? pending(st) : st.items.filter((i) => keys.includes(i.key) && i.status !== 'kept');
  const base = chatFilesFolder();
  const kept: ChatFileItem[] = [];
  const waiting: ChatFileItem[] = [];
  const failed: ChatFileItem[] = [];
  let permissionBlocked = false;
  for (const item of chosen) {
    if (!keepable(item)) {
      waiting.push(item);
      continue;
    }
    const localExt = item.localFile ? (path.extname(item.localFile).slice(1) || undefined) : undefined;
    const dest = freeName(savePathFor(item, base, localExt), (p) => fs.existsSync(p));
    try {
      // Verify readability before creating destination folders (avoids empty ghost folders on EPERM/ENOENT)
      if (item.source === 'whatsapp') {
        await fs.promises.access(item.localFile!, fs.constants.R_OK);
      }
      await fs.promises.mkdir(path.dirname(dest), { recursive: true });
      if (item.source === 'whatsapp') await fs.promises.copyFile(item.localFile!, dest, fs.constants.COPYFILE_EXCL);
      else if (!(await telegramDownload(item.chatId, item.msgId, dest))) throw new Error('download failed');
      // Someone else sent it: macOS checks it before anything in it runs
      await markDownloaded(dest);
      kept.push({ ...item, status: 'kept', savedTo: dest, decidedAt: Date.now(), ...(opts.auto ? { auto: true } : {}) });
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code;
      if (code === 'EPERM' || code === 'EACCES') permissionBlocked = true;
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
  return { kept, waiting, failed, permissionBlocked };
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
