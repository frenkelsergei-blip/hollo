/**
 * One way for everything Hollo announces on its own (reminders, timers, routines, the morning brief,
 * watches, helpers, plugins) to reach you: a notification on this computer, a notice on the phone (and
 * in the open window, which may speak it), and a Telegram message when you are away.
 *
 * planDelivery is pure: it holds the rules, so they are the same everywhere and can be tested. main.ts
 * gives deliver() the parts that touch the app.
 *
 * The rules:
 * - Something you asked for at a time (a reminder, a timer) always comes, in quiet hours too, with sound
 *   and on Telegram: you set it, so it should never be swallowed.
 * - The morning brief comes in quiet hours too (it is what you asked to hear when you wake up), but stays
 *   on this computer and the phone.
 * - Everything else is filed quietly during quiet hours (it is in the chat or its screen when you look).
 *   A watch or a helper's finding still goes to Telegram then, as before, so a price drop at night is
 *   not lost.
 * - Text read from your private chats never goes to Telegram: callers pass telegram: null for it.
 * - Mail that needs you (the smart inbox) is like a plugin's notice: quiet in quiet hours, never Telegram.
 * - Do not disturb (engine/dnd.ts), while it is on: only reminders, timers and urgent things come through.
 *   Everything else is held (nothing on this computer, the phone or Telegram) for one summary at the end.
 */
import { inQuietHours } from './quietHours';
import { passesDnd } from './dnd';

export type DeliveryKind = 'reminder' | 'timer' | 'brief' | 'routine' | 'watch' | 'helper' | 'plugin' | 'inbox';

export interface Delivery {
  kind: DeliveryKind;
  /** Notification title ("Reminder", a routine's name…) */
  title: string;
  body: string;
  /** Who it is from: "Hollo" or "Hollo · Zip" */
  from?: string;
  /** What Telegram gets: the body when left out, nothing when null */
  telegram?: string | null;
  /** The screen a click opens */
  open?: string;
  /** Extra fields for the phone / window notice (e.g. a routine's id) */
  notice?: Record<string, unknown>;
  /** Can't wait: comes through do not disturb (a security alert, mail from someone who always matters) */
  urgent?: boolean;
}

export interface DeliveryPlan {
  /** A notification on this computer */
  desktop: boolean;
  /** With sound */
  sound: boolean;
  /** A notice on the phone and in the window */
  phone: boolean;
  telegram: boolean;
  /** Held by do not disturb, for the summary at its end */
  held?: true;
}

export function planDelivery(kind: DeliveryKind, opts: { quiet: boolean; hasTelegramText: boolean }): DeliveryPlan {
  const tg = opts.hasTelegramText;
  switch (kind) {
    case 'reminder':
    case 'timer':
      return { desktop: true, sound: true, phone: true, telegram: tg };
    case 'brief':
      return { desktop: true, sound: false, phone: true, telegram: false };
    case 'watch':
    case 'helper':
      return { desktop: !opts.quiet, sound: false, phone: !opts.quiet, telegram: tg };
    case 'routine':
      return { desktop: !opts.quiet, sound: false, phone: !opts.quiet, telegram: tg && !opts.quiet };
    case 'plugin':
    case 'inbox':
    default:
      return { desktop: !opts.quiet, sound: false, phone: !opts.quiet, telegram: false };
  }
}

export interface DeliveryDeps {
  quietHours: () => { from?: string; to?: string } | undefined;
  desktop: (d: Delivery, sound: boolean) => void;
  phone: (d: Delivery) => void;
  telegram: (text: string) => Promise<unknown>;
  now?: () => Date;
  /** Do not disturb is on now */
  dnd?: () => boolean;
  /** Keeps what do not disturb held */
  hold?: (d: Delivery) => void;
}

let deps: DeliveryDeps | null = null;

export function setDelivery(d: DeliveryDeps | null): void {
  deps = d;
}

/** Announces one thing by the rules above. Returns what it did (for tests and logs). */
export function deliver(d: Delivery, using: DeliveryDeps | null = deps): DeliveryPlan | null {
  if (!using) return null;
  const q = using.quietHours();
  const quiet = Boolean(q?.from && q?.to && inQuietHours(q.from, q.to, using.now?.() ?? new Date()));
  const telegramText = d.telegram === null ? '' : (d.telegram ?? d.body);
  if (using.dnd?.() && !passesDnd(d.kind, d.urgent)) {
    try { using.hold?.(d); } catch (err) { console.warn(`[Hollo deliver] ${d.kind} hold:`, err); }
    return { desktop: false, sound: false, phone: false, telegram: false, held: true };
  }
  const plan = planDelivery(d.kind, { quiet, hasTelegramText: Boolean(telegramText.trim()) });
  if (plan.phone) {
    try { using.phone(d); } catch (err) { console.warn(`[Hollo deliver] ${d.kind} notice:`, err); }
  }
  if (plan.desktop) {
    try { using.desktop(d, plan.sound); } catch (err) { console.warn(`[Hollo deliver] ${d.kind} notification:`, err); }
  }
  if (plan.telegram) {
    void using.telegram(telegramText).catch((err) => console.warn(`[Hollo deliver] ${d.kind} telegram:`, err));
  }
  return plan;
}
