/**
 * What the daily digest may write into the Brain folder. Pure, so it can be tested on its own.
 *
 * A private conversation (one that read WhatsApp/Telegram messages) never goes into the folder as
 * text: at most a short summary from the local model, and no facts are learned from it.
 */
export interface DigestMessage {
  conv: string;
  role: string;
  text: string;
  at: number;
}

interface ConvLike {
  title: string;
  private?: boolean;
  messages: Array<{ role: string; content: string; timestamp: number }>;
}

export function splitForDigest(conversations: ConvLike[], since: number): { open: DigestMessage[]; secret: Array<{ title: string; messages: DigestMessage[] }> } {
  const open: DigestMessage[] = [];
  const secret: Array<{ title: string; messages: DigestMessage[] }> = [];
  for (const c of conversations) {
    const msgs = c.messages.filter((m) => m.timestamp > since).map((m) => ({ conv: c.title, role: m.role, text: m.content, at: m.timestamp }));
    if (msgs.length === 0) continue;
    if (c.private) secret.push({ title: c.title, messages: msgs });
    else open.push(...msgs);
  }
  return { open, secret };
}

/** The summary the local model wrote, trimmed: no quotes, no long text, one paragraph */
export function cleanPrivateSummary(raw: string | null | undefined): string | null {
  const text = (raw || '')
    .replace(/["“”«»]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 400);
  return text.length >= 8 ? text : null;
}
