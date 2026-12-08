/**
 * The page a paired phone gets: the built index.html with the phone's head tags and the bridge
 * (/orion-remote.js) as the first script in <head>. A plain script there always runs before the
 * app, however the page starts it (module script, modulepreload, or a loader in the splash), and
 * putting it right after <head> can't land inside another script, as matching on "modulepreload"
 * did once a comment in the splash's inline script mentioned it. Pure, so it is tested.
 */
export const REMOTE_BRIDGE_TAG = '<script src="/orion-remote.js"></script>';

export function remoteIndexHtml(html: string, headMeta: string): string {
  const withoutViewport = html.replace(/<meta name="viewport"[^>]*>/i, '');
  const head = withoutViewport.match(/<head[^>]*>/i);
  if (!head) return `${headMeta}${REMOTE_BRIDGE_TAG}${withoutViewport}`;
  const at = head.index! + head[0].length;
  return `${withoutViewport.slice(0, at)}${headMeta}${REMOTE_BRIDGE_TAG}${withoutViewport.slice(at)}`;
}
