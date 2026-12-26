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

type Msg = { role: string; content: string; timestamp: number };

/** The language of a piece of text: Hebrew letters make it Hebrew, Latin letters alone English. */
export function textLanguage(text: string): SttPrior {
  const he = (text.match(/[֐-׿]/g) || []).length;
  const en = (text.match(/[a-z]/gi) || []).length;
  if (he === 0 && en === 0) return '';
  return he >= en * 0.3 ? 'he' : 'en';
}

/**
 * What you are most likely speaking right now. When Hollo has just spoken (its reply is the latest
 * message, a few minutes old at most), you are answering it, so its language comes first: an English
 * brief gets an English answer, even if you wrote in Hebrew earlier. Otherwise your own recent messages.
 */
export function speakingLanguage(conversations: Array<{ messages: Msg[] }>, now: number, replyWindowMs = 3 * 60_000): SttPrior {
  let last: Msg | undefined;
  for (const c of conversations) for (const m of c.messages) if (!last || m.timestamp > last.timestamp) last = m;
  if (last && last.role === 'assistant' && now - last.timestamp < replyWindowMs) {
    const lang = textLanguage(last.content);
    if (lang) return lang;
  }
  return recentLanguage(recentUserTexts(conversations, now));
}

/** One recognizer's answer (Azure's Hebrew or English one) */
export interface RecognizerResult {
  ok: boolean;
  text?: string;
  confidence?: number;
  error?: string;
}


/**
 * Auto mode with Azure: Hebrew and English recognizers run in parallel. Their confidence scores are
 * NOT comparable — the English recognizer happily returns confident gibberish for Hebrew speech —
 * so the Hebrew result wins whenever it has real Hebrew words, unless English is clearly better.
 */
export function pickAzure<R extends RecognizerResult>(he: R, en: R, prior: SttPrior = ''): R | { ok: false; error: string } {
  const heOk = he.ok && Boolean(he.text);
  const enOk = en.ok && Boolean(en.text);
  if (heOk && !enOk) return he;
  if (enOk && !heOk) return en;
  if (!heOk && !enOk) return he.error === 'no-speech' || en.error === 'no-speech' ? { ok: false, error: 'no-speech' } : he.ok ? en : he;
  const heWords = (he.text!.match(/[\u0590-\u05FF]+/g) || []).length;
  const totalWords = he.text!.split(/\s+/).filter(Boolean).length || 1;
  const mostlyHebrew = heWords / totalWords >= 0.5;
  // The Hebrew recognizer also writes English speech out in Hebrew letters ("רי מיינדנטר לי…"), so
  // Hebrew's head start depends on what you're speaking, and turns into a handicap while the talk is in English
  const edge = prior === 'en' ? -0.25 : 0.25;
  if (mostlyHebrew) return (he.confidence || 0) + edge > (en.confidence || 0) ? he : en;
  return (en.confidence || 0) >= (he.confidence || 0) ? en : he;
}


/**
 * Hebrew letters that sound the same (ח/כ) give a right-sounding but misspelled word: "מכר" for
 * "מחר" (tomorrow). Fixed only where the sentence is about time, weather or plans, since "מכר" is
 * also a word (an acquaintance, sold).
 */
const TIME_CONTEXT = /(מזג|אוויר|גשם|חם|קר|תחזית|תזכ[יו]ר|בבוקר|בערב|בצהריים|בלילה|בשעה|ב-?\d|יום|שבוע|פגיש|משחק|אירוע|ביומן|היום|אתמול|מתי|תקבע|לקבוע)/u;
export function fixHebrewSoundAlikes(text: string): string {
  if (!/(^|[^א-ת])[ובלמש]?מכר($|[^א-ת])/u.test(text) || !TIME_CONTEXT.test(text)) return text;
  // "sold": someone sold something ("הוא מכר את...", "מכר לו את...")
  if (/(הוא|היא|אבא|אמא|השכן)\s+מכר|מכר\s+(את|לי|לו|לה|להם)(?![א-ת])/u.test(text)) return text;
  return text.replace(/(^|[^א-ת])([ובלמש]?)מכר(?=$|[^א-ת])/gu, '$1$2מחר');
}
