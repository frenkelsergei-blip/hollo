/**
 * The companion's look: which body, colours and accessories. Stored in Settings → Appearance
 * (appearance.companion) and shared by the renderer and the settings picker.
 */
import type { CompanionLook } from '../../../types/hollo';
import { BUILTIN_WEAR, resolveWear } from './wardrobe';

type Extra = 'preset' | 'shirt' | 'shirtColor' | 'headColor' | 'capFit' | 'faceStyle' | 'faceColor' | 'shirtText' | 'shirtTextAt' | 'markShade' | 'footwear' | 'footwearColor' | 'lantern' | 'capeColor';
type BaseLook = Required<Omit<CompanionLook, Extra>>;
export const COMPANION_PRESETS: Record<string, BaseLook> = {
  Hollo: { shape: 'egg', color: '#f8886c', ears: 'bunny', material: 'plush', markings: 'belly', iris: 'ink', head: 'none', face: 'none', neck: 'none' },
  Pixel: { shape: 'bean', color: '#5b8ec9', ears: 'cat', material: 'plush', markings: 'stripes', iris: 'amber', head: 'headphones', face: 'none', neck: 'none' },
  Moss: { shape: 'drop', color: '#5f9a68', ears: 'none', material: 'clay', markings: 'spots', iris: 'brown', head: 'crown', face: 'none', neck: 'none' },
  Plum: { shape: 'pear', color: '#7e67b5', ears: 'lop', material: 'plush', markings: 'belly', iris: 'blue', head: 'beanie', face: 'none', neck: 'scarf' },
  Professor: { shape: 'round', color: '#a39382', ears: 'bear', material: 'plush', markings: 'mask', iris: 'green', head: 'none', face: 'glasses', neck: 'bowtie' },
  Zip: { shape: 'egg', color: '#f8b23c', ears: 'antenna', material: 'plush', markings: 'plain', iris: 'ink', head: 'cap', face: 'shades', neck: 'none' },
  Nori: { shape: 'peanut', color: '#c25c78', ears: 'bear', material: 'plush', markings: 'belly', iris: 'brown', head: 'bow', face: 'none', neck: 'none' },
};

export const DEFAULT_COMPANION: CompanionLook = { preset: 'Hollo', ...COMPANION_PRESETS.Hollo };

export const COMPANION_OPTIONS = {
  shape: [
    ['egg', 'Egg'],
    ['round', 'Round'],
    ['pear', 'Pear'],
    ['bean', 'Tall bean'],
    ['peanut', 'Peanut'],
    ['drop', 'Drop'],
  ],
  color: [
    ['#f8886c', 'Coral'],
    ['#cc6b52', 'Terracotta'],
    ['#f8b23c', 'Sunflower'],
    ['#5b8ec9', 'Denim'],
    ['#5f9a68', 'Forest'],
    ['#7e67b5', 'Plum'],
    ['#c98f32', 'Ochre'],
    ['#c25c78', 'Berry'],
    ['#4d9e8e', 'Teal'],
    ['#a39382', 'Stone'],
    ['#5d6ea8', 'Midnight'],
  ],
  markings: [
    ['belly', 'Belly'],
    ['spots', 'Dark spots'],
    ['spots-light', 'Light spots'],
    ['stripes', 'Dark stripes'],
    ['stripes-light', 'Light stripes'],
    ['twotone', 'Two-tone'],
    ['patch', 'Eye patch'],
    ['heart', 'Heart'],
    ['mask', 'Face mask'],
    ['plain', 'Plain'],
  ],
  ears: [
    ['bunny', 'Bunny'],
    ['lop', 'Lop'],
    ['bear', 'Bear'],
    ['cat', 'Cat'],
    ['antenna', 'Antennae'],
    ['none', 'None'],
  ],
  iris: [
    ['ink', 'Ink'],
    ['brown', 'Brown'],
    ['blue', 'Blue'],
    ['green', 'Green'],
    ['amber', 'Amber'],
  ],
  material: [
    ['plush', 'Plush'],
    ['sewn', 'Sewn cloth'],
    ['clay', 'Clay'],
    ['vinyl', 'Vinyl toy'],
  ],
  head: [
    ['none', 'Nothing'],
    ['beanie', 'Beanie'],
    ['cap', 'Hat'],
    ['bow', 'Bow'],
    ['headphones', 'Headphones'],
    ['earmuffs', 'Berry earmuffs'],
    ['santa', 'Santa hat'],
    ['witch', 'Witch hat'],
    ['mint-bucket', 'Mint bucket hat'],
    ['crown', 'Crown'],
    ['baseball', 'Baseball cap'],
    ['party', 'Party hat'],
    ['beret', 'Beret'],
    ['flower', 'Flower'],
    ['halo', 'Halo'],
    ['sprout', 'Sprout'],
  ],
  face: [
    ['none', 'Nothing'],
    ['glasses', 'Glasses'],
    ['shades', 'Sunglasses'],
    ['monocle', 'Monocle'],
    ['visor', 'Visor'],
    ['masquerade', 'Masquerade mask'],
    ['dive-mask', 'Dive mask'],
  ],
  neck: [
    ['none', 'Nothing'],
    ['scarf', 'Scarf'],
    ['bowtie', 'Bow tie'],
    ['bandana', 'Bandana'],
    ['tie', 'Tie'],
    ['medal', 'Medal'],
    ['pearls', 'Beads'],
    ['cape', 'Cape'],
  ],
  footwear: [['none', 'Bare feet'], ['slippers', 'House slippers'], ['shearling', 'Shearling boots'], ['varsity', 'Varsity sneakers'], ['rain', 'Rain boots'], ['sandals', 'Summer sandals']],
  lantern: [['classic', 'Brass lantern'], ['moon', 'Moon orb'], ['fireflies', 'Firefly jar'], ['paper', 'Paper lantern'], ['fanous', 'Ramadan fanous']],
  shirt: [['none', 'Nothing'], ...BUILTIN_WEAR.filter((w) => w.slot === 'shirt').map((w) => [w.id, w.name] as const)],
} as const satisfies Record<keyof Omit<CompanionLook, Exclude<Extra, 'shirt' | 'footwear' | 'lantern'>>, ReadonlyArray<readonly [string, string]>>;

/** Glasses frame shapes (look.faceStyle) and colours (look.faceColor) */
export const FRAME_STYLES: ReadonlyArray<readonly [string, string]> = [
  ['round', 'Round'],
  ['oval', 'Oval'],
  ['square', 'Square'],
  ['cat', 'Cat-eye'],
  ['heart', 'Heart'],
  ['aviator', 'Aviator'],
];
export const FRAME_COLORS: ReadonlyArray<readonly [string, string]> = [
  ['#6e4329', 'Tortoise'],
  ['#c77827', 'Amber'],
  ['#1e1a24', 'Black'],
  ['#d7a948', 'Gold'],
  ['#c9cdd4', 'Silver'],
  ['#e0483c', 'Red'],
  ['#f28bb0', 'Pink'],
  ['#3f7fc4', 'Blue'],
  ['#f7f1e8', 'Cream'],
];

/** Colours for shirts and caps */
export const CLOTH_COLORS: ReadonlyArray<readonly [string, string]> = [
  ['#f7f1e8', 'Cream'],
  ['#2a2530', 'Black'],
  ['#25306b', 'Navy'],
  ['#34507d', 'Denim'],
  ['#ec5a32', 'Coral'],
  ['#f8b23c', 'Sunflower'],
  ['#5f9a68', 'Forest'],
  ['#7e67b5', 'Plum'],
  ['#c25c78', 'Berry'],
  ['#9ccbe8', 'Sky'],
];

/** Colours for footwear */
export const FOOTWEAR_DEFAULT_COLORS: Record<string, string> = {
  slippers: '#ad7548',
  shearling: '#874e2e',
  varsity: '#30466a',
  rain: '#7551a5',
  sandals: '#d37656',
};
export const FOOTWEAR_COLORS: ReadonlyArray<readonly [string, string]> = [
  ['#e8b630', 'Sunshine'],
  ['#7551a5', 'Plum'],
  ['#ec5a32', 'Coral'],
  ['#c25c78', 'Berry'],
  ['#30466a', 'Navy'],
  ['#5f9a68', 'Forest'],
  ['#7cb8de', 'Sky'],
  ['#874e2e', 'Chestnut'],
  ['#f2e7d5', 'Cream'],
  ['#2a2530', 'Charcoal'],
];

export const IRIS_SWATCH: Record<string, string> = { ink: '#4a3026', brown: '#8a5a3c', blue: '#3f7fc4', green: '#4f9a6a', amber: '#d69032' };

const LEGACY_PRESET_COLORS: Record<string, string[]> = { Hollo: ['#cc6b52', '#ee8a68', '#f48c5a'], Zip: ['#c98f32', '#f0b53e', '#f6a83c'] };

/** Fill in anything missing and drop values the renderer doesn't know. */
export function normalizeCompanion(input?: Partial<CompanionLook> | null): CompanionLook {
  if (input?.preset === 'Orion') input = { ...input, preset: 'Hollo' }; // the first preset's old name
  const base = (input?.preset && COMPANION_PRESETS[input.preset]) || COMPANION_PRESETS.Hollo;
  const out: CompanionLook = { preset: input?.preset && COMPANION_PRESETS[input.preset] ? input.preset : undefined, ...base };
  for (const key of Object.keys(COMPANION_OPTIONS) as Array<keyof typeof COMPANION_OPTIONS>) {
    const v = input?.[key];
    if (typeof v !== 'string') continue;
    // your own shirts and caps ("w:<id>") are kept even before they have loaded
    const yours = (key === 'shirt' || key === 'head') && /^w:[a-z0-9][a-z0-9-]{1,40}$/.test(v);
    if (yours || (key === 'color' ? /^#[0-9a-f]{6}$/i.test(v) : (COMPANION_OPTIONS[key] as ReadonlyArray<readonly [string, string]>).some(([id]) => id === v))) out[key] = v;
  }
  // the old "Big cap" choice is the baseball cap, worn big
  if (input?.head === 'baseball-big') {
    out.head = 'baseball';
    out.capFit = 'big';
  }
  if (input?.capFit === 'small' || input?.capFit === 'big') out.capFit = input.capFit;
  if (typeof input?.faceStyle === 'string' && FRAME_STYLES.some(([id]) => id === input!.faceStyle)) out.faceStyle = input.faceStyle;
  if (typeof input?.shirtText === 'string') {
    const words = input.shirtText.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 16);
    if (words) out.shirtText = words;
  }
  if (input?.shirtTextAt === 'front' || input?.shirtTextAt === 'back') out.shirtTextAt = input.shirtTextAt;
  const shade = Number.parseFloat(String(input?.markShade ?? ''));
  if (Number.isFinite(shade) && /^(spots|stripes)/.test(out.markings || '')) out.markShade = String(Math.round(Math.min(100, Math.max(0, shade))));
  for (const key of ['shirtColor', 'headColor', 'faceColor', 'capeColor', 'footwearColor'] as const) {
    const v = input?.[key];
    if (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)) out[key] = v;
  }
  // presets were recoloured to match the concept art: a look still on a preset's old colour follows it
  const legacy = out.preset ? LEGACY_PRESET_COLORS[out.preset] : undefined;
  if (legacy && legacy.includes(out.color?.toLowerCase() ?? '')) out.color = COMPANION_PRESETS[out.preset!].color;
  if ((out.preset === 'Zip' || out.preset === 'Pixel') && out.material === 'vinyl') out.material = 'plush'; // soft like the others, not glossy
  return out;
}

/** The preset this look matches exactly, if any. */
export function matchingPreset(look: CompanionLook): string | undefined {
  return Object.entries(COMPANION_PRESETS).find(([, p]) => (Object.keys(p) as Array<keyof typeof p>).every((k) => p[k] === look[k]))?.[0];
}

/** What a look is wearing that can be coloured: the shirt and/or the cap */
export function wornItems(look: CompanionLook) {
  const head = look.head === 'baseball' || look.head === 'baseball-big' ? resolveWear('hollo-cap') : look.head?.startsWith('w:') ? resolveWear(look.head) : undefined;
  return { shirt: resolveWear(look.shirt), cap: head };
}
