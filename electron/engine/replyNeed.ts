/**
 * Does the end of a private chat obviously NOT need an answer? (pure, tested in test-reply-need.cjs)
 * Used before a reply reminder, also for people you chose: a photo, a sticker, a "thanks 👍" or
 * "good night" on their own don't wait for you. A voice message might ask something, so it counts.
 */

export interface ChatLine { at: number; fromMe: boolean; text: string }

/** Media with no words (the readers write these placeholders) */
const MEDIA_ONLY = /^\[(?:photo|video|sticker|gif|location|contact|document|file|message|poll)\]$/i;
/** Short closers that need no answer, English and Hebrew; emoji-only lines too */
const CLOSER = /^(?:ok(?:ay)?|k|thanks?(?: you)?|thx|ty|cool|great|nice|sure|good night|gn|bye|see you|lol|haha+|👍|תודה(?: רבה)?|אוקי(?:י)?|אוקיי|סבבה|יופי|מעולה|אחלה|בסדר|לילה טוב|ביי|נשיקות|חח+|ok תודה)[\s!.)]*$/i;
const EMOJI_ONLY = /^[\p{Extended_Pictographic}\p{Emoji_Component}\s❤️]+$/u;

/** What they wrote since your last message (oldest first) */
export function sinceMyLast(msgs: ChatLine[]): ChatLine[] {
  const sorted = [...msgs].sort((a, b) => a.at - b.at);
  let i = sorted.length;
  while (i > 0 && !sorted[i - 1].fromMe) i -= 1;
  return sorted.slice(i);
}

export function obviouslyNoReply(msgs: ChatLine[] | null | undefined): boolean {
  const theirs = sinceMyLast(msgs || []);
  if (!theirs.length) return false;
  return theirs.every((m) => {
    const t = m.text.replace(/\s+/g, ' ').trim();
    if (!t) return true;
    if (t.includes('?')) return false;
    return MEDIA_ONLY.test(t) || CLOSER.test(t) || EMOJI_ONLY.test(t);
  });
}

/** When their first unanswered message came: what the reminder counts from and shows */
export function waitingSince(msgs: ChatLine[] | null | undefined, fallback: number): number {
  const theirs = sinceMyLast(msgs || []);
  return theirs[0]?.at || fallback;
}

/** "photo" instead of "[photo]" in a preview line */
export function readablePreview(text: string, he: boolean): string {
  const m = text.trim().match(/^\[(photo|video|voice message|sticker|gif|document|file|location|contact|poll|message)\]$/i);
  if (!m) return text;
  const k = m[1].toLowerCase();
  const HE: Record<string, string> = { photo: '📷 תמונה', video: '🎬 סרטון', 'voice message': '🎤 הודעה קולית', sticker: 'מדבקה', gif: 'GIF', document: '📄 מסמך', file: '📄 קובץ', location: '📍 מיקום', contact: 'איש קשר', poll: 'סקר', message: 'הודעה' };
  const EN: Record<string, string> = { photo: '📷 Photo', video: '🎬 Video', 'voice message': '🎤 Voice message', sticker: 'Sticker', gif: 'GIF', document: '📄 Document', file: '📄 File', location: '📍 Location', contact: 'Contact', poll: 'Poll', message: 'Message' };
  return (he ? HE : EN)[k] || text;
}
