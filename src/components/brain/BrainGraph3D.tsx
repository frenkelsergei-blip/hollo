/**
 * BrainGraph3D — Hollo's "second brain" as an interactive 3D constellation.
 *
 * A thin React wrapper around `3d-force-graph` (three.js). The user ("me") sits at the core, topic
 * hubs orbit on an inner shell and memories form a glowing outer shell, clustered near their hub.
 * 'related' links (similar meaning) are faint curved threads; selecting a node flies the camera to
 * it and highlights its neighbourhood.
 *
 * Performance notes (~500 nodes): memories are a single sprite each; dimming/highlighting mutates
 * materials in place (no re-digest); only selection changes touch link particles.
 */
import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import ForceGraph3D, { type ForceGraph3DInstance } from '3d-force-graph';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { BrainGraph, MemoryCategory } from '../../types/hollo';

// ---------------------------------------------------------------------------------------
// Categories & palette (exported so the page legend uses the exact same colors)
// ---------------------------------------------------------------------------------------

export const CATEGORY_ORDER: MemoryCategory[] = [
  'identity',
  'family',
  'work',
  'projects',
  'routine',
  'preferences',
  'health',
  'interests',
  'goals',
  'other',
];

export const CATEGORY_LABEL: Record<MemoryCategory, string> = {
  identity: 'Who you are',
  family: 'Family & people',
  work: 'Work',
  projects: 'Projects',
  routine: 'Routine & places',
  preferences: 'Preferences',
  health: 'Health & fitness',
  interests: 'Interests & hobbies',
  goals: 'Goals',
  other: 'Other',
};

export interface BrainThemeColors {
  accent: string;
  accent2: string;
  text: string;
  bg: 'dark' | 'light';
  /** Studio look: quiet paper, solid ink/tomato/sage/sand/lilac dots, thin rules — no glow, no nebula. */
  flat?: boolean;
  /** Companion look (Ember / Lantern): glowing topic clusters, solid cores, readable labels. */
  companion?: boolean;
}

/** Studio palette per topic (day / night) — the concept's ink, tomato, sage, sand and lilac family. */
const STUDIO_PALETTE: Record<'light' | 'dark', Record<MemoryCategory, string>> = {
  light: {
    identity: '#b64232',
    family: '#6f9a5d',
    work: '#3a332d',
    projects: '#c08a2e',
    routine: '#8a6f9a',
    preferences: '#c46e4e',
    health: '#4f7a5a',
    interests: '#655070',
    goals: '#8a6a2f',
    other: '#9a8f84',
  },
  dark: {
    identity: '#ffab97',
    family: '#a9c79a',
    work: '#f5ece1',
    projects: '#ebca8e',
    routine: '#d6bfe6',
    preferences: '#e8a283',
    health: '#8fbf9c',
    interests: '#b9a2c9',
    goals: '#d3b57d',
    other: '#8f8378',
  },
};

/** Companion palette per topic (Ember day / Lantern night): warm, distinct hues that glow on paper and on espresso. */
const COMPANION_PALETTE: Record<'light' | 'dark', Record<MemoryCategory, string>> = {
  // Day: clear jewel tones that hold their colour on warm paper (ink-deep, never neon)
  light: {
    identity: '#d9623a',
    family: '#4f9a52',
    work: '#3d73c2',
    projects: '#d0861a',
    routine: '#7a5cc4',
    preferences: '#d24e6e',
    health: '#14958a',
    interests: '#b04e9e',
    goals: '#a9821f',
    other: '#8c7d6e',
  },
  dark: {
    identity: '#ff9a6b',
    family: '#9fd58e',
    work: '#8fb8ff',
    projects: '#ffc65c',
    routine: '#c4a6ff',
    preferences: '#ff8fb0',
    health: '#6fe0cc',
    interests: '#f0a0e0',
    goals: '#f2cf7a',
    other: '#bfae9e',
  },
};

const SRGB = THREE.SRGBColorSpace;

/** The dotted shell sits just outside the notes, so they read as lying on its surface. */
const SHELL_SCALE = 1.05;

export type BrainGraphLayout = 'brain' | 'network';

/** How the graph is drawn: the person picks these under Display. */
export type BrainGraphTone = 'hollo' | 'soft' | 'ocean' | 'mono';
export interface BrainGraphDisplay {
  /** 'vivid': glowing dots and topic clouds; 'calm': plain dots, faint glows, quieter threads. */
  glow: 'vivid' | 'calm';
  tone: BrainGraphTone;
  /** Names on the graph: every note, only topics (notes on hover / when picked), or none. */
  labels: 'all' | 'topics' | 'none';
  links: boolean;
  /** The brain's dotted membrane, the inner haze and the topic clouds. */
  dust: boolean;
  stars: boolean;
}
export const DEFAULT_GRAPH_DISPLAY: BrainGraphDisplay = { glow: 'vivid', tone: 'hollo', labels: 'all', links: true, dust: true, stars: true };

/** Ocean: cool blues, teals and violets, for a quieter, colder look. */
const OCEAN_PALETTE: Record<'light' | 'dark', Record<MemoryCategory, string>> = {
  light: {
    identity: '#2f6fb0',
    family: '#2a8c86',
    work: '#4457b8',
    projects: '#1f86a8',
    routine: '#6a5bb8',
    preferences: '#3f9ac2',
    health: '#2e8f6e',
    interests: '#7a64b0',
    goals: '#3b7d9a',
    other: '#7f8a94',
  },
  dark: {
    identity: '#8cc4ff',
    family: '#7fe0d2',
    work: '#9fb0ff',
    projects: '#6fd0f0',
    routine: '#bba8ff',
    preferences: '#a5d8ff',
    health: '#86e3b8',
    interests: '#d0b4ff',
    goals: '#9ed6e8',
    other: '#a7b2bd',
  },
};

/**
 * The brain view's silhouette: how far the outline reaches along a unit direction (1 ≈ the base
 * radius). A head-like volume — longer front to back, a domed crown with a shallow groove down the
 * middle, narrowing towards the base — with soft folds, so it reads as a brain rather than a ball.
 */
const BRAIN_BUMPS: Array<[number, number, number, number, number]> = [
  // direction x, y, z, height, width: the two temporal lobes, the cerebellum's two halves, back and front swell
  [0.6, -0.5, 0.35, 0.6, 0.07],
  [-0.6, -0.5, 0.35, 0.6, 0.07],
  [0.3, -0.62, -0.7, 0.4, 0.05],
  [-0.3, -0.62, -0.7, 0.4, 0.05],
  [0, 0.1, -1, 0.08, 0.06],
  [0, 0.4, 0.9, 0.05, 0.15],
];

function brainExtent(x: number, y: number, z: number): number {
  const sy = y > 0 ? 0.95 : 0.42;
  let r = 1 / Math.sqrt((x / 0.8) ** 2 + (y / sy) ** 2 + (z / 1.12) ** 2);
  for (const [bx, by, bz, h, w] of BRAIN_BUMPS) r *= 1 + h * Math.exp(-((x - bx) ** 2 + (y - by) ** 2 + (z - bz) ** 2) / w);
  // the groove between the two hemispheres, over the top and down front and back
  r *= 1 - 0.16 * Math.exp(-(x * x) / 0.004) * Math.min(1, Math.max(0, y + 0.25) * 1.1 + 0.35 * Math.abs(z));
  // soft folds
  r *= 1 + 0.03 * Math.sin(10 * x + 5 * y) * Math.cos(8 * z - 3 * y) + 0.02 * Math.sin(14 * y + 6 * z);
  return r;
}

/** Companion by day: coloured dots with tinted glows, topic-coloured threads and an inked shell on warm paper. */
const isCalmDay = (t: BrainThemeColors) => !!t.companion && t.bg === 'light';
const DAY_MUTED_TEXT = '#6f5d4f';

/**
 * A harmonious palette anchored on the accent: 'identity' gets the accent hue itself, the others
 * walk around the color wheel in 160° steps (so neighbouring topics contrast), all with the same
 * saturation/lightness. 'Other' is a quiet, desaturated accent.
 */
export function categoryPalette(theme: BrainThemeColors): Record<MemoryCategory, string> {
  const light = theme.bg === 'light';
  if (theme.flat) return { ...STUDIO_PALETTE[theme.bg], identity: theme.accent, preferences: theme.accent2 };
  if (theme.companion) return { ...COMPANION_PALETTE[theme.bg], identity: theme.accent };
  const hsl = { h: 0, s: 0, l: 0 };
  new THREE.Color(theme.accent).getHSL(hsl, SRGB);
  const out = {} as Record<MemoryCategory, string>;
  const colored = CATEGORY_ORDER.filter((c) => c !== 'other');
  colored.forEach((c, i) => {
    const h = (hsl.h + ((i * 4) % colored.length) / colored.length) % 1;
    const col = new THREE.Color().setHSL(h, light ? 0.52 : 0.7, light ? 0.45 : 0.66, SRGB);
    out[c] = `#${col.getHexString(SRGB)}`;
  });
  out.other = `#${new THREE.Color().setHSL(hsl.h, light ? 0.12 : 0.16, light ? 0.5 : 0.7, SRGB).getHexString(SRGB)}`;
  return out;
}

/** The topic colours for a tone: Hollo's own, a softer pastel take on them, Ocean, or shades of the accent. */
export function tonePalette(theme: BrainThemeColors, tone: BrainGraphTone = 'hollo'): Record<MemoryCategory, string> {
  const base = categoryPalette(theme);
  if (tone === 'hollo' || theme.flat) return base;
  const light = theme.bg === 'light';
  if (tone === 'ocean') return { ...OCEAN_PALETTE[theme.bg] };
  const out = {} as Record<MemoryCategory, string>;
  if (tone === 'soft') {
    // the same hues, washed towards the paper so nothing shouts
    for (const c of CATEGORY_ORDER) out[c] = mixHex(base[c], light ? '#c9b8a6' : '#e8dccf', light ? 0.38 : 0.42);
    return out;
  }
  // mono: one hue (the accent), topics told apart by lightness and a slight drift in hue
  const hsl = { h: 0, s: 0, l: 0 };
  new THREE.Color(theme.accent).getHSL(hsl, SRGB);
  CATEGORY_ORDER.forEach((c, i) => {
    const step = (i % 5) / 4;
    const h = (hsl.h + (i % 2 ? 0.025 : -0.02) + 1) % 1;
    const l = light ? 0.3 + step * 0.26 : 0.56 + step * 0.26;
    out[c] = `#${new THREE.Color().setHSL(h, c === 'other' ? 0.12 : light ? 0.6 : 0.75, l, SRGB).getHexString(SRGB)}`;
  });
  return out;
}

type GraphNode = BrainGraph['nodes'][number];

/** Category of a node (category hubs may only carry it in their id, e.g. "cat:work"). */
export function nodeCategory(n: Pick<GraphNode, 'id' | 'category'>): MemoryCategory | undefined {
  if (n.category) return n.category;
  const m = /^(?:cat|category)[:/_-](.+)$/.exec(n.id);
  if (m && (CATEGORY_ORDER as string[]).includes(m[1])) return m[1] as MemoryCategory;
  return undefined;
}

// ---------------------------------------------------------------------------------------
// Internal types
// ---------------------------------------------------------------------------------------

type BNode = GraphNode & {
  x?: number;
  y?: number;
  z?: number;
  vx?: number;
  vy?: number;
  vz?: number;
  fx?: number;
  fy?: number;
  fz?: number;
};

type BLink = {
  source: string | BNode;
  target: string | BNode;
  kind: 'category' | 'related' | 'part';
  strength?: number;
  __curveRot?: number;
};

type FG = ForceGraph3DInstance<BNode, BLink>;

type FadeMaterial = THREE.SpriteMaterial | THREE.MeshBasicMaterial;

interface Part {
  obj: THREE.Object3D;
  mat: FadeMaterial;
  baseOpacity: number;
  baseScale: number;
}

interface NodeRec {
  id: string;
  type: GraphNode['type'];
  color: string;
  size: number;
  group: THREE.Group;
  parts: Part[];
  label?: Part;
  labelText: string;
  /** Whether emphasis wants the label shown (the declutter pass may still hide it). */
  labelWant?: boolean;
  /** Emphasis level, used to rank labels when they collide. */
  level?: Level;
}

interface LinkRec {
  link: BLink;
  mat: THREE.LineBasicMaterial;
  baseOpacity: number;
}

type Level = 'focus' | 'near' | 'match' | 'normal' | 'dim';

const LEVEL_FX: Record<Level, { op: number; scale: number }> = {
  focus: { op: 1.25, scale: 1.7 },
  near: { op: 1.15, scale: 1.22 },
  match: { op: 1.2, scale: 1.55 },
  normal: { op: 1, scale: 1 },
  dim: { op: 0.1, scale: 0.85 },
};

export interface BrainGraph3DHandle {
  /** Fly back out so the whole brain is in view. */
  resetView: () => void;
}

export interface BrainGraph3DProps {
  graph: BrainGraph;
  selectedId?: string | null;
  onSelect: (id: string | null) => void;
  highlightCategory?: MemoryCategory | 'all';
  search?: string;
  themeColors: BrainThemeColors;
  /** 'brain': notes fill a brain-shaped volume with topic regions; 'network': the classic free-floating constellation. */
  layout?: BrainGraphLayout;
  /** Gentle idle rotation (default on; always off with reduced motion). */
  autoRotate?: boolean;
  /** Glow, colour tone and which layers show. */
  display?: BrainGraphDisplay;
  /** Pixels on the right covered by an overlay (the detail drawer): the view's centre shifts left to stay visible. */
  insetRight?: number;
  className?: string;
  style?: React.CSSProperties;
}

// ---------------------------------------------------------------------------------------
// Small three.js helpers
// ---------------------------------------------------------------------------------------

const isReducedMotion = () =>
  typeof document !== 'undefined' && document.documentElement.dataset.motion === 'reduced';

const endId = (end: string | BNode) => (typeof end === 'object' ? end.id : end);

function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

function radialTexture(stops: Array<[number, number]>): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  stops.forEach(([at, a]) => g.addColorStop(at, `rgba(255,255,255,${a})`));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = SRGB;
  return tex;
}

function ringTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - 16, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - 16, 0, Math.PI * 2);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = SRGB;
  return tex;
}

const RTL_RE = /[֐-׿؀-ۿיִ-﷿ﹰ-﻿]/;

function truncate(s: string, n: number) {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

/** Crisp text label as a sprite (canvas texture). Anchored at its top-centre. */
function makeLabel(
  text: string,
  color: string,
  theme: BrainThemeColors,
  worldHeight: number,
  weight = 600,
  /** Optional quieter second line under the name (a topic's note count). */
  sub?: { text: string; color: string }
): { sprite: THREE.Sprite; mat: THREE.SpriteMaterial; tex: THREE.CanvasTexture; lines: number } {
  const fontPx = 44;
  const subPx = 30;
  const fontFamily =
    getComputedStyle(document.documentElement).getPropertyValue('--font-ui').trim() ||
    '-apple-system, BlinkMacSystemFont, sans-serif';
  const font = `${weight} ${fontPx}px ${fontFamily}`;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  ctx.font = font;
  const padX = 22;
  const subFont = `600 ${subPx}px ${fontFamily}`;
  let w = Math.ceil(ctx.measureText(text).width + padX * 2);
  if (sub) {
    ctx.font = subFont;
    w = Math.max(w, Math.ceil(ctx.measureText(sub.text).width + padX * 2));
  }
  const lineH = Math.ceil(fontPx * 1.7);
  const h = sub ? Math.ceil(lineH + subPx * 1.15) : lineH;
  canvas.width = Math.max(8, w);
  canvas.height = h;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = RTL_RE.test(text) ? 'rtl' : 'ltr';
  const light = theme.bg === 'light';
  const draw = (t: string, f: string, col: string, y: number) => {
    ctx.font = f;
    ctx.save();
    if (light || theme.flat) {
      // a soft paper-coloured backing keeps text readable over threads, without a hard outline
      ctx.lineJoin = 'round';
      ctx.lineWidth = 9;
      ctx.strokeStyle = light ? (theme.flat ? 'rgba(255,253,248,0.94)' : 'rgba(253,247,240,0.86)') : 'rgba(41,37,31,0.94)';
      ctx.strokeText(t, canvas.width / 2, y);
    } else {
      ctx.shadowColor = 'rgba(0,0,0,0.85)';
      ctx.shadowBlur = 14;
    }
    ctx.fillStyle = col;
    ctx.fillText(t, canvas.width / 2, y);
    ctx.restore();
  };
  draw(text, font, color, lineH / 2);
  if (sub) draw(sub.text, subFont, sub.color, lineH - fontPx * 0.12 + subPx * 0.5);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = SRGB;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  // Labels never catch clicks: hidden ones did, so a click near a dot opened a different note
  sprite.raycast = () => undefined;
  sprite.center.set(0.5, 1);
  sprite.scale.set((worldHeight * canvas.width) / h, worldHeight, 1);
  sprite.renderOrder = 20;
  return { sprite, mat, tex, lines: h / lineH };
}

function mixHex(a: string, b: string, t: number): string {
  return `#${new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()}`;
}

/** Points on a Fibonacci sphere — the faint "atmosphere" around the brain. */
function fibonacciSphere(count: number): Float32Array {
  const arr = new Float32Array(count * 3);
  const phi = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (i / (count - 1)) * 2;
    const r = Math.sqrt(1 - y * y);
    const th = phi * i;
    arr[i * 3] = Math.cos(th) * r;
    arr[i * 3 + 1] = y;
    arr[i * 3 + 2] = Math.sin(th) * r;
  }
  return arr;
}

/** Pushes nodes toward a sphere of a given radius around the origin (d3 custom force). */
function shellForce(radiusFor: (n: BNode) => number | null, strengthFor: (n: BNode) => number) {
  let nodes: BNode[] = [];
  const force = (alpha: number) => {
    for (const n of nodes) {
      const r = radiusFor(n);
      if (r == null || n.x == null || n.y == null || n.z == null) continue;
      const d = Math.sqrt(n.x * n.x + n.y * n.y + n.z * n.z) || 1e-6;
      const k = ((r - d) / d) * strengthFor(n) * alpha;
      n.vx = (n.vx || 0) + n.x * k;
      n.vy = (n.vy || 0) + n.y * k;
      n.vz = (n.vz || 0) + n.z * k;
    }
  };
  force.initialize = (ns: BNode[]) => {
    nodes = ns;
  };
  return force;
}

/**
 * Moves the camera, tolerating a bug in the graph library: starting a camera move while another is
 * still animating throws ("remove is not a function") and drops the new move. When that happens the
 * running move is left to finish and the new one is made right after it.
 */
let cameraBusyUntil = 0;
function moveCamera(move: (duration: number) => void, duration: number) {
  const now = performance.now();
  const run = () => {
    try {
      move(duration);
      cameraBusyUntil = performance.now() + duration;
    } catch {
      window.setTimeout(() => {
        try {
          move(duration);
        } catch {
          /* ignore */
        }
      }, Math.max(60, cameraBusyUntil - performance.now() + 30));
    }
  };
  if (now < cameraBusyUntil) window.setTimeout(run, cameraBusyUntil - now + 30);
  else run();
}

// ---------------------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------------------

export const BrainGraph3D = forwardRef<BrainGraph3DHandle, BrainGraph3DProps>(function BrainGraph3D(
  { graph, selectedId = null, onSelect, highlightCategory = 'all', search = '', themeColors, layout = 'brain', autoRotate = true, display = DEFAULT_GRAPH_DISPLAY, insetRight = 0, className, style },
  ref
) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const fgRef = useRef<FG | null>(null);
  const [hoverLabel, setHoverLabel] = useState<{ text: string; color: string; kind: string } | null>(null);

  // Live inputs read by long-lived three.js callbacks
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const themeRef = useRef(themeColors);
  themeRef.current = themeColors;
  const layoutRef = useRef<BrainGraphLayout>(layout);
  layoutRef.current = layout;
  const isBrain = () => layoutRef.current === 'brain';
  const autoRotateRef = useRef(autoRotate);
  autoRotateRef.current = autoRotate;
  const insetRef = useRef(insetRight);
  insetRef.current = insetRight;
  const displayRef = useRef(display);
  displayRef.current = display;
  const calm = () => displayRef.current.glow === 'calm';
  /** The band of the canvas the title and the legend leave free (labels outside it are hidden). */
  const bandRef = useRef({ top: 0, bottom: Infinity });
  const starsRef = useRef<THREE.Points | null>(null);
  /** Small brains: every note carries its name, not only the hovered one. */
  const allLabelsRef = useRef(false);
  /** One soft colour cloud per topic, following the centre of that topic's notes. */
  const nebulaRef = useRef<Map<MemoryCategory, { sprite: THREE.Sprite; mat: THREE.SpriteMaterial; ids: string[] }>>(new Map());
  const nebulaGroupRef = useRef<THREE.Group | null>(null);
  /** Companion labels keep the same on-screen size at any zoom (rescaled when the canvas resizes). */
  const screenLabels = useRef<Array<{ sprite: THREE.Sprite; px: number; aspect: number }>>([]);
  const screenLabelKey = useRef('');
  const labelSize = useRef(new WeakMap<THREE.Object3D, { px: number; aspect: number }>());
  const declutterAt = useRef(0);
  /** Makes a label a fixed number of CSS pixels tall (text ≈ px / 1.7), whatever the camera distance. */
  const pinLabelSize = (sprite: THREE.Sprite, mat: THREE.SpriteMaterial, textPx: number, lines = 1) => {
    if (!themeRef.current.companion) return;
    mat.sizeAttenuation = false;
    const aspect = sprite.scale.x / sprite.scale.y;
    const px = textPx * 1.7 * lines;
    screenLabels.current.push({ sprite, px, aspect });
    labelSize.current.set(sprite, { px, aspect });
    screenLabelKey.current = '';
  };
  const selectedRef = useRef<string | null>(selectedId);
  const hoverRef = useRef<string | null>(null);
  const filterRef = useRef<{ category: MemoryCategory | 'all'; search: string }>({ category: highlightCategory, search });

  // Scene bookkeeping
  const nodeRecs = useRef(new Map<string, NodeRec>());
  const linkRecs = useRef(new Map<BLink, LinkRec>());
  const nodeById = useRef(new Map<string, BNode>());
  const adjacency = useRef(new Map<string, Set<string>>());
  const paletteRef = useRef<Record<MemoryCategory, string>>(tonePalette(themeColors, display.tone));
  const buildResources = useRef<Array<{ dispose: () => void }>>([]);
  const shared = useRef<{
    glowDark?: THREE.CanvasTexture;
    glowLight?: THREE.CanvasTexture;
    halo?: THREE.CanvasTexture;
    ring?: THREE.CanvasTexture;
    sphere?: THREE.SphereGeometry;
  }>({});
  const radiiRef = useRef({ mem: 160, cat: 70 });
  /** Sphere layout: each topic owns a region of the shell, centred on this unit direction. */
  const anchorsRef = useRef(new Map<MemoryCategory, THREE.Vector3>());
  /** Topic each node belongs to (entities borrow it from the note they hang off). */
  const homeCatRef = useRef(new Map<string, MemoryCategory>());
  const catCountRef = useRef(new Map<MemoryCategory, number>());
  /** Repaints the dust shell in the topic colours (set by the mount effect, called on every rebuild). */
  const paintShellRef = useRef<(() => void) | null>(null);
  const relatedCountRef = useRef(0);
  const ringRef = useRef<THREE.Sprite | null>(null);
  const shellRef = useRef<THREE.Points | null>(null);
  const meRef = useRef<{ halo?: THREE.Object3D; haloScale: number } | null>(null);
  /** Padding (px, top and bottom) for fitting the graph into the band between the title and the legend. */
  const fitPadRef = useRef(30);
  const interaction = useRef({ active: false, last: 0, hovering: false, fittedOnce: false, userMoved: false, fitUntil: 0, fitAt: 0 });
  const emphasisRef = useRef<{ focus: string | null; near: Set<string>; active: Set<string> | null; searching: boolean; matches: number }>({
    focus: null,
    near: new Set(),
    active: null,
    searching: false,
    matches: 0,
  });

  // ---------- emphasis (dim / highlight) ----------

  const computeEmphasis = () => {
    const focus = selectedRef.current || hoverRef.current;
    const near = focus ? adjacency.current.get(focus) || new Set<string>() : new Set<string>();
    const { category, search: q } = filterRef.current;
    const query = q.trim().toLowerCase();
    let active: Set<string> | null = null;
    let matches = 0;
    if (category !== 'all' || query) {
      active = new Set();
      for (const n of nodeById.current.values()) {
        if (n.type === 'me') {
          if (!query) active.add(n.id);
          continue;
        }
        const catOk = category === 'all' || nodeCategory(n) === category;
        const qOk =
          !query ||
          n.label.toLowerCase().includes(query) ||
          (n.content ? n.content.toLowerCase().includes(query) : false);
        if (catOk && qOk) {
          active.add(n.id);
          if (query) matches++;
        }
      }
    }
    emphasisRef.current = { focus, near, active, searching: !!query, matches };
  };

  const levelOf = (id: string): Level => {
    const e = emphasisRef.current;
    if (e.focus) {
      if (id === e.focus) return 'focus';
      if (e.near.has(id)) return 'near';
      // while only hovering, keep filtered matches readable
      if (!selectedRef.current && e.active && e.active.has(id)) return e.searching ? 'match' : 'normal';
      return 'dim';
    }
    if (e.active) {
      if (!e.active.has(id)) return 'dim';
      return e.searching ? 'match' : 'normal';
    }
    return 'normal';
  };

  const ensureMemoryLabel = (rec: NodeRec) => {
    if (rec.label) return rec.label;
    const theme = themeRef.current;
    const color = theme.flat ? theme.text : isCalmDay(theme) ? DAY_MUTED_TEXT : theme.bg === 'light' ? mixHex(rec.color, theme.text, 0.62) : mixHex(rec.color, '#ffffff', 0.6);
    const big = !!theme.companion;
    const { sprite, mat, tex } = makeLabel(truncate(rec.labelText, big ? 30 : 38), color, theme, big ? 4.6 : 3.4, big ? 550 : 500);
    sprite.position.set(0, -rec.size * (big ? 0.42 : 0.45), 0);
    pinLabelSize(sprite, mat, 11.5);
    rec.group.add(sprite);
    buildResources.current.push(mat, tex);
    rec.label = { obj: sprite, mat, baseOpacity: 0.95, baseScale: 1 };
    return rec.label;
  };

  const applyNodeEmphasis = (rec: NodeRec) => {
    const level = levelOf(rec.id);
    const fx = LEVEL_FX[level];
    rec.group.scale.setScalar(rec.type === 'me' ? 1 : fx.scale);
    for (const p of rec.parts) p.mat.opacity = Math.min(1, p.baseOpacity * fx.op);
    const e = emphasisRef.current;
    rec.level = level;
    if (rec.type === 'memory') {
      const show =
        level === 'focus' ||
        (level === 'near' && !!selectedRef.current) ||
        (level === 'match' && e.matches > 0 && e.matches <= 14) ||
        (displayRef.current.labels === 'all' && allLabelsRef.current && !e.focus && level !== 'dim');
      if (show) {
        const label = ensureMemoryLabel(rec);
        label.obj.visible = true;
        rec.labelWant = true;
        label.mat.opacity = level === 'focus' ? 1 : level === 'normal' ? 0.72 : 0.85;
      } else if (rec.label) {
        rec.label.obj.visible = false;
        rec.labelWant = false;
      }
    } else if (rec.label) {
      rec.label.obj.visible = true;
      // 'none' keeps only the picked node's name (and yours)
      rec.labelWant = level !== 'dim' && (displayRef.current.labels !== 'none' || level === 'focus' || rec.type === 'me');
      if (!rec.labelWant) rec.label.obj.visible = false;
      rec.label.mat.opacity = level === 'dim' ? 0.14 : rec.label.baseOpacity;
    }
  };

  const applyLinkEmphasis = (rec: LinkRec) => {
    const e = emphasisRef.current;
    const s = endId(rec.link.source);
    const t = endId(rec.link.target);
    let op = rec.baseOpacity;
    const hidden = !displayRef.current.links;
    if (e.focus) {
      if (s === e.focus || t === e.focus) op = rec.link.kind === 'related' ? 0.75 : 0.6;
      else op = hidden ? 0 : rec.baseOpacity * 0.12;
    } else if (hidden) {
      op = 0;
    } else if (e.active && (!e.active.has(s) || !e.active.has(t))) {
      op = rec.baseOpacity * 0.15;
    }
    rec.mat.opacity = op;
  };

  const applyEmphasis = () => {
    computeEmphasis();
    nodeRecs.current.forEach(applyNodeEmphasis);
    linkRecs.current.forEach(applyLinkEmphasis);
  };

  const refreshParticles = () => {
    const fg = fgRef.current;
    if (!fg) return;
    const reduced = isReducedMotion();
    const focus = selectedRef.current;
    const related = relatedCountRef.current;
    const ambient = related > 0 && related <= 220 && !themeRef.current.flat && !calm();
    fg.linkDirectionalParticles((l: BLink) => {
      if (reduced) return 0;
      if (!displayRef.current.links && !focus) return 0;
      if (focus && (endId(l.source) === focus || endId(l.target) === focus)) return l.kind === 'related' ? 3 : 2;
      if (!focus && ambient && (l.kind === 'related' || l.kind === 'part')) return 1; // neural pulses
      return 0;
    });
  };

  // ---------- object factories ----------

  const linkColor = (l: BLink): string => {
    const theme = themeRef.current;
    if (theme.flat) {
      // Thin pencil rules, with the secondary accent for related ideas.
      if (l.kind === 'related') return theme.accent2;
      return theme.bg === 'light' ? '#cbbfae' : '#5e5348';
    }
    if (l.kind === 'related') return theme.bg === 'light' ? mixHex(theme.accent2, theme.text, 0.25) : mixHex(theme.accent2, '#ffffff', 0.15);
    const s = nodeById.current.get(endId(l.source));
    const t = nodeById.current.get(endId(l.target));
    const other = s && s.type !== 'me' ? s : t;
    const cat = other ? nodeCategory(other) : undefined;
    return cat ? paletteRef.current[cat] : theme.accent;
  };

  const makeLinkMaterial = (l: BLink): THREE.LineBasicMaterial => {
    const existing = linkRecs.current.get(l);
    if (existing) return existing.mat;
    const light = themeRef.current.bg === 'light';
    const flat = !!themeRef.current.flat;
    const isMeLink = endId(l.source) === meIdOf() || endId(l.target) === meIdOf();
    const baseOpacity = isCalmDay(themeRef.current)
      ? l.kind === 'related'
        ? 0.3
        : isMeLink
          ? 0.26
          : 0.5
      : flat
      ? l.kind === 'related'
        ? 0.7
        : isMeLink
          ? 0.95
          : 0.8
      : l.kind === 'related'
        ? (light ? 0.2 : 0.14) + Math.min(1, l.strength ?? 0.5) * 0.14
        : isMeLink
          ? light
            ? 0.34
            : 0.3
          : light
            ? 0.22
            : 0.16;
    // Many threads would fog the globe over: the more there are, the fainter each one
    const crowd = (l.kind === 'related' ? Math.min(1, Math.sqrt(160 / Math.max(160, relatedCountRef.current))) : 1) * (calm() ? 0.6 : 1);
    const mat = new THREE.LineBasicMaterial({
      color: new THREE.Color(linkColor(l)),
      transparent: true,
      opacity: baseOpacity * crowd,
      depthWrite: false,
      blending: light || flat ? THREE.NormalBlending : THREE.AdditiveBlending,
    });
    buildResources.current.push(mat);
    const rec: LinkRec = { link: l, mat, baseOpacity: baseOpacity * crowd };
    linkRecs.current.set(l, rec);
    applyLinkEmphasis(rec);
    return mat;
  };

  const meIdOf = () => {
    for (const n of nodeById.current.values()) if (n.type === 'me') return n.id;
    return '';
  };

  const getShared = () => {
    const s = shared.current;
    if (!s.glowDark)
      s.glowDark = radialTexture([
        [0, 1],
        [0.1, 0.95],
        [0.24, 0.5],
        [0.5, 0.12],
        [1, 0],
      ]);
    if (!s.glowLight)
      s.glowLight = radialTexture([
        [0, 1],
        [0.26, 1],
        [0.36, 0.55],
        [0.6, 0.1],
        [1, 0],
      ]);
    if (!s.halo)
      s.halo = radialTexture([
        [0, 0.55],
        [0.35, 0.22],
        [0.7, 0.05],
        [1, 0],
      ]);
    if (!s.ring) s.ring = ringTexture();
    if (!s.sphere) s.sphere = new THREE.SphereGeometry(1, 24, 18);
    return s as Required<typeof s>;
  };

  const makeNodeObject = (n: BNode): THREE.Object3D => {
    const theme = themeRef.current;
    const light = theme.bg === 'light';
    const sh = getShared();
    const glowTex = light ? sh.glowLight : sh.glowDark;
    const blending = light ? THREE.NormalBlending : THREE.AdditiveBlending;
    const cat = nodeCategory(n);
    const color = n.type === 'me' ? theme.accent : cat ? paletteRef.current[cat] : theme.accent2;
    const group = new THREE.Group();
    const parts: Part[] = [];
    const res = buildResources.current;

    // Calm: the glows shrink to a faint tint around a solid dot
    const gk = calm() ? 0.32 : 1;
    const sprite = (tex: THREE.Texture, col: string, scale0: number, opacity0: number) => {
      const isGlow = tex !== sh.ring;
      const opacity = isGlow ? opacity0 * gk : opacity0;
      const scale = isGlow && calm() ? scale0 * 0.75 : scale0;
      const mat = new THREE.SpriteMaterial({
        map: tex,
        color: new THREE.Color(col),
        transparent: true,
        opacity,
        depthWrite: false,
        blending,
      });
      const s = new THREE.Sprite(mat);
      s.scale.set(scale, scale, 1);
      group.add(s);
      res.push(mat);
      parts.push({ obj: s, mat, baseOpacity: opacity, baseScale: scale });
      return s;
    };
    const core = (radius: number, col: string, opacity = 1) => {
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(col), transparent: true, opacity });
      const m = new THREE.Mesh(sh.sphere, mat);
      m.scale.setScalar(radius);
      group.add(m);
      res.push(mat);
      parts.push({ obj: m, mat, baseOpacity: opacity, baseScale: radius });
      return m;
    };

    /** A topic's name in small caps with its note count underneath, like a map label floating over its region. */
    const topicLabel = (node: BNode, _col: string, txt: string, subCol: string): Part => {
      const name = (node.label || (cat ? CATEGORY_LABEL[cat] : 'Topic')).toLocaleUpperCase();
      const count = cat ? catCountRef.current.get(cat) || 0 : 0;
      const lbl = makeLabel(name, txt, theme, 6.4, 700, count ? { text: `${count} ${count === 1 ? 'note' : 'notes'}`, color: subCol } : undefined);
      lbl.sprite.position.set(0, -5.2, 0);
      pinLabelSize(lbl.sprite, lbl.mat, 11.5, lbl.lines);
      group.add(lbl.sprite);
      res.push(lbl.mat, lbl.tex);
      return { obj: lbl.sprite, mat: lbl.mat, baseOpacity: 0.95, baseScale: 1 };
    };

    let size = 6;
    let label: Part | undefined;
    if (theme.flat) {
      // Studio: solid dots on paper — a thin outline ring for hubs, no glow sprites.
      const paper = light ? '#fffdf8' : '#29251f';
      const ringSprite = (col: string, scale: number, opacity: number) => {
        const mat = new THREE.SpriteMaterial({ map: sh.ring, color: new THREE.Color(col), transparent: true, opacity, depthWrite: false });
        const s = new THREE.Sprite(mat);
        s.scale.set(scale, scale, 1);
        group.add(s);
        res.push(mat);
        parts.push({ obj: s, mat, baseOpacity: opacity, baseScale: scale });
        return s;
      };
      if (n.type === 'me') {
        size = 14;
        const halo = ringSprite(theme.accent, 19, 0.45);
        core(5.2, theme.accent);
        meRef.current = { halo, haloScale: 19 };
        const lbl = makeLabel(n.label || 'You', theme.text, theme, 6.2, 650);
        lbl.sprite.position.set(0, -9, 0);
        group.add(lbl.sprite);
        res.push(lbl.mat, lbl.tex);
        label = { obj: lbl.sprite, mat: lbl.mat, baseOpacity: 1, baseScale: 1 };
      } else if (n.type === 'category') {
        size = 9;
        ringSprite(color, 11, 0.55);
        core(3, color);
        const lbl = makeLabel(n.label || (cat ? CATEGORY_LABEL[cat] : 'Topic'), theme.text, theme, 3.6, 600);
        lbl.sprite.position.set(0, -6.2, 0);
        group.add(lbl.sprite);
        res.push(lbl.mat, lbl.tex);
        label = { obj: lbl.sprite, mat: lbl.mat, baseOpacity: 0.95, baseScale: 1 };
      } else {
        const deg = adjacency.current.get(n.id)?.size || 1;
        size = 5.2 + Math.min(5, deg - 1) * 0.55 + (n.pinned ? 2.4 : 0);
        if (n.pinned) ringSprite(color, size * 0.95, 0.6);
        // invisible hit area so small dots stay easy to hover and click
        ringSprite(paper, size * 1.1, 0);
        core(size * 0.3, color);
      }
    } else if (isCalmDay(theme)) {
      // Day: coloured dots with a soft glow tinted like their topic — no white rims, no grey glow
      const plain = (tex: THREE.Texture, col: string, scale0: number, opacity0: number) => {
        const isGlow = tex !== sh.ring;
        const opacity = isGlow ? opacity0 * gk : opacity0;
        const scale = isGlow && calm() ? scale0 * 0.75 : scale0;
        const mat = new THREE.SpriteMaterial({ map: tex, color: new THREE.Color(col), transparent: true, opacity, depthWrite: false });
        const sp = new THREE.Sprite(mat);
        sp.scale.set(scale, scale, 1);
        group.add(sp);
        res.push(mat);
        parts.push({ obj: sp, mat, baseOpacity: opacity, baseScale: scale });
        return sp;
      };
      if (n.type === 'me') {
        size = 14;
        const halo = plain(sh.halo, theme.accent, 30, 0.24);
        core(4.6, theme.accent);
        meRef.current = { halo, haloScale: 30 };
        const lbl = makeLabel(n.label || 'You', theme.text, theme, 8.4, 650);
        lbl.sprite.position.set(0, -8, 0);
        pinLabelSize(lbl.sprite, lbl.mat, 15.5);
        group.add(lbl.sprite);
        res.push(lbl.mat, lbl.tex);
        label = { obj: lbl.sprite, mat: lbl.mat, baseOpacity: 1, baseScale: 1 };
      } else if (n.type === 'category') {
        size = 11;
        plain(sh.glowLight, color, 15, 0.3);
        core(3.1, color);
        label = topicLabel(n, color, mixHex(color, theme.text, 0.38), mixHex(color, DAY_MUTED_TEXT, 0.7));
      } else {
        const deg = adjacency.current.get(n.id)?.size || 1;
        size = (5.2 + Math.min(5, deg - 1) * 0.55 + (n.pinned ? 2.4 : 0)) * 1.05;
        if (n.pinned) plain(sh.ring, color, size * 1.05, 0.5);
        plain(sh.glowLight, color, size * 1.25, 0.26);
        core(size * 0.29, color);
      }
    } else if (n.type === 'me') {
      size = 14;
      sprite(sh.halo, theme.accent2, 92, light ? 0.22 : 0.3);
      const halo = sprite(glowTex, theme.accent, 40, light ? 0.55 : 0.95);
      core(5.6, light ? theme.accent : mixHex(theme.accent, '#ffffff', 0.55));
      meRef.current = { halo, haloScale: 40 };
      const lbl = makeLabel(n.label || 'You', light ? theme.text : '#ffffff', theme, theme.companion ? 8.4 : 6.2, 650);
      lbl.sprite.position.set(0, theme.companion ? -8 : -9, 0);
      pinLabelSize(lbl.sprite, lbl.mat, 15.5);
      group.add(lbl.sprite);
      res.push(lbl.mat, lbl.tex);
      label = { obj: lbl.sprite, mat: lbl.mat, baseOpacity: 1, baseScale: 1 };
    } else if (n.type === 'category') {
      size = theme.companion ? 11 : 9;
      if (theme.companion) sprite(sh.halo, color, 40, light ? 0.3 : 0.32);
      sprite(glowTex, color, theme.companion ? 22 : 22, light ? 0.5 : 0.6);
      core(theme.companion ? 3.4 : 3, light ? color : mixHex(color, '#ffffff', 0.35));
      const txt = light ? mixHex(color, theme.text, 0.5) : mixHex(color, '#ffffff', 0.35);
      if (theme.companion) label = topicLabel(n, color, txt, light ? mixHex(color, theme.text, 0.7) : mixHex(color, '#8f8378', 0.55));
      else {
        const lbl = makeLabel(n.label || (cat ? CATEGORY_LABEL[cat] : 'Topic'), txt, theme, 3.6, 650);
        lbl.sprite.position.set(0, -6.2, 0);
        group.add(lbl.sprite);
        res.push(lbl.mat, lbl.tex);
        label = { obj: lbl.sprite, mat: lbl.mat, baseOpacity: 0.92, baseScale: 1 };
      }
    } else {
      const deg = adjacency.current.get(n.id)?.size || 1;
      size = 5.2 + Math.min(5, deg - 1) * 0.55 + (n.pinned ? 2.4 : 0);
      if (n.pinned) sprite(sh.halo, color, size * 2.2, light ? 0.3 : 0.35);
      if (theme.companion) {
        size *= 1.15;
        sprite(glowTex, color, size * 1.9, light ? 0.55 : 0.7);
        core(size * (calm() ? 0.31 : 0.27), light ? color : mixHex(color, '#ffffff', 0.25));
      } else sprite(glowTex, light ? color : mixHex(color, '#ffffff', 0.12), size, light ? 0.88 : 0.95);
    }

    const rec: NodeRec = { id: n.id, type: n.type, color, size, group, parts, label, labelText: n.label || '' };
    nodeRecs.current.set(n.id, rec);
    applyNodeEmphasis(rec);
    return group;
  };

  /** Disposes everything created for the previous build (materials, label textures). */
  const disposeBuild = () => {
    buildResources.current.forEach((r) => {
      try {
        r.dispose();
      } catch {
        /* ignore */
      }
    });
    buildResources.current = [];
    nodeRecs.current.clear();
    linkRecs.current.clear();
    screenLabels.current = [];
    screenLabelKey.current = '';
    meRef.current = null;
  };

  const declutterLabels = () => {
    const fg = fgRef.current;
    if (!fg) return;
    const cam = fg.camera();
    const W = fg.width();
    const H = fg.height();
    const rank = (r: NodeRec) =>
      r.level === 'focus' ? 0 : r.type === 'me' ? 1 : r.level === 'near' || r.level === 'match' ? 2 : r.type === 'category' ? 3 : 4;
    const cands: Array<{ rec: NodeRec; rank: number; deg: number }> = [];
    nodeRecs.current.forEach((rec) => {
      if (rec.label && rec.labelWant) cands.push({ rec, rank: rank(rec), deg: adjacency.current.get(rec.id)?.size || 0 });
    });
    cands.sort((a, b) => a.rank - b.rank || b.deg - a.deg);
    const placed: Array<[number, number, number, number]> = [];
    const v = new THREE.Vector3();
    for (const { rec } of cands) {
      const obj = rec.label!.obj;
      const size = labelSize.current.get(obj);
      if (!size) {
        obj.visible = true;
        continue;
      }
      obj.getWorldPosition(v);
      v.project(cam);
      if (v.z > 1) {
        obj.visible = false;
        continue;
      }
      const sx = ((v.x + 1) / 2) * W;
      const sy = ((1 - v.y) / 2) * H;
      const scale = rec.group.scale.x;
      const h = size.px * scale * 0.62;
      const w = size.px * size.aspect * scale * 0.82;
      const box: [number, number, number, number] = [sx - w / 2, sy + size.px * scale * 0.18, sx + w / 2, sy + size.px * scale * 0.18 + h];
      const band = bandRef.current;
      // a name cut by the canvas edge or running under the title / legend is hidden (unless it's the picked one)
      const out = rec.level !== 'focus' && (box[0] < 4 || box[2] > W - 4 || box[1] - size.px * scale * 0.5 < band.top || box[3] > band.bottom);
      const hit = out || placed.some((p) => box[0] < p[2] && box[2] > p[0] && box[1] < p[3] && box[3] > p[1]);
      obj.visible = !hit;
      if (!hit) placed.push(box);
    }
  };

  /** Topic clouds: one large soft glow per topic, coloured like it, placed by the frame loop. */
  const buildNebulae = (nodes: BNode[]) => {
    const group = nebulaGroupRef.current;
    if (!group) return;
    nebulaRef.current.forEach((n) => {
      group.remove(n.sprite);
      n.mat.dispose();
    });
    nebulaRef.current.clear();
    const theme = themeRef.current;
    group.visible = !!theme.companion;
    if (!theme.companion) return;
    const light = theme.bg === 'light';
    const sh = getShared();
    const members = new Map<MemoryCategory, string[]>();
    for (const n of nodes) {
      if (n.type === 'me') continue;
      const c = nodeCategory(n);
      if (!c) continue;
      if (!members.has(c)) members.set(c, []);
      members.get(c)!.push(n.id);
    }
    members.forEach((ids, c) => {
      const mat = new THREE.SpriteMaterial({
        map: light ? sh.halo : sh.glowDark,
        color: new THREE.Color(paletteRef.current[c]),
        transparent: true,
        opacity: 0,
        depthWrite: false,
        depthTest: false,
        blending: light ? THREE.NormalBlending : THREE.AdditiveBlending,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.raycast = () => undefined;
      sprite.renderOrder = -10;
      group.add(sprite);
      nebulaRef.current.set(c, { sprite, mat, ids });
    });
  };

  /**
   * Sphere layout: "you" sit at the core, every topic gets its own region of a shell around you
   * (directions spread evenly over the sphere), and its notes settle on the shell around that
   * region's centre. Topic hubs are pinned on the shell; new notes start inside their region.
   */
  const layoutSphere = (nodes: BNode[], links: BLink[], R: number) => {
    const home = new Map<string, MemoryCategory>();
    for (const n of nodes) {
      if (n.type === 'me') continue;
      const c = nodeCategory(n);
      if (c) home.set(n.id, c);
    }
    // Entities and other topic-less nodes join the topic of a neighbour
    for (let pass = 0; pass < 2; pass++)
      for (const l of links) {
        const s = endId(l.source);
        const t = endId(l.target);
        if (!home.has(s) && home.has(t) && nodeById.current.get(s)?.type !== 'me') home.set(s, home.get(t)!);
        if (!home.has(t) && home.has(s) && nodeById.current.get(t)?.type !== 'me') home.set(t, home.get(s)!);
      }
    homeCatRef.current = home;
    const counts = new Map<MemoryCategory, number>();
    for (const n of nodes) {
      if (n.type !== 'memory') continue;
      const c = home.get(n.id);
      if (c) counts.set(c, (counts.get(c) || 0) + 1);
    }
    catCountRef.current = counts;
    const cats = CATEGORY_ORDER.filter((c) => counts.has(c) || nodes.some((n) => n.type === 'category' && nodeCategory(n) === c));
    const dirs = fibonacciSphere(Math.max(2, cats.length));
    // Tilt the spiral so the first topics face the opening camera instead of sitting on the poles
    const tilt = new THREE.Euler(0.62, 0.35, 0);
    const anchors = new Map<MemoryCategory, THREE.Vector3>();
    cats.forEach((c, i) => anchors.set(c, new THREE.Vector3(dirs[i * 3], dirs[i * 3 + 1], dirs[i * 3 + 2]).applyEuler(tilt).normalize()));
    anchorsRef.current = anchors;
    const total = Math.max(1, Array.from(counts.values()).reduce((a, b) => a + b, 0));
    const tmpA = new THREE.Vector3();
    const tmpB = new THREE.Vector3();
    for (const n of nodes) {
      if (n.type === 'me') continue;
      const c = home.get(n.id);
      const a = c ? anchors.get(c) : undefined;
      if (!isBrain()) {
        // Classic view: hubs float freely again
        n.fx = n.fy = n.fz = undefined;
        continue;
      }
      if (n.type === 'category') {
        if (a) {
          const e = brainExtent(a.x, a.y, a.z) * R * 0.84;
          n.fx = n.x = a.x * e;
          n.fy = n.y = a.y * e;
          n.fz = n.z = a.z * e;
        }
        continue;
      }
      if (n.x != null) continue;
      // A point inside the topic's cap (its size follows how many notes the topic has)
      const share = c ? (counts.get(c) || 1) / total : 0.1;
      const cap = Math.min(1.05, Math.max(0.32, Math.sqrt(share) * 1.5));
      const base = a ? a.clone() : new THREE.Vector3(hash01(n.id) - 0.5, hash01(`${n.id}y`) - 0.5, hash01(`${n.id}z`) - 0.5).normalize();
      tmpA.set(Math.abs(base.y) < 0.9 ? 0 : 1, Math.abs(base.y) < 0.9 ? 1 : 0, 0).cross(base).normalize();
      tmpB.crossVectors(base, tmpA);
      const ang = Math.sqrt(hash01(`${n.id}r`)) * cap;
      const th = hash01(`${n.id}t`) * Math.PI * 2;
      const d = base
        .multiplyScalar(Math.cos(ang))
        .addScaledVector(tmpA, Math.sin(ang) * Math.cos(th))
        .addScaledVector(tmpB, Math.sin(ang) * Math.sin(th))
        .normalize();
      const e = brainExtent(d.x, d.y, d.z) * R * depthOf(n.id);
      n.x = d.x * e;
      n.y = d.y * e;
      n.z = d.z * e;
    }
  };

  /** How deep inside the brain a note sits (fraction of the outline): notes fill the volume, denser near the surface. */
  const depthOf = (id: string) => 0.5 + Math.sqrt(hash01(`${id}d`)) * 0.46;

  /** (Re)builds data + objects, keeping positions of nodes that already exist. */
  const rebuild = (data: BrainGraph, keepPositions: boolean) => {
    const fg = fgRef.current;
    if (!fg) return;
    paletteRef.current = tonePalette(themeRef.current, displayRef.current.tone);

    const prev = new Map<string, BNode>();
    if (keepPositions) fg.graphData().nodes.forEach((n) => prev.set(n.id, n));

    const nodes: BNode[] = data.nodes.map((n) => {
      const o: BNode = { ...n };
      const p = prev.get(n.id);
      if (p && p.x != null) {
        o.x = p.x;
        o.y = p.y;
        o.z = p.z;
      }
      if (n.type === 'me') {
        o.x = o.y = o.z = 0;
        o.fx = o.fy = o.fz = 0;
      }
      return o;
    });
    const ids = new Set(nodes.map((n) => n.id));
    const links: BLink[] = data.links
      .filter((l) => ids.has(l.source) && ids.has(l.target) && l.source !== l.target)
      .map((l) => ({ ...l, __curveRot: hash01(`${l.source}|${l.target}`) * Math.PI * 2 }));

    const adj = new Map<string, Set<string>>();
    links.forEach((l) => {
      const s = endId(l.source);
      const t = endId(l.target);
      if (!adj.has(s)) adj.set(s, new Set());
      if (!adj.has(t)) adj.set(t, new Set());
      adj.get(s)!.add(t);
      adj.get(t)!.add(s);
    });
    adjacency.current = adj;
    relatedCountRef.current = links.filter((l) => l.kind === 'related' || l.kind === 'part').length;
    nodeById.current = new Map(nodes.map((n) => [n.id, n]));

    const memCount = nodes.filter((n) => n.type === 'memory').length;
    const mem = 80 + Math.sqrt(Math.max(1, memCount)) * 9.5;
    radiiRef.current = { mem, cat: isBrain() ? mem * 0.84 : mem * (themeRef.current.companion ? 0.56 : 0.42) };
    layoutSphere(nodes, links, mem);
    if (shellRef.current) {
      shellRef.current.scale.setScalar(mem * SHELL_SCALE);
      shellRef.current.visible = isBrain() && !themeRef.current.flat && displayRef.current.dust;
    }
    paintShellRef.current?.();
    fg.d3Force('charge')?.distanceMax(isBrain() ? mem * 0.8 : 600);

    disposeBuild();
    allLabelsRef.current = !!themeRef.current.companion && memCount <= 36;
    buildNebulae(nodes);
    computeEmphasis();

    // New accessor identities force three-forcegraph to recreate node/link objects.
    fg.nodeThreeObject((n: BNode) => makeNodeObject(n))
      .linkMaterial((l: BLink) => makeLinkMaterial(l))
      .graphData({ nodes, links });
    refreshParticles();
  };

  /**
   * Frames the whole graph, centred, in the band the title, legend and drawer leave free. Fits the
   * nodes' bounding sphere (tighter than the library's box fit, which sized to the box's corners
   * and left the graph small), looking from where the camera already is.
   */
  const fitView = (duration: number) => {
    const fg = fgRef.current;
    if (!fg) return;
    const pts = fg.graphData().nodes.filter((n) => n.x != null);
    if (!pts.length) return;
    const min = new THREE.Vector3(Infinity, Infinity, Infinity);
    const max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
    for (const n of pts) {
      min.min(new THREE.Vector3(n.x, n.y || 0, n.z || 0));
      max.max(new THREE.Vector3(n.x, n.y || 0, n.z || 0));
    }
    const center = min.clone().add(max).multiplyScalar(0.5);
    let r = 1;
    for (const n of pts) r = Math.max(r, Math.hypot(n.x! - center.x, (n.y || 0) - center.y, (n.z || 0) - center.z));
    const cam = fg.camera() as THREE.PerspectiveCamera;
    const H = Math.max(1, fg.height());
    const W = Math.max(1, fg.width());
    const tanV = Math.tan(((cam.fov || 40) * Math.PI) / 360);
    const bandH = Math.max(H * 0.35, H - fitPadRef.current * 2);
    // leave room at the sides for the names of the outermost notes
    const bandW = Math.max(W * 0.35, W - insetRef.current - (W < 600 ? 96 : 120));
    const half = Math.min(Math.atan((tanV * bandH) / H), Math.atan((tanV * bandW) / H));
    // a little tighter than the full sphere: it is a flattened brain, and edge names hide rather than spill
    const dist = (r / Math.sin(half)) * 0.94 + 12;
    const controls = fg.controls() as OrbitControls;
    const dir = cam.position.clone().sub(controls.target);
    if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1);
    dir.normalize();
    const pos = center.clone().addScaledVector(dir, dist);
    fg.cameraPosition({ x: pos.x, y: pos.y, z: pos.z }, { x: center.x, y: center.y, z: center.z }, duration);
  };

  // ---------- mount: create the graph ----------

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const reduced = isReducedMotion();

    const fg = new ForceGraph3D(host, {
      controlType: 'orbit',
      rendererConfig: { antialias: true, alpha: true, powerPreference: 'high-performance' },
    }) as unknown as FG;
    fgRef.current = fg;

    const rect = host.getBoundingClientRect();
    fg.width(Math.max(1, rect.width))
      .height(Math.max(1, rect.height))
      .backgroundColor('rgba(0,0,0,0)')
      .showNavInfo(false)
      .enableNodeDrag(false)
      .nodeLabel(() => '')
      .nodeId('id')
      .linkWidth(0)
      .linkOpacity(0.3)
      .linkCurvature((l: BLink) => (l.kind === 'related' ? 0.32 : l.kind === 'part' ? 0.2 : 0.08))
      .linkCurveRotation((l: BLink) => l.__curveRot || 0)
      .linkDirectionalParticleWidth((l: BLink) => (l.kind === 'related' ? 1.3 : 1))
      .linkDirectionalParticleSpeed((l: BLink) => 0.003 + Math.min(1, l.strength ?? 0.5) * 0.004)
      .linkDirectionalParticleColor((l: BLink) => linkColor(l))
      .linkDirectionalParticleResolution(6)
      .warmupTicks(140)
      .cooldownTime(7000)
      .d3AlphaDecay(0.035)
      .d3VelocityDecay(0.38);

    const renderer = fg.renderer();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);

    // Forces: core → topic shell → memory shell
    const isMeLink = (l: BLink) => {
      const s = nodeById.current.get(endId(l.source));
      const t = nodeById.current.get(endId(l.target));
      return s?.type === 'me' || t?.type === 'me';
    };
    fg.d3Force('center', null);
    fg.d3Force('link')
      ?.distance((l: BLink) => {
        const { mem, cat } = radiiRef.current;
        if (!isBrain()) {
          if (l.kind === 'related') return mem * 0.22;
          if (l.kind === 'part') return mem * 0.13;
          return isMeLink(l) ? cat : mem - cat;
        }
        if (l.kind === 'related') return mem * 0.3;
        if (l.kind === 'part') return mem * 0.12;
        return isMeLink(l) ? cat : mem * 0.3;
      })
      .strength((l: BLink) => {
        if (!isBrain()) {
          if (l.kind === 'related') return 0.03 + Math.min(1, l.strength ?? 0.5) * 0.08;
          if (l.kind === 'part') return 0.7;
          return isMeLink(l) ? 0.9 : 0.45;
        }
        if (l.kind === 'related') return 0.004 + Math.min(1, l.strength ?? 0.5) * 0.01;
        if (l.kind === 'part') return 0.5;
        return isMeLink(l) ? 0 : 0.22;
      });
    fg.d3Force('charge')
      ?.strength((n: BNode) =>
        isBrain() ? (n.type === 'me' ? 0 : n.type === 'category' ? -40 : -26) : n.type === 'me' ? -60 : n.type === 'category' ? -140 : -22
      )
      .distanceMax(600);
    // Brain: every note sits at its own depth inside the outline. Network: topic shell → memory shell.
    fg.d3Force(
      'shell',
      shellForce(
        (n) => {
          if (n.type === 'me') return null;
          const { mem, cat } = radiiRef.current;
          if (!isBrain()) return n.type === 'memory' ? mem : n.type === 'category' ? cat : null;
          if (n.x == null) return null;
          const d = Math.hypot(n.x, n.y || 0, n.z || 0) || 1;
          return brainExtent(n.x / d, (n.y || 0) / d, (n.z || 0) / d) * mem * depthOf(n.id);
        },
        (n) => (isBrain() ? (n.type === 'category' ? 0 : 0.5) : n.type === 'category' ? 0.35 : 0.14)
      )
    );
    fg.d3Force('region', (() => {
      let nodes: BNode[] = [];
      const force = (alpha: number) => {
        if (!isBrain()) return;
        const R = radiiRef.current.mem;
        for (const n of nodes) {
          if (n.type === 'me' || n.type === 'category' || n.x == null) continue;
          const c = homeCatRef.current.get(n.id);
          const a = c ? anchorsRef.current.get(c) : undefined;
          if (!a) continue;
          const k = 0.07 * alpha;
          const e = brainExtent(a.x, a.y, a.z) * R * 0.8;
          n.vx = (n.vx || 0) + (a.x * e - n.x) * k;
          n.vy = (n.vy || 0) + (a.y * e - (n.y || 0)) * k;
          n.vz = (n.vz || 0) + (a.z * e - (n.z || 0)) * k;
        }
      };
      force.initialize = (ns: BNode[]) => {
        nodes = ns;
      };
      return force;
    })());

    // The shell: a fine dust of points on a sphere around you, tinted by the topic region it
    // sits over, a thinner haze of dust inside it, and a soft rim so it reads as a globe.
    const sh = getShared();
    const light0 = themeRef.current.bg === 'light';
    let seed = 1337;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const SHELL_POINTS = 4200;
    const shellPos = fibonacciSphere(SHELL_POINTS);
    for (let i = 0; i < SHELL_POINTS; i++) {
      // the outline of the brain, a little thick so it reads as a soft membrane, not a wire
      const k = (0.975 + rnd() * 0.05) * brainExtent(shellPos[i * 3], shellPos[i * 3 + 1], shellPos[i * 3 + 2]);
      shellPos[i * 3] *= k;
      shellPos[i * 3 + 1] *= k;
      shellPos[i * 3 + 2] *= k;
    }
    const shellGeo = new THREE.BufferGeometry();
    shellGeo.setAttribute('position', new THREE.BufferAttribute(shellPos, 3));
    shellGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(SHELL_POINTS * 3), 3));
    const shellMat = new THREE.PointsMaterial({
      size: 1.6,
      map: light0 ? sh.glowLight : sh.glowDark,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      sizeAttenuation: true,
    });
    const shell = new THREE.Points(shellGeo, shellMat);
    shell.raycast = () => undefined;
    shell.scale.setScalar(radiiRef.current.mem * SHELL_SCALE);
    const DUST_POINTS = 450;
    const dustPos = new Float32Array(DUST_POINTS * 3);
    for (let i = 0; i < DUST_POINTS; i++) {
      const u = rnd() * 2 - 1;
      const phi = rnd() * Math.PI * 2;
      const sq = Math.sqrt(1 - u * u);
      const dx = sq * Math.cos(phi);
      const dz = sq * Math.sin(phi);
      const rr = (0.3 + Math.cbrt(rnd()) * 0.64) * brainExtent(dx, u, dz);
      dustPos[i * 3] = rr * dx;
      dustPos[i * 3 + 1] = rr * u;
      dustPos[i * 3 + 2] = rr * dz;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    dustGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(DUST_POINTS * 3), 3));
    const dustMat = new THREE.PointsMaterial({
      size: 1.1,
      map: light0 ? sh.glowLight : sh.glowDark,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      sizeAttenuation: true,
    });
    const dust = new THREE.Points(dustGeo, dustMat);
    dust.raycast = () => undefined;
    shell.add(dust);
    // Aura: one wide, soft glow behind the brain, so it floats in light instead of on a flat card
    const rimCanvas = document.createElement('canvas');
    rimCanvas.width = rimCanvas.height = 256;
    {
      const ctx = rimCanvas.getContext('2d')!;
      const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
      [[0, 0.55], [0.3, 0.34], [0.55, 0.13], [0.8, 0.03], [1, 0]].forEach(([at, al]) => g.addColorStop(at, `rgba(255,255,255,${al})`));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 256, 256);
    }
    const rimTex = new THREE.CanvasTexture(rimCanvas);
    rimTex.colorSpace = SRGB;
    const rimMat = new THREE.SpriteMaterial({ map: rimTex, transparent: true, depthWrite: false, depthTest: false, fog: false });
    const rim = new THREE.Sprite(rimMat);
    rim.raycast = () => undefined;
    rim.renderOrder = -30;
    rim.scale.set(3.4, 3.4, 1);
    shell.add(rim);

    // Far dust: a sparse field of tiny specks far behind the brain (both views), for depth
    const STARS = 900;
    const starPos = new Float32Array(STARS * 3);
    for (let i = 0; i < STARS; i++) {
      const u = rnd() * 2 - 1;
      const phi = rnd() * Math.PI * 2;
      const rr = 4 + rnd() * 5;
      const sq = Math.sqrt(1 - u * u);
      starPos[i * 3] = rr * sq * Math.cos(phi);
      starPos[i * 3 + 1] = rr * u;
      starPos[i * 3 + 2] = rr * sq * Math.sin(phi);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, transparent: true, depthWrite: false, fog: false });
    const stars = new THREE.Points(starGeo, starMat);
    stars.raycast = () => undefined;
    stars.renderOrder = -40;
    stars.visible = displayRef.current.stars;
    starsRef.current = stars;
    fg.scene().add(stars);

    paintShellRef.current = () => {
      const theme = themeRef.current;
      const light = theme.bg === 'light';
      const blending = light ? THREE.NormalBlending : THREE.AdditiveBlending;
      const q = displayRef.current.glow === 'calm';
      for (const [m, op, size] of [
        [shellMat, light ? 0.95 : 0.9, light ? 2.7 : 2.9],
        [dustMat, light ? 0.32 : 0.36, light ? 2 : 2.2],
      ] as const) {
        m.map = light ? sh.glowLight : sh.glowDark;
        m.opacity = op * (q ? 0.55 : 1);
        m.size = size * (q ? 0.8 : 1);
        m.blending = blending;
        m.needsUpdate = true;
      }
      rimMat.color.set(light ? mixHex(theme.accent, '#f3c9a8', 0.55) : mixHex(theme.accent, theme.accent2 || theme.accent, 0.5));
      rimMat.opacity = (light ? 0.22 : 0.16) * (q ? 0.35 : 1);
      rimMat.blending = blending;
      rimMat.needsUpdate = true;
      starMat.color.set(light ? '#a8917c' : '#e9dccd');
      starMat.opacity = (light ? 0.45 : 0.55) * (q ? 0.6 : 1);
      starMat.size = light ? 1.5 : 1.7;
      starMat.blending = blending;
      starMat.needsUpdate = true;
      stars.scale.setScalar(radiiRef.current.mem);
      // Each point takes the colour of the topic region under it, fading to a quiet neutral between regions
      const neutral = new THREE.Color(light ? '#cbb8a5' : '#6a574a');
      const fog = fg.scene().fog as THREE.Fog | null;
      if (fog) fog.color.set(light ? '#fcf3e9' : '#160f0c');
      const anchors = Array.from(anchorsRef.current.entries()).map(([c, v]) => ({ v, col: new THREE.Color(paletteRef.current[c]) }));
      const tmp = new THREE.Vector3();
      const mix = new THREE.Color();
      for (const geo of [shellGeo, dustGeo]) {
        const pos = geo.getAttribute('position') as THREE.BufferAttribute;
        const col = geo.getAttribute('color') as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i++) {
          tmp.set(pos.getX(i), pos.getY(i), pos.getZ(i)).normalize();
          let wsum = 0;
          let best = -1;
          mix.setRGB(0, 0, 0);
          for (const a of anchors) {
            const d = tmp.dot(a.v);
            best = Math.max(best, d);
            const w = Math.pow(Math.max(0, d), 6);
            if (w <= 0) continue;
            wsum += w;
            mix.r += a.col.r * w;
            mix.g += a.col.g * w;
            mix.b += a.col.b * w;
          }
          if (wsum > 0) mix.multiplyScalar(1 / wsum);
          else mix.copy(neutral);
          const f = Math.min(1, Math.max(0, (best - (light ? 0.15 : 0.3)) / 0.45));
          mix.lerp(neutral, 1 - f);
          col.setXYZ(i, mix.r, mix.g, mix.b);
        }
        col.needsUpdate = true;
      }
    };
    shell.visible = !themeRef.current.flat && displayRef.current.dust;
    shellRef.current = shell;
    fg.scene().add(shell);
    // Depth: the far side of the shell fades into the stage, so it reads as a globe you look into
    fg.scene().fog = new THREE.Fog(light0 ? '#fcf3e9' : '#160f0c', 100, 600);

    const nebulaGroup = new THREE.Group();
    nebulaGroupRef.current = nebulaGroup;
    fg.scene().add(nebulaGroup);

    // Selection ring
    const ringMat = new THREE.SpriteMaterial({
      map: sh.ring,
      color: new THREE.Color(themeRef.current.accent),
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      depthTest: false,
      blending: light0 || themeRef.current.flat ? THREE.NormalBlending : THREE.AdditiveBlending,
    });
    const ring = new THREE.Sprite(ringMat);
    ring.visible = false;
    ring.renderOrder = 30;
    ringRef.current = ring;
    fg.scene().add(ring);

    // Controls & idle auto-rotation
    const controls = fg.controls() as OrbitControls;
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.rotateSpeed = 0.6;
    controls.zoomSpeed = 0.9;
    controls.autoRotateSpeed = 0.45;
    controls.minDistance = 20;
    controls.maxDistance = 2400;
    const onStart = () => {
      interaction.current.active = true;
      interaction.current.userMoved = true;
    };
    const onEnd = () => {
      interaction.current.active = false;
      interaction.current.last = performance.now();
    };
    controls.addEventListener('start', onStart);
    controls.addEventListener('end', onEnd);

    // Interaction
    fg.onNodeHover((node: BNode | null) => {
      hoverRef.current = node ? node.id : null;
      interaction.current.hovering = !!node;
      if (!node) interaction.current.last = performance.now();
      if (node) {
        const cat = nodeCategory(node);
        setHoverLabel({
          text: node.label || (cat ? CATEGORY_LABEL[cat] : ''),
          color: node.type === 'me' ? themeRef.current.accent : cat ? paletteRef.current[cat] : themeRef.current.accent2,
          kind: node.type === 'me' ? 'You' : node.type === 'category' ? 'Topic' : node.type === 'entity' ? 'Person or thing' : cat ? CATEGORY_LABEL[cat] : 'Note',
        });
      } else setHoverLabel(null);
      if (!selectedRef.current) applyEmphasis();
    })
      .onNodeClick((node: BNode) => {
        lastNodeClick = performance.now();
        onSelectRef.current(node.id);
      })
      .onBackgroundClick(() => onSelectRef.current(null))
      .onEngineStop(() => {
        if (!interaction.current.fittedOnce && !interaction.current.userMoved && !selectedRef.current) {
          interaction.current.fittedOnce = true;
          moveCamera((d) => fitView(d), isReducedMotion() ? 0 : 900);
        }
      });

    const onPointerMove = (e: PointerEvent) => {
      const tip = tooltipRef.current;
      if (!tip) return;
      const r = host.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      const flip = x > r.width - 240;
      tip.style.transform = `translate(${flip ? x - 14 : x + 16}px, ${y + 16}px) translateX(${flip ? '-100%' : '0'})`;
    };
    host.addEventListener('pointermove', onPointerMove);

    // The graph library drops a click when the pointer moved even one pixel while pressed (it
    // counts as orbiting the camera). A short press that barely moved over a dot is a click.
    let lastNodeClick = 0;
    let press: { x: number; y: number; at: number; node: string | null } | null = null;
    const onPointerDown = (e: PointerEvent) => {
      press = { x: e.clientX, y: e.clientY, at: performance.now(), node: hoverRef.current };
    };
    const onPointerUp = (e: PointerEvent) => {
      const p = press;
      press = null;
      if (!p?.node) return;
      const moved = Math.hypot(e.clientX - p.x, e.clientY - p.y);
      if (moved < 1 || moved > 8 || performance.now() - p.at > 600) return;
      const node = p.node;
      window.setTimeout(() => {
        if (performance.now() - lastNodeClick > 150) onSelectRef.current(node);
      }, 0);
    };
    host.addEventListener('pointerdown', onPointerDown);
    host.addEventListener('pointerup', onPointerUp);

    // Resize with container
    const ro = new ResizeObserver((entries) => {
      const cr = entries[0]?.contentRect;
      if (!cr || cr.width < 2 || cr.height < 2) return;
      fg.width(cr.width).height(cr.height);
    });
    ro.observe(host);

    // Per-frame touches: auto-rotate gating, core pulse, selection ring, slow atmosphere drift
    let raf = 0;
    let viewOff = 0;
    let appliedOff = 0;
    let viewOffY = 0;
    let appliedOffY = 0;
    let wantY = 0;
    let chromeAt = 0;
    let appliedW = 0;
    let appliedH = 0;
    // While the layout is still settling after opening (or after switching views), keep the whole
    // graph framed and centred, until the person moves the camera or picks a note
    interaction.current.fitUntil = performance.now() + 7000;
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      {
        const it0 = interaction.current;
        if (!it0.fittedOnce && !it0.userMoved && !selectedRef.current && t < it0.fitUntil && t - it0.fitAt > 800 && performance.now() > cameraBusyUntil) {
          it0.fitAt = t;
          moveCamera((d) => fitView(d), isReducedMotion() ? 0 : 500);
        }
      }
      const red = isReducedMotion();
      const it = interaction.current;
      const idle = !it.active && !it.hovering && t - it.last > 2800;
      controls.autoRotate = autoRotateRef.current && !red && idle;
      const me = meRef.current;
      if (me?.halo) {
        const k = red ? 1 : 1 + Math.sin(t / 900) * 0.07;
        me.halo.scale.set(me.haloScale * k, me.haloScale * k, 1);
      }
      if (!red) stars.rotation.y += 0.00008;
      const fog = fg.scene().fog as THREE.Fog | null;
      if (fog) {
        const camD = fg.camera().position.length();
        const R = radiiRef.current.mem;
        fog.near = Math.max(1, camD - R * 0.15);
        fog.far = camD + R * 3.2;
      }
      const sel = selectedRef.current;
      const n = sel ? nodeById.current.get(sel) : undefined;
      const rec = sel ? nodeRecs.current.get(sel) : undefined;
      if (n && rec && n.x != null) {
        ring.visible = true;
        ring.position.set(n.x, n.y || 0, n.z || 0);
        const base = rec.size * (rec.type === 'memory' ? 2.6 : rec.type === 'category' ? 2.2 : 3.2);
        const k = red ? 1 : 1 + Math.sin(t / 420) * 0.08;
        ring.scale.set(base * k, base * k, 1);
        ringMat.color.set(rec.color);
      } else ring.visible = false;

      // Topic clouds follow their notes; they fade when another topic is in focus
      if (nebulaRef.current.size) {
        const light = themeRef.current.bg === 'light';
        const filter = filterRef.current.category;
        const focusCat = n ? nodeCategory(n) : undefined;
        nebulaRef.current.forEach((neb, c) => {
          let cx = 0, cy = 0, cz = 0, k = 0;
          for (const id of neb.ids) {
            const m = nodeById.current.get(id);
            if (!m || m.x == null) continue;
            cx += m.x; cy += m.y || 0; cz += m.z || 0; k++;
          }
          if (!k) return;
          cx /= k; cy /= k; cz /= k;
          let spread = 0;
          for (const id of neb.ids) {
            const m = nodeById.current.get(id);
            if (!m || m.x == null) continue;
            spread = Math.max(spread, Math.hypot(m.x - cx, (m.y || 0) - cy, (m.z || 0) - cz));
          }
          neb.sprite.position.set(cx, cy, cz);
          const sc = Math.max(46, spread * 2.5 + 24);
          neb.sprite.scale.set(sc, sc, 1);
          let op = layoutRef.current === 'brain' ? (light ? 0.1 : 0.26) : light ? 0.07 : 0.2;
          if (calm()) op *= 0.3;
          if (!displayRef.current.dust) op = 0;
          if (filter !== 'all' && filter !== c) op *= 0.25;
          if (sel && focusCat && focusCat !== c) op *= 0.35;
          neb.mat.opacity += (op - neb.mat.opacity) * 0.08;
        });
      }

      // Fixed-size labels: rescale when the canvas height or the label set changes
      if (screenLabels.current.length) {
        const camP = fg.camera() as THREE.PerspectiveCamera;
        const hh = Math.max(1, fg.height());
        const key = `${hh}|${camP.fov}|${screenLabels.current.length}`;
        if (key !== screenLabelKey.current) {
          screenLabelKey.current = key;
          const unit = (2 * Math.tan(((camP.fov || 40) * Math.PI) / 360)) / hh;
          for (const l of screenLabels.current) l.sprite.scale.set(l.px * unit * l.aspect, l.px * unit, 1);
        }
      }

      // Declutter: when labels overlap on screen, keep the more important one (you > topics > notes)
      if (themeRef.current.companion && t - declutterAt.current > 140) {
        declutterAt.current = t;
        declutterLabels();
      }

      // Keep the graph centred in the part of the canvas the drawer, the title and the legend leave free
      if (t - chromeAt > 400) {
        chromeAt = t;
        const stage = host.closest('.brain-stage');
        const r = host.getBoundingClientRect();
        const head = stage?.querySelector('.brain-stage__head')?.getBoundingClientRect();
        const legend = stage?.querySelector('.brain-stage__legend')?.getBoundingClientRect();
        const top = head ? Math.max(0, head.bottom - r.top) : 0;
        const bottom = legend ? Math.min(r.height, legend.top - r.top) : r.height;
        // the free band's centre vs. the canvas centre (only when the band is a sensible size)
        bandRef.current = { top: top + 4, bottom: bottom - 4 };
        wantY = bottom - top > r.height * 0.35 ? -((top + bottom) / 2 - r.height / 2) : 0;
        // Fit the graph into that band, not the whole canvas, so it never runs under the title or legend
        fitPadRef.current = wantY !== 0 ? Math.max(24, (r.height - (bottom - top)) / 2 + 10) : 24;
      }
      const want = insetRef.current / 2;
      viewOff += (want - viewOff) * (red ? 1 : 0.12);
      if (Math.abs(want - viewOff) < 0.5) viewOff = want;
      viewOffY += (wantY - viewOffY) * (red ? 1 : 0.12);
      if (Math.abs(wantY - viewOffY) < 0.5) viewOffY = wantY;
      const cam = fg.camera() as THREE.PerspectiveCamera;
      const cw = fg.width();
      const chh = fg.height();
      if (viewOff !== appliedOff || viewOffY !== appliedOffY || cw !== appliedW || chh !== appliedH) {
        appliedOff = viewOff;
        appliedOffY = viewOffY;
        appliedW = cw;
        appliedH = chh;
        if (Math.abs(viewOff) < 0.5 && Math.abs(viewOffY) < 0.5) cam.clearViewOffset();
        else cam.setViewOffset(cw, chh, viewOff, viewOffY, cw, chh);
      }
    };
    raf = requestAnimationFrame(loop);

    // Initial camera, then data
    rebuild(graph, false);
    const { mem } = radiiRef.current;
    // Open from the side and a little above, where the brain's profile reads best
    fg.cameraPosition({ x: mem * 2.3, y: mem * 0.85, z: mem * 0.85 }, { x: 0, y: 0, z: 0 }, 0);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      host.removeEventListener('pointermove', onPointerMove);
      host.removeEventListener('pointerdown', onPointerDown);
      host.removeEventListener('pointerup', onPointerUp);
      controls.removeEventListener('start', onStart);
      controls.removeEventListener('end', onEnd);
      try {
        fg.scene().remove(shell);
        fg.scene().remove(stars);
        fg.scene().remove(ring);
        fg.scene().remove(nebulaGroup);
        fg.pauseAnimation();
        fg._destructor();
      } catch {
        /* ignore */
      }
      shellGeo.dispose();
      shellMat.dispose();
      dustGeo.dispose();
      dustMat.dispose();
      rimMat.dispose();
      rimTex.dispose();
      starGeo.dispose();
      starMat.dispose();
      paintShellRef.current = null;
      ringMat.dispose();
      nebulaRef.current.forEach((nb) => nb.mat.dispose());
      nebulaRef.current.clear();
      nebulaGroupRef.current = null;
      disposeBuild();
      const s = shared.current;
      s.glowDark?.dispose();
      s.glowLight?.dispose();
      s.halo?.dispose();
      s.ring?.dispose();
      s.sphere?.dispose();
      shared.current = {};
      try {
        renderer.dispose();
        renderer.forceContextLoss();
      } catch {
        /* ignore */
      }
      renderer.domElement.remove();
      host.innerHTML = '';
      fgRef.current = null;
      ringRef.current = null;
      shellRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- data & theme changes ----------

  const firstData = useRef(true);
  useEffect(() => {
    if (firstData.current) {
      firstData.current = false;
      return;
    }
    rebuild(graph, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph]);

  const themeKey = `${themeColors.accent}|${themeColors.accent2}|${themeColors.text}|${themeColors.bg}|${themeColors.flat ? 1 : 0}|${themeColors.companion ? 1 : 0}`;
  const firstTheme = useRef(true);
  useEffect(() => {
    if (firstTheme.current) {
      firstTheme.current = false;
      return;
    }
    const fg = fgRef.current;
    if (!fg) return;
    const light = themeColors.bg === 'light';
    // the shell's colours and blending are repainted by rebuild()
    if (shellRef.current) shellRef.current.visible = !themeColors.flat && layoutRef.current === 'brain' && displayRef.current.dust;
    if (ringRef.current) {
      ringRef.current.material.blending = light || themeColors.flat ? THREE.NormalBlending : THREE.AdditiveBlending;
      ringRef.current.material.needsUpdate = true;
    }
    rebuild({ nodes: fg.graphData().nodes.map(stripNode), links: currentLinks(fg) }, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themeKey]);

  // Tone and glow change colours and materials: rebuild in place
  const lookKey = `${display.tone}|${display.glow}`;
  const firstLook = useRef(true);
  useEffect(() => {
    if (firstLook.current) {
      firstLook.current = false;
      return;
    }
    const fg = fgRef.current;
    if (!fg) return;
    rebuild({ nodes: fg.graphData().nodes.map(stripNode), links: currentLinks(fg) }, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lookKey]);

  // Layers just show or hide
  const layerKey = `${display.labels}|${display.links}|${display.dust}|${display.stars}`;
  useEffect(() => {
    if (shellRef.current) shellRef.current.visible = !themeRef.current.flat && isBrain() && display.dust;
    if (starsRef.current) starsRef.current.visible = display.stars;
    applyEmphasis();
    refreshParticles();
    declutterAt.current = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layerKey]);

  // Switching between the brain and the classic network: lay everything out afresh and refit
  const firstLayout = useRef(true);
  useEffect(() => {
    if (firstLayout.current) {
      firstLayout.current = false;
      return;
    }
    const fg = fgRef.current;
    if (!fg) return;
    interaction.current.fittedOnce = false;
    interaction.current.userMoved = false;
    interaction.current.fitUntil = performance.now() + 7000;
    interaction.current.fitAt = 0;
    const nodes = fg.graphData().nodes.map(stripNode);
    rebuild({ nodes, links: currentLinks(fg) }, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout]);

  // ---------- selection, filter, search ----------

  useEffect(() => {
    selectedRef.current = selectedId;
    applyEmphasis();
    refreshParticles();
    const fg = fgRef.current;
    if (!fg || !selectedId) return;
    const n = nodeById.current.get(selectedId);
    if (!n || n.x == null) return;
    const pos = new THREE.Vector3(n.x, n.y || 0, n.z || 0);
    let dir = pos.clone();
    if (dir.lengthSq() < 1) {
      const controls = fg.controls() as OrbitControls;
      dir = fg.camera().position.clone().sub(controls.target);
    }
    dir.normalize();
    if (themeRef.current.companion && n.type !== 'me') {
      // Look at the node from a little to the side, so the centre ("you") doesn't hide behind it
      const side = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0));
      if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
      dir.add(side.normalize().multiplyScalar(0.75)).normalize();
    }
    const { mem } = radiiRef.current;
    let target = pos;
    let dist = n.type === 'me' ? mem * 1.9 : n.type === 'category' ? 120 : 72;
    if (themeRef.current.companion) {
      if (n.type === 'me') dist = mem * 2.6;
      else {
        // Frame the node together with its neighbours, in the part of the canvas the drawer leaves free
        const pts = [pos];
        adjacency.current.get(n.id)?.forEach((id) => {
          const m = nodeById.current.get(id);
          if (m && m.type !== 'me' && m.x != null) pts.push(new THREE.Vector3(m.x, m.y || 0, m.z || 0));
        });
        target = pts.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(pts.length);
        const r = Math.max(14, ...pts.map((p) => p.distanceTo(target)));
        const camP = fg.camera() as THREE.PerspectiveCamera;
        const tv = Math.tan(((camP.fov || 40) * Math.PI) / 360);
        const h = Math.max(1, fg.height());
        const visW = Math.max(160, fg.width() - insetRef.current);
        const t = Math.min(tv, (tv * visW) / h);
        dist = Math.min(mem * 2.6, Math.max(mem * 0.55, (r / t) * 1.25));
      }
    }
    const cam = target.clone().add(dir.multiplyScalar(dist));
    // nudge up a little so the node sits slightly above centre and its neighbours are visible
    cam.y += dist * 0.18;
    interaction.current.userMoved = true;
    interaction.current.last = performance.now();
    moveCamera((d) => fg.cameraPosition({ x: cam.x, y: cam.y, z: cam.z }, { x: target.x, y: target.y, z: target.z }, d), isReducedMotion() ? 0 : 1300);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  useEffect(() => {
    filterRef.current = { category: highlightCategory, search };
    applyEmphasis();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlightCategory, search]);

  useImperativeHandle(
    ref,
    () => ({
      resetView: () => {
        const fg = fgRef.current;
        if (!fg) return;
        interaction.current.last = performance.now();
        moveCamera((d) => fitView(d), isReducedMotion() ? 0 : 1000);
      },
    }),
    []
  );

  const light = themeColors.bg === 'light';
  const flat = !!themeColors.flat;

  return (
    <div className={`relative w-full h-full ${className || ''}`} style={style}>
      <div ref={hostRef} className="absolute inset-0" style={{ cursor: 'grab' }} />
      <div
        ref={tooltipRef}
        className="pointer-events-none absolute left-0 top-0 z-10 max-w-[260px] rounded-xl px-3 py-2 text-xs transition-opacity duration-150"
        style={{
          opacity: hoverLabel ? 1 : 0,
          ...(flat
            ? {
                background: 'var(--surface, var(--bg-panel))',
                border: '1px solid var(--rule, var(--border-subtle))',
                color: 'var(--ink, var(--text-primary))',
                boxShadow: 'var(--shadow-raised, none)',
              }
            : {
                background: light ? 'rgba(255,253,250,0.94)' : 'rgba(10,14,13,0.82)',
                border: themeColors.companion ? '0' : '1px solid var(--border-strong)',
                color: 'var(--text-primary)',
                backdropFilter: 'blur(14px)',
                WebkitBackdropFilter: 'blur(14px)',
                boxShadow: `0 10px 30px -12px var(--shadow-deep), 0 0 0 1px ${hoverLabel ? `${hoverLabel.color}22` : 'transparent'}`,
              }),
        }}
      >
        {hoverLabel && (
          <>
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider mb-0.5" style={{ color: 'var(--text-muted)' }}>
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: hoverLabel.color, boxShadow: flat ? undefined : `0 0 8px ${hoverLabel.color}` }} />
              {hoverLabel.kind}
            </div>
            <div dir="auto" className="font-medium leading-snug line-clamp-3">
              {hoverLabel.text}
            </div>
          </>
        )}
      </div>
    </div>
  );
});

// ---------- helpers for theme rebuilds ----------

function stripNode(n: BNode): GraphNode {
  return {
    id: n.id,
    label: n.label,
    type: n.type,
    category: n.category,
    content: n.content,
    source: n.source,
    pinned: n.pinned,
    createdAt: n.createdAt,
  };
}

function currentLinks(fg: FG): BrainGraph['links'] {
  return fg.graphData().links.map((l) => ({
    source: endId(l.source),
    target: endId(l.target),
    kind: l.kind,
    strength: l.strength,
  }));
}

export default BrainGraph3D;
