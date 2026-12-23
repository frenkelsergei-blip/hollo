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
