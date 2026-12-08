/**
 * The screen of a plugin you added (manifest "screen": an HTML page next to plugin.json). It runs in
 * a sandboxed frame: scripts only, no same-origin, and a content policy with no network, so the page
 * can't reach the internet, Hollo or your data. Its one door is `hollo.call(action, params)`, which
 * runs one of the plugin's own GET actions through Hollo (orion:runPluginAction checks that).
 * Hollo's design kit comes in first (pluginScreenKit.ts: fonts, --hollo-* colours for day and
 * night, ready classes), so the page looks like Hollo; the page's own styles come after it.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { screenKitCss } from './pluginScreenKit';

const POLICY = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: https:; font-src data:";

const BRIDGE = `(function(){var n=0,w={};window.hollo={call:function(a,p){return new Promise(function(res,rej){var id=++n;w[id]={res:res,rej:rej};parent.postMessage({hollo:'call',id:id,action:String(a),params:p||{}},'*');});}};addEventListener('message',function(e){var d=e.data||{};if(d.hollo==='result'&&w[d.id]){if(d.ok)w[d.id].res(d.data);else w[d.id].rej(new Error(d.error||'The call failed'));delete w[d.id];}});})();`;

function themeCss(night: boolean): string {
  const root = typeof document !== 'undefined' ? getComputedStyle(document.querySelector('.cmp-app') || document.documentElement) : null;
  const accent = root?.getPropertyValue('--cmp-accent').trim() || (night ? '#ffa64d' : '#e8603c');
  return screenKitCss(night, accent);
}

export const PluginScreenFrame: React.FC<{ id: string; night: boolean }> = ({ id, night }) => {
  const [page, setPage] = useState<string | null | undefined>(undefined);
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    setPage(undefined);
    void window.hollo?.pluginScreen?.(id).then((html) => setPage(html ?? null)).catch(() => setPage(null));
  }, [id]);
  useEffect(() => {
    const onMessage = async (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      const d = e.data as { hollo?: string; id?: number; action?: string; params?: Record<string, unknown> };
      if (d?.hollo !== 'call' || typeof d.id !== 'number') return;
      const r = await window.hollo?.runPluginAction(id, String(d.action || ''), d.params && typeof d.params === 'object' ? d.params : {}).catch((err) => ({ ok: false, summary: String(err), data: undefined }));
      frame.current?.contentWindow?.postMessage({ hollo: 'result', id: d.id, ok: Boolean(r?.ok), data: r?.data, error: r?.ok ? undefined : r?.summary }, '*');
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [id]);
  const doc = useMemo(() => (page ? `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${themeCss(night)}</style><script>${BRIDGE}</script></head><body>${page.replace(/<!doctype[^>]*>/i, '')}</body></html>` : ''), [page, night]);
  if (page === undefined) return <p className="cmp-plugins__empty">Opening…</p>;
  if (page === null) return <p className="cmp-plugins__empty">This plugin’s screen couldn’t be opened. Check that its page is next to its plugin.json.</p>;
  return <iframe ref={frame} className="plugin-screen" title="Plugin screen" sandbox="allow-scripts" srcDoc={doc} />;
};
