// Home: hollo-engine, characters/forms.ts. Change it there; the app and the games bring it over.
// (c) 2026 The Hollo authors. All rights reserved: see LICENSE-CHARACTERS.md in Hollo.
// @ts-nocheck: plain JS like the rest of the builders
/** The soft shapes that hair, horns, tails and faces are made of (hair.ts, parts.ts), each shaped after the body it stands on, and the colours that go with a colour. */
import * as THREE from 'three';
import { joined, tinted } from './trims';

const V = THREE.Vector3, C = THREE.Color, PI = Math.PI, TAU = PI * 2, { clamp, lerp, smoothstep: smooth } = THREE.MathUtils;
export const CREAM = '#fff4e2';
/** How fine the pieces are: whoever is never seen from near gets fewer triangles. */
let fine = 1;
export const setFine = (k) => { fine = k; };
export const fineOf = () => fine;

// ---------- shapes ----------
export const blob = (n) => new THREE.IcosahedronGeometry(1, fine < 1 ? Math.max(1, n - 1) : n);
export const ball = (r, n) => { n = Math.max(8, Math.round(n * fine)); return new THREE.SphereGeometry(r, n, Math.round(n * 0.7)); };
export const rope = (pts, r, closed = false, n = 64, k = 10) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, closed), n, r, k, closed);
/** A closed skin between lines: at(u, v) gives a place. */
export function skin(at, nu, nv, closed = true) { const p = [], idx = [], q = new V(); for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) { at(i / nu, j / nv, q); p.push(q.x, q.y, q.z); } for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = i * (nv + 1) + j, b = a + nv + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(idx); g.computeVertexNormals(); if (closed) { const n = g.attributes.normal; for (let j = 0; j <= nv; j++) { const e = nu * (nv + 1) + j, x = n.getX(j) + n.getX(e), y = n.getY(j) + n.getY(e), z = n.getZ(j) + n.getZ(e), l = Math.hypot(x, y, z) || 1; n.setXYZ(j, x / l, y / l, z / l); n.setXYZ(e, x / l, y / l, z / l); } } return g; }
/** A flat piece with soft edges that is bent over the body. shape: THREE.Shape in metres of the body, y and phi: where its middle lies, off: how high it lies, thick: how high it is. */
export function patch(c, shape, y, phi, off, thick, roll = 0, bevel = 0.012) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.001, thick - bevel * 2), bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: 3, curveSegments: 5 }).translate(0, 0, bevel), P = g.attributes.position, o = new V(), cr = Math.cos(roll), sr = Math.sin(roll);
  for (let i = 0; i < P.count; i++) { const x = P.getX(i) * cr - P.getY(i) * sr, h = P.getX(i) * sr + P.getY(i) * cr, q = clamp(y + h, 0.05, c.shape.H * 0.98); c.surface(q, phi + x / Math.max(0.3, c.radiusAt(q)), off + P.getZ(i), o); P.setXYZ(i, o.x, o.y, o.z); } g.computeVertexNormals(); return g;
}
/** A soft horn along a way: rad(t) is how thick it is there, flat how thin it is from front to back. The ends are closed. */
export function horn(pts, rad, { nu = 18, nv = 9, flat = 1 } = {}) {
  nu = Math.max(5, Math.round(nu * fine)); nv = Math.max(Math.min(8, nv), Math.round(nv * fine));
  const way = new THREE.CatmullRomCurve3(pts), F = way.computeFrenetFrames(nu), P = new V(), N = new V(), B = new V(); const g = skin((u, v, o) => { const i = Math.round(u * nu), a = -v * TAU, r = i === 0 || i === nu ? 0 : rad(u); way.getPointAt(u, P); N.copy(F.normals[i]); B.copy(F.binormals[i]); o.copy(P).addScaledVector(N, Math.cos(a) * r).addScaledVector(B, Math.sin(a) * r * flat); }, nu, nv, false);
  // both sides of the seam look the same way
  const n = g.attributes.normal; for (let i = 0; i <= nu; i++) { const a = i * (nv + 1), b = a + nv; N.set(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize(); n.setXYZ(a, N.x, N.y, N.z); n.setXYZ(b, N.x, N.y, N.z); }
  g.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from({ length: (nu + 1) * (nv + 1) * 2 }, (_, i) => (i % 2 ? ((i - 1) / 2) % (nv + 1) / nv : Math.floor(i / 2 / (nv + 1)) / nu)), 2)); return g;
}
/** Round at the root and pointed at the tip, like a lock of hair. */
export const lock = (r, tip = 1.4) => (t) => r * Math.min(1, t * 9) ** 0.5 * (1 - t ** tip) ** 0.75;
/** Paints a horn from its root to its tip. */
export function fade(g, a, b, from = 0, to = 1) { const q = tinted(whole(g), '#ffffff'), c = q.attributes.color, u = q.attributes.uv, A = new C(a), B = new C(b), o = new C(); for (let i = 0; i < c.count; i++) { o.copy(A).lerp(B, smooth(u.getX(i), from, to)); c.setXYZ(i, o.r, o.g, o.b); } return q; }
export const put = (g, x, y, z, sx = 1, sy = sx, sz = sx) => g.scale(sx, sy, sz).translate(x, y, z);
export const slab = (s, d, b = 0.02) => new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelOffset: -b, bevelSegments: 4, curveSegments: 10 }).translate(0, 0, -d / 2);
export const deep = (c, k = 0.62) => { const q = new C(c), h = {}; q.getHSL(h); return q.setHSL(h.h, Math.min(1, h.s * 1.08), h.l * k); };
/** The same colour with more light in it, not greyer. */
export const bright = (c, k = 0.16) => { const q = new C(c), h = {}; q.getHSL(h); return q.setHSL(h.h, h.s, Math.min(0.9, h.l + k)); };
export const pale = (c, k = 0.6) => new C(c).lerp(new C(CREAM), k);

/** Every point has a place in a picture, or pieces of different kinds could not be joined. */
export const whole = (g) => (g.attributes.uv ? g : g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)));
/** Puts coloured pieces of one material together into one mesh. */
export class Clay {
  constructor(mat) { this.mat = mat; this.list = []; }
  add(g, color) { this.list.push(whole(g.attributes.color ? g : tinted(g, color))); return this; }
  into(group, shadow = true) {
    if (!this.list.length) return null;
    const m = new THREE.Mesh(joined(this.list), this.mat);
    this.list = [];
    m.castShadow = m.receiveShadow = shadow;
    m.userData.noShadow = !shadow;
    group.add(m);
    return m;
  }
}

