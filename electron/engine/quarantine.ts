import { execFile } from 'child_process';

/**
 * Mark a file that came from someone else (a chat, a download) the way a browser does on macOS, so
 * Gatekeeper checks it and asks before it runs. Best effort: a file that can't be marked still saves.
 * Windows and Linux: nothing to do here (files.open never runs programs anyway).
 */
export function quarantineValue(now = Date.now()): string {
  // flags 0081 = downloaded, not yet approved; then the time in hex and the app that saved it
  return `0081;${Math.floor(now / 1000).toString(16)};Hollo;`;
}

export function markDownloaded(file: string): Promise<void> {
  if (process.platform !== 'darwin') return Promise.resolve();
  return new Promise((resolve) => {
    execFile('/usr/bin/xattr', ['-w', 'com.apple.quarantine', quarantineValue(), file], { timeout: 3000 }, () => resolve());
  });
}
