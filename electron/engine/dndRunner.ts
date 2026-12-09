/**
 * Do not disturb, kept in state.dnd (engine/dnd.ts has the rules and the words). Ends on its own at
 * its time and hands main.ts what was held, for one summary notice.
 */
import { getStore } from '../store';
import { addHeld, dndActive, DndState, HeldItem } from './dnd';

let timer: NodeJS.Timeout | null = null;

export function isDndOn(now = Date.now()): boolean {
  return dndActive(getStore().getState().dnd, now);
}

/** On until `until` (a later call moves the end; what was held is kept) */
export function startDnd(until: number): DndState {
  getStore().updateState((d) => {
    const cur = dndActive(d.dnd) ? d.dnd : undefined;
    d.dnd = { until, startedAt: cur?.startedAt || Date.now(), held: cur?.held || [] };
  });
  return getStore().getState().dnd as DndState;
}

/** Off now. Returns what was held. */
export function endDnd(): HeldItem[] {
  const held = getStore().getState().dnd?.held || [];
  getStore().updateState((d) => {
    d.dnd = undefined;
  });
  return held;
}

export function holdItem(item: Omit<HeldItem, 'at'>): void {
  getStore().updateState((d) => {
    if (d.dnd) d.dnd.held = addHeld(d.dnd.held || [], { ...item, at: Date.now() });
  });
}

/** Checks every 30 s whether it ended; onEnd gets what was held */
export function startDndWatch(onEnd: (held: HeldItem[]) => void): void {
  if (timer) return;
  const tick = () => {
    const dnd = getStore().getState().dnd;
    if (dnd && !dndActive(dnd)) onEnd(endDnd());
  };
  timer = setInterval(tick, 30_000);
  setTimeout(tick, 5_000);
}

export function stopDndWatch(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
