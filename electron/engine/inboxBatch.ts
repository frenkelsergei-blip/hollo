/**
 * Reading new messages in batches without losing any. Pure, so it can be tested on its own.
 *
 * The cursor only moves past what the model actually read: when a batch is full, the rest waits
 * for the next scan instead of being dropped.
 */
export interface Batched<T> {
  batch: T[];
  /** Where the next scan starts: the last message read, or `since` when nothing was */
  cursor: number;
  /** Messages are left for the next scan */
  more: boolean;
}

/**
 * Takes messages oldest first while they fit in `budget` characters (at least one, so a single
 * long message can't block the chat). `read` is everything that was read (also messages the scan
 * skips, like your own): when the whole batch fits, the cursor moves past all of it.
 */
export function fitBatch<T extends { at: number }>(wanted: T[], read: Array<{ at: number }>, since: number, size: (m: T) => number, budget: number, maxCount = Infinity): Batched<T> {
  const batch: T[] = [];
  let used = 0;
  for (const m of wanted) {
    const n = size(m) + 1;
    if (batch.length > 0 && (used + n > budget || batch.length >= maxCount)) break;
    batch.push(m);
    used += n;
  }
  const more = batch.length < wanted.length;
  const lastRead = read.length ? read[read.length - 1].at : since;
  return { batch, cursor: more ? batch[batch.length - 1].at : Math.max(since, lastRead), more };
}
