/**
 * The small relay for the WhatsApp line, as a Cloudflare Worker that runs in YOUR Cloudflare
 * account (the free plan is enough). Hollo deploys it for you, or you can paste it yourself.
 *
 * Why it exists: Meta delivers WhatsApp messages to a public HTTPS address (a "webhook"), and
 * Hollo is an app on your computer, which isn't reachable from the internet and is sometimes off.
 * The relay receives each message, checks Meta's signature, and keeps it until Hollo picks it up.
 * Hollo deletes each message from the relay as soon as it has it; anything not picked up is
 * deleted after 7 days. Status updates (sent/read receipts) are never stored. Replies don't go
 * through the relay: Hollo sends them to Meta directly.
 *
 * Endpoints: GET/POST /webhook (Meta), GET /pull and POST /ack (Hollo, with the relay secret),
 * GET /health (Hollo, with the relay secret).
 */
export const RELAY_WORKER_VERSION = 1;

export const RELAY_WORKER_SOURCE = String.raw`// Hollo WhatsApp relay v${RELAY_WORKER_VERSION}. Runs in your own Cloudflare account.
// Secrets: APP_SECRET (Meta app secret), VERIFY_TOKEN and RELAY_SECRET (made by Hollo).
// Binding: BOX = Durable Object class Box (SQLite).
const KEEP_MS = 7 * 24 * 3600 * 1000;

export class Box {
  constructor(state) {
    this.sql = state.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS m (id TEXT PRIMARY KEY, at INTEGER, body TEXT)');
  }
  async fetch(req) {
    const path = new URL(req.url).pathname;
    if (path === '/put') {
      const { id, body } = await req.json();
      this.sql.exec('INSERT OR IGNORE INTO m VALUES (?, ?, ?)', id, Date.now(), body);
      this.sql.exec('DELETE FROM m WHERE at < ?', Date.now() - KEEP_MS);
      return new Response('ok');
    }
    if (path === '/pull') {
      const rows = this.sql.exec('SELECT id, at, body FROM m ORDER BY at LIMIT 50').toArray();
      return Response.json({ messages: rows });
    }
    if (path === '/ack') {
      const { ids } = await req.json();
      for (const id of (ids || []).slice(0, 100)) this.sql.exec('DELETE FROM m WHERE id = ?', String(id));
      return new Response('ok');
    }
    return new Response('not found', { status: 404 });
  }
}

function same(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function signed(raw, header, secret) {
  if (!header || !secret) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw)));
  const hex = Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('');
  return same('sha256=' + hex, header);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const box = env.BOX.get(env.BOX.idFromName('inbox'));
    if (url.pathname === '/webhook' && req.method === 'GET') {
      const ok = url.searchParams.get('hub.mode') === 'subscribe' && same(url.searchParams.get('hub.verify_token') || '', env.VERIFY_TOKEN || '');
      return ok ? new Response(url.searchParams.get('hub.challenge') || '') : new Response('forbidden', { status: 403 });
    }
    if (url.pathname === '/webhook' && req.method === 'POST') {
      const raw = await req.text();
      if (!(await signed(raw, req.headers.get('x-hub-signature-256'), env.APP_SECRET))) return new Response('bad signature', { status: 401 });
      let body;
      try { body = JSON.parse(raw); } catch { return new Response('ok'); }
      for (const entry of body.entry || []) {
        for (const change of entry.changes || []) {
          const value = change.value || {};
          for (const m of value.messages || []) {
            const keep = { message: m, contacts: value.contacts || [], phoneNumberId: value.metadata && value.metadata.phone_number_id };
            await box.fetch('https://box/put', { method: 'POST', body: JSON.stringify({ id: String(m.id), body: JSON.stringify(keep) }) });
          }
        }
      }
      return new Response('ok');
    }
    if (!same(req.headers.get('authorization') || '', 'Bearer ' + (env.RELAY_SECRET || ''))) return new Response('unauthorized', { status: 401 });
    if (url.pathname === '/health') return Response.json({ ok: true, version: ${RELAY_WORKER_VERSION} });
    if (url.pathname === '/pull' && req.method === 'GET') return box.fetch('https://box/pull');
    if (url.pathname === '/ack' && req.method === 'POST') return box.fetch('https://box/ack', { method: 'POST', body: await req.text() });
    return new Response('not found', { status: 404 });
  },
};
`;
