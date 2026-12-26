// Home: hollo-engine, characters/creature-parts.ts. Change it there; the app and the games bring it over.
// (c) 2026 The Hollo authors. All rights reserved: see LICENSE-CHARACTERS.md in Hollo.
// @ts-nocheck — plain JS on the Companion's own rig, like companion.ts
/**
 * The few shapes the creatures of the world are made of. Every part is one smooth closed form that grows out
 * of the body (never a ball stuck onto it), and its markings are painted into its surface.
 */
import * as THREE from 'three';
import { steps } from './geo';

const TAU = Math.PI * 2, X = new THREE.Vector3(1, 0, 0);
export const { lerp, clamp, smoothstep } = THREE.MathUtils;
/** 1 up to a, then softly down to 0 at b */
export const fade = (d, a, b) => 1 - smoothstep(d, a, b);
const known = new Map();
export const color = (hex) => known.get(hex) || known.set(hex, new THREE.Color(hex)).get(hex);
/** A smooth line through points, by its length */
export const line = (...points) => new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));

/**
 * A soft form along a path.
 *   path     a curve
 *   w, d     half its width and half its depth along the way (a number, or t => number)
 *   ends     how much of the length each end takes to close: [root, tip]
 *   side     the direction of its width
 *   cup      how hollow its front is (0 = full, 1 = flat, more = a dish), for ears and wings
 *   paint    (t, front, across, c) changes the colour: t 0 at the root to 1 at the tip, front -1 to 1, across -1 to 1
 */
export function soft({ path, w, d = w, ends = [0.2, 0.2], side = X, cup = 0, nu = 26, nv = 22, base = '#ffffff', paint = null, wave = null }) {
  nu = steps(nu, 13);
  nv = steps(nv, 10);
  const at = (f, t) => (typeof f === 'function' ? f(t) : f);
  const round = (t) => Math.sqrt(Math.max(0, 1 - (1 - Math.min(1, t / ends[0])) ** 2)) * Math.sqrt(Math.max(0, 1 - (1 - Math.min(1, (1 - t) / ends[1])) ** 2));
  const position = [], uv = [], tint = [], index = [], p = new THREE.Vector3(), q = new THREE.Vector3(), s = new THREE.Vector3(), n = new THREE.Vector3(), c = new THREE.Color();
  const long = path.getLength(), wide = side.clone().normalize();
  for (let i = 0; i <= nu; i++) {
    // closer together at the ends, where the form closes
    const t = lerp(i / nu, (1 - Math.cos((i / nu) * Math.PI)) / 2, 0.7), k = round(t);
    path.getPointAt(clamp(t, 0, 1), p);
    path.getTangentAt(clamp(t, 0, 1), q);
    s.copy(wide).addScaledVector(q, -wide.dot(q)).normalize();
    n.crossVectors(s, q).normalize();
    const hw = at(w, t) * k, hd = at(d, t) * k;
    for (let j = 0; j <= nv; j++) {
      const a = (j / nv) * TAU, x = Math.cos(a), y = Math.sin(a), front = y > 0 ? y * (1 - cup * y) : y;
      const lift = wave ? wave(t, x) * k : 0;
      position.push(p.x + s.x * x * hw + n.x * (front * hd + lift), p.y + s.y * x * hw + n.y * (front * hd + lift), p.z + s.z * x * hw + n.z * (front * hd + lift));
      uv.push(j / nv, t * Math.max(0.4, long));
      c.copy(color(base));
      paint?.(t, y, x, c);
      tint.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const a = i * (nv + 1) + j, b = a + nv + 1;
    index.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  closeSeam(g, nu + 1, nv + 1);
  return g;
}

/** Makes the light run on over the line where a form that goes all the way round meets itself, and over its two poles */
export function closeSeam(g, rows, cols) {
  const at = g.attributes.normal, a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let i = 0; i < rows; i++) {
    const from = i * cols, to = from + cols - 1;
    a.fromBufferAttribute(at, from).add(b.fromBufferAttribute(at, to)).normalize();
    at.setXYZ(from, a.x, a.y, a.z);
    at.setXYZ(to, a.x, a.y, a.z);
  }
  for (const [row, near] of [[0, 1], [rows - 1, rows - 2]]) {
    a.set(0, 0, 0);
    for (let j = 0; j < cols; j++) a.add(b.fromBufferAttribute(at, near * cols + j));
    a.normalize();
    for (let j = 0; j < cols; j++) at.setXYZ(row * cols + j, a.x, a.y, a.z);
  }
}

/** Paints a mesh made elsewhere: every point gets the colour that paint(x, y, z, c) leaves in c */
export function tinted(g, hex, paint = null) {
  const at = g.attributes.position, out = new Float32Array(at.count * 3), c = new THREE.Color();
  for (let i = 0; i < at.count; i++) {
    c.copy(color(hex));
    paint?.(at.getX(i), at.getY(i), at.getZ(i), c);
    out.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(out, 3));
  return g;
}

/** The place on the body in a direction seen from its middle (a point of the unit ball), a little above its skin */
function onBody(d, v, off, out) {
  const s = clamp(v.y, -0.996, 0.996);
  return d.surface((d.shape.H / 2) * (1 + s), Math.atan2(v.x, v.z), off, out);
}
/** Rings of points round a direction, each closer to the edge than the last, as one smooth sheet */
function sheet(d, { axis, around, rings, base, paint }) {
  const middle = new THREE.Vector3(...axis).normalize(), ahead = new THREE.Vector3(1, 0, 0).addScaledVector(middle, -middle.x).normalize(), over = new THREE.Vector3().crossVectors(middle, ahead);
  const position = [], uv = [], tint = [], index = [], v = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color(), size = d.shape.H / 2;
  rings.forEach((ring, i) => {
    for (let j = 0; j <= around; j++) {
      const u = (j / around) * TAU, [a, off] = ring(u), k = Math.sin(a);
      v.copy(middle).multiplyScalar(Math.cos(a)).addScaledVector(ahead, Math.cos(u) * k).addScaledVector(over, Math.sin(u) * k);
      onBody(d, v, off, p);
      position.push(p.x, p.y, p.z);
      uv.push(Math.cos(u) * a * size, Math.sin(u) * a * size);
      c.copy(color(base));
      paint?.(i / (rings.length - 1), u, p, c, a);
      tint.push(c.r, c.g, c.b);
    }
  });
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < around; j++) {
    const a = i * (around + 1) + j, b = a + around + 1;
    index.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  closeSeam(g, rings.length, around + 1);
  return g;
}
/**
 * A shell or a pair of wing cases: a padded cap that lies on the body, with a round rim of its own.
 *   axis   the direction of its middle; open = how far it reaches from there (an angle)
 *   lift   how high it stands above the skin; rim = how much thicker its edge is, rimHex its colour
 *   crease (u, a) => how deep the cap is pressed in there, 0 to 1
 *   paint  (part of the way out, angle round, point, c)
 */
export function cap(d, { axis, open = 1.5, lift = 0.06, rim = 0, rimWide = 0.09, rimHex = null, crease = null, around = 84, rows = 22, base = '#ffffff', paint = null }) {
  around = 4 * Math.round(steps(around, 20) / 4); // so a line of points runs down the middle
  rows = steps(rows, 5);
  const inner = open - rimWide, rings = [], turns = steps(9, 4);
  for (let i = 0; i <= rows; i++) rings.push((u) => { const a = (i / rows) * inner; return [a, lift * (1 - (crease ? crease(u, a) : 0))]; });
  // the rim: a soft roll that ends under the skin
  for (let i = 1; i <= turns; i++) rings.push((u) => { const b = (i / turns) * Math.PI; return [inner + rimWide * (0.5 - 0.5 * Math.cos(b)), lerp(lift, -0.02, smoothstep(i / turns, 0.45, 1)) + rim * Math.sin(b) - (crease ? lift * 0.8 * crease(u, inner) * (1 - i / turns) : 0)]; });
  const edge = rows / (rows + turns);
  return sheet(d, { axis, around, rings, base, paint: (t, u, p, c, a) => { if (rimHex && t > edge + 1e-6) c.copy(color(rimHex)); else paint?.(t / edge, u, p, c, a); } });
}
/**
 * A padded patch that lies on the body: a felt spot, a plate of a shell.
 *   size    its half width (an angle), or (angle round) => half width; lift = what it lies on; thick = its own height
 */
export function patch(d, { axis, size, lift = 0, thick = 0.02, around = 30, base = '#ffffff', paint = null }) {
  around = steps(around, 9);
  const wide = typeof size === 'function' ? size : () => size;
  const profile = d.detail === 'tiny' ? [[0, 1], [0.8, 0.9], [1, -0.3]] : [[0, 1], [0.45, 0.98], [0.78, 0.86], [0.92, 0.62], [0.99, 0.25], [1, -0.4]];
  return sheet(d, { axis, around, base, paint, rings: profile.map(([k, h]) => (u) => [Math.max(1e-4, k * wide(u)), lift + thick * h]) });
}
/** The direction from the middle of the body to a height (part of its own) and an angle round it */
export const toward = (h, phi) => { const s = 2 * h - 1, c = Math.sqrt(Math.max(0, 1 - s * s)); return [Math.sin(phi) * c, s, Math.cos(phi) * c]; };
