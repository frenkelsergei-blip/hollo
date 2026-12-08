/**
 * The icons a plugin can wear (Settings → Plugins → tap its icon). A manifest names one with "icon";
 * you can pick another after installing. Names only, so the Mac side and the manifest check share
 * them; the renderer maps each name to its drawing (src/components/settings/pluginIcons.tsx).
 */
export const PLUGIN_ICON_NAMES = [
  'puzzle', 'inbox', 'message', 'folder', 'laptop', 'calendar', 'users', 'home', 'building', 'bot',
  'newspaper', 'book', 'search', 'globe', 'music', 'video', 'camera', 'heart', 'dumbbell', 'utensils',
  'shopping', 'wallet', 'chart', 'plane', 'car', 'leaf', 'sun', 'graduation', 'code', 'gamepad',
  'trophy', 'star', 'bell', 'mail', 'phone', 'map', 'sparkles', 'zap', 'paw', 'baby', 'mic',
] as const;

export type PluginIconName = (typeof PLUGIN_ICON_NAMES)[number];

export const isPluginIcon = (v: unknown): v is PluginIconName => typeof v === 'string' && (PLUGIN_ICON_NAMES as readonly string[]).includes(v);
