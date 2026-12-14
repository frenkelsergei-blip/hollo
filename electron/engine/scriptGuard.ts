/**
 * A small local model writing Hebrew sometimes slips into another alphabet in the middle of a line
 * ("רחפן שشبه ציפור", "توجه לכנס"). Words in an alphabet that the message itself doesn't use are the
 * model's mistake, never content. Pure, for the tests.
 */

/** Letters that belong neither to Hebrew nor to Latin */
const OTHER = /(?![\p{Script=Hebrew}\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}])\p{L}/u;
const ALPHABETS = ['Arabic', 'Cyrillic', 'Greek', 'Han', 'Hiragana', 'Katakana', 'Hangul', 'Thai', 'Devanagari', 'Armenian', 'Georgian', 'Ethiopic'].map((s) => new RegExp(`\\p{Script=${s}}`, 'u'));

/** Does `line` use an alphabet that `source` (what the line is about) doesn't? */
export function strayAlphabet(line: string, source: string): boolean {
  if (!OTHER.test(line)) return false;
  const known = ALPHABETS.filter((a) => a.test(line));
  // an alphabet that isn't on the list: stray unless the source has some such letters too
  return known.length ? known.some((a) => !a.test(source)) : !OTHER.test(source);
}

/** The model's line when its alphabet is right, else the first of the others that is */
export function cleanLine(line: string, source: string, ...instead: string[]): string {
  return [line, ...instead].find((l) => l && !strayAlphabet(l, source)) || '';
}

/** The message's own opening words, for a title */
export function openingWords(source: string, max = 120): string {
  const line = source.split(/\n/).map((l) => l.replace(/\s+/g, ' ').trim()).find((l) => /\p{L}{2}/u.test(l)) || '';
  if (line.length <= max) return line;
  const cut = line.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max / 2)).trim()}…`;
}
