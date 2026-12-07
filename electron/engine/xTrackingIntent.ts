import { isAssistantName } from './assistantNames';
export function parseXProfile(input: string): string | undefined {
  const text = input.replace(/[\u200e\u200f\u2066-\u2069]/g, '').trim().replace(/[.!?,]+$/, '');
  const match = text.match(/^@([a-z0-9_]{1,15})$/i)
    ?? text.match(/^(?:https?:\/\/)?(?:www\.)?(?:x|twitter)\.com\/([a-z0-9_]{1,15})\/?(?:[?#]\S*)?$/i);
  const handle = match?.[1].toLowerCase();
  return handle && !/^(?:home|explore|search|compose|settings|notifications|messages|i|intent|share|login|signup)$/.test(handle)
    ? handle : undefined;
}

export function parseXTrackingIntent(prompt: string, assistant = 'Hollo'): { handle?: string } | null {
  let text = prompt.replace(/[\u200e\u200f\u2066-\u2069]/g, '').trim().replace(/[.!?]+$/, '');
  const prefix = text.match(/^([^,:]+)[,:]\s*(.+)$/);
  if (prefix && isAssistantName(prefix[1], assistant)) text = prefix[2];
  const en = text.match(/^(?:(?:can|could|would) you\s+)?(?:please\s+)?(?:track|monitor|follow|keep track of)\s+(.+)$/i);
  const he = text.match(/^(?:בבקשה\s+)?(?:(?:אני (?:רוצה|צריך) שתעקוב)|(?:תעקוב|תעקבי|עקוב|תתחיל לעקוב)|(?:את[ה]? )?יכול[ה]? לעקוב)(?:\s+לי)?\s+(?:אחריי?|אחר)\s+(.+)$/);
  const request = en?.[1] ?? he?.[1];
  if (!request) return null;
  const profile = request.match(/(?:^|\s)(@\w+|(?:https?:\/\/)?(?:www\.)?(?:x|twitter)\.com\/\S+)/i)?.[1];
  const isX = /(?:\bon\s+(?:x|twitter)\b|(?:^|\s)ב(?:פלטפורמת\s+|[\s\-־–—]*)(?:x|twitter|טוויטר|איקס|אקס)(?=\s|[?.,!]|$))/i.test(request)
    || Boolean(profile && !profile.startsWith('@'));
  return isX ? { handle: profile ? parseXProfile(profile) : undefined } : null;
}
