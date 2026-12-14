/**
 * Who Hollo may remind you to answer. Pure (no store), so the rule can be tested on its own.
 *
 * Reply reminders are opt-in per person: in each app the default is "only chosen", and with
 * nobody chosen there are no reminders in that app. "Everyone" is an explicit choice per app.
 */
export type ReplyApp = 'whatsapp' | 'telegram';
export type ReplyMode = 'everyone' | 'chosen';

export interface ReplyPrivacy {
  importantChats: string[];
  offChats?: string[];
  replyReminders?: Partial<Record<ReplyApp, ReplyMode>>;
}

export function replyModeFor(p: ReplyPrivacy, app: ReplyApp | undefined): ReplyMode {
  return p.replyReminders?.[app || 'whatsapp'] === 'everyone' ? 'everyone' : 'chosen';
}

/** May this one-to-one chat get a reply reminder? */
export function replyReminderAllowed(p: ReplyPrivacy, chat: { id: string; source?: ReplyApp }): boolean {
  if (p.offChats?.includes(chat.id)) return false;
  if (p.importantChats.includes(chat.id)) return true;
  return replyModeFor(p, chat.source) === 'everyone';
}

/** Drops reply reminders for chats you didn't choose (other items are kept as they are). */
export function pruneUnchosenNudges<T extends { kind: string; chatId?: string; source?: string }>(items: T[], p: ReplyPrivacy): T[] {
  return items.filter((i) => {
    if (i.kind !== 'reply_nudge' || !i.chatId) return true;
    const app = i.source === 'telegram' ? 'telegram' : 'whatsapp';
    return replyReminderAllowed(p, { id: i.chatId, source: app });
  });
}

/**
 * Everything waiting from a chat you don't follow (any more): reply reminders as above, and the dates,
 * requests and posts of groups and channels. What you already dealt with stays, it isn't shown.
 */
export function pruneUnchosen<T extends { kind: string; chatId?: string; source?: string; status?: string }>(items: T[], p: ReplyPrivacy & { watchedGroups?: string[]; pickChannels?: string[]; offChats?: string[] }): T[] {
  return pruneUnchosenNudges(items, p).filter((i) => {
    if (!i.chatId || i.status !== 'new' || (i.source && i.source !== 'whatsapp' && i.source !== 'telegram')) return true;
    if (i.kind === 'group_event' || i.kind === 'group_note') return Boolean(p.watchedGroups?.includes(i.chatId));
    return i.kind !== 'pick' || Boolean(p.pickChannels?.includes(i.chatId));
  });
}

/**
 * A link that opens this one chat in its app, when the id says who it is: a WhatsApp phone number
 * (`972501234567@s.whatsapp.net`) or a Telegram user (`tg:123456`). `web` gives a link that works
 * from a phone's browser too. Null: open the app instead.
 */
export function chatOpenUrl(chatId: string, source: ReplyApp | undefined, web = false): string | null {
  if ((source || 'whatsapp') === 'whatsapp') {
    const phone = chatId.match(/^(\d{6,15})@(s\.whatsapp\.net|c\.us)$/)?.[1];
    if (!phone) return null;
    return web ? `https://wa.me/${phone}` : `whatsapp://send?phone=${phone}`;
  }
  const user = chatId.match(/^tg:(\d{3,15})$/)?.[1];
  return user ? `tg://openmessage?user_id=${user}` : null;
}

export type NeedsTab = 'Replies' | 'From groups' | 'Picked for you';

/**
 * Which "Needs you" tabs can ever have something, and what each one is waiting on. A tab with no
 * possible source (no people chosen, no groups followed, no channels) is hidden instead of
 * showing an empty list that looks broken.
 */
export function needsTabsFor(p: ReplyPrivacy & { watchedGroups?: string[]; pickChannels?: string[] }): Array<{ tab: NeedsTab; sources: number; empty: string }> {
  const people = p.importantChats?.length || 0;
  const everyone = (['whatsapp', 'telegram'] as const).some((a) => replyModeFor(p, a) === 'everyone');
  const groups = p.watchedGroups?.length || 0;
  const channels = p.pickChannels?.length || 0;
  const out: Array<{ tab: NeedsTab; sources: number; empty: string }> = [];
  if (people || everyone) {
    out.push({
      tab: 'Replies',
      sources: people,
      empty: everyone ? 'Nobody is waiting for your answer right now.' : `None of the ${people} ${people === 1 ? 'person' : 'people'} you chose is waiting for your answer right now.`,
    });
  }
  if (groups) out.push({ tab: 'From groups', sources: groups, empty: `Nothing new from the ${groups} group${groups === 1 ? '' : 's'} you follow. Dates, polls and questions to you show up here.` });
  if (channels) out.push({ tab: 'Picked for you', sources: channels, empty: `No deals or picks from your ${channels} channel${channels === 1 ? '' : 's'} right now.` });
  return out;
}
