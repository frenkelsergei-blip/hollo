/**
 * How many items the panel's tab bar shows, More included. No React here, so a plain test can check it
 * (scripts/test-tab-bar.cjs).
 *
 * The phone shows 5 by default (Today, Discover, Routines, one plugin screen, More) and the computer 7
 * (the three fixed tabs, three plugin screens, More). Settings → Features can lower either one, down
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

/**
 * The plugin screens offered in the bar: the ones you pinned first, then (with autofill) the screens it
 * offers on its own: the plugins' default tabs, then the next screens, three in all. A screen you pin
 * never pushes an offered one out: it moves to the top of More instead (the bar shows as many as fit).
 * Pinning Chat files once dropped Projects from both the bar and More.
 */
export const offeredScreens = <T extends { view: string; defaultTab?: boolean }>(screens: T[], pinned: string[] | undefined, hidden: string[], limit: number, autofill = true): T[] => {
  const shown = screens.filter((x) => !hidden.includes(x.view));
  const chosen = pinned ? pinned.map((v) => shown.find((x) => x.view === v)).filter((x): x is T => Boolean(x)) : [];
  if (!autofill) return chosen.slice(0, limit);
  const offered = [...shown.filter((x) => x.defaultTab), ...shown.filter((x) => !x.defaultTab)].slice(0, Math.min(limit, 3));
  return [...chosen, ...offered.filter((x) => !chosen.includes(x))].slice(0, Math.max(chosen.length, limit));
};
