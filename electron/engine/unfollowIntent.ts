/**
 * "Stop following @channel on YouTube" / "תפסיק לעקוב אחרי @x בטוויטר". Pure, so it can be tested.
 */
import { isAssistantName } from './assistantNames';
export type FollowPlatform = 'youtube' | 'x';

export interface UnfollowIntent {
  /** Unknown: the caller looks the name up in both lists */
  platform?: FollowPlatform;
  target: string;
}

export function parseUnfollowIntent(prompt: string, assistant = 'Hollo'): UnfollowIntent | null {
  let text = prompt.replace(/[‎‏⁦-⁩]/g, '').trim().replace(/[.!?]+$/, '');
  const prefix = text.match(/^([^,:]+)[,:]\s*(.+)$/);
  if (prefix && isAssistantName(prefix[1], assistant)) text = prefix[2];
  const en = text.match(/^(?:(?:can|could|would) you\s+)?(?:please\s+)?(?:unfollow|stop (?:following|tracking|watching)|unsubscribe from|remove)\s+(.+)$/i);
  const he = text.match(/^(?:בבקשה\s+)?(?:תפסיק(?:י)?|הפסק|תפסיקו)\s+לעקוב\s+(?:אחרי|אחר)\s+(.+)$/)
    ?? text.match(/^(?:בבקשה\s+)?(?:בטל|תבטל|תבטלי)\s+(?:את\s+)?(?:ה)?מעקב\s+(?:אחרי|אחר)\s+(.+)$/)
    ?? text.match(/^(?:בבקשה\s+)?(?:תוריד|תורידי|תסיר|תסירי|הסר)\s+(?:את\s+)?(.+?)\s+(?:מה|מ)(?:מעקב|פיד|פידים|מקורות)\b.*$/);
  const rest = en?.[1] ?? he?.[1];
  if (!rest) return null;
  // WhatsApp/Telegram chats have their own follow settings (chatTrackingIntent)
  if (/whats\s?app|telegram|וואטסאפ|ואטסאפ|ווטסאפ|ווצאפ|טלגרם/i.test(rest)) return null;
  const ytUrl = rest.match(/https?:\/\/(?:www\.|m\.)?youtube\.com\/(?:@[\p{L}\p{N}_.-]+|channel\/UC[\w-]{22})/iu)?.[0];
  const xUrl = rest.match(/(?:https?:\/\/)?(?:www\.)?(?:x|twitter)\.com\/([a-z0-9_]{1,15})/i)?.[1];
  const handle = rest.match(/(?:^|\s)@([\p{L}\p{N}_.-]+)/u)?.[1]?.replace(/[.,!?]+$/, '');
  const saysYouTube = /\byoutube\b|יו[\s-]?טיוב/i.test(rest);
  const saysX = /\bon\s+(?:x|twitter)\b|\b(?:x|twitter)\s+(?:account|profile)\b|(?:^|\s)ב(?:[\s\-־]*)(?:x|twitter|טוויטר|איקס|אקס)(?=\s|$)/i.test(rest);
  // "remove" alone is too common ("remove the milk", "remove @dana from the task"): it needs a
  // link, or a handle together with YouTube, X or "feed"
  if (/^remove\b/i.test(text) && !(ytUrl || xUrl || (handle && (saysYouTube || saysX || /\bfeeds?\b/i.test(rest))))) return null;
  if (ytUrl) return { platform: 'youtube', target: ytUrl };
  if (xUrl) return { platform: 'x', target: xUrl.toLowerCase() };
  const name = handle ? `@${handle}` : rest.replace(/\s+(?:on|from|in)\s+(?:youtube|x|twitter|my feeds?).*$/i, '').replace(/\s*(?:ב|מ)(?:יוטיוב|טוויטר|איקס|אקס|x)\s*$/i, '').trim();
  if (!name || name.length > 60) return null;
  if (!handle && !saysYouTube && !saysX) return null;
  return { platform: saysYouTube ? 'youtube' : saysX ? 'x' : undefined, target: name };
}

/** One form for a YouTube channel entry: "@Name", a channel URL or an id */
export function channelKey(value: string): string {
  return value.trim().toLowerCase().replace(/^https?:\/\/(?:www\.|m\.)?youtube\.com\//, '').replace(/\/$/, '').replace(/^(?!@|channel\/|uc)/, '@');
}

/** The list without the channel; `removed` says whether it was there */
export function withoutChannel(channels: string[], target: string): { channels: string[]; removed: string[] } {
  const key = channelKey(target);
  const removed = channels.filter((c) => channelKey(c) === key);
  return { channels: channels.filter((c) => channelKey(c) !== key), removed };
}

export const xHandleOf = (target: string) => target.replace(/^@/, '').toLowerCase();
