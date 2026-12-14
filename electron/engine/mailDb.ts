/**
 * Apple Mail's inbox, read straight from Mail's own index on this Mac (read-only).
 *
 * Asking the Mail app message by message takes longer than a minute on a big mailbox. The index
 * ("Envelope Index") has the sender, subject, date and a short preview of every message. macOS lets
 * Hollo read it once Hollo has Full Disk Access; without it the read fails with EPERM and the caller
 * asks the Mail app. The live file is never opened: a private clone is read and deleted.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';

export interface DbMail { from: string; subject: string; date: string; unread: boolean; preview: string }

// HOLLO_MAIL_DIR: tests point this at a folder with a sample index
const ROOT = () => process.env.HOLLO_MAIL_DIR || path.join(os.homedir(), 'Library', 'Mail');

/** The index of the newest Mail version on this Mac (V10, V11…), or null when Mail was never set up */
export function mailIndexFile(root = ROOT()): string | null {
  let names: string[];
  try {
    names = fs.readdirSync(root);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
  const versions = names.filter((n) => /^V\d+$/.test(n)).sort((a, b) => Number(b.slice(1)) - Number(a.slice(1)));
  for (const v of versions) {
    const file = path.join(root, v, 'MailData', 'Envelope Index');
    if (fs.existsSync(file)) return file;
  }
  return null;
}

/** "imap://…/INBOX", "ews://…/Inbox", "imap://…/INBOX/" — not "…/INBOX/Receipts" */
export function isInboxUrl(url: string): boolean {
  let p = url;
  try { p = decodeURIComponent(url); } catch { /* keep as written */ }
  return /\/inbox\/?$/i.test(p);
}

const text = (v: unknown): string =>
  (typeof v === 'string' ? v : v instanceof Uint8Array ? Buffer.from(v).toString('utf8') : '').replace(/\s+/g, ' ').trim();

/** Newest first. Null when there is no index; throws when it can't be read or has a layout Hollo doesn't know. */
export function readMailDb(count: number, unreadOnly: boolean, root = ROOT()): DbMail[] | null {
  const file = mailIndexFile(root);
  if (!file) return null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hollo-mail-'));
  fs.chmodSync(dir, 0o700);
  const copy = path.join(dir, 'mail.sqlite');
  try {
    fs.copyFileSync(file, copy, fs.constants.COPYFILE_FICLONE);
    if (fs.existsSync(`${file}-wal`)) fs.copyFileSync(`${file}-wal`, `${copy}-wal`, fs.constants.COPYFILE_FICLONE);
    const db = new DatabaseSync(copy);
    try {
      const columns = (table: string) => new Set((db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((c) => c.name));
      const m = columns('messages');
      for (const c of ['sender', 'subject', 'date_received', 'mailbox', 'read']) if (!m.has(c)) throw new Error(`Mail's index has no messages.${c}`);
      const inboxes = (db.prepare('SELECT ROWID AS id, url FROM mailboxes').all() as Array<{ id: number; url: string }>)
        .filter((b) => isInboxUrl(String(b.url || ''))).map((b) => Number(b.id));
      if (!inboxes.length) throw new Error("Mail's index has no inbox");
      const ids = inboxes.join(',');
      // Gmail keeps every message in All Mail, and marks the inbox ones with a label
      const l = columns('labels');
      const labelled = l.has('message_id') && l.has('mailbox_id') ? ` OR m.ROWID IN (SELECT message_id FROM labels WHERE mailbox_id IN (${ids}))` : '';
      const summaries = m.has('summary') && columns('summaries').has('summary');
      const rows = db.prepare(`
        SELECT a.address AS address, a.comment AS name, ${m.has('subject_prefix') ? 'm.subject_prefix' : "''"} AS prefix, s.subject AS subject,
               m.date_received AS at, m.read AS read, ${summaries ? 'y.summary' : "''"} AS preview
        FROM messages m
        LEFT JOIN addresses a ON a.ROWID = m.sender
        LEFT JOIN subjects s ON s.ROWID = m.subject
        ${summaries ? 'LEFT JOIN summaries y ON y.ROWID = m.summary' : ''}
        WHERE (m.mailbox IN (${ids})${labelled})${m.has('deleted') ? ' AND coalesce(m.deleted, 0) = 0' : ''}${unreadOnly ? ' AND coalesce(m.read, 0) = 0' : ''}
        ORDER BY m.date_received DESC LIMIT ?`).all(count) as Array<Record<string, unknown>>;
      return rows.filter((r) => Number(r.at) > 0).map((r) => {
        const name = text(r.name);
        const address = text(r.address);
        return {
          from: name && address && name !== address ? `${name} <${address}>` : address || name,
          subject: `${typeof r.prefix === 'string' ? r.prefix : ''}${text(r.subject)}`.trim(),
          date: new Date(Number(r.at) * 1000).toISOString(),
          unread: !Number(r.read),
          preview: text(r.preview).slice(0, 400),
        };
      });
    } finally {
      db.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
