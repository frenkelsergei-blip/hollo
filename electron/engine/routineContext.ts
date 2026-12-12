/**
 * Pure source-inference for AI-first Routines.
 *
 * When a routine leaves `connectorIds` empty (Auto mode — the default), Hollo inspects the
 * routine's name, description, and prompt to choose which enabled connectors, built-in apps,
 * and installed Space apps (`data-<id>`) should be gathered as live context before calling the model.
 * Zero Electron dependencies so it is fast and directly unit-testable.
 */

const SOURCE_PATTERNS: ReadonlyArray<{ id: string; re: RegExp }> = [
  {
    id: 'weather',
    re: /\b(weather|forecast|rain|temperature|umbrella|morning|brief|tomorrow)\b|מזג|גשם|טמפרטורה|בוקר|תדריך|מחר/i,
  },
  {
    id: 'calendar',
    re: /\b(calendar|schedule|event|events|meeting|meetings|appointment|agenda|today|tomorrow|week|task|tasks|todo|to-do|brief|morning|evening|day)\b|יומן|לוח שנה|אירוע|אירועים|פגישה|פגישות|משימ|מחר|היום|שבוע|בוקר|ערב|תדריך/i,
  },
  {
    id: 'meetings',
    re: /\b(meeting|meetings|transcript|action item|action items|decisions|standup|sync|call|calls|recap|follow[- ]?up)\b|פגישה|פגישות|סיכום|החלטות|שיחה|שיחות/i,
  },
  {
    id: 'projects',
    re: /\b(project|projects|repo|repos|github|git|branch|code|coding|commit|pr|pull request|issue|build|deploy|release|bug)\b|פרויקט|פרויקטים|גיטהאב|קוד|ריפו|גרסה/i,
  },
  {
    id: 'discover',
    re: /\b(discover|news|headlines|articles|digest|reading|ai news|tech news|radar|stories|brief|morning)\b|חדשות|כתבות|מאמרים|טכנולוגיה|דיסקבר|תדריך/i,
  },
  {
    id: 'sports',
    re: /\b(sport|sports|match|matches|game|games|fixture|fixtures|score|scores|league|team|teams|nba|football|soccer|basketball|champions)\b|ספורט|משחק|משחקים|ליגה|קבוצה|קבוצות|כדורגל|כדורסל|תוצאות/i,
  },
  {
    id: 'feeds',
    re: /\b(feed|feeds|podcast|podcasts|youtube|newsletter|newsletters|channel|channels|x\.com|twitter|tweet|tweets|followed|creator|creators|video|videos)\b|פיד|פודקאסט|יוטיוב|ערוץ|ערוצים|ניוזלטר|טוויטר|פוסט|פוסטים|עוקב/i,
  },
  {
    id: 'web_search',
    re: /\b(search|web|latest|price|prices|flight|flights|stock|stocks|news|release|releases|deal|deals|compare|find|check online|update|updates|radar|ai)\b|חיפוש|חדשות|מחיר|מחירים|טיסה|טיסות|מבצע|מבצעים|עדכונים|בדוק באינטרנט|השווה/i,
  },
];

function spaceKeywords(id: string, label?: string): string[] {
  const slug = id.replace(/^data-/, '');
  const parts = `${slug} ${label || ''}`
    .toLowerCase()
    .split(/[^a-z0-9\u0590-\u05ff]+/i)
    .filter((w) => w.length >= 3);
  const out = new Set<string>();
  for (const p of parts) {
    out.add(p);
    // Basic singular stem for common English plurals (habits -> habit, expenses -> expense, groceries -> grocer)
    if (p.endsWith('ies') && p.length > 4) out.add(p.slice(0, -3) + 'y');
    else if (p.endsWith('es') && p.length > 4) out.add(p.slice(0, -2));
    else if (p.endsWith('s') && p.length > 3) out.add(p.slice(0, -1));
  }
  return [...out];
}

/**
 * Picks which available sources a routine needs when running in Auto mode (or merges explicit pins).
 * Explicit `pinnedIds` always win; when empty, sources are inferred from the routine's text.
 */
export function resolveRoutineConnectors(
  text: string,
  pinnedIds: ReadonlyArray<string>,
  availableIds: Iterable<string>,
  spaceLabels: Record<string, string> = {},
): string[] {
  const available = new Set(availableIds);
  const lower = text.toLowerCase();

  if (pinnedIds.length > 0) {
    const out = new Set(pinnedIds);
    // Preserve backward compatibility for older morning/brief rules that expect live weather
    if (available.has('weather') && /brief|morning|weather|בוקר|תדריך|מזג/i.test(text)) {
      out.add('weather');
    }
    return [...out];
  }

  const picked = new Set<string>();
  for (const { id, re } of SOURCE_PATTERNS) {
    if (available.has(id) && re.test(text)) {
      picked.add(id);
    }
  }

  // Match any installed Space / data app (`data-<id>`) mentioned by name or slug in the prompt
  for (const id of available) {
    if (!id.startsWith('data-')) continue;
    const words = spaceKeywords(id, spaceLabels[id]);
    if (words.some((w) => lower.includes(w))) {
      picked.add(id);
    }
  }

  return [...picked];
}
