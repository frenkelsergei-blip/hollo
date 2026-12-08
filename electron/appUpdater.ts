/**
 * Hollo updating itself from the GitHub Releases of the public repo (Settings → Updates).
 * The rules live in engine/appUpdate.ts (tested); this file does the downloading and installing.
 *
 * Windows, Linux and a signed Mac app: electron-updater downloads in the background and installs
 * when you quit (or right away with "Restart now"). A Mac app that is not signed can't replace
 * itself, so Hollo downloads the new DMG, checks it, and opens it for you to drag to Applications.
 *
 * Before any update or rollback the settings files are copied to <userData>/backups/<id>/. Going
 * back to a version restores the copy taken while that version was running (updateRestore.ts does
 * it at the next start, before anything reads the settings).
 */
import { app, BrowserWindow, dialog, shell } from 'electron';
import { autoUpdater, type UpdateInfo } from 'electron-updater';
import { execFileSync } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  backupForVersion,
  backupId,
  backupsToPrune,
  cleanPrefs,
  compareVersions,
  onHealthy,
  onLaunch,
  pickMacInstaller,
  previousRelease,
  releaseDownloadBase,
  releasesFromGitHub,
  shortNotes,
  shouldAutoDownload,
  shouldOfferRollback,
  updateMode,
  UPDATE_REPO,
  type BackupInfo,
  type LaunchGuard,
  type ReleaseSummary,
  type UpdatePrefs,
  type UpdateStatus,
} from './engine/appUpdate';
import { RESTORE_MARKER, UPDATES_DIR, BACKUPS_DIR, backupFileNames } from './updateRestore';

const PREFS_FILE = path.join(UPDATES_DIR, 'prefs.json');
const GUARD_FILE = path.join(UPDATES_DIR, 'launch-guard.json');
const FIRST_CHECK_MS = 90_000;
const CHECK_EVERY_MS = 6 * 3600_000;
const HEALTHY_AFTER_MS = 30_000;

let status: UpdateStatus;
let broadcast: (s: UpdateStatus) => void = () => undefined;
let timer: NodeJS.Timeout | null = null;
let releasesCache: { at: number; list: ReleaseSummary[] } | null = null;
/** The Mac installer waiting to be opened (assisted mode) */
let pendingInstaller: { file: string; version: string; downgrade: boolean } | null = null;

function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8')) as T;
  } catch {
    return null;
  }
}

function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf-8');
  fs.renameSync(tmp, file);
}

function loadPrefs(): UpdatePrefs {
  return cleanPrefs(readJson(PREFS_FILE));
}

function macIsSigned(): boolean {
  if (process.platform !== 'darwin' || !app.isPackaged) return false;
  try {
    // The .app bundle: .../Hollo.app/Contents/MacOS/Hollo → .../Hollo.app
    const bundle = path.resolve(path.dirname(app.getPath('exe')), '..', '..');
    const out = execFileSync('codesign', ['-dv', '--verbose=2', bundle], { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'] });
    return /TeamIdentifier=(?!not set)\S+/.test(out);
  } catch (err) {
    // codesign prints its report on stderr
    const text = String((err as { stderr?: string }).stderr || '');
    return /TeamIdentifier=(?!not set)\S+/.test(text);
  }
}

function set(patch: Partial<UpdateStatus>): void {
  status = { ...status, ...patch };
  broadcast(status);
}

// ---------- Backups ----------

function listBackups(): BackupInfo[] {
  if (!fs.existsSync(BACKUPS_DIR)) return [];
  const out: BackupInfo[] = [];
  for (const id of fs.readdirSync(BACKUPS_DIR)) {
    const info = readJson<BackupInfo>(path.join(BACKUPS_DIR, id, 'backup.json'));
    if (info && info.id === id) out.push(info);
  }
  return out;
}

/** Copy the settings files now; returns the backup */
export function takeBackup(reason: string): BackupInfo {
  const version = app.getVersion();
  const info: BackupInfo = { id: backupId(version, new Date()), version, takenAt: new Date().toISOString(), reason };
  const dir = path.join(BACKUPS_DIR, info.id);
  fs.mkdirSync(dir, { recursive: true });
  for (const name of backupFileNames()) {
    fs.copyFileSync(path.join(app.getPath('userData'), name), path.join(dir, name));
  }
  writeJson(path.join(dir, 'backup.json'), info);
  for (const old of backupsToPrune(listBackups())) {
    fs.rmSync(path.join(BACKUPS_DIR, old), { recursive: true, force: true });
  }
  status && set({ backups: listBackups().length });
  return info;
}

// ---------- Releases ----------

async function fetchReleases(): Promise<ReleaseSummary[]> {
  if (releasesCache && Date.now() - releasesCache.at < 10 * 60_000) return releasesCache.list;
  const res = await fetch(`https://api.github.com/repos/${UPDATE_REPO.owner}/${UPDATE_REPO.repo}/releases?per_page=30`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Hollo-updater' },
  });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  const list = releasesFromGitHub(await res.json());
  releasesCache = { at: Date.now(), list };
  return list;
}

async function refreshPrevious(): Promise<void> {
  try {
    const prev = previousRelease(status.current, await fetchReleases(), status.prefs.channel);
    set({ previous: prev?.version });
  } catch {
    // offline: "Go back" stays hidden until GitHub answers
  }
}

// ---------- Checking and installing ----------

function useLatestFeed(): void {
  autoUpdater.setFeedURL({ provider: 'github', owner: UPDATE_REPO.owner, repo: UPDATE_REPO.repo });
  autoUpdater.allowDowngrade = false;
  autoUpdater.allowPrerelease = status.prefs.channel === 'beta';
}

function infoNotes(info: UpdateInfo): string | undefined {
  const n = info.releaseNotes;
  if (Array.isArray(n)) return shortNotes(n.map((x) => x.note || '').join('\n\n'));
  return shortNotes(typeof n === 'string' ? n : undefined);
}

export async function checkForUpdates(): Promise<UpdateStatus> {
  if (status.mode === 'source') {
    set({ phase: 'up-to-date', checkedAt: new Date().toISOString() });
    return status;
  }
  if (status.phase === 'downloading' || status.phase === 'ready') return status;
  set({ phase: 'checking', error: undefined, downgrade: false });
  try {
    useLatestFeed();
    autoUpdater.autoDownload = false;
    const result = await autoUpdater.checkForUpdates();
    const info = result?.updateInfo;
    const newer = info && compareVersions(info.version, status.current) > 0;
    if (!info || !newer) {
      set({ phase: 'up-to-date', version: undefined, notes: undefined, checkedAt: new Date().toISOString() });
    } else {
      set({ phase: 'available', version: info.version, notes: infoNotes(info), checkedAt: new Date().toISOString(), percent: 0 });
      if (shouldAutoDownload(status.prefs, status.mode, info.version)) {
        if (status.mode === 'assisted') void downloadMacInstaller(info, false);
        else void downloadUpdate();
      }
    }
  } catch (err) {
    set({ phase: 'error', error: friendly(err), checkedAt: new Date().toISOString() });
  }
  void refreshPrevious();
  return status;
}

/** "Download" when automatic downloads are off */
export async function downloadUpdate(): Promise<UpdateStatus> {
  if (status.phase !== 'available') return status;
  if (status.mode === 'assisted') {
    const result = await autoUpdater.checkForUpdates();
    if (result?.updateInfo) await downloadMacInstaller(result.updateInfo, Boolean(status.downgrade));
    return status;
  }
  set({ phase: 'downloading', percent: 0 });
  try {
    await autoUpdater.downloadUpdate();
  } catch (err) {
    set({ phase: 'error', error: friendly(err) });
  }
  return status;
}

/** "Restart now" (auto) or "Open the installer" (Mac, assisted) */
export async function installUpdate(): Promise<UpdateStatus> {
  if (status.phase !== 'ready') return status;
  if (status.mode === 'assisted') {
    if (!pendingInstaller) return status;
    takeBackup(pendingInstaller.downgrade ? `Before going back to ${pendingInstaller.version}` : `Before updating to ${pendingInstaller.version}`);
    const err = await shell.openPath(pendingInstaller.file);
    if (err) set({ phase: 'error', error: err });
    return status;
  }
  // the settings were copied when the download finished (update-downloaded)
  setImmediate(() => autoUpdater.quitAndInstall(false, true));
  return status;
}

/** "Go back to <previous>": installs the release before this one and restores its settings */
export async function rollback(): Promise<UpdateStatus> {
  if (status.mode === 'source') return status;
  set({ phase: 'checking', error: undefined });
  try {
    const prev = previousRelease(status.current, await fetchReleases(), status.prefs.channel);
    if (!prev) {
      set({ phase: 'error', error: 'There is no earlier version to go back to.' });
      return status;
    }
    // Settings from when that version last ran, if this computer has them, come back with it
    const restore = backupForVersion(listBackups(), prev.version);
    if (restore) writeJson(RESTORE_MARKER, { backupId: restore.id, forVersion: prev.version, at: new Date().toISOString() });
    autoUpdater.setFeedURL({ provider: 'generic', url: releaseDownloadBase(prev.version) });
    autoUpdater.allowDowngrade = true;
    autoUpdater.allowPrerelease = true;
    autoUpdater.autoDownload = false;
    const result = await autoUpdater.checkForUpdates();
    if (!result?.updateInfo) throw new Error(`Version ${prev.version} has no installer for this computer.`);
    set({ version: prev.version, notes: shortNotes(prev.notes), downgrade: true, percent: 0 });
    // Don't let the next check bring the version you left straight back
    const prefs = { ...status.prefs, skip: status.current };
    writeJson(PREFS_FILE, prefs);
    set({ prefs });
    if (status.mode === 'assisted') {
      await downloadMacInstaller(result.updateInfo, true);
    } else {
      set({ phase: 'downloading' });
      await autoUpdater.downloadUpdate();
    }
  } catch (err) {
    set({ phase: 'error', error: friendly(err) });
  }
  return status;
}

async function downloadMacInstaller(info: UpdateInfo, downgrade: boolean): Promise<void> {
  const file = pickMacInstaller(info.files || [], process.arch);
  if (!file) {
    set({ phase: 'error', error: 'This release has no Mac installer.' });
    return;
  }
  const url = /^https?:/i.test(file.url) ? file.url : `${releaseDownloadBase(info.version)}/${file.url}`;
  const dest = path.join(app.getPath('downloads'), path.basename(new URL(url).pathname));
  set({ phase: 'downloading', version: info.version, percent: 0, downgrade });
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'Hollo-updater' } });
    if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`);
    const total = Number(res.headers.get('content-length')) || 0;
    const hash = crypto.createHash('sha512');
    const tmp = `${dest}.part`;
    const out = fs.createWriteStream(tmp);
    let got = 0;
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      hash.update(value);
      got += value.length;
      if (!out.write(value)) await new Promise<void>((r) => out.once('drain', () => r()));
      if (total) set({ percent: Math.round((got / total) * 100) });
    }
    await new Promise<void>((resolve, reject) => out.end((err?: Error | null) => (err ? reject(err) : resolve())));
    if (file.sha512 && hash.digest('base64') !== file.sha512) {
      fs.rmSync(tmp, { force: true });
      throw new Error('The download did not match the release. Try again.');
    }
    fs.renameSync(tmp, dest);
    pendingInstaller = { file: dest, version: info.version, downgrade };
    set({ phase: 'ready', percent: 100 });
  } catch (err) {
    set({ phase: 'error', error: friendly(err) });
  }
}

function friendly(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|network|fetch failed/i.test(text)) return 'Could not reach GitHub. Check the internet connection.';
  if (/404/.test(text)) return 'No release was found on GitHub yet.';
  return text.split('\n')[0].slice(0, 200);
}

export function setUpdatePrefs(patch: Partial<UpdatePrefs>): UpdateStatus {
  const prefs = cleanPrefs({ ...status.prefs, ...patch });
  writeJson(PREFS_FILE, prefs);
  set({ prefs });
  schedule();
  if (patch.channel) releasesCache = null;
  return status;
}

export function getUpdateStatus(): UpdateStatus {
  return { ...status, backups: listBackups().length };
}

export function openBackupsFolder(): void {
  fs.mkdirSync(BACKUPS_DIR, { recursive: true });
  void shell.openPath(BACKUPS_DIR);
}

function schedule(): void {
  if (timer) clearInterval(timer);
  timer = null;
  if (status.mode === 'source' || !status.prefs.auto) return;
  timer = setInterval(() => void checkForUpdates(), CHECK_EVERY_MS);
}

// ---------- Start-up ----------

/**
 * Called once the app is ready, before the main window: counts this start, and after two failed
 * starts of a freshly updated version offers to go back.
 */
export async function startUpdater(opts: { onStatus: (s: UpdateStatus) => void }): Promise<void> {
  broadcast = opts.onStatus;
  const mode = updateMode({ packaged: app.isPackaged, platform: process.platform, macSigned: macIsSigned() });
  status = { mode, current: app.getVersion(), phase: 'idle', prefs: loadPrefs(), backups: listBackups().length };

  autoUpdater.logger = null;
  autoUpdater.autoInstallOnAppQuit = mode === 'auto';
  autoUpdater.on('download-progress', (p) => set({ phase: 'downloading', percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', (info) => {
    if (mode !== 'auto') return;
    // Installed when you quit; the settings are copied now, while this version is still running
    takeBackup(status.downgrade ? `Before going back to ${info.version}` : `Before updating to ${info.version}`);
    set({ phase: 'ready', version: info.version, percent: 100 });
  });
  autoUpdater.on('error', (err) => {
    if (status.phase === 'checking' || status.phase === 'downloading') set({ phase: 'error', error: friendly(err) });
  });

  if (mode !== 'source') {
    const guard = onLaunch(readJson<LaunchGuard>(GUARD_FILE), status.current);
    writeJson(GUARD_FILE, guard);
    if (shouldOfferRollback(guard)) await offerRollbackAfterCrashes(guard);
    if (status.prefs.auto) setTimeout(() => void checkForUpdates(), FIRST_CHECK_MS);
  }
  schedule();
}

/** The window loaded: after a short while this start counts as healthy */
export function markLaunchHealthy(): void {
  if (!status || status.mode === 'source') return;
  setTimeout(() => {
    const guard = readJson<LaunchGuard>(GUARD_FILE);
    if (guard && guard.version === status.current) writeJson(GUARD_FILE, onHealthy(guard));
  }, HEALTHY_AFTER_MS);
}

async function offerRollbackAfterCrashes(guard: LaunchGuard): Promise<void> {
  const answer = await dialog.showMessageBox({
    type: 'warning',
    buttons: [`Go back to ${guard.previousVersion}`, 'Keep trying this version'],
    defaultId: 0,
    cancelId: 1,
    message: `Hollo ${guard.version} did not start properly the last two times.`,
    detail: `Hollo can go back to version ${guard.previousVersion}, with your settings from before the update. You can update again later from Settings → Updates.`,
  });
  if (answer.response !== 0) {
    writeJson(GUARD_FILE, onHealthy(guard));
    return;
  }
  void rollback().then(async (s) => {
    if (s.phase === 'error') {
      void dialog.showMessageBox({ type: 'error', message: 'Could not go back', detail: s.error || '' });
      return;
    }
    // Wait for the download, then install (auto) or open the DMG (Mac, assisted)
    const started = Date.now();
    while (status.phase === 'downloading' && Date.now() - started < 15 * 60_000) await new Promise((r) => setTimeout(r, 1000));
    if (status.phase === 'ready') {
      BrowserWindow.getAllWindows().forEach((w) => w.webContents.send('orion:updateStatus', status));
      await installUpdate();
    }
  });
}
