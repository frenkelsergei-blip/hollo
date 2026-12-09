import React, { useCallback, useEffect, useState } from 'react';
import { AppWindow, FileBox, FolderOpen, HardDrive, Loader2, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import type { AppInfo, BigFile, CareReport, CleanupItem } from '../../../electron/engine/computerCare';
import { Page } from '../ui';
import '../../styles/usage.css';
import '../../styles/care.css';

/**
 * More → This Mac / This PC: disk space, what takes it, what can be cleaned, installed apps.
 * Each system sees only its own words and tools (the engine decides; this screen only shows them).
 * Every delete asks "Sure?" on the button itself, then goes to the Trash / Recycle Bin.
 */

export const bytesText = (n: number) =>
  n >= 1e12 ? `${(n / 1e12).toFixed(1)} TB` : n >= 1e9 ? `${(n / 1e9).toFixed(n >= 1e10 ? 0 : 1)} GB` : n >= 1e6 ? `${Math.round(n / 1e6)} MB` : `${Math.max(0, Math.round(n / 1e3))} KB`;
const dayText = (t?: number) => (t ? new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const ago = (t?: number) => {
  if (!t) return 'never opened';
  const d = Math.floor((Date.now() - t) / 86400000);
  return d < 1 ? 'today' : d < 2 ? 'yesterday' : d < 60 ? `${d} days ago` : d < 730 ? `${Math.round(d / 30)} months ago` : `${Math.round(d / 365)} years ago`;
};

type Result = { ok: boolean; summary?: string } | null;
const care = (op: string, arg?: unknown) => (window.hollo?.care ? window.hollo.care(op, arg) : Promise.resolve(null));

/** A delete button that asks first: one click shows "Sure?", the second does it */
const SureButton: React.FC<{ label: string; sure: string; onYes: () => Promise<void>; danger?: boolean; disabled?: boolean }> = ({ label, sure, onYes, danger, disabled }) => {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!asking) return;
    const t = window.setTimeout(() => setAsking(false), 5000);
    return () => window.clearTimeout(t);
  }, [asking]);
  return (
    <button type="button" className="usg-btn care-btn" data-asking={asking ? '' : undefined} data-danger={danger ? '' : undefined} disabled={disabled || busy}
      onClick={async () => {
        if (!asking) return setAsking(true);
        setBusy(true);
        setAsking(false);
        try { await onYes(); } finally { setBusy(false); }
      }}>
      {busy ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} {asking ? sure : label}
    </button>
  );
};

type Tab = 'space' | 'apps' | 'big';
/** On the phone you can look, but cleaning is done on the computer itself */
const onPhone = () => Boolean((window as unknown as { __ORION_REMOTE__?: boolean }).__ORION_REMOTE__);

export const ComputerView: React.FC = () => {
  const [report, setReport] = useState<CareReport | null>(null);
  const [apps, setApps] = useState<AppInfo[] | null>(null);
  const [big, setBig] = useState<BigFile[] | null>(null);
  const [tab, setTab] = useState<Tab>('space');
  const [loading, setLoading] = useState(false);
  const [note, setNote] = useState('');
  const [appSort, setAppSort] = useState<'size' | 'unused'>('size');

  const load = useCallback(async (fresh = false) => {
    setLoading(true);
    try {
      setReport((await care('report', fresh)) as CareReport | null);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (tab === 'apps' && !apps) void care('apps').then((r) => setApps(Array.isArray(r) ? (r as AppInfo[]) : []));
    if (tab === 'big' && !big) void care('bigFiles', 500).then((r) => setBig(Array.isArray(r) ? (r as BigFile[]) : []));
  }, [tab, apps, big]);

  const isMac = report?.platform === 'mac';
  const isWin = report?.platform === 'windows';
  const trashName = isWin ? 'Recycle Bin' : 'Trash';
  const name = isMac ? 'This Mac' : isWin ? 'This PC' : 'This computer';

  const after = async (r: Result) => {
    setNote(r?.summary || '');
    await load(true);
  };

  const canClean = !onPhone();
  const disk = report?.disk;
  const usedPct = disk ? Math.round((disk.used / disk.total) * 100) : 0;
  const cleanable = (report?.cleanup || []).filter((c) => c.id !== 'trash').reduce((s, c) => s + c.bytes, 0);
  const folderMax = Math.max(1, ...(report?.folders || []).map((f) => f.bytes));
  const sortedApps = apps ? [...apps].sort((a, b) => (appSort === 'size' ? b.bytes - a.bytes : (a.lastUsed ?? 0) - (b.lastUsed ?? 0))) : null;

  return (
    <Page wide>
      <div className="usg care">
        <header className="usg-head">
          <div>
            <span className="usg-kicker">Computer care</span>
            <h2>{name}</h2>
            <p className="usg-muted">How full the disk is, what takes the space, and what you can clear. Nothing is deleted until you say so; cleaned files go to the {trashName} first.{canClean ? '' : ' Cleaning is done on the computer itself.'}</p>
          </div>
          <button type="button" className="usg-btn usg-btn--ghost" disabled={loading} onClick={() => void load(true)}>
            {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Check again
          </button>
        </header>

        {!report ? (
          <p className="usg-muted"><Loader2 size={14} className="animate-spin inline" /> Looking at your disk…</p>
        ) : (
          <>
            <section className="care-disk">
              <div className="care-disk__nums">
                <span className="care-disk__free"><HardDrive size={18} /> {disk ? bytesText(disk.free) : '–'} free</span>
                <span className="usg-muted">{disk ? `of ${bytesText(disk.total)} · ${usedPct}% used` : 'Disk size unknown'}</span>
              </div>
              {disk && (
                <div className="care-meter" role="img" aria-label={`${usedPct}% used`}>
                  <i style={{ width: `${usedPct}%` }} data-tone={usedPct >= 90 ? 'full' : usedPct >= 75 ? 'warn' : undefined} />
                </div>
              )}
              {cleanable > 0 && <p className="care-hint"><Sparkles size={14} /> About {bytesText(cleanable)} can be cleared below.</p>}
            </section>

            {note && <p className="usg-note" dir="auto">{note}</p>}

            <div className="usg-seg" role="tablist" aria-label="Computer care">
              {([['space', 'Space'], ['apps', 'Apps'], ['big', 'Big files']] as Array<[Tab, string]>).map(([id, label]) => (
                <button key={id} type="button" role="tab" aria-selected={tab === id} data-on={tab === id ? '' : undefined} onClick={() => setTab(id)}>{label}</button>
              ))}
            </div>

            {tab === 'space' && (
              <div className="usg-two">
                <section className="usg-card">
                  <div className="usg-card__head"><h3>Clean up</h3><span className="usg-muted">{trashName === 'Trash' ? 'Goes to the Trash first' : 'Goes to the Recycle Bin first'}</span></div>
                  <ul className="care-list">
                    {report.cleanup.map((c: CleanupItem) => (
                      <li key={c.id} className="care-row">
                        <div className="care-row__text">
                          <strong>{c.label}</strong>
                          <span className="usg-muted">{c.detail}</span>
                        </div>
                        <span className="care-row__size">{c.bytes ? bytesText(c.bytes) : 'Empty'}</span>
                        {c.bytes > 0 && canClean && (
                          <SureButton danger={c.how === 'empty'} label={c.how === 'empty' ? 'Empty' : 'Clean'} sure={c.how === 'empty' ? 'Delete for good?' : `Move ${c.count}?`}
                            onYes={async () => after((await care('clean', c.id)) as Result)} />
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
                <section className="usg-card">
                  <div className="usg-card__head"><h3>What takes the space</h3><span className="usg-muted">Your home folder</span></div>
                  <ul className="care-list">
                    {report.folders.slice(0, 10).map((f) => (
                      <li key={f.path} className="care-bar">
                        <button type="button" className="care-bar__name" onClick={() => void care('reveal', f.path)} title="Show in folder">
                          <FolderOpen size={14} /> {f.name}
                        </button>
                        <div className="care-bar__track"><i style={{ width: `${Math.max(2, (f.bytes / folderMax) * 100)}%` }} /></div>
                        <span className="care-row__size">{bytesText(f.bytes)}{f.partial ? '+' : ''}</span>
                      </li>
                    ))}
                    {!report.folders.length && <li className="usg-muted">Couldn’t measure the folders.</li>}
                  </ul>
                </section>
              </div>
            )}

            {tab === 'apps' && (
              <section className="usg-card">
                <div className="usg-card__head">
                  <h3>Installed apps</h3>
                  {isMac && (
                    <div className="usg-seg care-seg-sm">
                      <button type="button" data-on={appSort === 'size' ? '' : undefined} onClick={() => setAppSort('size')}>Biggest</button>
                      <button type="button" data-on={appSort === 'unused' ? '' : undefined} onClick={() => setAppSort('unused')}>Least used</button>
                    </div>
                  )}
                  {isWin && <button type="button" className="usg-btn usg-btn--ghost" onClick={() => void care('open_apps_settings')}><AppWindow size={14} /> Uninstall in Settings</button>}
                </div>
                {!sortedApps ? (
                  <p className="usg-muted"><Loader2 size={14} className="animate-spin inline" /> Reading your apps…</p>
                ) : (
                  <ul className="care-list">
                    {sortedApps.slice(0, 80).map((a) => (
                      <li key={`${a.name}-${a.path || ''}`} className="care-row">
                        <div className="care-row__text">
                          <strong dir="auto">{a.name}</strong>
                          <span className="usg-muted">
                            {isMac ? `Opened ${ago(a.lastUsed)}` : [a.publisher, a.installed ? `installed ${dayText(a.installed)}` : ''].filter(Boolean).join(' · ')}
                          </span>
                        </div>
                        <span className="care-row__size">{a.bytes ? bytesText(a.bytes) : ''}</span>
                        {isMac && a.path && canClean && (
                          <SureButton label="Remove" sure="To the Trash?" onYes={async () => {
                            const r = (await care('remove_app', a.path)) as Result;
                            setNote(r?.summary || '');
                            if (r?.ok) setApps((list) => (list || []).filter((x) => x.path !== a.path));
                          }} />
                        )}
                      </li>
                    ))}
                    {!sortedApps.length && <li className="usg-muted">No apps found.</li>}
                  </ul>
                )}
              </section>
            )}

            {tab === 'big' && (
              <section className="usg-card">
                <div className="usg-card__head"><h3>Big files</h3><span className="usg-muted">Over 500 MB in your home folder</span></div>
                {!big ? (
                  <p className="usg-muted"><Loader2 size={14} className="animate-spin inline" /> Searching…</p>
                ) : (
                  <ul className="care-list">
                    {big.map((f) => (
                      <li key={f.path} className="care-row">
                        <div className="care-row__text">
                          <button type="button" className="care-bar__name" onClick={() => void care('reveal', f.path)} title="Show in folder"><FileBox size={14} /> <span dir="auto">{f.name}</span></button>
                          <span className="usg-muted" dir="auto">{f.folder} · {dayText(f.modified)}</span>
                        </div>
                        <span className="care-row__size">{bytesText(f.bytes)}</span>
                        {canClean && <SureButton label={`To ${trashName}`} sure="Sure?" onYes={async () => {
                          const r = (await care('trash_file', f.path)) as Result;
                          setNote(r?.summary || '');
                          if (r?.ok) setBig((list) => (list || []).filter((x) => x.path !== f.path));
                        }} />}
                      </li>
                    ))}
                    {!big.length && <li className="usg-muted">No files over 500 MB.</li>}
                  </ul>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </Page>
  );
};
