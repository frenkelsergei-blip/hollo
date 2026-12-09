/**
 * The screen of a plugin you added (manifest "screen": an HTML page next to plugin.json). It runs in
 * a sandboxed frame: scripts only, no same-origin, and a content policy with no network, so the page
 * can't reach the internet, Hollo or your data. Its doors: `hollo.call(action, params)`, which
 * runs one of the plugin's own GET actions through Hollo (orion:runPluginAction checks that), and
 * `hollo.storage.get/set/remove/keys` for its own small settings (engine/pluginStorage.ts), and,
 * for a Space, `hollo.data.list/add/update/remove` on its own records (engine/pluginRecords.ts)
 * with `hollo.onChange(fn)`, called when they change from chat or another device. If its plugin.json
 * names them ("capabilities"), `hollo.notify(title, body)` and `hollo.remind({text, at, repeat…})`,
 * `hollo.reminders.list()` / `.cancel(id)` for its own reminders, `hollo.calendar.set(name, events)` /
 * `.list()` / `.remove(name)` for calendars of its own in the Hollo calendar (engine/pluginCapabilities.ts),
 * `hollo.image(url)`: a picture from one of the sites in its http.images, as a data: URL.
 * Hollo's design kit comes in first (pluginScreenKit.ts: fonts, --hollo-* colours for day and
 * night, ready classes), so the page looks like Hollo; the page's own styles come after it.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { screenKitCss } from './pluginScreenKit';
import { screenDocument } from './pluginScreenDoc';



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
  const doc = useMemo(() => (page ? screenDocument(page, themeCss(night)) : ''), [page, night]);
  if (page === undefined) return <p className="cmp-plugins__empty">Opening…</p>;
  if (page === null) return <p className="cmp-plugins__empty">This plugin’s screen couldn’t be opened. Check that its page is next to its plugin.json.</p>;
  return <iframe ref={frame} className="plugin-screen" title="Plugin screen" sandbox="allow-scripts" srcDoc={doc} />;
};
