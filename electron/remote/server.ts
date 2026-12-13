import { extensions } from '../extensions';
import { phoneMayCall } from '../engine/phoneAccess';
import { extensionFile, extensionFileType, phoneExtension } from '../engine/phoneExtensions';
import { remoteIndexHtml } from './remoteIndex';
import { isFreeOpenRouterModel } from '../engine/openrouterFree';
import http from 'http';
import { Readable } from 'stream';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { isTailscaleIp, tailscaleBin } from '../platform';
import { RemoteAccessStatus } from '../types';
import { actionPermission } from '../engine/actionExecutor';

/**
 * Hollo on the phone.
 *
 * A small HTTP server that serves the same React UI the desktop window uses, plus a bridge
 * (`/orion-remote.js`) that implements `window.hollo` over HTTP:
 *   POST /api/call   { method, args }  → runs the same handler the desktop IPC uses
 *   GET  /api/events (SSE)            → state changes, streaming replies, brain progress…
 *
 * Security
 *  - Every request needs a pairing cookie (one-time 6-digit PIN). Loopback is NOT trusted,
 *    because `tailscale serve` proxies from 127.0.0.1.
 *  - Host header must be this computer (LAN IP, *.local, Tailscale 100.x / *.ts.net) — blocks DNS rebinding.
 *  - POSTs must be JSON from an allowed Origin (CSRF).
 *  - PIN guessing is rate limited.
 *  - Secrets are never sent to the phone (credentials and API keys are masked), and methods
 *    that set keys or run arbitrary commands are not callable remotely.
 */

type Handler = (event: unknown, ...args: unknown[]) => unknown;

export interface RemoteServerDeps {
  handlers: Map<string, Handler>;
  /** Folder with the built renderer (index.html + assets) */
  distDir: string;
  /** Compiled preload, used to map bridge method names → IPC channels */
  preloadPath: string;
  getPinSecret: () => string;
  getSigningKey: () => string;
  /** Rotating the PIN also signs every paired phone out */
  rotatePin: () => void;
}

const MASK = '••••••';
// Match secret-bearing key names (apiKey, signingKey, etc.) without masking bare identifier fields like item.key
const SECRET_KEY = /(.+key|token|pass|secret|password|pin|paircode)$/i;

// What a paired phone may call is an allowlist (electron/engine/phoneAccess.ts): new methods stay Mac-only


/**
 * Connector actions the phone may run directly (its own screens), by permission level: reads of
 * the connectors those screens show, and the few writes they make when you tap (podcast sync,
 * coding jobs, and the screens extensions add). Sends and anything that can't be undone never run this way; from the phone they
 * go through chat, where they wait for your OK like every write asked for from the phone.
 */
const PHONE_READ_CONNECTORS = new Set(['feeds', 'weather', 'web_search', 'projects', ...extensions().flatMap((x) => x.phone?.readConnectors || [])]);
const PHONE_SCREEN_WRITES = new Set(['feeds.sync_apple_podcasts', 'projects.continue_job', 'projects.stop_job', ...extensions().flatMap((x) => x.phone?.writes || [])]);

export function phoneMayRun(connector: string, action: string): boolean {
  const permission = actionPermission(connector, action);
  if (permission === 'read') return PHONE_READ_CONNECTORS.has(connector);
  if (permission === 'write') return PHONE_SCREEN_WRITES.has(`${connector}.${action}`);
  return false;
}

/**
 * The phone may ADD or replace a provider API key, never read one (keys come back masked) and never
 * change anything else in the credentials (CLI paths, URLs). The phone sends back the masked
 * placeholders for keys it did not touch; those are dropped so real keys are never overwritten.
 */
const PHONE_WRITABLE_KEY = /^(openrouter|anthropic|openai|gemini|elevenLabs)ApiKey$|^azureSpeechKey$/;
function phoneCredentialPatch(patch: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!patch || typeof patch !== 'object') return out;
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    // The free OpenRouter model may be picked from the phone too (free ones only; '' = the recommended one)
    if (k === 'openrouterCustomModel' && typeof v === 'string' && (v === '' || isFreeOpenRouterModel(v))) {
      out[k] = v.trim();
      continue;
    }
    if (!PHONE_WRITABLE_KEY.test(k) || typeof v !== 'string') continue;
    const key = v.trim();
    if (!key || key.includes(MASK) || key.length > 400 || /\s/.test(key)) continue;
    out[k] = key;
  }
  return out;
}

/** Methods the phone answers by itself (they would act on the computer's screen, not the phone). */
const PHONE_LOCAL_METHODS = ['ensureMic', 'openMicSettings', 'toggleWidget', 'hideWidget', 'openMainWindow', 'openFolder', 'startLmStudio'];

let server: http.Server | null = null;
let deps: RemoteServerDeps | null = null;
let currentPort = 0;
let lastError = '';
const sseClients = new Set<http.ServerResponse>();
let pairings = 0;
const failedPins: number[] = [];

/** Pairing diagnostics (never the PIN or cookie value): ~/Library/Logs/Hollo/remote-pairing.log */
function pairLog(req: http.IncomingMessage, event: string): void {
  try {
    const dir = path.join(os.homedir(), 'Library', 'Logs', 'Hollo');
    fs.mkdirSync(dir, { recursive: true });
    const cookie = readCookie(req, pairCookieName(req)) || readCookie(req, 'orion_pair');
    const line = [
      new Date().toISOString(),
      event,
      `${req.method} ${req.url}`,
      `host=${req.headers.host || ''}`,
      `proto=${req.headers['x-forwarded-proto'] || 'http'}`,
      `cookie=${cookie ? (cookie.length === 48 ? 'present' : 'malformed') : 'none'}`,
      `ua=${String(req.headers['user-agent'] || '').slice(0, 120)}`,
    ].join(' | ');
    const file = path.join(dir, 'remote-pairing.log');
    // At most ~1 MB, plus the one before it
    if (fs.existsSync(file) && fs.statSync(file).size > 1_000_000) fs.renameSync(file, `${file}.1`);
    fs.appendFileSync(file, line + '\n');
  } catch {
    /* diagnostics only */
  }
}
let channelMap: Record<string, string> | null = null;

// ---------- helpers ----------

function lanAddresses(): Array<{ address: string; tailscale: boolean }> {
  const out: Array<{ address: string; tailscale: boolean }> = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const ni of list || []) {
      if (ni.family !== 'IPv4' || ni.internal) continue;
      out.push({ address: ni.address, tailscale: isTailscaleIp(ni.address) });
    }
  }
  return out;
}

function isAllowedHost(hostHeader: string | undefined): boolean {
  if (!hostHeader) return false;
  const host = hostHeader.replace(/:\d+$/, '').replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return true;
  const name = os.hostname().toLowerCase().replace(/\.local$/, '');
  if (host === name || host === `${name}.local`) return true;
  if (/^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/.test(host)) return true;
  return lanAddresses().some((a) => a.address === host);
}

function cookieValue(): string {
  if (!deps) return '';
  return crypto.createHmac('sha256', deps.getSigningKey()).update(`paired:${deps.getPinSecret()}`).digest('hex').slice(0, 48);
}

function readCookie(req: http.IncomingMessage, name: string): string {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return '';
}

/**
 * Separate cookie per scheme. Cookies ignore the port, so the secure address (https://mac.ts.net)
 * and the plain one (http://mac.ts.net:4321) share one jar — and a browser refuses to let a plain
 * page replace a Secure cookie of the same name, which looped the plain address back to the PIN.
 */
function pairCookieName(req: http.IncomingMessage): string {
  // Neither is the old shared name "orion_pair": a phone may still hold a Secure one under it
  return isHttps(req) ? 'orion_pair_s' : 'orion_pair_h';
}

function isPaired(req: http.IncomingMessage): boolean {
  const want = cookieValue();
  // "orion_pair" = pairings made before the split (still valid on either address)
  const names = isHttps(req) ? ['orion_pair_s', 'orion_pair'] : ['orion_pair_h', 'orion_pair'];
  return names.some((n) => {
    const got = readCookie(req, n);
    return Boolean(got && want && got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want)));
  });
}

/** Only when a proxy (tailscale serve) says the phone's connection is HTTPS — a ts.net name alone can be plain HTTP. */
/**
 * Came over HTTPS: only Tailscale Serve, which runs on this computer, ends HTTPS and forwards to us,
 * so its header counts only on a connection from this computer. Anyone on the Wi-Fi could send it.
 */
function isHttps(req: http.IncomingMessage): boolean {
  const from = String(req.socket?.remoteAddress || '');
  const local = from === '127.0.0.1' || from === '::1' || from === '::ffff:127.0.0.1';
  return local && String(req.headers['x-forwarded-proto'] || '').toLowerCase() === 'https';
}

function pinLocked(): boolean {
  const cutoff = Date.now() - 15 * 60 * 1000;
  while (failedPins.length && failedPins[0] < cutoff) failedPins.shift();
  return failedPins.length >= 8;
}

function tryPair(req: http.IncomingMessage, res: http.ServerResponse, pin: string): boolean {
  if (!deps || pinLocked()) return false;
  const want = deps.getPinSecret();
  const ok = pin.length === want.length && crypto.timingSafeEqual(Buffer.from(pin), Buffer.from(want));
  if (!ok) {
    failedPins.push(Date.now());
    return false;
  }
  const value = cookieValue();
  pairings += 1;
  res.setHeader(
    'Set-Cookie',
    `${pairCookieName(req)}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${90 * 24 * 3600}${isHttps(req) ? '; Secure' : ''}`
  );
  return true;
}

/** Deep copy without secrets: masks credential/API-key style fields. */
export function redactForRemote(value: unknown, depth = 0): unknown {
  if (depth > 12 || value === null || typeof value !== 'object') return value;
  if (Buffer.isBuffer(value) || ArrayBuffer.isView(value)) return value;
  if (Array.isArray(value)) return value.map((v) => redactForRemote(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (k === '_secrets') continue;
    if (typeof v === 'string' && v && SECRET_KEY.test(k)) out[k] = MASK;
    else if ((k === 'env' || k === 'headers') && v && typeof v === 'object' && !Array.isArray(v)) out[k] = Object.fromEntries(Object.keys(v).map((e) => [e, MASK]));
    else out[k] = redactForRemote(v, depth + 1);
  }
  return out;
}

/** JSON with binary payloads (audio, wav) carried as base64. */
function encode(value: unknown): string {
  return JSON.stringify(value, (_k, v) => {
    if (v && typeof v === 'object' && (v as { type?: string }).type === 'Buffer' && Array.isArray((v as { data?: unknown }).data)) {
      return { __u8: Buffer.from((v as { data: number[] }).data).toString('base64') };
    }
    if (ArrayBuffer.isView(v)) return { __u8: Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('base64') };
    return v;
  });
}

function decodeArgs(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(decodeArgs);
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    if (typeof o.__u8 === 'string' && Object.keys(o).length === 1) return new Uint8Array(Buffer.from(o.__u8, 'base64'));
    return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, decodeArgs(v)]));
  }
  return value;
}

/** Bridge method name → IPC channel, read from the compiled preload so it never drifts. */
function getChannelMap(): Record<string, string> {
  if (channelMap) return channelMap;
  const map: Record<string, string> = {};
  try {
    const src = fs.readFileSync(deps!.preloadPath, 'utf8');
    const re = /(\w+):\s*\(([^)]*)\)\s*=>\s*(?:\{\s*(?:return\s+)?)?[\w.]*ipcRenderer\.invoke\(\s*'([^']+)'/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src))) map[m[1]] = m[3];
  } catch (err) {
    console.error('[Hollo remote] could not read preload', err);
  }
  channelMap = map;
  return map;
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const text = typeof body === 'string' ? body : encode(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(text);
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

function readBody(req: http.IncomingMessage, limit = 12 * 1024 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('Body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// ---------- pages ----------

const HEAD_META = `
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
<meta name="theme-color" content="#f8f5ee" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#211e1a" media="(prefers-color-scheme: dark)">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="apple-mobile-web-app-title" content="Hollo">
<link rel="apple-touch-icon" href="/assets/hollo-logo.png">
<link rel="manifest" href="/manifest.webmanifest">`;

/** Studio look for the phone's pre-app pages: paper, a warm stage with the Threshold mark, serif type. */
const PAIR_STYLE = `<style>
  :root{color-scheme:light dark;--paper:#f8f5ee;--stage:#f1e3d4;--surface:#fffdf8;--ink:#27221e;--muted:#6c6259;--rule:#e2d6c8;--accent:#b64232;--soft:#f7e4dd;--on:#fff;
    --serif:"Instrument Serif",ui-serif,"New York","Iowan Old Style",Georgia,serif;--sans:-apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui,sans-serif}
  @media (prefers-color-scheme:dark){:root{--paper:#211e1a;--stage:#2c251f;--surface:#29251f;--ink:#f5ece1;--muted:#bbada0;--rule:#4a4138;--accent:#ffab97;--soft:#483027;--on:#2b1712}}
  *{box-sizing:border-box}
  html,body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.5 var(--sans);-webkit-font-smoothing:antialiased;-webkit-tap-highlight-color:transparent}
  .screen{min-height:100dvh;display:flex;flex-direction:column}
  .stage{position:relative;display:grid;place-items:center;min-height:min(42dvh,360px);padding:calc(env(safe-area-inset-top) + 18px) 24px 26px;
    background:radial-gradient(120% 90% at 50% 100%,var(--soft) 0%,transparent 60%),var(--stage);border-radius:0 0 32px 32px;overflow:hidden}
  .brand{position:absolute;top:calc(env(safe-area-inset-top) + 16px);left:22px;font:400 24px/1 var(--serif);letter-spacing:-.01em}
  .brand i,h1 i{font-style:normal;color:var(--accent)}
  .mark{position:relative;width:132px;height:132px;color:var(--accent)}
  .mark svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
  .door{fill:var(--surface);opacity:0;animation:fade .9s ease .8s forwards}
  .arch{stroke-dasharray:100;stroke-dashoffset:100;animation:draw 1.05s cubic-bezier(.65,0,.35,1) .1s forwards}
  .star{transform-box:fill-box;transform-origin:center;transform:scale(0) rotate(-90deg);animation:pop .6s cubic-bezier(.34,1.56,.64,1) .75s forwards,breathe 2.6s ease-in-out 1.5s infinite}
  .halo{transform-box:fill-box;transform-origin:center;fill:var(--accent);opacity:0;animation:halo 2.6s ease-out 1.5s infinite}
  .ring{position:absolute;left:50%;top:50%;width:250px;height:250px;margin:-125px 0 0 -125px;border-radius:50%;border:1px solid var(--rule);opacity:.7}
  .ring+.ring{width:360px;height:360px;margin:-180px 0 0 -180px;opacity:.45}
  .body{flex:1;display:flex;flex-direction:column;padding:28px 24px calc(env(safe-area-inset-bottom) + 18px);width:100%;max-width:480px;margin:0 auto;
    animation:rise .6s cubic-bezier(.2,.8,.2,1) .35s both}
  .eyebrow{margin:0 0 8px;font-size:11px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--accent)}
  h1{margin:0;font:400 clamp(2.5rem,11vw,3.2rem)/.98 var(--serif);letter-spacing:-.02em}
  .lede{margin:12px 0 0;color:var(--muted);font-size:15px;line-height:1.5}
  .lede b{color:var(--ink);font-weight:600}
  .pin{position:relative;display:block;margin-top:26px}
  .pin input{position:absolute;inset:0;width:100%;height:100%;opacity:.01;border:0;font-size:16px;color:transparent;caret-color:transparent;background:transparent;z-index:2}
  .cells{display:grid;grid-template-columns:repeat(6,1fr);gap:8px}
  .cells span{display:grid;place-items:center;aspect-ratio:.86;border-radius:14px;border:1px solid var(--rule);background:var(--surface);
    font:400 clamp(1.9rem,9vw,2.4rem)/1 var(--serif);transition:border-color .15s,box-shadow .15s,transform .15s}
  .cells span:nth-child(3){margin-inline-end:6px}
  .cells span[data-on]{border-color:var(--accent);box-shadow:0 0 0 4px var(--soft)}
  .cells span[data-on]::after{content:"";width:2px;height:38%;border-radius:2px;background:var(--accent);animation:blink 1s steps(1) infinite}
  .cells span[data-full]{transform:translateY(-1px)}
  .err{min-height:22px;margin:12px 0 0;color:var(--accent);font-size:14px;font-weight:600}
  .bad .cells{animation:shake .42s ease}
  .foot{margin-top:auto;padding-top:22px}
  button{width:100%;min-height:54px;border:0;border-radius:16px;font:650 17px/1 var(--sans);color:var(--on);background:var(--accent);cursor:pointer;transition:opacity .15s,transform .15s}
  button:active{transform:scale(.985)}
  button:disabled{opacity:.45}
  .note{display:flex;gap:8px;align-items:flex-start;justify-content:center;margin:14px 0 0;color:var(--muted);font-size:12.5px;line-height:1.45;text-align:center}
  .note svg{flex:none;margin-top:2px}
  .done h1{text-align:center}.done .lede{text-align:center}
  .done .star{animation:pop .6s cubic-bezier(.34,1.56,.64,1) .45s forwards,burst 1s ease 1.05s}
  .done .bar{width:120px;height:3px;margin:26px auto 0;border-radius:3px;background:var(--rule);overflow:hidden}
  .done .bar i{display:block;height:100%;width:0;background:var(--accent);animation:fill 1.1s cubic-bezier(.65,0,.35,1) .2s forwards}
  @keyframes draw{to{stroke-dashoffset:0}} @keyframes fade{to{opacity:.85}}
  @keyframes pop{to{transform:scale(1) rotate(0)}} @keyframes breathe{50%{transform:scale(.85)}}
  @keyframes burst{40%{transform:scale(1.25)}}
  @keyframes halo{0%{transform:scale(.35);opacity:.3}70%,100%{transform:scale(1.8);opacity:0}}
  @keyframes rise{from{opacity:0;transform:translateY(14px)}}
  @keyframes blink{50%{opacity:0}} @keyframes fill{to{width:100%}}
  @keyframes shake{20%{transform:translateX(-8px)}40%{transform:translateX(7px)}60%{transform:translateX(-5px)}80%{transform:translateX(3px)}}
  @media (prefers-reduced-motion:reduce){*,*::after{animation:none!important}.arch{stroke-dashoffset:0}.door{opacity:.85}.star{transform:none}.done .bar i{width:100%}}
  @media (min-width:700px){.stage{border-radius:0 0 40px 40px;min-height:380px}}
  @media (max-height:700px){.stage{min-height:30dvh;padding-bottom:18px}.mark{width:100px;height:100px}.body{padding-top:20px}.pin{margin-top:18px}}
</style>`;

const PAIR_MARK = `<div class="mark" aria-hidden="true"><span class="ring"></span><span class="ring"></span><svg viewBox="0 0 48 48" fill="none">
  <path class="door" d="M11.5 40.3V20.5a12.5 12.5 0 0 1 25 0v19.8Z"/><circle class="halo" cx="24" cy="26.2" r="8.8"/>
  <path class="arch" pathLength="100" d="M11.5 40.3V20.5a12.5 12.5 0 0 1 25 0v19.8" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>
  <path class="star" d="M24 17.4C24 23.03 27.17 26.2 32.8 26.2C27.17 26.2 24 29.37 24 35C24 29.37 20.83 26.2 15.2 26.2C20.83 26.2 24 23.03 24 17.4Z" fill="currentColor"/></svg></div>`;

function pairPage(error = ''): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Hollo · Pair this phone</title>${HEAD_META}${PAIR_STYLE}</head>
<body><main class="screen${error ? ' bad' : ''}">
  <section class="stage"><div class="brand">Hollo<i>.</i></div>${PAIR_MARK}</section>
  <form class="body" method="POST" action="/pair" id="f">
    <p class="eyebrow">Pair this phone</p>
    <h1>Connect to your computer<i>.</i></h1>
    <p class="lede">Type the six digits shown on the computer in <b>Hollo → Settings → Phone pairing</b>. You only do this once.</p>
    <label class="pin">
      <input id="pin" name="pin" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required autofocus aria-label="6-digit PIN">
      <span class="cells" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span><span></span></span>
    </label>
    <p class="err" role="alert">${error}</p>
    <div class="foot">
      <button type="submit" id="go">Pair this phone</button>
      <p class="note"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3"/></svg>Your phone talks only to your computer, over your private network.</p>
    </div>
  </form>
</main>
<script>
(function(){
  var f=document.getElementById('f'),pin=document.getElementById('pin'),go=document.getElementById('go');
  var cells=[].slice.call(document.querySelectorAll('.cells span')),sent=false;
  function paint(){
    var v=pin.value.replace(/\\D/g,'').slice(0,6); if(pin.value!==v) pin.value=v;
    var focused=document.activeElement===pin;
    cells.forEach(function(c,i){c.textContent=v[i]||'';if(v[i])c.setAttribute('data-full','');else c.removeAttribute('data-full');
      if(focused&&i===Math.min(v.length,5)&&v.length<6)c.setAttribute('data-on','');else c.removeAttribute('data-on');});
    go.disabled=v.length!==6;
    if(v.length===6&&!sent){sent=true;go.textContent='Pairing…';setTimeout(function(){f.submit();},180);}
  }
  pin.addEventListener('input',paint);pin.addEventListener('focus',paint);pin.addEventListener('blur',paint);
  document.querySelector('.pin').addEventListener('click',function(){pin.focus();});
  ${error ? "setTimeout(function(){document.querySelector('.screen').classList.remove('bad');},500);" : ''}
  paint();
})();
</script></body></html>`;
}

/** Shown for a moment after a good PIN (a page, not a redirect, so iPhone web apps keep the cookie). */
function pairedPage(): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Hollo · Paired</title><meta http-equiv="refresh" content="3;url=/">${HEAD_META}${PAIR_STYLE}</head>
<body><main class="screen done">
  <section class="stage"><div class="brand">Hollo<i>.</i></div>${PAIR_MARK}</section>
  <div class="body">
    <p class="eyebrow" style="text-align:center">Paired</p>
    <h1>You’re in<i>.</i></h1>
    <p class="lede">This phone is paired with your computer. Opening Hollo…</p>
    <div class="bar"><i></i></div>
  </div>
</main><script>setTimeout(function(){location.replace("/")},1300)</script></body></html>`;
}

function manifest(): string {
  return JSON.stringify({
    name: 'Hollo',
    short_name: 'Hollo',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#f8f5ee',
    theme_color: '#f8f5ee',
    icons: [{ src: '/assets/hollo-logo.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }],
  });
}

function bridgeScript(): string {
  return `(() => {
  const PHONE_LOCAL = ${JSON.stringify(PHONE_LOCAL_METHODS)};
  const listeners = {};
  let es = null;
  const toB64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const fromB64 = (b) => { const s = atob(b); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
  const enc = (v) => { if (v instanceof Uint8Array || ArrayBuffer.isView(v)) return { __u8: toB64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) }; if (Array.isArray(v)) return v.map(enc); if (v && typeof v === 'object') { const o = {}; for (const k in v) o[k] = enc(v[k]); return o; } return v; };
  const dec = (v) => { if (Array.isArray(v)) return v.map(dec); if (v && typeof v === 'object') { if (typeof v.__u8 === 'string' && Object.keys(v).length === 1) return fromB64(v.__u8); for (const k in v) v[k] = dec(v[k]); } return v; };
  const reauth = () => { location.href = '/pair'; };
  function connect() {
    if (es) return;
    es = new EventSource('/api/events');
    es.onmessage = (e) => { try { const msg = JSON.parse(e.data); (listeners[msg.channel] || []).forEach((cb) => cb(dec(msg.payload))); } catch {} };
    es.addEventListener('reload', () => location.reload());
    es.onerror = () => {
      window.__ORION_REMOTE_ONLINE__ = false; document.documentElement.dataset.remoteOffline = '1';
      // a closed stream doesn't come back by itself: open a new one shortly
      if (es && es.readyState === 2) { es = null; setTimeout(connect, 2000); }
    };
    es.onopen = () => { window.__ORION_REMOTE_ONLINE__ = true; delete document.documentElement.dataset.remoteOffline; };
  }
  // The phone's link to the computer blips (Wi-Fi to cellular, the screen dimming, Tailscale reconnecting).
  // Safari then rejects the request with "Load failed" although the Mac carries on. So: requests that
  // only read or speak are tried again, and a message already sent waits for its answer to arrive
  // with the next state update instead of failing.
  const RETRY = /^(get|list|load|read|fetch|search|check|tts|transcribe|stt|morningBrief|eveningSummary|ensure)/i;
  const LOST = 'Lost the connection to your computer for a moment. Please try again.';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const isNetwork = (err) => err instanceof TypeError || /load failed|failed to fetch|network/i.test(String(err && err.message));
  function awaitReply(payload, startedAt) {
    connect();
    const prompt = String((payload && payload.prompt) || '').trim();
    const convId = payload && payload.conversationId;
    return new Promise((resolve, reject) => {
      const find = (state) => {
        const conv = state && (state.conversations || []).find((c) => !convId || c.id === convId);
        if (!conv) return null;
        const msgs = conv.messages || [];
        let u = -1;
        for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i].role === 'user' && String(msgs[i].content).trim() === prompt && msgs[i].timestamp >= startedAt - 120000) { u = i; break; }
        if (u < 0) return null;
        return msgs.slice(u + 1).find((m) => m.role === 'assistant') || null;
      };
      const done = (v, e) => { clearTimeout(timer); clearInterval(poll); off(); e ? reject(e) : resolve(v); };
      const onState = (state) => { const m = find(dec(state)); if (m) done(m); };
      const ch = 'orion:stateChanged';
      (listeners[ch] = listeners[ch] || []).push(onState);
      const off = () => { listeners[ch] = (listeners[ch] || []).filter((x) => x !== onState); };
      // and ask now and then, in case the update came while the link was down
      const poll = setInterval(() => { call('getState', []).then(onState).catch(() => {}); }, 4000);
      const timer = setTimeout(() => done(null, new Error(LOST)), 120000);
    });
  }
  async function call(method, args) {
    if (PHONE_LOCAL.includes(method)) return method === 'ensureMic' ? { ok: true, status: 'granted' } : { ok: true };
    const startedAt = Date.now();
    let res;
    for (let attempt = 0; ; attempt++) {
      try {
        res = await fetch('/api/call', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ method, args: enc(args) }) });
        break;
      } catch (err) {
        if (!isNetwork(err)) throw err;
        if (method === 'sendMessage') return awaitReply(args[0], startedAt);
        if (!RETRY.test(method) || attempt >= 3) throw new Error(LOST);
        await sleep([600, 1500, 3000][attempt]);
      }
    }
    if (res.status === 401) { reauth(); throw new Error('Not paired'); }
    const body = await res.json();
    if (!res.ok) throw new Error(body && body.error ? body.error : 'Request failed');
    return dec(body.result);
  }
  window.__ORION_REMOTE__ = true;
  window.hollo = new Proxy({}, {
    get(_t, prop) {
      if (typeof prop !== 'string' || prop === 'then') return undefined;
      if (/^on[A-Z]/.test(prop)) {
        const channel = 'orion:' + prop.charAt(2).toLowerCase() + prop.slice(3);
        return (cb) => { connect(); (listeners[channel] = listeners[channel] || []).push(cb); return () => { listeners[channel] = (listeners[channel] || []).filter((x) => x !== cb); }; };
      }
      return (...args) => call(prop, args);
    },
  });
  connect();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && es && es.readyState === 2) { es = null; connect(); } });
})();`;
}

function serveIndex(res: http.ServerResponse): void {
  const file = path.join(deps!.distDir, 'index.html');
  let html: string;
  try {
    html = fs.readFileSync(file, 'utf8');
  } catch {
    res.writeHead(503, { 'Content-Type': 'text/plain' });
    res.end('Hollo UI is not built yet — run npm run build on the computer.');
    return;
  }
  // The bridge must run before the app: it goes first in <head> (see remoteIndex.ts)
  html = remoteIndexHtml(html, HEAD_META);
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(html);
}

function serveStatic(urlPath: string, res: http.ServerResponse): boolean {
  const dist = path.resolve(deps!.distDir);
  const target = path.resolve(dist, '.' + decodeURIComponent(urlPath));
  if (!target.startsWith(dist + path.sep)) return false;
  let stat: fs.Stats;
  try {
    stat = fs.statSync(target);
  } catch {
    return false;
  }
  if (!stat.isFile()) return false;
  const type = MIME[path.extname(target).toLowerCase()] || 'application/octet-stream';
  const immutable = /\/assets\/.+-[A-Za-z0-9_-]{6,}\.\w+$/.test(urlPath);
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': stat.size, 'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache' });
  fs.createReadStream(target).pipe(res);
  return true;
}

// ---------- request handling ----------

/**
 * The Mac's secure (HTTPS) name when `tailscale serve` is on for this port, checked at most once a
 * minute. Phones that open the plain Tailscale address are sent there: the microphone only works
 * on HTTPS, and "Turn on voice" should never be needed again once it is set up.
 */
let secureName: string | null = null;
let secureCheckedAt = 0;
async function secureAddress(): Promise<string | null> {
  if (Date.now() - secureCheckedAt > 60_000) {
    secureCheckedAt = Date.now();
    const ts = await tailscaleState().catch(() => null);
    secureName = ts?.https && ts.dnsName ? ts.dnsName : null;
  }
  return secureName;
}

/** A plain-HTTP visit over Tailscale (the ts.net name or a 100.x address), not the home Wi-Fi IP */
function isPlainTailnetVisit(req: http.IncomingMessage): boolean {
  if (isHttps(req)) return false;
  const host = String(req.headers.host || '').replace(/:\d+$/, '').toLowerCase();
  return host.endsWith('.ts.net') || /^100\.\d+\.\d+\.\d+$/.test(host);
}

/** A picture or a sound of an add-on, from its own server on this computer (the phone can't reach 127.0.0.1) */
async function serveExtensionFile(p: string, req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const target = req.method === 'GET' || req.method === 'HEAD' ? extensionFile(p) : null;
  const range = req.headers.range;
  const got = target ? await fetch(target, { method: req.method, redirect: 'error', headers: range ? { range } : {} }).catch(() => null) : null;
  if (!got || !got.ok || !extensionFileType(got.headers.get('content-type'))) {
    void got?.body?.cancel().catch(() => undefined);
    return sendJson(res, 404, { error: 'Not found' });
  }
  const headers: Record<string, string> = { 'Cache-Control': 'private, max-age=3600' };
  for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
    const v = got.headers.get(h);
    if (v) headers[h] = v;
  }
  res.writeHead(got.status, headers);
  if (!got.body || req.method === 'HEAD') { res.end(); return; }
  const body = Readable.fromWeb(got.body as Parameters<typeof Readable.fromWeb>[0]);
  body.on('error', () => res.destroy());
  res.on('close', () => body.destroy());
  body.pipe(res);
}

async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  if (!isAllowedHost(req.headers.host)) {
    res.writeHead(421, { 'Content-Type': 'text/plain' });
    res.end('Unknown host');
    return;
  }
  if (req.method === 'GET' && isPlainTailnetVisit(req)) {
    const name = await secureAddress();
    if (name) {
      res.writeHead(302, { Location: `https://${name}${req.url || '/'}`, 'Cache-Control': 'no-store' });
      res.end();
      return;
    }
  }
  const url = new URL(req.url || '/', 'http://orion.local');
  const p = url.pathname;

  if (p === '/manifest.webmanifest') {
    res.writeHead(200, { 'Content-Type': MIME['.webmanifest'] });
    res.end(manifest());
    return;
  }
  if (p === '/assets/hollo-logo.png' && serveStatic(p, res)) return;

  if (p === '/pair') {
    if (req.method === 'POST') {
      const body = await readBody(req, 4096).catch(() => '');
      const pin = (new URLSearchParams(body).get('pin') || '').replace(/\D/g, '');
      const paired = tryPair(req, res, pin);
      pairLog(req, paired ? 'pair-ok' : pinLocked() ? 'pair-locked' : 'pair-wrong-pin');
      if (paired) {
        // A normal page (not a redirect) carries the cookie: some iPhone web-app modes drop
        // cookies set on a redirect, which sent the phone straight back to the PIN screen.
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(pairedPage());
      } else {
        res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(pairPage(pinLocked() ? 'Too many tries — wait 15 minutes.' : 'That PIN did not match.'));
      }
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(pairPage());
    return;
  }

  if (!isPaired(req)) {
    pairLog(req, 'not-paired');
    if (p.startsWith('/api/')) return sendJson(res, 401, { error: 'This device is not paired with Hollo' });
    res.writeHead(302, { Location: '/pair' });
    res.end();
    return;
  }

  if (p === '/orion-remote.js') {
    res.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-store' });
    res.end(bridgeScript());
    return;
  }

  if (p === '/api/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write(': connected\n\n');
    sseClients.add(res);
    req.on('close', () => sseClients.delete(res));
    return;
  }

  if (p === '/api/call' && req.method === 'POST') {
    const origin = req.headers.origin;
    if (origin && !isAllowedHost(new URL(origin).host)) return sendJson(res, 403, { error: 'Bad origin' });
    if (!String(req.headers['content-type'] || '').includes('application/json')) return sendJson(res, 415, { error: 'JSON only' });
    let body: { method?: string; args?: unknown[] };
    try {
      body = JSON.parse(await readBody(req));
    } catch {
      return sendJson(res, 400, { error: 'Bad request' });
    }
    const method = String(body.method || '');
    // An add-on that opened a handler for the phone (engine/phoneExtensions.ts); the rest stay on the computer
    const addOn = method === 'invokeExtension' && Array.isArray(body.args) ? phoneExtension(body.args[0]) : undefined;
    if (addOn) {
      try {
        return sendJson(res, 200, { result: redactForRemote(await addOn.handler(...(decodeArgs(body.args!.slice(1)) as unknown[]))) });
      } catch (err) {
        return sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
      }
    }
    if (!phoneMayCall(method)) return sendJson(res, 403, { error: 'Change this on the computer — it is not available from the phone.' });
    const channel = getChannelMap()[method];
    const fn = channel ? deps!.handlers.get(channel) : undefined;
    if (!fn) return sendJson(res, 404, { error: `Unknown method ${method}` });
    try {
      let args = Array.isArray(body.args) ? (decodeArgs(body.args) as unknown[]) : [];
      if (method === 'updateCredentials') args = [phoneCredentialPatch(args[0])];
      if (method === 'executeConnector' && !phoneMayRun(String(args[0]), String(args[1]))) {
        return sendJson(res, 403, { error: 'This action is only available on the computer.' });
      }
      const result = await fn({ remote: true, sender: null }, ...args);
      sendJson(res, 200, { result: redactForRemote(result) });
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  if (p.startsWith('/api/')) return sendJson(res, 404, { error: 'Not found' });
  if (p.startsWith('/ext/')) return serveExtensionFile(p, req, res);
  if (p !== '/' && p !== '/index.html' && serveStatic(p, res)) return;
  serveIndex(res);
}

// ---------- public API ----------

export function remoteBroadcast(channel: string, payload: unknown): void {
  if (sseClients.size === 0) return;
  const data = `data: ${encode({ channel, payload: redactForRemote(payload) })}\n\n`;
  for (const client of sseClients) client.write(data);
}

export function startRemoteServer(d: RemoteServerDeps, port: number): Promise<void> {
  deps = d;
  channelMap = null;
  if (server && currentPort === port) return Promise.resolve();
  stopRemoteServer();
  return new Promise((resolve) => {
    const s = http.createServer((req, res) => {
      handle(req, res).catch((err) => {
        console.error('[Hollo remote]', err);
        if (!res.headersSent) sendJson(res, 500, { error: 'Server error' });
        else res.end();
      });
    });
    s.on('error', (err) => {
      lastError = err instanceof Error ? err.message : String(err);
      console.error('[Hollo remote] server error', lastError);
      if (server === s) server = null;
      resolve();
    });
    s.listen(port, '0.0.0.0', () => {
      server = s;
      currentPort = port;
      lastError = '';
      resolve();
    });
  });
}

export function stopRemoteServer(): void {
  for (const c of sseClients) c.end();
  sseClients.clear();
  if (server) server.close();
  server = null;
  currentPort = 0;
}

/** Sign out every paired phone (after the PIN is rotated, the old cookie no longer matches). */
export function forgetPairedDevices(): void {
  pairings = 0;
  for (const c of sseClients) c.end();
  sseClients.clear();
}

function tailscaleState(): Promise<{ state: RemoteAccessStatus['tailscale']; dnsName?: string; ip?: string; https?: boolean }> {
  const bin = tailscaleBin();
  if (!bin) return Promise.resolve({ state: 'not_installed' });
  return new Promise((resolve) => {
    execFile(bin, ['status', '--json'], { timeout: 4000 }, (_err, stdout) => {
      try {
        const j = JSON.parse(stdout) as { BackendState?: string; Self?: { DNSName?: string; TailscaleIPs?: string[] } };
        const dnsName = (j.Self?.DNSName || '').replace(/\.$/, '') || undefined;
        const ip = j.Self?.TailscaleIPs?.find((x) => x.includes('.'));
        if (j.BackendState !== 'Running') return resolve({ state: 'stopped', dnsName, ip });
        execFile(bin, ['serve', 'status', '--json'], { timeout: 4000 }, (_e2, out2) => {
          const https = Boolean(out2 && out2.includes(`:${currentPort}`));
          resolve({ state: 'running', dnsName, ip, https });
        });
      } catch {
        resolve({ state: 'stopped' });
      }
    });
  });
}

/** HTTPS for the phone (needed for the microphone): `tailscale serve` → https://<mac>.ts.net, private to the tailnet. */
export function enableTailscaleHttps(port: number): Promise<{ ok: boolean; detail: string; link?: string }> {
  const bin = tailscaleBin();
  if (!bin) return Promise.resolve({ ok: false, detail: 'Tailscale is not installed on this computer.' });
  return new Promise((resolve) => {
    // HTTPS needs "HTTPS Certificates" turned on once for the tailnet; if it is off, tailscale prints
    // a login.tailscale.com link and waits — we stop after a few seconds and hand the link over.
    execFile(bin, ['serve', '--bg', '--yes', String(port)], { timeout: 12000 }, (err, stdout, stderr) => {
      const out = `${stdout || ''}${stderr || ''}`.trim();
      const link = out.match(/https:\/\/login\.tailscale\.com\/\S+/)?.[0];
      if (!err) {
        secureCheckedAt = 0;
        return resolve({ ok: true, detail: 'Voice for the phone is on.' });
      }
      if (link || /not enabled|HTTPS/i.test(out)) {
        return resolve({
          ok: false,
          link: link || 'https://login.tailscale.com/admin/dns',
          detail: 'One-time step: turn on “HTTPS Certificates” for your Tailscale network (Tailscale admin → DNS), then tap again.',
        });
      }
      resolve({ ok: false, detail: out.split('\n').slice(0, 3).join(' ') || err.message });
    });
  });
}

export async function getRemoteStatus(enabled: boolean, port: number, pin: string): Promise<RemoteAccessStatus> {
  const ts = await tailscaleState();
  const urls: RemoteAccessStatus['urls'] = [];
  // The computer's Tailscale name / 100.x address, reachable from anywhere on your tailnet
  if (ts.dnsName || ts.ip) {
    if (ts.https && ts.dnsName) urls.push({ label: 'Tailscale + voice (HTTPS)', url: `https://${ts.dnsName}`, kind: 'tailscale_https' });
    if (ts.dnsName) urls.push({ label: 'Tailscale', url: `http://${ts.dnsName}:${port}`, kind: 'tailscale' });
    if (ts.ip) urls.push({ label: 'Tailscale (IP)', url: `http://${ts.ip}:${port}`, kind: 'tailscale' });
  }
  for (const a of lanAddresses()) {
    if (a.tailscale) continue;
    urls.push({ label: 'Home Wi-Fi', url: `http://${a.address}:${port}`, kind: 'lan' });
  }
  return {
    enabled,
    running: Boolean(server),
    port,
    pin,
    urls,
    tailscale: ts.state,
    pairedDevices: pairings,
    error: lastError || undefined,
  };
}
