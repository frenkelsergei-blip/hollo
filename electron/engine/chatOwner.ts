/**
 * Who a group chat is about, from what you told Hollo to remember ("גן רימון is Or's kindergarten,
 * גן אלה is Yam's"). Used when something from that group goes on a shared calendar, so it is put
 * on the right person.
 *
 * A memory sentence counts when it shares a distinctive word with the chat's name (not "גן", "group",
 * a year…) and names exactly one of the people given. Nothing is guessed when two people fit.
 */

const COMMON = new Set([
  'גן', 'הגן', 'גני', 'כיתה', 'כיתת', 'קבוצה', 'קבוצת', 'הורים', 'הורי', 'ועד', 'של', 'הוא', 'היא', 'זה', 'זו', 'שנה',
  'group', 'class', 'parents', 'kindergarten', 'gan', 'the', 'of', 'school', 'chat',
]);
// Hebrew years as groups write them: תשפז, תשפ"ז, 2026
const YEARish = /^(תש[א-ת]{1,2}|\d{2,4})$/;

const words = (s: string): string[] =>
  s.toLowerCase().replace(/["'׳״]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);

function distinctive(name: string): string[] {
  return words(name).filter((w) => w.length >= 3 && !COMMON.has(w) && !YEARish.test(w));
}

/** Does the text name this person as a whole word (any of their spellings)? */
function names(text: string, spellings: string[]): boolean {
  const ws = new Set(words(text));
  return spellings.some((s) => {
    const parts = words(s);
    return parts.length > 0 && parts.every((p) => ws.has(p));
  });
}

export interface Person { id: string; spellings: string[] }

export function chatOwner(chatName: string, memories: Array<{ title?: string; content?: string }>, people: Person[]): string | undefined {
  const keys = distinctive(chatName);
  if (!keys.length || !people.length) return undefined;
  const found = new Set<string>();
  for (const m of memories) {
    const text = `${m.title || ''}. ${m.content || ''}`;
    for (const sentence of text.split(/[.\n;,!?]+/u)) {
      const ws = new Set(words(sentence));
      if (!keys.some((k) => ws.has(k))) continue;
      const who = people.filter((p) => names(sentence, p.spellings));
      if (who.length === 1) found.add(who[0].id);
    }
  }
  return found.size === 1 ? [...found][0] : undefined;
}
