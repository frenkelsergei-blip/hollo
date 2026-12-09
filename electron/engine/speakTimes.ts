// Clock times and dates are written for the eye ("20:00", "2026-12-09"); voices read them digit by
// digit. Before text is spoken, rewrite them the way a person says them: "8 in the evening",
// "שמונה בערב", "December 9, 2026". Plain numbers, prices and decimals are left to the voice.
import type { SpeechLang } from '../types';

// ---------- Hebrew ----------

const HE_UNITS = ['', 'אחת', 'שתיים', 'שלוש', 'ארבע', 'חמש', 'שש', 'שבע', 'שמונה', 'תשע'];
const HE_TEENS = ['עשר', 'אחת עשרה', 'שתים עשרה', 'שלוש עשרה', 'ארבע עשרה', 'חמש עשרה', 'שש עשרה', 'שבע עשרה', 'שמונה עשרה', 'תשע עשרה'];
const HE_TENS = ['', '', 'עשרים', 'שלושים', 'ארבעים', 'חמישים'];
const HE_MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];

/** 1–59 in the feminine form used for hours and minutes. */
function heNumber(n: number): string {
  if (n < 10) return HE_UNITS[n];
  if (n < 20) return HE_TEENS[n - 10];
  const unit = n % 10;
  return HE_TENS[Math.floor(n / 10)] + (unit ? ` ו${HE_UNITS[unit]}` : '');
}

function heHour(h24: number): string {
  return heNumber(h24 % 12 === 0 ? 12 : h24 % 12);
}

function hePeriod(h24: number): string {
  if (h24 < 5) return 'בלילה';
  if (h24 < 12) return 'בבוקר';
  if (h24 < 15) return 'בצהריים';
  if (h24 < 18) return 'אחר הצהריים';
  if (h24 < 22) return 'בערב';
  return 'בלילה';
}

function heMinutes(m: number): string {
  if (m === 1) return ' ודקה';
  if (m === 2) return ' ושתי דקות';
  if (m === 5) return ' וחמישה';
  if (m === 10) return ' ועשרה';
  if (m === 15) return ' ורבע';
  if (m === 20) return ' ועשרים';
  if (m === 30) return ' וחצי';
  if (m < 20) return ` ו${heNumber(m)} דקות`;
  return ` ו${heNumber(m)}`;
}

/** "שמונה וחצי" / "רבע לתשע" / "חצות", without the part of the day. */
function heClock(h24: number, m: number): string {
  if (m === 0 && h24 === 0) return 'חצות';
  if (m === 45) return `רבע ל${heHour(h24 + 1)}`;
  if (m === 50) return `עשרה ל${heHour(h24 + 1)}`;
  if (m === 55) return `חמישה ל${heHour(h24 + 1)}`;
  return heHour(h24) + (m ? heMinutes(m) : '');
}

// ---------- English ----------

const EN_ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const EN_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty'];
const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function enNumber(n: number): string {
  if (n < 20) return EN_ONES[n];
  const unit = n % 10;
  return EN_TENS[Math.floor(n / 10)] + (unit ? `-${EN_ONES[unit]}` : '');
}

function enPeriod(h24: number): string {
  if (h24 < 5) return 'at night';
  if (h24 < 12) return 'in the morning';
  if (h24 < 18) return 'in the afternoon';
  if (h24 < 22) return 'in the evening';
  return 'at night';
}

function enClock(h24: number, m: number, withPeriod: boolean): string {
  if (m === 0 && h24 === 0 && withPeriod) return 'midnight';
  if (m === 0 && h24 === 12 && withPeriod) return 'noon';
  // withPeriod here also means a part of the day follows in the text: no "o'clock" before it
  const hour = enNumber(h24 % 12 === 0 ? 12 : h24 % 12);
  if (m === 0) return withPeriod ? hour : `${hour} o'clock`;
  return `${hour} ${m < 10 ? `oh ${EN_ONES[m]}` : enNumber(m)}`;
}

// ---------- Times ----------

interface ClockTime {
  h24: number;
  m: number;
  /** The text says which part of the day it is (24-hour, a leading zero, or am/pm). */
  known: boolean;
}

/** period: add the part of the day when it is known; heard: the listener hears one either way. */
function say(t: ClockTime, lang: SpeechLang, period: boolean, heard = false): string {
  const withPeriod = period && t.known;
  if (lang === 'he') {
    const clock = heClock(t.h24, t.m);
    return withPeriod && clock !== 'חצות' ? `${clock} ${hePeriod(t.h24)}` : clock;
  }
  const clock = enClock(t.h24, t.m, withPeriod || heard);
  return withPeriod && clock !== 'noon' && clock !== 'midnight' ? `${clock} ${enPeriod(t.h24)}` : clock;
}

function parseTime(hh: string, mm: string | undefined, ampm: string | undefined): ClockTime | null {
  let h = Number(hh);
  const m = mm ? Number(mm) : 0;
  if (h > 24 || m > 59) return null;
  if (h === 24) h = 0;
  if (ampm) {
    if (h < 1 || h > 12) return null;
    const pm = /^p/i.test(ampm);
    return { h24: (h % 12) + (pm ? 12 : 0), m, known: true };
  }
  // "8:00" could be morning or evening; "08:00", "20:00" and "0:30" cannot
  return { h24: h, m, known: h === 0 || h > 12 || hh.length === 2 };
}

// After a time: the part of the day is already said, or the number is a duration / a measure
const HE_PERIOD_AFTER = /^\s*(?:בבוקר|בערב|בלילה|בצהריים|בצהרים|אחר הצהריים|אחה"צ|אחה״צ|לפנות בוקר)/;
const EN_PERIOD_AFTER = /^\s*(?:in the (?:morning|afternoon|evening)|at night|tonight|this (?:morning|afternoon|evening))\b/i;
const NOT_A_TIME_AFTER = /^\s*(?:%|₪|\$|€|£|שעות|שעה|דקות|דק'|ש"ח|ש״ח|שקל|אחוז|מעלות|ק"מ|ק״מ|קילו|ליטר|hours?|hrs?|h\b|minutes?|mins?|km|kg|lbs?|miles?|percent|degrees?|dollars?|euros?|shekels?|NIS|USD|EUR|ILS|GB|MB|x\b)/i;
// A dot between hour and minutes is also how decimals and dates are written: accept it only on
// round quarters ("20.00", "8.30") or after a word that announces a time
const HE_TIME_BEFORE = /(?:בשעה|בשעות|השעה|משעה|עד שעה|עד השעה|שעה)\s*$/;
const EN_TIME_BEFORE = /\b(?:at|from|until|till|by|before|after|around|between)\s*$/i;

// [prefix][hh][sep][mm] [am/pm] [– second time]
const TIME = new RegExp(
  String.raw`(?<![\d.,:/\-$₪€£])` +
    String.raw`(?:([בלמהוש])[-־‑]?)?` +
    String.raw`(\d{1,2})(?:([:.])(\d{2}))?` +
    String.raw`(?:\s?((?:[ap])\.?m\.?)(?![a-z]))?` +
    String.raw`(?:\s?[-–—]\s?(\d{1,2})(?:([:.])(\d{2}))?(?:\s?((?:[ap])\.?m\.?)(?![a-z]))?)?` +
    String.raw`(?![\d]|[.,:/]\d)`,
  'giu'
);

function plausibleSeparator(sep: string | undefined, mm: string | undefined, before: string, lang: SpeechLang): boolean {
  if (sep === ':') return true;
  if (sep !== '.' || !mm) return false;
  if (['00', '15', '30', '45'].includes(mm)) return true;
  return (lang === 'he' ? HE_TIME_BEFORE : EN_TIME_BEFORE).test(before);
}

function rewriteTimes(text: string, lang: SpeechLang): string {
  return text.replace(TIME, (whole, prefix, h1, sep1, m1, ap1, h2, sep2, m2, ap2, offset: number, all: string) => {
    const before = all.slice(Math.max(0, offset - 16), offset);
    const after = all.slice(offset + whole.length);
    if (prefix && lang !== 'he') return whole;
    // A bare number is a time only with am/pm ("8pm"); "8 - 10" alone is just numbers
    if (!sep1 && !(ap1 || (h2 && !sep2 && ap2))) return whole;
    if (sep1 && !plausibleSeparator(sep1, m1, before, lang)) return whole;
    if (h2 && sep2 && !plausibleSeparator(sep2, m2, before, lang)) return whole;
    if (h2 && !sep2 && !ap2 && sep1) return whole; // "20:00-5" is not a range of times
    if (NOT_A_TIME_AFTER.test(after)) return whole;
    // "8-10pm": the am/pm of the end applies to both
    const first = parseTime(h1, m1, ap1 || (h2 && !sep1 && !ap1 ? ap2 : undefined));
    const second = h2 ? parseTime(h2, m2, ap2) : null;
    if (!first || (h2 && !second)) return whole;
    const periodSaid = (lang === 'he' ? HE_PERIOD_AFTER : EN_PERIOD_AFTER).test(after);
    let spoken: string;
    if (second) {
      const sameTail = first.known && second.known && hePeriodOrEn(first, lang) === hePeriodOrEn(second, lang);
      const joiner = lang === 'he' ? 'עד' : 'to';
      spoken = `${say(first, lang, !sameTail && !periodSaid, true)} ${joiner} ${say(second, lang, !periodSaid, periodSaid)}`;
    } else {
      spoken = say(first, lang, !periodSaid, periodSaid);
    }
    // Hebrew prefixes join the word: "ב-20:00" → "בשמונה בערב"
    return (prefix || '') + spoken;
  });
}

function hePeriodOrEn(t: ClockTime, lang: SpeechLang): string {
  return lang === 'he' ? hePeriod(t.h24) : enPeriod(t.h24);
}

// ---------- Dates ----------

function sayDate(day: number, month: number, year: number | null, lang: SpeechLang): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  if (lang === 'he') return `${day} ב${HE_MONTHS[month - 1]}${year ? ` ${year}` : ''}`;
  return `${EN_MONTHS[month - 1]} ${day}${year ? `, ${year}` : ''}`;
}

function rewriteDates(text: string, lang: SpeechLang): string {
  // 2026-12-09
  let out = text.replace(/(?<![\d/.]|\d-)(\d{4})-(\d{2})-(\d{2})(?![\d\-/])/g, (whole, y, mo, d) =>
    sayDate(Number(d), Number(mo), Number(y), lang) ?? whole
  );
  // 9.12.2026 or 9/12/2026: day first, as written in Hebrew and most of the world. English text
  // with slashes may be American (month first), so it is left to the voice.
  const dmy = lang === 'he' ? /(?<![\d.,/])(\d{1,2})([./])(\d{1,2})\2(\d{4}|\d{2})(?![\d]|[./]\d)/g : /(?<![\d.,/])(\d{1,2})(\.)(\d{1,2})\.(\d{4})(?![\d]|[./]\d)/g;
  out = out.replace(dmy, (whole, d, _sep, mo, y) => {
    const year = y.length === 2 ? 2000 + Number(y) : Number(y);
    return sayDate(Number(d), Number(mo), year, lang) ?? whole;
  });
  // Hebrew day.month without a year ("ה-12.12", "עד 15/12"): only where a date is expected, since
  // "1.5" is usually a number
  if (lang === 'he') {
    const weekday = '(?:ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת)';
    const dm = new RegExp(
      String.raw`(?<![\d.,/])((?:ה|עד ה?|מה|לה|בה)[-־]?\s?|עד\s|${weekday},?\s|([בלמ])[-־]?)(\d{1,2})([./])(\d{1,2})(?![\d]|[./]\d)`,
      'g'
    );
    out = out.replace(dm, (whole, lead: string, bare: string | undefined, d: string, _sep, mo: string, offset: number, all: string) => {
      if (bare && mo.length < 2) return whole; // "ב-1.5" is a number more often than the 1st of May
      if (NOT_A_TIME_AFTER.test(all.slice(offset + whole.length))) return whole;
      const said = sayDate(Number(d), Number(mo), null, lang);
      return said ? lead + said : whole;
    });
  } else {
    // English day/month or month/day without a year, only when the order is certain
    out = out.replace(/(?<![\d.,/])(\d{1,2})\/(\d{1,2})(?![\d]|[./]\d)/g, (whole, a: string, b: string) => {
      const x = Number(a);
      const y = Number(b);
      if (x > 12 && y <= 12) return sayDate(x, y, null, lang) ?? whole;
      if (y > 12 && x <= 12) return sayDate(y, x, null, lang) ?? whole;
      return whole;
    });
  }
  return out;
}

// "18°-24°" → "18 עד 24 מעלות" / "18 to 24 degrees"; "21°C" → "21 מעלות"
function rewriteDegrees(text: string, lang: SpeechLang): string {
  const unit = lang === 'he' ? 'מעלות' : 'degrees';
  const to = lang === 'he' ? 'עד' : 'to';
  return text
    .replace(/(-?\d+(?:\.\d+)?)°?\s?[-–—]\s?(-?\d+(?:\.\d+)?)\s?°\s?[CF]?(?![A-Za-z])/g, `$1 ${to} $2 ${unit}`)
    .replace(/(-?\d+(?:\.\d+)?)\s?°\s?[CF]?(?![A-Za-z])(?!\s*(?:מעלות|degrees))/g, `$1 ${unit}`);
}

// ---------- Money, scores, durations, fractions, phone numbers, versions ----------

const AMOUNT = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?`;
const CURRENCY: Record<string, { he: string; en: string }> = {
  '₪': { he: 'שקלים', en: 'shekels' },
  '$': { he: 'דולר', en: 'dollars' },
  '€': { he: 'יורו', en: 'euros' },
  '£': { he: 'לירות שטרלינג', en: 'pounds' },
};

// Voices read "₪" as "שח" and lose the number in "ל-$142.50"; "142.50 דולר" is read right
function rewriteMoney(text: string, lang: SpeechLang): string {
  const word = (sym: string) => CURRENCY[sym][lang];
  return text
    .replace(new RegExp(String.raw`([₪$€£])\s?(${AMOUNT})`, 'g'), (_m, sym: string, n: string) => `${n} ${word(sym)}`)
    .replace(new RegExp(String.raw`(${AMOUNT})\s?([₪€£])`, 'g'), (_m, n: string, sym: string) => `${n} ${word(sym)}`)
    .replace(/\s?₪/g, ` ${word('₪')}`);
}

// "2:1" (a score: minutes always have two digits) is read "שתיים נקודתיים אחת"; "2-1" is read right.
// "1:25 שעות" is a duration.
function rewriteScoresAndDurations(text: string, lang: SpeechLang): string {
  return text
    .replace(/(?<![\d:.])(\d{1,2}):(\d{2})\s?(שעות|hours|hrs|h)(?![א-תA-Za-z])/gu, (_m, h: string, mm: string) => {
      const hours = Number(h);
      const minutes = Number(mm);
      if (lang === 'he') return `${hours === 1 ? 'שעה' : hours === 2 ? 'שעתיים' : `${hours} שעות`}${minutes ? ` ו-${minutes} דקות` : ''}`;
      return `${hours} hour${hours === 1 ? '' : 's'}${minutes ? ` ${minutes} minutes` : ''}`;
    })
    .replace(/(?<![\d:.])(\d{1,2}):(\d)(?![\d:])/g, '$1-$2');
}

const FRACTIONS: Record<string, { he: string; en: string }> = {
  '1/2': { he: 'חצי', en: 'one half' }, '1/3': { he: 'שליש', en: 'a third' }, '2/3': { he: 'שני שלישים', en: 'two thirds' },
  '1/4': { he: 'רבע', en: 'a quarter' }, '3/4': { he: 'שלושה רבעים', en: 'three quarters' },
};

function rewriteFractions(text: string, lang: SpeechLang): string {
  // "ב-1/2" was read "בית, אחת חלקי שתיים"
  return text.replace(/(?<![\d/.])(?:([בלמהוכש])[-־]?)?([123])\/([234])(?![\d/])/g, (whole, prefix: string | undefined, a: string, b: string) => {
    const f = FRACTIONS[`${a}/${b}`];
    if (!f) return whole;
    return (prefix && lang === 'he' ? prefix : prefix ? `${prefix}-` : '') + f[lang];
  });
}

// Israeli phone numbers are said in groups ("054, 123, 4567"), not as one long number
function rewritePhones(text: string): string {
  return text.replace(/(?<![\d.])(0\d{1,2})-?(\d{3})-?(\d{4})(?![\d])/g, (_m, area: string, a: string, b: string) =>
    `${area.split('').join(' ')}, ${a.split('').join(' ')}, ${b.slice(0, 2).split('').join(' ')} ${b.slice(2).split('').join(' ')}`
  );
}

// "1.2.9" was read "אחת, שתיים, תשע"
function rewriteVersions(text: string, lang: SpeechLang): string {
  const dot = lang === 'he' ? ' נקודה ' : ' point ';
  return text.replace(/(?<![\d.])(\d+)\.(\d+)\.(\d+)(?![\d.])/g, (_m, a: string, b: string, c: string) => [a, b, c].join(dot));
}

// ---------- Hebrew number gender ----------

// "2 פגישות" was read "שתיים פגישות" and "1 פגישה" "אחת פגישה": a digit before a noun is said in words
const HE_FEM = ['', 'אחת', 'שתי', 'שלוש', 'ארבע', 'חמש', 'שש', 'שבע', 'שמונה', 'תשע', 'עשר'];
const HE_MASC = ['', 'אחד', 'שני', 'שלושה', 'ארבעה', 'חמישה', 'שישה', 'שבעה', 'שמונה', 'תשעה', 'עשרה'];
const FEM_IM = new Set(['שנים', 'ערים', 'מילים', 'ביצים', 'נשים', 'אבנים', 'פעמים', 'רגליים', 'ידיים', 'עיניים', 'אוזניים', 'כוסות', 'צפורים', 'ציפורים', 'שנים־עשר']);
const MASC_OT = new Set(['לילות', 'קולות', 'חלומות', 'שולחנות', 'מקומות', 'רחובות', 'חובות', 'אבות', 'שמות', 'כיסאות', 'מזלות', 'חלונות', 'ארונות', 'דורות', 'לוחות', 'קירות', 'פתרונות', 'רעיונות', 'מוסדות', 'סיפורים']);
const FEM_ONE = /(?:ה|ת)$/;
const MASC_ONE = new Set(['יום', 'שבוע', 'חודש', 'דבר', 'אדם', 'פריט', 'קובץ', 'מייל', 'אירוע', 'שיעור', 'חוג', 'כרטיס', 'מקום', 'ילד', 'שקל', 'דולר', 'רגע']);
// Words before a number that make it a label, not a count ("כביש 2", "דירה 3")
const LABEL_BEFORE = /(?:כביש|קו|מספר|דירה|קומה|חדר|שער|פרק|עמוד|גרסה|גרסת|אוטובוס|רציף|טרמינל|ערוץ|שלב|סעיף|פלטפורמה|רחוב|בית|כיתה)\s*$/;

function genderOf(noun: string): 'f' | 'm' {
  if (FEM_IM.has(noun)) return 'f';
  if (MASC_OT.has(noun)) return 'm';
  return noun.endsWith('ות') ? 'f' : 'm';
}

function rewriteHebrewCounts(text: string): string {
  return text.replace(/(?<![\d.,:/\-])(?:(ו|ש|כ)[-־]?)?(\d{1,2})(?![\d.,:/%])\s+([א-ת]+)/g, (whole, prefix: string | undefined, digits: string, noun: string, offset: number, all: string) => {
    const n = Number(digits);
    if (n < 1 || n > 10 || digits.length > 1 && digits.startsWith('0')) return whole;
    if (LABEL_BEFORE.test(all.slice(Math.max(0, offset - 14), offset))) return whole;
    const p = prefix || '';
    if (n === 1) {
      if (MASC_ONE.has(noun)) return `${p}${noun} אחד`;
      if (FEM_ONE.test(noun) && !/(?:ות|ים)$/.test(noun) && !/^[בלמה]?(?:ינואר|פברואר|מרץ|אפריל|מאי|יוני|יולי|אוגוסט|ספטמבר|אוקטובר|נובמבר|דצמבר)/.test(noun)) return `${p}${noun} אחת`;
      return whole;
    }
    // Only a plural noun is counted; anything else is left as it was written
    if (!/(?:ות|ים|יים)$/.test(noun)) return whole;
    const word = genderOf(noun) === 'f' ? HE_FEM[n] : HE_MASC[n];
    return `${p}${word} ${noun}`;
  });
}

// ---------- English abbreviations the English voices (Kokoro above all) spell out ----------

const EN_WORDS: Array<[RegExp, string]> = [
  [/\bkm\/h\b/g, 'kilometers per hour'], [/\bmph\b/g, 'miles per hour'],
  [/\b1\s?h\s?(\d+)\s?m(?:in)?\b/g, '1 hour $1 minutes'], [/\b(\d+)\s?h\s?(\d+)\s?m(?:in)?\b/g, '$1 hours $2 minutes'], [/\b(\d+)\s?km\b/g, '$1 kilometers'], [/\b(\d+)\s?min\b/g, '$1 minutes'],
  [/\bi\.e\.,?/gi, 'that is,'], [/\be\.g\.,?/gi, 'for example,'], [/\bvs\.?(?=\s)/gi, 'versus'], [/\betc\./gi, 'and so on'],
  [/\bapprox\.?/gi, 'about'], [/\bUSD\/ILS\b/g, 'the dollar against the shekel'], [/\bHapoel\b/g, 'Ha-po-el'], [/\bMon\b/g, 'Monday'], [/\bTue\b/g, 'Tuesday'], [/\bWed\b/g, 'Wednesday'], [/\bThu\b/g, 'Thursday'],
  [/\bFri\b/g, 'Friday'], [/\bSat\b/g, 'Saturday'], [/\bSun\b/g, 'Sunday'],
];

function rewriteEnglishWords(text: string): string {
  let t = text;
  for (const [re, said] of EN_WORDS) t = t.replace(re, said);
  // "Monday–Friday" → "Monday to Friday"
  return t.replace(/(day)\s?[–—-]\s?(?=[A-Z][a-z]+day)/g, '$1 to ');
}

// ---------- Emails and links ----------

// Hebrew voices cannot say Latin words ("ב-Zoom" was heard "בזדואם"): the common ones in Hebrew letters
const HE_BRANDS: Record<string, string> = {
  zoom: 'זום', whatsapp: 'וואטסאפ', google: 'גוגל', gmail: 'ג׳ימייל', telegram: 'טלגרם', youtube: 'יוטיוב',
  spotify: 'ספוטיפיי', netflix: 'נטפליקס', iphone: 'אייפון', ipad: 'אייפד', mac: 'מק', macbook: 'מקבוק', teams: 'טימס',
  outlook: 'אאוטלוק', waze: 'וייז', facebook: 'פייסבוק', instagram: 'אינסטגרם', apple: 'אפל', microsoft: 'מיקרוסופט',
  chatgpt: 'צ׳אט ג׳י פי טי', claude: 'קלוד', hollo: 'הולו', amazon: 'אמזון', uber: 'אובר', gett: 'גט', wolt: 'וולט',
  linkedin: 'לינקדאין', tiktok: 'טיקטוק', x: 'אקס', email: 'מייל', 'e-mail': 'מייל', ok: 'אוקיי', wifi: 'וייפיי', 'wi-fi': 'וייפיי',
  bluetooth: 'בלוטות׳', android: 'אנדרואיד', windows: 'ווינדוס', excel: 'אקסל', word: 'וורד', pdf: 'פי די אף', ai: 'איי איי',
};

function rewriteBrandsHebrew(text: string): string {
  return text.replace(/(?:([בלמהוכש])[-־]?)?\b([A-Za-z][A-Za-z-]*)\b/g, (whole, prefix: string | undefined, word: string) => {
    const he = HE_BRANDS[word.toLowerCase()];
    return he ? (prefix || '') + he : whole;
  });
}

// "בקומה ה-3" was read "בקומה שלוש": an ordinal after a noun agrees with it
const ORD_M = ['', 'ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שביעי', 'שמיני', 'תשיעי', 'עשירי'];
const ORD_F = ['', 'ראשונה', 'שנייה', 'שלישית', 'רביעית', 'חמישית', 'שישית', 'שביעית', 'שמינית', 'תשיעית', 'עשירית'];
const FEM_SINGULAR = new Set(['פעם', 'עיר', 'ארץ', 'דרך', 'שנה']);
const NOT_A_NOUN = new Set(['עד', 'אחרי', 'לפני', 'החל', 'מאז', 'ב', 'מ', 'ל', 'של', 'גם', 'רק', 'עם']);

function rewriteHebrewOrdinals(text: string): string {
  return text.replace(/([\u05D0-\u05EA]+)\s+ה[-־](\d{1,2})(?!\d|[.,:/]\d|%)/g, (whole, noun: string, digits: string) => {
    const n = Number(digits);
    if (n < 1 || n > 10 || NOT_A_NOUN.has(noun)) return whole;
    const bare = noun.replace(/^[בלמהוכש]{1,2}(?=[\u05D0-\u05EA]{3})/, '');
    const fem = FEM_SINGULAR.has(bare) || FEM_SINGULAR.has(noun) || /[הת]$/.test(noun);
    return `${noun} ה${(fem ? ORD_F : ORD_M)[n]}`;
  });
}

function rewriteEmails(text: string, lang: SpeechLang): string {
  // "ל-yael@gmail.com" was read "למקף יעל כרוכית": say the address in words
  return text.replace(/(?:([בלמ])[-־])?([\w.+-]+)@([\w-]+(?:\.[\w-]+)+)/g, (_m, prefix: string | undefined, user: string, domain: string) => {
    // A Hebrew voice cannot say a Latin address ("yael" was heard "יאיר"): it is on the screen
    if (lang === 'he') return `${prefix || ''}כתובת המייל`;
    return `${user.replace(/\./g, ' dot ')} at ${domain.replace(/\./g, ' dot ')}`;
  });
}

/** Rewrite what voices read wrongly: times, dates, money, counts, phone numbers, abbreviations. */
export function speakableTimes(text: string, lang: SpeechLang): string {
  let t = rewriteEmails(text, lang);
  if (lang === 'en') t = rewriteEnglishWords(t);
  else t = rewriteBrandsHebrew(t);
  if (!/\d/.test(t)) return t;
  t = rewriteDates(t, lang);
  t = rewriteDegrees(t, lang);
  t = rewriteMoney(t, lang);
  t = rewriteScoresAndDurations(t, lang);
  t = rewriteFractions(t, lang);
  t = rewriteVersions(t, lang);
  t = rewritePhones(t);
  t = rewriteTimes(t, lang);
  if (lang === 'he') t = rewriteHebrewOrdinals(rewriteHebrewCounts(t));
  return t;
}
