/**
 * Apple Contacts, read straight from the address book database on this Mac (read-only).
 *
 * Faster and steadier than asking the Contacts app through osascript (no app launch, no
 * Automation prompt that can sit unseen). macOS lets Hollo read these files once Hollo has
 * Full Disk Access; without it the read fails with EPERM and the caller falls back to the
 * Contacts app. The live files are never opened: a private clone is read and deleted.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';

const APPLE_EPOCH = 978307200;
// ORION_CONTACTS_DIR: tests point this at a folder with sample databases
const ROOT = () => process.env.ORION_CONTACTS_DIR || path.join(os.homedir(), 'Library', 'Application Support', 'AddressBook');

export interface FoundPerson {
  name: string;
  organization: string;
  phones: Array<{ label: string; value: string }>;
  emails: Array<{ label: string; value: string }>;
  birthday: string;
}

/** Every address book database: the local one plus one per account (iCloud, Google…). */
export function contactDatabases(root = ROOT()): string[] {
  const out: string[] = [];
  const add = (p: string) => { if (fs.existsSync(p)) out.push(p); };
  add(path.join(root, 'AddressBook-v22.abcddb'));
  let sources: string[] = [];
  try { sources = fs.readdirSync(path.join(root, 'Sources')); } catch (err) { if (isDenied(err)) throw err; }
  for (const s of sources) add(path.join(root, 'Sources', s, 'AddressBook-v22.abcddb'));
  return out;
}

export function isDenied(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException)?.code;
  return code === 'EPERM' || code === 'EACCES';
}

const clean = (label: unknown) => String(label || '').replace(/[_$!<>]/g, '');

/** People whose name, nickname or company contains `name` (case-insensitive), from one database. */
export function searchContactsDb(file: string, name: string, limit: number): FoundPerson[] {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hollo-ab-'));
  fs.chmodSync(dir, 0o700);
  const copy = path.join(dir, 'ab.sqlite');
  try {
    fs.copyFileSync(file, copy, fs.constants.COPYFILE_FICLONE);
    for (const ext of ['-wal', '-shm']) if (fs.existsSync(file + ext)) fs.copyFileSync(file + ext, copy + ext, fs.constants.COPYFILE_FICLONE);
    const db = new DatabaseSync(copy);
    try {
      const q = `%${name.toLowerCase().replace(/[%_\\]/g, (c) => '\\' + c)}%`;
      const people = db.prepare(`
        SELECT Z_PK AS id, ZFIRSTNAME AS first, ZLASTNAME AS last, ZNICKNAME AS nick, ZORGANIZATION AS org, ZBIRTHDAY AS bday
        FROM ZABCDRECORD
        WHERE (ZFIRSTNAME IS NOT NULL OR ZLASTNAME IS NOT NULL OR ZNICKNAME IS NOT NULL OR ZORGANIZATION IS NOT NULL)
          AND (lower(coalesce(ZFIRSTNAME,'') || ' ' || coalesce(ZLASTNAME,'')) LIKE ? ESCAPE '\\'
            OR lower(coalesce(ZLASTNAME,'') || ' ' || coalesce(ZFIRSTNAME,'')) LIKE ? ESCAPE '\\'
            OR lower(coalesce(ZNICKNAME,'')) LIKE ? ESCAPE '\\'
            OR lower(coalesce(ZORGANIZATION,'')) LIKE ? ESCAPE '\\')
        LIMIT ?`).all(q, q, q, q, limit) as Array<Record<string, unknown>>;
      const phones = db.prepare('SELECT ZLABEL AS label, ZFULLNUMBER AS value FROM ZABCDPHONENUMBER WHERE ZOWNER = ? ORDER BY ZORDERINGINDEX');
      const emails = db.prepare('SELECT ZLABEL AS label, ZADDRESS AS value FROM ZABCDEMAILADDRESS WHERE ZOWNER = ? ORDER BY ZORDERINGINDEX');
      return people.map((p) => {
        const full = [p.first, p.last].filter(Boolean).join(' ') || String(p.nick || p.org || '');
        const bday = typeof p.bday === 'number' ? new Date((p.bday + APPLE_EPOCH) * 1000).toISOString().slice(0, 10) : '';
        return {
          name: full,
          organization: String(p.org || ''),
          phones: (phones.all(p.id as number) as Array<Record<string, unknown>>).filter((r) => r.value).map((r) => ({ label: clean(r.label), value: String(r.value) })),
          emails: (emails.all(p.id as number) as Array<Record<string, unknown>>).filter((r) => r.value).map((r) => ({ label: clean(r.label), value: String(r.value) })),
          birthday: bday,
        };
      });
    } finally {
      db.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Search every address book. Returns null when there is none to read; throws an EPERM error
 * when macOS blocks the files (no Full Disk Access yet).
 */
export function findContactsInDb(name: string, limit: number, root = ROOT()): FoundPerson[] | null {
  const files = contactDatabases(root);
  if (!files.length) return null;
  const seen = new Set<string>();
  const out: FoundPerson[] = [];
  for (const f of files) {
    for (const p of searchContactsDb(f, name, limit)) {
      const key = `${p.name}|${p.phones.map((x) => x.value).join(',')}|${p.emails.map((x) => x.value).join(',')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(p);
      if (out.length >= limit) return out;
    }
  }
  return out;
}
