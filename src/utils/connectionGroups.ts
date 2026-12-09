/**
 * The Connections page sorts accounts and sources into a few groups people recognise, so the page
 * stays easy to scan as the list grows. Setup's "What do you use?" step uses the same groups.
 * A connector not named here lands in "From your plugins and Spaces" (or "Built in" for core ones).
 */
export interface ConnectionGroup {
  key: string;
  title: string;
  hint: string;
  ids: string[];
}

export const CONNECTION_GROUPS: ConnectionGroup[] = [
  { key: 'messages', title: 'Messages', hint: 'Chats read on this computer, only the ones you pick.', ids: ['whatsapp', 'whatsapp_self', 'telegram'] },
  { key: 'mail', title: 'Mail & calendar', hint: 'Your inbox, calendar and to-dos.', ids: ['google_workspace', 'microsoft365', 'email'] },
  { key: 'music', title: 'Music', hint: 'Your listening, playlists and playing on this computer.', ids: ['music', 'youtube_music', 'spotify', 'apple_music'] },
  { key: 'watch', title: 'Movies & TV', hint: 'What you watched and what’s new on your services.', ids: ['netflix', 'streaming_guide'] },
  { key: 'news', title: 'News & feeds', hint: 'Channels, accounts and podcasts you follow.', ids: ['feeds'] },
  { key: 'home', title: 'Home', hint: 'Lights and devices at home.', ids: ['home_assistant'] },
];

export const groupOf = (connectorId: string): ConnectionGroup | undefined => CONNECTION_GROUPS.find((g) => g.ids.includes(connectorId));
export const GROUPED_IDS = CONNECTION_GROUPS.flatMap((g) => g.ids);
