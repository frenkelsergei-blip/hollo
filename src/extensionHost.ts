/**
 * Loads the screens and cards of extensions kept in a folder on the computer (electron/extensions.ts):
 * ~/.hollo/extensions/<id>/renderer.js (and renderer.css). They are not part of the app, so app updates
 * never remove them.
 *
 * A renderer.js is a plain script built for this host: it calls `window.__holloHost.register([...])`
 * with RendererExtension objects (src/extensions.ts), and takes React and Hollo's screen kit from
 * `window.__holloHost.modules[name]` instead of bundling its own copies, so it shares the app's React.
 * The names it may use are the keys of HOST_MODULES below (stable: extensions depend on them).
 */
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import * as JsxRuntime from 'react/jsx-runtime';
import * as ui from './components/ui';
import * as kit from './components/dashboard/kit';
import * as connectionsView from './components/views/ConnectionsView';
import * as brief from './utils/brief';
import { addRendererExtensions, type RendererExtension } from './extensions';

export const HOST_MODULES: Record<string, unknown> = {
  react: React,
  'react-dom': ReactDOM,
  'react/jsx-runtime': JsxRuntime,
  'hollo/src/components/ui': ui,
  'hollo/src/components/dashboard/kit': kit,
  'hollo/src/components/views/ConnectionsView': connectionsView,
  'hollo/src/utils/brief': brief,
};

declare global {
  interface Window {
    __holloHost?: { apiVersion: number; modules: Record<string, unknown>; register: (list: RendererExtension[]) => void };
  }
}

/** Load every extension bundle the computer offers. Never throws: a broken extension is skipped. */
export async function loadLocalExtensions(): Promise<string[]> {
  const bundles = await window.hollo?.extensionBundles?.().catch(() => []);
  if (!bundles?.length) return [];
  const added: string[] = [];
  for (const b of bundles) {
    let got: RendererExtension[] = [];
    window.__holloHost = { apiVersion: 1, modules: HOST_MODULES, register: (list) => { if (Array.isArray(list)) got = got.concat(list); } };
    try {
      // The code comes from the user's own folder, read by the app; it runs like the app's own code
      new Function(`${b.code}\n//# sourceURL=hollo-extension://${b.id}/renderer.js`)();
      addRendererExtensions(got);
      if (b.css) {
        const style = document.createElement('style');
        style.dataset.extension = b.id;
        style.textContent = b.css;
        document.head.appendChild(style);
      }
      added.push(b.id);
    } catch (err) {
      console.error(`[extensions] ${b.id}: its screens could not load`, err);
    }
  }
  return added;
}
