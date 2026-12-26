/** Shared by the app's screens and engine/cardLabels.ts (no Node imports here, the screens use it too) */
import type { InboxItem } from '../types';

/** Only cards Hollo found by itself in a group get a verdict: not reply reminders, not picks from channels */
export function isLabelable(item: Pick<InboxItem, 'kind'>): boolean {
  return item.kind === 'group_event' || item.kind === 'group_note';
}
