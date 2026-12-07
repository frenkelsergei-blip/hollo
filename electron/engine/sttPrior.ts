/**
 * Which language you have been speaking lately, as a hint for speech recognition. Pure.
 *
 * Whisper's language detection is pulled to English by English audio in the recording (the tail of
 * Hollo's own reply, a TV), and English decoding of Hebrew speech comes out as an English
 * translation. Knowing that the conversation is in Hebrew lets the recognizer demand more before it
 * switches to English.
 */
export type SttPrior = 'he' | 'en' | '';

export function recentLanguage(texts: string[]): SttPrior {
  const recent = texts.map((t) => t.trim()).filter(Boolean).slice(-4);
  if (recent.length === 0) return '';
  const hebrew = recent.filter((t) => /[֐-׿]/.test(t)).length;
  if (hebrew * 2 >= recent.length) return 'he';
  return hebrew === 0 && recent.every((t) => /[a-z]/i.test(t)) ? 'en' : '';
}

/** Your own messages of the last `withinMs`, oldest first, across conversations */
export function recentUserTexts(conversations: Array<{ messages: Array<{ role: string; content: string; timestamp: number }> }>, now: number, withinMs = 30 * 60_000): string[] {
  return conversations
    .flatMap((c) => c.messages.filter((m) => m.role === 'user' && now - m.timestamp < withinMs))
    .sort((a, b) => a.timestamp - b.timestamp)
    .map((m) => m.content);
}
