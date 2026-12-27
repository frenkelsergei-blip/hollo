// Home: hollo-engine, characters/parts.ts. Change it there; the app and the games bring it over.
// (c) 2026 The Hollo authors. All rights reserved: see LICENSE-CHARACTERS.md in Hollo.
// @ts-nocheck: plain JS like the rest of the builders
/**
 * Builds hair, horns, tails, noses, teeth, cheeks and lids, and the shapes of the added ears. The words are in traits.ts. Every piece is shaped after the body that has it.
 * First made in Hollo Arena, on top of a finished figure; here they are part of it, so fur, hats and clothes know them.
 */
import * as THREE from 'three';
import { ball, blob, bright, Clay, deep, fade, fineOf, horn, lock, pale, patch, put, setFine, skin, slab, whole } from './forms';
import { embers, furMane, growHair, hairStuff, hairTail } from './hair';
import { heart, noise, round, shape, star } from './patterns';
import { knows, roomUnder, COMPANION_PARTS } from './traits';
import { joined, tinted } from './trims';

const V = THREE.Vector3, C = THREE.Color, INK = '#2c1f2e', PI = Math.PI, TAU = PI * 2, Z = new V(0, 0, 1), { clamp, lerp, smoothstep: smooth } = THREE.MathUtils;

/** Where a part grows out of the head: a height, as a part of the body, and an angle */
const root = (c, h, a, off = -0.02) => c.surface(h * c.shape.H, a, off, new V());
/** The way over the middle of the head, from the brow (0) to the neck (1). */
const ridge = (c, t, off, o = new V()) => { const H = c.shape.H, y0 = c.faceY + 0.36, y1 = c.faceY - 0.05, k = t * 2 - 1, y = k < 0 ? lerp(H * 0.9999, y0, (-k) ** 2.2) : lerp(H * 0.9999, y1, k ** 2.2); return c.surface(y, t < 0.5 ? 0 : PI, off, o); };

// ---------- horns ----------
const HORNS = {
  imp(k, c, [a, b], out) { for (const s of [-1, 1]) { const p = root(c, 0.93, s * 0.8, out - 0.05); k.add(fade(horn([p, new V(p.x + s * 0.1, p.y + 0.13, p.z + 0.03), new V(p.x + s * 0.11, p.y + 0.26, p.z + 0.03), new V(p.x + s * 0.03, p.y + 0.37, p.z + 0.02)], (t) => 0.095 * (1 - t) ** 0.75, { nv: 12 }), a, b, 0.3, 1)); } },
  ram(k, c, [a, b], out) { for (const s of [-1, 1]) { const p = root(c, 0.86, s * 1.25, out - 0.03), pts = Array.from({ length: 16 }, (_, i) => { const t = i / 15, q = PI * 0.62 - t * TAU * 1.05, r = 0.27 * (1 - 0.52 * t); return new V(p.x + s * (0.06 + 0.22 * t), p.y - 0.1 + Math.sin(q) * r, p.z - 0.06 - Math.cos(q) * r); }); k.add(fade(horn(pts, (t) => 0.125 * (1 - 0.75 * t) * (1 + 0.075 * Math.sin(t * 95)), { nu: fineOf() < 1 ? 100 : 74, nv: 11 }), a, b, 0.4, 1)); } },
  unicorn(k, c, [a, b], out) { const y = Math.min(c.shape.H * 0.965, c.faceY + 0.52), p = c.surface(y, 0, out - 0.05, new V()), N = c.normalAt(y, 0, new V()); N.y += 0.75; N.normalize(); const nu = 46, nv = 18, q = new THREE.Quaternion().setFromUnitVectors(new V(0, 1, 0), N); k.add(fade(skin((u, v, o) => { const t = v * TAU, r = 0.125 * (1 - u) ** 0.85 * (1 + 0.13 * Math.sin(t + u * 32)); o.set(Math.cos(t) * r, u * 0.68, -Math.sin(t) * r).applyQuaternion(q).add(p); }, nu, nv, false), a, b)); },
  antlers(k, c, [a, b], out) { for (const s of [-1, 1]) { const p = root(c, 0.95, s * 1.0, out - 0.05), v = (x, y, z) => new V(p.x + s * x, p.y + y, p.z + z), arm = (pts, r) => k.add(fade(horn(pts, (t) => r * (1 - 0.55 * t) * Math.min(1, (1 - t) * 6) ** 0.5, { nv: 9, nu: 14 }), a, b, 0.4, 1)); arm([v(0, 0, 0), v(0.1, 0.2, -0.03), v(0.26, 0.34, -0.04), v(0.29, 0.56, 0)], 0.06); arm([v(0.09, 0.17, -0.03), v(0.11, 0.3, 0.06), v(0.08, 0.41, 0.1)], 0.045); arm([v(0.24, 0.32, -0.04), v(0.37, 0.38, -0.01), v(0.45, 0.48, 0.04)], 0.042); } },
  giraffe(k, c, [a, b], out) { for (const s of [-1, 1]) { const p = root(c, 0.965, s * 0.95, out - 0.05); k.add(horn([p, new V(p.x + s * 0.04, p.y + 0.16, p.z), new V(p.x + s * 0.07, p.y + 0.32, p.z)], () => 0.048, { nv: 10 }), a).add(put(ball(1, 18), p.x + s * 0.075, p.y + 0.33, p.z, 0.088, 0.095, 0.088), b); } },
  plates(k, c, [a, b], out, o) { const H = c.shape.H, way = []; for (let i = 0; i < 9; i++) { const t = i / 8; way.push(t < 0.5 ? ridge(c, 0.2 + t * 1.5, 0) : c.surface(lerp(c.faceY - 0.05, 0.16 * H, (t - 0.5) * 2), PI, 0, new V())); } const line = new THREE.CatmullRomCurve3(way), P = new V(), T = new V(), n = 8; for (let i = 0; i < n; i++) { const t = (i + 0.4) / n; line.getPointAt(t, P); line.getTangentAt(t, T); if (o.back && P.z < -0.2 && P.y > 0.24 * H && P.y < 0.74 * H) continue; const N = new V(0, -T.z, T.y); if (N.dot(new V(0, P.y - H * 0.5, P.z)) < 0) N.negate(); const r = 0.2 * (0.7 + 0.5 * Math.sin(PI * (i + 1) / (n + 1))), up = P.y > c.faceY ? out : 0, s = shape([[-r * 0.8, -0.08], [-r * 0.5, r * 0.5], [r * 0.12, r * 1.45], [r * 0.6, r * 0.45], [r * 0.8, -0.08]]); const m = new THREE.Matrix4().makeBasis(T.clone().normalize(), N, new V().crossVectors(T, N).normalize()).setPosition(P.addScaledVector(N, up)); const g = slab(s, 0.02, 0.028).applyMatrix4(m), q = tinted(g, a), at = q.attributes.position, col = q.attributes.color, A = new C(a), B = new C(b), e = new C(), z = new V(); for (let j = 0; j < at.count; j++) { z.fromBufferAttribute(at, j).sub(P); e.copy(A).lerp(B, smooth(z.dot(N), 0, r * 1.1)); col.setXYZ(j, e.r, e.g, e.b); } k.add(q); } },
  fin(k, c, [a, b], out) { const H = c.shape.H, s = new THREE.Shape(); s.moveTo(-0.3, -0.16); s.bezierCurveTo(-0.16, 0.14, 0.02, 0.36, 0.3, 0.42); s.bezierCurveTo(0.19, 0.24, 0.2, 0.04, 0.3, -0.18); s.closePath(); k.add(slab(s, 0.05, 0.035).rotateY(PI / 2).translate(0, H + out * 0.8, -0.06), a); },
};
// ---------- tails: built with their root at 0 0 0, backwards is -z ----------
const TAILS = {
  puff(k, [a, b]) { k.add(put(blob(3), 0, 0.02, -0.08, 0.17), a); for (let i = 0; i < 16; i++) { const y = 1 - ((i + 0.5) / 16) * 2, r = Math.sqrt(1 - y * y), p = i * 2.4; k.add(put(blob(2), Math.cos(p) * r * 0.125, 0.02 + y * 0.125, -0.08 + Math.sin(p) * r * 0.125, 0.075), i % 3 ? a : b); } },
  cat(k, [a, b]) { k.add(fade(horn([[0, 0, 0.06], [0, 0.0, -0.22], [0.03, 0.1, -0.44], [0.02, 0.36, -0.52], [-0.05, 0.58, -0.44], [-0.05, 0.68, -0.33]].map((p) => new V(...p)), (t) => 0.078 * (1 - t ** 14) ** 0.5, { nu: 34, nv: 11 }), a, b, 0.68, 0.74)); },
  fox(k, [a, b]) { k.add(fade(horn([[0, 0, 0.06], [0, -0.03, -0.2], [0, 0.08, -0.46], [0, 0.36, -0.62], [0, 0.66, -0.54]].map((p) => new V(...p)), (t) => 0.21 * Math.sin(PI * Math.min(1, 0.06 + t * 0.94) ** 1.25) ** 0.85 + 0.03 * (1 - t), { nu: 30, nv: 14 }), a, b, 0.6, 0.68)); },
  lion(k, [a, b, d]) { k.add(horn([[0, 0, 0.06], [0, -0.05, -0.22], [0.04, 0.08, -0.45], [0, 0.34, -0.5]].map((p) => new V(...p)), () => 0.05, { nu: 22, nv: 9 }), a); },
  curl(k, [a, b]) { k.add(fade(horn(Array.from({ length: 22 }, (_, i) => { const t = i / 21, q = t * TAU * 1.7, r = 0.1 * Math.min(1, t * 4); return new V(Math.sin(q) * r, 0.02 + (Math.cos(q) - 1) * r * -0.9, 0.06 - t * 0.36); }), (t) => 0.045 * (1 - 0.45 * t), { nu: 50, nv: 9 }), a, b)); },
  dino(k, [a, b, d]) { const pts = [[0, 0.02, 0.16], [0, -0.02, -0.16], [0, -0.1, -0.44], [0, -0.09, -0.72], [0, 0.03, -0.94]].map((p) => new V(...p)), way = new THREE.CatmullRomCurve3(pts); k.add(horn(pts, (t) => 0.27 * (1 - t) ** 0.85 + 0.012, { nu: 28, nv: 16 }), a); for (let i = 0; i < 4; i++) { const t = 0.36 + i * 0.16, p = way.getPointAt(t), r = 0.115 * (1 - i * 0.16); k.add(slab(shape([[-r, -r * 0.6], [-r * 0.45, r * 0.8], [r * 0.3, r * 1.2], [r, -r * 0.6]]), 0.03, 0.02).rotateY(PI / 2).translate(p.x, p.y + 0.27 * (1 - t) ** 0.85 + 0.02, p.z), d); } },
  imp(k, [a, b, d]) { const pts = [[0, 0, 0.06], [0, -0.06, -0.24], [0.08, 0.04, -0.48], [0.04, 0.3, -0.6], [-0.08, 0.46, -0.52]].map((p) => new V(...p)); k.add(horn(pts, () => 0.042, { nu: 30, nv: 9 }), a); k.add(slab(shape([[0, 0.2], [0.15, -0.03], [0.05, 0.0], [0, -0.06], [-0.05, 0], [-0.15, -0.03]]), 0.03, 0.022).rotateZ(0.5).translate(-0.11, 0.5, -0.5), d); },
  fish(k, [a, b]) { k.add(horn([[0, 0, 0.1], [0, 0, -0.14], [0, 0.02, -0.36]].map((p) => new V(...p)), (t) => 0.17 * (1 - 0.75 * t), { nu: 14, nv: 12, flat: 0.6 }), a); const s = new THREE.Shape(); s.moveTo(0.0, 0); s.bezierCurveTo(0.12, 0.08, 0.2, 0.26, 0.38, 0.36); s.bezierCurveTo(0.3, 0.16, 0.26, 0.06, 0.26, 0); s.bezierCurveTo(0.26, -0.08, 0.28, -0.14, 0.34, -0.26); s.bezierCurveTo(0.2, -0.2, 0.1, -0.08, 0, 0); k.add(slab(s, 0.035, 0.028).rotateY(PI / 2).translate(0, 0.02, -0.26), b); },
  bolt(k, [a, b]) { k.add(slab(shape([[0, 0.07], [0.27, 0.13], [0.23, 0.3], [0.5, 0.36], [0.45, 0.56], [0.86, 0.72], [0.66, 0.4], [0.72, 0.23], [0.44, 0.18], [0.47, 0], [0, -0.07]]), 0.07, 0.03).rotateY(PI / 2).translate(0, -0.02, 0.05), b); },
  flow() {},
  ringed(k, [a, b, d]) { const g = horn([[0, 0, 0.06], [0, -0.03, -0.2], [0, 0.08, -0.46], [0, 0.36, -0.62], [0, 0.64, -0.55]].map((p) => new V(...p)), (t) => 0.18 * Math.sin(PI * Math.min(1, 0.06 + t * 0.94) ** 1.25) ** 0.8 + 0.03 * (1 - t), { nu: 42, nv: 14 }), q = tinted(g, '#ffffff'), c = q.attributes.color, u = q.attributes.uv, A = new C(a), B = new C(d), o = new C(); for (let i = 0; i < c.count; i++) { const t = u.getX(i), w = Math.cos(t * 4.6 * TAU + 0.6); o.copy(A).lerp(B, t > 0.86 ? 1 : smooth(w, 0.05, 0.4)); c.setXYZ(i, o.r, o.g, o.b); } k.add(q); },
};
// ---------- ears ----------
const EAR = {
  fox: { y: 0.87, x: 0.62, z: 0.04, tilt: -0.3, make: (E) => { const g = (w, h, d) => { const s = new THREE.Shape(); s.moveTo(-w, -0.06); s.quadraticCurveTo(-w * 0.95, h * 0.5, -w * 0.1, h * 0.97); s.quadraticCurveTo(0, h * 1.03, w * 0.1, h * 0.97); s.quadraticCurveTo(w * 0.95, h * 0.5, w, -0.06); s.closePath(); return slab(s, d, 0.035); }; E(g(0.2, 0.46, 0.06), 0); E(g(0.125, 0.33, 0.03).translate(0, 0.02, 0.05), 1); } },
  puppy: { y: 0.88, x: 0.86, z: 0, tilt: 0, make: (E, s) => { E(horn([[-0.08, -0.03, 0], [0.08, 0.1, 0.02], [0.23, 0.0, 0.05], [0.29, -0.23, 0.08], [0.27, -0.42, 0.09]].map(([x, y, z]) => new V(s * x, y, z)), (t) => (0.08 + 0.085 * Math.sin(PI * t ** 0.9)) * (1 - t ** 9) ** 0.5, { nu: 24, nv: 14, flat: 0.42 }), 0); } },
  elephant: { y: 0.7, x: 0.94, z: -0.06, tilt: 0, make: (E, s) => { const g = (R, d, cup) => skin((u, v, o) => { const a = u * TAU, th = v * PI, q = Math.sin(th), r = R * (1 + 0.06 * Math.cos(a * 2 - 0.6 * s) + 0.02 * Math.sin(a * 3)); o.set(s * 0.33 + Math.cos(a) * q * r * 1.0, Math.sin(a) * q * r * 1.15 - 0.03, Math.cos(th) * d + cup * q * q * 0.12); }, 40, 14); E(g(0.38, 0.05, 1), 0); E(g(0.3, 0.045, 1).translate(s * 0.012, 0, 0.02), 1); } },
  fins: { y: 0.72, x: 0.95, z: -0.02, tilt: 0, make: (E, s) => { const f = new THREE.Shape(); f.moveTo(0, -0.16); f.quadraticCurveTo(0.2, -0.26, 0.36, -0.2); f.quadraticCurveTo(0.27, -0.1, 0.43, 0.04); f.quadraticCurveTo(0.29, 0.1, 0.36, 0.3); f.quadraticCurveTo(0.14, 0.27, 0, 0.16); f.closePath(); const g = slab(f, 0.03, 0.025); E(s < 0 ? g.rotateY(PI) : g, 0); for (const [x, y] of [[0.3, -0.16], [0.36, 0.03], [0.3, 0.24]]) E(horn([new V(0, y * 0.4, 0), new V(s * x * 0.5, y * 0.75, 0.035), new V(s * x, y, 0.02)], (t) => 0.03 * (1 - 0.5 * t), { nu: 8, nv: 8 }), 1); } },
  tufts: { y: 0.87, x: 0.66, z: 0.03, tilt: -0.5, make: (E, s) => { for (const [x, h, w, z] of [[0, 0.46, 0.15, 0], [-0.1 * s, 0.3, 0.1, 0.03]]) E(horn([new V(x * 0.7, -0.08, z), new V(x, h * 0.35, z + 0.02), new V(x * 1.2, h * 0.72, z), new V(x * 1.3 + s * 0.05, h, z - 0.03)], (q) => w * Math.min(1, (1 - q) * 1.5) ** 0.8, { nu: 16, nv: 14, flat: 0.5 }), 0); } },
  leaf: { y: 0.95, x: 0.55, z: 0, tilt: -0.55, make: (E) => { const g = (w, h) => skin((u, v, o) => { const a = v * TAU, r = w * Math.sin(PI * u ** 0.85) ** 0.8; o.set(Math.cos(a) * r, u * h - 0.02, Math.sin(a) * r * 0.22 + 0.1 * u * u - 0.09 * (Math.cos(a) * r / w) ** 2 * 0.4); }, 22, 16, false); E(g(0.13, 0.46), 0); E(horn([new V(0, 0.02, 0.03), new V(0, 0.2, 0.055), new V(0, 0.4, 0.11)], (t) => 0.018 * (1 - 0.6 * t), { nu: 9, nv: 7 }), 1); } },
};

/** One of the added ears: where it stands and its two shapes, the ear itself and what lies in it (null if there is nothing). soft: that one is brushed on like the pink of Hollo's own ears. */
export function earShape(c, type, side) {
  const E = Object.hasOwn(EAR, type) && EAR[type];
  if (!E) return null;
  setFine(c.detail === 'high' ? 1 : 0.75);
  const lists = [[], []], y = E.y * c.shape.H;
  E.make((g, i) => lists[i].push(whole(g)), side);
  const [outer, inner] = lists.map((l) => (l.length ? joined(l) : null));
  return { at: [side * c.radiusAt(y) * E.x, y, E.z], turn: side * E.tilt, outer, inner, soft: type === 'fox' || type === 'elephant' };
}

// ---------- all of it on a figure ----------
/** Colours that suit a body when nobody chose any. */
export const suits = (color) => { const h = {}, c = new C(color); c.getHSL(h); const dark = h.l < 0.32; return { hair: dark ? '#ffd23e' : '#' + deep(color, 0.4).getHexString(), horn: '#f3e2c0', tail: '#' + pale(color, 0.72).getHexString(), mark: dark ? '#fff0d8' : '#' + deep(color, h.l > 0.75 ? 0.3 : 0.4).getHexString() }; };
const hex = (c) => '#' + c.getHexString();
/** Hair that still shows under a hat, below it */
const HANGS = new Set(['pigtails', 'braids', 'long', 'mane', 'plumes']);
/** Hair that lies all over the head, and how thick: ears and horns stand out of it */
const THICK = { curls: 0.1, mane: 0.09, swoop: 0.05, long: 0.05, braids: 0.04, ponytail: 0.04, buns: 0.04 };
/** Costumes that have a tail of their own, or something in its place */
const TAILED = new Set(['dino-hoodie', 'dragon', 'peacock', 'snail', 'octopus']);
/** Costumes with something on the back */
const LOADED = new Set([...TAILED, 'ladybug', 'astronaut']);

/**
 * Builds what the look says beyond the body, its ears and its pattern, after the clothes and before the fur.
 * What lies still goes into `acc` and `faceAcc` with the clothes. What moves with the face comes back as `own`, with `moves`, one step for each picture; drop() takes it off again.
 */
export function growParts(c, { withRim }) {
  setFine(c.detail === 'high' ? 1 : 0.75);
  const l = c.opts, has = (row) => knows(COMPANION_PARTS[row], l[row]) && l[row] !== 'none', S = suits(l.color), furry = l.material === 'fur' && c.furLayers > 0;
  const own = [], moves = [], keep = (m) => { own.push(m); return m; }, colour = (id, or) => c.pickedColor(id, or), body = hex(c.limbMat.color);
  /** The stuff of hair, horns and tails: that of the body, but plain wool on a doll of cloth, yarn or fur */
  const stuff = () => {
    const m = ['sewn', 'crochet', 'fur'].includes(l.material) ? withRim(new THREE.MeshPhysicalMaterial({ roughness: 0.9, specularIntensity: 0.6 }), 0.15, 0) : c.bareSkin(0.15, 0);
    m.sheen = 0; // the pale sheen of the body would wash out thin locks
    m.color.set('#ffffff');
    m.userData.part = 1.6;
    m.vertexColors = true;
    return m;
  };
  const smoothly = (roughness) => withRim(new THREE.MeshPhysicalMaterial({ roughness, vertexColors: true, clearcoat: roughness < 0.3 ? 0.6 : 0, clearcoatRoughness: 0.25 }), 0.35, 0.1);

  c.furParts = []; // what fur grows on besides the body: [mesh, how]
  // hair and horns, as far as the hat leaves room for them
  const room = c.cover?.head ?? roomUnder(l.head), k = new Clay(stuff());
  if (has('hair') && !(l.hair === 'mane' && l.head === 'keeper-mask') && !(l.hair === 'plumes' && ['hockey-helmet', 'keeper-mask'].includes(l.head)) && (room === 'all' || HANGS.has(l.hair))) {
    const fire = l.hair === 'flame', a = colour('hairColor', fire ? new C('#ff4a1c') : new C(S.hair)), wool = new Clay(fire ? embers(c, withRim) : hairStuff(c, withRim));
    if (l.hair === 'mane' && furry) {
      const m = keep(new THREE.Mesh(furMane(c, a, c.chosenColor('tipColor')), stuff())); m.castShadow = m.receiveShadow = true; c.pivot.add(m);
      c.furParts.push([m, { length: 0.15, tuft: 0.22, tufts: 3400, from: c.surface(c.faceY - 0.04, 0, -0.1, new V()) }]);
    } else growHair(c, wool, l.hair, { hair: a, tip: c.chosenColor('tipColor'), tie: colour('tieColor', new C('#ff5f8f')), fire: fire && !c.chosenColor('hairColor') }, room !== 'all');
    wool.into(c.acc);
  }
  const thick = !has('hair') || (room !== 'all' && !HANGS.has(l.hair)) ? 0 : (furry && l.hair === 'mane' ? 0.16 : THICK[l.hair] || 0);
  if (thick) for (const { pv } of c.ears) pv.position.add(c.normalAt(pv.position.y, Math.atan2(pv.position.x, pv.position.z)).multiplyScalar(thick)); // the ears look out of it
  if (has('horns') && room !== 'none') {
    const a = hex(colour('hornColor', new C({ unicorn: '#fff0c2', imp: '#fff0dc', antlers: '#9b6a42', giraffe: l.color, plates: S.mark, fin: l.color }[l.horns] || S.horn)));
    const b = { unicorn: '#ffb43a', antlers: '#e6c79a', giraffe: '#6b4128', plates: hex(pale(a, 0.35)) }[l.horns] || hex(deep(a, 0.72));
    HORNS[l.horns](k, c, [a, b], room === 'all' ? thick * 0.8 : 0.07, { back: !!c.cover?.back || l.neck === 'backpack' || l.neck === 'cape' || !!l.wings || LOADED.has(l.shirt) });
  }
  k.into(c.acc);

  // the tail wags, faster the faster one runs, and comes a moment after the body
  if (has('tail') && !TAILED.has(l.shirt)) {
    const type = l.tail, t = hex(colour('tailColor', new C({ bolt: '#ffcf2e', puff: S.tail, fox: S.tail, lion: hex(colour('hairColor', new C(S.hair))), ringed: S.mark, dino: S.mark, imp: S.mark, fish: l.color, flow: hex(colour('hairColor', new C(S.hair))) }[type] || hex(deep(l.color, 0.6)))));
    const g = c.hang('tail', c.surface(0.17 * c.shape.H, PI, -0.05, new V())), stiff = { dino: 0.5, bolt: 0.5, puff: 0.7 }[type] || 1, wag = { t: NaN, phase: 0, v: 0 };
    TAILS[type](k, type === 'puff' ? [t, hex(pale(t, 0.4))] : [body, t, t, hex(bright(t, 0.2))]);
    if (type === 'lion' || type === 'flow') { const wool = new Clay(hairStuff(c, withRim)); hairTail(c, wool, type, t, c.chosenColor('tipColor')); wool.into(g); }
    const m = k.into(g);
    g.scale.setScalar({ dino: 1.05, bolt: 1.15 }[type] || 1.25);
    g.userData.keep = true;
    g.userData.sway.move = (g, t, trail, c) => {
      const dt = t - wag.t, run = Math.min(1, Math.max(0, c.drive.ahead) / 3.6);
      wag.t = t;
      if (dt > 0 && dt < 0.25) { wag.v += (run - wag.v) * (1 - Math.exp(-dt * 6)); wag.phase += dt * (2.2 + 9 * wag.v); } else Object.assign(wag, { phase: t * 2.2, v: run }); // a clock that jumped: a single picture
      g.rotation.set((trail.back || 0) * 0.8 * stiff - 0.12 * wag.v, Math.sin(wag.phase) * (0.2 + 0.18 * wag.v) * stiff, Math.sin(wag.phase * 0.5) * 0.06);
    };
    if (furry && ['puff', 'cat', 'fox', 'ringed'].includes(type)) c.furParts.push([m, { length: type === 'cat' ? 0.03 : 0.05, tuft: type === 'cat' ? 0.05 : 0.08, tufts: type === 'cat' ? 500 : 800, behind: true, comb: type === 'puff' ? [0, -0.4, -1] : [0, 1, -0.4] }]);
  }

  face(c, { l, has, keep, moves, colour, stuff, smoothly, furry, body });
  // what is not among the clothes is let go here; the clothes let go of theirs
  return { moves, drop() { for (const one of own) { one.removeFromParent(); one.traverse((m) => { m.geometry?.dispose(); m.material?.dispose(); if (m.isInstancedMesh) m.dispose(); }); } } };
}

/** Nose, cheeks, teeth, brows and lids */
function face(c, { l, has, keep, moves, colour, stuff, smoothly, furry, body }) {
  const fy = c.faceY, nose = has('nose') ? l.nose : 'none', up = furry ? 0.035 : 0, k = new Clay(smoothly(nose === 'dog' || nose === 'clown' ? 0.2 : 0.5)), cheeks = new Clay(smoothly(0.6));
  const at = (dy, phi, off) => c.surface(fy + dy, phi, off + up, new V());
  if (nose !== 'none') {
    const tint = hex(colour('noseColor', new C({ dot: hex(deep(l.color, 0.5)), cat: '#ff8fa3', dog: '#33222c', snout: hex(new C(l.color).lerp(new C('#ff9fb0'), 0.5)), clown: '#ff3b3b', heart: '#ff4f7d', beak: '#ffab2e' }[nose])));
    const egg = (dy, off, a, b, d, color) => { const p = at(dy, 0, off); k.add(put(ball(1, 22), p.x, p.y, p.z, a, b, d), color); };
    if (nose === 'dot') egg(-0.105, 0.012, 0.05, 0.04, 0.035, tint);
    if (nose === 'clown') egg(-0.1, 0.05, 0.092, 0.092, 0.088, tint);
    if (nose === 'dog') egg(-0.095, 0.03, 0.085, 0.058, 0.06, tint);
    if (nose === 'heart') k.add(patch(c, heart(0.058), fy - 0.105, 0, up, 0.045, 0, 0.018), tint);
    if (nose === 'cat') {
      k.add(patch(c, shape([[-0.05, 0.026], [0.05, 0.026], [0.012, -0.034], [-0.012, -0.034]]), fy - 0.105, 0, up, 0.04, 0, 0.014), tint);
      for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { // whiskers
        const p = at(-0.13 - i * 0.045, s * 0.52, 0), q = at(-0.1 - i * 0.075, s * 0.86, 0.12);
        k.add(horn([p, p.clone().lerp(q, 0.5).add(new V(0, 0.012, 0.03)), q], (t) => 0.0085 * (1 - 0.6 * t), { nu: 8, nv: 6 }), '#fff6ea');
      }
    }
    if (nose === 'snout') {
      egg(-0.095, 0.02, 0.125, 0.088, 0.085, tint);
      const p = at(-0.095, 0, 0.1);
      for (const s of [-1, 1]) k.add(put(ball(1, 12), s * 0.043, p.y, p.z, 0.02, 0.032, 0.012), deep(tint, 0.45));
    }
    if (nose === 'beak') {
      const half = (w, h, long, dir) => skin((u, v, o) => { const a = -v * TAU, r = (1 - u) ** 0.7, y = Math.sin(a); o.set(Math.cos(a) * w * r, (y * dir > 0 ? y * h : y * h * 0.12) * r - 0.05 * u * u, u * long - 0.05); }, 14, 20, false), p = at(-0.17, 0, 0);
      k.add(half(0.15, 0.105, 0.29, 1).translate(p.x, p.y, p.z), tint);
      // the lower half opens with the mouth, and turns with the face like everything on it
      const jaw = keep(new Clay(smoothly(0.5)).add(half(0.115, 0.07, 0.2, -1), deep(tint, 0.78)).into(c.pivot)), turn = new THREE.Quaternion(), X = new V(1, 0, 0);
      moves.push(() => { const f = c.faceAcc; jaw.position.copy(p).multiply(f.scale).applyQuaternion(f.quaternion).add(f.position); jaw.quaternion.copy(f.quaternion).multiply(turn.setFromAxisAngle(X, 0.06 + 0.75 * clamp(c.p.mouthOpen, 0, 1))); });
    }
  }
  c.mouth.mesh.visible = c.tongue.mesh.visible = nose !== 'beak';

  const y = fy - 0.17, R = c.radiusAt(y), low = up * 0.6 + 0.002, on = (s, x, dy, thick, color, roll = 0, bevel = 0.004) => cheeks.add(patch(c, s, y + dy, x / R, low, thick, roll, bevel), color);
  for (const s of [-1, 1]) {
    if (l.cheeks === 'freckles') for (const [x, dy, r] of [[0.34, 0.02, 0.019], [0.43, 0.05, 0.016], [0.42, -0.025, 0.02], [0.52, 0.01, 0.017]]) on(round(r), s * x, dy, 0.008, deep(l.color, 0.42));
    if (l.cheeks === 'hearts') on(heart(0.07), s * 0.45, 0, 0.022, '#ff4f7d', s * -0.15);
    if (l.cheeks === 'stars') on(star(0.08, 0.52), s * 0.45, 0, 0.022, '#ffc21a', s * -0.2);
    if (l.cheeks === 'stripes') for (const [dy, color] of [[0.045, '#ff4f9a'], [-0.025, '#22b8f0']]) on(shape([[-0.09, 0.018], [0.09, 0.024], [0.085, -0.02], [-0.085, -0.016]]), s * 0.46, dy, 0.013, color, s * -0.14, 0.006);
  }
  if (l.cheeks === 'plaster') {
    const w = 0.105, h = 0.038, q = new THREE.Shape();
    q.moveTo(-w + h, -h); q.lineTo(w - h, -h); q.absarc(w - h, 0, h, -PI / 2, PI / 2); q.lineTo(-w + h, h); q.absarc(-w + h, 0, h, PI / 2, PI * 1.5);
    on(q, 0.46, 0, 0.018, '#f3c79a', 0.5, 0.006);
    on(shape([[-0.034, -0.03], [0.034, -0.03], [0.034, 0.03], [-0.034, 0.03]]), 0.46, 0, 0.024, '#fbe3c6', 0.5, 0.004);
  }
  k.into(c.faceAcc);
  cheeks.into(c.faceAcc);

  // teeth hang from the upper lip, wherever the mouth goes
  if (has('teeth') && nose !== 'beak') {
    const list = { buck: [-0.024, 0.024], fangs: [-0.066, 0.066], one: [0.03] }[l.teeth], M = c.mouth, along = (M.n - 18) / 2, N = new V(); // n and 18: how the outline of the mouth is made, in pose()
    const all = list.map((x) => ({ x, m: keep(new Clay(smoothly(0.25)).add(l.teeth === 'fangs' ? new THREE.ConeGeometry(0.02, 0.055, 12).rotateX(PI).translate(0, -0.0225, 0) : slab(shape([[-0.021, 0.006], [0.021, 0.006], [0.018, -0.044], [-0.018, -0.044]]), 0.008, 0.005), '#fffdf4').into(c.pivot)) }));
    moves.push(() => {
      const mouth = fy + c.face.pitch - 0.24;
      for (const { x, m } of all) {
        let best = 0, far = 9;
        for (let i = 0; i < along; i++) { const d = Math.abs(M.local[(i + 1) * 2] - c.p.mouthShift - x); if (d < far) { far = d; best = i; } }
        const y = mouth + M.local[(best + 1) * 2 + 1] - 0.004, phi = c.face.yaw + M.local[(best + 1) * 2] / c.radiusAt(y);
        c.surface(y, phi, 0.014 + up * 0.5, m.position);
        m.quaternion.setFromUnitVectors(Z, c.normalAt(y, phi, N));
      }
    });
  }
  for (const b of c.brows) { b.m.visible = l.brows !== 'none'; b.m.scale.set(...({ thick: [1.75, 1.2, 1.4], thin: [0.6, 1.05, 0.7] }[l.brows] || [1, 1, 1])); }
  if (has('lids')) for (const e of c.eyes) {
    const s = e.side;
    if (l.lids === 'lashes') {
      const q = new Clay(smoothly(0.5));
      for (const [a, r] of [[0.32, 0.055], [0.68, 0.07], [1.05, 0.072]]) { const X = Math.sin(a) * 0.118 * s, Y = Math.cos(a) * 0.148; q.add(horn([new V(X * 0.95, Y * 0.95, 0.03), new V(X * 1.12 + s * r * 0.35, Y * 1.08 + r * 0.25, 0.045), new V(X * 1.1 + s * r * 0.95, Y * 1.08 + r * 0.6, 0.05)], (t) => 0.0135 * (1 - 0.75 * t), { nu: 8, nv: 7 }), INK); }
      const m = keep(q.into(e.g, false));
      moves.push(() => { m.visible = e.shape.visible; m.scale.y = lerp(0.3, 1, clamp(c.p.eyeOpen * (1 - c.p.happy), 0, 1)); });
    } else {
      const brave = l.lids === 'brave', flat = l.material === 'sewn' ? 0.34 : 0.5;
      const m = keep(new Clay(stuff()).add(new THREE.SphereGeometry(0.129, 28, 12, 0, TAU, 0, brave ? 1.12 : 1.2).scale(1, 1.28, flat * 1.12), deep(body, 0.88)).into(e.g, false));
      m.rotation.z = brave ? s * 0.42 : s * -0.08;
      moves.push(() => { m.visible = e.shape.visible; });
    }
  }
}
