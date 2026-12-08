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

/** Words a model or a person may use for an icon, and the icon of Hollo's that fits them best */
const ICON_SYNONYMS: Record<string, PluginIconName> = {
  running: 'dumbbell', run: 'dumbbell', runner: 'dumbbell', fitness: 'dumbbell', gym: 'dumbbell', workout: 'dumbbell', sport: 'trophy', sports: 'trophy',
  activity: 'zap', bike: 'dumbbell', cycling: 'dumbbell', swim: 'dumbbell', swimming: 'dumbbell', walk: 'map', walking: 'map', hiking: 'map', footprints: 'map', route: 'map', medal: 'trophy', award: 'trophy', goal: 'trophy', target: 'trophy', flag: 'trophy',
  money: 'wallet', expense: 'wallet', expenses: 'wallet', budget: 'wallet', finance: 'wallet', dollar: 'wallet', coins: 'wallet', bank: 'wallet', receipt: 'wallet', 'credit-card': 'wallet',
  cart: 'shopping', 'shopping-cart': 'shopping', bag: 'shopping', groceries: 'shopping', grocery: 'shopping', store: 'shopping',
  food: 'utensils', meal: 'utensils', meals: 'utensils', recipe: 'utensils', recipes: 'utensils', cooking: 'utensils', coffee: 'utensils', water: 'heart', drink: 'utensils',
  health: 'heart', medical: 'heart', medicine: 'heart', pill: 'heart', sleep: 'sun', mood: 'heart', habit: 'star', habits: 'star', meditation: 'leaf',
  books: 'book', reading: 'book', notebook: 'book', journal: 'book', diary: 'book', notes: 'book', library: 'book', school: 'graduation', study: 'graduation', learning: 'graduation', education: 'graduation',
  plant: 'leaf', plants: 'leaf', garden: 'leaf', nature: 'leaf', tree: 'leaf', weather: 'sun', cloud: 'sun',
  travel: 'plane', trip: 'plane', flight: 'plane', vacation: 'plane', car: 'car', fuel: 'car', drive: 'car',
  dog: 'paw', cat: 'paw', pet: 'paw', pets: 'paw', kid: 'baby', kids: 'baby', child: 'baby', family: 'users', people: 'users', contacts: 'users', team: 'users',
  list: 'inbox', checklist: 'inbox', todo: 'inbox', tasks: 'inbox', task: 'inbox', 'check-square': 'inbox', check: 'inbox',
  'bar-chart': 'chart', graph: 'chart', stats: 'chart', 'trending-up': 'chart', analytics: 'chart', tracker: 'chart', progress: 'chart',
  film: 'video', movie: 'video', movies: 'video', tv: 'video', photo: 'camera', photos: 'camera', game: 'gamepad', games: 'gamepad', podcast: 'mic', headphones: 'music', song: 'music',
  house: 'home', work: 'building', office: 'building', briefcase: 'building', clock: 'calendar', time: 'calendar', date: 'calendar', event: 'calendar', events: 'calendar',
  email: 'mail', chat: 'message', news: 'newspaper', world: 'globe', web: 'globe', idea: 'sparkles', lightbulb: 'sparkles', magic: 'sparkles', energy: 'zap', robot: 'bot', ai: 'bot', computer: 'laptop',
};

/** The icon a manifest asked for, or the closest one Hollo has ("running" → dumbbell); undefined when nothing fits */
export function closestPluginIcon(v: unknown): PluginIconName | undefined {
  if (isPluginIcon(v)) return v;
  if (typeof v !== 'string') return undefined;
  const key = v.trim().toLowerCase().replace(/[_\s]+/g, '-').replace(/-icon$/, '');
  if (isPluginIcon(key)) return key;
  if (ICON_SYNONYMS[key]) return ICON_SYNONYMS[key];
  // "running-shoe", "heart-pulse", "book-open": the first known word wins
  for (const part of key.split('-')) {
    if (isPluginIcon(part)) return part;
    if (ICON_SYNONYMS[part]) return ICON_SYNONYMS[part];
  }
  // plurals and -ing forms ("books", "plants")
  const stem = key.replace(/(ing|s)$/, '');
  return isPluginIcon(stem) ? stem : ICON_SYNONYMS[stem];
}
