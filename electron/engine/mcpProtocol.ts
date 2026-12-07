/**
 * The parts of talking to MCP servers that need no process or network: reading "KEY=value" lines
 * from the form, the reconnect back-off, splitting stdout into messages, and reading an HTTP
 * reply that may come as JSON or as server-sent events. Pure, so it can be tested.
 */

export const MCP_PROTOCOL_VERSION = '2025-03-26';

/**
 * "KEY=value" (env) or "Header: value" (headers), one per line. Blank lines and "#" comments are
 * skipped; the first "=" or ":" splits, so values may contain either.
 */
export function parseKeyValueLines(text: string, sep: '=' | ':'): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const at = line.indexOf(sep);
    if (at <= 0) continue;
    const key = line.slice(0, at).trim();
    const value = line.slice(at + 1).trim();
    if (sep === '=' ? /^[A-Za-z_][A-Za-z0-9_]*$/.test(key) : /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/.test(key)) out[key] = value;
  }
  return out;
}

/** Wait before reconnect attempt `failures` (1, 2, …): 1 s, 2 s, 4 s … up to 60 s. */
export function reconnectDelay(failures: number): number {
  if (failures <= 0) return 0;
  return Math.min(60_000, 1000 * 2 ** (failures - 1));
}

/** Complete lines from a stream: what to handle now, and what to keep for the next chunk. */
export function splitLines(buffer: string, chunk: string): { lines: string[]; rest: string } {
  const all = (buffer + chunk).split('\n');
  const rest = all.pop() || '';
  return { lines: all.map((l) => l.trim()).filter(Boolean), rest };
}

export interface RpcReply {
  id?: number | string;
  result?: unknown;
  error?: { message?: string; code?: number };
}

/**
 * The reply to request `id` from an HTTP body: plain JSON (one reply or a batch), or an SSE stream
 * whose `data:` events carry the messages (notifications before the reply are skipped).
 */
export function readHttpReply(body: string, contentType: string, id: number | string): RpcReply | null {
  const messages: unknown[] = [];
  if (/text\/event-stream/i.test(contentType)) {
    for (const event of body.split(/\r?\n\r?\n/)) {
      const data = event
        .split(/\r?\n/)
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).replace(/^ /, ''))
        .join('\n');
      if (!data) continue;
      try {
        messages.push(JSON.parse(data));
      } catch {
        /* a keep-alive or a partial event */
      }
    }
  } else if (body.trim()) {
    const parsed = JSON.parse(body) as unknown;
    messages.push(...(Array.isArray(parsed) ? parsed : [parsed]));
  }
  const flat = messages.flatMap((m) => (Array.isArray(m) ? m : [m])) as RpcReply[];
  return flat.find((m) => m && m.id === id && ('result' in m || 'error' in m)) || null;
}

/** The last few lines a server wrote to stderr: usually the reason it failed to start. */
export function stderrTail(text: string, max = 300): string {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const tail = lines.slice(-3).join(' · ');
  return tail.length > max ? `…${tail.slice(-max)}` : tail;
}
