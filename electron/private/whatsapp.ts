/**
 * WhatsApp on this computer — read-only.
 *
 * The WhatsApp desktop app keeps your chats in a local database (ChatStorage.sqlite in its
 * app-group folder). Hollo makes a private copy-on-write clone of it, reads the clone, and deletes
 * it. It never writes to WhatsApp's files, never talks to WhatsApp's servers and never adds a
 * linked device. macOS only allows this after you give Hollo "Full Disk Access".
 *
 * PRIVACY: anything returned from here is private. Callers must only hand it to local models
 * (routeAndExecute with privateData: true / quickLocalComplete) — never to a cloud model or a web search.
 */
import { app } from 'electron';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import { PrivateChatInfo } from '../types';
import { MessageSource } from './source';
import { hostAppName } from '../hostApp';
import { cloneSqliteSync } from '../engine/cloneFile';

const CONTAINER = path.join(os.homedir(), 'Library', 'Group Containers', 'group.net.whatsapp.WhatsApp.shared');
// ORION_WA_DB: tests point this at a sample database
const DB = process.env.ORION_WA_DB || path.join(CONTAINER, 'ChatStorage.sqlite');
/** Core Data stores dates as seconds since 2001-01-01 */
const APPLE_EPOCH = 978307200;

export type WaAccess = 'ok' | 'needs_access' | 'not_installed' | 'error';

/** A chat (id = WhatsApp id: phone@s.whatsapp.net or group@g.us), plus whether you archived it */
export type WaChat = PrivateChatInfo & { archived: boolean };

export interface WaMessage {
  at: number;
  fromMe: boolean;
  sender: string;
  text: string;
}

export function whatsappAccess(): { status: WaAccess; detail: string } {
  // Only WhatsApp for Mac keeps a readable copy of the chats; the Windows app's is encrypted
  if (process.platform !== 'darwin') return { status: 'not_installed', detail: 'Reading WhatsApp works with WhatsApp for Mac only, for now' };
  if (!process.env.ORION_WA_DB && !fs.existsSync(CONTAINER) && !fs.existsSync('/Applications/WhatsApp.app')) {
    return { status: 'not_installed', detail: 'WhatsApp for Mac is not installed' };
  }
  try {
    fs.accessSync(DB, fs.constants.R_OK);
    return { status: 'ok', detail: 'Reading WhatsApp on this computer (read-only)' };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'EPERM' || code === 'EACCES') {
      const appLabel = hostAppName() === 'Hollo' ? 'Hollo' : `Hollo (“${hostAppName()}”)`;
      return {
        status: 'needs_access',
        detail: `macOS is blocking access — give ${appLabel} Full Disk Access (if already enabled after an update, remove it with “–”, add it back with “+”, and reopen)`,
      };
    }
    if (code === 'ENOENT') return { status: 'error', detail: 'WhatsApp has no chats on this computer yet — open it and sign in' };
    return { status: 'error', detail: (err as Error).message };
  }
}

const toMs = (v: unknown): number => (typeof v === 'number' && v > 0 ? Math.round((v + APPLE_EPOCH) * 1000) : 0);

const MEDIA: Record<number, string> = {
  1: '[photo]',
  2: '[video]',
  3: '[voice message]',
  4: '[contact]',
  5: '[location]',
  8: '[document]',
  11: '[GIF]',
  15: '[sticker]',
};
/** Message types that are system notices ("X joined", "security code changed"…) — not conversation */
const SYSTEM_TYPES = [6, 10];

function isHiddenJid(jid: string): boolean {
  return !jid || jid === 'status@broadcast' || jid.endsWith('@status') || jid.endsWith('@newsletter') || jid.endsWith('@broadcast');
}

/**
 * What WhatsApp's files look like now (which file, size, time of the last write), without reading
 * them: the same stamp means no new messages. Null when they can't be looked at. Take it BEFORE
 * reading, so a message that comes in during the read gives a new stamp the next time.
 */
export function whatsappStamp(): string | null {
  const one = (file: string) => {
    const s = fs.statSync(file, { bigint: true });
    return `${s.ino}:${s.size}:${s.mtimeNs}`;
  };
  try {
    const main = one(DB);
    try {
      return `${main}|${one(`${DB}-wal`)}`;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      return `${main}|-`;
    }
  } catch {
    return null;
  }
}

type Cols = (table: string) => Set<string>;
let shared: { db: DatabaseSync; cols: Cols } | null = null;

/** Several reads in a row from one clone. `fn` must not be async: the clone is gone when it returns. */
export function withOneWhatsappCopy<T>(fn: () => T): T {
  return withDb((db, cols) => {
    const before = shared;
    shared = { db, cols };
    try {
      return fn();
    } finally {
      shared = before;
    }
  });
}

/**
 * Open a private clone of WhatsApp's database (APFS clone: instant, no extra space), run `fn`,
 * delete the clone. The live files are only ever read.
 */
function withDb<T>(fn: (db: DatabaseSync, cols: Cols) => T): T {
  if (shared) return fn(shared.db, shared.cols);
  const dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'orion-wa-'));
  fs.chmodSync(dir, 0o700);
  const copy = path.join(dir, 'chat.sqlite');
  try {
    cloneSqliteSync(DB, copy);
    const db = new DatabaseSync(copy);
    const cache = new Map<string, Set<string>>();
    const cols = (table: string) => {
      if (!cache.has(table)) {
        const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
        cache.set(table, new Set(rows.map((r) => r.name)));
      }
      return cache.get(table)!;
    };
    try {
      return fn(db, cols);
    } finally {
      db.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** All chats with their last real message — names, times, unread counts. No message text. */
export function readChats(): WaChat[] {
  return withDb((db, cols) => {
    const s = cols('ZWACHATSESSION');
    const pick = (c: string, alias: string, fallback = 'NULL') => `${s.has(c) ? c : fallback} AS ${alias}`;
    const sessions = db
      .prepare(
        `SELECT Z_PK AS pk, ZCONTACTJID AS jid, ${pick('ZPARTNERNAME', 'name')}, ${pick('ZUNREADCOUNT', 'unread', '0')},
                ${pick('ZARCHIVED', 'archived', '0')}, ${pick('ZREMOVED', 'removed', '0')}, ${pick('ZHIDDEN', 'hidden', '0')}
         FROM ZWACHATSESSION`
      )
      .all() as Array<{ pk: number; jid: string; name: string | null; unread: number; archived: number; removed: number; hidden: number }>;
    const last = db
      .prepare(
        `SELECT ZCHATSESSION AS cs, ZISFROMME AS fromMe, MAX(ZMESSAGEDATE) AS d
         FROM ZWAMESSAGE WHERE COALESCE(ZMESSAGETYPE, 0) NOT IN (${SYSTEM_TYPES.join(',')})
         GROUP BY ZCHATSESSION`
      )
      .all() as Array<{ cs: number; fromMe: number; d: number }>;
    const lastBy = new Map(last.map((r) => [r.cs, r]));
    return sessions
      .filter((r) => !isHiddenJid(r.jid || '') && !r.removed && !r.hidden)
      .map((r) => {
        const l = lastBy.get(r.pk);
        return {
          id: r.jid,
          source: 'whatsapp' as const,
          name: (r.name || '').trim() || r.jid.split('@')[0],
          isGroup: r.jid.endsWith('@g.us'),
          unread: Math.max(0, Number(r.unread) || 0),
          archived: Boolean(r.archived),
          lastAt: toMs(l?.d),
          lastFromMe: Boolean(l?.fromMe),
        };
      })
      .filter((c) => c.lastAt > 0)
      .sort((a, b) => b.lastAt - a.lastAt);
  });
}

/** Recent messages of one chat (oldest first). Text stays on this computer. */
export function readMessages(chatId: string, opts: { sinceMs?: number; limit?: number; fromSince?: boolean } = {}): WaMessage[] {
  return withDb((db, cols) => {
    const m = cols('ZWAMESSAGE');
    const g = cols('ZWAGROUPMEMBER');
    const hasPush = cols('ZWAPROFILEPUSHNAME').has('ZPUSHNAME');
    const media = cols('ZWAMEDIAITEM');
    const session = db.prepare('SELECT Z_PK AS pk, ZPARTNERNAME AS name FROM ZWACHATSESSION WHERE ZCONTACTJID = ?').get(chatId) as
      | { pk: number; name: string | null }
      | undefined;
    if (!session) return [];
    const since = opts.sinceMs ? opts.sinceMs / 1000 - APPLE_EPOCH : 0;
    const memberName = g.has('ZCONTACTNAME')
      ? `(SELECT COALESCE(NULLIF(gm.ZCONTACTNAME, ''), ${g.has('ZFIRSTNAME') ? "NULLIF(gm.ZFIRSTNAME, '')," : ''} gm.ZMEMBERJID) FROM ZWAGROUPMEMBER gm WHERE gm.Z_PK = m.ZGROUPMEMBER)`
      : 'NULL';
    const pushName = hasPush ? '(SELECT p.ZPUSHNAME FROM ZWAPROFILEPUSHNAME p WHERE p.ZJID = m.ZFROMJID)' : 'NULL';
    // WhatsApp for Mac stores attached photo/video captions in the media item instead of ZTEXT.
    const caption = m.has('ZMEDIAITEM') && media.has('Z_PK') && media.has('ZTITLE')
      ? 'CASE WHEN m.ZMESSAGETYPE IN (1, 2, 11) THEN (SELECT i.ZTITLE FROM ZWAMEDIAITEM i WHERE i.Z_PK = m.ZMEDIAITEM) END'
      : 'NULL';
    const rows = db
      .prepare(
        `SELECT m.ZISFROMME AS fromMe, m.ZMESSAGEDATE AS d, m.ZTEXT AS text, ${caption} AS caption, COALESCE(m.ZMESSAGETYPE, 0) AS type,
                ${m.has('ZGROUPMEMBER') ? memberName : 'NULL'} AS member, ${m.has('ZFROMJID') ? pushName : 'NULL'} AS push
         FROM ZWAMESSAGE m
         WHERE m.ZCHATSESSION = ? AND m.ZMESSAGEDATE > ? AND COALESCE(m.ZMESSAGETYPE, 0) NOT IN (${SYSTEM_TYPES.join(',')})
         ORDER BY m.ZMESSAGEDATE ${opts.fromSince ? 'ASC' : 'DESC'} LIMIT ?`
      )
      .all(session.pk, since, Math.min(500, opts.limit || 60)) as Array<{
      fromMe: number;
      d: number;
      text: string | null;
      caption: string | null;
      type: number;
      member: string | null;
      push: string | null;
    }>;
    const partner = (session.name || '').trim() || chatId.split('@')[0];
    return (opts.fromSince ? rows : rows.reverse())
      .map((r) => ({
        at: toMs(r.d),
        fromMe: Boolean(r.fromMe),
        sender: r.fromMe ? 'Me' : chatId.endsWith('@g.us') ? (r.member || r.push || 'Someone').split('@')[0] : partner,
        text: r.text?.trim() || r.caption?.trim() || MEDIA[r.type] || '[message]',
      }));
  });
}

export const whatsappSource: MessageSource = {
  id: 'whatsapp',
  label: 'WhatsApp',
  async access() {
    const a = whatsappAccess();
    return { status: a.status, detail: a.detail };
  },
  async readChats() {
    return readChats()
      .filter((c) => !c.archived)
      .map(({ archived: _a, ...c }) => c);
  },
  async readMessages(chatId, opts) {
    return readMessages(chatId, opts);
  },
};

// ---------- Photos and files people sent (Chat files plugin) ----------

export interface WaMediaFound {
  pk: number;
  chatId: string;
  at: number;
  sender: string;
  kind: 'photo' | 'video' | 'document';
  name?: string;
  size: number;
  caption?: string;
  /** Where WhatsApp for Mac keeps the file, when it downloaded it to this Mac */
  file?: string;
}

/** WhatsApp for Mac keeps media under Message/ in its group folder; older versions at the root */
export function whatsappMediaFile(rel: string | null | undefined): string | undefined {
  if (!rel) return undefined;
  const clean = rel.replace(/^\/+/, '');
  if (clean.split('/').includes('..')) return undefined;
  for (const base of [path.join(CONTAINER, 'Message'), CONTAINER]) {
    const full = path.join(base, clean);
    if (fs.existsSync(full)) return full;
  }
  return undefined;
}

/** Photos, videos and documents others sent in these chats after `sinceMs`, newest first */
export function whatsappMedia(chatIds: string[], sinceMs: number, limit = 300): WaMediaFound[] {
  if (!chatIds.length) return [];
  return withDb((db, cols) => {
    const m = cols('ZWAMESSAGE');
    const media = cols('ZWAMEDIAITEM');
    if (!m.has('ZMEDIAITEM') || !media.has('ZMEDIALOCALPATH')) return [];
    const g = cols('ZWAGROUPMEMBER');
    const memberName = m.has('ZGROUPMEMBER') && g.has('ZCONTACTNAME')
      ? `(SELECT COALESCE(NULLIF(gm.ZCONTACTNAME, ''), gm.ZMEMBERJID) FROM ZWAGROUPMEMBER gm WHERE gm.Z_PK = m.ZGROUPMEMBER)`
      : 'NULL';
    const since = sinceMs ? sinceMs / 1000 - APPLE_EPOCH : 0;
    const rows = db
      .prepare(
        `SELECT m.Z_PK AS pk, m.ZMESSAGEDATE AS d, COALESCE(m.ZMESSAGETYPE, 0) AS type, s.ZCONTACTJID AS jid, s.ZPARTNERNAME AS partner,
                i.ZMEDIALOCALPATH AS rel, ${media.has('ZFILESIZE') ? 'i.ZFILESIZE' : '0'} AS size, ${media.has('ZTITLE') ? 'i.ZTITLE' : 'NULL'} AS title,
                ${memberName} AS member
         FROM ZWAMESSAGE m JOIN ZWAMEDIAITEM i ON i.Z_PK = m.ZMEDIAITEM JOIN ZWACHATSESSION s ON s.Z_PK = m.ZCHATSESSION
         WHERE COALESCE(m.ZISFROMME, 0) = 0 AND m.ZMESSAGETYPE IN (1, 2, 8) AND m.ZMESSAGEDATE > ?
           AND s.ZCONTACTJID IN (${chatIds.map(() => '?').join(',')})
         ORDER BY m.ZMESSAGEDATE DESC LIMIT ?`
      )
      .all(since, ...chatIds, limit) as Array<{ pk: number; d: number; type: number; jid: string; partner: string | null; rel: string | null; size: number | null; title: string | null; member: string | null }>;
    return rows.map((r) => {
      const kind = r.type === 1 ? 'photo' as const : r.type === 2 ? 'video' as const : 'document' as const;
      const partner = (r.partner || '').trim() || r.jid.split('@')[0];
      const file = whatsappMediaFile(r.rel);
      return {
        pk: r.pk,
        chatId: r.jid,
        at: toMs(r.d),
        sender: r.jid.endsWith('@g.us') ? (r.member || 'Someone').split('@')[0] : partner,
        kind,
        // A document's title is its file name; a photo's title is its caption
        ...(kind === 'document' && r.title ? { name: r.title } : {}),
        ...(kind !== 'document' && r.title?.trim() ? { caption: r.title.trim() } : {}),
        size: Number(r.size) || 0,
        ...(file ? { file } : {}),
      };
    });
  });
}
