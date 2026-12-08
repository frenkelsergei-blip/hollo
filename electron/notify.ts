/**
 * Every desktop notification goes through here, so they look the same: "Hollo · <what>" as the
 * title, Hollo's icon where the system lets an app choose it (Windows, Linux; macOS always uses the
 * app's own icon, which is Hollo's in the built app), and Windows toasts named Hollo, not Electron.
 */
import { app, Notification, nativeImage } from 'electron';
import path from 'path';

const APP_USER_MODEL_ID = 'app.hollo.desktop';
let icon: Electron.NativeImage | undefined;

export function initNotifications(): void {
  if (process.platform === 'win32') app.setAppUserModelId(APP_USER_MODEL_ID);
}

function holloIcon(): Electron.NativeImage | undefined {
  if (process.platform === 'darwin') return undefined;
  if (!icon) icon = nativeImage.createFromPath(path.join(app.getAppPath(), 'resources', 'icon.png'));
  return icon.isEmpty() ? undefined : icon;
}

/** "Hollo · Timer" style title; a title that already starts with a name is kept */
export function notifyTitle(title: string, from = 'Hollo'): string {
  const t = title.trim();
  return t.startsWith(`${from} ·`) || t.startsWith(`${from} `) ? t : `${from} · ${t}`;
}

export function holloNotification(opts: { title: string; body: string; from?: string; silent?: boolean; onClick?: () => void }): Notification | null {
  if (!Notification.isSupported()) return null;
  const n = new Notification({ title: notifyTitle(opts.title, opts.from), body: opts.body, silent: opts.silent, icon: holloIcon() });
  if (opts.onClick) n.on('click', opts.onClick);
  n.show();
  return n;
}
