/**
 * Your own verdicts on the cards Hollo finds in group messages, kept as training examples
 * for a personal model of your own (off by default: privacy.cardLabels).
 *
 * Only cards Hollo found by itself (an event or something to do from a group) count, and each
 * verdict says whether Hollo read the message right:
 * - `accept`: right, and you added it (reminder or calendar)
 * - `wrong`: Hollo was wrong, there is nothing to do in that message
 * - `not_needed`: Hollo read it right, you just don't need it (not Hollo's mistake)
 *
 * The examples stay on this computer, in Hollo's data folder (never in the source, never sent).
 */
import fs from 'fs';
import path from 'path';
import type { InboxItem } from '../types';
import { isLabelable } from './cardVerdict';

export { isLabelable };

export type CardLabel = 'accept' | 'wrong' | 'not_needed';

export interface CardLabelExample {
  v: 1;
  at: string;
  label: CardLabel;
  /** Did Hollo read the message right? (`not_needed` is still right) */
  modelCorrect: boolean;
  /** For accept: what you said yes to */
  action?: string;
  itemId: string;
  source: string;
  chatName: string;
  sender?: string;
  /** What Hollo read */
  input: { text: string; sentAt: number };
  /** What Hollo made of it */
  output: {
    kind: InboxItem['kind'];
    title: string;
    detail?: string;
    event?: InboxItem['event'];
    due?: string;
    bring?: string[];
  };
}


export function cardLabelExample(item: InboxItem, label: CardLabel, opts: { action?: string; now?: number } = {}): CardLabelExample {
  const ex: CardLabelExample = {
    v: 1,
    at: new Date(opts.now ?? Date.now()).toISOString(),
    label,
    modelCorrect: label !== 'wrong',
    itemId: item.id,
    source: item.source,
    chatName: item.chatName,
    input: { text: item.sourceText || item.detail || '', sentAt: item.at },
    output: { kind: item.kind, title: item.title },
  };
  if (label === 'accept' && opts.action) ex.action = opts.action;
  if (item.sender) ex.sender = item.sender;
  if (item.detail) ex.output.detail = item.detail;
  if (item.event) ex.output.event = item.event;
  if (item.due) ex.output.due = item.due;
  if (item.bring?.length) ex.output.bring = item.bring;
  return ex;
}

function sameCard(line: string, id: string): boolean {
  try {
    return JSON.parse(line).itemId === id;
  } catch {
    return false;
  }
}

export const CARD_LABELS_FILE = path.join('training', 'card-labels.jsonl');

/**
 * Adds one verdict to <dataDir>/training/card-labels.jsonl, only when you turned it on and only
 * for a card Hollo found by itself. Returns whether it was written. Never throws.
 */
export function recordCardLabel(
  dataDir: string,
  enabled: boolean | undefined,
  item: InboxItem,
  label: CardLabel,
  opts: { action?: string; now?: number } = {}
): boolean {
  if (!enabled || !isLabelable(item)) return false;
  try {
    const file = path.join(dataDir, CARD_LABELS_FILE);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const line = JSON.stringify(cardLabelExample(item, label, opts));
    // One example per card: a second tap (or a second button) replaces the first, it doesn't add another
    const kept = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.trim() && !sameCard(l, item.id)) : [];
    if (kept.length === 0 && !fs.existsSync(file)) fs.appendFileSync(file, line + '\n', { mode: 0o600 });
    else {
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, [...kept, line].join('\n') + '\n', { mode: 0o600 });
      fs.renameSync(tmp, file);
    }
    return true;
  } catch (error) {
    console.warn('[Hollo] Could not keep the card verdict:', error instanceof Error ? error.message : String(error));
    return false;
  }
}
