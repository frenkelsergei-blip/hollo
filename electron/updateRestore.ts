/**
 * Imported by main.ts right after appPaths, before anything reads the settings: after going back to
 * an earlier version (Settings → Updates → Go back), put back the settings that version had, from
 * the backup taken while it was running. Runs once; the marker is removed whatever happens.
 */
import { app } from 'electron';
import fs from 'fs';
import path from 'path';

export const UPDATES_DIR = path.join(app.getPath('userData'), 'updates');
export const BACKUPS_DIR = path.join(app.getPath('userData'), 'backups');
export const RESTORE_MARKER = path.join(UPDATES_DIR, 'restore-pending.json');

/** The settings files a backup holds: every .json file directly in the data folder */
export function backupFileNames(dir = app.getPath('userData')): string[] {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith('.json') && !e.name.endsWith('.tmp.json'))
      .map((e) => e.name);
  } catch {
    return [];
  }
}

function restoreIfPending(): void {
  let marker: { backupId?: string; forVersion?: string; at?: string } | null = null;
  try {
    marker = JSON.parse(fs.readFileSync(RESTORE_MARKER, 'utf-8'));
  } catch {
    return;
  }
  const version = app.getVersion();
  const stale = marker?.at ? Date.now() - Date.parse(marker.at) > 7 * 86400_000 : true;
  // Still on the newer version (the installer hasn't run yet): wait for the next start
  if (marker?.forVersion !== version && !stale) return;
  try {
    if (marker?.forVersion === version && marker.backupId && !/[\\/]|\.\./.test(marker.backupId)) {
      const from = path.join(BACKUPS_DIR, marker.backupId);
      const userData = app.getPath('userData');
      for (const name of backupFileNames(from)) {
        if (name === 'backup.json') continue;
        fs.copyFileSync(path.join(from, name), path.join(userData, name));
      }
      console.log(`[Hollo updates] settings restored from ${marker.backupId}`);
    }
  } catch (err) {
    console.warn('[Hollo updates] could not restore settings:', err);
  } finally {
    fs.rmSync(RESTORE_MARKER, { force: true });
  }
}

restoreIfPending();
