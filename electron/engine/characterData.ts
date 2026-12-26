/**
 * Characters and clothes you make yourself, kept as plain files in Hollo's own folder so they work in
 * the installed app (no code changes): <app home>/characters/<id>.json for a character and
 * <app home>/characters/wardrobe/<id>.json for something to wear. Both are drawn by the same 3D
 * companion as the built-in ones, so they get its shadow, light, animations and lip-sync.
 *
 * Pure rules (shape, limits, cleaning what a model or a file gives us), so they are tested; reading
 * and writing the files is characters.ts.
 */

/** Something to wear. A shirt wraps the body; a cap sits on the head. */
export interface WardrobeItem {
  id: string;
  name: string;
  slot: 'shirt' | 'head';
  /** tee: short sleeves and a round collar; jersey: sleeveless basketball top with a V collar and piping; baseball: a cap with a front visor */
  style: 'tee' | 'jersey' | 'baseball';
  /** Main colour (the wearer can change it) */
  color: string;
  /** A cap: small and perched on top (default), or full, covering the top of the head */
  fit?: 'small' | 'full';
  /** Collar, hem, piping; the cap's button and visor edge */
  trim?: string;
  /** What is printed on the front, drawn in order */
  print?: PrintLayer[];
  /** What is printed on the back (a name and number on a jersey) */
  back?: PrintLayer[];
  /** Made by you, or comes with Hollo */
  source?: 'builtin' | 'user';
}

/**
 * One thing printed on a shirt or cap. Positions are in body units from the middle of the chest
 * (x right, y up); size is the height. value:
 * - logo: "mark:<name>" (a built-in symbol), "emoji:<one emoji>", "path:<SVG path d in a 48×48 box>" or "image:<data URL>"
 * - text / number: the words or digits
 * - stripe: a band across the front, like a sash; value = its colours, comma separated
 *   ("#e03a3e,#ffffff"), size = the width of each, rotate = its slant (default -35)
 */
export interface PrintLayer {
  type: 'logo' | 'text' | 'number' | 'stripe';
  value: string;
  x?: number;
  y?: number;
  size?: number;
  color?: string;
  /** For text and numbers: an outline in another colour */
  outline?: string;
  font?: 'block' | 'condensed' | 'serif' | 'classic' | 'rounded' | 'script';
  /** Bend text into an arch (0 = straight, 1 = strong) */
  arc?: number;
  /** Turn in degrees */
  rotate?: number;
}

/** A character you made: a look plus a name and a line about who they are. */
export interface UserCharacter {
  id: string;
  name: string;
  look: Record<string, string>;
  personality?: string;
  createdAt?: string;
}

export const CHARACTER_LIMITS = { items: 200, characters: 200, layers: 8, textLength: 24, imageBytes: 300_000, pathLength: 4000, nameLength: 40, personalityLength: 200 };

export const PRINT_MARKS = ['hollo', 'comet', 'moon', 'star', 'heart', 'bolt', 'paw', 'leaf', 'sun', 'wave', 'crown', 'note'] as const;

const HEX = /^#[0-9a-f]{6}$/i;
const ID = /^[a-z0-9][a-z0-9-]{1,40}$/;

export function slugId(name: string, taken: string[] = []): string {
  const base = String(name || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'item';
  let id = /^[a-z0-9]/.test(base) && base.length >= 2 ? base : `my-${base}`.slice(0, 32);
  let n = 2;
  while (taken.includes(id)) id = `${base.slice(0, 28)}-${n++}`;
  return id;
}

const num = (v: unknown, lo: number, hi: number): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined);
const hex = (v: unknown): string | undefined => (typeof v === 'string' && HEX.test(v.trim()) ? v.trim().toLowerCase() : undefined);
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : '');

/** A logo value we can draw safely, or '' */
export function cleanLogo(value: unknown): string {
  const v = typeof value === 'string' ? value.trim() : '';
  if (v.startsWith('mark:')) return (PRINT_MARKS as readonly string[]).includes(v.slice(5)) ? v : '';
  if (v.startsWith('emoji:')) {
    const e = [...v.slice(6).trim()].slice(0, 4).join('');
    return e && !/[A-Za-z0-9<>]/.test(e) ? `emoji:${e}` : '';
  }
  if (v.startsWith('path:')) {
    const d = v.slice(5).trim();
    return d.length > 0 && d.length <= CHARACTER_LIMITS.pathLength && /^[MmLlHhVvCcSsQqTtAaZzEe0-9.,\s+-]+$/.test(d) && /^[Mm]/.test(d) ? `path:${d}` : '';
  }
  if (v.startsWith('image:data:image/')) {
    return /^image:data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v) && v.length <= CHARACTER_LIMITS.imageBytes ? v : '';
  }
  return '';
}

/** A stripe's colours: 1 to 4 hex colours, comma separated */
function stripeColors(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v
    .split(',')
    .map((c) => hex(c.trim()))
    .filter(Boolean)
    .slice(0, 4)
    .join(',');
}

function cleanLayers(input: unknown): PrintLayer[] {
  if (!Array.isArray(input)) return [];
  const out: PrintLayer[] = [];
  for (const raw of input.slice(0, CHARACTER_LIMITS.layers)) {
    if (!raw || typeof raw !== 'object') continue;
    const l = raw as Record<string, unknown>;
    const type = l.type === 'logo' || l.type === 'text' || l.type === 'number' || l.type === 'stripe' ? l.type : null;
    if (!type) continue;
    const value =
      type === 'logo'
        ? cleanLogo(l.value)
        : type === 'stripe'
          ? stripeColors(l.value)
          : text(l.value, type === 'number' ? 3 : CHARACTER_LIMITS.textLength);
    if (!value) continue;
    const layer: PrintLayer = { type, value };
    const x = num(l.x, -0.6, 0.6), y = num(l.y, -0.6, 0.6), size = num(l.size, 0.03, 0.6), arc = num(l.arc, 0, 1), rotate = num(l.rotate, -180, 180);
    if (x !== undefined) layer.x = x;
    if (y !== undefined) layer.y = y;
    if (size !== undefined) layer.size = size;
    if (arc !== undefined) layer.arc = arc;
    if (rotate !== undefined) layer.rotate = rotate;
    const color = hex(l.color), outline = hex(l.outline);
    if (color) layer.color = color;
    if (outline) layer.outline = outline;
    if (l.font === 'block' || l.font === 'condensed' || l.font === 'serif' || l.font === 'classic' || l.font === 'rounded' || l.font === 'script') layer.font = l.font;
    out.push(layer);
  }
  return out;
}

/** A wardrobe item from a file or a model, cleaned; null when it can't be drawn. */
export function cleanWardrobeItem(input: unknown, fallbackId?: string): WardrobeItem | null {
  if (!input || typeof input !== 'object') return null;
  const o = input as Record<string, unknown>;
  const style = o.style === 'tee' || o.style === 'jersey' || o.style === 'baseball' ? o.style : null;
  if (!style) return null;
  const name = text(o.name, CHARACTER_LIMITS.nameLength) || (style === 'baseball' ? 'Cap' : 'Shirt');
  const idRaw = typeof o.id === 'string' && ID.test(o.id) ? o.id : fallbackId && ID.test(fallbackId) ? fallbackId : slugId(name);
  const item: WardrobeItem = {
    id: idRaw,
    name,
    slot: style === 'baseball' ? 'head' : 'shirt',
    style,
    color: hex(o.color) || (style === 'baseball' ? '#34507d' : '#f7f1e8'),
  };
  const trim = hex(o.trim);
  if (trim) item.trim = trim;
  if (style === 'baseball' && o.fit === 'full') item.fit = 'full';
  const print = cleanLayers(o.print);
  if (print.length) item.print = print;
  const back = cleanLayers(o.back);
  if (back.length && style !== 'baseball') item.back = back;
  return item;
}

export const LOOK_KEYS = ['shape', 'color', 'ears', 'material', 'markings', 'iris', 'head', 'face', 'neck', 'capeColor', 'neckColor', 'shirt', 'footwear', 'footwearColor', 'lantern', 'held', 'shirtColor', 'headColor', 'capFit', 'stitch', 'faceStyle', 'faceColor', 'shirtTextAt', 'markShade'] as const;

/** A character from a file or a model, cleaned (the renderer drops part names it doesn't know). */
export function cleanCharacter(input: unknown, fallbackId?: string): UserCharacter | null {
  if (!input || typeof input !== 'object') return null;
  const o = input as Record<string, unknown>;
  const name = text(o.name, CHARACTER_LIMITS.nameLength);
  if (!name || !o.look || typeof o.look !== 'object') return null;
  const look: Record<string, string> = {};
  for (const k of LOOK_KEYS) {
    const v = (o.look as Record<string, unknown>)[k];
    if (typeof v === 'string' && v.length <= 60 && /^[#a-z0-9:-]+$/i.test(v)) look[k] = v;
  }
  // your own words on the shirt: any letters, kept short
  const words = text((o.look as Record<string, unknown>).shirtText, 16).trim();
  if (words) look.shirtText = words;
  if (!look.shape || !look.color) return null;
  const id = typeof o.id === 'string' && ID.test(o.id) ? o.id : fallbackId && ID.test(fallbackId) ? fallbackId : slugId(name);
  const out: UserCharacter = { id, name, look };
  const p = text(o.personality, CHARACTER_LIMITS.personalityLength);
  if (p) out.personality = p;
  if (typeof o.createdAt === 'string' && !Number.isNaN(Date.parse(o.createdAt))) out.createdAt = o.createdAt;
  return out;
}

/** The first {...} in a model's answer, parsed; null if there is none. */
export function parseModelJson(answer: string): Record<string, unknown> | null {
  const s = String(answer || '');
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const v = JSON.parse(s.slice(start, end + 1));
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

/** The parts a model may pick from, for its prompt (ids only; the renderer has the labels). */
export interface PartsCatalog {
  shape: string[];
  ears: string[];
  material: string[];
  markings: string[];
  iris: string[];
  head: string[];
  face: string[];
  neck: string[];
  shirt: string[];
  footwear?: string[];
  lantern?: string[];
  colors: string[];
}

export function designSystem(kind: 'character' | 'wear', parts: PartsCatalog): string {
  const common = `You design for Hollo, a personal assistant whose companions are soft, round 3D creatures (like plush toys) with a soft shadow under their feet. Everything you make is drawn by the same 3D figure, so keep it cute, simple and readable at small size. Answer with ONE JSON object and nothing else.`;
  if (kind === 'character') {
    return `${common}
Make a character. JSON shape:
{"name": "...", "personality": "one short line", "look": {"shape": ..., "color": "#rrggbb", "ears": ..., "material": ..., "markings": ..., "iris": ..., "head": ..., "face": ..., "neck": ..., "shirt": ..., "footwear": ..., "footwearColor": "#rrggbb", "lantern": ..., "shirtColor": "#rrggbb", "headColor": "#rrggbb", "neckColor": "#rrggbb", "faceStyle": "round"|"oval"|"square"|"cat"|"heart"|"aviator"|"star", "faceColor": "#rrggbb", "shirtText": "a word"}}
Pick each part ONLY from these ids:
shape: ${parts.shape.join(', ')}
ears: ${parts.ears.join(', ')}
material: ${parts.material.join(', ')}
markings: ${parts.markings.join(', ')}
iris: ${parts.iris.join(', ')}
head: ${parts.head.join(', ')}
face: ${parts.face.join(', ')}
neck: ${parts.neck.join(', ')}
shirt: ${parts.shirt.join(', ')}
footwear: ${parts.footwear?.join(', ') || 'none'}
lantern (carried at night): ${parts.lantern?.join(', ') || 'classic'}
Any colour works; warm, soft colours suit best (some we like: ${parts.colors.join(', ')}). Leave out shirtColor/headColor/neckColor/faceStyle/faceColor/shirtText unless asked (faceStyle and faceColor are for glasses: face glasses or shades). Give a short friendly name if none is given.`;
  }
  return `${common}
Make something to wear. JSON shape:
{"name": "...", "style": "tee" | "jersey" | "baseball", "color": "#rrggbb", "trim": "#rrggbb", "print": [layer, ...], "back": [layer, ...]}
tee = short-sleeved T-shirt; jersey = sleeveless basketball top with a V collar in the trim colour; baseball = a small cap perched on top with a front visor (no "back"; add "fit": "full" only if asked for a cap covering the whole head). Keep a print simple: at most a word, a number and one mark, so it reads on a small body.
A layer is {"type": "logo"|"text"|"number", "value": ..., "x": 0, "y": 0, "size": 0.2, "color": "#rrggbb", "outline": "#rrggbb", "font": "block"|"serif"|"rounded"|"script", "arc": 0..1, "rotate": degrees}.
Units: the chest is about 1 wide and 0.7 tall, x right, y up, 0,0 is the middle of the chest; size is the height (logos 0.15-0.35, words 0.08-0.14, a jersey number 0.25-0.35). On a cap the front panel is about 0.5 wide and 0.3 tall.
Logo values: "mark:<${PRINT_MARKS.join('|')}>", "emoji:<one emoji>", or "path:<an SVG path d drawn in a 48x48 box>" for a simple original symbol (only if you can draw it cleanly).
If they ask for a team or brand, use its colours, letters and number drawn your own way with text layers and simple shapes; don't try to trace official artwork. A jersey usually has a word arched across the chest (arc 0.3) above a big number, and the same number on the back.`;
}
