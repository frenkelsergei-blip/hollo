/**
 * The screen of a plugin you added (manifest "screen": an HTML page next to plugin.json). It runs in
 * a sandboxed frame: scripts only, no same-origin, and a content policy with no network, so the page
 * can't reach the internet, Hollo or your data. Its doors: `hollo.call(action, params)`, which
 * runs one of the plugin's own GET actions through Hollo (orion:runPluginAction checks that), and
 * `hollo.storage.get/set/remove/keys` for its own small settings (engine/pluginStorage.ts), and,
 * for a Space, `hollo.data.list/add/update/remove` on its own records (engine/pluginRecords.ts)
 * with `hollo.onChange(fn)`, called when they change from chat or another device. If its plugin.json
 * names them ("capabilities"), `hollo.notify(title, body)` and `hollo.remind({text, at, repeat…})`,
 * `hollo.reminders.list()` / `.cancel(id)` for its own reminders (engine/pluginCapabilities.ts),
 * `hollo.calendar.targets()` / `.add(events, {target})` ("calendar"; engine/pluginCalendar.ts), and
 * `hollo.image(url)`: a picture from one of the sites in its http.images, as a data: URL.
 * Hollo's design kit comes in first (pluginScreenKit.ts: fonts, --hollo-* colours for day and
 * night, ready classes), so the page looks like Hollo; the page's own styles come after it.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { screenKitCss } from './pluginScreenKit';

const POLICY = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: https:; font-src data:";

const BRIDGE = `(function(){var n=0,w={};function ask(m){return new Promise(function(res,rej){var id=++n;w[id]={res:res,rej:rej};m.id=id;parent.postMessage(m,'*');});}window.hollo={call:function(a,p){return ask({hollo:'call',action:String(a),params:p||{}});},storage:{get:function(k){return ask({hollo:'storage',request:{op:'get',key:String(k)}});},set:function(k,v){return ask({hollo:'storage',request:{op:'set',key:String(k),value:v}});},remove:function(k){return ask({hollo:'storage',request:{op:'remove',key:String(k)}});},keys:function(){return ask({hollo:'storage',request:{op:'keys'}});}},data:{list:function(c,o){var r={op:'list',collection:String(c)};o=o||{};for(var k in o)r[k]=o[k];return ask({hollo:'data',request:r});},add:function(c,v){return ask({hollo:'data',request:{op:'add',collection:String(c),values:v||{}}});},update:function(c,i,v){return ask({hollo:'data',request:{op:'update',collection:String(c),id:String(i),values:v||{}}});},remove:function(c,i){return ask({hollo:'data',request:{op:'remove',collection:String(c),id:String(i)}});}},notify:function(t,b){return ask({hollo:'cap',request:{op:'notify',title:String(t||''),body:String(b||'')}});},remind:function(o){return ask({hollo:'cap',request:{op:'remind',reminder:o||{}}});},reminders:{list:function(){return ask({hollo:'cap',request:{op:'reminders'}});},cancel:function(i){return ask({hollo:'cap',request:{op:'cancel',id:String(i)}});}},image:function(u){return ask({hollo:'image',url:String(u)});},calendar:{targets:function(){return ask({hollo:'cap',request:{op:'calendarTargets'}});},add:function(ev,o){return ask({hollo:'cap',request:{op:'calendarAdd',events:ev||[],target:(o||{}).target}});}},onChange:function(f){ch.push(f);}};var ch=[];addEventListener('message',function(e){var d=e.data||{};if(d.hollo==='changed'){ch.forEach(function(f){try{f();}catch(x){}});return;}if(d.hollo==='result'&&w[d.id]){if(d.ok)w[d.id].res(d.data);else w[d.id].rej(new Error(d.error||'The call failed'));delete w[d.id];}});})();`;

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
      const d = e.data as { hollo?: string; id?: number; action?: string; params?: Record<string, unknown>; request?: unknown };
      if (typeof d?.id !== 'number') return;
      if (d.hollo === 'data') {
        const r = await window.hollo?.pluginRecords?.(id, d.request).catch((err) => ({ ok: false, error: String(err), data: undefined }));
        frame.current?.contentWindow?.postMessage({ hollo: 'result', id: d.id, ok: Boolean(r?.ok), data: r?.data, error: r?.ok ? undefined : r?.error || 'Could not save' }, '*');
        return;
      }
      if (d.hollo === 'cap') {
        const r = await window.hollo?.pluginCapability?.(id, d.request).catch((err) => ({ ok: false, error: String(err), data: undefined }));
        frame.current?.contentWindow?.postMessage({ hollo: 'result', id: d.id, ok: Boolean(r?.ok), data: r?.data, error: r?.ok ? undefined : r?.error || 'Not allowed' }, '*');
        return;
      }
      if (d.hollo === 'image') {
        const r = await window.hollo?.pluginImage?.(id, String((d as { url?: string }).url || '')).catch((err) => ({ ok: false, error: String(err), data: undefined }));
        frame.current?.contentWindow?.postMessage({ hollo: 'result', id: d.id, ok: Boolean(r?.ok), data: r?.data, error: r?.ok ? undefined : r?.error || 'No picture' }, '*');
        return;
      }
      if (d.hollo === 'storage') {
        const r = await window.hollo?.pluginStorage?.(id, d.request).catch((err) => ({ ok: false, error: String(err), data: undefined }));
        frame.current?.contentWindow?.postMessage({ hollo: 'result', id: d.id, ok: Boolean(r?.ok), data: r?.data, error: r?.ok ? undefined : r?.error || 'Could not save' }, '*');
        return;
      }
      if (d.hollo !== 'call') return;
      const r = await window.hollo?.runPluginAction(id, String(d.action || ''), d.params && typeof d.params === 'object' ? d.params : {}).catch((err) => ({ ok: false, summary: String(err), data: undefined }));
      frame.current?.contentWindow?.postMessage({ hollo: 'result', id: d.id, ok: Boolean(r?.ok), data: r?.data, error: r?.ok ? undefined : r?.summary }, '*');
    };
    window.addEventListener('message', onMessage);
    // Its records changed (from chat, or the phone): the page redraws through hollo.onChange
    const off = window.hollo?.onPluginDataChanged?.((changed) => {
      if (changed === id) frame.current?.contentWindow?.postMessage({ hollo: 'changed' }, '*');
    });
    return () => {
      window.removeEventListener('message', onMessage);
      off?.();
    };
  }, [id]);
  const doc = useMemo(() => (page ? `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${themeCss(night)}</style><script>${BRIDGE}</script></head><body>${page.replace(/<!doctype[^>]*>/i, '')}</body></html>` : ''), [page, night]);
  if (page === undefined) return <p className="cmp-plugins__empty">Opening…</p>;
  if (page === null) return <p className="cmp-plugins__empty">This plugin’s screen couldn’t be opened. Check that its page is next to its plugin.json.</p>;
  return <iframe ref={frame} className="plugin-screen" title="Plugin screen" sandbox="allow-scripts" srcDoc={doc} />;
};
