/**
 * "This computer" settings page — a calm health view of the Mac Hollo runs on: identity, CPU / memory /
 * storage / battery, network, busiest apps, local AI servers, permissions and Hollo's own data.
 * Polls `window.hollo.macInfo()` every 10 s while mounted.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Battery,
  BatteryCharging,
  Bell,
  BellOff,
  Command,
  Cpu,
  Database,
  FolderOpen,
  Globe,
  HardDrive,
  Laptop,
  Loader2,
  MemoryStick,
  Mic,
  MicOff,
  PanelTop,
  Play,
  RefreshCw,
  Server,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { MacInfo, HolloAppState } from '../../types/hollo';
import { Button } from '../ui';
import { Chip, ChipTone, IC, ICs, Panel, Row, Rows } from './SettingsKit';
import { useAssistantName } from '../../utils/assistantName';
import { MOD_KEY, SHIFT_KEY, onMacHost } from '../../utils/platform';

const REFRESH_MS = 10_000;

// ---------- helpers ----------

function fmtUptime(hours: number): string {
  if (!Number.isFinite(hours) || hours < 0) return '—';
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} min`;
  if (hours < 48) {
    const h = Math.floor(hours);
    const m = Math.round((hours - h) * 60);
    return m ? `${h}h ${m}m` : `${h}h`;
  }
  const d = Math.floor(hours / 24);
  const h = Math.round(hours - d * 24);
  return h ? `${d}d ${h}h` : `${d}d`;
}

function fmtMb(mb: number): string {
  if (!Number.isFinite(mb)) return '—';
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  if (mb >= 10) return `${Math.round(mb)} MB`;
  return `${mb.toFixed(1)} MB`;
}

function fmtGb(gb: number): string {
  if (!Number.isFinite(gb)) return '—';
  if (gb >= 1000) return `${(gb / 1000).toFixed(2)} TB`;
  return `${gb >= 100 ? Math.round(gb) : gb.toFixed(1)} GB`;
}

function clampPct(v: number): number {
  return Math.max(0, Math.min(100, Number.isFinite(v) ? v : 0));
}

type Level = 'ok' | 'warn' | 'bad';
function level(pct: number, warnAt = 75, badAt = 90): Level {
  if (pct >= badAt) return 'bad';
  if (pct >= warnAt) return 'warn';
  return 'ok';
}
const LEVEL_CHIP: Record<Level, { tone: ChipTone; label: string }> = {
  ok: { tone: 'sage', label: 'Normal' },
  warn: { tone: 'sand', label: 'Busy' },
  bad: { tone: 'rose', label: 'High' },
};

function micTone(status: string): { tone: ChipTone; label: string; ok: boolean } {
  switch (status) {
    case 'granted':
      return { tone: 'sage', label: 'Allowed', ok: true };
    case 'denied':
      return { tone: 'rose', label: 'Denied', ok: false };
    case 'restricted':
      return { tone: 'rose', label: 'Restricted', ok: false };
    case 'not-determined':
      return { tone: 'sand', label: 'Not asked yet', ok: false };
    default:
      return { tone: 'sand', label: status ? status.replace(/-/g, ' ') : 'Unknown', ok: false };
  }
}

// ---------- small building blocks ----------

const Bar: React.FC<{ pct: number; lvl: Level }> = ({ pct, lvl }) => (
  <span className="s2-bar" data-level={lvl} role="presentation">
    <i style={{ width: `${Math.max(2, clampPct(pct))}%` }} />
  </span>
);

/** A health row: label + detail, a thin bar, the percentage and a sage/sand/rose chip. */
const Meter: React.FC<{ icon: React.ReactNode; title: string; hint: React.ReactNode; pct: number; lvl: Level; chip?: { tone: ChipTone; label: string } }> = ({
  icon,
  title,
  hint,
  pct,
  lvl,
  chip,
}) => {
  const c = chip || LEVEL_CHIP[lvl];
  return (
    <Row wide icon={icon} tone={c.tone === 'sage' ? 'plain' : c.tone} title={title} hint={hint}>
      <span className="s2-meter">
        <Bar pct={pct} lvl={lvl} />
        <span className="s2-pct">{Math.round(clampPct(pct))}%</span>
      </span>
      <Chip tone={c.tone}>{c.label}</Chip>
    </Row>
  );
};

const Skel: React.FC<{ h?: number; w?: number | string }> = ({ h = 14, w = '100%' }) => <div className="s2-skel" style={{ height: h, width: w }} />;

const SkelRows: React.FC<{ n: number }> = ({ n }) => (
  <Rows>
    {Array.from({ length: n }, (_, i) => (
      <div key={i} className="s2-row-wrap">
        <div className="s2-row">
          <div className="s2-skel" style={{ width: 38, height: 38, borderRadius: 11 }} />
          <div className="s2-copy" style={{ gap: 6 }}>
            <Skel w="40%" />
            <Skel h={10} w="65%" />
          </div>
        </div>
      </div>
    ))}
  </Rows>
);

const ModelList: React.FC<{ names: string[]; max?: number }> = ({ names, max = 10 }) => (
  <span className="s2-models">
    {names.slice(0, max).map((m) => (
      <code key={m} className="s2-mono" dir="ltr" title={m}>
        {m}
      </code>
    ))}
    {names.length > max && <span className="s2-muted self-center">+{names.length - max} more</span>}
  </span>
);

// ---------- page ----------

export const DeviceSettings: React.FC<{ state: HolloAppState }> = ({ state }) => {
  const name = useAssistantName();
  const [info, setInfo] = useState<MacInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const inFlight = useRef(false);
  const mounted = useRef(true);

  const load = useCallback(async () => {
    if (inFlight.current || !window.hollo?.macInfo) return;
    inFlight.current = true;
    setLoading(true);
    try {
      const res = await window.hollo.macInfo();
      if (!mounted.current) return;
      setInfo(res);
      setError(null);
      setUpdatedAt(Date.now());
    } catch (err) {
      if (mounted.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      inFlight.current = false;
      if (mounted.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void load();
    const poll = setInterval(() => void load(), REFRESH_MS);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      mounted.current = false;
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [load]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  const act = async (key: string, fn: () => Promise<string | void>, refresh = false) => {
    setBusy(key);
    try {
      const msg = await fn();
      if (msg) setNotice({ ok: true, text: msg });
      if (refresh) await load();
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
    }
  };

  const ago = updatedAt ? Math.max(0, Math.round((now - updatedAt) / 1000)) : null;
  const first = !info;

  const live = error ? 'Offline' : ago === null ? 'Connecting…' : ago < 3 ? 'Live · just now' : `Live · ${ago}s ago`;

  return (
    <div className="s2-stack">
      {/* ---------- Identity ---------- */}
      <Panel
        title={first ? 'This computer' : info.hostname || 'This computer'}
        aside={
          <>
            <Chip tone={error ? 'sand' : 'sage'} dot>
              {live}
            </Chip>
            <Button size="sm" variant="ghost" onClick={() => void load()} disabled={loading} icon={<RefreshCw {...ICs} className={`w-[15px] h-[15px] ${loading ? 'animate-spin' : ''}`} />}>
              Refresh
            </Button>
          </>
        }
        description={first ? 'Reading this computer…' : [info.model, info.chip].filter(Boolean).join(' · ') || undefined}
      >
        <div className="s2-facts">
          {[
            { label: 'Chip', value: info?.chip },
            { label: onMacHost(state) ? 'macOS' : 'System', value: info?.macos },
            { label: 'Uptime', value: info ? fmtUptime(info.uptimeHours) : undefined },
            { label: 'Cores', value: info ? `${info.cpu.cores} cores` : undefined },
          ].map((s) => (
            <div key={s.label}>
              <div className="s2-eyebrow">{s.label}</div>
              {s.value === undefined ? <div style={{ marginTop: 8 }}><Skel w={90} /></div> : <strong title={s.value || ''}>{s.value || '—'}</strong>}
            </div>
          ))}
        </div>
      </Panel>

      {error && !info && (
        <Panel>
          <Rows>
            <Row icon={<Laptop {...IC} />} tone="sand" title="Couldn’t read this computer’s status" hint={error}>
              <Button size="sm" variant="ghost" onClick={() => void load()}>
                Try again
              </Button>
            </Row>
          </Rows>
        </Panel>
      )}

      {/* ---------- Health ---------- */}
      <Panel title="Health">
        {first ? (
          <SkelRows n={3} />
        ) : (
          <Rows>
            <Meter
              icon={<Cpu {...IC} />}
              title="CPU"
              hint={
                info.cpu.load?.length ? (
                  <span title="Load average: 1, 5 and 15 minutes">
                    {info.cpu.cores} cores · load {info.cpu.load.slice(0, 3).map((l) => l.toFixed(2)).join(' · ')}
                  </span>
                ) : (
                  `${info.cpu.cores} cores`
                )
              }
              pct={info.cpu.percent}
              lvl={level(info.cpu.percent, 70, 90)}
            />
            <Meter
              icon={<MemoryStick {...IC} />}
              title="Memory"
              hint={`${fmtGb(info.memory.usedGb)} of ${fmtGb(info.memory.totalGb)} in use`}
              pct={info.memory.percent}
              lvl={level(info.memory.percent, 80, 92)}
            />
            <Meter
              icon={<HardDrive {...IC} />}
              title="Storage"
              hint={`${fmtGb(info.storage.freeGb)} free of ${fmtGb(info.storage.totalGb)}`}
              pct={info.storage.percent}
              lvl={level(info.storage.percent, 80, 92)}
            />
            {info.battery && (
              <Meter
                icon={info.battery.charging ? <BatteryCharging {...IC} /> : <Battery {...IC} />}
                title="Battery"
                hint={
                  info.battery.timeRemaining
                    ? `${info.battery.timeRemaining} ${info.battery.charging ? 'to full' : 'remaining'}`
                    : info.battery.charging
                      ? 'Plugged in'
                      : `On ${info.battery.source || 'battery'}`
                }
                pct={info.battery.percent}
                lvl={info.battery.charging ? 'ok' : info.battery.percent <= 15 ? 'bad' : info.battery.percent <= 30 ? 'warn' : 'ok'}
                chip={
                  info.battery.charging
                    ? { tone: 'sage', label: 'Charging' }
                    : info.battery.percent <= 15
                      ? { tone: 'rose', label: 'Low' }
                      : info.battery.percent <= 30
                        ? { tone: 'sand', label: 'Getting low' }
                        : { tone: 'sage', label: 'Good' }
                }
              />
            )}
          </Rows>
        )}
      </Panel>

      {/* ---------- Network + busiest apps ---------- */}
      <div className="s2-two">
        <Panel title="Network" aside={info && <Chip tone={info.network.online ? 'sage' : 'sand'} dot>{info.network.online ? 'Online' : 'Offline'}</Chip>}>
          {first ? (
            <SkelRows n={3} />
          ) : (
            <Rows>
              <Row icon={info.network.wifi ? <Wifi {...IC} /> : <WifiOff {...IC} />} tone={info.network.wifi ? 'sage' : 'plain'} title={info.network.wifi || 'Not connected'} hint="Wi-Fi" />
              <Row icon={<Server {...IC} />} title="Local IP" hint="Your phone uses this address at home.">
                <code className="s2-mono" dir="ltr">
                  {info.network.localIp || '—'}
                </code>
              </Row>
              <Row icon={<Globe {...IC} />} title="Internet" hint="Needed for cloud models and web answers.">
                <Chip tone={info.network.online ? 'sage' : 'sand'}>{info.network.online ? 'Reachable' : 'Unreachable'}</Chip>
              </Row>
            </Rows>
          )}
        </Panel>

        <Panel title="Busiest apps" aside={info && <span className="s2-small s2-muted">CPU · memory</span>}>
          {first ? (
            <SkelRows n={4} />
          ) : info.topProcesses.length === 0 ? (
            <p className="s2-small s2-muted py-6 text-center">Nothing busy right now.</p>
          ) : (
            <div>
              {(() => {
                const procs = info.topProcesses.slice(0, 6);
                const maxCpu = Math.max(1, ...procs.map((p) => p.cpu));
                return procs.map((p, i) => (
                  <div key={`${p.name}-${i}`} className="s2-proc">
                    <span>{i + 1}</span>
                    <div className="min-w-0">
                      <div className="truncate font-semibold" title={p.name}>
                        {p.name}
                      </div>
                      <Bar pct={(p.cpu / maxCpu) * 100} lvl={level(p.cpu, 50, 85)} />
                    </div>
                    <span className="num font-semibold">{p.cpu.toFixed(1)}%</span>
                    <span className="num dim">{fmtMb(p.memMb)}</span>
                  </div>
                ));
              })()}
            </div>
          )}
        </Panel>
      </div>

      {/* ---------- Local AI ---------- */}
      <Panel title="Local AI" aside={<Chip tone="sage">Private</Chip>}>
        {first ? (
          <SkelRows n={2} />
        ) : (
          <Rows>
            <Row
              icon={<Server {...IC} />}
              tone={info.localAi.lmstudio.running ? 'sage' : 'plain'}
              title="LM Studio"
              hint={
                <>
                  {info.localAi.lmstudio.loaded.length} loaded · {info.localAi.lmstudio.available} available
                  {info.localAi.lmstudio.loaded.length > 0 ? (
                    <ModelList names={info.localAi.lmstudio.loaded} />
                  ) : (
                    <span className="block">{info.localAi.lmstudio.running ? `No model loaded — ${name} loads one on demand.` : `Start the server so ${name} can use local models.`}</span>
                  )}
                </>
              }
            >
              {!info.localAi.lmstudio.running && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy !== null}
                  icon={busy === 'lms' ? <Loader2 className="w-[15px] h-[15px] animate-spin" /> : <Play {...ICs} />}
                  onClick={() =>
                    act(
                      'lms',
                      async () => {
                        const res = await window.hollo!.startLmStudio();
                        if (!res.ok) throw new Error(res.detail || 'Could not start LM Studio');
                        return res.detail || 'LM Studio started';
                      },
                      true,
                    )
                  }
                >
                  {busy === 'lms' ? 'Starting…' : 'Start LM Studio'}
                </Button>
              )}
              <Chip tone={info.localAi.lmstudio.running ? 'sage' : 'sand'} dot={info.localAi.lmstudio.running}>
                {info.localAi.lmstudio.running ? 'Server on' : 'Server off'}
              </Chip>
            </Row>
            <Row
              icon={<Server {...IC} />}
              tone={info.localAi.ollama.running ? 'sage' : 'plain'}
              title="Ollama"
              hint={
                <>
                  {info.localAi.ollama.models.length} model{info.localAi.ollama.models.length === 1 ? '' : 's'} installed
                  {info.localAi.ollama.models.length > 0 ? (
                    <ModelList names={info.localAi.ollama.models} />
                  ) : (
                    <span className="block">{info.localAi.ollama.running ? 'No models pulled yet.' : 'Optional — run “ollama serve” to use it.'}</span>
                  )}
                </>
              }
            >
              <Chip tone={info.localAi.ollama.running ? 'sage' : 'plain'} dot={info.localAi.ollama.running}>
                {info.localAi.ollama.running ? 'Running' : 'Not running'}
              </Chip>
            </Row>
          </Rows>
        )}
      </Panel>

      {/* ---------- Permissions + Hollo data ---------- */}
      <div className="s2-two">
        <Panel title="Permissions">
          {first ? (
            <SkelRows n={2} />
          ) : (
            <Rows>
              {(() => {
                const mic = micTone(info.permissions.microphone);
                return (
                  <Row icon={mic.ok ? <Mic {...IC} /> : <MicOff {...IC} />} tone={mic.ok ? 'sage' : 'sand'} title="Microphone" hint={`Needed to talk to ${name} by voice.`}>
                    {!mic.ok && (
                      <Button size="sm" variant="ghost" onClick={() => act('mic', async () => void (await window.hollo!.openMicSettings()))}>
                        Open settings
                      </Button>
                    )}
                    <Chip tone={mic.tone}>{mic.label}</Chip>
                  </Row>
                );
              })()}
              <Row
                icon={info.permissions.notifications ? <Bell {...IC} /> : <BellOff {...IC} />}
                tone={info.permissions.notifications ? 'sage' : 'sand'}
                title="Notifications"
                hint={info.permissions.notifications ? 'Reminders and alerts can pop up.' : 'Not available on this computer.'}
              >
                <Chip tone={info.permissions.notifications ? 'sage' : 'sand'}>{info.permissions.notifications ? 'Supported' : 'Not available'}</Chip>
              </Row>
            </Rows>
          )}
        </Panel>

        <Panel title="Hollo data" aside={<Chip tone="sage">On this computer</Chip>}>
          {first ? (
            <SkelRows n={3} />
          ) : (
            <Rows>
              <Row
                icon={<Database {...IC} />}
                title={`Data · ${fmtMb(info.orion.dataMb)}`}
                hint={
                  info.orion.dataFolder ? (
                    <span className="font-mono truncate block" dir="ltr" title={info.orion.dataFolder}>
                      {info.orion.dataFolder.replace(/^\/Users\/[^/]+/, '~')}
                    </span>
                  ) : undefined
                }
              >
                <Button size="sm" variant="ghost" icon={<FolderOpen {...ICs} />} onClick={() => act('folder', async () => void (await window.hollo!.openFolder('data')))}>
                  Open
                </Button>
              </Row>
              <Row icon={<Activity {...IC} />} title={`Voice cache · ${fmtMb(info.orion.ttsCacheMb)}`} hint="Spoken replies saved so they play instantly.">
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy !== null || info.orion.ttsCacheMb <= 0}
                  icon={busy === 'cache' ? <Loader2 className="w-[15px] h-[15px] animate-spin" /> : <Trash2 {...ICs} />}
                  onClick={() =>
                    act(
                      'cache',
                      async () => {
                        const res = await window.hollo!.clearTtsCache();
                        return `Voice cache cleared — ${res.removed} file${res.removed === 1 ? '' : 's'} removed`;
                      },
                      true,
                    )
                  }
                >
                  Clear
                </Button>
              </Row>
              <Row
                icon={<Command {...IC} />}
                title="Quick widget"
                hint={
                  <span className="inline-flex gap-1 mt-0.5">
                    {[MOD_KEY, SHIFT_KEY, 'Space'].map((k) => (
                      <kbd key={k} className="s2-kbd">
                        {k}
                      </kbd>
                    ))}
                  </span>
                }
              >
                <Button size="sm" variant="ghost" icon={<PanelTop {...ICs} />} onClick={() => act('widget', async () => void (await window.hollo!.toggleWidget()))}>
                  Toggle widget
                </Button>
              </Row>
            </Rows>
          )}
        </Panel>
      </div>

      {notice && (
        <div className={`s2-toast ${notice.ok ? 's2-tone-sage' : 's2-tone-rose'}`} role="status">
          {notice.text}
        </div>
      )}
    </div>
  );
};
