/**
 * What Hollo did: every action that changed something (wrote, sent, deleted), from chat, the phone,
 * a routine or a plugin's screen. One line each, kept on this computer for 30 days (at most 500),
 * so "what did you do today?" has an answer and a wrong step can be found. Reads are not kept.
 * Pure, so it is tested; connectors/registry.ts records, the Usage screen and chat read it.
 */
import type { ActionLogEntry } from '../types';

export const ACTION_LOG_MAX = 500;
export const ACTION_LOG_DAYS = 30;

/** Actions too small to list ("pause the music", "copy this") */
const NOT_LOGGED = new Set(['mac_system.media', 'mac_system.clipboard_write', 'mac_system.set_volume', 'mac_system.open_url', 'mac_system.open_app', 'mac_system.play_music']);

export function shouldLog(connector: string, action: string, permission: string): boolean {
  return permission !== 'read' && !NOT_LOGGED.has(`${connector}.${action}`);
}

export function addLogEntry(list: ActionLogEntry[] | undefined, e: Omit<ActionLogEntry, 'id'>, now = e.at): ActionLogEntry[] {
  const entry: ActionLogEntry = { id: `act-${e.at.toString(36)}-${Math.random().toString(36).slice(2, 6)}`, ...e, summary: String(e.summary || '').replace(/\s+/g, ' ').trim().slice(0, 240) };
  return [...pruneLog(list, now), entry].slice(-ACTION_LOG_MAX);
}

export function pruneLog(list: ActionLogEntry[] | undefined, now: number): ActionLogEntry[] {
  const since = now - ACTION_LOG_DAYS * 86_400_000;
  return (list || []).filter((e) => e.at >= since);
}

/** The entries between two times, newest first; `query` keeps those whose words match */
export function logBetween(list: ActionLogEntry[] | undefined, from: number, to: number, query = ''): ActionLogEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return (list || [])
    .filter((e) => e.at >= from && e.at < to)
    .filter((e) => !words.length || words.every((w) => `${e.summary} ${e.connector} ${e.action}`.toLowerCase().includes(w)))
    .sort((a, b) => b.at - a.at);
}

/** For the model: one line each, local time */
export function logText(entries: ActionLogEntry[], he: boolean): string {
  if (!entries.length) return he ? 'לא עשיתי שום פעולה בזמן הזה.' : 'I did nothing in that time.';
  const pad = (n: number) => String(n).padStart(2, '0');
  return entries
    .slice(0, 60)
    .map((e) => {
      const d = new Date(e.at);
      return `- ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())} ${e.ok ? '' : '(failed) '}${e.summary || `${e.connector} · ${e.action}`}`;
    })
    .join('\n');
}
