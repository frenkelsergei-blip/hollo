import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { app, systemPreferences, Notification } from 'electron';
import { MacInfo } from '../types';
import { collectSystemTelemetry } from '../connectors/builtin/macSystem';
import { getStore } from '../store';
import { resolveCliBinary } from './providers';
import { isMac, isTailscaleIp, isWindows } from '../platform';

const run = promisify(execFile);

async function out(cmd: string, args: string[], timeout = 3000): Promise<string> {
  try {
    const { stdout } = await run(cmd, args, { timeout });
    return stdout.trim();
  } catch {
    return '';
  }
}

function dirSizeMb(dir: string, depth = 0): number {
  let total = 0;
  try {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (depth < 4) total += dirSizeMb(p, depth + 1) * 1024 * 1024;
      } else {
        try {
          total += fs.statSync(p).size;
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore
  }
  return depth === 0 ? Math.round((total / 1024 / 1024) * 10) / 10 : total / 1024 / 1024;
}

let staticCache: { model: string; chip: string; macos: string } | null = null;

/** A PowerShell one-liner's JSON output (Windows), or null */
async function powershellJson<T>(command: string, timeout = 5000): Promise<T | null> {
  const txt = await out('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `${command} | ConvertTo-Json -Compress`], timeout);
  try {
    return txt ? (JSON.parse(txt) as T) : null;
  } catch {
    return null;
  }
}

async function staticInfo() {
  if (staticCache) return staticCache;
  if (!isMac) {
    const sys = isWindows ? await powershellJson<{ Manufacturer?: string; Model?: string }>('Get-CimInstance Win32_ComputerSystem | Select-Object Manufacturer,Model') : null;
    const model = [sys?.Manufacturer, sys?.Model].filter(Boolean).join(' ').trim();
    staticCache = { model: model || os.hostname(), chip: os.cpus()[0]?.model?.trim() || os.arch(), macos: `${os.version()} ${os.release()}`.trim() };
    return staticCache;
  }
  const [model, chip, name, version] = await Promise.all([
    out('sysctl', ['-n', 'hw.model']),
    out('sysctl', ['-n', 'machdep.cpu.brand_string']),
    out('sw_vers', ['-productName']),
    out('sw_vers', ['-productVersion']),
  ]);
  staticCache = { model: model || 'Mac', chip: chip || os.cpus()[0]?.model || 'Apple silicon', macos: `${name || 'macOS'} ${version}`.trim() };
  return staticCache;
}

async function battery(): Promise<MacInfo['battery']> {
  if (isWindows) {
    const b = await powershellJson<{ EstimatedChargeRemaining?: number; BatteryStatus?: number } | Array<{ EstimatedChargeRemaining?: number; BatteryStatus?: number }>>('Get-CimInstance Win32_Battery | Select-Object EstimatedChargeRemaining,BatteryStatus');
    const one = Array.isArray(b) ? b[0] : b;
    if (!one || typeof one.EstimatedChargeRemaining !== 'number') return undefined; // desktops have no battery
    // BatteryStatus 2 = on AC power; 6–9 = charging
    const onAc = one.BatteryStatus === 2 || (one.BatteryStatus || 0) >= 6;
    return { percent: one.EstimatedChargeRemaining, charging: onAc, source: onAc ? 'Power adapter' : 'Battery' };
  }
  if (!isMac) return undefined;
  const txt = await out('pmset', ['-g', 'batt']);
  const pct = txt.match(/(\d+)%/);
  if (!pct) return undefined; // desktop Macs have no battery
  return {
    percent: parseInt(pct[1], 10),
    charging: /charging|charged|AC attached/i.test(txt) && !/discharging/i.test(txt),
    source: /AC Power/.test(txt) ? 'Power adapter' : 'Battery',
    timeRemaining: txt.match(/(\d+:\d+) remaining/)?.[1],
  };
}

async function network(): Promise<MacInfo['network']> {
  // Local IP from any active, non-internal IPv4 interface (Ethernet or Wi-Fi)
  const ifaces = os.networkInterfaces();
  const ip = Object.entries(ifaces)
    .filter(([name]) => !isMac || /^en\d/.test(name))
    .flatMap(([, list]) => list || [])
    .find((a) => a.family === 'IPv4' && !a.internal && !isTailscaleIp(a.address))?.address;
  // Wi-Fi name: whichever enX port is the Wi-Fi one (Windows: netsh)
  let wifi: string | undefined;
  if (isWindows) wifi = (await out('netsh', ['wlan', 'show', 'interfaces'], 2500)).match(/^\s*SSID\s*:\s*(.+)$/m)?.[1]?.trim() || undefined;
  for (const port of isMac ? ['en0', 'en1', 'en2'] : []) {
    const raw = await out('networksetup', ['-getairportnetwork', port], 2000);
    const m = raw.match(/Current Wi-Fi Network:\s*(.+)$/);
    if (m) {
      wifi = m[1].trim();
      break;
    }
  }
  let online = false;
  try {
    const res = await fetch('https://www.apple.com/library/test/success.html', { signal: AbortSignal.timeout(2500) });
    online = res.ok;
  } catch {
    online = false;
  }
  return { wifi, localIp: ip || undefined, online };
}

async function storage(): Promise<MacInfo['storage']> {
  let total = 0;
  let avail = 0;
  try {
    const st = await fs.promises.statfs(isMac ? '/System/Volumes/Data' : isWindows ? path.parse(os.homedir()).root : '/');
    total = (st.blocks * st.bsize) / 1024 ** 3;
    avail = (st.bavail * st.bsize) / 1024 ** 3;
  } catch {
    // unknown
  }
  const used = total - avail;
  return {
    totalGb: Math.round(total),
    usedGb: Math.round(used),
    freeGb: Math.round(avail),
    percent: total ? Math.round((used / total) * 100) : 0,
  };
}

async function topProcesses(): Promise<MacInfo['topProcesses']> {
  if (isWindows) {
    // Windows reports CPU time, not a percentage: list by memory
    const list = await powershellJson<Array<{ Name: string; WS: number }>>('Get-Process | Sort-Object WS -Descending | Select-Object -First 6 Name,WS');
    return (Array.isArray(list) ? list : []).map((p) => ({ name: p.Name, cpu: 0, memMb: Math.round(p.WS / 1024 / 1024) }));
  }
  const txt = await out('ps', ['-Aceo', 'pcpu,rss,comm', '-r']);
  return txt
    .split('\n')
    .slice(1, 7)
    .map((line) => {
      const m = line.trim().match(/^([\d.]+)\s+(\d+)\s+(.+)$/);
      return m ? { name: m[3], cpu: parseFloat(m[1]), memMb: Math.round(parseInt(m[2], 10) / 1024) } : null;
    })
    .filter((p): p is { name: string; cpu: number; memMb: number } => Boolean(p));
}

async function lmStudio(): Promise<MacInfo['localAi']['lmstudio']> {
  const lms = resolveCliBinary('lms');
  if (!lms) return { running: false, loaded: [], available: 0 };
  const [status, ps, ls] = await Promise.all([out(lms, ['status'], 4000), out(lms, ['ps'], 4000), out(lms, ['ls'], 4000)]);
  const loaded = ps
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !/^(identifier|no models|loaded models|─|-)/i.test(l))
    .map((l) => l.split(/\s{2,}/)[0])
    .filter(Boolean)
    .slice(0, 5);
  const available = ls.split('\n').filter((l) => /\bLocal\b/.test(l)).length;
  return { running: /Server:\s*ON/i.test(status), loaded, available };
}

export async function getMacInfo(): Promise<MacInfo> {
  const state = getStore().getState();
  const [st, tel, bat, net, disk, procs, lms] = await Promise.all([
    staticInfo(),
    collectSystemTelemetry(state.credentials.ollamaUrl),
    battery(),
    network(),
    storage(),
    topProcesses(),
    lmStudio(),
  ]);
  const userData = app.getPath('userData');
  return {
    model: st.model,
    chip: st.chip,
    macos: st.macos,
    hostname: os.hostname().replace(/\.local$/, ''),
    uptimeHours: Math.round((os.uptime() / 3600) * 10) / 10,
    battery: bat,
    network: net,
    storage: disk,
    memory: { totalGb: tel.ramTotalGb, usedGb: tel.ramUsedGb, percent: tel.ramPercent },
    cpu: { percent: tel.cpuPercent, cores: os.cpus().length, load: os.loadavg().map((n) => Math.round(n * 100) / 100) },
    topProcesses: procs,
    localAi: { lmstudio: lms, ollama: { running: tel.ollamaRunning, models: tel.ollamaModels } },
    permissions: {
      microphone: isMac || isWindows ? systemPreferences.getMediaAccessStatus('microphone') : 'granted',
      notifications: Notification.isSupported(),
    },
    orion: {
      dataMb: dirSizeMb(userData),
      ttsCacheMb: dirSizeMb(path.join(userData, 'tts-cache')),
      dataFolder: userData,
    },
  };
}
