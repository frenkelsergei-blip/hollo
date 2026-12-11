/**
 * Settings → Updates: this version, new versions from GitHub, and going back to the one before.
 * The work is done in the main process (electron/appUpdater.ts); this screen only shows its status.
 */
import React, { useEffect, useState } from 'react';
import { Download, History, RefreshCw, RotateCcw } from 'lucide-react';
import pkg from '../../../package.json';
import type { AppUpdateStatus } from '../../types/hollo';
import { Button } from '../ui';
import { Chip, Note, Panel, Row, Rows, Segmented, Toggle } from './SettingsKit';

const IS_MAC = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform || navigator.userAgent);
const ON_PHONE = typeof window !== 'undefined' && Boolean((window as unknown as { __ORION_REMOTE__?: boolean }).__ORION_REMOTE__);

function when(iso?: string): string {
  if (!iso) return 'not yet';
  const d = new Date(iso);
  const mins = Math.round((Date.now() - d.getTime()) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  return d.toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
}

function headline(s: AppUpdateStatus): { text: string; tone: 'sage' | 'sand' | 'rose' | 'plain' } {
  switch (s.phase) {
    case 'checking':
      return { text: 'Checking…', tone: 'plain' };
    case 'up-to-date':
      return { text: 'Up to date', tone: 'sage' };
    case 'available':
      return { text: s.downgrade ? `Version ${s.version} found` : `Version ${s.version} is out`, tone: 'sand' };
    case 'downloading':
      return { text: `Downloading ${s.version || ''} ${s.percent ? `${s.percent}%` : ''}`.trim(), tone: 'plain' };
    case 'ready':
      return { text: s.downgrade ? `Version ${s.version} is ready to go back to` : `Version ${s.version} is ready`, tone: 'sand' };
    case 'error':
      return { text: 'Could not update', tone: 'rose' };
    default:
      return { text: 'Not checked yet', tone: 'plain' };
  }
}

export const UpdateSettings: React.FC = () => {
  // On paired phones, window.hollo is a Proxy that returns a function for every property — verify .status is a real function
  const rawApi = !ON_PHONE ? window.hollo?.updates : undefined;
  const api = rawApi && typeof rawApi.status === 'function' && typeof rawApi.onStatus === 'function' ? rawApi : null;
  const [s, setS] = useState<AppUpdateStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmBack, setConfirmBack] = useState(false);

  useEffect(() => {
    if (!api) return;
    let alive = true;
    void api.status().then((st) => { if (alive && st) setS(st); }).catch(() => undefined);
    const unsub = api.onStatus((st) => { if (alive && st) setS(st); });
    return () => { alive = false; unsub?.(); };
  }, [api]);

  if (!api) {
    return (
      <div className="st-stack">
        <Panel
          title={`Hollo ${pkg.version}`}
          aside={<Chip tone="sage" dot>Connected</Chip>}
          description="You are viewing Hollo from another device. Updates are installed on the computer Hollo runs on."
        />
      </div>
    );
  }
  if (!s) return null;

  const run = async (fn: () => Promise<AppUpdateStatus>) => {
    setBusy(true);
    try {
      setS(await fn());
    } finally {
      setBusy(false);
    }
  };
  const head = headline(s);
  const assisted = s.mode === 'assisted';
  const fromSource = s.mode === 'source';

  return (
    <div className="st-stack">
      <Panel
        title={`Hollo ${s.current}`}
        aside={<Chip tone={head.tone} dot>{head.text}</Chip>}
        description={
          fromSource
            ? 'This copy runs from the source code. Update it with git pull, then npm install and npm run build.'
            : `New versions come from Hollo's releases on GitHub. Last checked: ${when(s.checkedAt)}.`
        }
      >
        <Rows>
          {s.phase === 'error' && s.error && (
            <Note tone="rose">{s.error}</Note>
          )}
          {(s.phase === 'available' || s.phase === 'downloading' || s.phase === 'ready') && s.notes && (
            <Row title={s.downgrade ? `About ${s.version}` : `What's new in ${s.version}`} below={<p className="s2-desc" style={{ whiteSpace: 'pre-line' }}>{s.notes}</p>} />
          )}
          {s.phase === 'downloading' && (
            <div className="upd-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={s.percent || 0}>
              <span style={{ width: `${s.percent || 0}%` }} />
            </div>
          )}
          <Row
            icon={<RefreshCw size={16} />}
            title={s.phase === 'ready' ? (assisted ? 'Install it' : 'Restart to finish') : 'Check for a new version'}
            hint={
              s.phase === 'ready'
                ? assisted
                  ? 'The installer is in Downloads. Hollo opens it: drag Hollo to Applications and replace the old one. Your settings stay.'
                  : 'Installs when you quit Hollo, or now with Restart. Your settings are backed up first.'
                : s.phase === 'available'
                  ? 'Downloads in the background; you choose when to install.'
                  : undefined
            }
          >
            {s.phase === 'ready' ? (
              <Button size="sm" variant="primary" disabled={busy} onClick={() => void run(api.install)}>
                {assisted ? 'Open the installer' : 'Restart now'}
              </Button>
            ) : s.phase === 'available' ? (
              <Button size="sm" variant="primary" icon={<Download size={14} />} disabled={busy} onClick={() => void run(api.download)}>
                Download
              </Button>
            ) : (
              <Button size="sm" variant="soft" disabled={busy || fromSource || s.phase === 'checking' || s.phase === 'downloading'} onClick={() => void run(api.check)}>
                Check now
              </Button>
            )}
          </Row>
        </Rows>
      </Panel>

      {!fromSource && (
        <Panel title="How Hollo updates">
          <Rows>
            <Row
              title="Get updates on its own"
              hint={assisted ? 'Checks every few hours and downloads the new installer for you to open.' : 'Checks every few hours, downloads in the background and installs when you quit.'}
            >
              <Toggle checked={s.prefs.auto} label="Get updates on its own" onChange={(auto) => void run(() => api.setPrefs({ auto }))} />
            </Row>
            <Row title="Versions" hint="Beta gets new features first, and sometimes rough edges.">
              <Segmented
                label="Update channel"
                value={s.prefs.channel}
                options={[{ id: 'stable', label: 'Stable' }, { id: 'beta', label: 'Beta' }]}
                onChange={(channel) => void run(() => api.setPrefs({ channel }))}
              />
            </Row>
            {assisted && IS_MAC && (
              <Note>
                This Mac copy of Hollo is not signed by Apple, so macOS won&apos;t let it replace itself. Hollo downloads each
                update, checks it, and opens the installer for you. If macOS blocks the new version when you open it, go to
                System Settings → Privacy &amp; Security and press Open Anyway.
              </Note>
            )}
          </Rows>
        </Panel>
      )}

      {!fromSource && (
        <Panel title="Go back" description="If something stopped working after an update, return to the version before. Hollo also offers this by itself if a new version fails to start twice.">
          <Rows>
            <Row
              icon={<RotateCcw size={16} />}
              title={s.previous ? `Go back to ${s.previous}` : 'No earlier version found'}
              hint={s.previous ? 'Installs that version again and puts back your settings from when you used it, if this computer has them.' : 'Shown once GitHub has a release before this one.'}
            >
              {s.previous && !confirmBack && (
                <Button size="sm" variant="ghost" disabled={busy || s.phase === 'downloading'} onClick={() => setConfirmBack(true)}>
                  Go back
                </Button>
              )}
              {s.previous && confirmBack && (
                <>
                  <Button size="sm" variant="ghost" onClick={() => setConfirmBack(false)}>
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={busy}
                    onClick={() => {
                      setConfirmBack(false);
                      void run(api.rollback);
                    }}
                  >
                    Go back to {s.previous}
                  </Button>
                </>
              )}
            </Row>
            <Row icon={<History size={16} />} title="Backups of your settings" hint={`${s.backups} kept. One is made before every update and every going back; the newest 5 are kept.`}>
              <Button size="sm" variant="ghost" onClick={() => void api.openBackups()}>
                Show
              </Button>
            </Row>
          </Rows>
        </Panel>
      )}
    </div>
  );
};
