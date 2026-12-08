/**
 * Updating Hollo itself: the rules, kept apart from Electron so they are tested
 * (scripts/test-app-update.cjs). The wiring that downloads and installs is electron/appUpdater.ts.
 *
 * - New versions come from the GitHub Releases of the public repo (UPDATE_REPO).
 * - Before an update is installed, Hollo copies its settings to a backup folder; going back to the
 *   version before restores that copy, so a rollback never leaves settings the old version can't read.
 * - If a new version fails to start twice in a row, Hollo offers to go back on its own.
 */

export const UPDATE_REPO = { owner: 'frenkelsergei-blip', repo: 'hollo' } as const;

export type UpdateChannel = 'stable' | 'beta';

/** How this copy of Hollo can update itself */
export type UpdateMode =
  /** Downloads in the background and installs when you quit (Windows, a signed Mac app, Linux AppImage) */
  | 'auto'
  /** Downloads the new installer and opens it for you (a Mac app that is not signed: macOS won't let
   *  an unsigned app replace itself) */
  | 'assisted'
  /** Started from source (npm run dev / app:mac): update with git instead */
  | 'source';

export interface UpdatePrefs {
  /** Check and download on its own (default on) */
  auto: boolean;
  channel: UpdateChannel;
  /** The version you went back from: offered, but never downloaded on its own again */
  skip?: string;
}

export const DEFAULT_UPDATE_PREFS: UpdatePrefs = { auto: true, channel: 'stable' };

export function cleanPrefs(raw: unknown): UpdatePrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<UpdatePrefs>;
  return {
    auto: typeof r.auto === 'boolean' ? r.auto : DEFAULT_UPDATE_PREFS.auto,
    channel: r.channel === 'beta' ? 'beta' : 'stable',
    ...(typeof r.skip === 'string' && isVersion(r.skip) ? { skip: r.skip } : {}),
  };
}

/** Download a version found by a check on its own? Not when updates are manual, or you went back from it. */
export function shouldAutoDownload(prefs: UpdatePrefs, mode: UpdateMode, version: string): boolean {
  if (mode === 'source' || !prefs.auto) return false;
  return !prefs.skip || compareVersions(version, prefs.skip) !== 0;
}

export function updateMode(opts: { packaged: boolean; platform: string; macSigned: boolean }): UpdateMode {
  if (!opts.packaged) return 'source';
  if (opts.platform === 'darwin' && !opts.macSigned) return 'assisted';
  return 'auto';
}

// ---------- Versions ----------

interface Parsed { nums: [number, number, number]; pre: string }

function parse(v: string): Parsed | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/.exec(String(v).trim());
  if (!m) return null;
  return { nums: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] || '' };
}

export function isVersion(v: string): boolean {
  return parse(v) !== null;
}

/** Semver order: -1, 0 or 1. A pre-release (1.2.0-beta.1) comes before its release (1.2.0). */
export function compareVersions(a: string, b: string): number {
  const pa = parse(a);
  const pb = parse(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) {
    if (pa.nums[i] !== pb.nums[i]) return pa.nums[i] < pb.nums[i] ? -1 : 1;
  }
  if (pa.pre === pb.pre) return 0;
  if (!pa.pre) return 1;
  if (!pb.pre) return -1;
  const xa = pa.pre.split('.');
  const xb = pb.pre.split('.');
  for (let i = 0; i < Math.max(xa.length, xb.length); i++) {
    if (xa[i] === undefined) return -1;
    if (xb[i] === undefined) return 1;
    const na = /^\d+$/.test(xa[i]) ? Number(xa[i]) : NaN;
    const nb = /^\d+$/.test(xb[i]) ? Number(xb[i]) : NaN;
    if (!Number.isNaN(na) && !Number.isNaN(nb)) {
      if (na !== nb) return na < nb ? -1 : 1;
    } else if (xa[i] !== xb[i]) {
      return xa[i] < xb[i] ? -1 : 1;
    }
  }
  return 0;
}

export function isPrerelease(v: string): boolean {
  return Boolean(parse(v)?.pre);
}

export interface ReleaseSummary {
  version: string;
  prerelease: boolean;
  draft?: boolean;
  publishedAt?: string;
  notes?: string;
  url?: string;
}

/** GitHub's /releases answer → the published releases, newest first */
export function releasesFromGitHub(raw: unknown): ReleaseSummary[] {
  if (!Array.isArray(raw)) return [];
  const out: ReleaseSummary[] = [];
  for (const r of raw as Array<Record<string, unknown>>) {
    const tag = typeof r?.tag_name === 'string' ? r.tag_name : '';
    const version = tag.replace(/^v/, '');
    if (!isVersion(version) || r.draft === true) continue;
    out.push({
      version,
      prerelease: r.prerelease === true || isPrerelease(version),
      publishedAt: typeof r.published_at === 'string' ? r.published_at : undefined,
      notes: typeof r.body === 'string' ? r.body.slice(0, 4000) : undefined,
      url: typeof r.html_url === 'string' ? r.html_url : undefined,
    });
  }
  return out.sort((a, b) => compareVersions(b.version, a.version));
}

/**
 * The version "Go back" installs: the newest published release older than this one. Beta releases
 * only count when you are on the beta channel.
 */
export function previousRelease(current: string, releases: ReleaseSummary[], channel: UpdateChannel): ReleaseSummary | null {
  return releases
    .filter((r) => compareVersions(r.version, current) < 0)
    .filter((r) => channel === 'beta' || !r.prerelease)
    .sort((a, b) => compareVersions(b.version, a.version))[0] || null;
}

/** Where a release's update files live. Used to point the updater at one exact version. */
export function releaseDownloadBase(version: string): string {
  return `https://github.com/${UPDATE_REPO.owner}/${UPDATE_REPO.repo}/releases/download/v${version.replace(/^v/, '')}`;
}

/** The installer to open on a Mac that can't update itself: the DMG built for this processor. */
export function pickMacInstaller(files: Array<{ url: string; sha512?: string }>, arch: string): { url: string; sha512?: string } | null {
  const dmgs = files.filter((f) => /\.dmg$/i.test(f.url));
  if (dmgs.length === 0) return null;
  const arm = dmgs.find((f) => /arm64/i.test(f.url));
  const intel = dmgs.find((f) => !/arm64/i.test(f.url));
  const universal = dmgs.find((f) => /universal/i.test(f.url));
  if (universal) return universal;
  return (arch === 'arm64' ? arm || intel : intel || arm) || null;
}

// ---------- Backups ----------

export interface BackupInfo {
  /** Folder name: <version>__<ISO time with : replaced> */
  id: string;
  /** The version that was running when the backup was taken */
  version: string;
  takenAt: string;
  /** Why: before updating to X, or before going back to X */
  reason: string;
}

export function backupId(version: string, at: Date): string {
  return `${version}__${at.toISOString().replace(/[:.]/g, '-')}`;
}

/** Keep the newest `keep` backups; returns the ids to delete */
export function backupsToPrune(backups: BackupInfo[], keep = 5): string[] {
  return [...backups]
    .sort((a, b) => (a.takenAt < b.takenAt ? 1 : -1))
    .slice(keep)
    .map((b) => b.id);
}

/** The backup to restore after going back to `version`: the newest one taken while it was running */
export function backupForVersion(backups: BackupInfo[], version: string): BackupInfo | null {
  return [...backups]
    .filter((b) => b.version === version)
    .sort((a, b) => (a.takenAt < b.takenAt ? 1 : -1))[0] || null;
}

// ---------- Start-up guard ----------

/**
 * Written at every start and cleared once the window has loaded and stayed up a little while.
 * Two failed starts of the same version right after an update = offer to go back.
 */
export interface LaunchGuard {
  version: string;
  /** Starts of this version that did not reach "healthy" */
  failedStarts: number;
  /** The version that ran before this one, when this one came from an update */
  previousVersion?: string;
}

export function onLaunch(guard: LaunchGuard | null, version: string): LaunchGuard {
  if (!guard || guard.version !== version) {
    return { version, failedStarts: 1, previousVersion: guard && guard.version !== version ? guard.version : guard?.previousVersion };
  }
  return { ...guard, failedStarts: guard.failedStarts + 1 };
}

export function onHealthy(guard: LaunchGuard): LaunchGuard {
  return { ...guard, failedStarts: 0 };
}

/** Offer the rollback when this start is the third try in a row of a version that came from an update */
export function shouldOfferRollback(guard: LaunchGuard): boolean {
  return Boolean(guard.previousVersion) && compareVersions(guard.previousVersion || '', guard.version) !== 0 && guard.failedStarts >= 3;
}

// ---------- Status shown in Settings ----------

export type UpdatePhase =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'error';

export interface UpdateStatus {
  mode: UpdateMode;
  current: string;
  phase: UpdatePhase;
  prefs: UpdatePrefs;
  /** The version on offer (or being installed when going back) */
  version?: string;
  /** What's new, from the release notes */
  notes?: string;
  /** 0-100 while downloading */
  percent?: number;
  /** The release "Go back" would install */
  previous?: string;
  /** True when the version on offer is older (going back) */
  downgrade?: boolean;
  checkedAt?: string;
  error?: string;
  backups: number;
}

/** Release notes from GitHub as short plain text for the Settings card */
export function shortNotes(notes: string | undefined, max = 600): string | undefined {
  if (!notes) return undefined;
  const text = notes
    .replace(/<[^>]+>/g, '')
    .replace(/\r/g, '')
    .replace(/^#+\s*/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!text) return undefined;
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}
