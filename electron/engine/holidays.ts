/**
 * Holidays of many traditions, worked out on this computer: no network, no account, always current.
 *
 * - Jewish, Muslim and Persian dates come from the calendars built into Electron (ICU: `hebrew`,
 *   `islamic-umalqura`, `persian`), with the postponement rules each holiday has.
 * - Easter (Western and Orthodox) uses the published computus.
 * - Lunar New Year, Hindu, Sikh, Buddhist and Baháʼí days need the moon and the sun: they come from
 *   astronomy-engine (MIT). ICU's own Chinese calendar is not used: it puts Lunar New Year 2027 on
 *   7 Feb, but the new moon falls at 23:56 Beijing time on 6 Feb.
 *
 * Muslim days depend on moon sighting and may differ by a day between countries: they are marked
 * `expected`, and a shift of -1/0/+1 days can be chosen. Hindu days are as observed in India.
 *
 * Pure (no Electron, no I/O): tested by scripts/test-holidays.cjs against published tables.
 */
import * as Astronomy from 'astronomy-engine';

export type TraditionId = 'jewish' | 'christian' | 'muslim' | 'lunar' | 'hindu' | 'sikh' | 'buddhist' | 'persian' | 'everyday' | 'cultural';
export type HolidayLevel = 'main' | 'all';

export interface TraditionPref {
  on: boolean;
  /** jewish: israel | diaspora · christian: western | orthodox | both · muslim: -1 | 0 | 1 (days) · lunar: chinese | korean | vietnamese */
  variant?: string;
  /** main days only (default) or every day of the tradition */
  level?: HolidayLevel;
}

export interface HolidayPrefs {
  traditions: Partial<Record<TraditionId, TraditionPref>>;
  /** For days that differ by country (Mother's Day…): ISO country code, e.g. "US", "GB", "IL" */
  country?: string;
}

export interface Holiday {
  /** Stable id of the holiday (not of the year): "hanukkah", "eid-al-fitr" */
  id: string;
  tradition: TraditionId;
  /** First day, local date YYYY-MM-DD */
  date: string;
  /** How many days (1 when a single day) */
  days: number;
  /** Starts the evening before `date` (Jewish and Muslim days, Christmas Eve is its own day) */
  eve: boolean;
  /** Date depends on moon sighting: shown as "expected" */
  expected: boolean;
  level: HolidayLevel;
  name: { en: string; he: string };
  /** Icon key (see src/components/calendar/HolidayIcon.tsx) and its colour */
  icon: string;
  hue: string;
}

export interface TraditionInfo {
  id: TraditionId;
  name: { en: string; he: string };
  examples: { en: string; he: string };
  variants?: Array<{ id: string; en: string; he: string }>;
  icon: string;
  hue: string;
}

export const TRADITIONS: TraditionInfo[] = [
  { id: 'jewish', name: { en: 'Jewish', he: 'יהודי' }, examples: { en: 'Rosh Hashanah, Passover, Hanukkah…', he: 'ראש השנה, פסח, חנוכה…' }, variants: [{ id: 'israel', en: 'In Israel', he: 'בארץ' }, { id: 'diaspora', en: 'Outside Israel', he: 'בחו״ל' }], icon: 'hanukkah', hue: '#3f6fc4' },
  { id: 'christian', name: { en: 'Christian', he: 'נוצרי' }, examples: { en: 'Christmas, Easter, Pentecost…', he: 'חג המולד, פסחא, שבועות…' }, variants: [{ id: 'western', en: 'Western', he: 'מערבי' }, { id: 'orthodox', en: 'Orthodox', he: 'אורתודוקסי' }, { id: 'both', en: 'Both', he: 'שניהם' }], icon: 'tree', hue: '#2f8a5b' },
  { id: 'muslim', name: { en: 'Muslim', he: 'מוסלמי' }, examples: { en: 'Ramadan, Eid al-Fitr, Eid al-Adha…', he: 'רמדאן, עיד אל-פיטר, עיד אל-אדחא…' }, variants: [{ id: '0', en: 'Umm al-Qura', he: 'אום אל-קורא' }, { id: '-1', en: 'A day earlier', he: 'יום קודם' }, { id: '1', en: 'A day later', he: 'יום אחרי' }], icon: 'crescent', hue: '#1f8a80' },
  { id: 'lunar', name: { en: 'Lunar New Year & Mid-Autumn', he: 'ראש השנה הירחי' }, examples: { en: 'Chinese, Korean and Vietnamese', he: 'סיני, קוריאני ווייטנאמי' }, variants: [{ id: 'chinese', en: 'Chinese', he: 'סיני' }, { id: 'korean', en: 'Korean', he: 'קוריאני' }, { id: 'vietnamese', en: 'Vietnamese', he: 'וייטנאמי' }], icon: 'lantern', hue: '#d23a2a' },
  { id: 'hindu', name: { en: 'Hindu', he: 'הינדי' }, examples: { en: 'Diwali, Holi, Navratri, Ganesh Chaturthi…', he: 'דיוואלי, הולי, נבראטרי…' }, icon: 'diya', hue: '#d9822b' },
  { id: 'sikh', name: { en: 'Sikh', he: 'סיקי' }, examples: { en: 'Vaisakhi, Guru Nanak Gurpurab, Bandi Chhor…', he: 'ויסאקי, גורפורב של גורו נאנאק…' }, icon: 'wheat', hue: '#c88f1c' },
  { id: 'buddhist', name: { en: 'Buddhist', he: 'בודהיסטי' }, examples: { en: 'Vesak, Asalha Puja, Bodhi Day…', he: 'וסאק, אסאלהה פוג׳ה, יום הבודהי…' }, icon: 'lotus', hue: '#d0637a' },
  { id: 'persian', name: { en: 'Persian & Baháʼí', he: 'פרסי ובהאי' }, examples: { en: 'Nowruz, Yalda, Baháʼí holy days…', he: 'נורוז, ילדא, חגים בהאיים…' }, icon: 'sabzeh', hue: '#3f9a4a' },
  { id: 'everyday', name: { en: 'Everyday days', he: 'ימים מיוחדים' }, examples: { en: 'New Year’s, Valentine’s, Mother’s Day…', he: 'השנה האזרחית, יום האהבה, יום האם…' }, icon: 'burst', hue: '#c98a12' },
  { id: 'cultural', name: { en: 'Cultural days', he: 'ימים תרבותיים' }, examples: { en: 'Kwanzaa, Juneteenth, Día de Muertos…', he: 'קוואנזה, ג׳ונטינת׳, יום המתים…' }, icon: 'kinara', hue: '#9c3b28' },
];

/** A first guess for someone new, from their language and region (they can change it) */
export function guessPrefs(language: string, country?: string): HolidayPrefs {
  const he = /^he|^iw/i.test(language) || country === 'IL';
  const t: HolidayPrefs['traditions'] = { everyday: { on: true } };
  if (he) t.jewish = { on: true, variant: country && country !== 'IL' ? 'diaspora' : 'israel' };
  else t.christian = { on: true, variant: 'western' };
  return { traditions: t, country: country || (he ? 'IL' : undefined) };
}

// ---------------------------------------------------------------------------------------------
// Dates

const DAY = 86_400_000;
/** "YYYY-MM-DD" from a UTC-midnight time */
export const isoOf = (t: number) => new Date(t).toISOString().slice(0, 10);
export const timeOf = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
export const addDays = (iso: string, n: number) => isoOf(timeOf(iso) + n * DAY);
/** 0 = Sunday */
export const weekday = (iso: string) => new Date(timeOf(iso)).getUTCDay();
const ymd = (y: number, m: number, d: number) => isoOf(Date.UTC(y, m - 1, d));
/** The n-th given weekday of a month (n = -1: the last one) */
function nthWeekday(y: number, m: number, wd: number, n: number): string {
  if (n > 0) {
    const first = ymd(y, m, 1);
    return addDays(first, ((wd - weekday(first) + 7) % 7) + (n - 1) * 7);
  }
  const last = isoOf(Date.UTC(y, m, 0));
  return addDays(last, -((weekday(last) - wd + 7) % 7));
}

/** Calendar fields of each day of a Gregorian year in one of ICU's calendars, cached per year */
const yearCache = new Map<string, Map<string, string>>();
function calendarYear(cal: 'hebrew' | 'islamic-umalqura' | 'persian', y: number): Map<string, string> {
  const key = `${cal}:${y}`;
  const hit = yearCache.get(key);
  if (hit) return hit;
  const fmt = new Intl.DateTimeFormat(`en-u-ca-${cal}`, { year: 'numeric', month: cal === 'hebrew' ? 'long' : 'numeric', day: 'numeric', timeZone: 'UTC' });
  const map = new Map<string, string>(); // "month/day" (and "year/month/day") -> iso
  for (let t = Date.UTC(y, 0, 1); t < Date.UTC(y + 1, 0, 1); t += DAY) {
    const p: Record<string, string> = {};
    for (const part of fmt.formatToParts(new Date(t))) p[part.type] = part.value;
    const iso = isoOf(t);
    if (!map.has(`${p.month}/${p.day}`)) map.set(`${p.month}/${p.day}`, iso);
    map.set(`${p.year}/${p.month}/${p.day}`, iso);
  }
  yearCache.set(key, map);
  return map;
}
/** The Gregorian date of a Hebrew date in Hebrew year hy (month as ICU names it: Tishri, Adar II…; "Adar" = Adar II in a leap year) */
function hebrewIn(hy: number, month: string, day: number): string | undefined {
  for (const gy of [hy - 3761, hy - 3760]) {
    const m = calendarYear('hebrew', gy);
    const hit = month === 'Adar' ? m.get(`${hy}/Adar II/${day}`) ?? m.get(`${hy}/Adar/${day}`) : m.get(`${hy}/${month}/${day}`);
    if (hit) return hit;
  }
  return undefined;
}
/** The date in Gregorian year y of a Hebrew month/day (the Hebrew year that puts it in y) */
function hebrew(y: number, month: string, day: number): string | undefined {
  return [hebrewIn(y + 3760, month, day), hebrewIn(y + 3761, month, day)].find((d) => d?.startsWith(`${y}-`));
}
/** Every Gregorian date in year y of an Islamic month/day (a Hijri date can fall twice in one year) */
function hijri(y: number, month: number, day: number): string[] {
  const out: string[] = [];
  for (const [k, v] of calendarYear('islamic-umalqura', y)) {
    const parts = k.split('/');
    if (parts.length === 3 && Number(parts[1]) === month && Number(parts[2]) === day) out.push(v);
  }
  return out;
}
function persian(y: number, month: number, day: number): string | undefined {
  return calendarYear('persian', y).get(`${month}/${day}`);
}

/** Western Easter (Meeus/Jones/Butcher) */
export function easter(y: number): string {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return ymd(y, month, day);
}
/** Orthodox Easter (Julian computus, as a Gregorian date: +13 days for 1900–2099) */
export function orthodoxEaster(y: number): string {
  const a = y % 4, b = y % 7, c = y % 19, d = (19 * c + 15) % 30, e = (2 * a + 4 * b - d + 34) % 7;
  const month = Math.floor((d + e + 114) / 31), day = ((d + e + 114) % 31) + 1;
  return addDays(ymd(y, month, day), 13);
}

// ---------------------------------------------------------------------------------------------
// Sun and moon

/** Local date at a fixed UTC offset (hours) */
const localIso = (date: Date, offsetH: number) => isoOf(Math.floor((date.getTime() + offsetH * 3_600_000) / DAY) * DAY);
/** New moons from a bit before `from` to after `to` */
function newMoons(fromT: number, toT: number): Date[] {
  const out: Date[] = [];
  let t = Astronomy.MakeTime(new Date(fromT - 40 * DAY));
  for (;;) {
    const nm = Astronomy.SearchMoonPhase(0, t, 40);
    if (!nm || nm.date.getTime() > toT + 40 * DAY) break;
    out.push(nm.date);
    t = nm.AddDays(5);
  }
  return out;
}
/** When the sun reaches an ecliptic longitude (tropical) after a time */
function sunAt(lon: number, after: Date): Date {
  return Astronomy.SearchSunLongitude(lon, Astronomy.MakeTime(after), 370)!.date;
}
/** Lahiri ayanamsa, approximate (good to a few arc-minutes 1950–2100) */
const ayanamsa = (t: Date) => 23.853 + ((t.getTime() - Date.UTC(2000, 0, 1)) / (365.25 * DAY)) * 0.013969;
const siderealSun = (t: Date) => (((Astronomy.SunPosition(Astronomy.MakeTime(t)).elon - ayanamsa(t)) % 360) + 360) % 360;
/** Moon − sun elongation 0..360 */
const elongation = (t: Date) => Astronomy.PairLongitude(Astronomy.Body.Moon, Astronomy.Body.Sun, Astronomy.MakeTime(t));
/** Tithi 1..30 at a time */
const tithi = (t: Date) => Math.floor(elongation(t) / 12) + 1;

// India: Ujjain-ish reference, IST
const IST = 5.5;
const INDIA = new Astronomy.Observer(23.18, 75.77, 0);
function riseSet(obs: Astronomy.Observer, iso: string, offsetH: number, dir: 1 | -1): Date {
  // Search from local midnight of that day
  const start = new Date(timeOf(iso) - offsetH * 3_600_000);
  const r = Astronomy.SearchRiseSet(Astronomy.Body.Sun, obs, dir, Astronomy.MakeTime(start), 1);
  return r ? r.date : new Date(start.getTime() + (dir === 1 ? 6.5 : 18.5) * 3_600_000);
}
/** Sunset at a place on a local date (for candle times) */
export function sunset(lat: number, lon: number, iso: string, offsetH: number): Date {
  return riseSet(new Astronomy.Observer(lat, lon, 0), iso, offsetH, -1);
}

/** Hindu lunar months (amanta) between two times, named by the sun's sidereal sign at the starting new moon */
interface LunarMonth { name: string; start: Date; end: Date; adhika: boolean }
const HINDU_MONTHS = ['Vaishakha', 'Jyeshtha', 'Ashadha', 'Shravana', 'Bhadrapada', 'Ashvin', 'Kartika', 'Margashirsha', 'Pausha', 'Magha', 'Phalguna', 'Chaitra'];
function hinduMonths(fromT: number, toT: number): LunarMonth[] {
  const nms = newMoons(fromT, toT);
  const out: LunarMonth[] = [];
  for (let i = 0; i + 1 < nms.length; i++) {
    const s1 = Math.floor(siderealSun(nms[i]) / 30), s2 = Math.floor(siderealSun(nms[i + 1]) / 30);
    // sign 0 = Mesha (Aries) at the start → Vaishakha; 11 = Meena → Chaitra
    out.push({ name: HINDU_MONTHS[s1], start: nms[i], end: nms[i + 1], adhika: s1 === s2 });
  }
  return out;
}
/** Each local day (IST) of a lunar month with the tithi at a given hour of that day */
function dayWithTithi(m: LunarMonth, want: number, at: (iso: string) => Date, last = false): string | undefined {
  let found: string | undefined;
  for (let iso = localIso(m.start, IST); timeOf(iso) <= m.end.getTime() + DAY; iso = addDays(iso, 1)) {
    const t = at(iso);
    // Only moments inside this month: a new moon on the first evening still belongs to the month before
    if (t.getTime() <= m.start.getTime() || t.getTime() >= m.end.getTime()) continue;
    if (tithi(t) === want) { found = iso; if (!last) return iso; }
  }
  if (found) return found;
  // A tithi that never touches the chosen hour (a "lost" tithi): the first day that is already past it
  for (let iso = localIso(m.start, IST); timeOf(iso) <= m.end.getTime() + DAY; iso = addDays(iso, 1)) {
    const t = at(iso);
    if (t.getTime() > m.start.getTime() && t.getTime() < m.end.getTime() && tithi(t) > want) return iso;
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------
// The holidays

type Def = Omit<Holiday, 'date' | 'days' | 'eve' | 'expected' | 'tradition'> & { days?: number; eve?: boolean };
const D = (id: string, en: string, he: string, icon: string, hue: string, level: HolidayLevel = 'main', extra: Partial<Def> = {}): Def => ({ id, name: { en, he }, icon, hue, level, ...extra });
interface Found { def: Def; date: string; days?: number; expected?: boolean; eve?: boolean }

const ADAR = 'Adar';
function jewish(y: number, israel: boolean): Found[] {
  // A Hebrew date can fall twice in one Gregorian year (10 Tevet in January and December):
  // work out both Hebrew years that touch y and keep what lands in y
  return [...jewishOfHebrewYear(y + 3760, israel), ...jewishOfHebrewYear(y + 3761, israel)].filter((f) => f.date.startsWith(`${y}-`));
}
function jewishOfHebrewYear(hy: number, israel: boolean): Found[] {
  const H = (m: string, d: number) => hebrewIn(hy, m, d);
  const out: Found[] = [];
  const add = (def: Def, date: string | undefined, days?: number, eve = true) => { if (date) out.push({ def, date, days, eve }); };
  const ifSat = (iso: string | undefined, n: number) => (iso && weekday(iso) === 6 ? addDays(iso, n) : iso);
  add(D('rosh-hashanah', 'Rosh Hashanah', 'ראש השנה', 'apple', '#c2412d'), H('Tishri', 1), 2);
  add(D('fast-gedaliah', 'Fast of Gedaliah', 'צום גדליה', 'candle', '#8a7a5c', 'all'), ifSat(H('Tishri', 3), 1), 1, false);
  add(D('yom-kippur', 'Yom Kippur', 'יום כיפור', 'shofar', '#8a7a5c'), H('Tishri', 10));
  add(D('sukkot', 'Sukkot', 'סוכות', 'sukkah', '#5d8a2c'), H('Tishri', 15), 7);
  if (israel) add(D('simchat-torah', 'Shemini Atzeret & Simchat Torah', 'שמיני עצרת ושמחת תורה', 'scroll', '#3f6fc4'), H('Tishri', 22));
  else {
    add(D('shemini-atzeret', 'Shemini Atzeret', 'שמיני עצרת', 'scroll', '#3f6fc4'), H('Tishri', 22));
    add(D('simchat-torah', 'Simchat Torah', 'שמחת תורה', 'scroll', '#3f6fc4'), H('Tishri', 23));
  }
  add(D('hanukkah', 'Hanukkah', 'חנוכה', 'hanukkah', '#3f6fc4'), H('Kislev', 25), 8);
  add(D('asara-btevet', 'Fast of 10 Tevet', 'צום עשרה בטבת', 'candle', '#8a7a5c', 'all'), H('Tevet', 10), 1, false);
  add(D('tu-bishvat', 'Tu BiShvat', 'ט״ו בשבט', 'sapling', '#4f8f2f'), H('Shevat', 15));
  // Fast of Esther: 13 Adar, on Thursday when that is Shabbat
  const esther = H(ADAR, 13);
  add(D('taanit-esther', 'Fast of Esther', 'תענית אסתר', 'candle', '#8a7a5c', 'all'), esther && weekday(esther) === 6 ? addDays(esther, -2) : esther, 1, false);
  add(D('purim', 'Purim', 'פורים', 'mask', '#b8458f'), H(ADAR, 14));
  add(D('shushan-purim', 'Shushan Purim', 'שושן פורים', 'mask', '#b8458f', 'all'), H(ADAR, 15));
  add(D('passover', 'Passover', 'פסח', 'matzah', '#b5762a'), H('Nisan', 15), israel ? 7 : 8);
  // Yom HaShoah: 27 Nisan; Friday → Thursday, Sunday → Monday
  const shoah = H('Nisan', 27);
  add(D('yom-hashoah', 'Holocaust Remembrance Day', 'יום השואה', 'candle', '#6d6a7c'), shoah && weekday(shoah) === 5 ? addDays(shoah, -1) : shoah && weekday(shoah) === 0 ? addDays(shoah, 1) : shoah);
  // Yom HaZikaron + Yom HaAtzma'ut: 4–5 Iyar, moved so neither touches Shabbat
  let atz = H('Iyar', 5);
  if (atz) {
    const wd = weekday(atz);
    if (wd === 5) atz = addDays(atz, -1);
    else if (wd === 6) atz = addDays(atz, -2);
    else if (wd === 1) atz = addDays(atz, 1);
    add(D('yom-hazikaron', 'Memorial Day', 'יום הזיכרון', 'candle', '#6d6a7c'), addDays(atz, -1));
    add(D('yom-haatzmaut', 'Independence Day', 'יום העצמאות', 'flag', '#3f6fc4'), atz);
  }
  add(D('lag-baomer', 'Lag BaOmer', 'ל״ג בעומר', 'bonfire', '#d9822b'), H('Iyar', 18));
  add(D('yom-yerushalayim', 'Jerusalem Day', 'יום ירושלים', 'flag', '#3f6fc4', 'all'), H('Iyar', 28));
  add(D('shavuot', 'Shavuot', 'שבועות', 'scroll', '#4f8f2f'), H('Sivan', 6), israel ? 1 : 2);
  add(D('fast-tammuz', 'Fast of 17 Tammuz', 'צום י״ז בתמוז', 'candle', '#8a7a5c', 'all'), ifSat(H('Tamuz', 17), 1), 1, false);
  add(D('tisha-bav', 'Tisha B’Av', 'תשעה באב', 'candle', '#6d6a7c'), ifSat(H('Av', 9), 1));
  add(D('tu-bav', 'Tu B’Av', 'ט״ו באב', 'heart', '#d1405f', 'all'), H('Av', 15), 1, false);
  return out;
}

function christian(y: number, variant: string): Found[] {
  const out: Found[] = [];
  const west = variant !== 'orthodox', east = variant === 'orthodox' || variant === 'both';
  const add = (def: Def, date: string, days?: number) => out.push({ def, date, days, eve: false });
  if (west) {
    const e = easter(y);
    add(D('epiphany', 'Epiphany', 'חג ההתגלות', 'star8', '#c98a12', 'all'), ymd(y, 1, 6));
    add(D('ash-wednesday', 'Ash Wednesday', 'יום רביעי של האפר', 'candle', '#6d6a7c', 'all'), addDays(e, -46));
    add(D('palm-sunday', 'Palm Sunday', 'יום א׳ של הדקלים', 'wheat', '#4f8f2f', 'all'), addDays(e, -7));
    add(D('good-friday', 'Good Friday', 'יום שישי הטוב', 'candle', '#6d6a7c'), addDays(e, -2));
    add(D('easter', 'Easter', 'פסחא', 'egg', '#8a63c9'), e);
    add(D('easter-monday', 'Easter Monday', 'יום שני של הפסחא', 'egg', '#8a63c9', 'all'), addDays(e, 1));
    add(D('ascension', 'Ascension Day', 'חג העלייה', 'dove', '#4a7fe0', 'all'), addDays(e, 39));
    add(D('pentecost', 'Pentecost', 'חג השבועות הנוצרי', 'dove', '#c2412d'), addDays(e, 49));
    add(D('all-saints', 'All Saints’ Day', 'יום כל הקדושים', 'candle', '#6d6a7c', 'all'), ymd(y, 11, 1));
    add(D('advent', 'First Sunday of Advent', 'יום א׳ הראשון של האדוונט', 'candle', '#8a63c9', 'all'), addDays(ymd(y, 12, 25), -((weekday(ymd(y, 12, 25)) || 7) + 21)));
    add(D('christmas-eve', 'Christmas Eve', 'ערב חג המולד', 'star8', '#c0412f'), ymd(y, 12, 24));
    add(D('christmas', 'Christmas', 'חג המולד', 'tree', '#2f8a5b'), ymd(y, 12, 25));
  }
  if (east) {
    const e = orthodoxEaster(y);
    add(D('orthodox-christmas', 'Orthodox Christmas', 'חג המולד האורתודוקסי', 'star8', '#a2563a'), ymd(y, 1, 7));
    add(D('theophany', 'Theophany', 'חג ההתגלות האורתודוקסי', 'dove', '#4a7fe0', 'all'), ymd(y, 1, 19));
    add(D('orthodox-good-friday', 'Orthodox Good Friday', 'יום שישי הטוב האורתודוקסי', 'candle', '#6d6a7c', 'all'), addDays(e, -2));
    add(D('orthodox-easter', 'Orthodox Easter', 'פסחא האורתודוקסית', 'egg', '#a2563a'), e);
    add(D('orthodox-pentecost', 'Orthodox Pentecost', 'חג השבועות האורתודוקסי', 'dove', '#a2563a', 'all'), addDays(e, 49));
  }
  return out;
}

function muslim(y: number, shift: number): Found[] {
  const out: Found[] = [];
  const add = (def: Def, month: number, day: number, days?: number) => {
    for (const d of hijri(y, month, day)) out.push({ def, date: addDays(d, shift), days, expected: true, eve: true });
  };
  add(D('islamic-new-year', 'Islamic New Year', 'ראש השנה ההג׳רית', 'crescent', '#1f8a80'), 1, 1);
  add(D('ashura', 'Ashura', 'עאשורא', 'crescent', '#1f8a80', 'all'), 1, 10);
  add(D('mawlid', 'Mawlid', 'מולד הנביא', 'crescent', '#178c6b', 'all'), 3, 12);
  add(D('isra-miraj', 'Isra and Mi’raj', 'אל-אסראא ואל-מעראג׳', 'crescent', '#1f8a80', 'all'), 7, 27);
  // Ramadan: from 1 Ramadan up to the day before 1 Shawwal
  for (const start of hijri(y, 9, 1)) {
    const fitr = hijri(y, 10, 1).find((d) => d > start) ?? hijri(y + 1, 10, 1)[0];
    const days = fitr ? Math.round((timeOf(fitr) - timeOf(start)) / DAY) : 30;
    out.push({ def: D('ramadan', 'Ramadan', 'רמדאן', 'fanous', '#1f8a80'), date: addDays(start, shift), days, expected: true, eve: true });
  }
  add(D('laylat-al-qadr', 'Laylat al-Qadr', 'ליל אל-קדר', 'fanous', '#1f8a80', 'all'), 9, 27);
  add(D('eid-al-fitr', 'Eid al-Fitr', 'עיד אל-פיטר', 'crescent', '#178c6b'), 10, 1, 3);
  add(D('day-of-arafah', 'Day of Arafah', 'יום ערפה', 'crescent', '#1f8a80', 'all'), 12, 9);
  add(D('eid-al-adha', 'Eid al-Adha', 'עיד אל-אדחא', 'crescent', '#178c6b'), 12, 10, 4);
  return out;
}

const OFFSETS: Record<string, number> = { chinese: 8, korean: 9, vietnamese: 7 };
/**
 * The first days of lunar months 1, 5 and 8 of year y in the Chinese-style calendar at a UTC offset:
 * month 11 holds the winter solstice; a year of 13 months between two such months gets a leap month,
 * the first one that holds no principal solar term (a multiple of 30°).
 */
function lunarMonthStarts(y: number, tz: number): Map<number, string> {
  const dayStart = (iso: string) => new Date(timeOf(iso) - tz * 3_600_000);
  const sunLon = (iso: string) => Astronomy.SunPosition(Astronomy.MakeTime(dayStart(iso))).elon;
  const solstice = (yr: number) => localIso(Astronomy.Seasons(yr).dec_solstice.date, tz);
  const nms = newMoons(Date.UTC(y - 1, 10, 1), Date.UTC(y + 1, 1, 1)).map((d) => localIso(d, tz));
  const on11 = (sol: string) => nms.filter((d) => d <= sol).pop()!;
  const a = on11(solstice(y - 1)), b = on11(solstice(y));
  const months = nms.filter((d) => d >= a && d < b);
  const hasTerm = (i: number) => {
    const s = months[i], e = months[i + 1] ?? b;
    return Math.floor(sunLon(s) / 30) !== Math.floor(sunLon(e) / 30);
  };
  let leapAt = -1;
  if (months.length === 13) for (let i = 1; i < months.length; i++) if (!hasTerm(i)) { leapAt = i; break; }
  const out = new Map<number, string>();
  let n = 11;
  for (let i = 0; i < months.length; i++) {
    if (i === leapAt) continue; // a leap month repeats the number before it
    if (i > 0) n = n === 12 ? 1 : n + 1;
    if (n <= 10 && !out.has(n)) out.set(n, months[i]);
  }
  return out;
}
function lunar(y: number, variant: string): Found[] {
  const tz = OFFSETS[variant] ?? 8;
  const out: Found[] = [];
  const m = lunarMonthStarts(y, tz);
  const m1 = m.get(1)!, m5 = m.get(5)!, m8 = m.get(8)!;
  const name = variant === 'korean' ? ['Seollal', 'סאולאל', 'Chuseok', 'צ׳וסוק'] : variant === 'vietnamese' ? ['Tết', 'טט', 'Tết Trung Thu', 'טט טרונג תו'] : ['Lunar New Year', 'ראש השנה הסיני', 'Mid-Autumn Festival', 'פסטיבל אמצע הסתיו'];
  out.push({ def: D('lunar-new-year', name[0], name[1], 'lantern', '#d23a2a'), date: variant === 'korean' ? addDays(m1, -1) : m1, days: variant === 'chinese' ? 1 : 3 });
  out.push({ def: D('lantern-festival', 'Lantern Festival', 'פסטיבל הפנסים', 'lantern', '#d23a2a', 'all'), date: addDays(m1, 14) });
  out.push({ def: D('dragon-boat', 'Dragon Boat Festival', 'פסטיבל סירות הדרקון', 'wave', '#2b8c8c', 'all'), date: addDays(m5, 4) });
  out.push({ def: D('mid-autumn', name[2], name[3], 'moon', '#c98a12'), date: variant === 'korean' ? addDays(m8, 13) : addDays(m8, 14), days: variant === 'korean' ? 3 : 1 });
  return out;
}

/** Hindu and Sikh days for a Gregorian year, as observed in India */
function indic(y: number): { hindu: Found[]; sikh: Found[]; buddhist: Found[] } {
  const months = hinduMonths(Date.UTC(y, 0, 1) - 40 * DAY, Date.UTC(y, 11, 31) + 40 * DAY).filter((m) => !m.adhika);
  const inYear = (iso: string | undefined) => (iso && iso.startsWith(`${y}-`) ? iso : undefined);
  const sunrise = (iso: string) => riseSet(INDIA, iso, IST, 1);
  const sunsetI = (iso: string) => new Date(riseSet(INDIA, iso, IST, -1).getTime() + 30 * 60_000);
  const noon = (iso: string) => new Date(timeOf(iso) + (12.5 - IST) * 3_600_000);
  const afternoon = (iso: string) => new Date(timeOf(iso) + (14.5 - IST) * 3_600_000);
  const midnight = (iso: string) => new Date(timeOf(iso) + (24 - IST) * 3_600_000);
  const hindu: Found[] = [], sikh: Found[] = [], buddhist: Found[] = [];
  // Lunar Indian days follow local panchang rules (Bhadra, eclipses…) that can move them a day: "expected"
  const each = (name: string, f: (m: LunarMonth) => string | undefined, push: (iso: string) => void) => {
    for (const m of months.filter((x) => x.name === name)) { const d = inYear(f(m)); if (d) push(d); }
  };
  // Makar Sankranti: the sun enters sidereal Capricorn (270°)
  {
    let t = new Date(Date.UTC(y, 0, 5));
    while (siderealSun(t) < 269 || siderealSun(t) > 271.5) t = new Date(t.getTime() + 3_600_000 * 6);
    while (siderealSun(t) < 270) t = new Date(t.getTime() + 600_000);
    hindu.push({ def: D('makar-sankranti', 'Makar Sankranti', 'מקאר סנקרנטי', 'kite', '#d9822b'), date: localIso(t, IST) });
  }
  // Vaisakhi: the sun enters sidereal Aries
  {
    let t = new Date(Date.UTC(y, 3, 10));
    while (siderealSun(t) >= 1) t = new Date(t.getTime() + 600_000); // until it wraps past 0° (Aries)
    sikh.push({ def: D('vaisakhi', 'Vaisakhi', 'ויסאקי', 'wheat', '#c88f1c'), date: localIso(t, IST) });
  }
  // Maha Shivaratri: Magha, Krishna Chaturdashi (tithi 29) at midnight
  each('Magha', (m) => dayWithTithi(m, 29, midnight), (d) => hindu.push({ def: D('maha-shivaratri', 'Maha Shivaratri', 'מהא שיברטרי', 'moon', '#6a59b8', 'all'), date: d }));
  // Holi: the day after Holika Dahan (Phalguna Purnima at dusk)
  each('Phalguna', (m) => dayWithTithi(m, 15, sunsetI), (d) => {
    hindu.push({ def: D('holi', 'Holi', 'הולי', 'splash', '#cf3f8a'), date: addDays(d, 1) });
    sikh.push({ def: D('hola-mohalla', 'Hola Mohalla', 'הולה מוהלה', 'splash', '#c88f1c', 'all'), date: addDays(d, 2) });
  });
  // Raksha Bandhan: Shravana Purnima
  each('Shravana', (m) => dayWithTithi(m, 15, sunrise), (d) => hindu.push({ def: D('raksha-bandhan', 'Raksha Bandhan', 'רקשה בנדהן', 'heart', '#d0637a', 'all'), date: d }));
  // Ganesh Chaturthi: Bhadrapada Shukla Chaturthi at midday
  each('Bhadrapada', (m) => dayWithTithi(m, 4, noon), (d) => hindu.push({ def: D('ganesh-chaturthi', 'Ganesh Chaturthi', 'גאנש צ׳טורתי', 'lotus', '#d9822b'), date: d }));
  // Navratri: Ashvin Shukla Pratipada at sunrise, nine nights; Dussehra on Dashami
  each('Ashvin', (m) => dayWithTithi(m, 1, sunrise), (d) => hindu.push({ def: D('navratri', 'Navratri', 'נבראטרי', 'diya', '#c2412d'), date: d, days: 9 }));
  each('Ashvin', (m) => dayWithTithi(m, 10, afternoon), (d) => hindu.push({ def: D('dussehra', 'Dussehra', 'דסהרה', 'bonfire', '#c2412d'), date: d }));
  // Diwali: Ashvin Amavasya (amanta) at dusk
  each('Ashvin', (m) => dayWithTithi(m, 30, sunsetI), (d) => {
    hindu.push({ def: D('diwali', 'Diwali', 'דיוואלי', 'diya', '#d9822b'), date: d });
    sikh.push({ def: D('bandi-chhor', 'Bandi Chhor Divas', 'בנדי צ׳ור דיווס', 'diya', '#c88f1c'), date: d });
  });
  // Guru Nanak Gurpurab: Kartika Purnima
  each('Kartika', (m) => dayWithTithi(m, 15, sunrise), (d) => sikh.push({ def: D('guru-nanak', 'Guru Nanak Gurpurab', 'הולדת גורו נאנאק', 'lamp', '#c88f1c'), date: d }));
  // Vesak: Vaishakha Purnima; Asalha Puja: Ashadha Purnima (Theravada; varies by country)
  each('Vaishakha', (m) => dayWithTithi(m, 15, sunrise), (d) => buddhist.push({ def: D('vesak', 'Vesak', 'וסאק', 'lotus', '#d0637a'), date: d, expected: true }));
  each('Ashadha', (m) => dayWithTithi(m, 15, sunrise), (d) => buddhist.push({ def: D('asalha-puja', 'Asalha Puja', 'אסאלהה פוג׳ה', 'lotus', '#d0637a', 'all'), date: d, expected: true }));
  const solar = new Set(['makar-sankranti', 'vaisakhi']);
  for (const f of [...hindu, ...sikh, ...buddhist]) if (!solar.has(f.def.id)) f.expected = true;
  buddhist.push({ def: D('bodhi-day', 'Bodhi Day', 'יום הבודהי', 'leaf', '#4f8f2f', 'all'), date: ymd(y, 12, 8) });
  return { hindu, sikh, buddhist };
}

const TEHRAN = new Astronomy.Observer(35.69, 51.42, 0);
function persianDays(y: number): Found[] {
  const out: Found[] = [];
  const nowruz = persian(y, 1, 1);
  if (nowruz) {
    out.push({ def: D('nowruz', 'Nowruz', 'נורוז', 'sabzeh', '#3f9a4a'), date: nowruz });
    out.push({ def: D('sizdah-bedar', 'Sizdah Bedar', 'סיזדה בדר', 'sapling', '#3f9a4a', 'all'), date: addDays(nowruz, 12) });
    // Chaharshanbe Suri: the evening of the last Tuesday before Nowruz
    let tue = addDays(nowruz, -1);
    while (weekday(tue) !== 2) tue = addDays(tue, -1);
    out.push({ def: D('chaharshanbe-suri', 'Chaharshanbe Suri', 'צ׳הארשנבה סורי', 'bonfire', '#d9822b', 'all'), date: tue });
  }
  const yalda = persian(y, 9, 30);
  if (yalda) out.push({ def: D('yalda', 'Yalda Night', 'ליל ילדא', 'pomegranate', '#b3263c'), date: yalda });
  // Baháʼí: Naw-Rúz is the day the March equinox falls before sunset in Tehran (IRST, +3:30)
  const eq = Astronomy.Seasons(y).mar_equinox.date;
  let nr = localIso(eq, 3.5);
  if (eq.getTime() > riseSet(TEHRAN, nr, 3.5, -1).getTime()) nr = addDays(nr, 1);
  out.push({ def: D('bahai-naw-ruz', 'Naw-Rúz (Baháʼí)', 'נורוז הבהאי', 'sabzeh', '#c98a12'), date: nr, eve: true });
  out.push({ def: D('ridvan', 'Riḍván', 'רידוואן', 'rose', '#c2412d'), date: addDays(nr, 31), days: 12, eve: true });
  // Twin Holy Birthdays: the first and second days after the eighth new moon after Naw-Rúz (Tehran sunset)
  const nms = newMoons(timeOf(nr), timeOf(nr) + 300 * DAY).filter((d) => d.getTime() > timeOf(nr) - 3.5 * 3_600_000);
  const eighth = nms[7];
  if (eighth) {
    let day = localIso(eighth, 3.5);
    if (eighth.getTime() > riseSet(TEHRAN, day, 3.5, -1).getTime()) day = addDays(day, 1);
    out.push({ def: D('twin-holy-birthdays', 'Twin Holy Birthdays', 'ימי ההולדת הקדושים', 'star8', '#c98a12'), date: addDays(day, 1), days: 2, eve: true });
  }
  return out;
}

function everyday(y: number, country = 'US'): Found[] {
  const out: Found[] = [];
  const add = (def: Def, date: string, days?: number) => out.push({ def, date, days });
  add(D('new-year', 'New Year’s Day', 'השנה האזרחית החדשה', 'burst', '#c98a12'), ymd(y, 1, 1));
  add(D('valentines', 'Valentine’s Day', 'יום האהבה', 'heart', '#d1405f'), ymd(y, 2, 14));
  add(D('womens-day', 'International Women’s Day', 'יום האישה הבינלאומי', 'flower', '#b8458f', 'all'), ymd(y, 3, 8));
  add(D('earth-day', 'Earth Day', 'יום כדור הארץ', 'leaf', '#4f8f2f', 'all'), ymd(y, 4, 22));
  if (country === 'GB' || country === 'IE') add(D('mothers-day', 'Mothering Sunday', 'יום האם', 'flower', '#d0637a'), addDays(easter(y), -21));
  else if (country !== 'IL') add(D('mothers-day', 'Mother’s Day', 'יום האם', 'flower', '#d0637a'), nthWeekday(y, 5, 0, 2));
  if (country !== 'IL') add(D('fathers-day', 'Father’s Day', 'יום האב', 'tie', '#4a7fe0'), nthWeekday(y, 6, 0, 3));
  else { const fam = hebrew(y, 'Shevat', 30); if (fam) add(D('family-day', 'Family Day', 'יום המשפחה', 'heart', '#d0637a'), fam); }
  add(D('halloween', 'Halloween', 'ליל כל הקדושים', 'pumpkin', '#d9822b', 'all'), ymd(y, 10, 31));
  if (country === 'US') add(D('thanksgiving', 'Thanksgiving', 'חג ההודיה', 'wheat', '#b5762a'), nthWeekday(y, 11, 4, 4));
  const s = Astronomy.Seasons(y);
  add(D('longest-day', 'Longest day', 'היום הארוך בשנה', 'sun', '#c98a12', 'all'), localIso(s.jun_solstice.date, 0));
  add(D('longest-night', 'Longest night', 'הלילה הארוך בשנה', 'moonsun', '#6a59b8', 'all'), localIso(s.dec_solstice.date, 0));
  add(D('new-years-eve', 'New Year’s Eve', 'ערב השנה האזרחית', 'burst', '#c98a12'), ymd(y, 12, 31));
  return out;
}

function cultural(y: number): Found[] {
  return [
    { def: D('st-patricks', 'St Patrick’s Day', 'יום פטריק הקדוש', 'clover', '#2f8a5b', 'all'), date: ymd(y, 3, 17) },
    { def: D('juneteenth', 'Juneteenth', 'ג׳ונטינת׳', 'star8', '#c2412d'), date: ymd(y, 6, 19) },
    { def: D('dia-de-muertos', 'Día de Muertos', 'יום המתים', 'marigold', '#d9822b'), date: ymd(y, 11, 1), days: 2 },
    { def: D('kwanzaa', 'Kwanzaa', 'קוואנזה', 'kinara', '#9c3b28'), date: ymd(y, 12, 26), days: 7 },
  ];
}

const cache = new Map<string, Holiday[]>();
/** Every holiday of the chosen traditions that touches a Gregorian year */
export function holidaysOfYear(y: number, prefs: HolidayPrefs): Holiday[] {
  const key = `${y}:${JSON.stringify(prefs)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const t = prefs.traditions || {};
  const out: Holiday[] = [];
  const push = (tradition: TraditionId, list: Found[]) => {
    const level = t[tradition]?.level ?? 'main';
    for (const f of list) {
      if (level === 'main' && f.def.level !== 'main') continue;
      out.push({
        id: f.def.id, tradition, date: f.date, days: f.days ?? f.def.days ?? 1, eve: f.eve ?? f.def.eve ?? false,
        expected: Boolean(f.expected), level: f.def.level, name: f.def.name, icon: f.def.icon, hue: f.def.hue,
      });
    }
  };
  if (t.jewish?.on) push('jewish', jewish(y, t.jewish.variant !== 'diaspora'));
  if (t.christian?.on) push('christian', christian(y, t.christian.variant || 'western'));
  if (t.muslim?.on) push('muslim', muslim(y, Math.max(-1, Math.min(1, Number(t.muslim.variant) || 0))));
  if (t.lunar?.on) push('lunar', lunar(y, t.lunar.variant || 'chinese'));
  if (t.hindu?.on || t.sikh?.on || t.buddhist?.on) {
    const i = indic(y);
    if (t.hindu?.on) push('hindu', i.hindu);
    if (t.sikh?.on) push('sikh', i.sikh);
    if (t.buddhist?.on) push('buddhist', i.buddhist);
  }
  if (t.persian?.on) push('persian', persianDays(y));
  if (t.everyday?.on) push('everyday', everyday(y, prefs.country));
  if (t.cultural?.on) push('cultural', cultural(y));
  out.sort((a, b) => a.date.localeCompare(b.date) || a.name.en.localeCompare(b.name.en));
  if (cache.size > 64) cache.clear();
  cache.set(key, out);
  return out;
}

/** Holidays that touch the dates from..to (inclusive, YYYY-MM-DD), multi-day ones included */
export function holidaysBetween(from: string, to: string, prefs: HolidayPrefs): Holiday[] {
  const y1 = Number(from.slice(0, 4)) - 1, y2 = Number(to.slice(0, 4));
  const out: Holiday[] = [];
  const seen = new Set<string>();
  for (let y = y1; y <= y2; y++) {
    for (const h of holidaysOfYear(y, prefs)) {
      const end = addDays(h.date, h.days - 1);
      const k = `${h.id}:${h.date}`;
      if (end >= from && h.date <= to && !seen.has(k)) { seen.add(k); out.push(h); }
    }
  }
  return out;
}

/** Which day of a multi-day holiday a date is (1-based), or 0 when outside it */
export function dayOfHoliday(h: Holiday, iso: string): number {
  const n = Math.round((timeOf(iso) - timeOf(h.date)) / DAY) + 1;
  return n >= 1 && n <= h.days ? n : 0;
}

/** A short line for chat and Today: "Hanukkah · day 5 of 8", "Passover in 3 days" */
export function holidayLine(h: Holiday, today: string, lang: 'en' | 'he' = 'en'): string {
  const name = h.name[lang];
  const n = dayOfHoliday(h, today);
  if (n) return h.days > 1 ? (lang === 'he' ? `${name} · יום ${n} מתוך ${h.days}` : `${name} · day ${n} of ${h.days}`) : (lang === 'he' ? `היום ${name}` : `Today is ${name}`);
  const inDays = Math.round((timeOf(h.date) - timeOf(today)) / DAY);
  if (inDays === 1) return lang === 'he' ? (h.eve ? `${name} מתחיל הערב` : `${name} מחר`) : (h.eve ? `${name} begins this evening` : `${name} is tomorrow`);
  return lang === 'he' ? `${name} בעוד ${inDays} ימים` : `${name} in ${inDays} days`;
}
