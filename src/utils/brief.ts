import { DailyBrief, HolloAppState } from '../types/hollo';
import { isEvening } from '../../electron/engine/evening';

/**
 * One brief a day. Every "brief" button (Home, the dashboard banner, quick actions) plays the same
 * daily brief that electron/engine/morning.ts writes once, instead of each sending its own prompt
 * to a model and getting a different answer.
 */

export function localDay(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Today's brief if it has been written (local date: the UTC date is yesterday's after midnight here). */
export function todaysBrief(brief?: DailyBrief | null): DailyBrief | undefined {
  return brief && brief.date === localDay() && brief.text ? brief : undefined;
}

/** Evening (summary on, from its time until midnight): the brief buttons play the evening summary instead. */
export function isEveningNow(state?: HolloAppState | null, now = new Date()): boolean {
  if (!state || state.profile?.eveningSummaryOn === false) return false;
  return isEvening(state.profile, now);
}

/** A quick-action prompt that means "my brief" plays the daily brief instead of asking a model. */
export function isBriefRequest(text: string): boolean {
  return /^@brief$|\bmorning brief(ing)?\b|\bmy brief(ing)?\b|תדריך/i.test(text.trim());
}

type Player = () => Promise<boolean>;
let player: Player | null = null;

/** The main window registers how the brief is played (its voice, its "heard today" bookkeeping). */
export function setBriefPlayer(p: Player | null): void {
  player = p;
}

/** Plays today's brief (in the evening: the evening summary), writing it first if needed. Resolves false if there was nothing to play. */
export function playTodayBrief(): Promise<boolean> {
  return player ? player() : Promise.resolve(false);
}
