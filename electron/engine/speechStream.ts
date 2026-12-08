/**
 * Speaking a reply while it is still being written: which part of the streamed text is ready to say.
 * Pure (shared by the renderer's speech queue and tests).
 */
import { weakAnswerReason } from './weakAnswer';

const HEBREW = /[֐-׿]/g;

/**
 * Hold the voice back: the text so far looks like an answer the router will throw away and redo
 * ("I can't check live data…" → web search, or English to a Hebrew question → a better model).
 * Reading it aloud would mean saying one answer, stopping, and starting another.
 */
export function holdStreamedSpeech(textSoFar: string, prompt: string): boolean {
  const text = textSoFar.trim();
  if (!text) return false;
  const reason = weakAnswerReason(text, prompt);
  if (reason && reason !== 'empty answer') return true;
  if (/\[(Temperature|Your Name|insert|Name|Date|Time|City)\b/i.test(text)) return true;
  // The language check above only looks once 60 characters are in: catch it from the first words
  const promptLetters = prompt.replace(/[^\p{L}]/gu, '');
  const promptHe = (prompt.match(HEBREW) || []).length > promptLetters.length * 0.3;
  const letters = text.replace(/[^\p{L}]/gu, '');
  if (promptHe && letters.length >= 15 && (text.match(HEBREW) || []).length < letters.length * 0.2) return true;
  return false;
}

/**
 * Complete sentences at the start of `pending` (text not yet queued), grouped so each piece is worth a
 * voice request: the very first piece only needs a few words, so the voice starts as soon as the
 * first short sentence is written; later ones are grouped to ~60. A line break also ends a piece (list
 * items). Returns the pieces and how many characters of `pending` they used.
 */
export function takeSentences(pending: string, firstPiece: boolean): { pieces: string[]; used: number } {
  // Sticky: pieces are taken from the start, one after another, never skipping text. A stop that isn't
  // followed by a space ("3.5", "hollo.app") is part of the sentence.
  const re = /\s*(?:(?:[^.!?…\n]|[.!?…](?=[^\s.!?…"')\]]))+[.!?…]+["')\]]*(?=\s)\s*|[^\n]+\n)/y;
  const pieces: string[] = [];
  let used = 0;
  let buf = '';
  let m: RegExpExecArray | null;
  // The very first piece may be just the opening clause of a long sentence ("Tomorrow looks sunny,"):
  // a short piece is voiced sooner, so Hollo starts talking while the rest is still being written
  if (firstPiece) {
    const clause = /^\s*[^.!?…\n]{20,90}?[,;:—–](?=\s)\s*/.exec(pending);
    const sentence = /^\s*[^.!?…\n]*[.!?…]/.exec(pending);
    if (clause && (!sentence || sentence[0].length > 60)) {
      pieces.push(clause[0]);
      used = clause[0].length;
      re.lastIndex = used;
    }
  }
  while ((m = re.exec(pending))) {
    // A decimal point or an abbreviation ("3.5", "e.g.") isn't the end of a sentence
    if (/\b(?:e\.g|i\.e|etc|vs|Mr|Mrs|Ms|Dr|St|No)\.$/i.test(m[0].trimEnd()) && !m[0].endsWith('\n')) {
      // keep reading: the regex only stops at whitespace, so re-join with the next match
      buf += m[0];
      used = re.lastIndex;
      continue;
    }
    buf += m[0];
    used = re.lastIndex;
    const minLen = firstPiece && pieces.length === 0 ? 6 : 60;
    if (buf.trim().length >= minLen) {
      pieces.push(buf);
      buf = '';
    }
  }
  if (buf) used -= buf.length; // an unfinished group stays pending
  return { pieces, used };
}
