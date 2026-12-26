// Home: hollo-engine, characters/creature-rares.ts. Change it there; the app and the games bring it over.
// (c) 2026 The Hollo authors. All rights reserved: see LICENSE-CHARACTERS.md in Hollo.
// @ts-nocheck — plain JS on the Companion's own rig, like creature-kinds.ts
/**
 * The rare ones: friends that show up only now and then. Same family, same soft forms and finishes as
 * creature-kinds.ts. What makes each of them rare is its own shape and one thing that only it does
 * (`move`), never a brighter colour. `rare` = the degree, 3 to 6, as in the game's collection.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { sphereGeo, steps } from './geo';
import { cap, clamp, fade, lerp, line, patch, smoothstep, soft, tinted, toward } from './creature-parts';
import { CREAM, INK, beak, bell, blend, cheeks, eyePatches, faceOf, flipper, horns, muzzle, nose, paddles, pointed, pompon, rounded, scattered, snout, spots, swimmer, tail, tummy, birdFoot } from './creature-kinds';

const PI = Math.PI, TAU = PI * 2, V = THREE.Vector3;
/** How far a creature has turned over, eased, for those that roll or lie on their back */
const ease = (d, key, to, dt, k = 5) => (d[key] = lerp(d[key] ?? 0, to, 1 - Math.exp(-dt * k)));
/** A small flower with five petals round a middle, opened towards `dir` */
const flower = (at, dir, r, hex, heart = '#ffd76a') => {
  const q = new THREE.Quaternion().setFromUnitVectors(new V(0, 1, 0), dir.clone().normalize()), list = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU, x = Math.cos(a), z = Math.sin(a);
    list.push(soft({ path: line([x * r * 0.1, 0, z * r * 0.1], [x * r * 0.6, r * 0.2, z * r * 0.6], [x * r, r * 0.22, z * r]), side: new V(-z, 0, x), w: (t) => r * 0.5 * (0.45 + 0.75 * Math.sin(PI * t ** 0.8)), d: r * 0.1, ends: [0.2, 0.35], nu: 10, nv: 12, base: hex, paint: (t, f, u, c) => blend(c, '#ffffff', 0.45 * smoothstep(t, 0.4, 1)) }));
  }
  const b = sphereGeo(1, 12, 8);
  b.scale(r * 0.3, r * 0.22, r * 0.3).translate(0, r * 0.13, 0);
  list.push(tinted(b, heart));
  const g = mergeGeometries(list.map((e) => { const n = e.index ? e.toNonIndexed() : e; for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) n.deleteAttribute(k); return n; }));
  return g.applyQuaternion(q).translate(at.x, at.y, at.z);
};
/** A joint turned about a point of its own, for a body that rolls over */
const about = (d, y, rx) => {
  d.pivot.rotation.x += rx;
  const c = Math.cos(rx), s = Math.sin(rx);
  d.pivot.position.y += y - y * c;
  d.pivot.position.z = -y * s;
};

export const RARE_KINDS = {
  // ---------- rare ----------
  'c-capy': {
    name: 'קפיברה מנדרינה', say: 'לאט, לאט. מי שלא ממהר, המנדרינה לא נופלת לו.', land: 'meadow', height: 1.35, head: 0.3, rare: 3,
    look: { shape: 'bean', color: '#b98558', material: 'fur', markings: 'plain' }, fur: { length: 0.055, tuft: 0.065 }, gloves: '#7a5238', socks: '#7a5238',
    // the long blunt nose of a capybara: wide and flat in front
    sculpt: (y, phi, d) => (Math.abs(phi) > 1.4 ? 0 : 0.27 * smoothstep(0.24 - Math.abs(y - faceOf(d) + 0.2), 0, 0.17) * smoothstep(0.35 - Math.abs(phi * d.radiusAt(y)), 0, 0.2)),
    paint(c, y, phi, d) {
      const x = Math.abs(phi) * d.radiusAt(y), up = y - d.faceY;
      if (Math.abs(phi) < 1.5) blend(c, '#8b5d3f', 0.75 * fade(Math.hypot(x / 0.33, (up + 0.2) / 0.22), 0.6, 1.1));
      tummy(c, '#dcb384', y, phi, d, { at: 0.22, h: 0.24, w: 0.85 });
    },
    ears: (d) => d.earPair({ h: 0.88, out: 0.86, lean: 0.75 }, rounded({ r: 0.1, deep: 0.06, base: '#95653f', inner: '#d9a184' }), { tufts: 160 }),
    build(d) {
      for (const s of [-1, 1]) { const n = new THREE.Mesh(sphereGeo(0.03, 12, 8), d.darkMat); n.scale.set(1, 0.7, 0.6); d.surface(d.faceY - 0.1, s * 0.13, 0, n.position); d.acc.add(n); }
      // the mandarin that never falls down, with its leaf
      const b = d.bone('fruit', 0, d.shape.H * 0.985, 0.03), g = sphereGeo(1, 34, 24), at = g.attributes.position;
      for (let i = 0; i < at.count; i++) { const y = at.getY(i), a = Math.atan2(at.getX(i), at.getZ(i)), dent = 1 - 0.1 * Math.exp(-(((1 - Math.abs(y)) / 0.07) ** 2)) + 0.012 * Math.cos(a * 9) * (1 - y * y); at.setXYZ(i, at.getX(i) * 0.215 * dent, y * 0.17 * dent + 0.15, at.getZ(i) * 0.215 * dent); }
      g.computeVertexNormals();
      d.grow(b, tinted(g, '#ff9a2e', (x, y, z, c) => blend(c, '#ffc05a', 0.55 * smoothstep(y, 0.18, 0.31))));
      d.grow(b, soft({ path: line([0, 0.29, 0], [0.01, 0.37, 0.0]), w: 0.018, ends: [0.1, 0.3], nu: 8, nv: 8, base: '#6d5a33' }));
      d.grow(b, soft({ path: line([0, 0.33, 0], [0.12, 0.4, 0.03], [0.25, 0.36, 0.05]), side: new V(0, 0, 1), w: (t) => 0.075 * Math.sin(PI * clamp(t, 0, 1) ** 0.8) + 0.01, d: 0.018, ends: [0.1, 0.2], base: '#58a84a', paint: (t, f, x, c) => blend(c, '#a6d977', bell(x, 0.12) * 0.8) }));
    },
    move(d, { t, w, step, joy, bones }) {
      // it sways on the head against every step, and hops when there is something to be happy about
      bones.fruit.rotation.z = 0.05 * Math.sin(t * 1.3) - 0.16 * Math.sin(step) * w;
      bones.fruit.rotation.x = 0.05 * Math.sin(t * 1.7 + 1);
      bones.fruit.position.y = d.shape.H * 0.985 + 0.5 * joy * Math.abs(Math.sin(t * 7 - 0.7));
    },
  },
  'c-fennec': {
    name: 'פנק מדבר', say: 'שמעתי אתכם מגיעים כבר לפני שעה!', land: 'mesa', height: 1.45, head: 0.86, rare: 3,
    look: { shape: 'animal', color: '#f1cf98', material: 'fur', markings: 'plain' }, fur: { length: 0.06, tuft: 0.075 },
    sculpt: (y, phi, c) => snout({ down: 0.18, h: 0.12, w: 0.15, out: 0.17 })(y, phi, c) + cheeks(y, phi, c, 0.09),
    paint(c, y, phi, d) {
      const x = Math.abs(phi) * d.radiusAt(y), up = y - d.faceY, top = -0.12 + 0.2 * smoothstep(x, 0.05, 0.42);
      blend(c, '#fff8ea', fade(up, top - 0.06, top + 0.04) * fade(x, 0.42, 0.56) * smoothstep(y, 0.04, 0.2));
    },
    // ears as long as the rest of it, and each one listens on its own
    ears: (d) => d.earPair({ h: 0.85, out: 0.66, z: 0.0, lean: 0.52 }, (s) => soft({ path: line([0, -0.1, 0], [s * 0.05, 0.5, 0.02], [s * 0.02, 1.14, -0.03]), w: (t) => 0.42 * Math.sin(PI * clamp(0.16 + 0.84 * t, 0, 1) ** 0.86) ** 0.8 * (1 - 0.18 * t) + 0.015, d: 0.075, ends: [0.1, 0.14], cup: 0.95, nu: 40, nv: 30, base: '#efc88c', paint: (t, f, x, c) => { if (f > 0) { blend(c, '#ffd8c6', fade(Math.abs(x), 0.55, 0.85) * smoothstep(t, 0.06, 0.2)); blend(c, '#fff8ea', 0.75 * bell(Math.abs(x) - 0.7, 0.14) * fade(t, 0.55, 0.85)); } } }), { tufts: 900, comb: [0, 1, 0], length: 0.04, tuft: 0.06 }),
    build(d) {
      nose(d, { down: 0.112, w: 0.05, h: 0.038 });
      tail(d, [[0, 0, 0.05], [0.22, -0.02, -0.24], [0.5, 0.16, -0.36], [0.6, 0.5, -0.32]], { w: (t) => 0.07 + 0.15 * Math.sin(PI * clamp(t * 0.98, 0, 1) ** 0.85), ends: [0.08, 0.2], nu: 36, base: '#edc489', paint: (t, f, x, c) => blend(c, '#6b4636', smoothstep(t, 0.76, 0.83)) }, { tufts: 1500, comb: [0.2, 1, 0], length: 0.07, tuft: 0.1 }, 0.3);
    },
    move(d, { t }) {
      for (const [i, e] of d.ears.entries()) { const k = Math.sin(t * 0.7 + i * 2.6); e.pv.rotation.y = e.side * 0.5 * smoothstep(k, 0.1, 0.7) - e.side * 0.25 * smoothstep(-k, 0.3, 0.9); }
    },
  },
  'c-redpanda': {
    name: 'פנדה אדומה', say: 'אני מרימה ידיים כדי להיראות ענקית. עובד?', land: 'forest', height: 1.35, head: 0.24, rare: 3,
    look: { shape: 'animal', color: '#c9582e', material: 'fur', markings: 'plain' }, gloves: '#3c2422', socks: '#3c2422',
    sculpt: (y, phi, c) => snout({ down: 0.18, h: 0.12, w: 0.18, out: 0.12 })(y, phi, c) + cheeks(y, phi, c, 0.11),
    paint(c, y, phi, d) {
      const x = Math.abs(phi) * d.radiusAt(y), up = y - d.faceY;
      if (y < d.faceY - 0.36) blend(c, '#43282a', fade(Math.abs(phi), 1.0, 1.5) * smoothstep(d.faceY - 0.36 - y, 0, 0.08)); // a dark belly, as the real ones have
      muzzle(c, y, phi, d, '#fff4e6', { w: 0.23, h: 0.13, down: 0.2 });
      if (Math.abs(phi) < 1.7) { blend(c, '#fff4e6', fade(Math.hypot((x - 0.53) / 0.17, (up + 0.1) / 0.17), 0.75, 1.1)); blend(c, '#fff4e6', fade(Math.hypot((x - 0.24) / 0.11, (up - 0.235) / 0.055), 0.7, 1.15)); blend(c, '#8b3a24', 0.8 * bell(x - 0.36, 0.05) * fade(Math.abs(up + 0.24), 0.05, 0.16)); }
    },
    ears: (d) => d.earPair({ h: 0.87, out: 0.78, lean: 0.55 }, pointed({ w: 0.2, h: 0.32, base: '#fff4e6', inner: '#7a332b', bend: 0.02 }), { tufts: 380, comb: [0, 1, 0] }),
    build(d) {
      nose(d, { down: 0.12 });
      tail(d, [[0, 0, 0.05], [0.24, -0.08, -0.3], [0.62, 0.0, -0.46], [0.86, 0.38, -0.42], [0.84, 0.86, -0.3]], { w: (t) => 0.1 + 0.15 * Math.sin(PI * clamp(0.06 + 0.9 * t, 0, 1) ** 0.75), ends: [0.06, 0.16], nu: 64, base: '#c9582e', paint: (t, f, x, c) => { blend(c, '#f0a765', smoothstep(Math.sin(t * 36), -0.1, 0.35)); blend(c, '#43282a', smoothstep(t, 0.9, 0.94)); } }, { tufts: 2400, comb: [0.2, 1, 0], length: 0.07, tuft: 0.1 }, 0.3);
    },
    move(d, { t, w, dt }) {
      // stands up tall with both hands in the air, looks round, and comes down again
      const up = ease(d, 'tall', w < 0.1 && Math.sin(t * 0.55) > 0.45 ? 1 : 0, dt, 6);
      d.arms.forEach(({ pv, side }) => { pv.rotation.z = lerp(pv.rotation.z, side * (2.5 + 0.08 * Math.sin(t * 9)), up); });
      d.pivot.scale.y *= 1 + 0.07 * up; d.pivot.rotation.z += 0.05 * up * Math.sin(t * 2.2);
    },
  },
  'c-otter': {
    name: 'לוטרת צדף', say: 'הצדף הזה שלי! טוב, אפשר גם לשתף.', land: 'sea', height: 1.25, head: 0.02, rare: 3, swim: true, armPhi: 0.72,
    look: { shape: 'bean', color: '#8a5f45', material: 'fur', markings: 'plain' }, gloves: '#5c3d2e', socks: '#5c3d2e',
    sculpt: (y, phi, c) => snout({ down: 0.18, h: 0.13, w: 0.24, out: 0.13 })(y, phi, c) + cheeks(y, phi, c, 0.07),
    paint(c, y, phi, d) {
      const up = y - d.faceY; blend(c, '#ecd3b2', fade(Math.hypot((Math.abs(phi) * d.radiusAt(y)) / 0.6, (up + 0.02) / 0.4), 0.7, 1.15)); tummy(c, '#c79a76', y, phi, d, { at: 0.24, h: 0.28, w: 0.9 }); muzzle(c, y, phi, d, '#fff3e2', { w: 0.24, h: 0.12 });
    },
    ears: (d) => d.earPair({ h: 0.84, out: 0.92, lean: 0.9 }, rounded({ r: 0.085, deep: 0.05, base: '#7a523b', inner: '#d9a184' }), { tufts: 120 }),
    build(d) {
      nose(d, { down: 0.1, w: 0.07, h: 0.05 });
      // the scallop shell it holds on its tummy
      const y = 0.5, at = d.surface(y, 0, 0.1), b = d.bone('shell', 0, y, at.z), n = 9, turn = steps(54, 24), rows = steps(12, 6), P = [], C = [], I = [], c = new THREE.Color(), hub = -0.19;
      for (let k = 0; k <= rows; k++) for (let i = 0; i <= turn; i++) { const u = lerp(-1.25, 1.25, i / turn), r = (k / rows) * 0.4 * (0.9 + 0.1 * Math.cos(u * 1.2)) * (1 + 0.025 * Math.cos(u * n * 2.5) * (k / rows)), rib = Math.cos(u * n * 2.5) * 0.014 * (k / rows), hump = 0.11 * Math.sin(PI * clamp(k / rows, 0, 1) ** 0.7) * Math.cos(u * 0.9); P.push(Math.sin(u) * r, hub + Math.cos(u) * r, hump + rib); c.set('#ff9d86').lerp(new THREE.Color('#fff0dd'), 0.55 * smoothstep(Math.cos(u * n * 2.5), -0.2, 0.7) + 0.3 * (1 - k / rows)); C.push(c.r, c.g, c.b); }
      const row = turn + 1, N = P.length / 3; for (let i = 0; i < N; i++) { P.push(P[i * 3], P[i * 3 + 1], -P[i * 3 + 2] * 0.45 - 0.012); C.push(C[i * 3], C[i * 3 + 1], C[i * 3 + 2]); }
      for (let k = 0; k < rows; k++) for (let i = 0; i < turn; i++) { const a = k * row + i, e = a + row; I.push(a, a + 1, e, e, a + 1, e + 1, N + a, N + e, N + a + 1, N + e, N + e + 1, N + a + 1); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(P.length / 3 * 2), 2)); g.setIndex(I); g.computeVertexNormals(); d.grow(b, g);
      tail(d, [[0, 0, 0.05], [0, -0.06, -0.3], [0, -0.02, -0.62], [0, 0.04, -0.86]], { w: (t) => 0.15 * (1 - 0.5 * t), d: (t) => 0.09 * (1 - 0.5 * t), ends: [0.05, 0.25], base: '#7a523b' }, { tufts: 500 }, 0.2);
    },
    // on the water it lies on its back and rocks, with both hands on the shell; `d.afloat` is set by the game
    move(d, { t, joy, bones, dt }) {
      const lie = ease(d, 'lie', d.afloat ? 1 : 0, dt, 3);
      if (lie > 0.01) { about(d, 0.55, -1.28 * lie); d.pivot.rotation.z += 0.09 * lie * Math.sin(t * 1.1); d.feetGroup.position.set(0, 0.55 * lie, 0.5 * lie); d.feetGroup.rotation.x = -1.28 * lie; }
      else { d.feetGroup.position.set(0, 0, 0); d.feetGroup.rotation.x = 0; d.pivot.position.z = 0; }
      d.arms.forEach(({ pv, side }) => { pv.rotation.x = lerp(pv.rotation.x, -0.5, 0.85); pv.rotation.z = lerp(pv.rotation.z, -side * 0.75, 0.85); });
      bones.shell.rotation.z = 0.1 * Math.sin(t * 2.2) + 0.5 * joy * Math.sin(t * 14);
    },
  },
  'c-dumbo': {
    name: 'תמנונית אוזניים', say: 'אלה לא אוזניים, אלה סנפירים! אבל אני כן שומעת טוב.', land: 'sea', height: 1.2, head: 0, rare: 3, swim: true, foot: null, arm: null,
    shape: { H: 1.5, R: 0.72, f: (s, c) => c ** 0.8 * (1 + 0.12 * bell(s + 0.55, 0.3)), face: 0.5, arm: 0.3 },
    look: { color: '#ffb48f', material: 'plush', markings: 'plain' },
    paint(c, y, phi, d) { blend(c, '#ffd9b8', 0.7 * fade(y, 0.2, 0.62)); spots(c, y, phi, d, '#fff0dc', scattered(13, d.shape.H, { from: 1.2, low: 0.55, high: 0.93, r: 0.05, more: 0.05 }), 0.75); },
    build(d) {
      for (const s of [-1, 1]) { const y = d.shape.H * 0.74, b = d.bone(s < 0 ? 'finL' : 'finR', s * d.radiusAt(y) * 0.86, y, -0.02); d.grow(b, soft({ path: line([-s * 0.05, -0.02, 0], [s * 0.26, 0.12, -0.02], [s * 0.52, 0.1, -0.05]), side: new V(0, 1, 0), w: (t) => 0.09 + 0.17 * Math.sin(PI * t ** 0.75), d: 0.05, ends: [0.15, 0.35], cup: 0.8, nu: 32, base: '#ff9f7c', paint: (t, f, x, c) => blend(c, '#ffe0c8', fade(Math.hypot(x, (t - 0.55) * 1.7), 0.3, 0.75) * smoothstep(f, 0, 0.4)) })); }
      // one skirt of eight short arms with a web between them
      const n = steps(96, 48), rows = steps(14, 8), P = [], C = [], U = [], I = [], c = new THREE.Color(), y0 = 0.42, r0 = d.radiusAt(y0) - 0.03;
      for (let k = 0; k <= rows; k++) for (let i = 0; i <= n; i++) { const a = (i / n) * TAU, t = k / rows, arm = 0.5 + 0.5 * Math.cos(a * 8), far = r0 + t * (0.28 + 0.34 * arm), low = y0 - 0.38 * Math.sin(t * 1.7) + 0.12 * t * t * arm; P.push(Math.sin(a) * far, low, Math.cos(a) * far); U.push(i / n * 8, t); c.set('#ff9f7c').lerp(new THREE.Color('#ffd0b0'), smoothstep(t, 0.55, 1) * 0.8); C.push(c.r, c.g, c.b); }
      const row = n + 1, N = P.length / 3; for (let i = 0; i < N; i++) { const t = Math.floor(i / row) / rows; P.push(P[i * 3], P[i * 3 + 1] - 0.05 * (1 - t) - 0.012, P[i * 3 + 2]); U.push(U[i * 2], U[i * 2 + 1]); c.set('#ffc6a6'); C.push(c.r, c.g, c.b); }
      for (let k = 0; k < rows; k++) for (let i = 0; i < n; i++) { const a = k * row + i, e = a + row; I.push(a, e, a + 1, e, e + 1, a + 1, N + a, N + a + 1, N + e, N + e, N + a + 1, N + e + 1); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I); g.computeVertexNormals(); d.grow(d.bone('skirt', 0, 0, 0), g);
    },
    move(d, { t, w, bones }) {
      const beat = Math.sin(t * (3 + 3 * w)); for (const s of [-1, 1]) { const b = bones[s < 0 ? 'finL' : 'finR']; b.rotation.z = s * (0.15 + 0.6 * beat); b.rotation.y = -s * 0.25 * Math.cos(t * (3 + 3 * w)); }
      const k = 1 + 0.13 * Math.sin(t * (3 + 3 * w) + 1.4); bones.skirt.scale.set(k, 2 - k, k); d.pivot.position.y += 0.05 * beat;
    },
  },
  // ---------- very rare ----------
  'c-platypus': {
    name: 'ברווזן פלופ', say: 'קצת ברווז, קצת בונה, והמון אני.', land: 'meadow', height: 1.2, head: 0.02, rare: 4,
    look: { shape: 'pear', color: '#8c6248', material: 'fur', markings: 'plain' }, fur: { length: 0.05, tuft: 0.06 }, foot: birdFoot('#5d6f86', 0.19),
    paint(c, y, phi, d) { tummy(c, '#efdcc0', y, phi, d, { at: 0.24, h: 0.27 }); blend(c, '#efdcc0', fade(Math.hypot(Math.abs(phi) * d.radiusAt(y) - 0.45, y - d.faceY - 0.03) / 0.09, 0.6, 1.1) * (Math.abs(phi) < 1.5 ? 1 : 0)); },
    arm: flipper({ base: '#7a533c', tip: '#5d6f86', w: 0.15, long: 0.4 }), armFur: { tufts: 150, tuft: 0.04 },
    build(d) {
      // a bill like a soft spoon, much wider than a duck's
      d.mouth.mesh.visible = d.tongue.mesh.visible = false; const y = d.faceY - 0.17, z = d.reach(y, 0) - 0.07;
      for (const [name, low] of [['bill', 0], ['jaw', 1]]) d.grow(d.bone(name, 0, y, z), soft({ path: line([0, low ? -0.04 : 0.02, 0], [0, low ? -0.06 : 0.005, 0.2], [0, low ? -0.05 : 0.015, low ? 0.4 : 0.46]), w: (t) => (low ? 0.22 : 0.265) * (0.82 + 0.4 * smoothstep(t, 0.2, 0.75)), d: (t) => (low ? 0.03 : 0.055) * (1 - 0.35 * t), ends: [0.1, 0.35], nu: 34, nv: 28, base: low ? '#51627a' : '#6d8099', paint: (t, f, x, c) => { if (!low) for (const s of [-1, 1]) blend(c, '#38465c', fade(Math.hypot((x - s * 0.22) * 1.2, (t - 0.42) * 2.2), 0.08, 0.14) * smoothstep(f, 0, 0.3)); } }));
      // the flat tail of a beaver, quilted
      d.grow(d.bone('tail', 0, 0.2, -d.reach(0.2, PI) + 0.1), soft({ path: line([0, 0, 0.05], [0, -0.02, -0.32], [0, 0.05, -0.78]), w: (t) => 0.13 + 0.25 * Math.sin(PI * clamp(t, 0, 1) ** 1.2 * 0.85), d: 0.06, ends: [0.08, 0.22], nu: 60, nv: 44, base: '#a8785a', paint: (t, f, x, c) => blend(c, '#6b4836', 0.7 * Math.max(smoothstep(Math.cos((t * 9 + x * 1.6) * PI), 0.86, 0.98), smoothstep(Math.cos((t * 9 - x * 1.6) * PI), 0.86, 0.98))) }));
    },
    // slaps the ground with its tail: plop, plop, and a third one
    move(d, { t, w, joy, bones }) {
      bones.jaw.rotation.x = 0.06 + d.p.mouthOpen * 0.6; const k = t % 5, hit = w < 0.2 && k < 1.35 ? Math.abs(Math.sin((k / 0.45) * PI)) : 0; bones.tail.rotation.x = 0.55 * Math.max(hit, joy * Math.abs(Math.sin(t * 8))) + 0.05 * Math.sin(t * 2);
    },
  },
  'c-pango': {
    name: 'פנגולין גלגול', say: 'כשאני ממהר, אני פשוט מתגלגל!', land: 'mesa', height: 1.15, head: 0.02, rare: 4,
    look: { shape: 'pear', color: '#f0d2b4', material: 'sewn', markings: 'plain' }, gloves: '#8d5c48', socks: '#8d5c48',
    sculpt: snout({ down: 0.17, h: 0.11, w: 0.13, out: 0.24 }),
    paint(c, y, phi, d) { blend(c, '#a86d50', smoothstep(Math.abs(phi) + 0.7 * smoothstep(y, 1.45, 1.75), 1.15, 1.35)); },
    ears: (d) => d.earPair({ h: 0.76, out: 0.98, z: 0.1, lean: 1.15 }, rounded({ r: 0.085, deep: 0.05, base: '#e3bd9b' })),
    build(d) {
      nose(d, { down: 0.13, w: 0.045, h: 0.035 });
      // rows of soft leaves that lie over one another, from the brow down to the tail
      const { H } = d.shape, tones = ['#b9785a', '#a3664b', '#c98a66', '#94583f'], rows = d.detail === 'tiny' ? 5 : 8, up = new V(0, 1, 0);
      for (let r = 0; r < rows; r++) {
        const y = H * lerp(0.95, 0.16, r / (rows - 1)), round = d.radiusAt(y), n = Math.max(3, Math.round((round / d.shape.R) * (d.detail === 'tiny' ? 6 : 9))), span = r ? 1.8 : 1.1;
        for (let i = 0; i < n; i++) {
          const phi = PI + lerp(-span, span, n < 2 ? 0.5 : (i + (r % 2 ? 0.5 : 0)) / (n - (r % 2 ? 0 : 1))), at = d.surface(y, phi, 0.0), out = d.normalAt(y, phi), down = up.clone().multiplyScalar(-1).addScaledVector(out, out.y).normalize(), across = new V().crossVectors(out, down), size = 0.23 * (0.8 + 0.25 * Math.sin(PI * (r + 1) / rows));
          if (r % 2 && i === n - 1) continue;
          const p = (a, b) => at.clone().addScaledVector(down, a * size).addScaledVector(out, b * size);
          d.grow(null, soft({ path: new THREE.CatmullRomCurve3([p(-0.75, -0.02), p(0.2, 0.24), p(1.05, 0.3)]), side: across, w: (t) => size * 0.85 * (1 - 0.5 * t ** 2.4), d: 0.03, ends: [0.15, 0.28], nu: 14, nv: 16, base: tones[(i * 3 + r) % 4], paint: (t, f, x, c) => blend(c, '#e9b48c', 0.65 * smoothstep(t, 0.72, 1)) }));
        }
      }
      const b = d.bone('tail', 0, 0.26, -d.reach(0.26, PI) + 0.12); d.grow(b, soft({ path: line([0, 0, 0.1], [0, -0.1, -0.35], [0, -0.06, -0.72], [0, 0.08, -0.98]), w: (t) => 0.27 * (1 - 0.72 * t), d: (t) => 0.17 * (1 - 0.7 * t), ends: [0.05, 0.12], nu: 64, nv: 30, base: '#a3664b', paint: (t, f, x, c) => blend(c, '#e0a67f', smoothstep(Math.sin(t * 40 - Math.abs(x) * 3), 0.55, 0.85) * 0.8) }));
    },
    // in a hurry it curls up and rolls
    move(d, { w, step, dt, bones }) {
      const curl = ease(d, 'curl', w > 0.75 ? 1 : 0, dt, 7); d.rolled = curl > 0.5 ? (d.rolled || 0) + dt * 9 : Math.round((d.rolled || 0) / TAU) * TAU;
      if (curl > 0.02) { about(d, 0.72, d.rolled * smoothstep(curl, 0.4, 0.6)); d.pivot.scale.y *= 1 - 0.14 * curl; bones.tail.rotation.x = -1.7 * curl; d.feetGroup.scale.setScalar(Math.max(0.01, 1 - curl)); for (const { pv } of d.arms) pv.rotation.x = -1.2 * curl; } else { d.feetGroup.scale.setScalar(1); d.pivot.position.z = 0; }
    },
  },
  'c-moth': {
    name: 'עש הירח', say: 'אני יוצאת רק בלילה. הירח ואני קבענו.', land: 'forest', height: 1.1, head: 0.42, rare: 4, fly: 1.3, flap: 7,
    look: { shape: 'round', color: '#f4f1e2', material: 'fur', markings: 'plain' }, fur: { length: 0.09, tuft: 0.1 }, gloves: '#c98aa0', socks: '#c98aa0',
    paint(c, y, phi, d) { blend(c, '#fffdf4', 0.6 * fade(y, 0.6, 1.0)); },
    build(d) {
      for (const s of [-1, 1]) {
        // feathered feelers
        const y = 0.93 * d.shape.H, b = d.bone(s < 0 ? 'feelL' : 'feelR', s * 0.2, y, 0.14); d.grow(b, soft({ path: line([0, -0.03, 0], [s * 0.12, 0.24, 0.05], [s * 0.36, 0.4, 0.08]), w: (t) => 0.02 + 0.085 * Math.sin(PI * clamp(t, 0, 1) ** 1.1) * (0.72 + 0.28 * Math.cos(t * 78)), d: 0.02, ends: [0.05, 0.12], nu: 90, nv: 12, base: '#d9a05e' }));
        // wings of a luna moth: a wide one, and one below that runs out into a long tail
        const w = d.bone(s < 0 ? 'wingL' : 'wingR', 0, 0, 0), eye = (x, y, z, r) => { const g = sphereGeo(1, 26, 22); g.rotateX(PI / 2); tinted(g, '#b56f8c', (a, b, e, c) => { const q = Math.hypot(a, b); blend(c, '#fff6d8', fade(q, 0.62, 0.72)); blend(c, '#4c5a78', fade(q, 0.32, 0.42)); }); g.scale(r, r * 0.92, 0.055).translate(x, y, z); d.grow(w, g); }; d.surface(0.6 * d.shape.H, s * (PI - 0.85), -0.05, w.position);
        d.grow(w, soft({ path: line([0, 0, 0], [s * 0.66, 0.4, -0.06], [s * 1.42, 0.74, -0.04]), side: new V(0, 1, 0), w: (t) => 0.12 + 0.46 * Math.sin(PI * clamp(t, 0, 1) ** 1.05 * 0.84), d: 0.028, ends: [0.08, 0.2], nu: 70, nv: 64, base: '#bfe8c0', paint: (t, f, x, c) => { blend(c, '#e8f8d8', 0.6 * smoothstep(t, 0.3, 0.9)); blend(c, '#7fbf95', 0.45 * smoothstep(Math.cos(x * 15), 0.88, 1) * fade(t, 0.35, 0.6)); blend(c, '#b56f8c', smoothstep(Math.abs(x), 0.86, 0.95)); } }));
        eye(s * 0.95, 0.54, -0.05, 0.17); eye(s * 0.48, -0.38, -0.04, 0.12);
        // the lower one: a round lobe, and a ribbon that hangs down from it and turns
        d.grow(w, soft({ path: line([s * 0.06, -0.06, 0.01], [s * 0.4, -0.3, -0.04], [s * 0.72, -0.66, -0.06]), side: new V(1, 0.9 * s, 0), w: (t) => 0.12 + 0.24 * Math.sin(PI * clamp(t, 0, 1) ** 0.9 * 0.86), d: 0.026, ends: [0.1, 0.22], nu: 56, nv: 56, base: '#a9dfb4', paint: (t, f, x, c) => { blend(c, '#e8f8d8', 0.5 * smoothstep(t, 0.4, 0.8)); } }));
        d.grow(w, soft({ path: line([s * 0.6, -0.5, -0.05], [s * 0.76, -0.88, -0.06], [s * 0.66, -1.2, -0.05], [s * 0.86, -1.52, -0.02]), side: new V(1, 0, 0), w: (t) => 0.13 - 0.07 * Math.sin(PI * clamp(t, 0, 1) ** 0.8) + 0.02 * t, d: 0.02, ends: [0.05, 0.12], nu: 40, nv: 20, base: '#bfe8c0', paint: (t, f, x, c) => { blend(c, '#e8f8d8', 0.7 * t); blend(c, '#b56f8c', smoothstep(t, 0.9, 0.97) * 0.8); } }));
      }
    },
    move(d, { t, bones }) { bones.feelL.rotation.x = 0.12 * Math.sin(t * 2); bones.feelR.rotation.x = 0.12 * Math.sin(t * 2 + 0.8); for (const s of [-1, 1]) { const b = bones[s < 0 ? 'wingL' : 'wingR']; b.rotation.z = -s * 0.12 * Math.sin(t * 2.2); } },
  },
  'c-leopard': {
    name: 'נמר השלג', say: 'אף אחד לא רואה אותי כאן למעלה. איך מצאתם אותי?', land: 'snow', height: 1.4, head: 0.18, rare: 4,
    look: { shape: 'animal', color: '#e4e6ea', material: 'fur', markings: 'plain', iris: 'blue' }, fur: { length: 0.08, tuft: 0.09 },
    sculpt: (y, phi, c) => snout({ down: 0.18, h: 0.12, w: 0.2, out: 0.11 })(y, phi, c) + cheeks(y, phi, c, 0.08),
    paint(c, y, phi, d) {
      tummy(c, '#ffffff', y, phi, d); muzzle(c, y, phi, d, '#ffffff', { w: 0.24, h: 0.13 });
      // open rings, the marks of a snow leopard
      for (const [a, b, r] of scattered(26, d.shape.H, { from: 1.05, low: 0.1, high: 0.95, r: 0.075, more: 0.045 })) { const q = Math.abs(phi - a), x = Math.min(q, TAU - q) * d.radiusAt(y), e = Math.hypot(x, y - b); if (e < r + 0.05) { blend(c, '#c3c5cf', 0.6 * fade(e, r * 0.5, r)); blend(c, '#5f6272', 0.85 * bell(e - r, 0.024) * smoothstep(Math.sin(Math.atan2(y - b, phi - a) * 3 + a * 5), -0.75, -0.2)); } }
    },
    ears: (d) => d.earPair({ h: 0.88, out: 0.74, lean: 0.5 }, rounded({ r: 0.14, base: '#c9ccd4', inner: '#f6c9c4' }), { tufts: 260 }),
    build(d) {
      nose(d, { down: 0.12, hex: '#d98a92' });
      // a tail longer than the leopard, that it wraps round itself like a scarf
      tail(d, [[0, 0, 0.05], [0.3, -0.1, -0.24], [0.82, -0.02, -0.2], [1.12, 0.3, 0.12], [1.02, 0.78, 0.22], [0.78, 1.02, 0.02], [0.92, 1.3, -0.14]], { w: (t) => 0.13 + 0.05 * Math.sin(PI * t), ends: [0.05, 0.1], nu: 90, nv: 26, base: '#dfe1e6', paint: (t, f, x, c) => { blend(c, '#6a6d7c', 0.8 * smoothstep(Math.sin(t * 58), 0.35, 0.75)); blend(c, '#5f6272', smoothstep(t, 0.95, 0.98)); } }, { tufts: 2600, comb: [0.2, 1, 0], length: 0.065, tuft: 0.09 }, 0.28);
    },
    wag: 0.1,
  },
  'c-narwhal': {
    name: 'נרוול שלגון', say: 'זאת לא קרן, זאת השן הכי ארוכה בעולם!', land: 'sea', height: 1.35, head: 0.4, rare: 4, swim: true, foot: null,
    shape: { H: 1.3, R: 0.68, f: (s, c) => c ** 0.78, face: 0.54, arm: 0.34 },
    look: { color: '#9db7cf', material: 'plush', markings: 'plain' },
    sculpt: (y, phi, d) => swimmer(y, phi, d, 1.35) + snout({ down: 0.16, h: 0.14, w: 0.3, out: 0.07 })(y, phi, d),
    paint(c, y, phi, d) { blend(c, '#fbfdff', fade(y + 0.1 * smoothstep(Math.abs(phi), 0.8, 2.6), 0.34, 0.5)); spots(c, y, phi, d, '#5f7f9f', scattered(30, d.shape.H, { from: 1.1, low: 0.5, high: 0.95, r: 0.03, more: 0.045 }), 0.8); },
    arm: (s) => soft({ path: line([-s * 0.06, 0.06, 0], [s * 0.2, -0.08, -0.06], [s * 0.4, -0.14, -0.22]), side: new V(0, 0, 1), w: (t) => 0.14 * (1 - 0.45 * t), d: 0.05, ends: [0.2, 0.35], base: '#84a2bf' }),
    build(d) {
      const h = d.bone('horn', 0, d.shape.H * 0.86, d.reach(d.shape.H * 0.86, 0) * 0.62); h.rotation.x = 0.72;
      d.grow(h, soft({ path: line([0, -0.08, 0], [0, 0.55, 0], [0, 1.2, 0]), w: (t) => 0.095 * (1.04 - 0.84 * t), ends: [0.03, 0.06], nu: 110, nv: 20, base: '#f4e6c8', paint: (t, f, x, c) => blend(c, '#cfae78', smoothstep(Math.sin(t * 60 + Math.atan2(f, x)), 0.35, 0.85) * 0.85) }));
      const y = d.shape.H * 0.5, b = d.bone('tail', 0, y, -d.reach(y, PI) + 0.36); d.grow(b, soft({ path: line([0, 0, 0.2], [0, 0, -0.3], [0, 0.03, -0.62]), w: (t) => 0.2 * (1 - 0.55 * t), ends: [0.1, 0.2], base: '#9db7cf' })); for (const s of [-1, 1]) d.grow(b, soft({ path: line([-s * 0.04, 0.02, -0.46], [s * 0.3, 0.03, -0.62], [s * 0.42, 0.04, -0.94]), w: (t) => 0.1 + 0.12 * Math.sin(PI * t), d: 0.045, ends: [0.2, 0.35], base: '#84a2bf' }));
    },
    // draws a circle in the air with its tusk before it goes on
    move(d, k) { paddles(d, k); const a = k.t * 2.6, q = smoothstep(Math.sin(k.t * 0.5), 0.3, 0.8); d.pivot.rotation.x += 0.12 * q * Math.sin(a); d.pivot.rotation.y += 0.16 * q * Math.cos(a); },
  },
  'c-angler': {
    name: 'דג המנורה', say: 'חשוך פה למטה. רוצים שאאיר לכם?', land: 'sea', height: 1.2, head: 0.5, rare: 4, swim: true, foot: null,
    shape: { H: 1.35, R: 0.78, f: (s, c) => c ** 0.72, face: 0.62, arm: 0.42 },
    look: { color: '#4d5aa0', material: 'sewn', markings: 'plain', iris: 'amber' },
    sculpt: (y, phi, d) => swimmer(y, phi, d, 0.62) + 0.12 * bell(y - 0.42, 0.16) * bell(phi * d.radiusAt(y), 0.5),
    paint(c, y, phi, d) { tummy(c, '#a7b3ea', y, phi, d, { at: 0.2, h: 0.26, w: 1.1 }); spots(c, y, phi, d, '#8f9ce6', scattered(20, d.shape.H, { from: 1.2, low: 0.3, high: 0.92, r: 0.035, more: 0.035 }), 0.85); },
    arm: (s) => soft({ path: line([-s * 0.05, 0.03, 0], [s * 0.18, 0.02, -0.06], [s * 0.36, 0.06, -0.16]), side: new V(0, 1, 0), w: (t) => 0.08 + 0.12 * Math.sin(PI * t ** 0.8), d: 0.035, ends: [0.2, 0.3], base: '#6f7fd0', paint: (t, f, x, c) => blend(c, '#a7b3ea', 0.6 * smoothstep(Math.cos(x * 12), 0.3, 0.9)) }),
    build(d) {
      // two small teeth that look out of the smile
      for (const s of [-1, 1]) { const y = d.faceY - 0.245, at = d.surface(y, s * 0.2, 0.0); d.grow(null, soft({ path: line([at.x, at.y - 0.02, at.z - 0.01], [at.x, at.y + 0.055, at.z + 0.012]), w: (t) => 0.026 * (1 - 0.55 * t), ends: [0.1, 0.4], nu: 8, nv: 10, base: '#fffaf0' })); }
      // the lamp on its stalk
      const y = d.shape.H * 0.95, b = d.bone('stalk', 0, y, 0.12); d.grow(b, soft({ path: line([0, -0.08, 0], [0, 0.32, 0.06], [0, 0.5, 0.36], [0, 0.4, 0.58]), w: (t) => 0.035 * (1 - 0.35 * t), ends: [0.04, 0.04], nu: 30, nv: 10, base: '#6f7fd0' }));
      const g = sphereGeo(1, 24, 18); g.scale(0.125, 0.14, 0.125).translate(0, 0.32, 0.61); const lamp = d.grow(b, tinted(g, '#ffe9a3', (x, yy, z, c) => blend(c, '#ffffff', 0.7 * smoothstep(yy, 0.3, 0.45)))); if (d.detail !== 'tiny') { const m = lamp.material.clone(); m.onBeforeCompile = lamp.material.onBeforeCompile; m.emissive.set('#ffcf5a'); m.emissiveIntensity = 0.95; lamp.material = m; }
      const T = d.bone('tail', 0, 0.62, -d.reach(0.62, PI) + 0.18); d.grow(T, soft({ path: line([0, 0, 0.1], [0, 0.02, -0.2], [0, 0.04, -0.56]), side: new V(0, 1, 0), w: (t) => 0.1 + 0.26 * smoothstep(t, 0.3, 0.95), d: (t) => 0.09 * (1 - 0.6 * t), ends: [0.1, 0.16], nu: 36, nv: 40, base: '#6f7fd0', paint: (t, f, x, c) => blend(c, '#a7b3ea', 0.7 * smoothstep(Math.cos(x * 16), 0.3, 0.9) * smoothstep(t, 0.4, 0.7)) }));
      d.grow(null, soft({ path: line([0, 1.16, -0.36], [0, 1.42, -0.56], [0, 1.4, -0.86]), side: new V(0, 0.5, 1), w: (t) => 0.2 * (1 - 0.6 * t), d: 0.045, ends: [0.05, 0.25], nu: 30, nv: 24, base: '#6f7fd0' }));
    },
    move(d, { t, w, bones }) { bones.tail.rotation.set(0, 0.4 * Math.sin(t * (3 + 4 * w)), 0); bones.stalk.rotation.x = 0.1 * Math.sin(t * 1.9); bones.stalk.rotation.z = 0.14 * Math.sin(t * 1.4); d.arms.forEach(({ pv, side }) => { pv.rotation.y = side * 0.4 * Math.sin(t * 5); }); },
  },
  // ---------- legendary ----------
  'c-stag': {
    name: 'אייל הפריחה', say: 'איפה שאני עובר, האביב מגיע קצת קודם.', land: 'forest', height: 1.95, head: 0.92, rare: 5,
    look: { shape: 'animal', color: '#a9714b', material: 'fur', markings: 'plain' }, gloves: '#5a3a2c', socks: '#5a3a2c', fur: { length: 0.07, tuft: 0.08 },
    sculpt: snout({ down: 0.18, h: 0.14, w: 0.18, out: 0.17 }),
    paint(c, y, phi, d) { tummy(c, '#fbe7cb', y, phi, d); muzzle(c, y, phi, d, '#fbe7cb', { w: 0.21, h: 0.12 }); if (Math.abs(phi) < 1.7 && y > 0.7 && y < d.faceY - 0.33) blend(c, '#fff4e2', 0.9 * fade(Math.abs(phi), 0.9, 1.4)); },
    ears: (d) => d.earPair({ h: 0.8, out: 0.86, lean: 1.25 }, (s) => soft({ path: line([0, -0.05, 0], [0, 0.17, 0.02], [0, 0.42, 0]), w: (t) => 0.115 * (1.1 - 0.7 * t), d: 0.05, ends: [0.2, 0.2], cup: 0.9, base: '#96613e', paint: (t, f, x, c) => { if (f > 0) blend(c, '#ffd9c4', fade(Math.abs(x), 0.4, 0.8) * smoothstep(t, 0.1, 0.25)); } }), { tufts: 350, comb: [0, 1, 0] }),
    build(d) {
      nose(d, { down: 0.115 });
      // branches that never stopped growing: moss, leaves, and flowers that have opened on them
      const bark = (t, f, x, c) => { blend(c, '#7e5b43', 0.7 * smoothstep(Math.sin(x * 9 + t * 5), 0.4, 0.9)); blend(c, '#7fae5c', 0.8 * smoothstep(f, 0.25, 0.8) * smoothstep(Math.sin(t * 17 + 1), -0.1, 0.5)); }, petals = ['#ffb7cf', '#fff1f4', '#ffd2a8'];
      for (const s of [-1, 1]) {
        const y = 0.94 * d.shape.H, b = d.bone(s < 0 ? 'hornL' : 'hornR', s * 0.24, y, 0.0), main = line([0, -0.1, 0], [s * 0.26, 0.26, -0.06], [s * 0.6, 0.52, -0.1], [s * 0.62, 0.98, -0.02]);
        d.grow(b, soft({ path: main, w: (t) => 0.07 * (1 - 0.6 * t), ends: [0.04, 0.12], nu: 44, nv: 14, base: '#a5785a', paint: bark }));
        const twigs = [[0.22, [s * -0.02, 0.3, 0.16]], [0.45, [s * -0.06, 0.36, 0.05]], [0.55, [s * 0.32, 0.16, 0.04]], [0.78, [s * -0.22, 0.2, 0.02]]];
        twigs.forEach(([t, v], i) => {
          const from = main.getPointAt(t), to = from.clone().add(new V(...v)), mid = from.clone().lerp(to, 0.5).add(new V(s * 0.04, -0.02, 0)); d.grow(b, soft({ path: new THREE.CatmullRomCurve3([from, mid, to]), w: (u) => 0.042 * (1 - 0.55 * u), ends: [0.05, 0.18], nu: 16, nv: 10, base: '#a5785a', paint: bark }));
          d.grow(b, flower(to, new V(v[0] * 0.5, 0.35, 0.75), 0.125 - 0.012 * i, petals[(i + (s > 0 ? 1 : 0)) % 3]));
        });
        d.grow(b, flower(main.getPointAt(0.99), new V(s * 0.2, 0.7, 0.7), 0.15, petals[s < 0 ? 0 : 1]));
        for (const [t, a] of [[0.33, 0.4], [0.62, -0.5], [0.88, 0.6]]) { const p = main.getPointAt(t), e = p.clone().add(new V(s * 0.12 + a * 0.1, 0.1, -0.08)); d.grow(b, soft({ path: new THREE.CatmullRomCurve3([p, p.clone().lerp(e, 0.5).add(new V(0, 0.03, 0)), e]), side: new V(0, 0, 1), w: (u) => 0.055 * Math.sin(PI * clamp(u, 0, 1) ** 0.8) + 0.006, d: 0.012, ends: [0.1, 0.2], nu: 12, nv: 10, base: '#79b356' })); }
      }
      pompon(d, '#fff3e0', 0.13);
    },
  },
  'c-phoenix': {
    name: 'עוף האש', say: 'כל זריחה אני נולד מחדש, ועדיין אוהב לישון עד מאוחר.', land: 'mesa', height: 1.5, head: 0.4, rare: 5, fly: 1.5, flap: 6,
    look: { shape: 'egg', color: '#d9452e', material: 'plush', markings: 'plain', iris: 'amber' }, foot: birdFoot('#f0b04a', 0.13), arm: null,
    paint(c, y, phi, d) { tummy(c, '#ffb45a', y, phi, d, { at: 0.26, h: 0.32, w: 0.9 }); eyePatches(c, y, phi, d, '#ffcf7a', { w: 0.2, h: 0.22, x: 0.25, turn: 0.2, soft: 0.2 }); if (Math.abs(phi) < 0.8) blend(c, '#ff8a3c', 0.6 * smoothstep(Math.sin(phi * 12 + (Math.floor(y * 7) % 2) * PI) + Math.cos(y * 44) * 0.9, 0.9, 1.35) * fade(y, d.faceY - 0.4, d.faceY - 0.32)); },
    build(d) {
      beak(d, { w: 0.09, long: 0.16, down: 0.14, hex: '#f0b04a' });
      const plume = (b, pts, w, hex, tip, more = {}) => d.grow(b, soft({ path: line(...pts), w: (t) => w * (0.3 + 0.95 * Math.sin(PI * clamp(t, 0, 1) ** 1.2 * 0.8)), d: 0.03, ends: [0.08, 0.2], nu: 40, nv: 22, base: hex, paint: (t, f, x, c) => { blend(c, tip, smoothstep(t + 0.12 * Math.abs(x), 0.45, 0.95)); blend(c, '#fff0bf', 0.6 * bell(x, 0.1) * smoothstep(t, 0.2, 0.6)); }, ...more }));
      // a crest of three flames
      const c = d.bone('crest', 0, d.shape.H * 0.95, 0); for (const [x, h, back] of [[-0.1, 0.3, 0.1], [0, 0.44, 0.02], [0.1, 0.3, 0.1]]) plume(c, [[x * 0.4, -0.06, 0], [x, h * 0.55, -0.02 - back * 0.4], [x * 1.7, h, -0.14 - back]], 0.075, '#e8582e', '#ffc24a');
      // wide wings of five feathers each
      for (const s of [-1, 1]) { const w = d.bone(s < 0 ? 'wingL' : 'wingR', 0, 0, 0); d.surface(0.56 * d.shape.H, s * (PI / 2 + 0.25), -0.05, w.position); for (let i = 0; i < 5; i++) { const a = 0.62 - i * 0.3, l = 1.32 - 0.13 * i; plume(w, [[0, 0.04 - i * 0.05, 0], [s * l * 0.5 * Math.cos(a), l * 0.5 * Math.sin(a) + 0.06, -0.06 - i * 0.012], [s * l * Math.cos(a), l * Math.sin(a), -0.1 - i * 0.012]], 0.2, i ? '#d9452e' : '#c33a2c', '#ffb23e', { side: new V(-s * Math.sin(a), Math.cos(a), 0) }); } }
      // a train of long feathers, each with a drop of ember at its end
      for (let i = 0; i < 5; i++) { const x = (i - 2) * 0.17, b = d.bone(`train${i}`, x * 0.5, 0.36, -d.radiusAt(0.36) + 0.08), l = 1.75 - Math.abs(i - 2) * 0.22; plume(b, [[0, 0, 0.05], [x * 0.7, -0.02, -l * 0.35], [x * 1.4, 0.1, -l * 0.75], [x * 2, 0.36, -l]], 0.11, '#d9452e', '#ffb23e', { nu: 54, paint: (t, f, u, k) => { blend(k, '#ff8a3c', smoothstep(t, 0.3, 0.7)); const r = Math.hypot((t - 0.88) * 7, u); blend(k, '#ffd86a', fade(r, 0.62, 0.8)); blend(k, '#a62c2c', fade(r, 0.3, 0.42)); } }); }
    },
    move(d, k) { const { t, w, bones } = k; bones.jaw.rotation.x = 0.1 + d.p.mouthOpen * 0.7; for (let i = 0; i < 5; i++) { bones[`train${i}`].rotation.x = 0.14 * Math.sin(t * 2.2 - i * 0.5) - 0.12 * w; bones[`train${i}`].rotation.y = 0.1 * Math.sin(t * 1.5 + i); } const f = Math.sin(t * (4.2 + 3 * w)); for (const s of [-1, 1]) { const b = bones[s < 0 ? 'wingL' : 'wingR']; b.rotation.set(0, s * 0.18, s * (0.15 + 0.6 * f)); } d.pivot.position.y -= 0.09 * f; },
  },
  'c-leafy': {
    name: 'סוס ים עלים', say: 'רגע, חשבתם שאני אצה, נכון?', land: 'sea', height: 1.5, head: 0.3, rare: 5, swim: true, foot: null, arm: null,
    shape: { H: 1.75, R: 0.5, f: (s, c) => c ** 0.7 * (0.62 + 0.44 * bell(s - 0.48, 0.34) + 0.36 * bell(s + 0.28, 0.34)), face: 0.72, arm: 0.45 },
    look: { color: '#d9b04a', material: 'sewn', markings: 'plain' },
    paint(c, y, phi, d) { if (Math.abs(phi) < 1.1 && y < d.faceY - 0.3) blend(c, '#fff0b8', fade(Math.abs(phi), 0.6, 1) * (0.75 - 0.4 * smoothstep(Math.cos(y * 34), 0.6, 0.95))); if (Math.abs(phi) > 1.2) blend(c, '#a9862f', 0.5 * smoothstep(Math.cos(y * 22), 0.55, 0.95)); },
    build(d) {
      // the long nose, and the mouth at its end
      const y = d.faceY - 0.15, z = d.reach(y, 0) - 0.06; d.mouth.mesh.visible = d.tongue.mesh.visible = false; d.grow(d.bone('nose', 0, y, z), soft({ path: line([0, 0, 0], [0, -0.03, 0.26], [0, 0.01, 0.52]), w: (t) => 0.09 - 0.04 * Math.sin(PI * t) + 0.02 * smoothstep(t, 0.7, 1), ends: [0.1, 0.12], nu: 26, base: '#dcb452', paint: (t, f, x, c) => blend(c, '#8a6a26', smoothstep(t, 0.955, 0.975)) }));
      // it swims with its leaves: each sprig is a joint that waves
      const leaf = (b, from, to, size, hex) => { const mid = from.clone().lerp(to, 0.5).add(new V(0, size * 0.35, 0)); d.grow(b, soft({ path: new THREE.CatmullRomCurve3([from, mid, to]), side: new V(0, 0.6, 0.8), w: (t) => size * (0.16 + 0.62 * Math.sin(PI * clamp(t, 0, 1) ** 1.5)) * (0.86 + 0.14 * Math.cos(t * 26)), d: 0.022, ends: [0.1, 0.2], nu: 44, nv: 18, base: hex, paint: (t, f, x, c) => { blend(c, '#c9d86a', 0.6 * smoothstep(t, 0.4, 1)); blend(c, '#4f7f3a', 0.7 * bell(x, 0.1)); } })); };
      const list = [[0.97, 0, 0.42, 0, 0.1], [0.9, 2.5, 0.42], [0.9, -2.5, 0.42], [0.7, 2.15, 0.5], [0.7, -2.15, 0.5], [0.45, 1.75, 0.5], [0.45, -1.75, 0.5], [0.56, PI, 0.55], [0.26, 2.3, 0.4], [0.26, -2.3, 0.4]];
      list.forEach(([h, phi, size], i) => { const yy = h * d.shape.H, at = d.surface(yy, phi, -0.03), dir = d.normalAt(yy, phi), b = d.bone(`leaf${i}`, at.x, at.y, at.z), n = i ? 3 : 2; for (let k = 0; k < n; k++) { const a = (k - (n - 1) / 2) * 0.62, v = dir.clone().add(new V(0, 0.35 + a, 0)).normalize(); leaf(b, new V(), v.multiplyScalar(size * (k === 1 || !i ? 1.15 : 0.85)), size * 0.34, k % 2 ? '#7fae4c' : '#6a9c45'); } });
      // a tail that rolls up
      const pts = []; for (let i = 0; i <= 14; i++) { const a = i / 14, u = a * 6.6, r = 0.4 * (1 - 0.74 * a); pts.push([0, -0.34 - Math.sin(u) * r, 0.4 - Math.cos(u) * r]); } d.grow(d.bone('tail', 0, 0.22, -0.05), soft({ path: line([0, 0.1, 0.02], ...pts), w: (t) => 0.21 * (1 - 0.76 * t), ends: [0.04, 0.08], nu: 80, nv: 18, base: '#d3a944', paint: (t, f, x, c) => blend(c, '#fff0b8', 0.4 * smoothstep(Math.cos(t * 70), 0.5, 0.95)) }));
    },
    move(d, { t, bones }) { for (let i = 0; i < 10; i++) { bones[`leaf${i}`].rotation.z = 0.2 * Math.sin(t * 1.8 + i * 0.9); bones[`leaf${i}`].rotation.x = 0.18 * Math.sin(t * 1.5 + i * 1.7); } bones.tail.rotation.x = 0.12 * Math.sin(t * 1.3); d.pivot.rotation.z += 0.05 * Math.sin(t * 0.9); },
  },
  // ---------- a wonder ----------
  'c-ursa': {
    name: 'דובון העגלה', say: 'הדובה הגדולה שבשמיים היא סבתא שלי. תנופפו לה!', land: 'moon', height: 1.6, head: 0.5, rare: 6,
    look: { shape: 'pear', color: '#2c3468', material: 'fur', markings: 'plain', iris: 'blue' }, fur: { length: 0.075, tuft: 0.09 }, gloves: '#232a57', socks: '#232a57',
    sculpt: snout({ down: 0.18, h: 0.13, w: 0.2, out: 0.13 }),
    paint(c, y, phi, d) {
      blend(c, '#46529a', 0.65 * fade(y, 0.15, 0.75)); muzzle(c, y, phi, d, '#aab6ee', { w: 0.24, h: 0.14 });
      // a band of milky light over the back
      if (Math.abs(phi) > 1.1) blend(c, '#7f8fe0', 0.5 * bell(y - 0.95 - 0.32 * Math.sin(phi * 1.0 + 0.6), 0.17));
    },
    ears: (d) => d.earPair({ h: 0.88, out: 0.8, lean: 0.5 }, rounded({ r: 0.17, base: '#2c3468', inner: '#7f8fe0' }), { tufts: 320 }),
    build(d) {
      nose(d, { down: 0.115, hex: '#141a3c' });
      // the seven stars of the Plough on its back, joined by thread, and small ones all round
      const H = d.shape.H, plough = [[-0.62, 0.86], [-0.4, 0.8], [-0.2, 0.7], [0.0, 0.58], [0.06, 0.4], [0.42, 0.38], [0.44, 0.6]], at = plough.map(([x, h]) => [h * H, PI + x * 1.35]), lit = [], thread = [];
      const star = (y, phi, r) => { const n = d.normalAt(y, phi), p = d.surface(y, phi, 0.035), g = new THREE.CylinderGeometry(1, 1, 0.5, 10, 1).toNonIndexed(), q = g.attributes.position; for (let i = 0; i < q.count; i++) { const a = Math.atan2(q.getX(i), q.getZ(i)), l = Math.hypot(q.getX(i), q.getZ(i)), k = l < 0.1 ? 0 : Math.cos(a * 5) > 0 ? 1 : 0.48; q.setXYZ(i, Math.sin(a) * k * r, l < 0.1 ? Math.sign(q.getY(i)) * r * 0.42 : q.getY(i) * r * 0.2, Math.cos(a) * k * r); } g.computeVertexNormals(); return tinted(g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new V(0, 1, 0), n)).translate(p.x, p.y, p.z), '#fff3c4'); };
      for (const [y, phi] of at) lit.push(star(y, phi, 0.085)); for (const [a, y, r] of scattered(d.detail === 'tiny' ? 12 : 22, H, { from: 1.15, low: 0.14, high: 0.93, r: 0.026, more: 0.02 })) lit.push(star(y, a, r * 1.25));
      for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 3]]) { const [y0, p0] = at[a], [y1, p1] = at[b], pts = [0.16, 0.5, 0.84].map((t) => d.surface(lerp(y0, y1, t), lerp(p0, p1, t), 0.03)); thread.push(soft({ path: new THREE.CatmullRomCurve3(pts), w: 0.011, ends: [0.1, 0.1], nu: 13, nv: 10, base: '#c9d2ff' })); }
      const bright = (g, k) => { const m = d.grow(null, g); if (d.detail !== 'tiny') { const own = m.material.clone(); own.onBeforeCompile = m.material.onBeforeCompile; own.emissive.set('#ffe9a8'); own.emissiveIntensity = k; m.material = own; } return m; }; bright(mergeGeometries(lit), 0.85); bright(mergeGeometries(thread), 0.35);
      // its own small moon, that goes round its head
      const orbit = d.bone('orbit', 0, H * 0.96, 0), g = sphereGeo(0.15, 26, 20); const pits = [[0.3, 0.5, 0.8, 0.42], [-0.7, 0.1, 0.6, 0.3], [0.8, -0.3, -0.3, 0.36], [-0.3, -0.6, -0.6, 0.4], [-0.4, 0.8, -0.4, 0.3]].map(([x, y, z, r]) => [new V(x, y, z).normalize(), r]), p = new V(); tinted(g, '#f6ecc9', (x, y, z, c) => { p.set(x, y, z).normalize(); for (const [v, r] of pits) blend(c, '#d3c08e', 0.8 * fade(p.angleTo(v), r * 0.75, r)); }); g.translate(0.78, 0.2, 0); const moon = d.grow(orbit, g); if (d.detail !== 'tiny') { const own = moon.material.clone(); own.onBeforeCompile = moon.material.onBeforeCompile; own.emissive.set('#fff1b8'); own.emissiveIntensity = 0.4; moon.material = own; }
      pompon(d, '#2c3468', 0.14);
    },
    move(d, { t, bones }) { bones.orbit.rotation.set(0.22, t * 0.9, 0.12); },
  },
  'c-nessie': {
    name: 'נסי מהאגם', say: 'ששש! אמרו לכם שאני לא קיימת? יופי. שיישאר סוד.', land: 'meadow', height: 3.4, head: 0.12, rare: 6, swim: true, foot: null, arm: null,
    shape: { H: 2.5, R: 0.62, f: (s, c) => c ** 0.6 * (s > 0.35 ? lerp(0.62, 1.02, smoothstep(s, 0.42, 0.72)) : lerp(1.12, 0.62, smoothstep(s, -0.55, 0.35))), face: 0.83, arm: 0.3 },
    look: { color: '#4f9d8c', material: 'sewn', markings: 'plain', iris: 'amber' },
    sculpt: (y, phi, d) => snout({ down: 0.17, h: 0.15, w: 0.27, out: 0.24 })(y, phi, d) + 0.75 * smoothstep(Math.abs(phi), 1.0, PI) * fade(y, 0.35, 1.05),
    paint(c, y, phi, d) { if (Math.abs(phi) < 1.1 && y < d.faceY - 0.36) blend(c, '#f3e7b6', fade(Math.abs(phi) * d.radiusAt(y), 0.3, 0.36) * (1 - 0.3 * smoothstep(Math.cos(y * 30), 0.75, 0.95))); spots(c, y, phi, d, '#37786f', scattered(26, d.shape.H, { from: 1.2, low: 0.1, high: 0.96, r: 0.05, more: 0.05 }), 0.75); },
    build(d) {
      for (const s of [-1, 1]) { const n = new THREE.Mesh(sphereGeo(0.022, 10, 8), d.darkMat); d.surface(d.faceY - 0.07, s * 0.1, 0, n.position); d.acc.add(n); const b = d.bone(s < 0 ? 'knobL' : 'knobR', s * 0.2, d.shape.H * 0.965, 0); b.rotation.z = -s * 0.25; d.grow(b, soft({ path: line([0, -0.08, 0], [0, 0.12, 0], [s * 0.02, 0.24, 0]), w: (t) => 0.045 + 0.035 * smoothstep(t, 0.55, 0.9), ends: [0.08, 0.3], nv: 14, base: '#4f9d8c', paint: (t, f, x, c) => blend(c, '#f0c46a', smoothstep(t, 0.6, 0.72)) })); d.grow(d.bone(s < 0 ? 'earL' : 'earR', s * 0.42, d.shape.H * 0.9, -0.04), soft({ path: line([-s * 0.04, 0, 0], [s * 0.16, 0.07, -0.02], [s * 0.32, 0.05, -0.05]), side: new V(0, 1, 0), w: (t) => 0.07 + 0.06 * Math.sin(PI * t), d: 0.03, ends: [0.15, 0.3], base: '#3f8a7c' })); }
      // a soft fin down the neck, and the humps that people think they have seen
      for (let i = 0; i < 6; i++) { const y = d.shape.H * (0.9 - i * 0.125), at = d.surface(y, PI, -0.05), k = 0.15 + 0.03 * Math.sin(i * 1.1); d.grow(null, soft({ path: line([0, at.y - 0.02, at.z], [0, at.y + k * 0.5, at.z - k * 0.6], [0, at.y + k * 0.7, at.z - k * 1.25]), side: new V(0, 1, 0.6), w: (t) => k * 0.72 * (1 - 0.65 * t), d: 0.04, ends: [0.05, 0.28], nu: 12, nv: 16, base: '#f0c46a' })); }
      const fin = (b, y, z, k) => d.grow(b, soft({ path: line([0, y - 0.05, z], [0, y + k * 0.6, z - k * 0.3], [0, y + k, z - k * 0.7]), side: new V(0, 0, 1), w: (t) => k * 0.8 * (1 - 0.7 * t), d: 0.045, ends: [0.05, 0.25], nu: 12, nv: 16, base: '#f0c46a' }));
      [[-2.2, 0.66, 0.5], [-3.55, 0.5, 0.42], [-4.7, 0.36, 0.3]].forEach(([z, r, h], i) => { const b = d.bone(`hump${i}`, 0, 0, z); d.grow(b, soft({ path: line([0, -0.45, r * 1.25], [0, h * 0.72, r * 0.55], [0, h * 0.72, -r * 0.55], [0, -0.45, -r * 1.25]), w: r * 0.55, d: r * 0.5, ends: [0.12, 0.12], nu: 44, nv: 30, base: '#4f9d8c', paint: (t, f, x, c) => blend(c, '#37786f', 0.6 * smoothstep(Math.sin(t * 23 + x * 4), 0.6, 0.9)) })); fin(b, h * 0.72 + r * 0.42, 0.04, 0.2 - i * 0.03); });
      const T = d.bone('fluke', 0, 0, -5.75); d.grow(T, soft({ path: line([0, -0.5, 0.35], [0, 0.1, 0.1], [0, 0.55, -0.12]), w: (t) => 0.16 * (1 - 0.4 * t), ends: [0.1, 0.1], base: '#4f9d8c' })); for (const s of [-1, 1]) d.grow(T, soft({ path: line([-s * 0.03, 0.44, -0.08], [s * 0.24, 0.66, -0.14], [s * 0.44, 0.92, -0.12]), side: new V(0, 0.5, 1), w: (t) => 0.08 + 0.13 * Math.sin(PI * t), d: 0.045, ends: [0.15, 0.3], base: '#3f8a7c' }));
    },
    move(d, { t, bones }) { for (let i = 0; i < 3; i++) { bones[`hump${i}`].position.y = 0.2 * Math.sin(t * 1.6 - i * 1.0); bones[`hump${i}`].position.x = 0.22 * Math.sin(t * 0.8 - i * 0.9); } bones.fluke.rotation.x = 0.28 * Math.sin(t * 1.6 - 3.4); bones.fluke.position.y = 0.16 * Math.sin(t * 1.6 - 3.2); d.pivot.rotation.x += 0.05 * Math.sin(t * 0.9); d.pivot.rotation.z += 0.04 * Math.sin(t * 0.7); bones.earL.rotation.z = 0.2 * Math.sin(t * 2.3); bones.earR.rotation.z = -0.2 * Math.sin(t * 2.3 + 0.5); },
  },
};
