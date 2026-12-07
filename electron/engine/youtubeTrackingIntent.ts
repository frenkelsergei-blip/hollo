import { isAssistantName } from './assistantNames';
export function parseYouTubeTrackingIntent(prompt: string, assistant = 'Hollo'): { channel?: string } | null {
  let text = prompt.trim().replace(/[.!?]+$/, '');
  const prefix = text.match(/^([^,:]+)[,:]\s*(.+)$/);
  if (prefix && isAssistantName(prefix[1], assistant)) text = prefix[2];
  const command = text.match(/^(?:(?:can|could) you\s+)?(?:please\s+)?(?:follow|track|subscribe to|add)\s+(.+)$/i)
    ?? text.match(/^(?:בבקשה\s+)?(?:תעקוב אחרי|תעקבי אחרי|עקוב אחרי|תוסיף את|תוסיף)\s+(.+)$/);
  if (!command) return null;
  const url = command[1].match(/https?:\/\/(?:www\.|m\.)?youtube\.com\/(?:@[\p{L}\p{N}_.-]+|channel\/UC[\w-]{22})(?=[/?#\s.,!]|$)/iu)?.[0];
  if (!url && !/\byoutube\b|יו[\s-]?טיוב/i.test(command[1])) return null;
  const handle = command[1].match(/(?:^|\s)(@[\p{L}\p{N}_.-]+)/u)?.[1];
  return { channel: (url || handle)?.replace(/[.,!?]+$/, '') };
}
