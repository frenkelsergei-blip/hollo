// Turning a written reply (markdown, lists, links) into text that sounds right when spoken.
// Shared by the app's voice (src/hooks/useVoice.ts) and kept free of browser APIs so it can be tested.
import type { SpeechLang } from '../types';

export function detectLang(raw: string): SpeechLang {
  // An address or a link says nothing about the language of the sentence around it
  const text = raw.replace(/\S+@\S+|https?:\/\/\S+/g, ' ');
  const hebrew = (text.match(/[\u0590-\u05FF]/g) || []).length;
  const latin = (text.match(/[A-Za-z]/g) || []).length;
  return hebrew > 0 && hebrew >= latin * 0.6 ? 'he' : 'en';
}

const HEB = '\u05D0-\u05EA';
const GERSHAYIM = '\uE000';

// A local model sometimes slips a Latin letter into a Hebrew word ("לfוקס"): write it in Hebrew
const LATIN_TO_HEBREW: Record<string, string> = {
  a: '', b: 'ב', c: 'ק', d: 'ד', e: '', f: 'פ', g: 'ג', h: 'ה', i: 'י', j: 'ג', k: 'ק', l: 'ל', m: 'מ',
  n: 'נ', o: 'ו', p: 'פ', q: 'ק', r: 'ר', s: 'ס', t: 'ט', u: 'ו', v: 'ו', w: 'ו', x: 'קס', y: 'י', z: 'ז',
};

/** Latin letters glued inside a Hebrew word become Hebrew letters; anything else is left alone. */
export function repairMixedScript(text: string): string {
  if (!/[\u05D0-\u05EA][A-Za-z]|[A-Za-z][\u05D0-\u05EA]/.test(text)) return text;
  return text.replace(new RegExp(`(?<=[${HEB}])[A-Za-z]{1,3}(?=[${HEB}])`, 'g'), (latin) =>
    latin.toLowerCase().split('').map((c) => LATIN_TO_HEBREW[c] ?? c).join('')
  );
}

// Written Hebrew abbreviations a voice cannot know how to say (gershayim ״ or a plain ", geresh ׳ or ')
const G2 = '["״”]';
const G1 = "['׳’]";
const HE_ABBREVIATIONS: Array<[string, string]> = [
  [`ד${G2}ר`, 'דוקטור'], [`עו${G2}ד`, 'עורך דין'], [`רו${G2}ח`, 'רואה חשבון'], [`יו${G2}ר`, 'יושב ראש'],
  [`ת${G2}א`, 'תל אביב'], [`ב${G2}ש`, 'באר שבע'], [`פ${G2}ת`, 'פתח תקווה'], [`ראשל${G2}צ`, 'ראשון לציון'],
  [`קמ${G2}ש`, 'קילומטר לשעה'], [`ק${G2}מ`, 'קילומטר'], [`ק${G2}ג`, 'קילו'], [`ס${G2}מ`, 'סנטימטר'], [`מ${G2}מ`, 'מילימטר'],
  [`ש${G2}ח`, 'שקלים'], [`אחה${G2}צ`, 'אחר הצהריים'], [`לפנה${G2}צ`, 'לפני הצהריים'], [`בי${G2}ס`, 'בית ספר'], [`בי${G2}ח`, 'בית חולים'],
  [`ע${G2}י`, 'על ידי'], [`ז${G2}א`, 'זאת אומרת'], [`סה${G2}כ`, 'סך הכל'], [`בסה${G2}כ`, 'בסך הכל'], [`בע${G2}מ`, 'בערבון מוגבל'],
  ['ת\\.ז\\.?', 'תעודת זהות'],
  [`דק${G1}`, 'דקות'], [`רח${G1}`, 'רחוב'], [`מס${G1}`, 'מספר'], [`וכו${G1}`, 'וכולי'], [`וכד${G1}`, 'וכדומה'], [`טמפ${G1}`, 'טמפרטורה'],
  [`שע${G1}`, 'שעות'], [`גב${G1}`, 'גברת'],
];
const HE_ABBREVIATION_RE = HE_ABBREVIATIONS.map(([pattern, spoken]) => ({
  re: new RegExp(`(?<![${HEB}])([בלמהוש]?)${pattern}(?![${HEB}])`, 'g'),
  spoken,
}));
const HE_DAYS: Record<string, string> = { א: 'ראשון', ב: 'שני', ג: 'שלישי', ד: 'רביעי', ה: 'חמישי', ו: 'שישי', ש: 'שבת' };

/** "ד"ר" → "דוקטור", "יום ה׳" → "יום חמישי", "א׳-ה׳" → "ראשון עד חמישי", "דק'" → "דקות". */
export function expandHebrewAbbreviations(text: string): string {
  let t = text;
  for (const { re, spoken } of HE_ABBREVIATION_RE) t = t.replace(re, (_m, prefix: string) => prefix + spoken);
  // Days of the week written as a letter with a geresh
  t = t.replace(new RegExp(`(?<![${HEB}])([אבגדהוש])${G1}\\s*[-–]\\s*([אבגדהוש])${G1}(?![${HEB}])`, 'g'),
    (_m, a: string, b: string) => `${HE_DAYS[a]} עד ${HE_DAYS[b]}`);
  t = t.replace(new RegExp(`(יום|ימי|ביום|מיום|עד יום)\\s+([אבגדהוש])${G1}(?![${HEB}])`, 'g'),
    (_m, word: string, d: string) => `${word} ${HE_DAYS[d]}`);
  t = t.replace(new RegExp(`(?<![${HEB}\\w])([אבגדהוש])${G1}(?=\\s+\\d{1,2}[:.]\\d{2})`, 'g'), (_m, d: string) => HE_DAYS[d]);
  return t;
}

/**
 * The last step before a piece of text is spoken: no symbol may be read out as a word, and lists,
 * headings and asides get the pauses a person would make. Hebrew voices read ":" at the end of a
 * heading as "נקודתיים" and English labels in brackets ("(Overdue)") badly, so those go.
 */
export function normalizeSpeechPunctuation(text: string): string {
  const he = detectLang(text) === 'he';
  let t = text
    .replace(/\[[ \t]*\d+(?:[ \t]*[,–-][ \t]*\d+)*[ \t]*\]|\[\^[^\]\r\n]+\]/g, ' ')
    .replace(/([-־])[([{【][ \t]*/g, '$1');
  if (he) {
    t = expandHebrewAbbreviations(repairMixedScript(t))
      // An English aside in a Hebrew sentence ("(Overdue)") is a label for the eye, not for the ear
      .replace(new RegExp(`[ \\t]*\\((?=[^()]*[A-Za-z])[^()${HEB}]*\\)`, 'g'), '')
      // Acronyms keep their quote mark (לו"ז, צה"ל) so the voice reads them as one word. A plain " is
      // read right; the Hebrew ״ made "מנכ״ל" sound like "מנחלה"
      .replace(new RegExp(`([${HEB}])["״”](?=[${HEB}])`, 'g'), `$1${GERSHAYIM}`);
  }
  t = t
    // An aside in brackets is said as one, between short pauses
    .replace(/[ \t]*[([{【][ \t]*([^()[\]{}【】\n]*?)[ \t]*[)\]}】]/g, ', $1,')
    .replace(/[[\](){}【】]/g, ' ')
    .replace(/["“”„«»״‘׳]|(?<!\p{Script=Latin})['’]|['’](?!\p{Script=Latin})/gu, '')
    .replace(new RegExp(GERSHAYIM, 'g'), '"')
    // A heading or a label ends with ":" — a pause, never the word "colon" (times like 16:53 have no space)
    .replace(/:[ \t]*(?=\n|$|[.,;!?])/g, '.')
    .replace(/:[ \t]+/g, ', ')
    // Lines (list items, headings) end with a stop
    .replace(/[ \t]*\n+[ \t]*/g, (_m, offset: number, all: string) => (/[.,;!?…:]/.test(all[offset - 1] || '.') ? ' ' : '. '))
    // A dash between phrases is a pause
    .replace(/([\u05D0-\u05EA])-[ \t]+/g, '$1, ') // "ים- צל אורנים" was read as one word
    .replace(/[ \t]+[-–—][ \t]+/g, ', ')
    .replace(/[ \t]+([,.!?…:;])/g, '$1')
    .replace(/,+(?=[.!?…;])|(?<=[.!?…;]),+/g, '')
    .replace(/([.!?…])[.,]+/g, '$1')
    .replace(/,{2,}/g, ',')
    .replace(/^[\s,.;:]+/, '')
    .replace(/[ \t]{2,}/g, ' ');
  return t.trim();
}

// Keep the brackets so linked source numbers can still be identified before playback.
const MARKDOWN_LINK_LABEL = /(\[[^\]\r\n]+\])\([^\r\n)]*\)/g;

/** Light cleanup for text that is spoken while it streams (voice-mode replies have little markup). */
export function cleanForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(MARKDOWN_LINK_LABEL, '$1')
    .replace(/https?:\/\/\S+/g, (_m, _o, all: string) => (detectLang(all) === 'he' ? 'בקישור' : 'the link'))
    // Tables are for reading, not hearing (a row being written is dropped too, so offsets stay put)
    .replace(/^[ \t]*\|.*$/gm, '')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/^\s*(?:[-*•]|\d+[.)])\s+/gm, '')
    .replace(/[*_~`>#]/g, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '');
}

/** Turn a chat reply (possibly markdown) into something pleasant to hear. */
export function prepareSpokenText(raw: string, maxChars = 900): { text: string; truncated: boolean } {
  let t = raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(MARKDOWN_LINK_LABEL, '$1')
    .replace(/https?:\/\/\S+/g, (_m, _o, all: string) => (detectLang(all) === 'he' ? 'בקישור' : 'the link'))
    .replace(/^\s*\|.*\|\s*$/gm, ' ')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/^\s*(?:[-*•]|\d+[.)])\s+/gm, '')
    .replace(/[*_~>#]/g, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/\s*\n+\s*/g, (m) => (m.includes('\n\n') ? '. ' : ', '))
    .replace(/([.!?])\s*[.,]\s*/g, '$1 ')
    .replace(/,\s*,/g, ',')
    .replace(/\s+/g, ' ')
    .trim();
  t = normalizeSpeechPunctuation(t);
  if (t.length <= maxChars) return { text: t, truncated: false };
  // Long written answers: speak the opening and point to the screen, like a person would
  const sentences = t.match(/[^.!?]+[.!?]+/g) || [t];
  let out = '';
  for (const s of sentences) {
    if ((out + s).length > Math.min(maxChars, 360)) break;
    out += s;
  }
  out = out.trim() || t.slice(0, 300);
  const tail = detectLang(t) === 'he' ? ' הפרטים המלאים על המסך.' : ' The full details are on screen.';
  return { text: out + tail, truncated: true };
}

