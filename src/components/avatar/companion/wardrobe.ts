// Home: hollo-engine, characters/wardrobe.ts. Change it there; the app and the games bring it over.
// (c) 2026 The Hollo authors. All rights reserved: see LICENSE-CHARACTERS.md in Hollo.
/**
 * Clothes for the companion: the shirts and caps that come with Hollo, the ones you made (loaded from
 * <app home>/characters/wardrobe via the bridge), and the painter that prints their logos, words and
 * numbers onto the cloth. The 3D figure (companion.ts) asks resolveWear() for an item by id.
 */
import type { PrintLayer, WardrobeItem } from './types';
import { ART, OUTFITS } from './outfits';
import { SPORT_WEAR } from './sport';

export type { PrintLayer, WardrobeItem };

/** Comes with Hollo: shirts and a cap, with original logos only. */
type DisplayWear = WardrobeItem & {
  cut?: 'knit' | 'camp' | 'varsity' | 'rain' | 'dungarees';
  /** How rare it is, 1 to 6; its parts that stand out from the cloth; a print that shines at night (outfits.ts) */
  lvl?: number; more?: string; glow?: boolean;
  /** A kit for sport: how the shirt is cut and what is worn under it (sport.ts) */
  sport?: { tank?: boolean; polo?: boolean; pattern?: string; shorts: { color?: string; cut: 'short' | 'long' | 'beach' | 'split' | 'skirt' | 'padded' } };
  /** A cap's front panel, when it has a colour of its own */
  front?: string;
};

export const BUILTIN_WEAR: DisplayWear[] = [
  {
    id: 'winter-knit',
    name: 'Cabin sweater',
    slot: 'shirt',
    style: 'tee',
    cut: 'knit',
    color: '#f0e2ca',
    print: [{ type: 'logo', value: 'mark:hollo', y: 0.07, size: 0.16, color: '#a0412d' }],
    source: 'builtin',
  },
  {
    id: 'elf-knit',
    name: 'Evergreen elf sweater',
    slot: 'shirt',
    style: 'tee',
    cut: 'knit',
    color: '#24533a',
    trim: '#c8ab70',
    print: [{ type: 'logo', value: 'mark:hollo', size: 0.19, color: '#f3d694' }],
    source: 'builtin',
  },
  {
    id: 'berry-rain-jacket',
    name: 'Berry rain jacket',
    slot: 'shirt',
    style: 'tee',
    cut: 'rain',
    color: '#8f4c7d',
    trim: '#ffcfc4',
    source: 'builtin',
  },
  {
    id: 'sunny-camp',
    name: 'Sunny camp shirt',
    slot: 'shirt',
    style: 'tee',
    cut: 'camp',
    color: '#1fa3a6',
    trim: '#fff0c8',
    source: 'builtin',
  },
  {
    id: 'varsity-jacket',
    name: 'Varsity jacket',
    slot: 'shirt',
    style: 'tee',
    cut: 'varsity',
    color: '#27457f',
    trim: '#f6e6c8',
    source: 'builtin',
  },
  {
    id: 'hollo-tee',
    name: 'Hollo tee',
    slot: 'shirt',
    style: 'tee',
    color: '#f7f1e8',
    print: [
      { type: 'logo', value: 'mark:hollo', y: 0.07, size: 0.26, color: '#ec5a32' },
      { type: 'text', value: 'Hollo.', y: -0.15, size: 0.1, font: 'serif' },
    ],
    source: 'builtin',
  },
  {
    id: 'comets-jersey',
    name: 'Comets jersey',
    slot: 'shirt',
    style: 'jersey',
    color: '#25306b',
    trim: '#f8b23c',
    print: [
      { type: 'text', value: 'COMETS', y: 0.14, size: 0.08, font: 'block', arc: 0.35, color: '#fff8ee', outline: '#f8b23c' },
      { type: 'number', value: '24', y: -0.08, size: 0.22, font: 'block', color: '#f8b23c', outline: '#fff8ee' },
    ],
    back: [{ type: 'number', value: '24', y: 0, size: 0.34, font: 'block', color: '#f8b23c', outline: '#fff8ee' }],
    source: 'builtin',
  },
  {
    id: 'lantern-tee',
    name: 'Lantern Club tee',
    slot: 'shirt',
    style: 'tee',
    color: '#2b2238',
    print: [
      { type: 'logo', value: 'mark:moon', y: 0.06, size: 0.24, color: '#ffb070' },
      { type: 'logo', value: 'mark:star', x: 0.13, y: 0.15, size: 0.07, color: '#ffe0b0' },
      { type: 'text', value: 'LANTERN CLUB', y: -0.15, size: 0.065, font: 'rounded', color: '#ffe0b0' },
    ],
    source: 'builtin',
  },
  {
    id: 'hollo-jersey',
    name: 'Hollo jersey',
    slot: 'shirt',
    style: 'jersey',
    color: '#f7f1e8',
    trim: '#ec5a32',
    print: [
      { type: 'text', value: 'HOLLO', y: 0.15, size: 0.085, font: 'block', arc: 0.3, color: '#ec5a32', outline: '#2a2530' },
      { type: 'number', value: '01', y: -0.07, size: 0.2, font: 'block', color: '#2a2530', outline: '#ec5a32' },
    ],
    back: [
      { type: 'logo', value: 'mark:hollo', y: 0.17, size: 0.1, color: '#ec5a32' },
      { type: 'number', value: '01', y: -0.04, size: 0.3, font: 'block', color: '#2a2530', outline: '#ec5a32' },
    ],
    source: 'builtin',
  },
  {
    id: 'hey-hollo-tee',
    name: 'Hey Hollo tee',
    slot: 'shirt',
    style: 'tee',
    color: '#9ccbe8',
    print: [
      { type: 'text', value: 'hey', y: 0.13, x: -0.06, size: 0.1, font: 'script', color: '#25306b' },
      { type: 'text', value: 'Hollo', y: 0.0, size: 0.13, font: 'serif', color: '#25306b' },
      { type: 'logo', value: 'mark:star', x: 0.17, y: 0.13, size: 0.07, color: '#fff8ee' },
      { type: 'logo', value: 'mark:hollo', y: -0.15, size: 0.1, color: '#ec5a32' },
    ],
    source: 'builtin',
  },
  {
    id: 'hollo-stripes',
    name: 'Hollo stripes',
    slot: 'shirt',
    style: 'tee',
    color: '#f7f1e8',
    print: [
      // a sailor's striped top, with a small Hollo badge on the chest
      { type: 'stripe', value: Array.from({ length: 16 }, (_, i) => (i % 2 ? '#25306b' : '#f7f1e8')).join(','), size: 0.045, rotate: 0 },
      { type: 'logo', value: 'mark:hollo', x: 0.12, y: 0.1, size: 0.15, color: '#ec5a32' },
    ],
    source: 'builtin',
  },
  {
    id: 'dungarees',
    name: 'Builder dungarees',
    slot: 'shirt',
    style: 'tee',
    cut: 'dungarees',
    color: '#4a72a8',
    trim: '#f0c070',
    source: 'builtin',
  },
  {
    id: 'magnet-tee',
    name: 'Magnet tee',
    slot: 'shirt',
    style: 'tee',
    color: '#ffd766',
    trim: '#e0483c',
    print: [
      { type: 'logo', value: 'path:M8 6H18V24A6 6 0 0 0 30 24V6H40V24A16 16 0 0 1 8 24Z', y: 0.02, size: 0.3, color: '#e0483c' },
      { type: 'logo', value: 'path:M8 6H18V14H8Z M30 6H40V14H30Z', y: 0.02, size: 0.3, color: '#7a6a5e' },
    ],
    source: 'builtin',
  },
  {
    id: 'rainbow-tee',
    name: 'Rainbow tee',
    slot: 'shirt',
    style: 'tee',
    color: '#fff6ea',
    print: [{ type: 'stripe', value: '#e8604c,#f5a03c,#f8d04e,#7dbb6a,#5a9fd4,#8a72c4', size: 0.055, rotate: 0 }],
    source: 'builtin',
  },
  // simple ones for everybody, in any colour (Hollo Studio)
  { id: 'plain-tee', name: 'Plain tee', slot: 'shirt', style: 'tee', color: '#ff7d6b', trim: '#fff6ea', source: 'builtin' },
  {
    id: 'heart-tee',
    name: 'Heart tee',
    slot: 'shirt',
    style: 'tee',
    color: '#ffc4d8',
    trim: '#ff4f86',
    print: [{ type: 'logo', value: 'path:M24 42C10 32 4 25 4 16A10 10 0 0 1 24 12A10 10 0 0 1 44 16C44 25 38 32 24 42Z', y: 0.02, size: 0.3, color: '#ff4f86' }],
    source: 'builtin',
  },
  {
    id: 'star-tee',
    name: 'Star tee',
    slot: 'shirt',
    style: 'tee',
    color: '#3558c9',
    trim: '#ffd23e',
    print: [
      { type: 'logo', value: 'mark:star', y: 0.03, size: 0.28, color: '#ffd23e' },
      { type: 'logo', value: 'mark:star', x: -0.17, y: 0.15, size: 0.08, color: '#fff6ea' },
      { type: 'logo', value: 'mark:star', x: 0.17, y: -0.12, size: 0.08, color: '#fff6ea' },
    ],
    source: 'builtin',
  },
  {
    id: 'smile-tee',
    name: 'Smile tee',
    slot: 'shirt',
    style: 'tee',
    color: '#ffd23e',
    trim: '#ff8a1f',
    print: [{ type: 'logo', value: 'path:M12 15A4 5 0 0 1 20 15A4 5 0 0 1 12 15Z M28 15A4 5 0 0 1 36 15A4 5 0 0 1 28 15Z M8 26C14 42 34 42 40 26L35 26C31 35 17 35 13 26Z', y: 0.02, size: 0.3, color: '#3b2a4a' }],
    source: 'builtin',
  },
  {
    id: 'team-tee',
    name: 'Two colour tee',
    slot: 'shirt',
    style: 'tee',
    color: '#2fc4b2',
    trim: '#fff6ea',
    print: [{ type: 'stripe', value: '#fff6ea,#ff8a3c,#fff6ea', size: 0.06, rotate: 0 }],
    source: 'builtin',
  },
  ...(OUTFITS as unknown as DisplayWear[]),
  ...(SPORT_WEAR as unknown as DisplayWear[]),
  {
    id: 'hollo-cap',
    name: 'Baseball cap',
    slot: 'head',
    style: 'baseball',
    color: '#2f62b5',
    front: '#fff6e8',
    print: [{ type: 'logo', value: 'mark:hollo', y: 0, size: 0.2, color: '#fff8ee' }],
    source: 'builtin',
  },
];

// ---------- your own items (from the bridge) ----------
let userWear: WardrobeItem[] = [];
let version = 0;
const listeners = new Set<() => void>();

export function setUserWear(items: WardrobeItem[]): void {
  userWear = items.map((i) => ({ ...i, slot: i.style === 'baseball' ? ('head' as const) : ('shirt' as const), source: 'user' as const }));
  version++;
  for (const fn of listeners) fn();
}
export function userWearItems(): WardrobeItem[] {
  return userWear;
}
/** Changes whenever your items change, so cached portraits and live figures redraw. */
export function wearVersion(): number {
  return version;
}
export function onWearChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** "hollo-tee" (comes with Hollo) or "w:<id>" (yours). */
export function resolveWear(id: string | undefined): DisplayWear | undefined {
  if (!id || id === 'none') return undefined;
  if (id.startsWith('w:')) return userWear.find((i) => i.id === id.slice(2));
  return BUILTIN_WEAR.find((i) => i.id === id);
}

// ---------- symbols ----------
const sunRays = Array.from({ length: 8 }, (_, i) => {
  const a = (i / 8) * Math.PI * 2;
  const p = (r: number, da: number) => `${(24 + Math.cos(a + da) * r).toFixed(2)} ${(24 + Math.sin(a + da) * r).toFixed(2)}`;
  return `M${p(15, -0.17)}L${p(22, 0)}L${p(15, 0.17)}Z`;
}).join(' ');

/** Built-in symbols, drawn in a 48×48 box. */
export const MARK_PATHS: Record<string, string> = {
  comet: 'M33 7a8 8 0 1 1 -0.01 0Z M27 13L5 31L8 34L30 18Z M30 21L13 42L16 44L34 24Z M36 25L26 44L29 45L39 26Z',
  moon: 'M30 6A18 18 0 1 0 42 34A14 14 0 1 1 30 6Z',
  star: 'M24 4C24 17 31 24 44 24C31 24 24 31 24 44C24 31 17 24 4 24C17 24 24 17 24 4Z',
  heart: 'M24 42L8 26A9 9 0 0 1 24 12A9 9 0 0 1 40 26Z',
  bolt: 'M27 4L10 27H22L19 44L38 19H26L29 4Z',
  paw: 'M24 24c-7 0-12 7-12 12c0 4 4 6 8 5c2-1 6-1 8 0c4 1 8-1 8-5c0-5-5-12-12-12Z M10 17a4 5 0 1 0 0.01 0Z M19 9a4 5 0 1 0 0.01 0Z M29 9a4 5 0 1 0 0.01 0Z M38 17a4 5 0 1 0 0.01 0Z',
  leaf: 'M8 40C8 18 22 8 42 6C40 26 30 40 8 40Z',
  sun: `M24 14a10 10 0 1 1 -0.01 0Z ${sunRays}`,
  wave: 'M4 28C10 20 16 20 22 28C28 36 34 36 44 24V40H4Z',
  crown: 'M6 36L10 14L18 24L24 10L30 24L38 14L42 36Z',
  // two letters of a city, one woven through the other: drawn for Hollo, and the badge of no club
  ny: 'M21.6 18.6L19.6 15L21.6 15Z M11.6 3.2L11.8 3.2L12 3.6L12.3 3.9L12.3 4.1L22.7 23.1L22.7 6.6L20.8 6.6L19.9 5.7L19.9 3.9L20.8 3L30 3L30.9 3.9L30.9 5.7L30 6.6L28.1 6.6L28.1 24.5L29.2 24.5L29.2 22.8L31.6 26.6L36.5 18.5L35.7 17.7L35.7 15.9L36.6 15L45.8 15L46.7 15.9L46.7 17.7L45.8 18.6L42.7 18.6L34.3 32.6L34.3 34L34.3 41.4L37 41.4L37.9 42.3L37.9 44.1L37 45L26.2 45L25.3 44.1L25.3 42.3L26.2 41.4L28.9 41.4L28.9 34L28.9 32.6L24 24.5L22.7 24.5L27.8 32.9L27.8 33L21.8 33L10.9 13.1L10.9 29.4L12.8 29.4L13.7 30.3L13.7 32.1L12.8 33L3.6 33L2.7 32.1L2.7 30.3L3.6 29.4L5.5 29.4L5.5 6.6L3.8 6.6L2.9 5.7L2.9 3.9L3.8 3L11.4 3Z',
  note: 'M18 8V32A6 6 0 1 0 22 37V16L38 12V28A6 6 0 1 0 42 33V4Z',
};
// Hollo's mark ("Threshold"): the doorway is a line, the star inside is filled (as HolloMark.tsx)
const HOLLO_DOOR = 'M11.5 40.3V20.5a12.5 12.5 0 0 1 25 0v19.8';
const HOLLO_STAR = 'M24 17.4C24 23.03 27.17 26.2 32.8 26.2C27.17 26.2 24 29.37 24 35C24 29.37 20.83 26.2 15.2 26.2C20.83 26.2 24 23.03 24 17.4Z';

// ---------- printing ----------
/** How much narrower the condensed face is drawn */
const CONDENSE = 0.7;

const FONTS: Record<string, string> = {
  block: "900 {px}px 'Arial Black', 'Arial Rounded MT Bold', Impact, 'Segoe UI Black', sans-serif",
  // the block face drawn narrower (see CONDENSE): tall, tight team lettering
  condensed: "900 {px}px 'Arial Black', Impact, 'Segoe UI Black', sans-serif",
  serif: "700 {px}px 'Fraunces Variable', 'Fraunces', Georgia, serif",
  // a lighter, sharper serif for monograms and old-style team letters
  classic: "560 {px}px 'Fraunces Variable', 'Fraunces', Georgia, 'Times New Roman', serif",
  rounded: "700 {px}px 'Rubik Variable', 'Rubik', 'Arial Rounded MT Bold', 'Segoe UI', sans-serif",
  script: "italic 400 {px}px 'Instrument Serif', 'Snell Roundhand', 'Segoe Script', cursive",
};

const lum = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
/** Dark ink on a light cloth, light ink on a dark one. */
export const inkFor = (cloth: string) => (lum(cloth) > 0.36 ? '#2a1a14' : '#fff8ee');
const HEX = /^#[0-9a-f]{6}$/i;
/** How far apart two colours are in lightness (WCAG contrast ratio, 1 = the same) */
export const contrast = (a: string, b: string) => {
  if (!HEX.test(a) || !HEX.test(b)) return 21;
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
/**
 * The colours a layer is drawn in on this cloth. A print stays readable whatever colour you pick:
 * a gap/outline drawn in the item's own colour follows the new cloth, and an ink that would vanish
 * into the cloth (a white logo on a white cap) turns dark, or light on a dark cloth.
 */
export function layerInks(l: PrintLayer, cloth: string, from?: string): { fill: string; outline?: string } {
  const ink = inkFor(cloth);
  let outline = l.outline;
  if (outline && from && outline.toLowerCase() === from.toLowerCase()) outline = cloth;
  let fill = l.color || ink;
  const seen = (c?: string) => !!c && c.toLowerCase() !== cloth.toLowerCase() && contrast(c, cloth) >= 2;
  if (!seen(fill) && !(outline && seen(outline))) fill = ink;
  return { fill, outline };
}

const images = new Map<string, HTMLImageElement>();

/**
 * Print layers onto a cloth canvas. (cx, cy) is the middle of the print area in pixels, and sx/sy
 * are pixels per body unit across and up (the cloth is wrapped round a curved body, so they differ).
 * onLater is called when something that loads later (a font, a picture) is ready to be drawn again.
 */
/**
 * The rough box a print covers, in body units around its centre (y up). Used to fit a print
 * to the room a body actually has, so it is never squeezed under the collar on a short body.
 */
export function printBox(layers: PrintLayer[] | undefined): { top: number; bottom: number; left: number; right: number } | null {
  if (!layers?.length) return null;
  let top = -Infinity, bottom = Infinity, left = Infinity, right = -Infinity;
  for (const l of layers) {
    if (l.type === 'stripe') continue; // the cloth's pattern, not part of the print's box
    const size = l.size ?? (l.type === 'number' ? 0.3 : l.type === 'logo' ? 0.22 : 0.1);
    const x = l.x || 0, y = l.y || 0;
    let w = size, h = size;
    if (l.type !== 'logo') {
      const per = l.font === 'block' ? 0.66 : l.font === 'condensed' ? 0.66 * CONDENSE : l.font === 'script' ? 0.5 : 0.58;
      w = Math.max(size * 0.5, [...l.value].length * size * per);
      if (l.arc && l.type === 'text') h = size + w * l.arc * 0.22; // the arch drops at its ends
    }
    top = Math.max(top, y + h / 2);
    bottom = Math.min(bottom, y - (l.arc && l.type === 'text' ? h - size / 2 : h / 2));
    left = Math.min(left, x - w / 2);
    right = Math.max(right, x + w / 2);
  }
  if (top === -Infinity) return null;
  return { top, bottom, left, right };
}

/** Pictures that are sewn on as a patch: a cream border follows their outline, with a soft shadow under it */
const SEWN = new Set(['castle', 'tower', 'jelly', 'rexy', 'whale', 'ufo', 'planet']);
function sewn(ctx: CanvasRenderingContext2D, draw: (x: CanvasRenderingContext2D, glow: boolean) => void): void {
  const S = 4, M = 12, side = (100 + 2 * M) * S, make = () => Object.assign(document.createElement('canvas'), { width: side, height: side });
  const own = make(), x = own.getContext('2d')!, edge = make(), y = edge.getContext('2d')!;
  x.setTransform(S, 0, 0, S, M * S, M * S);
  draw(x, false);
  // small stars and drops get no border: what is thinner than twice `thin` goes away first
  const core = make(), z = core.getContext('2d')!, thin = 3.6, shift = (to: CanvasRenderingContext2D, from: HTMLCanvasElement, r: number, n: number) => { for (let i = 0; i < n; i++) to.drawImage(from, Math.cos((i / n) * Math.PI * 2) * r * S, Math.sin((i / n) * Math.PI * 2) * r * S); };
  z.drawImage(own, 0, 0);
  z.globalCompositeOperation = 'destination-in';
  shift(z, own, thin, 16);
  shift(y, core, thin + 2.8, 40);
  y.drawImage(core, 0, 0);
  shift(y, core, (thin + 2.8) / 2, 20);
  y.globalCompositeOperation = 'source-in';
  y.fillStyle = '#fff8ea';
  y.fillRect(0, 0, side, side);
  ctx.save();
  ctx.shadowColor = 'rgba(60,30,40,.45)';
  ctx.shadowBlur = 7;
  ctx.shadowOffsetY = 3;
  ctx.drawImage(edge, -M, -M, 100 + 2 * M, 100 + 2 * M);
  ctx.restore();
}

export function paintPrint(
  ctx: CanvasRenderingContext2D,
  layers: PrintLayer[] | undefined,
  at: { cx: number; cy: number; sx: number; sy: number; cloth: string; from?: string; glow?: boolean },
  onLater?: () => void,
): void {
  if (!layers?.length) return;
  const K = 100; // draw at 100× and scale down, so small sizes stay crisp
  for (const layer of layers) {
    const size = layer.size ?? (layer.type === 'number' ? 0.3 : layer.type === 'logo' ? 0.22 : 0.1);
    const inks = layer.type === 'stripe' ? { fill: '' } : layerInks(layer, at.cloth, at.from);
    const l = { ...layer, outline: inks.outline };
    const color = inks.fill;
    ctx.save();
    ctx.translate(at.cx + (l.x || 0) * at.sx, at.cy - (l.y || 0) * at.sy);
    ctx.scale(at.sx / K, at.sy / K);
    if (l.rotate && l.type !== 'stripe') ctx.rotate((l.rotate * Math.PI) / 180);
    const h = size * K;
    if (l.type === 'stripe') {
      // bands across the front, slanted, long enough to run off both sides
      const cols = l.value.split(',').filter(Boolean);
      ctx.rotate(((l.rotate ?? -35) * Math.PI) / 180); // 0 = straight across
      const len = 9 * K; // all the way round the widest body
      cols.forEach((c, i) => {
        ctx.fillStyle = c;
        ctx.fillRect(-len / 2, (i - cols.length / 2) * h, len, h + 0.5);
      });
      ctx.restore();
      continue;
    }
    if (l.type === 'logo') {
      const v = l.value;
      if (v.startsWith('art:')) {
        ctx.scale(h / 100, h / 100);
        ctx.translate(-50, -50);
        ctx.shadowColor = 'transparent';
        const draw = ART[v.slice(4) as keyof typeof ART];
        if (draw && !at.glow && SEWN.has(v.slice(4))) sewn(ctx, draw);
        draw?.(ctx, !!at.glow);
      } else if (v.startsWith('emoji:')) {
        ctx.font = `${h}px 'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(v.slice(6), 0, h * 0.06);
      } else if (v.startsWith('image:')) {
        const src = v.slice(6);
        let img = images.get(src);
        if (!img) {
          img = new Image();
          img.onload = () => onLater?.();
          img.src = src;
          images.set(src, img);
        }
        if (img.complete && img.naturalWidth) {
          const w = (h * img.naturalWidth) / img.naturalHeight;
          ctx.drawImage(img, -w / 2, -h / 2, w, h);
        }
      } else {
        ctx.scale(h / 48, h / 48);
        ctx.translate(-24, -24);
        ctx.fillStyle = ctx.strokeStyle = color;
        if (v === 'mark:hollo') {
          ctx.lineWidth = 3.6;
          ctx.lineCap = ctx.lineJoin = 'round';
          ctx.stroke(new Path2D(HOLLO_DOOR));
          ctx.fill(new Path2D(HOLLO_STAR));
        } else {
          const d = v.startsWith('path:') ? v.slice(5) : MARK_PATHS[v.slice(5)];
          if (d) {
            try {
              const shape = new Path2D(d);
              if (l.outline) {
                // a gap round the shape in another colour (usually the cloth's): lets one letter
                // cross over another, as in an interlocked monogram
                ctx.save();
                ctx.shadowColor = 'transparent';
                ctx.strokeStyle = l.outline;
                ctx.lineWidth = 1.8;
                ctx.lineJoin = 'miter';
                ctx.stroke(shape);
                ctx.restore();
              }
              ctx.fill(shape, 'nonzero');
            } catch {
              /* a path the browser can't read draws nothing */
            }
          }
        }
      }
    } else {
      const font = l.font || (l.type === 'number' ? 'block' : 'rounded');
      // the cap height of these faces is ~0.72 of the font size
      const px = h / 0.72;
      ctx.font = (FONTS[font] || FONTS.block).replace('{px}', px.toFixed(1));
      if (font === 'condensed') ctx.scale(CONDENSE, 1);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      const draw = (s: string, x: number, y: number) => {
        if (l.outline) {
          ctx.strokeStyle = l.outline;
          ctx.lineWidth = px * 0.16;
          ctx.strokeText(s, x, y);
        }
        ctx.fillStyle = color;
        ctx.fillText(s, x, y);
      };
      if (l.arc && l.type === 'text' && l.value.length > 1) {
        // an arch: letters along a circle whose bend grows with arc
        const total = ctx.measureText(l.value).width * 1.04;
        const R = total / (l.arc * 1.6);
        const chars = [...l.value];
        let a = -total / R / 2;
        for (const ch of chars) {
          const w = ctx.measureText(ch).width * 1.04;
          const mid = a + w / R / 2;
          ctx.save();
          ctx.translate(Math.sin(mid) * R, R - Math.cos(mid) * R);
          ctx.rotate(mid);
          draw(ch, 0, 0);
          ctx.restore();
          a += w / R;
        }
      } else {
        draw(l.value, 0, 0);
      }
      if (typeof document !== 'undefined' && document.fonts && onLater && font !== 'block') {
        const spec = ctx.font;
        if (!document.fonts.check(spec)) document.fonts.load(spec).then(() => onLater()).catch(() => undefined);
      }
    }
    ctx.restore();
  }
}
