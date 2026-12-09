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
export function searchContactsDb(file: string, name: string, limit: number, exact = false): Array<FoundPerson & { exactHit: boolean }> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hollo-ab-'));
  fs.chmodSync(dir, 0o700);
  const copy = path.join(dir, 'ab.sqlite');
  try {
    fs.copyFileSync(file, copy, fs.constants.COPYFILE_FICLONE);
    for (const ext of ['-wal', '-shm']) if (fs.existsSync(file + ext)) fs.copyFileSync(file + ext, copy + ext, fs.constants.COPYFILE_FICLONE);
    const db = new DatabaseSync(copy);
    try {
      // exact: the whole first name, nickname or full name ("Dad" must not match "Daddario")
      const q = exact ? name.toLowerCase().replace(/[%_\\]/g, (c) => '\\' + c) : `%${name.toLowerCase().replace(/[%_\\]/g, (c) => '\\' + c)}%`;
      const people = db.prepare(`
        SELECT Z_PK AS id, ZFIRSTNAME AS first, ZLASTNAME AS last, ZNICKNAME AS nick, ZORGANIZATION AS org, ZBIRTHDAY AS bday
        FROM ZABCDRECORD
        WHERE (ZFIRSTNAME IS NOT NULL OR ZLASTNAME IS NOT NULL OR ZNICKNAME IS NOT NULL OR ZORGANIZATION IS NOT NULL)
          AND (lower(coalesce(ZFIRSTNAME,'') || ' ' || coalesce(ZLASTNAME,'')) LIKE ? ESCAPE '\\'
            OR lower(coalesce(ZLASTNAME,'') || ' ' || coalesce(ZFIRSTNAME,'')) LIKE ? ESCAPE '\\'
            OR lower(coalesce(ZNICKNAME,'')) LIKE ? ESCAPE '\\'
            OR lower(coalesce(ZORGANIZATION,'')) LIKE ? ESCAPE '\\'
            OR (? AND (lower(coalesce(ZFIRSTNAME,'')) = ? OR lower(coalesce(ZLASTNAME,'')) = ?)))
        LIMIT ?`).all(q, q, q, exact ? '\u0001' : q, exact ? 1 : 0, name.toLowerCase(), name.toLowerCase(), limit) as Array<Record<string, unknown>>;
      const phones = db.prepare('SELECT ZLABEL AS label, ZFULLNUMBER AS value FROM ZABCDPHONENUMBER WHERE ZOWNER = ? ORDER BY ZORDERINGINDEX');
      const emails = db.prepare('SELECT ZLABEL AS label, ZADDRESS AS value FROM ZABCDEMAILADDRESS WHERE ZOWNER = ? ORDER BY ZORDERINGINDEX');
      return people.map((p) => {
        const full = [p.first, p.last].filter(Boolean).join(' ') || String(p.nick || p.org || '');
        const bday = typeof p.bday === 'number' ? new Date((p.bday + APPLE_EPOCH) * 1000).toISOString().slice(0, 10) : '';
        const n = name.toLowerCase();
        const exactHit = [p.first, p.last, p.nick, full].some((v) => typeof v === 'string' && v.toLowerCase() === n);
        return {
          exactHit,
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
/**
 * Family words people use for a contact, in English and Hebrew. "Email Dad" should find the card
 * saved as "אבא" (and the other way round). Each group is tried after the exact name.
 */
const KIN: string[][] = [
  ['dad', 'daddy', 'father', 'papa', 'אבא', 'אבי', 'אבוש'],
  ['mom', 'mum', 'mommy', 'mummy', 'mother', 'mama', 'אמא', 'אמי', 'אמוש', 'ima'],
  ['grandpa', 'grandfather', 'granddad', 'saba', 'סבא'],
  ['grandma', 'grandmother', 'granny', 'nana', 'savta', 'סבתא'],
  ['wife', 'אשתי', 'אישתי'],
  ['husband', 'בעלי'],
  ['brother', 'אחי'],
  ['sister', 'אחותי'],
];

/** The name itself, then the other words for the same family member ("my dad" → dad, father, אבא…). */
export function nameVariants(name: string): string[] {
  const bare = name.trim().toLowerCase().replace(/^(my|the)\s+/, '').replace(/^ה(?=[א-ת])/, '');
  const group = KIN.find((g) => g.includes(bare));
  return [...new Set([name.trim(), ...(group || [])])];
}

export function findContactsInDb(name: string, limit: number, root = ROOT()): FoundPerson[] | null {
  const files = contactDatabases(root);
  if (!files.length) return null;
  const seen = new Set<string>();
  const out: Array<FoundPerson & { exactHit: boolean; viaTyped: boolean }> = [];
  for (const variant of nameVariants(name)) {
    // When someone is called exactly what was typed (a card "Dad"), the other family words aren't needed
    if (variant !== name.trim() && out.some((p) => p.viaTyped && p.exactHit)) break;
    for (const f of files) {
      for (const p of searchContactsDb(f, variant, limit, variant !== name.trim())) {
        const key = `${p.name}|${p.phones.map((x) => x.value).join(',')}|${p.emails.map((x) => x.value).join(',')}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ ...p, viaTyped: variant === name.trim() });
      }
    }
  }
  // Someone whose name or nickname IS the word wins over names that merely contain it ("Dad" vs "Daddario")
  const best = out.some((p) => p.exactHit) ? out.filter((p) => p.exactHit) : out;
  return best.slice(0, limit).map(({ exactHit: _x, viaTyped: _y, ...p }) => p);
}
