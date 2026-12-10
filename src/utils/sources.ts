/**
 * What the Connections page says about each source (Mail, Calendar, Contacts, Notes & reminders,
 * Files): which ways in work on this computer, which one is used, and the "via …" line on its tile.
 * Pure, so scripts/test-connections.cjs can check it. The rules themselves live in
 * electron/engine/capabilities.ts (SOURCES), which also refuses everything a source doesn't allow.
 */
import { SOURCES, sourceOn, type CapabilitySettings, type SourceDef, type SourceMethod } from '../../electron/engine/capabilities';

export interface SourceContext {
  /** process.platform of the computer Hollo runs on ('darwin', 'win32', 'linux') */
  platform?: string;
  /** Connector id → whether it is on and what its last check said */
  connectors: Record<string, { enabled: boolean; status?: string; statusDetail?: string } | undefined>;
}

const osOf = (platform?: string): 'mac' | 'win' | 'other' => (!platform || platform === 'darwin' ? 'mac' : platform === 'win32' ? 'win' : 'other');

/** The ways in this computer can offer at all (Apple Mail only on a Mac, the Outlook app only on Windows) */
export function methodsHere(source: SourceDef, platform?: string): SourceMethod[] {
  const os = osOf(platform);
  return source.methods.filter((m) => !m.os || m.os === os);
}

/** Is this way in set up, so it could read right now? */
export function methodReady(method: SourceMethod, ctx: SourceContext): boolean {
  if (method.os) return method.os === osOf(ctx.platform);
  if (method.id === 'home_folder') return true;
  const c = ctx.connectors[method.connector];
  if (!c?.enabled || !(c.status === 'online' || c.status === 'configured')) return false;
  // Google Calendar iCal-only link does not provide Gmail access (Gmail requires OAuth)
  if (method.connector === 'google_workspace' && method.actions.includes('google_workspace.search_gmail') && c.statusDetail && /iCal/i.test(c.statusDetail)) {
    return false;
  }
  return true;
}

export function readyMethods(source: SourceDef, ctx: SourceContext): SourceMethod[] {
  return methodsHere(source, ctx.platform).filter((m) => methodReady(m, ctx));
}

/** The way in Hollo uses: the one you chose, otherwise every one that is ready */
export function methodsInUse(source: SourceDef, settings: CapabilitySettings | undefined, ctx: SourceContext): SourceMethod[] {
  if (!sourceOn(settings, source.id)) return [];
  const chosen = settings?.sources?.[source.id]?.method;
  const ready = readyMethods(source, ctx);
  if (chosen) return ready.filter((m) => m.id === chosen);
  return ready;
}

export type SourceStatus = 'on' | 'off' | 'needs_setup';

/** Truthful: "on" only when Hollo can and may read it now */
export function sourceStatus(source: SourceDef, settings: CapabilitySettings | undefined, ctx: SourceContext): SourceStatus {
  if (!sourceOn(settings, source.id)) return 'off';
  return methodsInUse(source, settings, ctx).length ? 'on' : 'needs_setup';
}

/** "via Apple Mail · Gmail" for the tile */
export function viaLine(source: SourceDef, settings: CapabilitySettings | undefined, ctx: SourceContext): string {
  const status = sourceStatus(source, settings, ctx);
  if (status === 'off') return 'Turned off';
  if (status === 'needs_setup') {
    const chosen = settings?.sources?.[source.id]?.method;
    const way = chosen && source.methods.find((m) => m.id === chosen);
    return way ? `${way.short} isn’t set up yet` : 'Not set up yet';
  }
  return `via ${methodsInUse(source, settings, ctx).map((m) => m.short).join(' · ')}`;
}

/** Sources this computer can offer at all (Contacts has no way in on Linux, for example) */
export function sourcesHere(platform?: string): SourceDef[] {
  return SOURCES.filter((s) => methodsHere(s, platform).length > 0);
}
