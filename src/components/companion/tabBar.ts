/**
 * How many items the panel's tab bar shows, More included. No React here, so a plain test can check it
 * (scripts/test-tab-bar.cjs).
 *
 * The phone shows 5 by default (Today, Discover, Routines, one plugin screen, More) and the computer 7
 * (the three fixed tabs, three plugin screens, More). Settings → Navigation can lower either one, down
 * to 2 (Today and More); it can't go above what fits nicely, so these defaults are also the maximums.
 */
export const BAR_MAX = { phone: 5, desktop: 7 } as const;
export const BAR_MIN = 2;

export type BarCounts = { phone?: number; desktop?: number };

/** The number of items in the bar, More included, for this device: your choice within 2..max. */
export const barItems = (counts: BarCounts | undefined, phone: boolean) => {
  const max = phone ? BAR_MAX.phone : BAR_MAX.desktop;
  const want = phone ? counts?.phone : counts?.desktop;
  if (typeof want !== 'number' || !Number.isFinite(want)) return max;
  return Math.max(BAR_MIN, Math.min(max, Math.round(want)));
};

/**
 * Splits the bar between the fixed tabs and the pinned plugin screens. `fixed` is how many fixed tabs are
 * showing (after the ones you hid), `pins` how many plugin screens are pinned or offered. More always
 * takes the last place. Fixed tabs come first; pins get what is left, and the rest go to the top of More.
 */
export const splitBar = (items: number, fixed: number, pins: number) => {
  const tabs = Math.max(1, items - 1);
  const fixedShown = Math.min(fixed, tabs);
  const pinsShown = Math.max(0, Math.min(pins, tabs - fixedShown));
  return { fixedShown, pinsShown };
};
