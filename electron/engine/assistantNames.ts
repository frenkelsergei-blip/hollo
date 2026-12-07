/**
 * The names that call the assistant: the name you gave it, its spellings in other scripts, and
 * "Hollo" (the default) always. Pure, shared by the main process and the interface.
 *
 * Spellings for a name come from here (the default's Hebrew) or from an extension
 * (`assistantAliases: { orion: ['אוריון'] }`), and apply only while the assistant has that name.
 */
const SPELLINGS: Record<string, string[]> = { hollo: ['הולו'] };

/** Add spellings for a name (an extension's `assistantAliases`). */
export function registerAssistantAliases(map: Record<string, string[]>): void {
  for (const [name, list] of Object.entries(map)) {
    const key = name.trim().toLowerCase();
    SPELLINGS[key] = Array.from(new Set([...(SPELLINGS[key] || []), ...list.map((s) => s.trim()).filter(Boolean)]));
  }
}

/** Every name that calls the assistant, lowercase: its own, its spellings, and the default. */
export function assistantNames(name?: string | null): string[] {
  const own = String(name || '').trim().toLowerCase();
  const list = [own, ...(SPELLINGS[own] || []), 'hollo', ...SPELLINGS.hollo];
  return Array.from(new Set(list.map((s) => s.toLowerCase()).filter(Boolean)));
}

/** True when a word is one of the assistant's names. */
export const isAssistantName = (word: string, name?: string | null): boolean => assistantNames(name).includes(word.trim().toLowerCase());

/** The name as written in Hebrew, when a spelling is known ("Hollo" → "הולו"); else the name itself. */
export function hebrewNameOf(name: string): string {
  return (SPELLINGS[name.trim().toLowerCase()] || []).find((s) => /[֐-׿]/.test(s)) || name;
}

/** A regex alternation of the names, longest first, for stripping a leading "Name, …". */
export function assistantNamePattern(name?: string | null): string {
  return assistantNames(name)
    .sort((a, b) => b.length - a.length)
    .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|');
}
