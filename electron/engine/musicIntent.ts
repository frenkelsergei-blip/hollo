import type { YouTubeMusicResult } from '../connectors/builtin/youtubeMusic';
import { isAssistantName } from './assistantNames';

const SERVICE = /(?:\byoutube\s*music\b|יוטיוב\s*מ(?:יוזיק|וזיק))/i;
const MAC = /(?:\b(?:on|through)\s+(?:(?:my|the|this)\s+)?(?:mac(?:book)?|desktop|computer)\b|במחשב(?:\s+שלי)?|במק(?:\s+שלי)?)(?=\s|$)/gi;
const PHONE = /\b(?:on|through)\s+(?:(?:my|the|this)\s+)?(?:phone|iphone|android)\b|(?:ב|על ה)(?:טלפון|אייפון|אנדרואיד|פלאפון|נייד)(?=\s|$)/i;
const MUSIC_HE = /^(?:(?:את\s+)?(?:השיר|שיר|מוזיקה)(?=\s|$))/;
const MUSIC_EN = /^(?:(?:the|a|some)\s+)?(?:song|track|music)(?=\s|$)/i;

/** Handles unambiguous playback commands without waiting on a language model. */
export function parseMacMusicIntent(prompt: string, assistantName = 'Hollo'): { query: string; hebrew: boolean } | null {
  let text = prompt.trim().replace(/[.!?]+$/, '').trim();
  const prefix = text.match(/^([^,:]+)[,:]\s*(.+)$/);
  if (prefix && isAssistantName(prefix[1], assistantName)) text = prefix[2];
  if (PHONE.test(text) || /\bspotify\b|\bapple\s+music\b|ספוטיפיי|אפל מיוזיק/i.test(text)) return null;

  const he = text.match(/^(?:בבקשה\s+)?(תפעיל(?:י)?|הפעל|תנגן|נגן|שים|תשים)\s+(?:לי\s+)?(.+)$/);
  const en = text.match(/^(?:please\s+)?(?:could you\s+|can you\s+)?(?:play|put on)\s+(?:me\s+)?(.+)$/i);
  if (!he && !en) return null;
  const description = (he?.[2] ?? en?.[1] ?? '').trim();
  const link = /^https?:\/\/(?:music\.youtube\.com|(?:www\.)?youtube\.com|youtu\.be)\//i.test(description);
  const music = he ? MUSIC_HE : MUSIC_EN;
  if (!music.test(description) && !SERVICE.test(description) && !link && he?.[1] !== 'תנגן' && he?.[1] !== 'נגן') return null;

  const query = description
    .replace(/(?:^|\s)(?:(?:on|in|via|דרך)\s+|ב-?)?(?:youtube\s*music|יוטיוב\s*מ(?:יוזיק|וזיק))(?=\s|$)/gi, ' ')
    .replace(MAC, '')
    .trim()
    .replace(music, '')
    .trim()
    .replace(/^(?:את|בשם)\s+|^called\s+/i, '')
    .replace(/\s+(?:בבקשה|please)$/i, '')
    .replace(/^["“‘׳״]+|["”’׳״]+$/g, '')
    .trim();
  return { query: /^(?:בבקשה|please|the|את)$/i.test(query) ? '' : query, hebrew: Boolean(he) };
}

export function parseMusicAnswer(prompt: string, hebrew: boolean): { query: string; hebrew: boolean } | null {
  const query = prompt.trim().replace(/[.!]+$/, '');
  if (!query || query.length > 140 || /[?\n]/.test(query) || PHONE.test(query)) return null;
  if (/^(?:yes|no|cancel|stop|open|show|tell|what|where|when|how|why|thanks|never mind)\b/i.test(query)
    || /^(?:כן|לא|עזוב|עזבי|בטל|תבטל|תעצור|תפתח|תראה|תגיד|תודה|מה השעה|איפה|מתי|כמה|למה)(?=\s|$)/.test(query)) return null;
  return { query, hebrew };
}

export function musicReply(data: unknown, fallback: string, hebrew: boolean): string {
  if (!hebrew) return fallback;
  const playback = data as YouTubeMusicResult['data'] | undefined;
  switch (playback?.status) {
    case 'playing': {
      const track = playback.track;
      if (!track) return fallback;
      return `מתנגן עכשיו ב־YouTube Music במחשב: ״${track.title}״${track.artist ? ` של ${track.artist}` : ''}.`;
    }
    case 'missing': return 'לא מצאתי תוצאה שאפשר לנגן ב־YouTube Music. נסה להגיד את שם השיר ואת שם האמן.';
    case 'invalid': return 'כדי לנגן מקישור, שלח קישור לשיר מסוים ב־YouTube Music או לסרטון ב־YouTube.';
    case 'unavailable': return 'YouTube Music דיווח שהשיר הזה אינו זמין לניגון.';
    case 'silent': return 'השיר התחיל להתנגן, אבל הנגן של YouTube Music מושתק.';
    case 'ad': return 'YouTube Music עדיין מנגן פרסומת. השיר עוד לא התחיל.';
    case 'unconfirmed': return 'YouTube Music נפתח, אבל לא הצלחתי לוודא שהשיר מתנגן. אפשר לבדוק בחלון הנגן במחשב.';
    case 'closed': return 'חלון YouTube Music נסגר לפני שהצלחתי לוודא שהשיר מתנגן.';
    case 'busy': return 'YouTube Music עדיין מטפל בבקשת הניגון הקודמת.';
    case 'disabled': return 'החיבור ל־Mac Local Hub כבוי בהגדרות של Hollo.';
    case 'error': return 'לא הצלחתי להתחיל ניגון ב־YouTube Music. אפשר לבדוק את חלון הנגן ואת חיבור האינטרנט במחשב.';
    default: return fallback;
  }
}
