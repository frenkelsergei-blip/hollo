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

const SRGB = THREE.SRGBColorSpace;

/**
 * A harmonious palette anchored on the accent: 'identity' gets the accent hue itself, the others
 * walk around the color wheel in 160° steps (so neighbouring topics contrast), all with the same
 * saturation/lightness. 'Other' is a quiet, desaturated accent.
 */
export function categoryPalette(theme: BrainThemeColors): Record<MemoryCategory, string> {
  const light = theme.bg === 'light';
  if (theme.flat) return { ...STUDIO_PALETTE[theme.bg], identity: theme.accent, preferences: theme.accent2 };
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
  /** Gentle idle rotation (default on; always off with reduced motion). */
  autoRotate?: boolean;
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
  weight = 600
): { sprite: THREE.Sprite; mat: THREE.SpriteMaterial; tex: THREE.CanvasTexture } {
  const fontPx = 44;
  const fontFamily =
    getComputedStyle(document.documentElement).getPropertyValue('--font-ui').trim() ||
    '-apple-system, BlinkMacSystemFont, sans-serif';
  const font = `${weight} ${fontPx}px ${fontFamily}`;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  ctx.font = font;
  const padX = 22;
  const w = Math.ceil(ctx.measureText(text).width + padX * 2);
  const h = Math.ceil(fontPx * 1.7);
  canvas.width = Math.max(8, w);
  canvas.height = h;
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = RTL_RE.test(text) ? 'rtl' : 'ltr';
  const light = theme.bg === 'light';
  if (light || theme.flat) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = 10;
    ctx.strokeStyle = light ? (theme.flat ? 'rgba(255,253,248,0.94)' : 'rgba(255,252,248,0.92)') : 'rgba(41,37,31,0.94)';
    ctx.strokeText(text, canvas.width / 2, h / 2);
  } else {
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 14;
  }
  ctx.fillStyle = color;
  ctx.fillText(text, canvas.width / 2, h / 2);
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
  return { sprite, mat, tex };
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

// ---------------------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------------------

export const BrainGraph3D = forwardRef<BrainGraph3DHandle, BrainGraph3DProps>(function BrainGraph3D(
  { graph, selectedId = null, onSelect, highlightCategory = 'all', search = '', themeColors, autoRotate = true, className, style },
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
  const autoRotateRef = useRef(autoRotate);
  autoRotateRef.current = autoRotate;
  const selectedRef = useRef<string | null>(selectedId);
  const hoverRef = useRef<string | null>(null);
  const filterRef = useRef<{ category: MemoryCategory | 'all'; search: string }>({ category: highlightCategory, search });

  // Scene bookkeeping
  const nodeRecs = useRef(new Map<string, NodeRec>());
  const linkRecs = useRef(new Map<BLink, LinkRec>());
  const nodeById = useRef(new Map<string, BNode>());
  const adjacency = useRef(new Map<string, Set<string>>());
  const paletteRef = useRef<Record<MemoryCategory, string>>(categoryPalette(themeColors));
  const buildResources = useRef<Array<{ dispose: () => void }>>([]);
  const shared = useRef<{
    glowDark?: THREE.CanvasTexture;
    glowLight?: THREE.CanvasTexture;
    halo?: THREE.CanvasTexture;
    ring?: THREE.CanvasTexture;
    sphere?: THREE.SphereGeometry;
  }>({});
  const radiiRef = useRef({ mem: 160, cat: 70 });
  const relatedCountRef = useRef(0);
  const ringRef = useRef<THREE.Sprite | null>(null);
  const shellRef = useRef<THREE.Points | null>(null);
  const meRef = useRef<{ halo?: THREE.Object3D; haloScale: number } | null>(null);
  const interaction = useRef({ active: false, last: 0, hovering: false, fittedOnce: false, userMoved: false });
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
    const color = theme.flat ? theme.text : theme.bg === 'light' ? mixHex(rec.color, theme.text, 0.55) : mixHex(rec.color, '#ffffff', 0.55);
    const { sprite, mat, tex } = makeLabel(truncate(rec.labelText, 38), color, theme, 3.4, 500);
    sprite.position.set(0, -rec.size * 0.45, 0);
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
    if (rec.type === 'memory') {
      const show =
        level === 'focus' ||
        (level === 'near' && !!selectedRef.current) ||
        (level === 'match' && e.matches > 0 && e.matches <= 14);
      if (show) {
        const label = ensureMemoryLabel(rec);
        label.obj.visible = true;
        label.mat.opacity = level === 'focus' ? 1 : 0.85;
      } else if (rec.label) {
        rec.label.obj.visible = false;
      }
    } else if (rec.label) {
      rec.label.obj.visible = true;
      rec.label.mat.opacity = level === 'dim' ? 0.14 : rec.label.baseOpacity;
    }
  };

  const applyLinkEmphasis = (rec: LinkRec) => {
    const e = emphasisRef.current;
    const s = endId(rec.link.source);
    const t = endId(rec.link.target);
    let op = rec.baseOpacity;
    if (e.focus) {
      if (s === e.focus || t === e.focus) op = rec.link.kind === 'related' ? 0.75 : 0.6;
      else op = rec.baseOpacity * 0.12;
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
    const ambient = related > 0 && related <= 220 && !themeRef.current.flat;
    fg.linkDirectionalParticles((l: BLink) => {
      if (reduced) return 0;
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
    const baseOpacity = flat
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
    const mat = new THREE.LineBasicMaterial({
      color: new THREE.Color(linkColor(l)),
      transparent: true,
      opacity: baseOpacity,
      depthWrite: false,
      blending: light || flat ? THREE.NormalBlending : THREE.AdditiveBlending,
    });
    buildResources.current.push(mat);
    const rec: LinkRec = { link: l, mat, baseOpacity };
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

    const sprite = (tex: THREE.Texture, col: string, scale: number, opacity: number) => {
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
    } else if (n.type === 'me') {
      size = 14;
      sprite(sh.halo, theme.accent2, 92, light ? 0.22 : 0.3);
      const halo = sprite(glowTex, theme.accent, 40, light ? 0.55 : 0.95);
      core(5.6, light ? theme.accent : mixHex(theme.accent, '#ffffff', 0.55));
      meRef.current = { halo, haloScale: 40 };
      const lbl = makeLabel(n.label || 'You', light ? theme.text : '#ffffff', theme, 6.2, 650);
      lbl.sprite.position.set(0, -9, 0);
      group.add(lbl.sprite);
      res.push(lbl.mat, lbl.tex);
      label = { obj: lbl.sprite, mat: lbl.mat, baseOpacity: 1, baseScale: 1 };
    } else if (n.type === 'category') {
      size = 9;
      sprite(glowTex, color, 22, light ? 0.5 : 0.6);
      core(3, light ? color : mixHex(color, '#ffffff', 0.35));
      const txt = light ? mixHex(color, theme.text, 0.45) : mixHex(color, '#ffffff', 0.45);
      const lbl = makeLabel(n.label || (cat ? CATEGORY_LABEL[cat] : 'Topic'), txt, theme, 3.6, 600);
      lbl.sprite.position.set(0, -6.2, 0);
      group.add(lbl.sprite);
      res.push(lbl.mat, lbl.tex);
      label = { obj: lbl.sprite, mat: lbl.mat, baseOpacity: 0.92, baseScale: 1 };
    } else {
      const deg = adjacency.current.get(n.id)?.size || 1;
      size = 5.2 + Math.min(5, deg - 1) * 0.55 + (n.pinned ? 2.4 : 0);
      if (n.pinned) sprite(sh.halo, color, size * 2.2, light ? 0.3 : 0.35);
      sprite(glowTex, light ? color : mixHex(color, '#ffffff', 0.12), size, light ? 0.88 : 0.95);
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
    meRef.current = null;
  };

  /** (Re)builds data + objects, keeping positions of nodes that already exist. */
  const rebuild = (data: BrainGraph, keepPositions: boolean) => {
    const fg = fgRef.current;
    if (!fg) return;
    paletteRef.current = categoryPalette(themeRef.current);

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
    radiiRef.current = { mem, cat: mem * 0.42 };
    if (shellRef.current) shellRef.current.scale.setScalar(mem * 1.22);

    disposeBuild();
    computeEmphasis();

    // New accessor identities force three-forcegraph to recreate node/link objects.
    fg.nodeThreeObject((n: BNode) => makeNodeObject(n))
      .linkMaterial((l: BLink) => makeLinkMaterial(l))
      .graphData({ nodes, links });
    refreshParticles();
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
      .warmupTicks(70)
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
        if (l.kind === 'related') return mem * 0.22;
        if (l.kind === 'part') return mem * 0.13;
        return isMeLink(l) ? cat : mem - cat;
      })
      .strength((l: BLink) => {
        if (l.kind === 'related') return 0.03 + Math.min(1, l.strength ?? 0.5) * 0.08;
        if (l.kind === 'part') return 0.7;
        return isMeLink(l) ? 0.9 : 0.45;
      });
    fg.d3Force('charge')
      ?.strength((n: BNode) => (n.type === 'me' ? -60 : n.type === 'category' ? -140 : -22))
      .distanceMax(600);
    fg.d3Force(
      'shell',
      shellForce(
        (n) => (n.type === 'memory' ? radiiRef.current.mem : n.type === 'category' ? radiiRef.current.cat : null),
        (n) => (n.type === 'category' ? 0.35 : 0.14)
      )
    );

    // Atmosphere: faint dotted sphere around the brain
    const sh = getShared();
    const shellGeo = new THREE.BufferGeometry();
    shellGeo.setAttribute('position', new THREE.BufferAttribute(fibonacciSphere(520), 3));
    const light0 = themeRef.current.bg === 'light';
    const shellMat = new THREE.PointsMaterial({
      size: 2.2,
      map: light0 ? sh.glowLight : sh.glowDark,
      color: new THREE.Color(themeRef.current.accent),
      transparent: true,
      opacity: light0 ? 0.22 : 0.28,
      depthWrite: false,
      blending: light0 ? THREE.NormalBlending : THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    const shell = new THREE.Points(shellGeo, shellMat);
    shell.scale.setScalar(radiiRef.current.mem * 1.22);
    // Dust: a faint cloud of tiny points inside the sphere, so it feels like a living volume
    {
      const count = 900;
      const pos = new Float32Array(count * 3);
      let seed = 1337;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < count; i++) {
        const u = rnd() * 2 - 1;
        const phi = rnd() * Math.PI * 2;
        const rr = Math.cbrt(rnd()) * 0.95;
        const sq = Math.sqrt(1 - u * u);
        pos[i * 3] = rr * sq * Math.cos(phi);
        pos[i * 3 + 1] = rr * u;
        pos[i * 3 + 2] = rr * sq * Math.sin(phi);
      }
      const dustGeo = new THREE.BufferGeometry();
      dustGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const dust = new THREE.Points(
        dustGeo,
        new THREE.PointsMaterial({
          size: 1.1,
          map: light0 ? sh.glowLight : sh.glowDark,
          color: new THREE.Color(themeRef.current.accent2 || themeRef.current.accent),
          transparent: true,
          opacity: light0 ? 0.16 : 0.2,
          depthWrite: false,
          blending: light0 ? THREE.NormalBlending : THREE.AdditiveBlending,
          sizeAttenuation: true,
        })
      );
      shell.add(dust);
      // Nebula: big soft colour clouds drifting inside the sphere
      const pal = Object.values(paletteRef.current);
      for (let i = 0; i < 12; i++) {
        const mat = new THREE.SpriteMaterial({
          map: light0 ? sh.glowLight : sh.glowDark,
          color: new THREE.Color(pal[i % pal.length] || themeRef.current.accent),
          transparent: true,
          opacity: light0 ? 0.05 : 0.075,
          depthWrite: false,
          blending: light0 ? THREE.NormalBlending : THREE.AdditiveBlending,
        });
        const cloud = new THREE.Sprite(mat);
        const u = rnd() * 2 - 1;
        const phi = rnd() * Math.PI * 2;
        const rr = 0.25 + rnd() * 0.5;
        const sq = Math.sqrt(1 - u * u);
        cloud.position.set(rr * sq * Math.cos(phi), rr * u, rr * sq * Math.sin(phi));
        const sc = 0.55 + rnd() * 0.5;
        cloud.scale.set(sc, sc, 1);
        shell.add(cloud);
      }
    }
    shell.visible = !themeRef.current.flat;
    shellRef.current = shell;
    fg.scene().add(shell);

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
          fg.zoomToFit(isReducedMotion() ? 0 : 900, 30);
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
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      const red = isReducedMotion();
      const it = interaction.current;
      const idle = !it.active && !it.hovering && t - it.last > 2800;
      controls.autoRotate = autoRotateRef.current && !red && idle;
      if (!red) shell.rotation.y += 0.0004;
      const me = meRef.current;
      if (me?.halo) {
        const k = red ? 1 : 1 + Math.sin(t / 900) * 0.07;
        me.halo.scale.set(me.haloScale * k, me.haloScale * k, 1);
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
    };
    raf = requestAnimationFrame(loop);

    // Initial camera, then data
    rebuild(graph, false);
    const { mem } = radiiRef.current;
    fg.cameraPosition({ x: mem * 0.5, y: mem * 0.45, z: mem * 2.6 }, { x: 0, y: 0, z: 0 }, 0);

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
        fg.scene().remove(ring);
        fg.pauseAnimation();
        fg._destructor();
      } catch {
        /* ignore */
      }
      shellGeo.dispose();
      shellMat.dispose();
      ringMat.dispose();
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

  const themeKey = `${themeColors.accent}|${themeColors.accent2}|${themeColors.text}|${themeColors.bg}|${themeColors.flat ? 1 : 0}`;
  const firstTheme = useRef(true);
  useEffect(() => {
    if (firstTheme.current) {
      firstTheme.current = false;
      return;
    }
    const fg = fgRef.current;
    if (!fg) return;
    const light = themeColors.bg === 'light';
    const sh = getShared();
    if (shellRef.current) {
      const m = shellRef.current.material as THREE.PointsMaterial;
      m.color.set(themeColors.accent);
      m.map = light ? sh.glowLight : sh.glowDark;
      m.opacity = light ? 0.22 : 0.28;
      m.blending = light ? THREE.NormalBlending : THREE.AdditiveBlending;
      m.needsUpdate = true;
      shellRef.current.visible = !themeColors.flat;
    }
    if (ringRef.current) {
      ringRef.current.material.blending = light || themeColors.flat ? THREE.NormalBlending : THREE.AdditiveBlending;
      ringRef.current.material.needsUpdate = true;
    }
    rebuild({ nodes: fg.graphData().nodes.map(stripNode), links: currentLinks(fg) }, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themeKey]);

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
    const dist = n.type === 'me' ? radiiRef.current.mem * 1.9 : n.type === 'category' ? 120 : 72;
    const cam = pos.clone().add(dir.multiplyScalar(dist));
    // nudge up a little so the node sits slightly above centre and its neighbours are visible
    cam.y += dist * 0.18;
    interaction.current.userMoved = true;
    interaction.current.last = performance.now();
    fg.cameraPosition({ x: cam.x, y: cam.y, z: cam.z }, { x: pos.x, y: pos.y, z: pos.z }, isReducedMotion() ? 0 : 1300);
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
        fg.zoomToFit(isReducedMotion() ? 0 : 1000, 30);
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
                border: '1px solid var(--border-strong)',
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
