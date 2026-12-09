/**
 * Chat files (a plugin from the store): photos, videos and documents people send you on WhatsApp
 * and Telegram, gathered in one list. For each one you choose: keep it (a copy goes to a folder on
 * this computer, by app and chat) or skip it. Nothing is copied before you choose, unless you
 * turned on "keep documents on their own".
 *
 * - Telegram (Mac and Windows): your own account, read on this computer; a kept file is downloaded.
 * - WhatsApp (Mac only): WhatsApp for Mac's own copy. Only what it already downloaded to this Mac
 *   can be kept; the rest waits ("open the chat in WhatsApp on this Mac to download it").
 *
 * This file is the pure part (what is new, where it goes, its name), tested in
 * scripts/test-chat-files.cjs. Reading the chats is electron/private/chatFilesRunner.ts.
 * PRIVACY: names, captions and senders are private: only local models see them.
 */
import path from 'path';

export type ChatFileKind = 'photo' | 'video' | 'document';

export interface ChatFileItem {
  /** "<source>:<chatId>:<message id>" */
  key: string;
  source: 'whatsapp' | 'telegram';
  chatId: string;
  chatName: string;
  /** Telegram message id / WhatsApp message row */
  msgId: number;
  at: number;
  sender: string;
  kind: ChatFileKind;
  name?: string;
  size: number;
  caption?: string;
  mime?: string;
  /** WhatsApp: the file WhatsApp for Mac downloaded (absent = only on the phone so far) */
  localFile?: string;
  status: 'new' | 'kept' | 'skipped';
  /** Where the kept copy is */
  savedTo?: string;
  decidedAt?: number;
}

export interface ChatFilesState {
  items: ChatFileItem[];
  /** Last look per chat (ms) */
  cursors: Record<string, number>;
  lastScan?: number;
}

export interface ChatFilesConfig {
  /** Folder for kept files; default ~/Hollo Chat Files */
  folder?: string;
  /** Look on its own every few hours (default on) */
  autoScan?: boolean;
  everyHours?: number;
  /** Which kinds to bring up (default photos + documents; videos off: they are big) */
  kinds?: ChatFileKind[];
  /** Also channels (default off: channels post a lot) */
  channels?: boolean;
  /** Keep documents without asking (default off: everything asks) */
  autoKeepDocuments?: boolean;
}

export const DEFAULT_KINDS: ChatFileKind[] = ['photo', 'document'];
/** First look goes back this far */
export const FIRST_LOOK_DAYS = 7;
/** Skipped and kept entries are forgotten after this */
const FORGET_DAYS = 45;
const MAX_ITEMS = 600;

export const emptyChatFiles = (): ChatFilesState => ({ items: [], cursors: {} });

export function readConfig(raw: Record<string, unknown> | undefined): Required<Omit<ChatFilesConfig, 'folder'>> & { folder?: string } {
  const c = (raw || {}) as ChatFilesConfig;
  const kinds = Array.isArray(c.kinds) ? c.kinds.filter((k): k is ChatFileKind => k === 'photo' || k === 'video' || k === 'document') : DEFAULT_KINDS;
  const every = Number(c.everyHours);
  return {
    folder: typeof c.folder === 'string' && c.folder.trim() ? c.folder.trim() : undefined,
    autoScan: c.autoScan !== false,
    everyHours: Number.isFinite(every) && every >= 1 ? Math.min(every, 48) : 3,
    kinds: kinds.length ? kinds : DEFAULT_KINDS,
    channels: c.channels === true,
    autoKeepDocuments: c.autoKeepDocuments === true,
  };
}

export const itemKey = (source: string, chatId: string, msgId: number) => `${source}:${chatId}:${msgId}`;

/** Add what was found; what is already listed (kept, skipped or waiting) stays as it is */
export function mergeFound(state: ChatFilesState, found: Array<Omit<ChatFileItem, 'status' | 'key'>>, now = Date.now()): { state: ChatFilesState; added: ChatFileItem[] } {
  const known = new Map(state.items.map((i) => [i.key, i]));
  const added: ChatFileItem[] = [];
  for (const f of found) {
    const key = itemKey(f.source, f.chatId, f.msgId);
    const had = known.get(key);
    if (had) {
      // WhatsApp may have downloaded it since the last look
      if (!had.localFile && f.localFile) known.set(key, { ...had, localFile: f.localFile, size: f.size || had.size });
      continue;
    }
    const item: ChatFileItem = { ...f, key, status: 'new' };
    known.set(key, item);
    added.push(item);
  }
  const forgetBefore = now - FORGET_DAYS * 86400000;
  const items = [...known.values()]
    .filter((i) => i.status === 'new' || (i.decidedAt ?? i.at) > forgetBefore)
    .sort((a, b) => b.at - a.at)
    .slice(0, MAX_ITEMS);
  return { state: { ...state, items }, added };
}

/** A name safe on Mac and Windows */
export function safeName(s: string, max = 80): string {
  const clean = String(s || '').replace(/[<>:"/\\|?*\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^[. ]+|[. ]+$/g, '');
  return (clean || 'file').slice(0, max).trim();
}

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/heic': 'heic', 'image/webp': 'webp', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'application/pdf': 'pdf' };

/** ~/Hollo Chat Files/WhatsApp/Dana/2026-12-08 Dana - contract.pdf */
export function savePathFor(item: ChatFileItem, base: string, localExt?: string, paths: typeof path.posix = path): string {
  const d = new Date(item.at);
  const pad = (n: number) => String(n).padStart(2, '0');
  const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const app = item.source === 'whatsapp' ? 'WhatsApp' : 'Telegram';
  const given = item.name ? safeName(item.name) : '';
  const givenExt = (given.match(/\.([a-z0-9]{1,5})$/i) || [])[1];
  const ext = givenExt || localExt || (item.mime && EXT[item.mime]) || (item.kind === 'photo' ? 'jpg' : item.kind === 'video' ? 'mp4' : 'bin');
  const stem = given ? given.replace(/\.[a-z0-9]{1,5}$/i, '') : `${item.kind === 'photo' ? 'Photo' : item.kind === 'video' ? 'Video' : 'File'} ${pad(d.getHours())}.${pad(d.getMinutes())}`;
  const file = `${day} ${safeName(item.sender, 30)} - ${safeName(stem, 60)}.${ext.toLowerCase()}`;
  return paths.join(base, app, safeName(item.chatName, 60), file);
}

/** "file.pdf" taken → "file (2).pdf" */
export function freeName(p: string, exists: (p: string) => boolean): string {
  if (!exists(p)) return p;
  const m = p.match(/^(.*?)(\.[^./\\]+)?$/)!;
  for (let n = 2; n < 1000; n++) {
    const next = `${m[1]} (${n})${m[2] || ''}`;
    if (!exists(next)) return next;
  }
  return `${m[1]} (${Date.now()})${m[2] || ''}`;
}

/** Can this one be kept now? WhatsApp needs the Mac's own copy */
export function keepable(item: ChatFileItem): boolean {
  return item.source === 'telegram' || Boolean(item.localFile);
}

export function pending(state: ChatFilesState): ChatFileItem[] {
  return state.items.filter((i) => i.status === 'new');
}

export function shouldScan(lastScan: number | undefined, everyHours: number, now = Date.now()): boolean {
  return !lastScan || now - lastScan >= everyHours * 3600000;
}

/** "3 photos and 2 documents from Family, Dana" */
export function summaryText(items: ChatFileItem[]): string {
  const n = (k: ChatFileKind) => items.filter((i) => i.kind === k).length;
  const parts = [
    n('photo') && `${n('photo')} photo${n('photo') === 1 ? '' : 's'}`,
    n('video') && `${n('video')} video${n('video') === 1 ? '' : 's'}`,
    n('document') && `${n('document')} document${n('document') === 1 ? '' : 's'}`,
  ].filter(Boolean) as string[];
  const chats = [...new Set(items.map((i) => i.chatName))];
  const what = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0] || 'nothing';
  return `${what} from ${chats.slice(0, 3).join(', ')}${chats.length > 3 ? ` and ${chats.length - 3} more` : ''}`;
}

/** For a local model: what waits, one line each, with the key to keep or skip it */
export function itemsForModel(items: ChatFileItem[]): string {
  return items
    .slice(0, 40)
    .map((i) => `- key ${i.key}: ${i.kind}${i.name ? ` "${i.name}"` : ''} from ${i.sender} in ${i.chatName} (${i.source}), ${new Date(i.at).toISOString().slice(0, 16).replace('T', ' ')}${i.caption ? `, caption: ${i.caption.slice(0, 80)}` : ''}${keepable(i) ? '' : ' (only on the phone so far)'}`)
    .join('\n');
}
