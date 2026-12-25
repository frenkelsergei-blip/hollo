/**
 * Copy a file the cheap way: an APFS clone, which is instant and writes nothing to the disk.
 *
 * Node's COPYFILE_FICLONE does not clone on a Mac: it quietly writes a full copy, and
 * COPYFILE_FICLONE_FORCE fails with ENOSYS. Reading WhatsApp's 84 MB database that way every few
 * seconds wrote terabytes a day. macOS's own `cp -c` does clone (and copies when it can't).
 */
import { execFileSync } from 'child_process';
import fs from 'fs';

export function cloneFileSync(from: string, to: string): void {
  if (process.platform === 'darwin') {
    try {
      execFileSync('/bin/cp', ['-c', from, to], { stdio: 'ignore', timeout: 15_000 });
      return;
    } catch {
      /* an ordinary copy below; it also gives the real error (EPERM, ENOENT) */
    }
  }
  fs.copyFileSync(from, to, fs.constants.COPYFILE_FICLONE);
}

/**
 * Clone a live SQLite database: the main file and its -wal, which holds the newest changes (the -shm
 * is only an index of it; SQLite builds it again). When the app that owns it closes, SQLite moves the
 * -wal into the main file and deletes it: if that happens in between, both are taken again.
 */
export function cloneSqliteSync(from: string, to: string): void {
  for (let tries = 0; ; tries++) {
    cloneFileSync(from, to);
    if (!fs.existsSync(`${from}-wal`)) return;
    try {
      cloneFileSync(`${from}-wal`, `${to}-wal`);
      return;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT' || tries >= 2) throw err;
    }
  }
}
