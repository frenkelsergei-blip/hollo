/**
 * Turns a wake phrase ("Hey Hollo") into the token line the keyword spotter needs
 * ("▁HE Y ▁HO LL O @HEY_HOLLO"). The spotter's model was trained on SentencePiece tokens, so the
 * phrase is split the same way SentencePiece would, with the pieces and scores read from its bpe.model.
 * Pure (no Electron), so it can be unit tested.
 */

export interface BpeVocab {
  /** piece -> score (log probability) */
  scores: Map<string, number>;
}

/** Minimal protobuf reader for SentencePiece's ModelProto: only `repeated SentencePiece pieces = 1`. */
export function parseSentencePieceModel(buf: Uint8Array): BpeVocab {
  const scores = new Map<string, number>();
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let pos = 0;
  const varint = (): number => {
    let result = 0;
    let shift = 0;
    for (;;) {
      const b = buf[pos++];
      result += (b & 0x7f) * 2 ** shift;
      if (b < 0x80) return result;
      shift += 7;
    }
  };
  const skip = (wire: number) => {
    if (wire === 0) varint();
    else if (wire === 1) pos += 8;
    else if (wire === 2) {
      const len = varint(); // read first: `pos += varint()` would add to the old position
      pos += len;
    }
    else if (wire === 5) pos += 4;
    else throw new Error(`bpe.model: unsupported wire type ${wire}`);
  };
  const decoder = new TextDecoder();
  while (pos < buf.length) {
    const key = varint();
    const field = Math.floor(key / 8);
    const wire = key & 7;
    if (field === 1 && wire === 2) {
      const len = varint();
      const end = pos + len;
      let piece = '';
      let score = 0;
      let type = 1;
      while (pos < end) {
        const k = varint();
        const f = Math.floor(k / 8);
        const w = k & 7;
        if (f === 1 && w === 2) {
          const l = varint();
          piece = decoder.decode(buf.subarray(pos, pos + l));
          pos += l;
        } else if (f === 2 && w === 5) {
          score = view.getFloat32(pos, true);
          pos += 4;
        } else if (f === 3 && w === 0) {
          type = varint();
        } else {
          skip(w);
        }
      }
      // 1 = normal piece; control (<s>, </s>) and unknown pieces never come out of a merge
      if (piece && type === 1) scores.set(piece, score);
    } else {
      skip(wire);
    }
  }
  if (scores.size === 0) throw new Error('bpe.model has no pieces');
  return { scores };
}

/**
 * SentencePiece encoding of a word sequence. The spotter's tokenizer (bpe.model, despite its name) is a
 * unigram model: each word is split into the pieces whose scores (log probabilities) add up highest.
 * Returns null if a letter isn't in the vocabulary.
 */
export function spEncode(text: string, vocab: BpeVocab): string[] | null {
  const words = text.trim().split(/\s+/).filter(Boolean);
  let longest = 1;
  for (const piece of vocab.scores.keys()) longest = Math.max(longest, [...piece].length);
  const out: string[] = [];
  for (const word of words) {
    const chars = [...`\u2581${word}`];
    // best[i]: the best split of the first i characters
    const best: Array<{ score: number; prev: number; piece: string } | null> = [{ score: 0, prev: -1, piece: '' }];
    for (let end = 1; end <= chars.length; end++) {
      best[end] = null;
      for (let start = Math.max(0, end - longest); start < end; start++) {
        const from = best[start];
        if (!from) continue;
        const piece = chars.slice(start, end).join('');
        const score = vocab.scores.get(piece);
        if (score === undefined) continue;
        const total = from.score + score;
        if (!best[end] || total > best[end]!.score) best[end] = { score: total, prev: start, piece };
      }
    }
    if (!best[chars.length]) return null;
    const pieces: string[] = [];
    for (let i = chars.length; i > 0; i = best[i]!.prev) pieces.unshift(best[i]!.piece);
    out.push(...pieces);
  }
  return out;
}

/** "Hey, Hollo!" -> "HEY HOLLO". The spotter's model knows upper-case English letters and apostrophes. */
export function normalizeWakePhrase(phrase: string): string {
  return phrase
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The default phrase for an assistant name, or '' when the name has no English letters. */
export function defaultWakePhrase(assistantName: string): string {
  const name = normalizeWakePhrase(assistantName || 'Hollo');
  return name ? `Hey ${name.charAt(0)}${name.slice(1).toLowerCase()}` : 'Hey Hollo';
}

/**
 * Keyword lines for the spotter, one per phrase ("a, b" or "a; b" lists several).
 * Each phrase needs at least two words or six letters: a short single word fires on everyday speech.
 */
export function keywordLines(phrases: string, vocab: BpeVocab): { lines: string[]; rejected: string[] } {
  const lines: string[] = [];
  const rejected: string[] = [];
  for (const raw of phrases.split(/[,;\n]/)) {
    const phrase = normalizeWakePhrase(raw);
    if (!phrase) continue;
    const words = phrase.split(' ');
    if (words.length < 2 && phrase.length < 6) {
      rejected.push(raw.trim());
      continue;
    }
    const tokens = spEncode(phrase, vocab);
    if (!tokens) {
      rejected.push(raw.trim());
      continue;
    }
    lines.push(`${tokens.join(' ')} @${words.join('_')}`);
  }
  return { lines, rejected };
}

/** "Hey Hollo, what's the weather" → "what's the weather": drops a wake phrase the transcript repeats. */
export function stripWakePhrase(transcript: string, phrases: string[]): string {
  let text = transcript.trim();
  for (const phrase of phrases) {
    const words = phrase.toLowerCase().replace(/[^a-z' ]+/g, ' ').trim().split(/\s+/).filter(Boolean);
    if (!words.length) continue;
    const pattern = new RegExp(`^\\W*${words.map((w) => w.replace(/'/g, "'?")).join('\\W+')}\\b[\\s,.!?:;-]*`, 'i');
    if (pattern.test(text)) {
      text = text.replace(pattern, '');
      break;
    }
  }
  // The tail of the name can slip into the start of the recording ("-llo, what's the weather")
  text = text.replace(/^(?:l+o+w?|o+|hollow|hollo)\b[\s,.!?:;-]+/i, '');
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}
