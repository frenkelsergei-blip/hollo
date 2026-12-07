import type { PrivateChatMode } from '../types';
import { isAssistantName } from './assistantNames';

type ChatKind = 'group' | 'channel' | 'person';

export type ChatTrackingIntent = { action: 'list'; app?: 'whatsapp' | 'telegram'; kind?: ChatKind }
  | { action: 'follow' | 'unfollow'; name: string; app?: 'whatsapp' | 'telegram'; kind?: ChatKind; mode?: Exclude<PrivateChatMode, 'off' | 'never'> };

const APP_NAME = /(?:whats\s?app|וואטסאפ|ואטסאפ|ווטסאפ|ווצאפ|ווטצאפ|טלגרם|telegram)/i;

/** Match explicit chat-management requests. Ordinary "follow a team" prompts keep their normal route. */
export function parseChatTrackingIntent(prompt: string, assistantName = 'Hollo'): ChatTrackingIntent | null {
  let text = prompt.trim().replace(/[.!?]+$/, '').trim();
  const prefix = text.match(/^([^,:]+)[,:]\s*(.+)$/);
  if (prefix && isAssistantName(prefix[1], assistantName)) text = prefix[2];
  const source = text.match(APP_NAME)?.[0];
  const app = source ? (/tele|טלגרם/i.test(source) ? 'telegram' : 'whatsapp') : undefined;

  if (/^(?:(?:show|tell)\s+me\s+)?(?:which|what)\b.*\b(?:groups|channels|chats)\b.*\b(?:following|tracking|active|on)\b/i.test(text)
    || /^(?:תראה לי\s+)?(?:איל[ו]?|איזה|איזו|אילו)\s+(?:קבוצות|ערוצים|צ['’]?אטים).*?(?:מעקב|מופעל|עוקב|פעיל)/.test(text)) {
    const groups = /\bgroups\b|קבוצות/i.test(text);
    const channels = /\bchannels\b|ערוצים/i.test(text);
    const kind = groups === channels ? undefined : groups ? 'group' : 'channel';
    return { action: 'list', app, kind };
  }

  const en = text.match(/^(?:please\s+)?(follow|start following|stop following|unfollow)\s+(.+)$/i);
  const he = text.match(/^(?:בבקשה\s+)?(תעקוב אחרי|תעקבי אחרי|עקוב אחרי|תתחיל לעקוב אחרי|תפסיק לעקוב אחרי|הפסק לעקוב אחרי|בטל מעקב אחר)\s+(.+)$/);
  const request = en || he;
  if (!request) return null;
  let name = request[2].trim();
  const kind = /^(?:the\s+)?(?:whats\s?app\s+|telegram\s+)?group\s+|^(?:ה)?קבוצ[הת]\s+/i.test(name) ? 'group'
    : /^(?:the\s+)?(?:telegram\s+)?channel\s+|^(?:ה)?ערוץ\s+/i.test(name) ? 'channel'
      : /^(?:the\s+)?contact\s+|^(?:ה)?איש קשר\s+/i.test(name) ? 'person' : undefined;
  if (!app && !kind) return null;
  const modePhrase = name.match(/\s+(?:for|בשביל|עבור|כדי למצוא)\s+(?:the\s+)?(dates(?:\s*(?:&|and)\s*(?:tasks|requests))?|deals(?:\s*(?:&|and)\s*news)?|reply reminders|תאריכים(?: ומשימות)?|משימות|מבצעים(?: ו(?:ל)?חדשות)?|תזכורות(?: לתשובה)?)$/i);
  let mode: Exclude<PrivateChatMode, 'off' | 'never'> | undefined;
  if (modePhrase) {
    mode = /deal|מבצע/i.test(modePhrase[1]) ? 'deals' : /reply|תזכור/i.test(modePhrase[1]) ? 'reply' : 'dates';
    name = name.slice(0, modePhrase.index).trim();
  }
  name = name
    .replace(/^(?:the\s+)?(?:(?:whats\s?app|telegram)\s+)?(?:(?:group|channel|contact)\s+)/i, '')
    .replace(/^(?:ה)?(?:קבוצ[הת]|ערוץ|איש קשר)\s+/, '')
    .replace(/\s+(?:on|in)\s+(?:whats\s?app|telegram)$/i, '')
    .replace(/\s+(?:ב)?(?:וואטסאפ|ואטסאפ|ווטסאפ|ווצאפ|ווטצאפ|טלגרם)$/i, '')
    .replace(/^["'“‘״]+|["'”’״]+$/g, '')
    .trim();
  if (!name) return null;
  return { action: /stop|unfollow|תפסיק|הפסק|בטל/i.test(request[1]) ? 'unfollow' : 'follow', name, app, kind, mode };
}
