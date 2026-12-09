import { shell } from 'electron';
import { execFile } from 'child_process';
import { promisify } from 'util';
import path from 'path';
import { HolloConnector, ConnectorActionResult } from '../types';
import {
  AppInfo, bigFiles, bytesText, carePlatform, careForModel, careReport, cleanupScan, CleanupId, cleanupPlaces, forgetCareReport, installedApps, macAppPathOk, unusedApps,
} from '../../engine/computerCare';
import { checkUserFile } from '../../engine/fileSearch';

/**
 * Computer care (core): disk space, what takes it, cleanup, installed apps. Mac and Windows each get
 * their own actions and words (see engine/computerCare.ts); nothing of one shows on the other.
 * Every delete is "destructive", so it waits for your OK on a card, and goes to the Trash /
 * Recycle Bin where it can be put back (except emptying the Trash itself).
 */

const execFileAsync = promisify(execFile);
const platform = carePlatform();
const isMac = platform === 'mac';
const isWin = platform === 'windows';
const TRASH = isWin ? 'Recycle Bin' : 'Trash';
const NAME = isMac ? 'This Mac' : isWin ? 'This PC' : 'This computer';

const appLine = (a: AppInfo) => `${a.name} — ${bytesText(a.bytes)}${a.lastUsed ? ` · last opened ${new Date(a.lastUsed).toISOString().slice(0, 10)}` : ''}${a.installed ? ` · installed ${new Date(a.installed).toISOString().slice(0, 10)}` : ''}${a.path && isMac ? ` · path: ${a.path}` : ''}`;

const cleanIds = Object.keys(cleanupPlaces(platform)) as CleanupId[];

/** Move to the Trash / Recycle Bin, one by one; what is in use stays */
async function moveToTrash(files: string[]): Promise<{ moved: number; failed: number }> {
  let moved = 0;
  let failed = 0;
  for (const f of files) {
    try {
      await shell.trashItem(f);
      moved += 1;
    } catch {
      failed += 1;
    }
  }
  return { moved, failed };
}

async function emptyTrash(): Promise<ConnectorActionResult> {
  const before = await cleanupScan('trash', platform);
  try {
    if (isMac) await execFileAsync('osascript', ['-e', 'tell application "Finder" to empty trash'], { timeout: 120000 });
    else if (isWin) await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Clear-RecycleBin -Force -ErrorAction SilentlyContinue'], { timeout: 120000, windowsHide: true });
    else return { ok: false, summary: 'Empty the Trash from your file manager.' };
  } catch (err) {
    return { ok: false, summary: `Couldn't empty the ${TRASH}`, error: err instanceof Error ? err.message : String(err) };
  }
  forgetCareReport();
  return { ok: true, summary: `Emptied the ${TRASH}${before.bytes ? `: ${bytesText(before.bytes)} freed` : ''}` };
}

const ACTIONS: HolloConnector['actions'] = [
  { name: 'overview', permission: 'read', description: `How full the disk is, which folders take the space and what can be cleaned on ${NAME.toLowerCase()}` },
  { name: 'big_files', permission: 'read', description: 'The biggest files in your home folder', paramsSchema: { minMB: 'number?' } },
  { name: 'apps', permission: 'read', description: isMac ? 'Installed apps with size and when each was last opened' : 'Installed apps with size and install date', paramsSchema: { unusedDays: 'number?' } },
  { name: 'clean', permission: 'destructive', description: `Clean one item from the overview (${cleanIds.join(', ')}). Files go to the ${TRASH}; "trash" empties it for good`, paramsSchema: { item: 'string' } },
  { name: 'trash_file', permission: 'destructive', description: `Move one file or folder in your home folder to the ${TRASH}`, paramsSchema: { path: 'string' } },
  ...(isMac
    ? [{ name: 'remove_app', permission: 'destructive' as const, description: 'Move an app from Applications to the Trash', paramsSchema: { path: 'string' } }]
    : isWin
      ? [{ name: 'open_apps_settings', permission: 'write' as const, description: 'Open Settings → Apps → Installed apps to uninstall an app' }]
      : []),
];

export const computerConnector: HolloConnector = {
  id: 'computer',
  name: NAME,
  category: 'productivity',
  tier: 'core',
  description: `Disk space, what takes it, cleanup and installed apps on ${NAME.toLowerCase()}. Deleting always asks first.`,
  configSchema: [],
  actions: ACTIONS,
  promptInstructions: () => [
    `- connector="computer", action="overview", params={} — ${NAME}: free disk space, biggest folders, and what can be cleaned (${cleanIds.join(', ')}). Use it for "how much space do I have", "why is my disk full", "כמה מקום נשאר", "מה תופס מקום", "תנקה לי את המחשב".`,
    '- connector="computer", action="big_files", params={"minMB":500} — The biggest files in the home folder.',
    isMac
      ? '- connector="computer", action="apps", params={"unusedDays":90} — Installed apps by size with when each was last opened ("which apps don\'t I use?", "אילו אפליקציות לא פתחתי מזמן").'
      : '- connector="computer", action="apps", params={} — Installed apps by size with install date.',
    `- connector="computer", action="clean", params={"item":"downloads_old"} — Clean ONE overview item; it asks the user on a card. Files go to the ${TRASH}; item "trash" empties the ${TRASH} for good. Read the overview first and say what will go and how much.`,
    `- connector="computer", action="trash_file", params={"path":"<full path>"} — Move one file the user named (from big_files or files.search) to the ${TRASH}; it asks first.`,
    ...(isMac ? ['- connector="computer", action="remove_app", params={"path":"/Applications/Name.app"} — Move an app to the Trash (asks first). Only apps from the apps list; never Apple\'s own apps.'] : []),
    ...(isWin ? ['- connector="computer", action="open_apps_settings", params={} — Open Windows Settings → Installed apps so the user can uninstall an app there (Hollo does not run uninstallers).'] : []),
    '- Computer care rule: never clean, delete or remove anything the user did not ask for; suggest, and let them choose.',
  ],
  async healthCheck() {
    return { status: 'online', detail: isMac ? 'Disk, cleanup and apps on this Mac' : isWin ? 'Disk, cleanup and apps on this PC' : 'Disk and cleanup' };
  },
  async execute(action, params) {
    switch (action) {
      case 'overview': {
        const r = await careReport(params.fresh === true);
        return { ok: true, summary: r.disk ? `${bytesText(r.disk.free)} free of ${bytesText(r.disk.total)}` : 'Disk overview', data: careForModel(r) };
      }
      case 'big_files': {
        const min = Math.max(50, Math.min(100000, Number(params.minMB) || 500)) * 1e6;
        const files = await bigFiles(min);
        if (!files.length) return { ok: true, summary: `No files over ${bytesText(min)} in your home folder`, data: '' };
        return { ok: true, summary: `${files.length} big file(s)`, data: files.map((f, i) => `${i + 1}. ${f.name} — ${bytesText(f.bytes)} · ${f.folder} · ${new Date(f.modified).toISOString().slice(0, 10)}\n   path: ${f.path}`).join('\n') };
      }
      case 'apps': {
        const all = await installedApps(platform);
        const days = Number(params.unusedDays);
        const list = isMac && days > 0 ? unusedApps(all, days) : all;
        const total = list.reduce((s, a) => s + a.bytes, 0);
        return {
          ok: true,
          summary: isMac && days > 0 ? `${list.length} app(s) not opened for ${days} days (${bytesText(total)})` : `${list.length} installed app(s)`,
          data: list.slice(0, 40).map(appLine).join('\n'),
        };
      }
      case 'clean': {
        const id = String(params.item || params.id || '').trim().toLowerCase() as CleanupId;
        if (!cleanIds.includes(id)) return { ok: false, summary: `Which item? One of: ${cleanIds.join(', ')}` };
        if (id === 'trash') return emptyTrash();
        const scan = await cleanupScan(id, platform);
        if (!scan.files.length) return { ok: true, summary: 'Nothing to clean there now' };
        const { moved, failed } = await moveToTrash(scan.files);
        forgetCareReport();
        return { ok: moved > 0, summary: `Moved ${moved} item(s) (${bytesText(scan.bytes)}) to the ${TRASH}${failed ? `; ${failed} in use were left` : ''}. Empty the ${TRASH} to free the space.` };
      }
      case 'trash_file': {
        const f = checkUserFile(params.path, undefined, { folders: true });
        if (!f.ok) return { ok: false, summary: f.error };
        try {
          await shell.trashItem(f.path);
        } catch (err) {
          return { ok: false, summary: `Couldn't move “${path.basename(f.path)}” to the ${TRASH}`, error: err instanceof Error ? err.message : String(err) };
        }
        forgetCareReport();
        return { ok: true, summary: `Moved “${path.basename(f.path)}” to the ${TRASH}` };
      }
      case 'remove_app': {
        if (!isMac) return { ok: false, summary: 'Not on this computer' };
        const p = String(params.path || '').trim();
        if (!macAppPathOk(p)) return { ok: false, summary: 'Only apps in Applications, and not Apple’s own.' };
        try {
          await shell.trashItem(p);
        } catch (err) {
          return { ok: false, summary: `Couldn't move ${path.basename(p, '.app')} to the Trash (it may be open, or need your password in Finder)`, error: err instanceof Error ? err.message : String(err) };
        }
        forgetCareReport();
        return { ok: true, summary: `Moved ${path.basename(p, '.app')} to the Trash` };
      }
      case 'open_apps_settings': {
        if (!isWin) return { ok: false, summary: 'Not on this computer' };
        await shell.openExternal('ms-settings:appsfeatures');
        return { ok: true, summary: 'Opened Settings → Installed apps' };
      }
      default:
        return { ok: false, summary: `Unknown computer action: ${action}` };
    }
  },
};
