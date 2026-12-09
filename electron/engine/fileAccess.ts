/**
 * Small everyday helpers for the computer: which files Hollo may read when asked ("what does the
 * contract say?"), where a note goes on Windows (no Apple Notes there), and an email draft that
 * opens in your own mail app (nothing is sent). Pure, so it is tested.
 */
import path from 'path';

/** Folders and files in your home that hold keys and sign-ins: never read, even when asked */
const SECRET_PARTS = /(^|[\\/])(\.ssh|\.gnupg|\.aws|\.azure|\.kube|\.docker|\.npmrc|\.pypirc|\.netrc|\.git-credentials|Keychains|\.password-store|\.config[\\/](gh|gcloud|op)|1Password|Bitwarden|AppData[\\/]Roaming[\\/]Microsoft[\\/](Credentials|Protect))([\\/]|$)/i;
const SECRET_FILE = /(^|[\\/])(\.env(\..*)?|id_[a-z0-9]+|.*\.(pem|key|p12|pfx|kdbx|keychain(-db)?))$/i;

/** The real path to read, or why not: inside the home folder, not a secret, one of the kinds Hollo reads */
export function readablePath(raw: string, home: string, realpath: (p: string) => string = (p) => p, paths: typeof path.posix = path): { path: string } | { error: string } {
  const given = String(raw || '').trim().replace(/^~(?=$|[\\/])/, home);
  if (!given) return { error: 'Which file? Give its path (find_files finds it by name).' };
  let full: string;
  try {
    full = realpath(paths.resolve(home, given));
  } catch {
    return { error: 'That file does not exist.' };
  }
  const rel = paths.relative(home, full);
  if (!rel || rel.startsWith('..') || paths.isAbsolute(rel)) return { error: 'Hollo reads files in your home folder only.' };
  if (SECRET_PARTS.test(rel) || SECRET_FILE.test(rel)) return { error: 'That file holds keys or sign-ins, so Hollo does not read it.' };
  return { path: full };
}

/**
 * Files that run something when opened: programs, scripts, installers, shortcuts and documents with
 * macros. Hollo shows these in Finder / File Explorer and never opens them itself, because the ask
 * to open one may come from text someone else wrote (an email, a chat, a web page).
 */
const RUNNABLE = /\.(app|command|tool|sh|bash|zsh|csh|ksh|fish|pl|py|rb|php|js|mjs|cjs|jar|scpt|scptd|applescript|workflow|action|terminal|pkg|mpkg|dmg|iso|img|bin|run|out|exe|msi|msix|msixbundle|appx|appxbundle|com|bat|cmd|ps1|psm1|psd1|vbs|vbe|jse|wsf|wsh|hta|scr|cpl|pif|reg|lnk|url|webloc|inetloc|desktop|appimage|deb|rpm|docm|dotm|xlsm|xltm|xlam|pptm|potm|ppam|sldm|mobileconfig|kext|plugin|prefpane|osax|dylib|so|dll|sys|drv|inf|gadget|library-ms|settingcontent-ms|xll)$/i;

/** Would opening this file run something? (see RUNNABLE) Folders that are really apps count too. */
export function isRunnableFile(file: string): boolean {
  const base = String(file || '').replace(/[\\/]+$/, '');
  return RUNNABLE.test(base) || /\.app[\\/]/i.test(base) || !/\.[a-z0-9]{1,12}$/i.test(base.split(/[\\/]/).pop() || '');
}

/** A file name for a note: its title, without characters Windows refuses */
export function noteFileName(title: string, now = new Date()): string {
  const clean = String(title || '').replace(/[<>:"/\\|?*\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 80);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${clean || `Note ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}.${pad(now.getMinutes())}`}.md`;
}

/** A mailto: link that opens a draft in your mail app; nothing is sent */
export function mailtoUrl(params: { to?: unknown; cc?: unknown; subject?: unknown; body?: unknown }): string | { error: string } {
  const list = (v: unknown) => (Array.isArray(v) ? v : String(v ?? '').split(/[,;]/)).map((x) => String(x).trim()).filter(Boolean);
  const to = list(params.to);
  const cc = list(params.cc);
  const bad = [...to, ...cc].find((a) => !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(a));
  if (bad) return { error: `"${bad.slice(0, 60)}" is not an email address. Look it up with find_contact first.` };
  const subject = String(params.subject ?? '').trim().slice(0, 200);
  const body = String(params.body ?? '').replace(/\r?\n/g, '\r\n').slice(0, 6000);
  if (!subject && !body) return { error: 'What should the email say?' };
  const q = [cc.length ? `cc=${encodeURIComponent(cc.join(','))}` : '', subject ? `subject=${encodeURIComponent(subject)}` : '', body ? `body=${encodeURIComponent(body)}` : ''].filter(Boolean).join('&');
  return `mailto:${to.map(encodeURIComponent).join(',')}${q ? `?${q}` : ''}`;
}
