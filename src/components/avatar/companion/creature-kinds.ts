// Home: hollo-engine, characters/creature-kinds.ts. Change it there; the app and the games bring it over.
// (c) 2026 The Hollo authors. All rights reserved: see LICENSE-CHARACTERS.md in Hollo.
// @ts-nocheck — plain JS on the Companion's own rig, like companion.ts
/**
 * What makes each creature of the magnet world what it is: its name and home, its shape and colours, and the
 * ears, tail, wings or shell that grow on it. The figure itself, its face and its finish are Hollo's own.
 *
 *   look    a Companion look: silhouette, colour, finish and whatever it wears
 *   sculpt  (y, phi, c) => how far the body swells there: a snout or cheeks, part of one smooth form
 *   paint   (colour, y, phi, c) paints the body's markings
 *   ears, build   add painted forms on joints (see soft() in creature-parts.ts)
 *   height  how tall it stands in the world; head = how much of that rises above the body
 * An id never changes: children have already met these creatures.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { capsuleGeo, latheGeo, sphereGeo, steps, tubeGeo } from './geo';
import { stitches } from './moreWear';
import { cap, clamp, closeSeam, color, fade, lerp, line, patch, smoothstep, soft, tinted, toward } from './creature-parts';

const PI = Math.PI, TAU = PI * 2;
export const faceOf = (c) => c.shape.face * c.shape.H;
export const blend = (c, hex, k) => c.lerp(color(hex), clamp(k, 0, 1));
export const bell = (x, w) => Math.exp(-((x / w) ** 2));

/** A soft snout under the eyes, part of the body itself */
export const snout = ({ down = 0.18, h = 0.15, w = 0.2, out = 0.13 } = {}) => (y, phi, c) => (Math.abs(phi) > 1.5 ? 0 : out * bell(y - faceOf(c) + down, h) * bell(phi * c.radiusAt(y), w));
/** Fluffy cheeks at the sides of the face */
export const cheeks = (y, phi, c, out = 0.08, down = 0.17) => out * bell(y - faceOf(c) + down, 0.17) * bell(Math.abs(phi) - 1.15, 0.6);
/** A cream tummy that melts into the body */
export const tummy = (c, hex, y, phi, d, { at = 0.27, h = 0.29, w = 0.95 } = {}) => {
  const k = Math.hypot((y - at * d.shape.H) / (h * d.shape.H), phi / w);
  if (Math.abs(phi) < PI / 2) blend(c, hex, fade(k, 0.6, 1.02));
};
/** A small soft nose, half sunk in the snout */
export const nose = (d, { down = 0.12, w = 0.062, h = 0.046, hex = '#33202a', off = 0.012 } = {}) => {
  const g = sphereGeo(1, 22, 16), at = g.attributes.position;
  // wide above, narrow below
  for (let i = 0; i < at.count; i++) at.setX(i, at.getX(i) * (1 + 0.28 * at.getY(i)));
  g.scale(w, h, 0.042);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ color: hex, roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.35 }));
  const y = d.faceY - down;
  d.surface(y, 0, off, m.position);
  d.orientOn(m, y, 0);
  d.acc.add(m);
  return m;
};
const PINK = '#ffb3a6'; export const INK = '#33202a', CREAM = '#fff1de';
/** A patch of colour round each eye. x, y move it, turn tilts it, all in the body's own size */
export const eyePatches = (c, y, phi, d, hex, { w = 0.17, h = 0.2, x = 0.26, up = -0.01, turn = 0.35, soft = 0.12 } = {}) => {
  const px = Math.abs(phi) * d.radiusAt(y) - x, py = y - d.faceY - up, a = px * Math.cos(turn) + py * Math.sin(turn), b = py * Math.cos(turn) - px * Math.sin(turn);
  if (Math.abs(phi) < 1.6) blend(c, hex, fade(Math.hypot(a / w, b / h), 1 - soft, 1 + soft));
};
/** A pale snout with the mouth on it */
export const muzzle = (c, y, phi, d, hex, { w = 0.24, h = 0.17, down = 0.19 } = {}) => {
  if (Math.abs(phi) < 1.6) blend(c, hex, fade(Math.hypot((phi * d.radiusAt(y)) / w, (y - d.faceY + down) / h), 0.8, 1.08));
};
/** Round spots with soft edges: [direction, height, size, ...] in the body's own size */
export const spots = (c, y, phi, d, hex, list, k = 1) => {
  for (const [a, b, r] of list) {
    const turn = Math.abs(phi - a), far = Math.hypot(Math.min(turn, TAU - turn) * d.radiusAt(y), y - b);
    if (far < r + 0.04) blend(c, hex, k * fade(far, r - 0.035, r + 0.035));
  }
};
/** Evenly scattered spots on the back and the sides */
export const scattered = (n, H, { from = 1.25, low = 0.2, high = 0.85, r = 0.05, more = 0.02 } = {}) => Array.from({ length: n }, (_, i) => {
  const a = from + ((i * 0.7549) % 1) * (TAU - 2 * from);
  return [a > PI ? a - TAU : a, H * lerp(low, high, (i * 0.5698 + 0.2) % 1), r + more * ((i * 0.27) % 1)];
});
/** Bands across the back and the sides, none on the face */
const bands = (c, y, phi, hex, { n = 24, from = 0.75, thin = 0.35, shift = 0 } = {}) =>
  blend(c, hex, smoothstep(Math.sin(y * n + shift + 0.5 * Math.sin(phi * 2)), thin, thin + 0.25) * smoothstep(Math.abs(phi), from, from + 0.35));
/** A beak that opens when it talks. The mouth of the face stays hidden behind it */
export const beak = (d, { hex = '#f6a13c', w = 0.12, long = 0.17, down = 0.17 } = {}) => {
  d.mouth.mesh.visible = d.tongue.mesh.visible = false;
  const y = d.faceY - down, z = d.reach(y, 0) - 0.05;
  for (const [name, low] of [['beak', 0], ['jaw', 1]]) {
    const b = d.bone(name, 0, y, z);
    d.grow(b, soft({ path: line([0, low ? -0.03 : 0.012, 0], [0, low ? -0.045 : 0.012, long * 0.55], [0, low ? -0.04 : -0.035, long * (low ? 0.86 : 1.1)]), w: (t) => w * (1 - 0.55 * t) * (low ? 0.8 : 1), d: (t) => (low ? 0.03 : 0.06) * (1 - 0.4 * t), ends: [0.2, 0.35], base: hex }));
  }
};
const beakMoves = (d, { bones }) => { bones.jaw.rotation.x = 0.1 + d.p.mouthOpen * 0.7; };
/** A flat wing in place of an arm */
export const flipper = ({ base, tip = null, w = 0.13, long = 0.42, thick = 0.045 }) => (side) => soft({
  path: line([-side * 0.02, 0.05, 0.02], [side * 0.1, -long * 0.45, 0.03], [side * 0.15, -long, 0.02]), side: new THREE.Vector3(0, 0, 1), w: (t) => w * (0.8 + 0.4 * Math.sin(t * PI * 0.8)), d: thick, ends: [0.25, 0.45], base,
  paint: tip && ((t, f, x, c) => blend(c, tip, smoothstep(t, 0.55, 0.75))),
});
/** A bird's foot: one soft form with three toes */
export const birdFoot = (hex, wide = 0.15) => () => {
  const g = sphereGeo(1, 30, 14), at = g.attributes.position;
  for (let i = 0; i < at.count; i++) {
    const x = at.getX(i), z = at.getZ(i), a = Math.atan2(x, z), front = smoothstep(z, -0.3, 0.5), k = 1 + 0.2 * front * Math.cos(a * 5.2);
    at.setXYZ(i, x * k * wide * (1 + 0.25 * front), Math.max(-0.4, at.getY(i)) * 0.075 + 0.03, z * k * wide * 1.35);
  }
  g.computeVertexNormals();
  return tinted(g, hex);
};
/** A tail on the back: points from its root, in the body's own size */
export const tail = (d, points, form, fur, y = 0.26) => {
  const b = d.bone('tail', 0, y, -d.reach(y, PI) + 0.1);
  return d.grow(b, soft({ path: line(...points), nu: 32, ...form }), fur);
};
export const pompon = (d, hex, r = 0.17, y = 0.34) => tail(d, [[0, -r * 0.4, 0.02], [0, 0.03, -r], [0, r * 0.5, -r * 1.7]], { w: r, ends: [0.5, 0.5], base: hex }, { tufts: 800, length: 0.06, tuft: 0.07, comb: [0, 0.3, -1] }, y);
/** A horn on each side of the head */
export const horns = (d, { h = 0.3, w = 0.075, out = 0.45, at = 0.93, lean = 0.3, hex = '#fff1d8', tip = '#f0c98f', curl = 0.1 } = {}) => {
  for (const side of [-1, 1]) {
    const y = at * d.shape.H, b = d.bone(side < 0 ? 'hornL' : 'hornR', side * d.radiusAt(y) * out, y, 0.02);
    b.rotation.z = -side * lean;
    d.grow(b, soft({ path: line([0, -0.08, 0], [side * curl * 0.6, h * 0.5, 0], [side * curl * 0.2, h, 0.02]), w: (t) => w * (1.1 - 0.72 * t), ends: [0.1, 0.22], nv: 16, base: hex, paint: (t, f, x, c) => blend(c, tip, smoothstep(t, 0.2, 1) * 0.9) }));
  }
};
/** Felt points in a row down the back, in one line with it */
const crest = (d, { n = 6, hex, from = 0.98, to = 0.3, size = 0.17 } = {}) => {
  const { H } = d.shape;
  for (let i = 0; i < n; i++) {
    const y = lerp(from, to, i / (n - 1)) * H, big = size * (0.75 + 0.45 * Math.sin((PI * (i + 0.7)) / n)), at = d.surface(y, PI, -0.05), dir = d.normalAt(y, PI).add(new THREE.Vector3(0, 0.35, 0)).normalize();
    const along = new THREE.Vector3(0, -dir.z, dir.y), tip = at.clone().addScaledVector(dir, big + 0.06);
    d.grow(null, soft({ path: new THREE.CatmullRomCurve3([at, at.clone().lerp(tip, 0.5), tip]), side: along, w: (t) => big * 0.72 * (1 - 0.72 * t), d: (t) => 0.05 * (1 - 0.4 * t), ends: [0.05, 0.25], nu: 12, nv: 18, base: hex }));
  }
};
/** Thin wings on the back. glass: see-through, with veins; small: a second, smaller one under each */
const wings = (d, { at = 0.56, w = 0.2, long = 0.6, up = 0.35, hex = '#ffffff', edge = null, tip = null, d: deep = 0.03, spread = 0.55, glass = false, small = false } = {}) => {
  let pane = null;
  for (const side of [-1, 1]) {
    const y = at * d.shape.H, phi = side * (PI - spread), b = d.bone(side < 0 ? 'wingL' : 'wingR', 0, 0, 0);
    d.surface(y, phi, -0.03, b.position);
    for (const [size, turn] of small ? [[1, 0], [0.66, 1]] : [[1, 0]]) {
      const reach = long * size, rise = turn ? -up * 0.30 : up;
      const m = d.grow(b, soft({
        path: line([0, 0, 0], [side * reach * 0.5, rise * 0.65, -0.1], [side * reach, rise, -0.12]), side: new THREE.Vector3(0, 1, 0), w: (t) => w * size * (0.3 + 0.95 * Math.sin(PI * clamp(t, 0, 1) ** 0.75 * 0.86)), d: deep, ends: [0.12, 0.3], base: hex, nu: glass ? 40 : 26, nv: glass ? 32 : 22,
        paint: edge && ((t, f, x, c) => {
          const far = Math.max(Math.abs(x), t * 0.95);
          if (tip) blend(c, tip, 0.8 * smoothstep(t, 0.25, 0.9));
          blend(c, edge, smoothstep(far, 0.62, 0.95));
          if (glass) blend(c, '#7db9e6', 0.55 * Math.max(bell(x, 0.05), bell(Math.abs(x) - 0.42 * smoothstep(t, 0.1, 0.6), 0.05)) * smoothstep(t, 0.02, 0.2) * fade(t, 0.65, 0.9));
        }),
      }));
      if (glass) {
        if (!pane) {
          pane = m.material.clone();
          pane.onBeforeCompile = d.skin.onBeforeCompile;
          Object.assign(pane, { transparent: true, opacity: 0.8, map: null, bumpMap: null, side: THREE.DoubleSide, roughness: 0.22, emissiveIntensity: 0.38 });
          pane.emissive.set('#d6ecff');
        }
        m.material = pane;
      }
    }
  }
};
/** A pointed ear, wide at its root and hollow in front */
export const pointed = ({ w = 0.2, h = 0.5, base, tip = null, inner = PINK, from = 0.62, bend = 0.05 }) => (side) => soft({
  path: line([0, -0.08, 0], [side * bend * 0.5, h * 0.45, 0.01], [side * bend, h, -0.02]), w: (t) => w * (1.08 - 0.2 * t - 0.72 * t ** 2.2), d: 0.075, ends: [0.12, 0.16], cup: 0.85, base,
  paint: (t, front, x, c) => {
    if (tip) blend(c, tip, smoothstep(t, from, from + 0.14));
    if (inner && front > 0) blend(c, inner, fade(Math.abs(x) + Math.max(0, t - 0.45) * 0.9, 0.35, 0.75) * smoothstep(front, 0.1, 0.45) * smoothstep(t, 0.08, 0.25));
  },
});
/** A round ear */
export const rounded = ({ r = 0.19, deep = 0.09, base, inner = PINK, size = 0.72 }) => () => soft({
  path: line([0, -r * 0.7, 0], [0, r * 1.5, 0]), w: r, d: deep, ends: [0.5, 0.5], cup: 0.9, base,
  paint: (t, front, x, c) => { if (inner && front > 0) blend(c, inner, fade(Math.hypot(x * Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2)), (t - 0.5) * 2), size - 0.2, size + 0.06)); },
});

export const KINDS = {
  'c-dino': {
    name: 'דינו הקטן', say: 'רָאאר! אני עוד קטן, אבל האגדה גדולה!', land: 'dino', height: 1.25, head: 0.1,
    look: { shape: 'animal', color: '#74c281', material: 'sewn', markings: 'plain' },
    sculpt: snout({ down: 0.17, h: 0.17, w: 0.3, out: 0.2 }),
    paint(c, y, phi, d) {
      tummy(c, '#fdf0c9', y, phi, d, { at: 0.24, h: 0.26, w: 0.8 });
      spots(c, y, phi, d, '#4f9f68', [[2.1, 1.37, 0.1], [-2.0, 1.14, 0.12], [2.5, 0.85, 0.12], [-2.5, 1.52, 0.09], [1.75, 0.57, 0.08], [-1.7, 0.63, 0.09]], 0.75);
    },
    build(d) {
      for (const s of [-1, 1]) { const n = new THREE.Mesh(sphereGeo(0.018, 10, 8), d.darkMat); const y = d.faceY - 0.075; d.surface(y, s * 0.09, 0, n.position); d.acc.add(n); }
      crest(d, { hex: '#ffb45c', n: 7, to: 0.22, from: 0.97 });
      tail(d, [[0, 0.04, 0.05], [0, -0.06, -0.3], [0, 0.0, -0.6], [0, 0.2, -0.82]], { w: (t) => 0.27 * (1 - 0.72 * t), ends: [0.05, 0.12], base: '#6cbb79' });
    },
  },
  'c-hedge': {
    name: 'קיפוד גביש', say: 'הקוצים שלי הם גבישים אמיתיים. לא דוקרים!', land: 'crystal', height: 1.1, head: 0.12,
    look: { shape: 'round', color: '#e9cfb6', material: 'fur', markings: 'plain' },
    sculpt: snout({ down: 0.15, h: 0.14, w: 0.18, out: 0.19 }),
    paint(c, y, phi) { blend(c, '#8a66c9', smoothstep(Math.abs(phi) + 0.9 * smoothstep(y, 1.2, 1.5), 0.95, 1.2)); },
    ears: (d) => d.earPair({ h: 0.8, out: 0.86, z: 0.2, lean: 0.5 }, rounded({ r: 0.12, base: '#dcbca0' }), { tufts: 200 }),
    build(d) {
      nose(d, { down: 0.09, w: 0.056 });
      // a coat of soft crystals, all combed back
      const { H } = d.shape, tones = ['#a58af0', '#7ec8f2', '#c79cf5', '#8fa8f7'], list = [];
      for (let row = 0; row < 7; row++) for (let i = 0; i < 9; i++) {
        const y = H * (0.93 - row * 0.115), phi = PI + ((i - 4 + (row % 2) * 0.5) / 4.4) * (row < 2 ? 2.05 : 1.85);
        if (row > 0 && Math.abs(phi - PI) > 1.95) continue;
        const at = d.surface(y, phi, -0.04), dir = d.normalAt(y, phi).add(new THREE.Vector3(0, 0.3, -0.8)).normalize(), long = 0.3 + 0.05 * Math.sin(row * 2.3 + i * 1.7), c = color(tones[(i * 3 + row) % 4]);
        const g = new THREE.LatheGeometry([[0.085, -0.06], [0.088, long * 0.45], [0.05, long * 0.86], [0.0, long]].map((p) => new THREE.Vector2(...p)), 6).toNonIndexed();
        g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)).translate(at.x, at.y, at.z);
        g.computeVertexNormals();
        list.push(tinted(g, tones[(i * 3 + row) % 4], (x, yy, z, k) => k.copy(c).lerp(color('#ffffff'), 0.45 * smoothstep(Math.hypot(x - at.x, yy - at.y, z - at.z), 0.08, long))));
      }
      const m = new THREE.Mesh(mergeGeometries(list), new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.18, clearcoat: 0.8, clearcoatRoughness: 0.1, emissive: '#5a3fb0', emissiveIntensity: 0.16 }));
      d.acc.add(m);
    },
  },
  'c-gummy': {
    name: 'דובי גומי', say: 'בוינג! אצלנו הכול קופץ. בואו לקפוץ איתי!', land: 'sweets', height: 1.2, head: 0.1, gait: 'hop',
    look: { shape: 'animal', color: '#ff6f8f', material: 'vinyl', markings: 'plain' },
    sculpt: snout({ down: 0.17, h: 0.13, w: 0.2, out: 0.1 }),
    paint(c, y, phi, d) { tummy(c, '#ffb0bf', y, phi, d); muzzle(c, y, phi, d, '#ffb7c4', { w: 0.22, h: 0.14 }); },
    ears: (d) => d.earPair({ h: 0.88, out: 0.85, lean: 0.45 }, rounded({ r: 0.17, deep: 0.1, base: '#ff6f8f', inner: '#ffb7c4' })),
    build(d) {
      nose(d, { down: 0.11, hex: '#c23a5e' });
      // see-through jelly
      for (const m of [d.bodyMat, d.limbMat, d.skin, d.arms[0].pv.children[0].material, d.feetGroup.children[0].material]) Object.assign(m, { emissive: new THREE.Color('#ff3d68'), emissiveIntensity: 0.16, clearcoat: 1, clearcoatRoughness: 0.08 });
    },
  },
  'c-shroom': {
    name: 'פטרוש', say: 'אחרי הגשם אני גדל בסנטימטר שלם!', land: 'forest', height: 1.3, head: 0.34,
    look: { shape: 'bean', color: '#fbe9cf', material: 'plush', markings: 'plain' },
    paint(c, y, phi, d) { blend(c, '#f3cfa8', 0.5 * fade(y, 0.1, 0.5)); },
    build(d) {
      const { H } = d.shape, y0 = 0.8 * H, up = 0.78, wide = 1.02, points = [];
      // the cap: one soft form that closes round the head
      const n = steps(60, 14);
      for (let i = 0; i <= n; i++) { const a = (i / n) * PI * 0.5; points.push(new THREE.Vector2(wide * Math.cos(a) ** 0.72, y0 + up * Math.sin(a))); }
      for (let i = 1; i <= 12; i++) { const k = i / 12; points.unshift(new THREE.Vector2(lerp(wide, 0.5, k), y0 - 0.09 * Math.sin(k * PI))); }
      const g = latheGeo(points, 120), dots = [[0.2, 0.62, 0.17], [-0.75, 0.4, 0.15], [1.15, 0.42, 0.16], [2.1, 0.62, 0.15], [-1.7, 0.66, 0.17], [2.9, 0.34, 0.16], [-2.5, 0.38, 0.14], [0, 0.99, 0.12]];
      const cap = d.bone('cap', 0, 0, 0);
      d.grow(cap, tinted(g, '#ee5f55', (x, y, z, c) => {
        const r = Math.hypot(x, z);
        // pale below, with fine gills that run out from the middle
        if (y < y0 - 0.001 || (r < 0.9 * wide && y < y0 + 0.02)) { blend(c, '#ffe6cf', 1); blend(c, '#e9b892', (0.30 + 0.30 * Math.cos(Math.atan2(x, z) * 30)) * fade(r, 0.80 * wide, 0.96 * wide)); } else blend(c, '#ff8a72', 0.55 * smoothstep(y, y0 + 0.4 * up, y0 + up));
      }));
      // its spots are little felt cushions
      const on = (a, e, off) => { const ring = wide * Math.cos(e) ** 0.72, n = new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e) * 1.15, Math.cos(a) * Math.cos(e)).normalize(); return [Math.sin(a) * ring + n.x * off, y0 + up * Math.sin(e) + n.y * off, Math.cos(a) * ring + n.z * off]; };
      for (const [a, h, size] of dots) {
        const e = Math.asin(h), hub = new THREE.Vector3(...on(a, e, 0)), n = new THREE.Vector3(...on(a, e, 1)).sub(hub).normalize(), side = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a)), over = new THREE.Vector3().crossVectors(side, n);
        const spot = latheGeo((d.detail === 'tiny' ? [[1, -0.5], [0.85, 0.8], [0, 1]] : [[1, -0.5], [0.99, 0.15], [0.93, 0.55], [0.8, 0.84], [0.5, 0.98], [0, 1]]).map(([k, t]) => new THREE.Vector2(k, t)), 40), p = spot.attributes.position, q = new THREE.Vector3();
        for (let i = 0; i < p.count; i++) {
          // each point goes straight down onto the cap
          const u = p.getX(i) * size, v = p.getZ(i) * size;
          q.copy(hub).addScaledVector(side, u).addScaledVector(over, v);
          p.setXYZ(i, ...on(Math.atan2(q.x, q.z), h > 0.98 ? Math.acos(clamp((Math.hypot(q.x, q.z) / wide) ** (1 / 0.72), 0, 1)) : Math.asin(clamp((q.y - y0) / up, 0.02, 0.9995)), 0.028 * p.getY(i)));
        }
        spot.computeVertexNormals();
        d.grow(cap, tinted(spot, '#fff6e8'));
      }
      cap.rotation.x = -0.09;
    },
    move(d, { t, joy, bones }) { bones.cap.rotation.z = 0.02 * Math.sin(t * 1.6); bones.cap.position.y = 0.05 * joy * Math.abs(Math.sin(t * 7)); },
  },
  'c-crab': {
    name: 'סרטן קליק', say: 'קליק קליק! הצדדים שלי נצמדים, כמו מגנט!', land: 'beach', height: 0.95, head: 0.02, side: true,
    shape: { H: 1.2, R: 0.84, f: (s, c) => c ** 0.8 * (1 - 0.04 * s), face: 0.62, arm: 0.42 },
    look: { color: '#f0654c', material: 'clay', markings: 'plain' },
    paint(c, y, phi, d) { tummy(c, '#ffd9b8', y, phi, d, { at: 0.2, h: 0.24, w: 0.85 }); blend(c, '#ffb08a', 0.6 * fade(Math.hypot((Math.abs(phi) - 2.3) * 0.9, y - 0.8), 0.1, 0.16)); },
    arm: (side) => {
      // the arm and its claw are one form: the claw opens into two at the tip
      const parts = [soft({ path: line([-side * 0.05, 0, 0], [side * 0.24, -0.02, 0.1], [side * 0.36, 0.2, 0.2]), w: 0.075, ends: [0.2, 0.2], base: '#e85a43' })];
      for (const [x, long] of [[-0.085, 0.3], [0.085, 0.36]]) parts.push(soft({ path: line([side * 0.35, 0.12, 0.2], [side * 0.36 + x * 1.35, 0.32, 0.2], [side * 0.36 + x * 0.35, 0.18 + long, 0.2]), w: (t) => 0.115 * (1 - 0.62 * t), d: (t) => 0.095 * (1 - 0.5 * t), ends: [0.12, 0.2], base: '#f0654c', paint: (t, f, xx, c) => blend(c, '#ffd9b8', smoothstep(t, 0.72, 0.95)) }));
      return mergeGeometries(parts);
    },
    build(d) {
      for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
        const phi = s * (1.15 + i * 0.48), b = d.bone(`leg${s < 0 ? 'L' : 'R'}${i}`, 0, 0, 0);
        d.surface(0.3, phi, -0.05, b.position);
        const x = Math.sin(phi), z = Math.cos(phi);
        d.grow(b, soft({ path: line([0, 0, 0], [x * 0.2, 0.06, z * 0.2], [x * 0.34, -0.16, z * 0.34], [x * 0.36, -0.33, z * 0.36]), w: (t) => 0.075 * (1 - 0.55 * t), ends: [0.1, 0.2], nv: 14, base: '#e85a43' }));
      }
    },
    foot: null,
    move(d, { t, w, step, joy, bones }) { for (const s of [-1, 1]) for (let i = 0; i < 3; i++) bones[`leg${s < 0 ? 'L' : 'R'}${i}`].rotation.z = 0.25 * Math.sin(step * 1.6 + i * 2.1 + s) * w; },
  },
  'c-pingu': {
    name: 'פינגווין', say: 'קר לי נחמד. מי בא להחליק?', land: 'snow', height: 1.15, head: 0.06,
    look: { shape: 'egg', color: '#46658f', material: 'plush', markings: 'plain', neck: 'scarf', neckColor: '#f2785c' },
    paint(c, y, phi, d) {
      const x = Math.abs(phi) * d.radiusAt(y), up = y - d.faceY;
      // a white face with a point between the eyes, and a white front
      const face = fade(Math.hypot((x - 0.24) / 0.26, (up + 0.02) / 0.3), 0.88, 1.04), low = fade(x, 0.5, 0.6) * fade(up, -0.16, -0.08) * smoothstep(y, 0.03, 0.12);
      blend(c, '#fffaf1', Math.max(face, low));
    },
    arm: flipper({ base: '#40608a' }), foot: birdFoot('#f6a13c'),
    build(d) { beak(d, { w: 0.1, long: 0.15 }); tail(d, [[0, 0, 0.05], [0, -0.06, -0.1], [0, -0.08, -0.22]], { w: 0.12, d: 0.05, ends: [0.2, 0.4], base: '#40608a' }, null, 0.22); },
    move: beakMoves,
  },
  'c-owl': {
    name: 'ינשוף לילי', say: 'הו הו! מכאן רואים את כל העולם.', land: 'mesa', height: 1.25, head: 0.24,
    look: { shape: 'egg', color: '#a87a5b', material: 'fur', markings: 'plain', iris: 'amber' },
    paint(c, y, phi, d) {
      const x = Math.abs(phi) * d.radiusAt(y), up = y - d.faceY;
      tummy(c, '#f3dfc2', y, phi, d, { at: 0.24, h: 0.3, w: 0.85 });
      // soft rows of feathers on the tummy
      if (up < -0.34 && Math.abs(phi) < 0.75) blend(c, '#b98a66', 0.65 * smoothstep(Math.sin(phi * 13 + (Math.floor(y * 7.5) % 2) * PI) + Math.cos(y * 47) * 0.9, 0.9, 1.35));
      // two pale discs round the eyes
      blend(c, '#fbecd4', fade(Math.hypot((x - 0.24) / 0.27, (up + 0.02) / 0.29), 0.86, 1.02));
      blend(c, '#7d5540', 0.8 * bell(Math.hypot((x - 0.24) / 0.27, (up + 0.02) / 0.29) - 1.06, 0.07) * (Math.abs(phi) < 1.6 ? 1 : 0));
    },
    ears: (d) => d.earPair({ h: 0.9, out: 0.75, z: 0.06, lean: 0.55 }, pointed({ w: 0.13, h: 0.34, base: '#8f6349', inner: '#c99a78', bend: 0.03 }), { tufts: 350, comb: [0, 1, 0] }),
    arm: flipper({ base: '#8f6349', w: 0.17, long: 0.5, thick: 0.06 }), armFur: { tufts: 500, comb: [0, -1, 0] }, foot: birdFoot('#f0a24a', 0.13),
    build(d) { beak(d, { w: 0.075, long: 0.1, down: 0.13 }); tail(d, [[0, 0, 0.05], [0, -0.1, -0.12], [0, -0.17, -0.26]], { w: 0.17, d: 0.05, ends: [0.2, 0.35], base: '#8f6349' }, { tufts: 300 }, 0.3); },
    move: beakMoves,
  },
  'c-bee': {
    name: 'דבורה זוזי', say: 'בזזז! הפרחים כאן הכי מתוקים.', land: 'meadow', height: 1.0, head: 0.2, fly: 1.1, flap: 34,
    look: { shape: 'round', color: '#ffc93f', material: 'fur', markings: 'plain' }, fur: { length: 0.06, tuft: 0.075 },
    gloves: '#4b2f2b', socks: '#4b2f2b',
    paint(c, y, phi, d) {
      const away = 1 - faceIn(y, phi, d, 0.62, 0.5, -0.02);
      const h = y / d.shape.H;
      blend(c, '#4b2f2b', smoothstep(away, 0, 0.3) * Math.max(...[0.2, 0.47, 0.74].map((at) => fade(Math.abs(h - at), 0.07 * away - 0.025, 0.07 * away + 0.015))));
    },
    build(d) {
      wings(d, { hex: '#ffffff', edge: '#bfe4ff', tip: '#ffd9f0', w: 0.24, long: 0.66, up: 0.46, at: 0.68, glass: true, small: true });
      for (const s of [-1, 1]) {
        const y = 0.94 * d.shape.H, b = d.bone(s < 0 ? 'feelL' : 'feelR', s * 0.17, y, 0.12);
        d.grow(b, soft({ path: line([0, -0.03, 0], [s * 0.03, 0.15, 0.03], [s * 0.13, 0.27, 0.09]), w: (t) => lerp(0.024, 0.058, smoothstep(t, 0.68, 0.85)), ends: [0.1, 0.15], nv: 12, base: '#4b2f2b' }));
      }
    },
    move(d, { t, bones }) { bones.feelL.rotation.x = 0.12 * Math.sin(t * 3); bones.feelR.rotation.x = 0.12 * Math.sin(t * 3 + 0.8); },
  },
  'c-bot': {
    name: 'רובוטון', say: 'ביפ בופ! כל מגנט הוא חבר!', land: 'meadow', height: 1.25, head: 0.42,
    shape: { H: 1.5, R: 0.72, f: (s, c) => c ** 0.42 * (1 - 0.05 * s), face: 0.67, arm: 0.44 },
    look: { color: '#6fb7c9', material: 'sewn', markings: 'plain' },
    // a square cushion, with a padded face
    sculpt(y, phi, d) {
      const r = d.radiusAt(y), square = r * ((Math.cos(phi) ** 6 + Math.sin(phi) ** 6) ** (-1 / 6) - 1) * 0.72;
      return square + 0.03 * screen(y, phi, d, 0.05);
    },
    gloves: '#ffcf6b', socks: '#ffcf6b',
    paint(c, y, phi, d) { blend(c, '#fff3df', screen(y, phi, d, 0.012)); },
    build(d) {
      const { H } = d.shape, thread = new THREE.MeshStandardMaterial({ color: '#fffaf0', roughness: 0.9 }), dark = new THREE.MeshStandardMaterial({ color: '#d9674f', roughness: 0.9 });
      // big stitches round the face
      const edge = (u, out, k = 1) => { const a = u * TAU, cs = Math.cos(a), sn = Math.sin(a), q = (Math.abs(cs) ** 5 + Math.abs(sn) ** 5) ** -0.2; const y = d.faceY + SCREEN.y + SCREEN.h * k * sn * q; return d.surface(y, (SCREEN.w * k * cs * q) / d.reach(y, 0), 0.008, out); };
      d.acc.add(new THREE.Mesh(stitches((u, out) => edge(u, out, 1.05), 40, 0.012), dark));
      // three buttons sewn on the tummy
      ['#f2785c', '#ffcf6b', '#7cc68d'].forEach((hex, i) => {
        const y = 0.2 * H, phi = (i - 1) * 0.3, holder = new THREE.Group();
        const disc = soft({ path: line([0, 0, -0.012], [0, 0, 0.04]), w: 0.072, d: 0.072, ends: [0.5, 0.75], nu: 14, nv: 26, base: hex, paint: (t, f, x, c) => { if (t > 0.93) c.multiplyScalar(0.8); } });
        holder.add(d.grow(holder, disc));
        for (const a of [PI / 4, -PI / 4]) { const s = new THREE.Mesh(capsuleGeo(0.008, 0.045, 4, 8), thread); s.position.z = 0.042; s.rotation.z = a; holder.add(s); }
        d.surface(y, phi, 0, holder.position);
        d.orientOn(holder, y, phi);
        d.acc.add(holder);
      });
      // padded bolts at the sides of the head, and an antenna with a pompom
      for (const side of [-1, 1]) d.grow(null, soft({ path: line([side * (d.reach(d.faceY, PI / 2) - 0.05), d.faceY, 0], [side * (d.reach(d.faceY, PI / 2) + 0.13), d.faceY, 0]), side: new THREE.Vector3(0, 1, 0), w: 0.15, ends: [0.3, 0.6], base: '#ffcf6b' }));
      const top = d.bone('top', 0, H - 0.03, 0);
      d.grow(top, soft({ path: line([0, -0.03, 0], [0.01, 0.14, 0], [0, 0.28, 0]), w: (t) => lerp(0.05, 0.03, t), ends: [0.1, 0.05], base: '#fff3df', paint: (t, f, x, c) => { if (Math.floor(t * 7) % 2) c.copy(color('#f2785c')); } }));
      d.grow(top, tinted(sphereGeo(0.105, 24, 16).translate(0, 0.34, 0), '#f2785c'));
    },
    move(d, { t, w, bones }) { bones.top.rotation.z = 0.1 * Math.sin(t * 2.3) + 0.12 * Math.sin(t * 9) * w; },
  },
  'c-dragon': {
    name: 'דרקון ניצוץ', say: 'אל דאגה, אני נושף רק לחמניות חמות!', land: 'dino', height: 1.3, head: 0.24,
    look: { shape: 'animal', color: '#9a7fd6', material: 'sewn', markings: 'plain' },
    sculpt: snout({ down: 0.18, h: 0.16, w: 0.27, out: 0.17 }),
    paint(c, y, phi, d) {
      if (Math.abs(phi) < 0.75 && y < d.faceY - 0.32) blend(c, '#ffdf9c', fade(Math.abs(phi) * d.radiusAt(y), 0.36, 0.4) * (1 - 0.35 * smoothstep(Math.cos(y * 42), 0.75, 0.95)));
    },
    build(d) {
      for (const s of [-1, 1]) { const n = new THREE.Mesh(sphereGeo(0.018, 10, 8), d.darkMat); d.surface(d.faceY - 0.08, s * 0.09, 0, n.position); d.acc.add(n); }
      horns(d, { h: 0.36, w: 0.09, out: 0.6, hex: '#ffe6b0', tip: '#ffb45c' });
      crest(d, { hex: '#ff8fa3', n: 5, from: 0.9, to: 0.3, size: 0.14 });
      wings(d, { hex: '#ff9fb0', edge: '#7e62c0', w: 0.24, long: 0.56, up: 0.36, d: 0.045, at: 0.55, spread: 0.75 });
      tail(d, [[0, 0.02, 0.05], [0.08, -0.06, -0.28], [0.3, 0.0, -0.5], [0.52, 0.2, -0.5]], { w: (t) => (t < 0.8 ? 0.2 * (1 - 0.85 * t) : lerp(0.064, 0.12, Math.sin(((t - 0.8) / 0.2) * PI * 0.6))), d: (t) => 0.2 * (1 - 0.85 * t) + 0.012, ends: [0.05, 0.1], nu: 40, base: '#9276cf', paint: (t, f, x, c) => blend(c, '#ff8fa3', smoothstep(t, 0.78, 0.82)) });
    },
  },
  'c-fox': {
    name: 'שועל ערמון', say: 'ששש… אני יודע איפה הדלעות הכי גדולות!', land: 'forest', height: 1.3, head: 0.48,
    look: { shape: 'animal', color: '#f27a30', material: 'fur', markings: 'plain' },
    sculpt: (y, phi, c) => snout({ down: 0.18, h: 0.13, w: 0.17, out: 0.2 })(y, phi, c) + cheeks(y, phi, c, 0.1),
    gloves: '#4a2a24', socks: '#4a2a24',
    paint(c, y, phi, d) {
      const x = Math.abs(phi) * d.radiusAt(y), up = y - d.faceY;
      // cream cheeks that rise beside the snout, with a point of orange running down to the nose, and a bib below
      const top = -0.13 + 0.23 * smoothstep(x, 0.05, 0.42), wide = up > -0.36 ? 0.56 : lerp(0.56, 0.36, clamp((-0.36 - up) / 0.7, 0, 1));
      blend(c, '#fff1de', fade(up, top - 0.05, top + 0.03) * fade(x, wide - 0.1, wide + 0.03) * smoothstep(y, 0.04, 0.2));
    },
    ears: (d) => d.earPair({ h: 0.86, out: 0.62, z: 0.02, lean: 0.26 }, pointed({ w: 0.25, h: 0.6, base: '#ee7429', tip: '#4a2a24', inner: '#ffe6d2' }), { tufts: 700, comb: [0, 1, 0], length: 0.04, tuft: 0.06 }),
    build(d) {
      nose(d, { down: 0.115 });
      const tail = d.bone('tail', 0.12, 0.3, -d.radiusAt(0.3) + 0.14);
      d.grow(tail, soft({
        path: line([0, 0, 0], [0.2, -0.02, -0.26], [0.5, 0.14, -0.42], [0.66, 0.5, -0.4], [0.6, 0.92, -0.3]),
        w: (t) => 0.075 + 0.2 * Math.sin(PI * clamp(t * 0.98, 0, 1) ** 0.85), ends: [0.08, 0.2], nu: 36, base: '#ee7429',
        paint: (t, f, x, c) => blend(c, '#fff1de', smoothstep(t + 0.02 * Math.sin(x * 9) + 0.015 * Math.sin(f * 11), 0.66, 0.73)),
      }), { tufts: 2000, comb: [0.2, 1, 0], length: 0.075, tuft: 0.11 });
    },
  },
  'c-bunny': {
    name: 'ארנבת פונפון', say: 'היי! ראית גזר? כל גזר שווה קפיצה.', land: 'meadow', height: 1.35, head: 0.66, gait: 'hop',
    look: { shape: 'animal', color: '#f6e3cf', material: 'fur', markings: 'plain' },
    sculpt: (y, phi, c) => snout({ down: 0.18, h: 0.11, w: 0.19, out: 0.07 })(y, phi, c) + cheeks(y, phi, c, 0.05),
    paint(c, y, phi, d) { tummy(c, '#fffaf2', y, phi, d); muzzle(c, y, phi, d, '#fffaf2', { w: 0.22, h: 0.13 }); blend(c, '#e2bd9c', 0.75 * smoothstep(Math.abs(phi), 1.3, 2.4)); },
    ears: (d) => d.earPair({ h: 0.91, out: 0.5, lean: 0.2 }, (s) => soft({ path: line([0, -0.08, 0], [s * 0.03, 0.35, 0.01], [s * 0.1, 0.74, -0.05]), w: (t) => 0.1 + 0.055 * Math.sin(PI * t), d: 0.06, ends: [0.15, 0.24], cup: 0.9, nu: 30, base: '#ecd2b8', paint: (t, f, x, c) => { if (f > 0) blend(c, '#ffb9b0', fade(Math.abs(x), 0.4, 0.78) * smoothstep(t, 0.12, 0.25) * fade(t, 0.82, 0.95)); } }), { tufts: 800, comb: [0, 1, 0] }),
    build(d) { nose(d, { down: 0.12, w: 0.05, h: 0.036, hex: '#e8808a' }); pompon(d, '#fffaf2', 0.17); },
  },

  // ---------- who lives only here ----------
  'c-panda': {
    name: 'פנדה במבו', say: 'במבוק לארוחת בוקר, צהריים וערב.', land: 'forest', height: 1.3, head: 0.12,
    look: { shape: 'round', color: '#fdf8ef', material: 'fur', markings: 'plain' },
    sculpt: snout({ down: 0.17, h: 0.12, w: 0.19, out: 0.09 }), sleeves: '#3a3140', gloves: '#3a3140', socks: '#3a3140',
    paint(c, y, phi, d) { eyePatches(c, y, phi, d, '#3a3140', { w: 0.205, h: 0.27, x: 0.28, up: -0.03, turn: 0.5 }); const far = Math.abs(phi), tall = 0.105 * clamp((far - 1.02) / 0.42, 0, 1) ** 0.3; blend(c, '#3a3140', far > 1.02 ? fade(Math.abs(y / d.shape.H - 0.42), tall - 0.014, tall + 0.014) : 0); },
    ears: (d) => d.earPair({ h: 0.88, out: 0.9, lean: 0.5 }, rounded({ r: 0.18, base: '#3a3140', inner: '#5d5063' }), { tufts: 350 }),
    build(d) { nose(d, { down: 0.11 }); for (const b of d.brows) b.m.visible = false; pompon(d, '#fdf8ef', 0.13); },
  },
  'c-lamb': {
    name: 'כבשה צמרית', say: 'מֶהה! הצמר שלי הוא הכרית הכי נעימה.', land: 'meadow', height: 1.15, head: 0.1,
    look: { shape: 'round', color: '#fff6e6', material: 'fur', markings: 'plain' }, fur: { length: 0.055, tuft: 0.05 }, gloves: '#e3b893', socks: '#8c6350',
    // the wool stands in round soft curls, and the face looks out of it
    sculpt(y, phi, d) { const f = faceIn(y, phi, d, 0.42, 0.36); return (1 - faceIn(y, phi, d, 0.62, 0.52, -0.02)) * 0.08 * curls(y, phi, d) - 0.03 * f + snout({ down: 0.17, h: 0.12, w: 0.18, out: 0.09 })(y, phi, d); },
    paint(c, y, phi, d) { blend(c, '#e9b48e', faceIn(y, phi, d, 0.42, 0.34)); blend(c, '#f3e0c4', 0.6 * (1 - faceIn(y, phi, d, 0.62, 0.52, -0.02)) * (1 - smoothstep(curls(y, phi, d), 0.1, 0.6))); },
    ears: (d) => d.earPair({ h: 0.74, out: 0.98, z: 0.12, lean: 0.1, hang: true }, (s) => soft({ path: line([-s * 0.05, 0.02, 0], [s * 0.16, 0.0, 0.02], [s * 0.3, -0.12, 0.04]), side: new THREE.Vector3(0, 1, 0), w: 0.085, d: 0.045, ends: [0.2, 0.4], base: '#e3b893' }), { tufts: 200 }),
    build(d) { nose(d, { down: 0.11, w: 0.05, h: 0.036, hex: '#d98a83' }); pompon(d, '#fff6e6', 0.13); },
  },
  'c-raccoon': {
    name: 'דביבון פסים', say: 'מצאתי משהו נוצץ! רוצים לראות?', land: 'forest', height: 1.25, head: 0.18,
    look: { shape: 'pear', color: '#9a98a6', material: 'fur', markings: 'plain' }, gloves: '#3f3a4a', socks: '#3f3a4a',
    sculpt: (y, phi, c) => snout({ down: 0.18, h: 0.12, w: 0.17, out: 0.15 })(y, phi, c) + cheeks(y, phi, c, 0.05),
    paint(c, y, phi, d) {
      tummy(c, '#d9d5dc', y, phi, d); muzzle(c, y, phi, d, '#fbf6ee', { w: 0.24, h: 0.13 });
      const x = Math.abs(phi) * d.radiusAt(y), up = y - d.faceY;
      if (Math.abs(phi) < 1.6) blend(c, '#fbf6ee', fade(Math.hypot((x - 0.34) / 0.42, (up - 0.06) / 0.31), 0.85, 1.02) * smoothstep(x, 0.05, 0.12));
      eyePatches(c, y, phi, d, '#3f3a4a', { w: 0.37, h: 0.215, x: 0.36, up: -0.04, turn: -0.4 });
    },
    ears: (d) => d.earPair({ h: 0.89, out: 0.8, lean: 0.4 }, rounded({ r: 0.15, base: '#6f6c7d', inner: '#fbf6ee' }), { tufts: 300 }),
    build(d) {
      nose(d, { down: 0.11 }); for (const b of d.brows) b.m.visible = false;
      tail(d, [[0, 0, 0.05], [-0.18, -0.04, -0.26], [-0.48, 0.1, -0.42], [-0.62, 0.46, -0.38], [-0.56, 0.84, -0.28]], { w: (t) => 0.08 + 0.13 * Math.sin(PI * t ** 0.8), ends: [0.08, 0.2], base: '#9a98a6', paint: (t, f, x, c) => blend(c, '#3f3a4a', Math.max(smoothstep(Math.sin(t * 27), 0.0, 0.3), smoothstep(t, 0.9, 0.93))) }, { tufts: 1400, comb: [-0.2, 1, 0], length: 0.06, tuft: 0.08 }, 0.3);
    },
  },
  'c-koala': {
    name: 'קואלה מנומנמת', say: 'רק עוד חמש דקות… פיהוק…', land: 'forest', height: 1.2, head: 0.05,
    look: { shape: 'round', color: '#a9b0bf', material: 'fur', markings: 'plain' },
    paint(c, y, phi, d) { tummy(c, '#f4efe6', y, phi, d); },
    ears: (d) => d.earPair({ h: 0.78, out: 1.0, lean: 0.85 }, rounded({ r: 0.27, deep: 0.12, base: '#a0a7b7', inner: '#f7e3df', size: 0.75 }), { tufts: 900, length: 0.07, tuft: 0.1 }),
    build(d) { nose(d, { down: 0.1, w: 0.085, h: 0.115 }); },
  },
  'c-fawn': {
    name: 'עופר נמש', say: 'ששש, הולכים בשקט, על קצות הרגליים.', land: 'forest', height: 1.35, head: 0.3,
    look: { shape: 'animal', color: '#d2935c', material: 'fur', markings: 'plain' }, gloves: '#6b4232', socks: '#6b4232', fur: { length: 0.06, tuft: 0.07 },
    sculpt: snout({ down: 0.18, h: 0.13, w: 0.17, out: 0.14 }),
    paint(c, y, phi, d) {
      tummy(c, CREAM, y, phi, d); muzzle(c, y, phi, d, CREAM, { w: 0.21, h: 0.12 });
      spots(c, y, phi, d, '#fff3e0', scattered(24, d.shape.H, { from: 1.1, low: 0.18, high: 0.62, r: 0.05 }));
    },
    ears: (d) => d.earPair({ h: 0.83, out: 0.82, lean: 1.0 }, (s) => soft({ path: line([0, -0.05, 0], [0, 0.17, 0.02], [0, 0.4, 0]), w: (t) => 0.115 * (1.1 - 0.7 * t), d: 0.05, ends: [0.2, 0.2], cup: 0.9, base: '#c4834e', paint: (t, f, x, c) => { if (f > 0) blend(c, '#ffd9c4', fade(Math.abs(x), 0.4, 0.8) * smoothstep(t, 0.1, 0.25)); } }), { tufts: 350, comb: [0, 1, 0] }),
    build(d) { nose(d, { down: 0.115 }); horns(d, { h: 0.24, w: 0.045, out: 0.42, hex: '#a8775a', tip: '#8a5c45', lean: 0.2, curl: 0.05 }); pompon(d, '#fff3e0', 0.11); },
  },
  'c-squirrel': {
    name: 'סנאי בלוט', say: 'החבאתי מאה בלוטים. שכחתי איפה!', land: 'forest', height: 1.2, head: 0.22, gait: 'hop',
    look: { shape: 'egg', color: '#a8653f', material: 'fur', markings: 'plain' },
    sculpt: (y, phi, c) => snout({ down: 0.17, h: 0.12, w: 0.2, out: 0.09 })(y, phi, c) + cheeks(y, phi, c, 0.06, 0.2),
    paint(c, y, phi, d) { tummy(c, CREAM, y, phi, d, { h: 0.33 }); muzzle(c, y, phi, d, CREAM, { w: 0.26, h: 0.14 }); },
    ears: (d) => d.earPair({ h: 0.9, out: 0.68, lean: 0.25 }, pointed({ w: 0.12, h: 0.36, base: '#94552f', inner: '#ffd2b8' }), { tufts: 400, comb: [0, 1, 0], tuft: 0.09 }),
    build(d) {
      nose(d, { down: 0.11, w: 0.05 });
      tail(d, [[0, -0.02, 0.05], [0.12, 0.0, -0.28], [0.4, 0.5, -0.5], [0.6, 1.06, -0.42], [0.82, 1.32, -0.5], [1.0, 1.12, -0.6]], { w: (t) => 0.1 + 0.24 * Math.sin(PI * clamp(t, 0, 1) ** 0.8), d: (t) => 0.09 + 0.15 * Math.sin(PI * clamp(t, 0, 1) ** 0.8), ends: [0.08, 0.2], nu: 40, base: '#a05d38', paint: (t, f, x, c) => blend(c, '#f0a36c', 0.7 * smoothstep(t, 0.5, 1)) }, { tufts: 2200, comb: [0, 1, -0.2], length: 0.08, tuft: 0.12 }, 0.25);
    },
  },
  'c-frog': {
    name: 'צפרדע קפיץ', say: 'קווה! אני קופצת הכי רחוק באגם.', land: 'meadow', height: 1.0, head: 0.12, gait: 'hop',
    shape: { H: 1.38, R: 0.84, f: (s, c) => c ** 0.8 * (1 - 0.11 * s), face: 0.7, arm: 0.4 },
    look: { color: '#7ccb5e', material: 'plush', markings: 'plain' }, gloves: '#a9e07f', socks: '#a9e07f',
    // the head rises over each eye, all in one line with the body
    sculpt: (y, phi, d) => 0.13 * bell(y - faceOf(d) - 0.08, 0.17) * bell((Math.abs(phi) - 0.42) * 0.8, 0.17),
    paint(c, y, phi, d) { tummy(c, '#eef7c4', y, phi, d, { at: 0.24, h: 0.3, w: 1.1 }); spots(c, y, phi, d, '#5bae46', [[2.4, 1.0, 0.13], [-2.2, 0.85, 0.15], [3.0, 0.6, 0.12], [-2.8, 1.1, 0.09], [1.7, 0.75, 0.08], [-1.5, 1.05, 0.07]], 0.8); },
  },
  'c-lion': {
    name: 'אריה רעמה', say: 'אני שואג רק כשאני שמח. רָאאר!', land: 'mesa', height: 1.35, head: 0.16,
    look: { shape: 'animal', color: '#f3b95a', material: 'fur', markings: 'plain' }, fur: { length: 0.075, tuft: 0.11 },
    sculpt: (y, phi, d) => mane(y, phi, d) * 0.2 + snout({ down: 0.18, h: 0.13, w: 0.2, out: 0.13 })(y, phi, d),
    paint(c, y, phi, d) { tummy(c, '#fff0cf', y, phi, d, { at: 0.2, h: 0.24 }); blend(c, '#a9552a', mane(y, phi, d) ** 0.5); muzzle(c, y, phi, d, '#fff0cf', { w: 0.23, h: 0.13 }); },
    ears: (d) => d.earPair({ h: 0.93, out: 1.15, z: 0.1, lean: 0.5 }, rounded({ r: 0.16, base: '#f3b95a', inner: '#ffe2c0' }), { tufts: 200, tuft: 0.04 }),
    build(d) {
      nose(d, { down: 0.11, hex: '#7a3d2c', w: 0.066 });
      tail(d, [[0, 0, 0.05], [0.2, -0.05, -0.2], [0.55, 0.1, -0.32], [0.68, 0.5, -0.28], [0.62, 0.78, -0.22]], { w: (t) => (t < 0.72 ? 0.05 : 0.05 + 0.09 * Math.sin(((t - 0.72) / 0.28) * PI)), ends: [0.08, 0.1], nu: 40, base: '#eeb050', paint: (t, f, x, c) => blend(c, '#b8652f', smoothstep(t, 0.72, 0.76)) }, { tufts: 700, comb: [0, 1, 0] });
    },
  },
  'c-tiger': {
    name: 'טיגריס פספס', say: 'ספרתם את הפסים שלי? תמיד יוצא אחרת.', land: 'dino', height: 1.25, head: 0.16,
    look: { shape: 'pear', color: '#f59a3d', material: 'fur', markings: 'plain' },
    sculpt: (y, phi, c) => snout({ down: 0.18, h: 0.12, w: 0.2, out: 0.11 })(y, phi, c) + cheeks(y, phi, c, 0.06),
    paint(c, y, phi, d) {
      tummy(c, CREAM, y, phi, d); muzzle(c, y, phi, d, CREAM, { w: 0.25, h: 0.13 });
      const x = Math.abs(phi) * d.radiusAt(y), up = y - d.faceY;
      bands(c, y, phi, '#4a2c2a', { n: 19, from: 0.72, thin: 0.45, shift: 1 });
      // three short stripes on the forehead
      for (const at of [0, 0.115]) blend(c, '#4a2c2a', fade(Math.abs(x - at), 0.022, 0.04) * bell(up - 0.33 + at * 0.4, 0.12) ** 0.5 * (Math.abs(up - 0.33) < 0.16 ? 1 : 0));
    },
    ears: (d) => d.earPair({ h: 0.88, out: 0.86, lean: 0.42 }, rounded({ r: 0.16, base: '#e88a30', inner: CREAM }), { tufts: 300 }),
    build(d) {
      nose(d, { down: 0.11, hex: '#c9616a' });
      tail(d, [[0, 0, 0.05], [-0.2, -0.05, -0.2], [-0.55, 0.08, -0.32], [-0.7, 0.45, -0.28], [-0.6, 0.8, -0.22]], { w: 0.085, ends: [0.08, 0.14], nu: 40, base: '#f0943a', paint: (t, f, x, c) => blend(c, '#4a2c2a', Math.max(smoothstep(Math.sin(t * 34), 0.2, 0.5), smoothstep(t, 0.9, 0.94))) }, { tufts: 700, comb: [0, 1, 0] });
    },
  },
  'c-ele': {
    name: 'פיל עננים', say: 'אני זוכר כל חבר שפגשתי. גם אתכם!', land: 'meadow', height: 1.35, head: 0.03,
    look: { shape: 'round', color: '#8fb6d8', material: 'sewn', markings: 'belly' }, paint(c, y, phi, d) { const { y: m, h, w } = d.clothTummy(); if (Math.abs(phi) < 1) blend(c, '#ffe9d2', fade(Math.hypot((y - m) / h, phi / w), 0.95, 1.03)); }, socks: '#7aa3c8',
    ears: (d) => d.earPair({ h: 0.66, out: 0.86, z: -0.04, lean: 0.1 }, (s) => soft({ path: line([-s * 0.1, 0.02, 0], [s * 0.25, 0.08, 0.02], [s * 0.58, 0.0, -0.08]), side: new THREE.Vector3(0, 1, 0), w: (t) => 0.2 + 0.24 * Math.sin(PI * t ** 0.9), d: 0.06, ends: [0.2, 0.45], cup: 0.7, base: '#86aed2', paint: (t, f, x, c) => { if (s * f < 0) blend(c, '#ffc4c0', fade(Math.hypot(x, (t - 0.55) * 1.9), 0.55, 0.72)); } })),
    build(d) {
      d.mouth.mesh.visible = d.tongue.mesh.visible = false;
      const y = d.faceY - 0.14, b = d.bone('trunk', 0, y, d.reach(y, 0) - 0.1);
      d.grow(b, soft({ path: line([0, 0.04, -0.02], [0, -0.05, 0.2], [0, -0.27, 0.3], [0, -0.42, 0.42], [0, -0.33, 0.56]), w: (t) => 0.16 - 0.085 * t, ends: [0.05, 0.08], nu: 36, base: '#8fb6d8', paint: (t, f, x, c) => c.multiplyScalar(1 - 0.13 * smoothstep(Math.sin(t * 60), 0.5, 1) * smoothstep(t, 0.15, 0.3)) }));
      tail(d, [[0, 0, 0.05], [0, -0.03, -0.14], [0, -0.16, -0.2]], { w: 0.04, ends: [0.1, 0.3], base: '#7aa3c8' }, null, 0.4);
    },
    move(d, { t, joy, bones }) { bones.trunk.rotation.x = 0.07 * Math.sin(t * 1.5) - joy * 0.7 - d.p.mouthOpen * 0.4; bones.trunk.rotation.z = 0.08 * Math.sin(t * 1.1); },
  },
  'c-unicorn': {
    name: 'חד־קרן סוכריה', say: 'אם מבקשים יפה, הקרן שלי מנצנצת.', land: 'sweets', height: 1.4, head: 0.42,
    look: { shape: 'animal', color: '#fff3f6', material: 'plush', markings: 'plain' }, gloves: '#ffb3d0', socks: '#ffb3d0',
    sculpt: snout({ down: 0.18, h: 0.15, w: 0.21, out: 0.13 }),
    paint(c, y, phi, d) { muzzle(c, y, phi, d, '#ffd9e2', { w: 0.24, h: 0.15 }); },
    ears: (d) => d.earPair({ h: 0.88, out: 0.72, lean: 0.4 }, pointed({ w: 0.1, h: 0.32, base: '#fff3f6', inner: '#ffb9cb' })),
    build(d) {
      const { H } = d.shape, h = d.bone('horn', 0, H * 0.965, 0.22);
      h.rotation.x = 0.35;
      d.grow(h, soft({ path: line([0, -0.05, 0], [0, 0.2, 0], [0, 0.44, 0]), w: (t) => 0.095 * (1.05 - 0.85 * t), ends: [0.05, 0.12], nu: 44, base: '#ffd873', paint: (t, f, x, c) => blend(c, '#fff3cf', smoothstep(Math.sin(t * 34 + Math.atan2(f, x)), 0.2, 0.7)) }));
      // a mane of soft locks in a row, from the brow down the back
      const tones = ['#ff9ec4', '#ffc48a', '#ffe58a', '#a8e6b0', '#93cdf5', '#c3a6f2'];
      tones.forEach((hex, i) => {
        const y = H * (0.985 - i * 0.105), at = d.surface(y, PI, -0.02), s = i % 2 ? 1 : -1;
        d.grow(null, soft({ path: line([0, at.y + 0.05, at.z + 0.14], [s * 0.05, at.y + 0.08, at.z - 0.12], [s * 0.13, at.y - 0.13, at.z - 0.21], [s * 0.15, at.y - 0.30, at.z - 0.12], [s * 0.25, at.y - 0.36, at.z - 0.14]), w: (t) => 0.155 * Math.sin(PI * (0.28 + 0.70 * t) ** 0.8) + 0.02, d: (t) => 0.105 * (1 - 0.45 * t), ends: [0.2, 0.16], nu: 48, nv: 30, base: hex, paint: (t, f, x, c) => blend(c, '#ffffff', 0.32 * bell(x + 0.35, 0.22) * smoothstep(f, 0, 0.6)) }));
      });
      d.grow(null, soft({ path: line([0.02, H * 1.0, 0.0], [0.13, H * 1.0, 0.24], [0.27, H * 0.9, 0.42]), w: (t) => 0.11 * Math.sin(PI * (0.3 + 0.7 * t)) + 0.02, d: 0.07, ends: [0.2, 0.25], nu: 42, nv: 28, base: '#ff9ec4', paint: (t, f, x, c) => blend(c, '#ffffff', 0.32 * bell(x + 0.35, 0.22) * smoothstep(f, 0, 0.6)) }));
      tail(d, [[0, 0, 0.05], [0.18, 0.2, -0.24], [0.52, 0.12, -0.42], [0.66, -0.16, -0.36], [0.86, -0.18, -0.3]], { w: (t) => 0.08 + 0.15 * Math.sin(PI * t ** 0.8), ends: [0.1, 0.2], nu: 52, nv: 44, base: '#ff9ec4', paint: (t, f, x, c) => { const k = clamp((x * 0.5 + 0.5) * 6 - 0.5, 0, 4.999), i = Math.floor(k); c.copy(color(tones[i])).lerp(color(tones[i + 1]), smoothstep(k - i, 0.2, 0.8)); } }, null, 0.36);
    },
  },
  'c-monkey': {
    name: 'קופיף בננה', say: 'או או! מי רוצה חצי בננה?', land: 'beach', height: 1.2, head: 0.06,
    look: { shape: 'egg', color: '#8d5a3e', material: 'fur', markings: 'plain' }, gloves: '#f1c8a0', socks: '#f1c8a0',
    sculpt: snout({ down: 0.2, h: 0.13, w: 0.26, out: 0.08 }),
    paint(c, y, phi, d) {
      tummy(c, '#f1c8a0', y, phi, d);
      const x = Math.abs(phi) * d.radiusAt(y), up = y - d.faceY;
      if (Math.abs(phi) < 1.6) blend(c, '#f7d3ae', Math.max(fade(Math.hypot((x - 0.2) / 0.27, (up - 0.02) / 0.25), 0.9, 1.05), fade(Math.hypot(x / 0.4, (up + 0.2) / 0.19), 0.88, 1.04)));
    },
    ears: (d) => d.earPair({ h: 0.64, out: 1.02, z: 0.0, lean: 1.25 }, rounded({ r: 0.17, base: '#8d5a3e', inner: '#f7d3ae', size: 0.8 }), { tufts: 250 }),
    build(d) {
      for (const s of [-1, 1]) { const n = new THREE.Mesh(sphereGeo(0.014, 10, 8), d.darkMat); d.surface(d.faceY - 0.13, s * 0.05, 0, n.position); d.acc.add(n); }
      tail(d, [[0, 0, 0.05], [0.2, -0.08, -0.22], [0.6, 0.0, -0.34], [0.82, 0.36, -0.3], [0.64, 0.62, -0.26], [0.48, 0.44, -0.24], [0.6, 0.33, -0.24]], { w: 0.055, ends: [0.06, 0.1], nu: 56, nv: 14, base: '#84533a' }, { tufts: 700, comb: [0, 1, 0], tuft: 0.045 });
    },
  },
  'c-axolotl': {
    name: 'אקסולוטל ורוד', say: 'אני מחייך תמיד, אפילו כשאני ישן.', land: 'crystal', height: 1.1, head: 0.05,
    look: { shape: 'round', color: '#ffb4c4', material: 'plush', markings: 'belly' },
    ears(d) {
      // three soft gills on each side, that wave like ears
      for (const side of [-1, 1]) for (let i = 0; i < 3; i++) {
        const y = d.shape.H * (0.84 - i * 0.12), pv = d.bone(`gill${side}${i}`, side * d.radiusAt(y) * 0.9, y, -0.05), long = 0.44 - 0.04 * i;
        pv.userData.baseZ = pv.rotation.z = -side * (0.75 + i * 0.4);
        d.grow(pv, soft({ path: line([0, -0.06, 0], [side * 0.03, long * 0.5, -0.02], [-side * 0.03, long, -0.06]), w: (t) => 0.06 + 0.075 * Math.sin(PI * t) * (1 + 0.17 * Math.sin(t * 31)), d: 0.048, ends: [0.1, 0.22], nu: 84, nv: 30, base: '#ff8aa6', paint: (t, f, x, c) => blend(c, '#ef5f86', smoothstep(Math.abs(x), 0.4, 0.95)) }));
        d.ears.push({ pv, side, type: 'own' });
      }
    },
    build(d) { tail(d, [[0, 0.02, 0.05], [0, -0.05, -0.3], [0, 0.04, -0.62], [0, 0.2, -0.86]], { side: new THREE.Vector3(0, 1, 0), w: (t) => 0.2 + 0.1 * Math.sin(PI * t), d: (t) => 0.15 * (1 - 0.8 * t), ends: [0.05, 0.3], base: '#ffa9bc', paint: (t, f, x, c) => blend(c, '#ff8aa6', smoothstep(Math.abs(x), 0.6, 0.95)) }); },
  },
  'c-yeti': {
    name: 'יטי פתית', say: 'גדול? אני? אני פשוט מאוד פלאפי.', land: 'snow', height: 1.55, head: 0.18,
    look: { shape: 'pear', color: '#eef6fb', material: 'fur', markings: 'plain' }, fur: { length: 0.12, tuft: 0.14 }, socks: '#8fb9dd', gloves: '#8fb9dd',
    paint(c, y, phi, d) { blend(c, '#8fb9dd', faceIn(y, phi, d, 0.46, 0.33, -0.06)); blend(c, '#cfe4f2', 0.8 * fade(y, 0.2, 0.9)); },
    build(d) { horns(d, { h: 0.27, w: 0.085, out: 0.6, lean: 0.55, hex: '#ffe9c4', tip: '#d9a86a', curl: 0.12 }); },
  },
  'c-lady': {
    name: 'חיפושית נקודה', say: 'כל נקודה היא משאלה אחת.', land: 'meadow', height: 0.95, head: 0.2,
    look: { shape: 'round', color: '#5a4a62', material: 'plush', markings: 'plain' }, socks: '#4a3d52',
    paint(c, y, phi, d) { blend(c, '#ffe9d2', faceIn(y, phi, d, 0.55, 0.37, -0.05)); },
    build(d) {
      // two wing cases with a line between them, and felt spots sewn on
      const back = [0, 0.42, -0.91], lift = 0.055;
      d.grow(null, cap(d, { axis: back, open: 1.47, lift, rim: 0.012, base: '#ec4a40', crease: (u, a) => 0.42 * bell(Math.cos(u) * Math.sin(a), 0.075) }));
      const seam = Array.from({ length: 15 }, (_, i) => { const a = lerp(-1.40, 1.43, i / 14) + Math.atan2(0.42, 0.91), v = [0, Math.sin(a), -Math.cos(a)]; return d.surface((d.shape.H / 2) * (1 + v[1]), v[2] > 0 ? 0 : PI, lift * 0.54); });
      d.grow(null, tinted(tubeGeo(new THREE.CatmullRomCurve3(seam), 44, 0.011, 8), '#5a2430'));
      for (const s of [-1, 1]) {
        for (const [h, turn, size] of [[0.80, 0.62, 0.17], [0.50, 0.52, 0.19], [0.63, 1.14, 0.15], [0.33, 1.10, 0.15], [0.24, 0.46, 0.12]]) d.grow(null, patch(d, { axis: toward(h, s * (PI - turn)), size, lift, thick: 0.014, base: '#3a2f3c' }));
        const b = d.bone(s < 0 ? 'feelL' : 'feelR', s * 0.17, 0.95 * d.shape.H, 0.12);
        d.grow(b, soft({ path: line([0, -0.03, 0], [s * 0.03, 0.15, 0.03], [s * 0.12, 0.27, 0.08]), w: (t) => lerp(0.024, 0.055, smoothstep(t, 0.68, 0.85)), ends: [0.1, 0.15], nv: 12, base: '#3d3340' }));
      }
    },
    move(d, { t, bones }) { bones.feelL.rotation.x = 0.12 * Math.sin(t * 3); bones.feelR.rotation.x = 0.12 * Math.sin(t * 3 + 0.8); },
  },
  'c-snail': {
    name: 'חילזון לאט־לאט', say: 'אין לי לאן למהר. הבית תמיד איתי.', land: 'meadow', height: 1.1, head: 0.25,
    shape: { H: 1.5, R: 0.56, f: (s, c) => c ** 0.6 * (1 - 0.06 * s), face: 0.7 },
    look: { color: '#f4cf9a', material: 'plush', markings: 'belly' }, foot: null, arm: null,
    // the body runs out into one long foot
    sculpt: (y, phi, d) => fade(y, 0.0, 0.5) * (0.12 + 0.6 * smoothstep(Math.abs(phi), 1.7, 3.0)),
    build(d) {
      // the shell is one form rolled up into itself
      const pts = [], n = 90;
      for (let i = 0; i <= n; i++) { const k = i / n, a = k * TAU * 2.3 - 1.2, r = 0.57 * (1 - k) ** 0.92; pts.push(new THREE.Vector3(0.20 * k, 0.92 + Math.sin(a) * r, -0.86 + Math.cos(a) * r)); }
      const shell = (s) => soft({ path: new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p.x * s, p.y, p.z))), w: (t) => 0.33 * (1 - 0.56 * t), d: (t) => 0.27 * (1 - 0.66 * t), ends: [0.12, 0.05], nu: d.detail === 'tiny' ? 130 : 190, nv: 32, base: '#ec8a70', paint: (t, f, x, c) => { blend(c, '#ffd9a0', smoothstep(Math.sin(t * 52), 0.05, 0.6)); blend(c, '#d96f63', 0.55 * smoothstep(-f, 0.25, 0.9)); } });
      const b = d.bone('shell', 0, 0, 0);
      d.grow(b, shell(1)); d.grow(b, shell(-1));
      for (const s of [-1, 1]) { const h = d.bone(s < 0 ? 'feelL' : 'feelR', s * 0.2, 0.95 * d.shape.H, 0.08); d.grow(h, soft({ path: line([0, -0.04, 0], [s * 0.03, 0.17, 0.02], [s * 0.09, 0.3, 0.05]), w: (t) => lerp(0.036, 0.062, smoothstep(t, 0.68, 0.86)), ends: [0.1, 0.18], nv: 14, base: '#f0c48a' })); }
    },
    move(d, { t, w, step, bones }) { bones.shell.rotation.x = 0.03 * Math.sin(step) * w; bones.feelL.rotation.z = 0.1 * Math.sin(t * 1.7); bones.feelR.rotation.z = 0.1 * Math.sin(t * 1.7 + 1); d.pivot.scale.z *= 1 + 0.05 * Math.sin(step) * w; },
  },
  'c-cactus': {
    name: 'קקטוס חבקן', say: 'הקוצים שלי הם תפרים. מותר לחבק!', land: 'mesa', height: 1.35, head: 0.18,
    look: { shape: 'bean', color: '#6fb87a', material: 'sewn', markings: 'plain' },
    sculpt: (y, phi, d) => 0.035 * Math.cos(phi * 10) * (1 - faceIn(y, phi, d, 0.42, 0.36, -0.06)) * smoothstep(y, 0.1, 0.4) * fade(y, d.shape.H * 0.8, d.shape.H * 0.98),
    paint(c, y, phi, d) { c.multiplyScalar(1 - 0.16 * smoothstep(-Math.cos(phi * 10), 0.3, 1) * (1 - faceIn(y, phi, d, 0.42, 0.36, -0.06))); },
    arm: (s) => soft({ path: line([-s * 0.08, -0.02, 0], [s * 0.2, -0.04, 0.02], [s * 0.3, 0.08, 0.03], [s * 0.3, 0.32, 0.03]), w: 0.105, ends: [0.15, 0.25], base: '#66ae72' }),
    build(d) {
      const { H } = d.shape, b = d.bone('flower', 0.08, H - 0.02, 0.03), petals = [];
      b.rotation.set(0.3, 0, -0.25);
      for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU, x = Math.sin(a), z = Math.cos(a); petals.push(soft({ path: line([x * 0.02, 0.0, z * 0.02], [x * 0.13, 0.09, z * 0.13], [x * 0.26, 0.08, z * 0.26]), side: new THREE.Vector3(z, 0, -x), w: (t) => 0.04 + 0.055 * Math.sin(PI * t), d: 0.025, ends: [0.2, 0.4], nu: 12, nv: 12, base: '#ff8fb0', paint: (t, f, xx, c) => blend(c, '#ffd1dc', smoothstep(t, 0.5, 1)) })); }
      petals.push(soft({ path: line([0, 0.02, 0], [0, 0.13, 0]), w: 0.075, ends: [0.4, 0.5], nu: 10, nv: 14, base: '#ffd15c' }));
      d.grow(b, mergeGeometries(petals));
      // thorns: two crossed threads
      const thread = new THREE.MeshStandardMaterial({ color: '#fff6df', roughness: 0.9 }), list = [];
      for (let i = 0; i < 34; i += d.detail === 'tiny' ? 3 : 1) {
        const phi = (Math.floor(((i * 0.618) % 1) * 10) / 10) * TAU, y = H * (0.14 + ((i * 0.382 + 0.05) % 1) * 0.7);
        if (faceIn(y, ((phi + PI) % TAU) - PI, d, 0.5, 0.42, -0.06) > 0.02) continue;
        for (const r of [0.7, -0.7]) { const o = new THREE.Object3D(); d.surface(y, phi, 0.006, o.position); d.orientOn(o, y, phi, r); o.updateMatrix(); list.push(capsuleGeo(0.0085, 0.07, 3, 6).applyMatrix4(o.matrix)); }
      }
      d.acc.add(new THREE.Mesh(mergeGeometries(list), thread));
    },
  },
  'c-monster': {
    name: 'מפלצת חיבוקים', say: 'בוּ! נבהלתם? לא? יופי, אז חיבוק!', land: 'moon', height: 1.4, head: 0.2,
    look: { shape: 'pear', color: '#54bfb5', material: 'fur', markings: 'plain' }, fur: { length: 0.11, tuft: 0.13 }, gloves: '#8f7fe0', socks: '#8f7fe0',
    paint(c, y, phi, d) { blend(c, '#8f7fe0', 0.85 * fade(y + 0.08 * Math.sin(phi * 5), 0.25, 0.85)); spots(c, y, phi, d, '#ffd15c', [[1.9, 1.25, 0.11], [-1.7, 1.0, 0.13], [2.7, 0.95, 0.14], [-2.6, 1.35, 0.1], [-2.9, 0.75, 0.1]], 0.9); },
    build(d) {
      horns(d, { h: 0.32, w: 0.09, out: 0.55, lean: 0.45, hex: '#ffe08a', tip: '#ff9d6b', curl: 0.14 });
      // one small tooth
      const y = d.faceY - 0.265; d.grow(null, soft({ path: line([0.045, y + 0.02, d.reach(y, 0) - 0.01], [0.047, y - 0.045, d.reach(y, 0) + 0.018]), w: 0.024, d: 0.014, ends: [0.2, 0.6], nu: 10, nv: 10, base: '#fffaf0' }));
    },
  },
  'c-cake': {
    name: 'קאפקייק דובדבן', say: 'אני לא לאכילה! אני לחיבוק.', land: 'sweets', height: 1.35, head: 0.68, gait: 'hop',
    shape: { H: 1.35, R: 0.86, f: (s, c) => c ** 0.42 * (0.9 + 0.12 * s), face: 0.52, arm: 0.42 },
    look: { color: '#f8c98f', material: 'clay', markings: 'plain' }, gloves: '#f29bb5', socks: '#f29bb5',
    sculpt: (y, phi, d) => 0.016 * Math.cos(phi * 26) * fade(y, 0.26, 0.42) * smoothstep(y, 0.02, 0.1),
    paint(c, y, phi, d) { blend(c, '#f29bb5', fade(y, 0.36, 0.4) * (0.72 + 0.28 * Math.cos(phi * 26))); },
    build(d) {
      // whipped cream, piped in one long roll that winds up to the cherry and hangs over the edge in soft drops
      const { H } = d.shape, b = d.bone('cream', 0, 0, 0), y0 = H * 0.86, rolls = 2.6;
      const cream = (a, k, out = 0) => {
        const turn = k * rolls - a / TAU, f = turn - Math.floor(turn), round = Math.sqrt(Math.max(0, 1 - (2 * f - 1) ** 2)), fat = 0.135 * (1 - 0.35 * k) * round * smoothstep(k, 0, 0.07) + out;
        const drop = 0.10 * (0.5 + 0.5 * Math.sin(a * 7 + 0.6 * Math.sin(a * 2))) ** 1.4 * fade(k, 0.02, 0.24), wide = 0.92 * (1 - k ** 1.7) + 0.02 * fade(k, 0, 0.2);
        return { p: [Math.sin(a) * (wide + fat * 0.78), y0 + 0.60 * k ** 0.92 + fat * 0.62 - drop, Math.cos(a) * (wide + fat * 0.78)], round };
      };
      const far = d.detail === 'tiny', around = steps(far ? 100 : 132, 36), up = steps(far ? 50 : 76, 16), g = new THREE.PlaneGeometry(1, 1, around, up + 3), at = g.attributes.position, tint = new Float32Array(at.count * 3), c = new THREE.Color();
      for (let i = 0; i < at.count; i++) {
        const column = i % (around + 1), row = up - Math.floor(i / (around + 1)), a = (column / around) * TAU;
        const { p, round } = cream(a, Math.max(0, row / up)), under = Math.max(0, -row) / 3;
        at.setXYZ(i, p[0] * (1 - 0.24 * under), p[1] - 0.035 * Math.sin(under * PI) + 0.03 * under, p[2] * (1 - 0.24 * under));
        c.set('#fff6ef');
        blend(c, '#ffc2d2', 0.75 * (1 - smoothstep(round, 0, 0.75)) + 0.35 * under);
        tint.set([c.r, c.g, c.b], i * 3);
      }
      g.setAttribute('color', new THREE.BufferAttribute(tint, 3));
      g.computeVertexNormals();
      closeSeam(g, up + 4, around + 1);
      d.grow(b, g);
      const sprinkle = ['#ff7f9f', '#ffd15c', '#7fd0f0', '#9ad98a'], list = [];
      for (let i = 0; i < 30; i++) {
        const a = i * 2.4, k = 0.10 + ((i * 0.37) % 1) * 0.66, { p, round } = cream(a, k, 0.004), o = new THREE.Object3D();
        if (round < 0.72) continue; // they lie on the rolls, not in the folds
        o.position.set(...p);
        o.rotation.set(a, i, a * 2);
        o.updateMatrix();
        list.push(tinted(capsuleGeo(0.018, 0.055, 4, 8).applyMatrix4(o.matrix), sprinkle[i % 4]));
      }
      d.grow(b, mergeGeometries(list));
      const top = H * 0.86 + 0.6;
      d.grow(b, soft({ path: line([0, top - 0.05, 0], [0, top + 0.21, 0]), w: 0.135, ends: [0.5, 0.45], base: '#e23c52' }));
      d.grow(b, soft({ path: line([0, top + 0.17, 0], [0.03, top + 0.3, 0], [0.1, top + 0.38, 0.02]), w: 0.014, ends: [0.05, 0.1], nv: 8, base: '#6b8f4a' }));
    },
    move(d, { t, w, joy, step, bones }) { bones.cream.scale.y = 1 + 0.02 * Math.sin(t * 2.1); },
  },
  'c-seal': {
    name: 'כלבת ים שלגית', say: 'ארף! תפסו כדור, אני מחזירה!', land: 'snow', height: 1.05, head: 0.02,
    look: { shape: 'pear', color: '#dfe7ee', material: 'fur', markings: 'plain' }, fur: { length: 0.05, tuft: 0.06 }, foot: null,
    sculpt: snout({ down: 0.18, h: 0.12, w: 0.22, out: 0.11 }),
    paint(c, y, phi, d) { muzzle(c, y, phi, d, '#ffffff', { w: 0.26, h: 0.14 }); spots(c, y, phi, d, '#b9c6d3', scattered(16, d.shape.H, { from: 1.3 }), 0.8); },
    arm: flipper({ base: '#cfd9e3', w: 0.12, long: 0.38, thick: 0.05 }), armFur: { tufts: 200, tuft: 0.04 },
    build(d) {
      nose(d, { down: 0.11 });
      // three whiskers on each side
      const list = []; for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { const y = d.faceY - 0.17 - i * 0.03, a = d.surface(y, s * 0.17, 0.0), b = a.clone().add(new THREE.Vector3(s * 0.2, 0.03 - i * 0.035, -0.02)); list.push(tubeGeo(new THREE.CatmullRomCurve3([a, a.clone().lerp(b, 0.5).add(new THREE.Vector3(0, 0.012, 0.03)), b]), 8, 0.0045, 5)); }
      d.acc.add(new THREE.Mesh(mergeGeometries(list), new THREE.MeshStandardMaterial({ color: '#7d8792', roughness: 0.8 })));
      // the body ends in a tail with two soft fins
      const b = d.bone('tail', 0, 0.16, -d.radiusAt(0.16) + 0.1);
      d.grow(b, soft({ path: line([0, 0.05, 0.1], [0, -0.03, -0.2], [0, -0.06, -0.42]), w: (t) => 0.26 - 0.15 * t, d: (t) => 0.18 - 0.1 * t, ends: [0.05, 0.2], base: '#dfe7ee' }), { tufts: 300, comb: [0, 0, -1] });
      for (const s of [-1, 1]) d.grow(b, soft({ path: line([0, -0.06, -0.32], [s * 0.12, -0.05, -0.5], [s * 0.27, -0.03, -0.62]), w: (t) => 0.05 + 0.08 * Math.sin(PI * t), d: 0.04, ends: [0.2, 0.35], base: '#cfd9e3' }), { tufts: 120, comb: [0, 0, -1] });
    },
  },
  'c-chick': {
    name: 'אפרוח צִיפּי', say: 'ציף! רק אתמול יצאתי מהביצה.', land: 'meadow', height: 0.8, head: 0.12,
    look: { shape: 'round', color: '#ffdb5e', material: 'fur', markings: 'plain' },
    arm: flipper({ base: '#ffcf47', w: 0.13, long: 0.3, thick: 0.06 }), foot: birdFoot('#f6953c', 0.12), flap: 22,
    build(d) {
      beak(d, { w: 0.085, long: 0.12, down: 0.14 });
      const top = d.bone('top', 0, d.shape.H - 0.03, 0.02);
      for (const [x, h] of [[-0.05, 0.2], [0.02, 0.26], [0.09, 0.17]]) d.grow(top, soft({ path: line([x * 0.3, -0.03, 0], [x, h * 0.6, 0], [x * 2.2, h, -0.03]), w: (t) => 0.032 * (1.1 - 0.5 * t), ends: [0.1, 0.3], nv: 10, base: '#ffcf47' }));
      tail(d, [[0, 0, 0.06], [0, 0.05, -0.1], [0, 0.15, -0.2]], { w: 0.12, d: 0.07, ends: [0.2, 0.4], base: '#ffcf47' }, { tufts: 200, comb: [0, 0.6, -1] }, 0.4);
    },
    move(d, k) { beakMoves(d, k); k.bones.top.rotation.z = 0.12 * Math.sin(k.t * 3); },
  },
  'c-polar': {
    name: 'דוב לבן כפור', say: 'השלג רך כמו שמיכה. בואו!', land: 'snow', height: 1.45, head: 0.1,
    look: { shape: 'pear', color: '#fbfaf4', material: 'fur', markings: 'plain', neck: 'bandana', neckColor: '#5aa7d6' },
    sculpt: snout({ down: 0.18, h: 0.13, w: 0.2, out: 0.15 }),
    ears: (d) => d.earPair({ h: 0.89, out: 0.88, lean: 0.45 }, rounded({ r: 0.15, base: '#f4f1e8', inner: '#ffd9cf' }), { tufts: 300 }),
    build(d) { nose(d, { down: 0.11, w: 0.07, h: 0.05 }); pompon(d, '#fbfaf4', 0.12); },
  },
  'c-cat': {
    name: 'חתולת ירח', say: 'מיאו. בלילה אני סופרת כוכבים.', land: 'moon', height: 1.25, head: 0.24,
    look: { shape: 'egg', color: '#5a5aa8', material: 'plush', markings: 'plain', iris: 'amber' },
    sculpt: snout({ down: 0.18, h: 0.1, w: 0.18, out: 0.06 }),
    paint(c, y, phi, d) {
      muzzle(c, y, phi, d, '#c9c6f0', { w: 0.21, h: 0.12 });
      // a crescent moon on the tummy, stars on the back
      const x = phi * d.radiusAt(y), b = y - 0.27 * d.shape.H;
      if (Math.abs(phi) < 1) blend(c, '#ffe38f', fade(Math.hypot(x, b), 0.225, 0.275) * smoothstep(Math.hypot(x - 0.12, b - 0.07), 0.17, 0.22));
      spots(c, y, phi, d, '#ffe9a8', scattered(18, d.shape.H, { from: 1.0, low: 0.15, high: 0.92, r: 0.028, more: 0.03 }));
    },
    ears: (d) => d.earPair({ h: 0.87, out: 0.64, z: 0.04, lean: 0.28 }, pointed({ w: 0.19, h: 0.42, base: '#5353a0', inner: '#f3a9c0', bend: 0.03 })),
    build(d) {
      nose(d, { down: 0.12, w: 0.042, h: 0.03, hex: '#f08aa5' });
      tail(d, [[0, 0, 0.05], [0.2, -0.06, -0.22], [0.58, 0.04, -0.34], [0.72, 0.44, -0.3], [0.56, 0.78, -0.24], [0.68, 0.98, -0.2]], { w: 0.075, ends: [0.06, 0.14], nu: 44, base: '#5353a0', paint: (t, f, x, c) => blend(c, '#ffe38f', smoothstep(t, 0.86, 0.9)) });
    },
  },
  'c-alien': {
    name: 'חייזר בליפ', say: 'בליפ בלופ! אצלכם הכול נצמד, נהדר!', land: 'moon', height: 1.3, head: 0.42,
    look: { shape: 'drop', color: '#93d85c', material: 'vinyl', markings: 'belly', iris: 'violet' },
    build(d) {
      for (const s of [-1, 1]) { const y = 0.86 * d.shape.H, b = d.bone(s < 0 ? 'feelL' : 'feelR', s * 0.17, y, 0.0); d.grow(b, soft({ path: line([0, -0.05, 0], [s * 0.08, 0.24, 0], [s * 0.2, 0.52, 0.03]), w: (t) => lerp(0.036, 0.1, smoothstep(t, 0.66, 0.84)), ends: [0.06, 0.17], nu: 34, base: '#86cc50', paint: (t, f, x, c) => blend(c, '#c79cf5', smoothstep(t, 0.66, 0.72)) })); }
    },
    move(d, { t, joy, bones }) { bones.feelL.rotation.z = 0.12 * Math.sin(t * 2.3) + 0.2 * joy * Math.sin(t * 13); bones.feelR.rotation.z = 0.12 * Math.sin(t * 2.3 + 1.2) - 0.2 * joy * Math.sin(t * 13); },
  },
  'c-star': {
    name: 'כוכב נופל', say: 'נפלתי מהשמיים, וזה דווקא נחמד פה.', land: 'moon', height: 1.25, head: 0, gait: 'hop',
    shape: { H: 1.7, R: 0.42, f: (s, c) => c ** 0.7, face: 0.55, arm: 0.3 }, arm: null, foot: null,
    look: { color: '#ffd45e', material: 'sewn', markings: 'plain' },
    form(p) { p.y += 0.34 * bell(p.x, 0.17) * fade(p.y, 0, 0.5); },
    // a padded star: flat from the front to the back, and as wide as a star is at every height
    sculpt(y, phi, d) {
      const t = y / d.shape.H, thick = d.radiusAt(y), wide = Math.max(thick, starWide(t));
      return 1 / Math.hypot(Math.sin(phi) / wide, Math.cos(phi) / thick) - thick;
    },
    paint(c, y, phi, d) { blend(c, '#ffb84d', 0.75 * smoothstep(Math.abs(phi * d.reach(y, phi)), 0.5, 1.1)); },
  },
  'c-octo': {
    name: 'תמנון דיו', say: 'יש לי שמונה ידיים, וכולן לחיבוקים!', land: 'beach', height: 1.1, head: 0.02,
    shape: { H: 1.5, R: 0.78, f: (s, c) => c ** 0.8 * (0.88 + 0.16 * s), face: 0.52, arm: 0.3 },
    look: { color: '#b58be0', material: 'plush', markings: 'plain' }, arm: null, foot: null,
    paint(c, y, phi, d) { spots(c, y, phi, d, '#d9bdf5', [[2.2, 1.2, 0.11], [-2.0, 1.05, 0.14], [2.9, 0.85, 0.12], [-2.8, 1.3, 0.09], [1.6, 0.95, 0.08], [0.55, 1.33, 0.08], [-0.6, 1.27, 0.1]]); },
    build(d) {
      for (let i = 0; i < 8; i++) {
        const a = ((i + 0.5) / 8) * TAU, x = Math.sin(a), z = Math.cos(a), b = d.bone(`arm${i}`, x * 0.42, 0.26, z * 0.42);
// a full round arm that curls up at its end; its pale underside shows in the curl
        d.grow(b, soft({ path: line([-x * 0.08, 0.10, -z * 0.08], [x * 0.24, -0.09, z * 0.24], [x * 0.47, -0.155, z * 0.47], [x * 0.66, -0.07, z * 0.66], [x * 0.68, 0.07, z * 0.68], [x * 0.575, 0.105, z * 0.575], [x * 0.545, 0.04, z * 0.545]), side: new THREE.Vector3(z, 0, -x), w: (t) => 0.185 * (1 - 0.80 * t ** 0.85), d: (t) => 0.16 * (1 - 0.78 * t ** 0.85), ends: [0.05, 0.07], nu: 54, nv: 24, base: '#b184de', paint: (t, f, xx, c) => { blend(c, '#ffe2f4', smoothstep(f, 0.30, 0.95)); blend(c, '#cfa6f2', 0.5 * smoothstep(t, 0.55, 1)); } }));
      }
    },
    move(d, { t, w, joy, step, bones }) { for (let i = 0; i < 8; i++) { const b = bones[`arm${i}`], a = ((i + 0.5) / 8) * TAU, k = 0.06 * Math.sin(t * 1.6 + i * 1.3) + 0.2 * Math.sin(step + i * 2.4) * w + joy * 0.35 * Math.abs(Math.sin(t * 7 + i)); b.rotation.x = -k * Math.cos(a); b.rotation.z = k * Math.sin(a); } },
  },
  'c-hamster': {
    name: 'אוגר לחיים', say: 'מה יש לי בלחיים? סוד!', land: 'mesa', height: 1.0, head: 0.08,
    look: { shape: 'round', color: '#f0b173', material: 'fur', markings: 'plain' },
    sculpt: (y, phi, c) => snout({ down: 0.17, h: 0.12, w: 0.2, out: 0.06 })(y, phi, c) + 0.11 * bell(y - faceOf(c) + 0.24, 0.17) * bell(Math.abs(phi) - 0.8, 0.42),
    paint(c, y, phi, d) { tummy(c, '#fffaf0', y, phi, d, { h: 0.34, w: 1.05 }); muzzle(c, y, phi, d, '#fffaf0', { w: 0.6, h: 0.2, down: 0.24 }); if (Math.abs(phi) < 0.5) blend(c, '#fffaf0', fade(Math.abs(phi) * d.radiusAt(y), 0.05, 0.1) * smoothstep(y - d.faceY, -0.2, -0.1) * fade(y - d.faceY, 0.3, 0.5)); blend(c, '#c98347', 0.7 * smoothstep(Math.abs(phi), 1.7, 2.6)); },
    ears: (d) => d.earPair({ h: 0.89, out: 0.85, lean: 0.4 }, rounded({ r: 0.13, base: '#d99557' }), { tufts: 220 }),
    build(d) { nose(d, { down: 0.11, w: 0.045, h: 0.034, hex: '#e8808a' }); pompon(d, '#f7cda0', 0.1); },
  },

  // ---------- animals with a part of their own in the world (`extra`: not friends to meet one by one) ----------
  rex: {
    name: 'רקסי', say: 'טפסו עליי, רצים!', land: 'dino', height: 3.1, head: 0.21, extra: true, seat: [0, 1.31, -1.1],
    shape: { H: 1.95, R: 0.68, f: (s, c) => c ** 0.72 * (1 - 0.02 * s), face: 0.76, arm: 0.5 }, armPhi: 1.05,
    look: { color: '#35b9a4', material: 'sewn', markings: 'plain' },
    // a big soft back runs out behind the head: that is where one rides
    sculpt: (y, phi, d) => 0.98 * smoothstep(Math.abs(phi), 1.1, 3.0) * fade(y, 0.72, 1.3) * smoothstep(y, 0.02, 0.3) + 0.12 * bell(y - 0.55, 0.45) * bell(Math.abs(phi) - 1.6, 0.8) + snout({ down: 0.18, h: 0.2, w: 0.34, out: 0.3 })(y, phi, d),
    paint(c, y, phi, d) {
      tummy(c, '#ffeec2', y, phi, d, { at: 0.24, h: 0.27, w: 0.95 });
      for (const [a, b, q] of [[1.9, 0.85, 0.13], [-1.75, 0.95, 0.12], [2.25, 0.5, 0.15], [-2.1, 0.55, 0.16], [2.4, 1.5, 0.11], [-2.6, 1.65, 0.1], [1.6, 0.35, 0.1]]) blend(c, '#2a9c8c', 0.85 * fade(Math.hypot((phi - a) * d.reach(y, phi), y - b), q - 0.03, q + 0.04));
    },
    foot: () => {
      // one soft foot with three toes
      const g = sphereGeo(1, 36, 18), at = g.attributes.position;
      for (let i = 0; i < at.count; i++) {
        const x = at.getX(i), y = at.getY(i), z = at.getZ(i), front = smoothstep(z, 0.1, 0.9), k = 1 + 0.1 * front * Math.cos(Math.atan2(x, z) * 7);
        at.setXYZ(i, x * k * 0.25, Math.max(-0.5, y) * 0.17 + 0.07, z * k * 0.33);
      }
      g.computeVertexNormals();
      return tinted(g, '#2fae9a', (x, y, z, c) => blend(c, '#ffeec2', smoothstep(z, 0.24, 0.3) * smoothstep(Math.cos(Math.atan2(x, z) * 7), 0.1, 0.6)));
    },
    build(d) {
      for (const f of d.feetGroup.children) f.position.set(Math.sign(f.position.x) * 0.4, 0, -0.12);
      for (const s of [-1, 1]) { const n = new THREE.Mesh(sphereGeo(0.02, 10, 8), d.darkMat); d.surface(d.faceY - 0.07, s * 0.1, 0, n.position); d.acc.add(n); }
      const orange = '#ff9f43', plate = (y, z, big, lean) => d.grow(null, soft({ path: line([0, y - 0.06, z], [0, y + big * 0.6, z - lean * 0.5], [0, y + big, z - lean]), side: new THREE.Vector3(0, 0, 1), w: (t) => big * 0.75 * (1 - 0.7 * t), d: (t) => 0.06 * (1 - 0.4 * t), ends: [0.05, 0.25], nu: 12, nv: 18, base: orange }));
      plate(1.93, 0.02, 0.24, 0.05); plate(1.82, -0.36, 0.2, 0.14); plate(1.56, -0.6, 0.14, 0.12);
      // the saddle: a stitched cushion with a raised back, and a handle to hold
      const cloth = '#ff6a4d', y0 = 1.13, z0 = -1.12;
      d.grow(null, soft({ path: line([0, y0 + 0.02, z0 - 0.4], [0, y0 + 0.0, z0], [0, y0 + 0.1, z0 + 0.36]), w: (t) => 0.42 - 0.05 * Math.sin(PI * t), d: 0.14, ends: [0.25, 0.25], base: cloth, paint: (t, f, x, c) => blend(c, '#ffd27a', smoothstep(Math.abs(x), 0.86, 0.93)) }));
      d.grow(null, soft({ path: line([0, y0 - 0.02, z0 - 0.36], [0, y0 + 0.17, z0 - 0.46], [0, y0 + 0.36, z0 - 0.5]), w: 0.32, d: 0.08, ends: [0.2, 0.4], base: cloth }));
      d.grow(null, soft({ path: line([-0.17, y0 + 0.1, z0 + 0.36], [-0.15, y0 + 0.36, z0 + 0.4], [0, y0 + 0.42, z0 + 0.41], [0.15, y0 + 0.36, z0 + 0.4], [0.17, y0 + 0.1, z0 + 0.36]), side: new THREE.Vector3(0, 0, 1), w: 0.036, ends: [0.05, 0.05], nu: 30, nv: 12, base: '#ffd27a' }));
      const b = d.bone('tail', 0, 0.5, -d.reach(0.5, PI) + 0.2);
      d.grow(b, soft({ path: line([0, 0, 0.1], [0, -0.08, -0.45], [0, 0.02, -0.95], [0, 0.34, -1.3]), w: (t) => 0.38 * (1 - 0.82 * t), ends: [0.05, 0.1], nu: 32, base: '#33b39f' }));
      for (let i = 0; i < 3; i++) d.grow(b, soft({ path: line([0, 0.2 - i * 0.03, -0.3 - i * 0.3], [0, 0.4 - i * 0.02, -0.38 - i * 0.32]), side: new THREE.Vector3(0, 0, 1), w: (t) => (0.13 - i * 0.02) * (1 - 0.7 * t), d: 0.045, ends: [0.05, 0.3], nu: 10, nv: 14, base: orange }));
    },
    wag: 0.12,
  },
  duck: {
    name: 'ברווז אגם', say: 'קוואק!', land: 'meadow', height: 0.85, head: 0, extra: true, swim: true, foot: null,
    shape: { H: 1.35, R: 0.58, f: (s, c) => c ** 0.8 * (1 - 0.1 * s) * (1 - 0.1 * bell(s + 0.02, 0.2)), face: 0.74, arm: 0.36 },
    look: { color: '#ffd34d', material: 'plush', markings: 'plain' },
    // the back runs out into a tail that turns up
    sculpt: (y, phi) => 0.62 * smoothstep(Math.abs(phi), 1.2, 3.1) * fade(y, 0.42, 0.86) * smoothstep(y, 0.0, 0.22) + 0.07 * bell(y - 0.35, 0.3),
    form(p) { p.y += 0.3 * smoothstep(-p.z, 0.65, 1.2) * smoothstep(p.y, 0.2, 0.6); },
    // a round wing of three feathers, each a little longer than the one below it
    arm: (s) => mergeGeometries([[0, 1, 0.115], [-0.085, 0.84, 0.1], [-0.155, 0.66, 0.085]].map(([down, long, w], i) => soft({
      path: line([-s * 0.02, 0.1 + down * 0.5, 0.06], [s * (0.09 - i * 0.012), 0.03 + down, -0.2 * long], [s * (0.13 - i * 0.012), 0.13 + down * 1.05, -0.56 * long]), side: new THREE.Vector3(0, 1, 0),
      w: (t) => w * (0.75 + 0.4 * Math.sin(PI * t ** 0.8)), d: 0.05, ends: [0.25, 0.22], nu: 40, nv: 28, base: '#ffc633', paint: (t, f, x, c) => blend(c, '#ffe07a', 0.6 * smoothstep(t, 0.55, 1)),
    }))),
    build(d) { beak(d, { w: 0.13, long: 0.2, down: 0.16, hex: '#ff9440' }); },
    move: beakMoves,
  },
  dolphin: {
    name: 'דולפין קפיצה', say: 'איייק! קופצים!', land: 'sea', height: 1.15, head: 0.1, extra: true, swim: true, foot: null,
    shape: { H: 1.2, R: 0.56, f: (s, c) => c ** 0.85, face: 0.6, arm: 0.36 },
    look: { color: '#6ea8d8', material: 'plush', markings: 'plain' },
    sculpt: (y, phi, d) => swimmer(y, phi, d, 1.35) + snout({ down: 0.21, h: 0.12, w: 0.2, out: 0.28 })(y, phi, d),
    paint(c, y, phi, d) { blend(c, '#f4fbff', fade(y + 0.1 * smoothstep(Math.abs(phi), 0.6, 2.6), 0.36, 0.5)); },
    arm: (s) => soft({ path: line([-s * 0.06, 0.06, 0], [s * 0.18, -0.1, -0.08], [s * 0.36, -0.2, -0.24]), side: new THREE.Vector3(0, 0, 1), w: (t) => 0.13 * (1 - 0.5 * t), d: 0.04, ends: [0.2, 0.35], base: '#5f9acb' }),
    build(d) {
      d.grow(null, soft({ path: line([0, 1.0, -0.42], [0, 1.24, -0.56], [0, 1.36, -0.82]), side: new THREE.Vector3(0, 0, 1), w: (t) => 0.2 * (1 - 0.7 * t), d: 0.055, ends: [0.05, 0.25], nu: 44, nv: 30, base: '#5f9acb' }));
      flukes(d, '#6ea8d8', '#5f9acb', 0.6, 1.0);
    },
    move: paddles,
  },
  whale: {
    name: 'לווייתן ענן', say: 'הוּוּוּם… שלום, קטנטנים.', land: 'sea', height: 1.6, head: 0.05, extra: true, swim: true, foot: null,
    shape: { H: 1.35, R: 0.82, f: (s, c) => c ** 0.7, face: 0.55, arm: 0.34 },
    look: { color: '#5b7fc0', material: 'sewn', markings: 'plain' },
    sculpt: (y, phi, d) => swimmer(y, phi, d, 1.5),
    paint(c, y, phi, d) { const low = fade(y + 0.12 * smoothstep(Math.abs(phi), 0.9, 2.6), 0.32, 0.4); blend(c, '#fff3df', low * (1 - 0.22 * smoothstep(Math.cos(phi * 17), 0.2, 0.9))); },
    arm: (s) => soft({ path: line([-s * 0.06, 0.06, 0], [s * 0.26, -0.06, -0.1], [s * 0.5, -0.12, -0.3]), side: new THREE.Vector3(0, 0, 1), w: (t) => 0.18 * (1 - 0.45 * t), d: 0.06, ends: [0.2, 0.35], base: '#4f72b3' }),
    build(d) { flukes(d, '#5b7fc0', '#4f72b3', 0.82, 1.0); },
    move: paddles,
  },
  turtle: {
    name: 'צב גלים', say: 'לאט ובטוח, תמיד מגיעים לחוף.', land: 'sea', height: 0.95, head: 0, extra: true, swim: true, foot: null,
    shape: { H: 1.25, R: 0.74, f: (s, c) => c ** 0.8, face: 0.52, arm: 0.34 },
    look: { color: '#a5d383', material: 'sewn', markings: 'plain' },
    sculpt: (y, phi) => 0.5 * smoothstep(Math.abs(phi), 1.2, 3.0) * bell(y - 0.55, 0.5),
    paint(c, y, phi, d) { tummy(c, '#fff3cf', y, phi, d, { at: 0.22, h: 0.26 }); },
    arm: (s) => soft({ path: line([-s * 0.06, 0.05, 0], [s * 0.28, -0.04, 0.06], [s * 0.58, -0.1, -0.12]), side: new THREE.Vector3(0, 0, 1), w: (t) => 0.1 + 0.08 * Math.sin(PI * t), d: 0.05, ends: [0.2, 0.35], base: '#94c572' }),
    build(d) {
      // a padded shell with a thick round rim, and quilted plates on it like the petals of a flower
      const back = [0, 0.30, -0.95], tilt = Math.atan2(0.30, 0.95), lift = 0.075;
      d.grow(null, cap(d, { axis: back, open: 1.34, lift, rim: 0.055, rimWide: 0.17, rimHex: '#f0d08c', base: '#dbe8a4' }));
      const plate = (a, u, size, hex, sides) => {
        const v = new THREE.Vector3(Math.sin(a) * Math.cos(u), Math.sin(a) * Math.sin(u), -Math.cos(a)).applyAxisAngle(new THREE.Vector3(1, 0, 0), tilt);
        d.grow(null, patch(d, { axis: v.toArray(), size: (q) => size * (1 + 0.055 * Math.cos(sides * q)), lift, thick: 0.045, around: 36, base: hex, paint: (t, q, p, c) => blend(c, '#3f8a68', 0.55 * smoothstep(t, 0.5, 1)) }));
      };
      plate(0, 0, 0.33, '#57ad84', 6);
      for (let i = 0; i < 6; i++) plate(0.66, (i / 6) * TAU, 0.285, i % 2 ? '#4f9f7a' : '#5fb58c', 6);
      if (d.detail !== 'tiny') for (let i = 0; i < 12; i++) plate(1.055, ((i + 0.5) / 12) * TAU, 0.105, '#4f9f7a', 4);
      for (const s of [-1, 1]) { const b = d.bone(s < 0 ? 'backL' : 'backR', s * 0.42, 0.24, -0.75); d.grow(b, soft({ path: line([-s * 0.04, 0, 0.1], [s * 0.16, -0.03, -0.12], [s * 0.28, -0.06, -0.34]), side: new THREE.Vector3(1, 0, 0), w: 0.12, d: 0.045, ends: [0.2, 0.4], base: '#94c572' })); } tail(d, [[0, 0, 0.05], [0, -0.03, -0.12], [0, -0.05, -0.22]], { w: (t) => 0.08 * (1 - 0.6 * t), ends: [0.1, 0.3], base: '#94c572' }, null, 0.3); },
    move(d, k) { paddles(d, k); const a = 0.35 * Math.sin(k.t * 2.4 + 1); k.bones.backL.rotation.y = a; k.bones.backR.rotation.y = -a; },
  },
};

/** The body of a sea animal: from above, a drop that runs out into the tail */
export const swimmer = (y, phi, d, long) => { const a = smoothstep(Math.abs(phi), 1.35, PI); return long * a * a * bell(y - d.shape.H * 0.5, d.shape.H * 0.27); };
/** The tail of a dolphin or a whale, on a joint of its own */
const flukes = (d, hex, dark, wide, back) => {
  const y = d.shape.H * 0.5, b = d.bone('tail', 0, y, -d.reach(y, PI) + 0.36);
  d.grow(b, soft({ path: line([0, 0, 0.2], [0, 0, -0.3], [0, 0.03, -0.62 * back]), w: (t) => 0.2 * (1 - 0.55 * t), ends: [0.1, 0.2], base: hex }));
  for (const s of [-1, 1]) d.grow(b, soft({ path: line([-s * 0.04, 0.02, -0.46 * back], [s * wide * 0.42, 0.03, -0.66 * back], [s * wide * 0.8, 0.04, -0.96 * back]), w: (t) => 0.1 + 0.11 * Math.sin(PI * t), d: 0.045, ends: [0.2, 0.35], base: dark }));
};
/** Swimming: the tail beats up and down, the fins row */
export function paddles(d, { t, w, bones }) {
  const beat = Math.sin(t * (2.6 + 3.4 * w));
  if (bones.tail) { bones.tail.rotation.set(0.32 * beat, 0, 0); d.pivot.rotation.x += 0.05 * Math.sin(t * (2.6 + 3.4 * w) + 1.2); }
  d.arms.forEach(({ pv, side }) => { pv.rotation.z = side * 0.25 * Math.sin(t * 2.4 + 0.6); });
}

/** Half the width of a soft five-pointed star, from its feet (0) to its top (1) */
function starWide(t) {
  let i = 1;
  while (i < STAR.length - 1 && STAR[i][0] < t) i++;
  const [a, from] = STAR[i - 1], [b, to] = STAR[i];
  return lerp(from, to, smoothstep(t, a, b));
}
const STAR = [[0, 0.4], [0.07, 0.62], [0.2, 0.56], [0.42, 0.46], [0.575, 0.90], [0.63, 0.96], [0.68, 0.90], [0.79, 0.3], [1, 0.02]];
/** The patch a face looks out of: 1 inside */
function faceIn(y, phi, d, w, h, up = -0.07) {
  return Math.abs(phi) > 1.6 ? 0 : fade(Math.hypot((phi * d.radiusAt(y)) / w, (y - faceOf(d) - up) / h), 0.82, 1.08);
}
/** A lion's mane: a full ring round the face, closed at the back */
function mane(y, phi, d) {
  const up = y - faceOf(d), k = Math.hypot((Math.abs(phi) * d.radiusAt(y)) / 0.5, (up + 0.02) / 0.42);
  return smoothstep(k, 0.9, 1.25) * smoothstep(up, -0.55, -0.32);
}
/** Round curls of wool, spread evenly over the body: 1 on top of a curl, 0 in the gaps */
const CURLS = Array.from({ length: 74 }, (_, i) => { const y = 1 - (2 * (i + 0.5)) / 74, a = i * 2.39996, r = Math.sqrt(1 - y * y); return [Math.cos(a) * r, y, Math.sin(a) * r]; });
function curls(y, phi, d) {
  const s = clamp((2 * y) / d.shape.H - 1, -1, 1), c = Math.sqrt(1 - s * s), x = Math.sin(phi) * c, z = Math.cos(phi) * c;
  let near = 9;
  for (const [a, b, e] of CURLS) near = Math.min(near, (a - x) ** 2 + (b - s) ** 2 + (e - z) ** 2);
  return Math.sqrt(Math.max(0, 1 - near / 0.064));
}

const SCREEN = { y: -0.06, h: 0.3, w: 0.52 };
/** The robot's padded face: a rectangle with soft corners. 1 inside it, 0 outside */
function screen(y, phi, d, soften) {
  if (Math.abs(phi) > 1.4) return 0;
  const a = Math.abs((phi * d.radiusAt(y) * 1.03) / SCREEN.w), b = Math.abs((y - faceOf(d) - SCREEN.y) / SCREEN.h), k = (a ** 5 + b ** 5) ** 0.2;
  return fade(k, 1 - soften / SCREEN.h, 1 + soften / SCREEN.h);
}
