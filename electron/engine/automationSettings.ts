import type { AutomationRule, AutomationSettings } from '../types';
import { MIN_LLM_INTERVAL_MINUTES, minIntervalMinutes, validAutomationSchedule } from './automationSchedule';
import { parseXProfile } from './xTrackingIntent';

/** Parses one or more X handles/profile links (array or comma/newline/space separated) into unique clean handles. */
export function parseXHandleList(input?: string | string[]): string[] {
  const tokens = Array.isArray(input)
    ? input.flatMap((s) => String(s || '').split(/[\n,\s]+/))
    : String(input || '').split(/[\n,\s]+/);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tokens) {
    const clean = raw.trim();
    if (!clean) continue;
    const parsed = parseXProfile(clean.startsWith('@') || clean.includes('/') ? clean : `@${clean}`);
    if (!parsed) continue;
    const key = parsed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(parsed);
  }
  return out;
}

/** Returns all X handles watched by a rule (supporting both legacy single-handle and multi-handle rules). */
export function xHandlesOf(xProfile?: AutomationRule['xProfile']): string[] {
  if (!xProfile) return [];
  const list = xProfile.handles?.length ? xProfile.handles : xProfile.handle ? [xProfile.handle] : [];
  return parseXHandleList(list);
}

export function applyAutomationSettings(settings: AutomationSettings, existing?: AutomationRule): Omit<AutomationRule, 'id'> {
  const name = settings.name?.trim();
  if (!name || name.length > 100) throw new Error('Enter a rule name of up to 100 characters.');
  const description = settings.description?.trim() || '';
  const schedule = settings.schedule?.trim().replace(/\s+/g, ' ');
  if (settings.trigger === 'schedule' && (!schedule || !validAutomationSchedule(schedule))) {
    throw new Error('Choose a schedule or enter a valid five-field cron expression.');
  }
  if (!['manual', 'event', 'schedule'].includes(settings.trigger) || (settings.trigger === 'event' && existing?.trigger !== 'event')) {
    throw new Error('Choose a supported trigger.');
  }
  const hasXInput = settings.xHandles !== undefined || settings.xHandle !== undefined;
  const xHandles = settings.xHandles !== undefined
    ? parseXHandleList(settings.xHandles)
    : settings.xHandle !== undefined
      ? parseXHandleList(settings.xHandle)
      : [];
  const xHandle = xHandles[0];
  if (hasXInput && !xHandle) throw new Error('Enter at least one @handle or profile link for X.');
  // Each run of a regular rule is a model call: at most one every 5 minutes (an X check reads a
  // page and asks no model)
  if (settings.trigger === 'schedule' && schedule && !xHandle && minIntervalMinutes(schedule) < MIN_LLM_INTERVAL_MINUTES) {
    throw new Error(`A rule that asks a model can run at most every ${MIN_LLM_INTERVAL_MINUTES} minutes.`);
  }
  if (settings.trigger === 'event' && existing?.trigger !== 'event') throw new Error('Choose a supported trigger.');
  const preferredModelId = settings.preferredModelId === undefined ? existing?.preferredModelId : settings.preferredModelId.trim() || undefined;
  const helperId = settings.helperId === undefined ? existing?.helperId : settings.helperId.trim() || undefined;
  if (existing?.xProfile && !xHandle) throw new Error('Enter at least one X profile for this rule.');
  const promptTemplate = xHandle
    ? xHandles.map((h) => `https://x.com/${h}`).join(', ')
    : settings.promptTemplate?.trim();
  if (!promptTemplate) throw new Error('Describe what this rule should do.');
  const now = Date.now();
  if (settings.startsAt !== undefined && (!Number.isFinite(settings.startsAt) || settings.startsAt <= 0)) {
    throw new Error('Choose a valid start date and time.');
  }
  const prevHandles = xHandlesOf(existing?.xProfile);
  const sameHandles =
    prevHandles.length === xHandles.length &&
    prevHandles.every((h, idx) => h.toLowerCase() === xHandles[idx]?.toLowerCase());
  const completelyNewTarget = !prevHandles.some((h) => xHandles.some((n) => n.toLowerCase() === h.toLowerCase()));
  const startsAt = settings.trigger === 'schedule'
    ? settings.startsAt ?? (schedule === existing?.schedule ? existing?.startsAt : undefined) ?? now
    : undefined;

  let nextXProfile: AutomationRule['xProfile'];
  if (xHandle) {
    if (sameHandles && existing?.xProfile) {
      nextXProfile = { ...existing.xProfile, handle: xHandle, handles: xHandles };
    } else {
      const keptIds: Record<string, string> = {};
      const prevMap = existing?.xProfile?.latestPostIds || {};
      for (const h of xHandles) {
        const k = h.toLowerCase();
        if (prevMap[k]) keptIds[k] = prevMap[k];
        else if (existing?.xProfile?.handle?.toLowerCase() === k && existing.xProfile.latestPostId) {
          keptIds[k] = existing.xProfile.latestPostId;
        }
      }
      nextXProfile = {
        handle: xHandle,
        handles: xHandles,
        since: existing?.xProfile?.since && !completelyNewTarget ? existing.xProfile.since : now,
        hebrew: existing?.xProfile?.hebrew ?? /[א-ת]/.test(`${name} ${description}`),
        latestPostId: keptIds[xHandle.toLowerCase()],
        latestPostIds: Object.keys(keptIds).length ? keptIds : undefined,
        items: !completelyNewTarget ? existing?.xProfile?.items : undefined,
      };
    }
  }

  return {
    name, description, promptTemplate,
    enabled: Boolean(settings.enabled),
    trigger: settings.trigger,
    schedule: settings.trigger === 'schedule' ? schedule : undefined,
    startsAt,
    connectorIds: xHandle ? ['feeds'] : [...new Set(settings.connectorIds)],
    preferredModelId,
    helperId: xHandle ? undefined : helperId,
    runs: completelyNewTarget && xHandle ? undefined : existing?.runs,
    lastRunAt: completelyNewTarget && xHandle ? undefined : existing?.lastRunAt,
    lastResult: completelyNewTarget && xHandle ? undefined : existing?.lastResult,
    lastError: completelyNewTarget && xHandle ? undefined : existing?.lastError,
    xProfile: nextXProfile,
  };
}
