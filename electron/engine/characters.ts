/**
 * Your own characters and clothes on disk: <app home>/characters/<id>.json and
 * <app home>/characters/wardrobe/<id>.json. Plain files, so they work in the installed app on Mac
 * and Windows, can be copied to another computer, and a broken one is skipped instead of breaking
 * the rest. What a file may hold is characterData.ts.
 */
import fs from 'fs';
import path from 'path';
import { CHARACTER_LIMITS, cleanCharacter, cleanWardrobeItem, slugId, type UserCharacter, type WardrobeItem } from './characterData';

export interface CharacterLibrary {
  characters: UserCharacter[];
  wardrobe: WardrobeItem[];
  /** Where they are kept, with the home folder written as ~ */
  folder: string;
}

const ID = /^[a-z0-9][a-z0-9-]{1,40}$/;

function readJsonFiles(dir: string, max: number): Array<{ id: string; data: unknown }> {
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir).filter((n) => n.endsWith('.json')).sort().slice(0, max);
  } catch {
    return [];
  }
  const out: Array<{ id: string; data: unknown }> = [];
  for (const name of names) {
    const id = name.slice(0, -5);
    if (!ID.test(id)) continue;
    try {
      const raw = fs.readFileSync(path.join(dir, name), 'utf-8');
      if (raw.length > CHARACTER_LIMITS.imageBytes * 3) continue;
      out.push({ id, data: JSON.parse(raw) });
    } catch {
      // a broken file is skipped; the others still load
    }
  }
  return out;
}

function writeJson(file: string, data: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

export function listCharacterLibrary(dir: string, home = ''): CharacterLibrary {
  const characters = readJsonFiles(dir, CHARACTER_LIMITS.characters)
    .map(({ id, data }) => cleanCharacter(data, id))
    .filter((c): c is UserCharacter => Boolean(c))
    .map((c, i, all) => (all.findIndex((o) => o.id === c.id) === i ? c : null))
    .filter((c): c is UserCharacter => Boolean(c));
  const wardrobe = readJsonFiles(path.join(dir, 'wardrobe'), CHARACTER_LIMITS.items)
    .map(({ id, data }) => {
      const item = cleanWardrobeItem(data, id);
      return item ? { ...item, id } : null; // the file name is the id the looks point at
    })
    .filter((w): w is WardrobeItem => Boolean(w));
  return { characters, wardrobe, folder: home && dir.startsWith(home) ? `~${dir.slice(home.length)}` : dir };
}

export function saveUserCharacter(dir: string, input: unknown): { ok: boolean; character?: UserCharacter; error?: string } {
  const lib = listCharacterLibrary(dir);
  const given = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const keepId = typeof given.id === 'string' && ID.test(given.id) && lib.characters.some((c) => c.id === given.id) ? given.id : undefined;
  const c = cleanCharacter({ ...given, id: keepId });
  if (!c) return { ok: false, error: 'A character needs a name and a look.' };
  if (!keepId) {
    if (lib.characters.length >= CHARACTER_LIMITS.characters) return { ok: false, error: `You can keep up to ${CHARACTER_LIMITS.characters} characters.` };
    c.id = slugId(c.name, lib.characters.map((o) => o.id));
  }
  c.createdAt = c.createdAt || new Date().toISOString();
  writeJson(path.join(dir, `${c.id}.json`), c);
  return { ok: true, character: c };
}

export function saveWardrobeItem(dir: string, input: unknown): { ok: boolean; item?: WardrobeItem; error?: string } {
  const lib = listCharacterLibrary(dir);
  const given = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const keepId = typeof given.id === 'string' && ID.test(given.id) && lib.wardrobe.some((w) => w.id === given.id) ? given.id : undefined;
  const item = cleanWardrobeItem({ ...given, id: keepId });
  if (!item) return { ok: false, error: 'Pick a tee, a jersey or a cap.' };
  if (!keepId) {
    if (lib.wardrobe.length >= CHARACTER_LIMITS.items) return { ok: false, error: `You can keep up to ${CHARACTER_LIMITS.items} things to wear.` };
    item.id = slugId(item.name, lib.wardrobe.map((w) => w.id));
  }
  const { source: _source, ...file } = item;
  writeJson(path.join(dir, 'wardrobe', `${item.id}.json`), file);
  return { ok: true, item };
}

export function deleteLibraryFile(dir: string, kind: 'character' | 'wear', id: string): { ok: boolean; error?: string } {
  if (!ID.test(String(id))) return { ok: false, error: 'No such item.' };
  const file = kind === 'wear' ? path.join(dir, 'wardrobe', `${id}.json`) : path.join(dir, `${id}.json`);
  try {
    fs.unlinkSync(file);
    return { ok: true };
  } catch {
    return { ok: false, error: 'It was already gone.' };
  }
}
