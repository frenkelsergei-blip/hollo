import type { HolloAppState } from '../types/hollo';

/**
 * One set of quick actions: the dashboard's "Quick actions" card and the chips under Home's ask
 * bar both read this list (edit it on the card), instead of each having its own.
 */
export const DEFAULT_QUICK = [
  'Plan my week | Help me plan my week based on my schedule and tasks.',
  "What's on today | What's on my schedule today, and what should I focus on?",
  'Morning brief | @brief',
  'Computer health | Give me a quick health check of my computer.',
].join('\n');

export interface QuickAction {
  label: string;
  prompt: string;
}

export function parseQuickActions(text: string | undefined): QuickAction[] {
  return (text || DEFAULT_QUICK)
    .split('\n')
    .map((line) => line.split('|').map((x) => x.trim()))
    .filter((p) => p[0])
    .map(([label, prompt]) => ({ label, prompt: prompt || label }));
}

/** The user's quick actions: from their dashboard card if they edited it, else the defaults. */
export function quickActionsOf(state: Pick<HolloAppState, 'home'>): QuickAction[] {
  const card = state.home?.widgets?.find((w) => w.type === 'quick_actions');
  return parseQuickActions(card?.config?.actions);
}
