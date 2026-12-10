import type { HolloAppState } from '../types';
import { matchChats } from './skills';
import { isAssistantName } from './assistantNames';

export type TeamTrackingIntent =
  | { action: 'list' }
  | { action: 'clarify' }
  | { action: 'follow' | 'unfollow'; team: string; nameHe?: string };

export interface CanonicalTeam {
  name: string;
  nameHe?: string;
  aliases: string[];
}

/**
 * Common sports teams (Hebrew + English + common typos/nicknames) so chat commands and
 * dashboard lookups resolve cleanly even without typing the exact English spelling.
 */
const KNOWN_TEAMS: CanonicalTeam[] = [
  // Israeli football
  { name: 'Maccabi Haifa', nameHe: 'מכבי חיפה', aliases: ['maccabi haifa', 'מכבי חיפה', 'חיפה'] },
  { name: 'Maccabi Tel Aviv', nameHe: 'מכבי תל אביב', aliases: ['maccabi tel aviv', 'maccabi tlv', 'מכבי תל אביב', 'מכבי תא', 'מכבי ת"א'] },
  { name: 'Hapoel Beer Sheva', nameHe: 'הפועל באר שבע', aliases: ['hapoel beer sheva', 'hapoel beersheva', 'הפועל באר שבע', 'הפועל ב"ש', 'באר שבע'] },
  { name: 'Beitar Jerusalem', nameHe: 'בית"ר ירושלים', aliases: ['beitar jerusalem', 'ביתר ירושלים', 'בית"ר ירושלים', 'ביתר'] },
  { name: 'Hapoel Tel Aviv', nameHe: 'הפועל תל אביב', aliases: ['hapoel tel aviv', 'הפועל תל אביב', 'הפועל ת"א'] },
  { name: 'Hapoel Haifa', nameHe: 'הפועל חיפה', aliases: ['hapoel haifa', 'הפועל חיפה'] },
  { name: 'Maccabi Netanya', nameHe: 'מכבי נתניה', aliases: ['maccabi netanya', 'מכבי נתניה'] },
  { name: 'Hapoel Jerusalem', nameHe: 'הפועל ירושלים', aliases: ['hapoel jerusalem', 'הפועל ירושלים'] },
  // European football
  { name: 'AC Milan', nameHe: 'מילאן', aliases: ['ac milan', 'milan', 'מילאן', 'איי סי מילאן', 'אי סי מילאן'] },
  { name: 'Inter Milan', nameHe: 'אינטר', aliases: ['inter milan', 'inter', 'אינטר', 'אינטר מילאן'] },
  { name: 'Real Madrid', nameHe: 'ריאל מדריד', aliases: ['real madrid', 'ריאל מדריד', 'ריאל'] },
  { name: 'Barcelona', nameHe: 'ברצלונה', aliases: ['barcelona', 'fc barcelona', 'barca', 'ברצלונה', 'בארסה'] },
  { name: 'Atletico Madrid', nameHe: 'אתלטיקו מדריד', aliases: ['atletico madrid', 'אתלטיקו מדריד', 'אתלטיקו'] },
  { name: 'Juventus', nameHe: 'יובנטוס', aliases: ['juventus', 'juve', 'יובנטוס', 'יובה'] },
  { name: 'Napoli', nameHe: 'נאפולי', aliases: ['napoli', 'נאפולי'] },
  { name: 'AS Roma', nameHe: 'רומא', aliases: ['as roma', 'roma', 'רומא'] },
  { name: 'Arsenal', nameHe: 'ארסנל', aliases: ['arsenal', 'ארסנל'] },
  { name: 'Liverpool', nameHe: 'ליברפול', aliases: ['liverpool', 'ליברפול'] },
  { name: 'Manchester City', nameHe: 'מנצ׳סטר סיטי', aliases: ['manchester city', 'man city', 'מנצסטר סיטי', 'מנצ׳סטר סיטי', 'סיטי'] },
  { name: 'Manchester United', nameHe: 'מנצ׳סטר יונייטד', aliases: ['manchester united', 'man united', 'man utd', 'מנצסטר יונייטד', 'מנצ׳סטר יונייטד', 'יונייטד'] },
  { name: 'Chelsea', nameHe: 'צ׳לסי', aliases: ['chelsea', 'צלסי', 'צ׳לסי'] },
  { name: 'Tottenham Hotspur', nameHe: 'טוטנהאם', aliases: ['tottenham', 'tottenham hotspur', 'spurs', 'טוטנהאם'] },
  { name: 'Bayern Munich', nameHe: 'באיירן מינכן', aliases: ['bayern munich', 'bayern', 'באיירן מינכן', 'באיירן'] },
  { name: 'Borussia Dortmund', nameHe: 'דורטמונד', aliases: ['borussia dortmund', 'dortmund', 'דורטמונד', 'בורוסיה דורטמונד'] },
  { name: 'Paris Saint-Germain', nameHe: 'פריז סן ז׳רמן', aliases: ['psg', 'paris saint germain', 'paris sg', 'פריז סן זרמן', 'פריז סן ז׳רמן', 'פסז', 'פ.ס.ז'] },
  // NBA & Basketball
  {
    name: 'Portland Trail Blazers',
    nameHe: 'פורטלנד טרייל בלייזרס',
    aliases: ['portland trail blazers', 'portland trail blazzers', 'portland blazers', 'trail blazers', 'portland', 'פורטלנד', 'פורטלנד טרייל בלייזרס', 'טרייל בלייזרס', 'בלייזרס', 'deni avdija', 'avdija', 'דני אבדיה', 'אבדיה'],
  },
  { name: 'Los Angeles Lakers', nameHe: 'לוס אנג׳לס לייקרס', aliases: ['los angeles lakers', 'la lakers', 'lakers', 'לייקרס', 'לוס אנגלס לייקרס'] },
  { name: 'Golden State Warriors', nameHe: 'גולדן סטייט ווריורס', aliases: ['golden state warriors', 'warriors', 'גולדן סטייט', 'ווריורס'] },
  { name: 'Boston Celtics', nameHe: 'בוסטון סלטיקס', aliases: ['boston celtics', 'celtics', 'בוסטון סלטיקס', 'סלטיקס'] },
  { name: 'Denver Nuggets', nameHe: 'דנבר נאגטס', aliases: ['denver nuggets', 'nuggets', 'דנבר נאגטס', 'נאגטס'] },
  { name: 'Washington Wizards', nameHe: 'וושינגטון וויזארדס', aliases: ['washington wizards', 'wizards', 'וושינגטון וויזארדס', 'וויזארדס'] },
  { name: 'Miami Heat', nameHe: 'מיאמי היט', aliases: ['miami heat', 'מיאמי היט'] },
  { name: 'New York Knicks', nameHe: 'ניו יורק ניקס', aliases: ['new york knicks', 'knicks', 'ניקס', 'ניו יורק ניקס'] },
  { name: 'Oklahoma City Thunder', nameHe: 'אוקלהומה סיטי ת׳אנדר', aliases: ['oklahoma city thunder', 'okc thunder', 'okc', 'אוקלהומה סיטי', 'תאנדר'] },
  { name: 'Dallas Mavericks', nameHe: 'דאלאס מאבריקס', aliases: ['dallas mavericks', 'mavs', 'mavericks', 'דאלאס מאבריקס', 'מאבריקס'] },
  { name: 'Milwaukee Bucks', nameHe: 'מילווקי באקס', aliases: ['milwaukee bucks', 'bucks', 'מילווקי באקס'] },
  { name: 'Phoenix Suns', nameHe: 'פיניקס סאנס', aliases: ['phoenix suns', 'suns', 'פיניקס סאנס'] },
  { name: 'San Antonio Spurs', nameHe: 'סן אנטוניו ספרס', aliases: ['san antonio spurs', 'סן אנטוניו ספרס', 'סן אנטוניו'] },
  { name: 'Maccabi Tel Aviv Basketball', nameHe: 'מכבי תל אביב כדורסל', aliases: ['מכבי תל אביב כדורסל', 'maccabi tel aviv basketball'] },
];

const normKey = (s: string) =>
  s
    .toLowerCase()
    .replace(/[\u0591-\u05C7]/g, '')
    .replace(/["'״׳’‘`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

const ALIAS_MAP = new Map<string, CanonicalTeam>();
for (const team of KNOWN_TEAMS) {
  ALIAS_MAP.set(normKey(team.name), team);
  if (team.nameHe) ALIAS_MAP.set(normKey(team.nameHe), team);
  for (const alias of team.aliases) ALIAS_MAP.set(normKey(alias), team);
}

/** Collapse accidental double letters (e.g. "blazzers" -> "blazers") for fuzzy matching. */
const squeeze = (s: string) => normKey(s).replace(/([a-z])\1+/g, '$1');

const SQUEEZED_MAP = new Map<string, CanonicalTeam>();
for (const team of KNOWN_TEAMS) {
  SQUEEZED_MAP.set(squeeze(team.name), team);
  for (const alias of team.aliases) {
    const sq = squeeze(alias);
    if (sq && !SQUEEZED_MAP.has(sq)) SQUEEZED_MAP.set(sq, team);
  }
}

/** Resolve a user-supplied team string (Hebrew, English, or slight typo) to its canonical name. */
export function resolveKnownTeam(input: string): { name: string; nameHe?: string } | null {
  const key = normKey(input);
  if (!key) return null;
  const exact = ALIAS_MAP.get(key);
  if (exact) return { name: exact.name, nameHe: exact.nameHe };
  const sq = squeeze(input);
  const fuzzy = SQUEEZED_MAP.get(sq);
  if (fuzzy) return { name: fuzzy.name, nameHe: fuzzy.nameHe };
  return null;
}

/** Produce search candidates for TheSportsDB (canonical name, typo-squeezed, and stripped prefix). */
export function sportsSearchCandidates(rawTeam: string): string[] {
  const clean = rawTeam.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const known = resolveKnownTeam(clean);
  const candidates: string[] = [];
  const push = (v?: string) => {
    const t = (v || '').trim();
    if (t && !candidates.some((x) => x.toLowerCase() === t.toLowerCase())) candidates.push(t);
  };
  if (known) push(known.name);
  push(clean);
  // Common typo fix: doubled consonants like "blazzers" -> "blazers"
  const unsqueezed = clean.replace(/([a-zA-Z])\1{1,}/g, (m, ch: string) => {
    // Keep legitimate English doubles like "ll", "ss", "tt", "ee", "oo", "cc" only if they aren't causing misses
    if (/^[zjqvxk]$/i.test(ch)) return ch;
    return m;
  });
  push(unsqueezed);
  // Strip club prefixes/suffixes ("AC Milan" -> "Milan", "FC Barcelona" -> "Barcelona")
  const stripped = clean.replace(/^(?:ac|fc|as|sc|cf|afc|ssc|cd)\s+/i, '').replace(/\s+(?:fc|cf|sc|bc)$/i, '').trim();
  push(stripped);
  return candidates;
}

const CHAT_APP = /(?:whats\s?app|וואטסאפ|ואטסאפ|ווטסאפ|ווצאפ|ווטצאפ|טלגרם|telegram|ערוץ|channel|איש קשר|contact)/i;
const SPORTS_HINT = /\b(?:team|club|fc|nba|soccer|football|basketball)\b|קבוצת\s+(?:ה)?(?:כדורגל|כדורסל|ספורט)|ספורט|כדורגל|כדורסל/i;
const STOCK_HINT = /\b(?:stock|ticker|share|etf|crypto|coin)\b|מניי?ה|מניות|קריפטו/i;

/**
 * Match direct follow/unfollow/list sports team commands so users can manage teams naturally
 * in chat ("תעקוב אחרי ריאל מדריד", "follow Arsenal", "תפסיק לעקוב אחרי פורטלנד") without
 * ever needing to open Settings.
 */
export function parseTeamTrackingIntent(
  prompt: string,
  state: HolloAppState,
  assistantName = 'Hollo'
): TeamTrackingIntent | null {
  let text = prompt.trim().replace(/[.!?]+$/, '').trim();
  const prefix = text.match(/^([^,:]+)[,:]\s*(.+)$/);
  if (prefix && isAssistantName(prefix[1], assistantName)) {
    text = prefix[2].trim();
  }
  if (!text || CHAT_APP.test(text) || STOCK_HINT.test(text)) return null;

  // List followed sports teams
  if (
    /^(?:(?:show|tell)\s+me\s+)?(?:which|what)\s+(?:sports?\s+)?teams?\b.*(?:follow|track|watching)/i.test(text) ||
    /^(?:my\s+teams|list\s+(?:my\s+)?teams)$/i.test(text) ||
    /^(?:תראה לי\s+)?(?:איזה|אילו|איזו|מה)\s+(?:ה)?קבוצות(?:\s+ספורט)?\s+(?:אני עוקב|במעקב|שלי)/.test(text) ||
    /^(?:אחרי\s+)?(?:איזה|אילו)\s+קבוצות(?:\s+ספורט)?\s+אני\s+עוקב/.test(text)
  ) {
    return { action: 'list' };
  }

  const en = text.match(
    /^(?:please\s+)?(?:could you\s+|can you\s+)?(follow|start following|track|add|stop following|unfollow|remove)\s+(.+)$/i
  );
  const he = text.match(
    /^(?:בבקשה\s+)?(?:(?:אפשר|אתה יכול)\s+)?((?:שתעקוב אחרי|תעקוב אחרי|תעקבי אחרי|עקוב אחרי|תתחיל לעקוב אחרי|תוסיף את|הוסף את|תפסיק לעקוב אחרי|תפסיקי לעקוב אחרי|הפסק לעקוב אחרי|בטל מעקב אחר(?:י)?|תסיר את|תמחק את|לעקוב אחרי))\s+(.+)$/
  );
  const match = en || he;
  if (!match) return null;

  const verb = match[1].toLowerCase();
  const isUnfollow = /stop|unfollow|remove|תפסיק|הפסק|בטל|תסיר|תמחק/.test(verb);
  const isAddOrRemove = /^(?:add|remove|תוסיף את|הוסף את|תסיר את|תמחק את)$/i.test(verb);

  let raw = match[2].trim();
  if (/^(?:(?:a |the )?(?:new )?(?:team|group|club)|(?:ה)?קבוצה(?: חדשה)?|(?:ה)?קבוצת ספורט)$/i.test(raw)) {
    return { action: 'clarify' };
  }
  // Strip trailing phrasing like "to my teams" / "מהקבוצות שלי" / "לקבוצות"
  const mentionsTeamsList =
    /\b(?:to|from)\s+(?:my\s+)?teams?\b/i.test(raw) || /(?:ל|מ)ה?קבוצות(?:\s+שלי)?(?:\s+במעקב)?$/.test(raw);
  if (isAddOrRemove && !mentionsTeamsList && !SPORTS_HINT.test(raw)) return null;

  const hasSportsHint = SPORTS_HINT.test(raw) || mentionsTeamsList;
  const hasGroupWord = /^(?:ה)?קבוצ[הת]\s+/.test(raw);

  raw = raw
    .replace(/\s+(?:to|from)\s+(?:my\s+)?(?:followed\s+)?teams?$/i, '')
    .replace(/\s+(?:ל|מ)ה?קבוצות(?:\s+שלי)?(?:\s+במעקב)?$/, '')
    .replace(/^(?:the\s+)?(?:sports?\s+|football\s+|soccer\s+|basketball\s+)?(?:team|club)\s+/i, '')
    .replace(/^(?:ה)?קבוצ[הת]\s+(?:(?:ה)?(?:כדורגל|כדורסל|ספורט)\s+)?/, '')
    .replace(/^(?:את\s+)/, '')
    .replace(/^["'“‘״׳]+|["'”’״׳]+$/g, '')
    .trim();

  if (!raw || raw.length > 60) return null;

  // If the user didn't mention sports and this matches an existing WhatsApp/Telegram chat, let chat tracking handle it
  if (!hasSportsHint && (state.privacy.whatsappEnabled || state.privacy.telegramEnabled)) {
    const knownTeam = resolveKnownTeam(raw);
    const alreadyFollowedTeam = (state.profile?.teams || []).some(
      (t) => normKey(t.name).includes(normKey(raw)) || (t.nameHe && normKey(t.nameHe).includes(normKey(raw)))
    );
    if (!knownTeam && !alreadyFollowedTeam) {
      const chatHits = matchChats(state, raw, { kind: hasGroupWord ? 'group' : undefined });
      if (chatHits.length > 0) return null;
    }
  }

  // Avoid catching generic sentences like "follow up with Dan tomorrow" or "follow the instructions"
  if (/^(?:up\b|the\s+(?:instructions|steps|plan|guide|link|rules)|me\b|him\b|her\b|them\b)/i.test(raw)) {
    return null;
  }

  const known = resolveKnownTeam(raw);
  if (known) {
    return { action: isUnfollow ? 'unfollow' : 'follow', team: known.name, nameHe: known.nameHe };
  }

  const followedAlready = (state.profile?.teams || []).some(
    (team) => [team.name, team.nameHe].some((name) => name && normKey(name) === normKey(raw)),
  );
  if (hasGroupWord && !hasSportsHint && !followedAlready) return null;
  // An unknown name is a team only when the sentence says it's sports. "Track my package",
  // "track NVDA" or "follow @someone" go to the assistant instead of becoming a "team".
  if (!hasSportsHint && !followedAlready) return null;

  return {
    action: isUnfollow ? 'unfollow' : 'follow',
    team: raw,
    nameHe: /[\u0590-\u05FF]/.test(raw) ? raw : undefined,
  };
}
