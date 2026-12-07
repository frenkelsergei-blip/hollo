/**
 * The companion's look: which body, colours and accessories. Stored in Settings → Appearance
 * (appearance.companion) and shared by the renderer and the settings picker.
 */
import type { CompanionLook } from '../../../types/hollo';

export const COMPANION_PRESETS: Record<string, Required<Omit<CompanionLook, 'preset'>>> = {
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
    ['spots', 'Spots'],
    ['stripes', 'Stripes'],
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
    ['clay', 'Clay'],
    ['vinyl', 'Vinyl toy'],
  ],
  head: [
    ['none', 'Nothing'],
    ['beanie', 'Beanie'],
    ['cap', 'Hat'],
    ['bow', 'Bow'],
    ['headphones', 'Headphones'],
    ['crown', 'Crown'],
  ],
  face: [
    ['none', 'Nothing'],
    ['glasses', 'Glasses'],
    ['shades', 'Sunglasses'],
    ['monocle', 'Monocle'],
    ['visor', 'Visor'],
  ],
  neck: [
    ['none', 'Nothing'],
    ['scarf', 'Scarf'],
    ['bowtie', 'Bow tie'],
    ['bandana', 'Bandana'],
    ['cape', 'Cape'],
  ],
} as const satisfies Record<keyof Omit<CompanionLook, 'preset'>, ReadonlyArray<readonly [string, string]>>;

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
    if (key === 'color' ? /^#[0-9a-f]{6}$/i.test(v) : COMPANION_OPTIONS[key].some(([id]) => id === v)) out[key] = v;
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
