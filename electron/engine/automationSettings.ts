import type { AutomationRule, AutomationSettings } from '../types';
import { MIN_LLM_INTERVAL_MINUTES, minIntervalMinutes, validAutomationSchedule } from './automationSchedule';
import { parseXProfile } from './xTrackingIntent';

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
  const handle = settings.xHandle?.trim();
  const xHandle = handle ? parseXProfile(handle.startsWith('@') || handle.includes('/') ? handle : `@${handle}`) : undefined;
  if (settings.xHandle !== undefined && !xHandle) throw new Error('Enter the @handle or profile link for X.');
  // Each run of a regular rule is a model call: at most one every 5 minutes (an X check reads a
  // page and asks no model)
  if (settings.trigger === 'schedule' && schedule && !xHandle && minIntervalMinutes(schedule) < MIN_LLM_INTERVAL_MINUTES) {
    throw new Error(`A rule that asks a model can run at most every ${MIN_LLM_INTERVAL_MINUTES} minutes.`);
  }
  // "When something happens" isn't implemented: only rules that already have it may keep it
  if (settings.trigger === 'event' && existing?.trigger !== 'event') throw new Error('Choose a supported trigger.');
  const preferredModelId = settings.preferredModelId === undefined ? existing?.preferredModelId : settings.preferredModelId.trim() || undefined;
  const helperId = settings.helperId === undefined ? existing?.helperId : settings.helperId.trim() || undefined;
  if (existing?.xProfile && !xHandle) throw new Error('Enter an X profile for this rule.');
  const promptTemplate = xHandle ? `https://x.com/${xHandle}` : settings.promptTemplate?.trim();
  if (!promptTemplate) throw new Error('Describe what this rule should do.');
  const now = Date.now();
  if (settings.startsAt !== undefined && (!Number.isFinite(settings.startsAt) || settings.startsAt <= 0)) {
    throw new Error('Choose a valid start date and time.');
  }
  const changedTarget = xHandle !== existing?.xProfile?.handle;
  const startsAt = settings.trigger === 'schedule'
    ? settings.startsAt ?? (schedule === existing?.schedule ? existing?.startsAt : undefined) ?? now
    : undefined;
  return {
    name, description, promptTemplate,
    enabled: Boolean(settings.enabled),
    trigger: settings.trigger,
    schedule: settings.trigger === 'schedule' ? schedule : undefined,
    startsAt,
    connectorIds: xHandle ? ['feeds'] : [...new Set(settings.connectorIds)],
    preferredModelId,
    helperId: xHandle ? undefined : helperId,
    runs: changedTarget ? undefined : existing?.runs,
    lastRunAt: changedTarget ? undefined : existing?.lastRunAt,
    lastResult: changedTarget ? undefined : existing?.lastResult,
    lastError: changedTarget ? undefined : existing?.lastError,
    xProfile: xHandle ? (changedTarget ? { handle: xHandle, since: now, hebrew: existing?.xProfile?.hebrew ?? /[א-ת]/.test(description) }
      : existing?.xProfile) : undefined,
  };
}
