/**
 * Platform differences in one place: macOS and Windows (Linux works where the same tools exist).
 * Anything that shells out to a program should find it through here, so Windows gets `.exe` and
 * `.cmd` shims and the folders installers really use.
 */
import { execFile, spawn, type ChildProcess, type ExecFileOptions, type SpawnOptions } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

export const isMac = process.platform === 'darwin';
export const isWindows = process.platform === 'win32';

/**
 * Hollo's own folder in the home directory (plugins, extensions, coding-job worktrees, local Whisper,
 * voice models): ~/.hollo.
 *
 * A computer that ran the app before it was renamed has ~/.orion. On start that folder is moved to
 * ~/.hollo once (a rename: instant, nothing copied or lost), and ~/.orion is left as a link to the
 * new folder so paths saved elsewhere (git worktrees, settings) keep working. When a ~/.hollo
 * already exists, whatever it has that ~/.orion doesn't (models, plugins…) is moved in; anything
 * both have stays in ~/.hollo.before-orion-<date>, never overwritten or deleted. If the move
 * fails, the old folder stays in use, as before.
 */
export function resolveAppHome(home: string, opts: { move: boolean; log?: (msg: string) => void }): string {
  const log = opts.log || (() => {});
  const legacy = path.join(home, '.orion');
  const current = path.join(home, '.hollo');
  let st: fs.Stats;
  try {
    st = fs.lstatSync(legacy);
  } catch {
    return current; // no old folder
  }
  if (st.isSymbolicLink() || !st.isDirectory()) return current; // already moved
  if (!opts.move) return legacy; // scripts and tests only look; the app itself moves it
  let parked = '';
  try {
    if (fs.existsSync(current)) {
      // A ~/.hollo made later (usually near empty) is kept aside, never merged into or deleted
      parked = `${current}.before-orion-${new Date().toISOString().slice(0, 10)}`;
      fs.renameSync(current, parked);
    }
    fs.renameSync(legacy, current);
  } catch (err) {
    if (parked && !fs.existsSync(current)) try { fs.renameSync(parked, current); } catch { /* leave it */ }
    log(`[hollo] could not move ~/.orion to ~/.hollo, still using ~/.orion: ${(err as Error).message}`);
    return legacy;
  }
  // What the set-aside ~/.hollo had and the moved folder doesn't (models, plugins…) comes back in
  if (parked) {
    try {
      mergeInto(parked, current);
      if (!fs.readdirSync(parked).length) fs.rmdirSync(parked);
    } catch (err) {
      log(`[hollo] could not bring everything back from ${path.basename(parked)}: ${(err as Error).message}`);
    }
  }
  try {
    fs.symlinkSync(current, legacy, process.platform === 'win32' ? 'junction' : 'dir');
  } catch (err) {
    log(`[hollo] could not leave a link at ~/.orion: ${(err as Error).message}`);
  }
  log(`[hollo] moved ~/.orion to ~/.hollo${parked ? ` (the earlier ~/.hollo is in ${path.basename(parked)})` : ''}`);
  return current;
}

/**
 * Move each entry of `from` that `to` doesn't have; folders both have are merged the same way
 * (a few levels deep). Files both have stay in `from`, so nothing is overwritten.
 */
export function mergeInto(from: string, to: string, depth = 4): void {
  for (const name of fs.readdirSync(from)) {
    const a = path.join(from, name);
    const b = path.join(to, name);
    if (!fs.existsSync(b)) {
      fs.renameSync(a, b);
    } else if (depth > 0 && fs.lstatSync(a).isDirectory() && fs.lstatSync(b).isDirectory()) {
      mergeInto(a, b, depth - 1);
      if (!fs.readdirSync(a).length) fs.rmdirSync(a);
    }
  }
}

/** Only the app itself moves the folder; scripts and tests run with Node just look. */
const isApp = Boolean(process.versions.electron) && !process.env.ELECTRON_RUN_AS_NODE;
export const APP_HOME = process.env.HOLLO_HOME || resolveAppHome(os.homedir(), { move: isApp, log: (m) => console.log(m) });

/** "Mac", "PC" or "computer", for sentences shown to the user */
export const computerName = isMac ? 'Mac' : isWindows ? 'PC' : 'computer';
/** "this computer" / "this PC" / "this computer" */
export const thisComputer = `this ${computerName}`;

/** File names a command can have here: `codex` is `codex.cmd` or `codex.exe` on Windows */
export function executableNames(name: string): string[] {
  if (!isWindows || path.extname(name)) return [name];
  return [`${name}.exe`, `${name}.cmd`, `${name}.bat`, name];
}

/** Folders worth searching besides the PATH: GUI apps on macOS do not inherit the shell's PATH */
export function extraBinDirs(): string[] {
  const home = os.homedir();
  if (isWindows) {
    const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
    return [
      path.join(appData, 'npm'),
      path.join(local, 'Programs'),
      path.join(home, '.local', 'bin'),
      path.join(programFiles, 'nodejs'),
      path.join(home, 'scoop', 'shims'),
      path.join(local, 'Microsoft', 'WinGet', 'Links'),
    ];
  }
  return [
    path.join(home, '.local', 'bin'),
    path.join(home, '.local', 'node', 'bin'),
    path.join(home, '.npm-global', 'bin'),
    path.join(home, '.bun', 'bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin',
  ];
}

/** Absolute path of a command, looking at the given places first, then the extra folders and PATH */
export function findExecutable(name: string, preferred: string[] = []): string | null {
  for (const p of preferred) if (p && fs.existsSync(p)) return p;
  const dirs = [...(process.env.PATH || '').split(path.delimiter), ...extraBinDirs()];
  for (const dir of dirs) {
    if (!dir) continue;
    for (const file of executableNames(name)) {
      const full = path.join(dir, file);
      try {
        if (fs.statSync(full).isFile()) return full;
      } catch {
        // not here
      }
    }
  }
  return null;
}

/**
 * Options for child_process.spawn/execFile of a command found above: Windows runs `.cmd`/`.bat`
 * shims (npm-installed CLIs) only through the shell.
 */
export function spawnOptionsFor(bin: string): { shell: boolean; windowsHide: boolean } {
  return { shell: isWindows && /\.(cmd|bat)$/i.test(bin), windowsHide: true };
}

/** PATH with the extra folders added, for child processes (they need node, git, the CLIs) */
export function augmentedPath(): string {
  const parts = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const d of extraBinDirs()) if (!parts.includes(d)) parts.push(d);
  return parts.join(path.delimiter);
}

/** The Tailscale command line: the Mac app's own binary first (the standalone CLI can disagree with its daemon) */
export function tailscaleBin(): string | null {
  const preferred = isMac
    ? ['/Applications/Tailscale.app/Contents/MacOS/Tailscale', '/usr/local/bin/tailscale', '/opt/homebrew/bin/tailscale']
    : isWindows
      ? [
          path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Tailscale', 'tailscale.exe'),
          path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Tailscale', 'tailscale.exe'),
        ]
      : [];
  return findExecutable('tailscale', preferred);
}

/** Tailscale hands out addresses from 100.64.0.0/10 */
export function isTailscaleIp(ip: string): boolean {
  const [a, b] = ip.split('.').map(Number);
  return a === 100 && b >= 64 && b <= 127;
}

// ---------- Running command-line tools on Windows ----------
//
// npm installs CLIs (codex, gemini, npx…) on Windows as `.cmd` shims, which only cmd.exe can run, and
// cmd.exe mangles quotes, `&`, `%` and new lines in arguments (prompts have all of them). So a shim
// is read instead: it names the JavaScript file it starts, and that file is run with node directly.
// Anything else falls back to cmd.exe with every argument escaped.

const CMD_META = /([()\][%!^"`<>&|;, *?])/g;

function cmdEscape(arg: string, doubleEscape: boolean): string {
  let a = arg.replace(/\r?\n/g, ' ');
  a = a.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, '$1$1');
  a = `"${a}"`.replace(CMD_META, '^$1');
  return doubleEscape ? a.replace(CMD_META, '^$1') : a;
}

/** The script an npm `.cmd` shim starts ("%dp0%\node_modules\pkg\bin\cli.js"), if it is one */
function shimTarget(shim: string): string | null {
  try {
    const text = fs.readFileSync(shim, 'utf-8');
    const m = text.match(/"%(?:~?dp0|dp0)%\\([^"\r\n]+\.(?:c|m)?js)"/i);
    if (!m) return null;
    const target = path.join(path.dirname(shim), m[1]);
    return fs.existsSync(target) ? target : null;
  } catch {
    return null;
  }
}

/** What to start for `bin args…`: unchanged everywhere except a Windows batch file */
export function commandFor(bin: string, args: string[]): { file: string; args: string[]; verbatim: boolean } {
  // Windows can't run a script file by itself: a CLI given as its .js file (a path set by hand, or a
  // shim's target) runs with node
  if (isWindows && /\.[cm]?js$/i.test(bin)) {
    const node = findExecutable('node');
    if (node) return { file: node, args: [bin, ...args], verbatim: false };
  }
  if (!isWindows || !/\.(cmd|bat)$/i.test(bin)) return { file: bin, args, verbatim: false };
  const script = shimTarget(bin);
  const node = script ? findExecutable('node') : null;
  if (script && node) return { file: node, args: [script, ...args], verbatim: false };
  const line = [cmdEscape(bin, false), ...args.map((a) => cmdEscape(a, /node_modules[\\/]\.bin[\\/]|[\\/]npm[\\/]/i.test(bin)))].join(' ');
  return { file: process.env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', `"${line}"`], verbatim: true };
}

/** execFile (promise, with `.child` like util.promisify gives) that also runs npm-installed CLIs on Windows */
export function execCli(bin: string, args: string[], opts: ExecFileOptions = {}): Promise<{ stdout: string; stderr: string }> & { child: ChildProcess } {
  const c = commandFor(bin, args);
  let child!: ChildProcess;
  const promise = new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
    child = execFile(c.file, c.args, { windowsHide: true, ...opts, windowsVerbatimArguments: c.verbatim, encoding: 'utf8' }, (err, stdout, stderr) => {
      if (err) return reject(Object.assign(err, { stdout: String(stdout ?? ''), stderr: String(stderr ?? '') }));
      resolve({ stdout: String(stdout ?? ''), stderr: String(stderr ?? '') });
    });
  });
  return Object.assign(promise, { child });
}

/** spawn that also runs npm-installed CLIs on Windows */
export function spawnCli(bin: string, args: string[], opts: SpawnOptions = {}): ChildProcess {
  const c = commandFor(bin, args);
  return spawn(c.file, c.args, { windowsHide: true, ...opts, windowsVerbatimArguments: c.verbatim });
}
