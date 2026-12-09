/**
 * Computer care (core): how full the disk is, what takes the space, what can be cleaned, which apps
 * are installed. Each system gets its own tools and words, nothing of one shows on the other:
 *
 * - Mac: the Data volume, ~/.Trash, ~/Library/Caches, Xcode's DerivedData, .dmg/.pkg installers,
 *   apps in /Applications with their last-used date from Spotlight, big files via Spotlight.
 * - Windows: the home drive, the Recycle Bin, %TEMP%, .exe/.msi installers, apps from the
 *   Uninstall registry keys (size and install date), big files via Windows Search.
 *
 * Nothing is deleted here without your OK: cleaning moves files to the Trash / Recycle Bin (you can
 * put them back), and only emptying the Trash removes them for good. The pure parts (rules, parsing)
 * are tested in scripts/test-computer-care.cjs.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { psEscape } from './powershell';

const execFileAsync = promisify(execFile);

export type CarePlatform = 'mac' | 'windows' | 'other';
export const carePlatform = (p: NodeJS.Platform = process.platform): CarePlatform => (p === 'darwin' ? 'mac' : p === 'win32' ? 'windows' : 'other');

export interface DiskInfo {
  total: number;
  free: number;
  used: number;
}

export interface FolderSize {
  name: string;
  path: string;
  bytes: number;
  /** The scan ran out of time: at least this much */
  partial?: boolean;
}

export type CleanupId = 'trash' | 'downloads_old' | 'installers' | 'caches' | 'temp' | 'xcode';

export interface CleanupItem {
  id: CleanupId;
  label: string;
  detail: string;
  bytes: number;
  count: number;
  /** trash = moved to the Trash (can be put back); empty = removed for good */
  how: 'trash' | 'empty';
}

export interface AppInfo {
  name: string;
  /** Mac: the .app path; Windows: the install folder when known */
  path?: string;
  bytes: number;
  lastUsed?: number;
  installed?: number;
  publisher?: string;
  version?: string;
}

export interface BigFile {
  path: string;
  name: string;
  folder: string;
  bytes: number;
  modified: number;
}

export interface CareReport {
  platform: CarePlatform;
  computer: string;
  disk: DiskInfo | null;
  folders: FolderSize[];
  cleanup: CleanupItem[];
  at: number;
}

// ---------- sizes ----------

export function bytesText(n: number): string {
  if (n >= 1e12) return `${(n / 1e12).toFixed(1)} TB`;
  if (n >= 1e9) return `${(n / 1e9).toFixed(n >= 1e10 ? 0 : 1)} GB`;
  if (n >= 1e6) return `${Math.round(n / 1e6)} MB`;
  return `${Math.max(0, Math.round(n / 1e3))} KB`;
}

/** Size of a folder, walking it with a time budget (no shelling out, same on every system) */
export async function folderSize(dir: string, budgetMs = 4000, filter?: (name: string, st: fs.Stats) => boolean): Promise<{ bytes: number; count: number; partial: boolean; files: string[] }> {
  const deadline = Date.now() + budgetMs;
  let bytes = 0;
  let count = 0;
  const files: string[] = [];
  const stack = [dir];
  while (stack.length) {
    if (Date.now() > deadline) return { bytes, count, partial: true, files };
    const d = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(d, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const full = path.join(d, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        if (!filter) stack.push(full);
        continue;
      }
      try {
        const st = await fs.promises.lstat(full);
        if (filter && !filter(e.name, st)) continue;
        bytes += st.size;
        count += 1;
        if (filter && files.length < 2000) files.push(full);
      } catch {
        /* gone */
      }
    }
  }
  return { bytes, count, partial: false, files };
}

export async function diskInfo(platform = carePlatform()): Promise<DiskInfo | null> {
  // On macOS APFS, / is the sealed system snapshot; your files live on /System/Volumes/Data
  const target = platform === 'mac' ? '/System/Volumes/Data' : platform === 'windows' ? path.parse(os.homedir()).root : '/';
  try {
    const st = await fs.promises.statfs(target);
    const total = st.blocks * st.bsize;
    const free = st.bavail * st.bsize;
    return total > 0 ? { total, free, used: total - free } : null;
  } catch {
    return null;
  }
}

// ---------- what takes the space ----------

/** Top folders of home worth showing (hidden ones are summed as "Hidden & app data" on the Mac only via Library) */
export async function homeFolders(platform = carePlatform(), home = os.homedir(), budgetMs = 20000): Promise<FolderSize[]> {
  let names: string[] = [];
  try {
    names = (await fs.promises.readdir(home, { withFileTypes: true })).filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name);
  } catch {
    return [];
  }
  // Windows: AppData is hidden on purpose but is where most space goes; Mac: Library
  const skip = new Set(platform === 'windows' ? ['Application Data', 'Local Settings', 'My Documents', 'NetHood', 'PrintHood', 'Recent', 'SendTo', 'Start Menu', 'Templates', 'Cookies'] : []);
  names = names.filter((n) => !skip.has(n));
  const out: FolderSize[] = [];
  if (platform === 'mac') {
    // du is much faster than walking on APFS; -x stays on this volume
    await Promise.all(names.map(async (name) => {
      const p = path.join(home, name);
      try {
        const { stdout } = await execFileAsync('du', ['-skx', p], { timeout: budgetMs, maxBuffer: 1024 * 1024 });
        out.push({ name, path: p, bytes: (parseInt(stdout, 10) || 0) * 1024 });
      } catch (err) {
        // du exits 1 when some folders can't be read (macOS privacy) but still prints a total
        const stdout = (err as { stdout?: string }).stdout || '';
        const kb = parseInt(stdout.trim().split('\n').pop() || '', 10);
        if (kb) out.push({ name, path: p, bytes: kb * 1024, partial: true });
      }
    }));
  } else {
    const per = Math.max(1500, Math.floor(budgetMs / Math.max(1, names.length)));
    await Promise.all(names.map(async (name) => {
      const p = path.join(home, name);
      const s = await folderSize(p, per);
      out.push({ name, path: p, bytes: s.bytes, ...(s.partial ? { partial: true } : {}) });
    }));
  }
  return out.filter((f) => f.bytes > 0).sort((a, b) => b.bytes - a.bytes);
}

// ---------- what can be cleaned ----------

export const OLD_DOWNLOAD_DAYS = 90;
export const INSTALLER_EXTS: Record<CarePlatform, string[]> = {
  mac: ['dmg', 'pkg', 'mpkg'],
  windows: ['exe', 'msi', 'msix', 'appx'],
  other: ['deb', 'rpm', 'appimage'],
};

const ext = (n: string) => (n.toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || '';

/** Old downloads: not changed and not opened for OLD_DOWNLOAD_DAYS (installers are their own row) */
export function isOldDownload(name: string, st: { mtimeMs: number; atimeMs: number }, platform: CarePlatform, now = Date.now()): boolean {
  if (name.startsWith('.') || INSTALLER_EXTS[platform].includes(ext(name))) return false;
  const last = Math.max(st.mtimeMs, st.atimeMs);
  return now - last > OLD_DOWNLOAD_DAYS * 86400000;
}

export function isInstaller(name: string, platform: CarePlatform): boolean {
  return INSTALLER_EXTS[platform].includes(ext(name));
}

/** Where each cleanup row lives, per system (Windows rows never appear on a Mac and the other way round) */
export function cleanupPlaces(platform: CarePlatform, home = os.homedir(), env: NodeJS.ProcessEnv = process.env): Partial<Record<CleanupId, string>> {
  const downloads = path.join(home, 'Downloads');
  if (platform === 'mac') {
    return {
      trash: path.join(home, '.Trash'),
      downloads_old: downloads,
      installers: downloads,
      caches: path.join(home, 'Library', 'Caches'),
      xcode: path.join(home, 'Library', 'Developer', 'Xcode', 'DerivedData'),
    };
  }
  if (platform === 'windows') {
    return { trash: '', downloads_old: downloads, installers: downloads, temp: env.TEMP || path.join(home, 'AppData', 'Local', 'Temp') };
  }
  return { trash: path.join(home, '.local', 'share', 'Trash', 'files'), downloads_old: downloads, installers: downloads, caches: path.join(home, '.cache') };
}

const LABELS: Record<CarePlatform, Record<CleanupId, [string, string]>> = {
  mac: {
    trash: ['Trash', 'Files you already deleted. Emptying it frees the space for good.'],
    downloads_old: ['Old downloads', `In Downloads, not opened for ${OLD_DOWNLOAD_DAYS} days.`],
    installers: ['Installers', '.dmg and .pkg files in Downloads, usually not needed after installing.'],
    caches: ['App caches', 'Temporary files apps keep in Library/Caches. Apps rebuild them when needed.'],
    temp: ['Temporary files', ''],
    xcode: ['Xcode build files', 'DerivedData: Xcode makes it again on the next build.'],
  },
  windows: {
    trash: ['Recycle Bin', 'Files you already deleted. Emptying it frees the space for good.'],
    downloads_old: ['Old downloads', `In Downloads, not opened for ${OLD_DOWNLOAD_DAYS} days.`],
    installers: ['Installers', '.exe and .msi files in Downloads, usually not needed after installing.'],
    caches: ['App caches', ''],
    temp: ['Temporary files', 'Your Temp folder: files apps left behind.'],
    xcode: ['', ''],
  },
  other: {
    trash: ['Trash', 'Files you already deleted.'],
    downloads_old: ['Old downloads', `In Downloads, not opened for ${OLD_DOWNLOAD_DAYS} days.`],
    installers: ['Installers', 'Package files in Downloads.'],
    caches: ['Caches', '~/.cache'],
    temp: ['Temporary files', ''],
    xcode: ['', ''],
  },
};

async function windowsRecycleBin(): Promise<{ bytes: number; count: number }> {
  const script = [
    '$ErrorActionPreference = "Stop"',
    '$b = (New-Object -ComObject Shell.Application).NameSpace(10)',
    '$s = 0; $n = 0',
    'foreach ($i in $b.Items()) { $s += [int64]$i.ExtendedProperty("Size"); $n++ }',
    'ConvertTo-Json -Compress @{ bytes = $s; count = $n }',
  ].join('; ');
  const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { timeout: 20000, windowsHide: true });
  const r = JSON.parse(stdout.trim() || '{}') as { bytes?: number; count?: number };
  return { bytes: Number(r.bytes) || 0, count: Number(r.count) || 0 };
}

/** What each cleanup row holds right now, and the files a cleanup would move */
export async function cleanupScan(id: CleanupId, platform = carePlatform(), home = os.homedir()): Promise<{ bytes: number; count: number; files: string[]; folder?: string }> {
  const place = cleanupPlaces(platform, home)[id];
  if (place === undefined) return { bytes: 0, count: 0, files: [] };
  if (id === 'trash' && platform === 'windows') return { ...(await windowsRecycleBin().catch(() => ({ bytes: 0, count: 0 }))), files: [] };
  if (!place || !fs.existsSync(place)) return { bytes: 0, count: 0, files: [] };
  if (id === 'downloads_old' || id === 'installers') {
    const now = Date.now();
    const files: string[] = [];
    let bytes = 0;
    let entries: fs.Dirent[] = [];
    try {
      entries = await fs.promises.readdir(place, { withFileTypes: true });
    } catch {
      return { bytes: 0, count: 0, files: [] };
    }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const full = path.join(place, e.name);
      try {
        const st = await fs.promises.stat(full);
        const hit = id === 'installers' ? isInstaller(e.name, platform) && st.isFile() : isOldDownload(e.name, st, platform, now);
        if (!hit) continue;
        // An old folder counts whole
        bytes += st.isDirectory() ? (await folderSize(full, 1500)).bytes : st.size;
        files.push(full);
      } catch {
        /* gone */
      }
    }
    return { bytes, count: files.length, files };
  }
  // Whole folders whose contents go: Trash (Mac), caches, temp, DerivedData
  const s = await folderSize(place, 6000);
  let top: string[] = [];
  try {
    top = (await fs.promises.readdir(place)).filter((n) => n !== '.DS_Store' && n !== '.localized').map((n) => path.join(place, n));
  } catch {
    /* macOS privacy may hide ~/.Trash from the app until it has Full Disk Access */
  }
  return { bytes: s.bytes, count: top.length, files: top, folder: place };
}

export async function cleanupItems(platform = carePlatform(), home = os.homedir()): Promise<CleanupItem[]> {
  const ids = (Object.keys(cleanupPlaces(platform, home)) as CleanupId[]);
  const rows = await Promise.all(ids.map(async (id) => {
    const s = await cleanupScan(id, platform, home);
    const [label, detail] = LABELS[platform][id];
    return { id, label, detail, bytes: s.bytes, count: s.count, how: id === 'trash' ? 'empty' as const : 'trash' as const };
  }));
  return rows.filter((r) => r.bytes > 0 || r.id === 'trash').sort((a, b) => b.bytes - a.bytes);
}

// ---------- apps ----------

/** Windows: one app per uninstall entry with a name, no updates or system parts, no duplicates (pure) */
export function windowsAppsFromRegistry(rows: Array<Record<string, unknown>>): AppInfo[] {
  const seen = new Map<string, AppInfo>();
  for (const r of rows) {
    const name = String(r.DisplayName || '').trim();
    if (!name || Number(r.SystemComponent) === 1 || r.ParentKeyName || /^(KB\d+|Update for|Security Update|Hotfix)/i.test(name)) continue;
    const d = String(r.InstallDate || '');
    const installed = /^\d{8}$/.test(d) ? Date.UTC(Number(d.slice(0, 4)), Number(d.slice(4, 6)) - 1, Number(d.slice(6, 8))) : undefined;
    const app: AppInfo = {
      name,
      bytes: (Number(r.EstimatedSize) || 0) * 1024,
      ...(installed ? { installed } : {}),
      ...(r.Publisher ? { publisher: String(r.Publisher) } : {}),
      ...(r.DisplayVersion ? { version: String(r.DisplayVersion) } : {}),
      ...(r.InstallLocation ? { path: String(r.InstallLocation) } : {}),
    };
    const key = name.toLowerCase();
    const had = seen.get(key);
    if (!had || app.bytes > had.bytes) seen.set(key, app);
  }
  return [...seen.values()];
}

/** Mac: `mdls -raw` prints the date as "2026-11-30 08:12:44 +0000", or "(null)" */
export function parseMdlsDate(raw: string): number | undefined {
  const m = raw.trim().match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) ([+-]\d{4})$/);
  if (!m) return undefined;
  const t = Date.parse(`${m[1]}T${m[2]}${m[3].slice(0, 3)}:${m[3].slice(3)}`);
  return Number.isFinite(t) ? t : undefined;
}

async function macApps(): Promise<AppInfo[]> {
  const dirs = ['/Applications', path.join(os.homedir(), 'Applications')];
  const apps: string[] = [];
  for (const d of dirs) {
    try {
      for (const n of await fs.promises.readdir(d)) {
        if (n.endsWith('.app')) apps.push(path.join(d, n));
        else if (!n.startsWith('.') && d === '/Applications') {
          // Apps in a folder (Utilities, Microsoft Office…): one level down
          try {
            for (const m of await fs.promises.readdir(path.join(d, n))) if (m.endsWith('.app')) apps.push(path.join(d, n, m));
          } catch {
            /* not a folder */
          }
        }
      }
    } catch {
      /* no such folder */
    }
  }
  const out: AppInfo[] = [];
  const queue = [...apps];
  const worker = async () => {
    while (queue.length) {
      const p = queue.shift()!;
      let bytes = 0;
      let lastUsed: number | undefined;
      try {
        const { stdout } = await execFileAsync('du', ['-sk', p], { timeout: 15000 });
        bytes = (parseInt(stdout, 10) || 0) * 1024;
      } catch (err) {
        bytes = (parseInt((err as { stdout?: string }).stdout || '', 10) || 0) * 1024;
      }
      try {
        const { stdout } = await execFileAsync('mdls', ['-raw', '-name', 'kMDItemLastUsedDate', p], { timeout: 5000 });
        lastUsed = parseMdlsDate(stdout);
      } catch {
        /* Spotlight off */
      }
      out.push({ name: path.basename(p, '.app'), path: p, bytes, ...(lastUsed ? { lastUsed } : {}) });
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return out;
}

async function windowsApps(): Promise<AppInfo[]> {
  const script = [
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    '$keys = "HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*", "HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*", "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*"',
    '$rows = Get-ItemProperty $keys -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName } | Select-Object DisplayName, DisplayVersion, Publisher, InstallDate, EstimatedSize, InstallLocation, SystemComponent, ParentKeyName',
    'ConvertTo-Json -Compress -InputObject @($rows)',
  ].join('; ');
  const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { timeout: 30000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  const parsed = JSON.parse(stdout.trim() || '[]') as unknown;
  return windowsAppsFromRegistry((Array.isArray(parsed) ? parsed : [parsed]) as Array<Record<string, unknown>>);
}

let appsCache: { at: number; apps: AppInfo[] } | null = null;
export async function installedApps(platform = carePlatform(), fresh = false): Promise<AppInfo[]> {
  if (!fresh && appsCache && Date.now() - appsCache.at < 10 * 60 * 1000) return appsCache.apps;
  const apps = platform === 'mac' ? await macApps() : platform === 'windows' ? await windowsApps() : [];
  apps.sort((a, b) => b.bytes - a.bytes);
  appsCache = { at: Date.now(), apps };
  return apps;
}

/** Apps not opened for `days` (Mac only: Windows does not record it) */
export function unusedApps(apps: AppInfo[], days: number, now = Date.now()): AppInfo[] {
  return apps.filter((a) => a.lastUsed !== undefined && now - a.lastUsed > days * 86400000);
}

/** An app Hollo may move to the Trash: a .app in /Applications or ~/Applications, never Apple's own */
export function macAppPathOk(p: string, home = os.homedir()): boolean {
  // Mac paths: posix rules whatever system runs the check (tests run on Windows too)
  const real = path.posix.resolve(p);
  if (!real.endsWith('.app')) return false;
  const inApps = real.startsWith('/Applications/') || real.startsWith(path.posix.join(home, 'Applications') + '/');
  if (!inApps) return false;
  return !/^\/Applications\/(Safari|Mail|Calendar|Contacts|FaceTime|Messages|Maps|Notes|Photos|Reminders|Music|TV|Podcasts|News|Stocks|Home|Books|App Store|System Settings|System Preferences|Utilities\/[^/]+)\.app$/i.test(real);
}

// ---------- big files ----------

export async function bigFiles(minBytes = 500e6, limit = 15, platform = carePlatform(), home = os.homedir()): Promise<BigFile[]> {
  let paths: string[] = [];
  try {
    if (platform === 'mac') {
      const { stdout } = await execFileAsync('mdfind', ['-onlyin', home, `kMDItemFSSize > ${Math.round(minBytes)}`], { timeout: 15000, maxBuffer: 8 * 1024 * 1024 });
      paths = stdout.split('\n').filter(Boolean);
    } else if (platform === 'windows') {
      const sql = `SELECT TOP 200 System.ItemPathDisplay FROM SYSTEMINDEX WHERE SCOPE='file:${home.replace(/\\/g, '/').replace(/'/g, "''")}' AND System.Size > ${Math.round(minBytes)}`;
      const script = [
        '$ErrorActionPreference = "Stop"', '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
        '$c = New-Object -ComObject ADODB.Connection', '$r = New-Object -ComObject ADODB.Recordset',
        `$c.Open("Provider=Search.CollatorDSO;Extended Properties='Application=Windows';")`,
        `$r.Open('${psEscape(sql)}', $c)`,
        '$out = @()', 'while (-not $r.EOF) { $out += $r.Fields.Item("System.ItemPathDisplay").Value; $r.MoveNext() }',
        'ConvertTo-Json -Compress -InputObject @($out)',
      ].join('; ');
      const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { timeout: 20000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
      const parsed = JSON.parse(stdout.trim() || '[]') as unknown;
      paths = (Array.isArray(parsed) ? parsed : [parsed]).filter((x): x is string => typeof x === 'string');
    }
  } catch {
    paths = [];
  }
  if (!paths.length) {
    // No index: walk with a budget
    const found: string[] = [];
    const deadline = Date.now() + 8000;
    const stack = [home];
    while (stack.length && Date.now() < deadline) {
      const d = stack.pop()!;
      let entries: fs.Dirent[];
      try {
        entries = await fs.promises.readdir(d, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const e of entries) {
        if (e.name.startsWith('.') || e.name === 'node_modules' || e.isSymbolicLink()) continue;
        const full = path.join(d, e.name);
        if (e.isDirectory()) stack.push(full);
        else {
          try {
            if ((await fs.promises.stat(full)).size > minBytes) found.push(full);
          } catch {
            /* gone */
          }
        }
      }
    }
    paths = found;
  }
  const out: BigFile[] = [];
  for (const p of paths) {
    const rel = path.relative(home, p);
    if (rel.startsWith('..') || rel.split(/[\\/]/).some((s) => s.startsWith('.'))) continue;
    try {
      const st = await fs.promises.stat(p);
      if (!st.isFile() || st.size < minBytes) continue;
      out.push({ path: p, name: path.basename(p), folder: path.dirname(p).replace(home, '~'), bytes: st.size, modified: Math.round(st.mtimeMs) });
    } catch {
      /* gone */
    }
  }
  return out.sort((a, b) => b.bytes - a.bytes).slice(0, limit);
}

// ---------- the whole picture ----------

let reportCache: { at: number; report: CareReport } | null = null;
export async function careReport(fresh = false): Promise<CareReport> {
  if (!fresh && reportCache && Date.now() - reportCache.at < 5 * 60 * 1000) return reportCache.report;
  const platform = carePlatform();
  const [disk, folders, cleanup] = await Promise.all([diskInfo(platform), homeFolders(platform), cleanupItems(platform)]);
  const report: CareReport = { platform, computer: platform === 'mac' ? 'Mac' : platform === 'windows' ? 'PC' : 'computer', disk, folders, cleanup, at: Date.now() };
  reportCache = { at: Date.now(), report };
  return report;
}

export function forgetCareReport(): void {
  reportCache = null;
  appsCache = null;
}

/** For the model: short lines it can answer from */
export function careForModel(r: CareReport): string {
  const lines: string[] = [];
  if (r.disk) lines.push(`Disk: ${bytesText(r.disk.free)} free of ${bytesText(r.disk.total)} (${Math.round((r.disk.used / r.disk.total) * 100)}% used)`);
  if (r.folders.length) lines.push(`Biggest folders in home: ${r.folders.slice(0, 8).map((f) => `${f.name} ${bytesText(f.bytes)}${f.partial ? '+' : ''}`).join(', ')}`);
  const clean = r.cleanup.filter((c) => c.bytes > 0);
  if (clean.length) lines.push(`Can be cleaned (item id: size): ${clean.map((c) => `${c.id} "${c.label}": ${bytesText(c.bytes)} (${c.count} items)`).join('; ')}`);
  return lines.join('\n');
}

