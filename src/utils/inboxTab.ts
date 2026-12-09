/** Open Inbox on a tab ("Open Inbox → Following" in Settings): read once when Inbox opens */
export type InboxTab = 'foryou' | 'files' | 'following';
let requested: InboxTab | null = null;
export function requestInboxTab(tab: InboxTab): void {
  requested = tab;
}
export function takeRequestedInboxTab(): InboxTab | null {
  const t = requested;
  requested = null;
  return t;
}
