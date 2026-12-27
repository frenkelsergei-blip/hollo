// Home: hollo-engine, characters/hair.ts. Change it there; the app and the games bring it over.
// (c) 2026 The Hollo authors. All rights reserved: see LICENSE-CHARACTERS.md in Hollo.
// @ts-nocheck: plain JS like the rest of the builders
/**
 * Hair. A hairstyle is made of tresses: flat locks with a round back and grooves, that lie on the head one over the other as combed hair does.
 * On cloth and yarn figures the same tresses are strands of wool, on wood and vinyl they are carved, and a mane on a furry one is real fur.
 *
 * Most styles are drawn on a map of the head (HeadMap): its middle is the top of the head, +z points at the face, +x at the figure's left hand,
 * and a step on it is a step on the skin. So one drawing fits every body.
 */
import * as THREE from 'three';
import { ball, blob, bright, deep, fineOf, pale, put, skin, whole } from './forms';
import { noise } from './patterns';
import { tinted } from './trims';

const V = THREE.Vector3, C = THREE.Color, PI = Math.PI, TAU = PI * 2, { clamp, lerp, smoothstep: smooth } = THREE.MathUtils;
const X = new V(1, 0, 0), some = (n, least = 3) => Math.max(least, Math.round(n * (fineOf() < 1 ? 0.6 : 1)));
/** A number between -1 and 1 that always comes back for the same i */
const odd = (i) => noise(i) * 2 - 1;

// ---------- tresses ----------
/** Colours along a tress: at its root, in its middle and at its tip, and where the tip begins */
type Dye = { root: THREE.Color; mid: THREE.Color; tip: THREE.Color; from: number; soft: number };
/** Narrow at the root, widest at `belly`, pointed at the tip */
const leaf = (w, belly = 0.4, root = 0.55, sharp = 1.7) => (u) => w * (u < belly ? lerp(root, 1, Math.sin((u / belly) * PI * 0.5)) : Math.max(0, 1 - ((u - belly) / (1 - belly)) ** sharp) ** 0.85);

/** How the hair of this figure is made: grooves across one tress, how deep they are, how thick it is */
const CUT = { plush: [4, 0.26, 0.42], fur: [5, 0.3, 0.42], sewn: [4, 0.62, 0.5], crochet: [3, 0.62, 0.62], clay: [3, 0.34, 0.5], vinyl: [3, 0.3, 0.46], gummy: [2, 0.24, 0.5], wood: [3, 0.42, 0.44] };

/**
 * One tress. at(u, p, n) gives its middle line and which way is out; wide(u) is half its width.
 * dye: its colours; shade: a lock under others is darker; ribs, deep and thick as in CUT.
 */
function tress(at, wide, dye, { nu = 14, nv = 18, ribs = 4, groove = 0.26, thick = 0.42, shade = 1, twist = 0 } = {}) {
  nu = some(nu, 5); nv = some(nv, 8);
  const top = Math.max(5, Math.round(nv * 0.72)), P = [], N = [], T = new V(), W = new V(), n = new V(), o = new V(), pos = [], col = [], uv = [], idx = [], c = new C();
  for (let i = 0; i <= nu; i++) { const p = new V(), q = new V(0, 1, 0); at(i / nu, p, q); P.push(p); N.push(q); }
  let long = 0;
  for (let i = 0; i <= nu; i++) {
    const u = i / nu, w = i === 0 ? wide(0) * 0.4 : i === nu ? 0 : wide(u);
    if (i) long += P[i].distanceTo(P[i - 1]);
    T.copy(P[Math.min(nu, i + 1)]).sub(P[Math.max(0, i - 1)]).normalize();
    W.crossVectors(T, N[i]).normalize(); n.crossVectors(W, T).normalize();
    if (twist) { const a = twist * (u - 0.3), x = W.clone(); W.multiplyScalar(Math.cos(a)).addScaledVector(n, Math.sin(a)); n.multiplyScalar(Math.cos(a)).addScaledVector(x, -Math.sin(a)); }
    // the root is a deeper shade, as between hairs, and the tip catches the light or has a colour of its own
    c.copy(dye.root).lerp(dye.mid, smooth(u, 0, 0.42)).lerp(dye.tip, smooth(u, dye.from, dye.from + dye.soft));
    for (let j = 0; j <= nv; j++) {
      const over = j <= top, a = over ? (j / top) * PI : PI + ((j - top) / (nv - top)) * PI, across = over ? j / top : 1 - (j - top) / (nv - top), f = (across * ribs) % 1, valley = Math.abs(f - 0.5) * 2, dip = over ? valley ** 2.4 : 0;
      const h = Math.sin(a) * thick * (over ? 1 - groove * dip : 0.5);
      o.copy(P[i]).addScaledVector(W, Math.cos(a) * w).addScaledVector(n, h * w); pos.push(o.x, o.y, o.z);
      const k = shade * (over ? 1 - (0.12 + groove * 0.35) * dip : 0.72) * lerp(0.84, 1, Math.sin(over ? a : 0) ** 0.6);
      col.push(c.r * k, c.g * k, c.b * k); uv.push(across * ribs, long / 0.16);
      if (i && j) { const e = i * (nv + 1) + j, b = e - nv - 1; idx.push(b - 1, e - 1, b, b, e - 1, e); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  const m = g.attributes.normal; // the two edges of the skin meet at one side of the tress: there it looks one way
  for (let i = 0; i <= nu; i++) { const a = i * (nv + 1), b = a + nv; o.set(m.getX(a) + m.getX(b), m.getY(a) + m.getY(b), m.getZ(a) + m.getZ(b)).normalize(); m.setXYZ(a, o.x, o.y, o.z); m.setXYZ(b, o.x, o.y, o.z); }
  return g;
}

/** The map of a head: see the top of this file. A place on it is [x, z] in metres of the body, and off is how far from the skin. */
class HeadMap {
  constructor(c) {
    this.c = c; const { H } = c.shape, list = (this.list = [[0, H]]);
    for (let i = 1, r0 = 0, y0 = H, s = 0; i <= 120; i++) { const y = H * (0.5 + 0.5 * Math.cos((i / 121) * PI)), r = c.radiusAt(y); s += Math.hypot(r - r0, y - y0); list.push([s, y]); r0 = r; y0 = y; }
  }
  y(s) { const l = this.list; let i = 1; while (i < l.length - 1 && l[i][0] < s) i++; const [a, b] = [l[i - 1], l[i]]; return lerp(a[1], b[1], clamp((s - a[0]) / (b[0] - a[0]), 0, 1)); }
  /** How far down from the top a height lies */
  s(y) { const l = this.list; let i = 1; while (i < l.length - 1 && l[i][1] > y) i++; const [a, b] = [l[i - 1], l[i]]; return lerp(a[0], b[0], clamp((a[1] - y) / (a[1] - b[1]), 0, 1)); }
  at(x, z, off, p, n) { const y = this.y(Math.hypot(x, z)), a = Math.atan2(x, z); this.c.surface(y, a, off, p); if (n) this.c.normalAt(y, a, n); return p; }
  /** Where hair ends, going round from the brow (0) to the neck (PI): over the brows in front, down beside the face, and to the neck */
  rim(a, { front = 0.36, side = 0.0, back = -0.2 } = {}) { const f = Math.cos(a), y = f > 0 ? lerp(side, front, smooth(f, 0.12, 0.8)) : lerp(side, back, smooth(-f, 0, 0.8)); return this.s(clamp(this.c.faceY + y, 0.2, this.c.shape.H * 0.93)); }
  polar(s, a) { return [s * Math.sin(a), s * Math.cos(a)]; }
}

/** What a hairstyle is built with: laid() for a tress that lies on the head, free() for one that stands or hangs, cap() for the hair under them. */
class Comb {
  constructor(c, clay, dye, tie) {
    this.c = c; this.k = clay; this.map = new HeadMap(c); this.dye = dye; this.tie = tie; this.H = c.shape.H; const [ribs, groove, thick] = CUT[c.opts.material] || CUT.plush; this.cut = { ribs, groove, thick };
    /** The seed of small differences: no two tresses are the same */
    this.i = 0;
  }
  /** pts: [x, z, off] on the map of the head */
  laid(pts, wide, o = {}) {
    const way = new THREE.CatmullRomCurve3(pts.map(([x, z, off]) => new V(x, off, z))), q = new V(); this.i++;
    this.k.add(tress((u, p, n) => { way.getPoint(u, q); this.map.at(q.x, q.z, q.y, p, n); }, wide, this.paint(o), { ...this.cut, ...o }));
  }
  /** pts: places in the space of the body; side: which way the broad side goes across (a vector) */
  free(pts, wide, side = X, o = {}) {
    const way = new THREE.CatmullRomCurve3(pts.map((p) => (p.isVector3 ? p : new V(...p)))), t = new V(); this.i++;
    this.k.add(tress((u, p, n) => { way.getPoint(u, p); way.getTangent(u, t); n.crossVectors(side, t).normalize(); }, wide, this.paint(o), { ...this.cut, ...o }));
  }
  /** Every tress is a little lighter or deeper than the one beside it */
  paint({ dye = this.dye } = {}) { const k = 1 + 0.07 * odd(this.i * 3 + 1), q = (x) => x.clone().multiplyScalar(k); return { ...dye, root: q(dye.root), mid: q(dye.mid), tip: q(dye.tip), from: dye.from + 0.05 * odd(this.i * 5) }; }
  /** The hair under the tresses. It thins out to nothing at its edge, so that no rim of it shows. hem(a): how far down it goes */
  cap(hem, off = 0.03, shade = 0.86) {
    const n = 64, m = 12, dark = this.dye.root.clone().lerp(this.dye.mid, 0.35).multiplyScalar(shade), g = skin((u, v, o) => { const a = u * TAU, s = hem(a) * (1 - v) + 0.0015; this.map.at(Math.sin(a) * s, Math.cos(a) * s, lerp(-0.012, off, smooth(v, 0, 0.22)), o); }, some(n, 30), some(m, 7));
    const l = g.attributes.position.count; g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(l * 2), 2)); this.k.add(tinted(g, dark));
  }
  /**
   * Rows of tresses that fall from the top of the head to the hem, each row over the one below it.
   * from, to: which part of the way round, as angles; part: where on the map the hair parts; hem(a): where it ends; turn: how much it swirls.
   */
  fall({ from, to, rows = 3, n = 11, wide = 0.15, part = [0, -0.05], hem, turn = 0.12, off = 0.035, tip = 0.05, up = 0.62, nu = 13 }) {
    for (let r = 0; r < rows; r++) {
      const t = rows > 1 ? r / (rows - 1) : 1, m = n - (r > 1 ? 1 : 0);
      for (let i = 0; i < m; i++) {
        const e = this.i, a = lerp(from, to, (i + 0.5 + (r % 2 ? 0.5 : 0) + 0.18 * odd(e)) / m), s1 = hem(a) * (lerp(1, up, t) + 0.05 * odd(e + 7)), s0 = Math.min(s1 * 0.7, lerp(0.52, 0.04, t) * hem(a)), w = turn * (0.6 + 0.4 * odd(e + 3));
        const [x0, z0] = this.map.polar(s0, a - w * 0.6), [x1, z1] = this.map.polar(lerp(s0, s1, 0.5), a - w * 0.2), [x2, z2] = this.map.polar(s1, a + w), k = 1 - s0 / hem(a), o = off + 0.028 * t;
        this.laid([[x0 + part[0] * k, z0 + part[1] * k, o * 0.7], [x1 + part[0] * 0.3 * k, z1 + part[1] * 0.3 * k, o + 0.03], [x2, z2, tip + 0.02 * odd(e + 11)]], leaf(wide * (0.85 + 0.25 * noise(e + 5)), 0.5, 0.6), { nu, shade: lerp(0.86, 1, t) });
      }
    }
  }
  /** Combs the hair of one side to a place where it is tied. starts: where the tresses come from, on the map */
  gather(starts, [tx, tz], { wide = 0.12, bow = 0.06, off = 0.05 } = {}) {
    starts.forEach(([x, z], i) => { const mx = (x + tx) / 2, mz = (z + tz) / 2, d = Math.hypot(tx - x, tz - z) || 1, b = bow * (i % 2 ? 1 : 0.6), px = (-(tz - z) / d) * b, pz = ((tx - x) / d) * b; this.laid([[x, z, 0.018], [mx + px, mz + pz, off + 0.02 * noise(i)], [tx, tz, off]], (u) => wide * lerp(1, 0.5, smooth(u, 0.3, 1)) * Math.min(1, 0.35 + u * 5) * (u > 0.94 ? 0.8 : 1), { nu: 12, dye: { ...this.dye, tip: this.dye.mid } }); });
  }
  /** A soft band of cloth round a tail of hair: p its place, up along the hair, r how wide */
  scrunchie(p, up, r = 0.085) {
    const q = new THREE.Quaternion().setFromUnitVectors(new V(0, 0, 1), up.clone().normalize()), g = skin((u, v, o) => { const a = u * TAU, t = -v * TAU, f = r * 0.42 * (1 + 0.2 * Math.sin(a * 9) * (0.6 + 0.4 * Math.cos(t))); o.set(Math.cos(a) * (r + Math.cos(t) * f), Math.sin(a) * (r + Math.cos(t) * f), Math.sin(t) * f * 1.15).applyQuaternion(q).add(p); }, some(54, 27), some(10, 6));
    this.k.add(whole(tinted(g, this.tie)));
  }
}

// ---------- hairstyles ----------
/** hidden: a hat covers the top, and only what hangs below it is built */
const HAIR = {
  /** A cowlick: one lock that curls over, and smaller ones that go with it */
  tuft(b) {
    const { H } = b, y = H - 0.04, Zs = new V(0.15, 0, 1).normalize(), dye = { ...b.dye, root: b.dye.mid.clone().multiplyScalar(0.84) }, l = (x, z, w, pts, side = Zs, o = {}) => b.free([[x, y - 0.03, z], ...pts.map(([a, h, d]) => [a, y + h, d])], leaf(w, 0.38, 0.66, 1.9), side, { nu: 20, thick: 0.72, dye, ...o });
    l(0, -0.09, 0.09, [[0.0, 0.14, -0.15], [0.03, 0.22, -0.28], [0.06, 0.16, -0.4]], X, { shade: 0.92 });
    l(-0.03, -0.03, 0.085, [[-0.12, 0.12, -0.03], [-0.24, 0.17, -0.02], [-0.34, 0.09, 0.01]], Zs, { shade: 0.95 }); l(0.04, -0.03, 0.1, [[0.11, 0.17, -0.03], [0.25, 0.25, -0.03], [0.37, 0.17, 0.0]], Zs, { shade: 0.95 });
    l(0, 0.01, 0.12, [[-0.05, 0.2, 0.01], [0.0, 0.37, 0.02], [0.14, 0.43, 0.04], [0.24, 0.33, 0.07]]); l(0, 0.06, 0.075, [[0.02, 0.09, 0.11], [0.07, 0.11, 0.19], [0.12, 0.03, 0.25]], X);
  },
  /** A side parting: the front is swept over the brow in one long wave */
  swoop(b) {
    const m = b.map, hem = (a) => m.rim(a), f = m.rim(0); b.cap((a) => hem(a) * 0.9); b.fall({ from: 0.95, to: TAU - 0.95, n: 13, hem, wide: 0.15 });
    const px = 0.3 * f, pz = 0.42 * f;
    for (let i = 0; i < 4; i++) { const a = 0.55 + i * 0.27, s = m.rim(a) * (1.03 - 0.03 * i); b.laid([[px - 0.02, pz - 0.1 * i, 0.03], [px + 0.13 + 0.03 * i, pz + 0.06 - 0.05 * i, 0.1], [...m.polar(s, a), 0.045]], leaf(0.125, 0.45, 0.6)); }
    for (let i = 0; i < 8; i++) { const t = i / 7, a = lerp(0.28, -1.45, t ** 0.9), s = m.rim(a) * lerp(1.03, 1.04, t), [x, z] = m.polar(s, a); b.laid([[px + 0.02, pz - 0.36 * t * f, 0.035], [lerp(px, x, 0.34), lerp(pz, z, 0.42) + 0.05 * (1 - t), 0.1 + 0.03 * Math.sin(PI * t)], [lerp(px, x, 0.74) + 0.03, lerp(pz, z, 0.84) + 0.035 * (1 - t), 0.095], [x - 0.05 * (1 - t), z, 0.03]], leaf(lerp(0.12, 0.15, Math.sin(PI * t)), 0.5, 0.45, 1.5), { nu: 17 }); }
  },
  /** Spikes that shoot up from the brow and the top, over hair that lies down behind them */
  spikes(b) {
    const m = b.map, hem = (a) => m.rim(a, { front: 0.4 }), p = new V(), n = new V(), d = new V(), cone = (w) => leaf(w, 0.2, 0.86, 1.2); b.cap((a) => hem(a) * 0.98, 0.05);
    for (const [n1, s0, s1, lift, w, shade] of [[14, 0.5, 1.12, 0.075, 0.15, 0.86], [13, 0.28, 0.93, 0.16, 0.16, 0.93], [11, 0.12, 0.7, 0.22, 0.16, 0.97]]) for (let i = 0; i < n1; i++) {
      const a = lerp(0.92, TAU - 0.92, (i + 0.5 + 0.16 * odd(b.i)) / n1), h = hem(a), k = 1 + 0.08 * odd(b.i + 4); b.laid([[...m.polar(s0 * h, a), 0.02], [...m.polar(lerp(s0, s1, 0.5) * h, a), 0.1], [...m.polar(s1 * h * k, a + 0.06 * odd(b.i + 6)), lift]], cone(w), { nu: 12, thick: 0.62, shade });
    }
    const up = (a, s, long, w, lean, o) => { const q = m.polar(s * hem(a), a), e = b.i; m.at(q[0], q[1], -0.05, p, n); d.copy(n).multiplyScalar(lean).add(new V(0.1 * odd(e), 1, -0.18)).normalize(); const l = long * (1 + 0.12 * odd(e + 2)), at = (k, x, z) => p.clone().addScaledVector(d, l * k).add(new V(x, 0, z)); b.free([p.clone(), at(0.4, 0.02 * Math.sin(a), 0.02), at(1, 0.05 * odd(e + 5), -0.05)], cone(w), new V(Math.cos(a), 0, -Math.sin(a)), { nu: 11, thick: 0.75, ...o }); };
    for (let i = 0; i < 9; i++) up(((i + 0.5) / 9) * TAU, 0.42, 0.42, 0.155, 0.75, { shade: 0.95 });
    for (let i = 0; i < 6; i++) up((i / 6) * TAU + 0.2, 0.2, 0.52, 0.15, 0.4); up(0, 0.02, 0.58, 0.14, 0.1);
    for (let i = 0; i < 6; i++) { const a = lerp(-0.95, 0.95, i / 5), h = hem(a); b.laid([[...m.polar(h * 0.42, a * 0.85), 0.05], [...m.polar(h * 0.8, a * 0.95), 0.135], [...m.polar(h * (i % 2 ? 1.16 : 1.05), a * 1.08 + 0.07), 0.035]], leaf(0.15, 0.3, 0.9, 1.25), { nu: 12, thick: 0.6 }); }
  },
  /** Thick curls that wind up into themselves, close together like a cloud */
  curls(b) {
    const m = b.map, hem = (a) => m.rim(a, { front: 0.4, side: 0.02, back: -0.2 }), list = [], p = new V(), q = new V(), side = new V(), up = new V(); b.cap((a) => hem(a) * 0.97, 0.08, 1);
    // evenly on the skin, whatever the shape of the head is
    const rows = 10, last = hem(PI), gap = 0.2; for (let r = 0; r < rows; r++) { const s = last * (r + 0.25) / (rows - 0.7), n = r ? Math.max(3, Math.round((TAU * b.c.radiusAt(m.y(s))) / gap)) : 1; for (let i = 0; i < n; i++) { const a = ((i + (r % 2) * 0.5) / n) * TAU + 0.1 * odd(r * 31 + i); if (s < hem(a) - 0.1) list.push([s, a]); } }
    for (let a = 0, i = 0; a < TAU - 0.12; i++) { list.push([hem(a) - 0.01 + 0.03 * odd(i + 90), a]); a += gap / Math.max(0.3, b.c.radiusAt(m.y(hem(a)))); } // and a row along the brow and the neck
    list.forEach(([s, a], i) => {
      const r = 0.128 + 0.034 * noise(i), way = i % 2 ? 1 : -1, turn = noise(i + 30) * TAU, high = 0.05 + 0.05 * noise(i + 50); m.at(Math.sin(a) * s, Math.cos(a) * s, high, p, q); side.crossVectors(Math.abs(q.y) > 0.9 ? new V(0, 0, 1) : new V(0, 1, 0), q).normalize(); up.crossVectors(q, side);
      const pt = (t) => { const w = turn + way * t * TAU * 1.4, d = r * lerp(0.7, 0.08, t); return p.clone().addScaledVector(side, Math.cos(w) * d).addScaledVector(up, Math.sin(w) * d).addScaledVector(q, 0.12 * t ** 0.8 - 0.02); }, n = q.clone(), v = new V(); b.i++;
      b.k.add(tress((u, pp, nn) => { pp.copy(pt(u)); nn.copy(n).addScaledVector(v.copy(pp).sub(p), 2.2).normalize(); }, (u) => r * 0.6 * Math.min(1, 0.55 + u * 4) * (1 - 0.35 * u) * (u > 0.96 ? 0.85 : 1), b.paint({ dye: { ...b.dye, root: b.dye.mid.clone().lerp(b.dye.root, 0.45), from: 0.5, soft: 0.45 } }), { ...b.cut, nu: 19, nv: 11, thick: 1, ribs: Math.min(3, b.cut.ribs) }));
    });
  },
  /** A crest from the brow to the neck, of two rows that close like a zip */
  mohawk(b) {
    const m = b.map, f = m.rim(0) * 0.94, e = m.rim(PI) * 0.92, n = 13, p = new V(), q = new V(), w = new V();
    const g = skin((u, v, o) => { const a = u * TAU, z = Math.cos(a) * (Math.cos(a) > 0 ? f : e) * 1.02 * (1 - v), x = Math.sin(a) * 0.12 * (1 - v); m.at(x, z, lerp(-0.012, 0.02, smooth(v, 0, 0.4)), o); }, some(44, 28), 5); b.k.add(tinted(whole(g), b.dye.root.clone().multiplyScalar(0.92)));
    for (let i = 0; i < n; i++) for (const s of [-1, 0, 1]) {
      const t = (i + (s ? 0.5 : 0)) / (n - 0.5), z = lerp(f, -e, t), tall = (0.2 + 0.24 * Math.sin(PI * clamp(t * 0.86 + 0.12, 0, 1)) ** 0.8) * (s ? 0.8 : 1); m.at(s * 0.045, z, -0.02, p, q); m.at(0, z - 0.1, 0, w); w.sub(m.at(0, z, 0, new V())).normalize(); // w: back along the head
      const at = (k, back, x) => p.clone().addScaledVector(q, tall * k).addScaledVector(w, tall * back).add(new V(s * x, 0, 0));
      b.free([at(0, 0, 0), at(0.42, 0.02, 0.035), at(0.78, 0.17, 0.03), at(1.02, 0.44, -0.01)], leaf(0.115, 0.32, 0.8, 1.5), w.clone(), { nu: 11, nv: 14, thick: 0.4, shade: s ? 0.9 : 1 });
    }
  },
  /** Parted in the middle, and rolled up into two buns */
  buns(b) {
    const m = b.map, hem = (a) => m.rim(a); b.cap((a) => hem(a) * 0.97, 0.03);
    for (const s of [-1, 1]) {
      const a = s * 1.32, r = Math.min(0.6, hem(a) * 0.52), t = m.polar(r, a), p = m.at(t[0], t[1], 0.02, new V(), new V()), n = m.at(t[0], t[1], 1, new V()).sub(m.at(t[0], t[1], 0, new V())).normalize(); n.y += 0.35; n.normalize();
      b.gather(halfRound(b, s, hem), [t[0] * 0.98, t[1]], { wide: 0.115 });
      const R = 0.165, q = new THREE.Quaternion().setFromUnitVectors(new V(0, 1, 0), n), o = p.clone().addScaledVector(n, R * 0.78); b.scrunchie(p.clone().addScaledVector(n, 0.045), n, 0.105);
      b.k.add(whole(tinted(ball(R * 0.86, 18).translate(o.x, o.y, o.z), b.dye.root)));
      for (const turn of [0, PI]) { const at = (u) => { const th = lerp(2.35, 0.12, u), w = turn + s * u * TAU * 1.35; return new V(Math.cos(w) * Math.sin(th), Math.cos(th), Math.sin(w) * Math.sin(th)); }; b.i++; b.k.add(tress((u, pp, nn) => { nn.copy(at(u)).applyQuaternion(q); pp.copy(nn).multiplyScalar(R * lerp(0.9, 1.0, u)).add(o); }, (u) => 0.088 * Math.min(1, 0.4 + u * 4) * lerp(1, 0.4, smooth(u, 0.6, 1)), b.paint(), { ...b.cut, nu: 34, nv: 16 })); }
    }
    curtain(b, 0.4);
  },
  /** Parted in the middle, with a bunch at each side */
  pigtails(b, hidden) {
    const m = b.map, hem = (a) => m.rim(a); if (!hidden) b.cap((a) => hem(a) * 0.97, 0.03);
    for (const s of [-1, 1]) {
      const a = s * 1.72, t = m.polar(hem(a) * 0.86, a), n = new V(), p = m.at(t[0], t[1], hidden ? 0.09 : 0.075, new V(), n); if (!hidden) b.gather(halfRound(b, s, hem), t, { wide: 0.125 });
      const out = n.clone().setY(0.25).normalize(), at = (x, y, z) => p.clone().addScaledVector(out, x).add(new V(0, y, z)); b.scrunchie(p.clone().addScaledVector(out, 0.03), out, 0.07);
      for (let i = 0; i < 8; i++) { const w = (i / 8) * TAU, x = Math.cos(w) * 0.075, z = Math.sin(w) * 0.085, l = 1 + 0.12 * odd(i + 2); b.free([at(0, 0, 0), at(0.14, 0.05 + x * 0.7, z * 0.9), at(0.235 + x * 0.6, -0.12 * l, z * 1.35), at(0.2 + x, -0.33 * l, z * 1.25), at(0.27 + x * 1.2, -0.5 * l, z * 0.8)], leaf(0.092, 0.42, 0.42, 2.1), new V(-Math.sin(w) * out.x, 0.1, Math.cos(w) + 0.01).normalize(), { nu: 17, thick: 0.6 }); }
    }
    if (!hidden) curtain(b, 0.5);
  },
  /** Two plaits, with a bow of wool at the end of each */
  braids(b, hidden) {
    const m = b.map, hem = (a) => m.rim(a); if (!hidden) b.cap((a) => hem(a) * 0.97, 0.03);
    for (const s of [-1, 1]) {
      const a = s * 1.5, t = m.polar(hem(a) * 0.92, a), p = m.at(t[0], t[1], hidden ? 0.09 : 0.07, new V()); if (!hidden) b.gather(halfRound(b, s, hem), t, { wide: 0.125 });
      const y0 = p.y, y1 = Math.max(0.26 * b.H, y0 - 0.62), way = new THREE.CatmullRomCurve3([0, 0.3, 0.65, 1].map((k) => { const y = lerp(y0, y1, k); return b.c.surface(y, s * lerp(1.5, 1.12, k), 0.085 + 0.035 * Math.sin(PI * k), new V()); })), T = new V(), N = new V(), W = new V(), n = 3.1;
      for (let j = 0; j < 3; j++) { b.i++; b.k.add(tress((u, pp, nn) => { way.getPoint(u, pp); way.getTangent(u, T); N.copy(pp).setY(0).normalize(); W.crossVectors(T, N).normalize(); const w = u * TAU * n + (j / 3) * TAU, k = 1 - 0.22 * u; nn.copy(N); pp.addScaledVector(W, Math.sin(w) * 0.062 * k).addScaledVector(N, Math.sin(2 * w) * 0.032 * k); }, (u) => 0.068 * (1 - 0.22 * u) * Math.min(1, 0.6 + u * 8), b.paint({ dye: { ...b.dye, tip: b.dye.mid } }), { ...b.cut, nu: 52, nv: 12, thick: 0.75, ribs: Math.min(3, b.cut.ribs) })); }
      const end = way.getPoint(1), down = way.getTangent(1); b.scrunchie(end, down, 0.045);
      for (let i = 0; i < 5; i++) { const w = (i / 5) * TAU; b.free([end, end.clone().add(new V(Math.cos(w) * 0.04, -0.07, Math.sin(w) * 0.04)), end.clone().add(new V(Math.cos(w) * 0.05, -0.17, Math.sin(w) * 0.05))], leaf(0.045, 0.4, 0.5), new V(-Math.sin(w), 0, Math.cos(w)), { nu: 8, nv: 10, thick: 0.7 }); }
      for (const d of [-1, 1]) b.k.add(whole(tinted(blob(3).scale(0.066, 0.045, 0.03).rotateZ(d * 0.5).translate(d * 0.06, 0.012, 0).applyMatrix4(new THREE.Matrix4().makeRotationY(s * 1.12).setPosition(end.clone().add(new V(Math.sin(s * 1.12) * 0.05, 0.0, Math.cos(1.12) * 0.05)))), b.tie)));
    }
    if (!hidden) curtain(b, 0.6);
  },
  /** Combed back and tied high, with a tail that swings over */
  ponytail(b, hidden) {
    const m = b.map, hem = (a) => m.rim(a, { front: 0.4 }), tie = [0, -0.36]; if (hidden) return; b.cap((a) => hem(a) * 0.97, 0.03);
    b.gather(Array.from({ length: 22 }, (_, i) => m.polar(hem((i / 22) * TAU + 0.14) * 0.99, (i / 22) * TAU + 0.14)), tie, { wide: 0.125, bow: 0.03, off: 0.06 });
    const n = new V(), p = m.at(...tie, 0.09, new V(), n), at = (x, y, z) => p.clone().add(new V(x, y, z)); b.scrunchie(p.clone().addScaledVector(n, 0.02), n, 0.09);
    for (let i = 0; i < 11; i++) { const w = (i / 11) * TAU, x = Math.cos(w), q = Math.sin(w), l = 1 + 0.1 * odd(i); b.free([at(0, 0, 0), at(x * 0.06, 0.17 + q * 0.05, -0.1 + q * 0.03), at(x * 0.12, 0.19 + q * 0.09, -0.33), at(x * 0.15, -0.06 + q * 0.03, -0.52 - q * 0.1), at(x * 0.11 + 0.03, -0.4 * l, -0.47 - q * 0.08), at(x * 0.05 + 0.05, -0.62 * l, -0.56 - q * 0.05)], leaf(0.105, 0.45, 0.45, 2.2), new V(Math.max(0.25, Math.abs(q)), 0, -x * 0.7).normalize(), { nu: 20, thick: 0.55 }); }
    for (const s of [-1, 1]) { const a = s * 0.95, h = m.rim(a, { front: 0.4 }); b.laid([[...m.polar(h * 0.86, a * 0.92), 0.05], [...m.polar(h * 1.08, a), 0.075], [...m.polar(h * 1.3, a * 1.12), 0.03]], leaf(0.055, 0.4, 0.5), { nu: 10, nv: 12 }); }
    for (let i = 0; i < 4; i++) { const a = lerp(0.3, -0.75, i / 3), h = hem(a); b.laid([[0.2, h * 0.52, 0.06], [lerp(0.2, Math.sin(a) * h, 0.5), h * 0.86, 0.12], [...m.polar(h * 1.12, a), 0.035]], leaf(0.095, 0.48, 0.5), { nu: 13 }); }
  },
  /** Long waves over the shoulders and down the back */
  long(b, hidden) {
    const m = b.map, { H } = b, hem = (a) => m.rim(a), low = (a) => m.s(lerp(0.16, 0.4, smooth(Math.abs(Math.abs(a) - PI), 0.8, 1.7)) * H), px = 0.1; if (!hidden) b.cap((a) => hem(a) * 0.97, 0.03);
    for (let r = 0; r < 2; r++) for (let i = 0; i < 17 - r * 2; i++) {
      const n = 17 - r * 2, t = (i + 0.5) / n, a = lerp(0.98 + 0.12 * r, TAU - 0.98 - 0.12 * r, t), side = Math.sin(a), s0 = hidden ? hem(a) * 0.74 : 0, s1 = low(a) * lerp(1, 0.9, r) + 0.05 * odd(b.i), z0 = lerp(0.52, -0.62, Math.abs(a - PI) < PI / 2 ? 0.45 + 0.5 * Math.cos(a - PI) : 0.45 - 0.45 * Math.abs(Math.cos(a))) * hem(0), o = 0.05 + 0.035 * r + (hidden ? 0.03 : 0), wave = (k) => 0.06 * Math.sin(k * 8 + b.i * 0.35) * k;
      const pts = Array.from({ length: 7 }, (_, j) => { const k = j / 6, [x, z] = m.polar(lerp(s0, s1, k), a + wave(k) * 1.6), q = hidden ? 0 : (1 - smooth(k, 0, 0.42)); return [x + (px + 0.02 * Math.sign(side)) * q, z + z0 * q, lerp(0.03, o, smooth(k, 0, 0.3)) + 0.045 * smooth(k, 0.45, 0.8) + 0.02 * Math.sin(k * 9 + i) * k - 0.02 * smooth(k, 0.92, 1)]; });
      b.laid(pts, leaf(0.15, 0.55, 0.5, 2.4), { nu: 24, shade: r ? 1 : 0.86 });
    }
    if (hidden) return;
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { const h = hem(0), a = s * (0.5 + 0.24 * i), e = hem(a) * (1.02 + 0.16 * i); b.laid([[px + s * 0.02, h * (0.62 - 0.12 * i), 0.045], [px * 0.6 + s * (0.13 + 0.07 * i), h * (0.86 - 0.1 * i), 0.115], [...m.polar(lerp(h, e, 0.75), a * 0.94), 0.09], [...m.polar(e * 1.06, a * 1.1), 0.035]], leaf(0.115, 0.5, 0.5), { nu: 16 }); }
  },
  /** Tongues of fire: rings of them, each taller and hotter than the one outside it */
  flame(b) {
    const m = b.map, hem = (a) => m.rim(a, { front: 0.42, side: 0.24, back: 0.2 }), hot = (r) => ({ root: b.dye.root.clone().lerp(b.dye.tip, r * 0.5), mid: b.dye.mid.clone().lerp(b.dye.tip, 0.22 + r * 0.55), tip: b.dye.tip.clone().lerp(new C('#fff6c8'), 0.25 + 0.3 * r), from: 0.36 - 0.12 * r, soft: 0.55 }), o = { ribs: 1, groove: 0, nv: 16, nu: 18 }, fat = (w) => (u) => w * Math.min(1, 0.16 + u * 2.4) ** 0.8 * Math.max(0, 1 - u ** 1.7) ** 0.95;
    b.cap((a) => hem(a) * (0.93 + 0.04 * Math.cos(a * 9)), 0.045, 1.12);
    /** a, s: where it grows; lean: how far out it goes before it turns in */
    const lick = (a, s, tall, w, r, lean) => { const h = hem(a), [x, z] = m.polar(s * h, a), n = new V(), p = m.at(x, z, -0.09, new V(), n), way = b.i % 2 ? 1 : -1, out = new V(Math.sin(a), 0, Math.cos(a)), side = new V(Math.cos(a), 0, -Math.sin(a)), at = (up, e, q) => p.clone().addScaledVector(out, e).addScaledVector(side, q * way).add(new V(0, tall * up, -0.04 * up)); b.free([p, at(0.26, lean, 0.03), at(0.62, lean * 0.7, -0.055), at(1, -lean * 0.5, 0.06)], fat(w), side, { ...o, thick: 0.6, dye: hot(r) }); };
    for (let i = 0; i < 11; i++) lick(((i + 0.5) / 11) * TAU, 0.84, 0.32 + 0.1 * noise(i), 0.15, 0, 0.09);
    for (let i = 0; i < 8; i++) lick((i / 8) * TAU + 0.2, 0.54, 0.46 + 0.14 * noise(i + 4), 0.165, 0.45, 0.06);
    for (let i = 0; i < 5; i++) lick((i / 5) * TAU + 0.5, 0.26, 0.6 + 0.12 * noise(i + 8), 0.165, 0.8, 0.03);
    b.free([[0, b.H - 0.08, 0], [0.07, b.H + 0.22, 0.01], [-0.06, b.H + 0.48, -0.03], [0.07, b.H + 0.76, -0.1]], fat(0.17), X, { ...o, thick: 0.75, dye: hot(1) });
    for (const a of [-0.72, -0.26, 0.2, 0.66]) { const h = hem(a); b.laid([[...m.polar(h * 0.5, a), 0.06], [...m.polar(h * 0.84, a * 1.05), 0.085], [...m.polar(h * (Math.abs(a) < 0.3 ? 1.12 : 1.04), a * 1.16), 0.02]], leaf(0.13, 0.4, 0.8), { ...o, thick: 0.5, dye: { ...hot(0), tip: b.dye.mid.clone().lerp(b.dye.tip, 0.35) } }); }
  },
  /** A lion's mane: it grows out of the edge of the face, all round it, and lies back over the shoulders */
  mane(b, hidden) {
    const ring = around(b.c), dark = { ...b.dye, root: b.dye.root.clone().multiplyScalar(0.7), mid: b.dye.mid.clone().multiplyScalar(0.72), tip: b.dye.mid.clone().multiplyScalar(0.95) }, gold = { ...b.dye, root: b.dye.mid.clone().multiplyScalar(0.9), mid: b.dye.mid.clone().lerp(b.dye.tip, 0.7), tip: b.dye.tip.clone().lerp(new C('#ffd58a'), 0.35) };
    [[27, 0.5, 1.28, 0.05, 0.14, dark], [29, 0.3, 0.98, 0.09, 0.13, dark], [30, 0.12, 0.7, 0.1, 0.12, b.dye], [34, 0, 0.42, 0.045, 0.085, gold]].forEach(([n, t0, t1, lift, w, dye], row) => {
      for (let i = 0; i < n; i++) {
        const a = ((i + (row % 2) * 0.5 + 0.22 * odd(b.i)) / n) * TAU, chin = smooth(-Math.cos(a), 0.2, 0.9), l = (1 + 0.14 * odd(b.i + 3)) * lerp(1, 0.4, chin); if (hidden && Math.cos(a) > 0) { b.i++; continue; }
        const way = new THREE.CatmullRomCurve3([[0, -0.015], [0.3, lift], [0.66, lift + 0.05], [1, row === 3 ? 0.14 : 0.035 + 0.02 * row]].map(([k, off]) => new V(a + (0.05 * Math.sin(k * 4.5 + i * 1.7) + 0.05 * odd(b.i + 8)) * k, off, ring.edge(a) + t0 * lerp(1, 0.5, chin) + (t1 - t0) * l * k))), q = new V(); b.i++;
        b.k.add(tress((u, p, nn) => { way.getPoint(u, q); ring.at(q.x, q.z, q.y, p, nn); overCloth(b.c, p); }, leaf(w, 0.42, 0.6, 1.6), b.paint({ dye }), { ...b.cut, nu: 13, nv: 16, thick: b.cut.thick * 1.15 }));
      }
    });
    if (!hidden) { const m = b.map, h = m.s(b.c.faceY + 0.44); for (const [a, w, l] of [[-0.3, 0.075, 0.13], [0.27, 0.075, 0.11], [-0.1, 0.085, 0.2], [0.09, 0.08, 0.23]]) b.laid([[a * 0.4, h * 0.5, 0.12], [a * 0.8, h * 0.85, 0.19], [a * 1.1, h + l, 0.05]], leaf(w, 0.42, 0.6), { dye: gold, nu: 12 }); }
  },
  /** Quills of a hedgehog: close together from the brow to the tail, light in the middle and dark at the tips */
  quills(b) {
    const m = b.map, { c, H } = b, hem = (a) => { const f = Math.cos(a), y = f > 0 ? lerp(c.faceY - 0.1, c.faceY + 0.38, smooth(f, 0.05, 0.75)) : lerp(c.faceY - 0.1, 0.2 * H, smooth(-f, 0, 0.55)); return m.s(Math.min(y, H * 0.94)); };
    b.cap((a) => hem(a) * (0.99 + 0.012 * Math.sin(a * 23)), 0.03, 0.75);
    const pos = [], col = [], idx = [], p = new V(), n = new V(), d = new V(), e = new V(), w = new V(), x = new V(), q = new C(), ends = new C(b.dye.tip), all = some(430, 260), far = m.s(0.19 * H), around1 = fineOf() < 1 ? 4 : 5, rings = [[0, 1, b.dye.root], [0.42, 0.9, b.dye.mid], [0.72, 0.52, ends], [0.9, 0.2, b.dye.root]];
    // evenly on the skin: as many at each height as there is room for
    const rows = []; let sum = 0; for (let i = 0; i < 80; i++) { const s = ((i + 0.5) / 80) * far, r = c.radiusAt(m.y(s)); sum += r; rows.push([s, sum]); }
    for (let i = 0; i < all; i++) {
      const t = ((i + 0.5) / all) * sum, s = rows.find((o) => o[1] >= t)[0], a = i * 2.39996, h = hem(a); if (s > h * 0.985) continue;
      const edge = clamp((h - s) / 0.3, 0, 1), long = lerp(0.12, 0.29, edge) * (0.86 + 0.28 * noise(i)); m.at(Math.sin(a) * s, Math.cos(a) * s, 0.0, p, n);
      m.at(Math.sin(a) * (s + 0.05), Math.cos(a) * (s + 0.05), 0, e); d.copy(e).sub(p).normalize(); d.z -= 0.55 * Math.max(0, Math.cos(a)); // they lie back, away from the face
      d.multiplyScalar(0.62).addScaledVector(n, 0.86).add(e.set(odd(i + 1), odd(i + 2), odd(i + 3)).multiplyScalar(0.13)).normalize(); w.crossVectors(d, X).normalize(); x.crossVectors(w, d);
      const o = pos.length / 3, r = 0.03 * (0.85 + 0.3 * noise(i + 60)); for (const [k, k2, tint] of rings) for (let j = 0; j < around1; j++) { const v = (j / around1) * TAU; e.copy(p).addScaledVector(d, long * k - 0.01).addScaledVector(w, Math.cos(v) * r * k2).addScaledVector(x, Math.sin(v) * r * k2); pos.push(e.x, e.y, e.z); q.copy(tint).multiplyScalar(0.92 + 0.16 * noise(i + 9)); col.push(q.r, q.g, q.b); }
      e.copy(p).addScaledVector(d, long); pos.push(e.x, e.y, e.z); col.push(q.r, q.g, q.b); const last = o + rings.length * around1; for (let k = 0; k < rings.length; k++) for (let j = 0; j < around1; j++) { const A = o + k * around1 + j, B = o + k * around1 + ((j + 1) % around1); if (k === rings.length - 1) idx.push(A, last, B); else idx.push(A, A + around1, B, B, A + around1, B + around1); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals(); b.k.add(whole(g));
  },
  /** Long feathers over the brows, swept back past the sides of the head, and short ones on top */
  plumes(b, hidden) {
    const { c, H } = b, y = c.faceY; for (const s of [-1, 1]) for (let i = 0; i < 6; i++) {
      const t = i / 5, y0 = y + 0.27 + 0.05 * t, a = s * (0.2 + 0.16 * i), up = lerp(0.1, 0.34, 1 - t), l = lerp(0.62, 0.4, t) * (1 + 0.06 * odd(i)), at = (yy, aa, off) => c.surface(Math.min(yy, H * 0.97), aa, off, new V());
      b.free([at(y0, a, 0.0), at(y0 + up * 0.42, a + s * l * 0.42, 0.075), at(y0 + up * 0.6, a + s * l * 0.95, 0.13), at(y0 + up * 0.36, a + s * l * 1.45, 0.21), at(y0 - 0.06 - 0.1 * t, a + s * l * 1.8, 0.25)], leaf(0.052, 0.45, 0.6, 1.8), new V(0.1 * s, 1, 0.15).normalize(), { nu: 18, nv: 12, thick: 0.45 });
    }
    if (hidden) return; const cape = { ...b.dye, root: deep(c.opts.color, 0.62), mid: new C(c.opts.color).multiplyScalar(0.8), tip: bright(c.opts.color, 0.08) };
    for (let i = 0; i < 9; i++) { const w = i * 2.4, r = 0.03 + 0.085 * Math.sqrt(i / 9), x = Math.cos(w) * r, z = Math.sin(w) * r; b.free([[x, H - 0.05, z], [x * 1.7, H + 0.1, z * 1.5 - 0.03], [x * 2.9, H + 0.2 - 0.3 * r, z * 1.9 - 0.12]], leaf(0.042, 0.4, 0.7), new V(1, 0, 0.1).normalize(), { nu: 9, nv: 10, dye: cape, thick: 0.6 }); }
  },
};
/** Where the hair of one half of the head comes from when it is parted in the middle: the parting, the brow and the neck */
function halfRound(b, s, hem) {
  const f = hem(0), e = hem(PI), l = []; for (let i = 0; i < 8; i++) l.push([s * 0.012, lerp(f * 0.86, -e * 0.93, i / 7)]);
  for (const a of [0.35, 0.62, 0.9, 1.18]) l.push(b.map.polar(hem(a) * 0.99, s * a)); for (const a of [2.95, 2.68, 2.4, 2.12]) l.push(b.map.polar(hem(a) * 0.99, s * a)); return l;
}
/** Two or three locks at each side of a parting, that fall beside the brow */
function curtain(b, wide = 0.5) {
  const m = b.map, f = m.rim(0); for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { const a = s * (0.3 + 0.26 * i), e = m.rim(a) * (1.0 + 0.055 * i * wide); b.laid([[s * 0.015, f * (0.74 - 0.12 * i), 0.055], [s * (0.09 + 0.075 * i), f * (0.93 - 0.08 * i), 0.115], [...m.polar(e * 1.02, a * 1.15), 0.035]], leaf(0.092, 0.48, 0.5), { nu: 13 }); }
}
/** Places round the face: the angle round it (0 is up), and how far from its middle, as an angle at the heart of the body */
function around(c) {
  const { H } = c.shape, o = new V(0, H * 0.5, 0), f = new V(0, c.faceY - 0.03, c.radiusAt(c.faceY)).sub(o).normalize(), up = new V(0, 1, 0).addScaledVector(f, -f.y).normalize(), side = new V().crossVectors(up, f), d = new V();
  return {
    /** The face is a little wider than it is high */
    edge: (a) => 0.62 + 0.1 * Math.abs(Math.sin(a)) - 0.03 * Math.max(0, -Math.cos(a)),
    at(a, t, off, p, n) { d.copy(f).multiplyScalar(Math.cos(t)).addScaledVector(up, Math.cos(a) * Math.sin(t)).addScaledVector(side, Math.sin(a) * Math.sin(t)); let lo = 0.1, hi = 2.2; for (let i = 0; i < 18; i++) { const k = (lo + hi) / 2, y = o.y + d.y * k, inside = y > 0.005 && y < H * 0.9995 && Math.hypot(d.x, d.z) * k < c.radiusAt(y); if (inside) lo = k; else hi = k; } const y = clamp(o.y + d.y * lo, 0.01, H * 0.9995), phi = Math.atan2(d.x, d.z); c.surface(y, phi, off, p); if (n) c.normalAt(y, phi, n); return p; },
  };
}

/** Out of the body by as much as a shirt stands off it there, so that a mane lies on the cloth */
const overCloth = (c, p) => { if (!c.clothOver) return; const phi = Math.atan2(p.x, p.z), s = 1 + (c.clothOver(p.y, phi) * lerp(0.25, 1, Math.max(0, Math.cos(phi)))) / Math.max(0.1, Math.hypot(p.x, p.z)); p.x *= s; p.z *= s; };
/** A mane goes round under the chin, so the neck of whatever is worn lies below its fur there. y: where that neck would be in front. Returns how much lower it hangs at the angle phi. */
export function underMane(c, y, low) {
  if (c.opts.hair !== 'mane' || c.opts.head === 'keeper-mask' || c.kind) return () => 0;
  const d = clamp(y - around(c).at(PI, 0.78, 0, new V()).y, 0, Math.max(0, y - low - 0.12)); return (phi) => d * Math.max(0, Math.cos(phi)) ** 1.2;
}

/** Tails of hair: a tuft at the end of a lion's, and a horse's. colors: { hair, tip } */
export function hairTail(c, clay, kind, hair, tip) {
  const a = new C(hair), { l } = a.getHSL({}), b = new Comb(c, clay, { root: deep(a, lerp(0.66, 0.9, smooth(l, 0.55, 0.85))), mid: a, tip: tip ? new C(tip) : bright(a, 0.1), from: tip ? 0.55 : 0.45, soft: tip ? 0.16 : 0.5 }, a);
  if (kind === 'lion') { for (let i = 0; i < 9; i++) { const w = (i / 8) * TAU, r = i === 8 ? 0 : 1, x = Math.cos(w) * r, z = Math.sin(w) * r; b.free([[0, 0.27, -0.5], [x * 0.075, 0.4, -0.5 + z * 0.075], [x * 0.085, 0.53, -0.485 + z * 0.08], [x * 0.015 + 0.02, 0.7, -0.44 + z * 0.015]], leaf(0.066, 0.4, 0.45, 1.5), r ? new V(-Math.sin(w), 0, Math.cos(w)) : X, { nu: 11, nv: 12, thick: 0.7 }); } return; }
  for (let i = 0; i < 12; i++) { const w = i * 2.4, r = Math.sqrt(i / 12), x = Math.cos(w) * r, y = Math.sin(w) * r, l1 = 1 + 0.1 * odd(i); b.free([[x * 0.02, 0.03, 0.05], [x * 0.07, 0.15 + y * 0.05, -0.17], [x * 0.13, 0.06 + y * 0.07, -0.38 - 0.02 * y], [x * 0.16, -0.14 + y * 0.03, -0.47 - y * 0.06], [x * 0.14 + 0.03, -0.32 * l1, -0.45 - y * 0.05], [x * 0.09 + 0.05, -0.42 * l1, -0.56 - y * 0.04]], leaf(0.085, 0.45, 0.45, 2.1), new V(Math.max(0.3, Math.abs(y)), 0.05, -x * 0.7).normalize(), { nu: 17, thick: 0.55 }); }
}

/** The mane of a furry figure: a soft collar round the face, light at the face and dark behind it, that fur grows on (fur.ts) */
export function furMane(c, hair, tip) {
  const press = c.opts.head === 'hockey-helmet' ? (a) => smooth(Math.cos(a), 0.1, 0.5) : () => 0; // a hard hat holds down what is under it
  const ring = around(c), mid = new C(hair), light = tip ? new C(tip) : mid.clone().lerp(new C('#ffd58a'), 0.5), dark = deep(mid, 0.5), n = some(72, 40), m = some(16, 9), q = new C(), size = (a) => lerp(0.92, 0.3, smooth(-Math.cos(a), 0.0, 0.85)) * (1 + 0.05 * Math.sin(a * 5 + 1));
  const g = skin((u, v, o) => { const a = u * TAU, k = press(a); ring.at(a, ring.edge(a) + 0.02 + size(a) * v, lerp(0.13, 0.05, smooth(-Math.cos(a), 0.1, 0.9)) * Math.sin(PI * v ** 0.8) ** 0.7 * (1 - k) - 0.015 - 0.03 * k, o); if (k < 0.5) overCloth(c, o); }, n, m), col = [];
  const bare = new Float32Array((n + 1) * (m + 1)); for (let i = 0; i < bare.length; i++) { const a = (Math.floor(i / (m + 1)) / n) * TAU; bare[i] = Math.max(press(a), 0.62 * smooth(-Math.cos(a), 0.05, 0.8)); } g.userData.bare = bare; // short under the chin, so that the feet are seen
  for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) { const v = j / m + 0.05 * Math.sin(i * 1.9); q.copy(light).lerp(mid, smooth(v, 0.02, 0.34)).lerp(dark, smooth(v, 0.42, 0.95)); col.push(q.r, q.g, q.b); }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); return whole(g);
}

// ---------- the stuff it is made of ----------
let reliefs;
/** Fine strands along a tress, and yarn: two strands wound round each other. Across is one groove of a tress, up is along it. */
function relief(kind) {
  if (!reliefs) {
    const make = (w, h, dot) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'), im = x.createImageData(w, h); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const v = 255 * clamp(dot(i / w, j / h), 0, 1), k = (j * w + i) * 4; im.data[k] = im.data[k + 1] = im.data[k + 2] = v; im.data[k + 3] = 255; } x.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; };
    const fine = Array.from({ length: 13 }, (_, i) => noise(i + 70));
    reliefs = {
      strands: make(64, 64, (u, v) => { const x = ((u + 0.012 * Math.sin(v * TAU)) * 13 + 13) % 13, i = Math.floor(x), f = x - i; return 0.38 + 0.4 * fine[i] + 0.3 * Math.sin(PI * f) ** 0.7 - 0.1; }),
      yarn: make(64, 64, (u, v) => { const bow = Math.sqrt(Math.max(0, 1 - (u * 2 - 1) ** 2)), ply = Math.abs(Math.sin((u * 0.9 + v) * PI)) ** 0.55, hair = 0.07 * Math.sin((u * 4 + v * 6) * TAU); return 0.12 + bow * (0.3 + 0.55 * ply) + hair; }),
    };
  }
  return reliefs[kind];
}
/** Hair on this kind of figure: wool on cloth and yarn, strands on plush and fur, and the stuff of the body itself on the rest */
export function hairStuff(c, withRim) {
  const m = c.opts.material, wool = m === 'sewn' || m === 'crochet';
  if (!wool && m !== 'plush' && m !== 'fur') { const q = c.bareSkin(0.3, 0.05); q.sheen = 0; q.color.set('#ffffff'); q.vertexColors = true; q.userData.part = 1.6; return q; }
  return withRim(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: wool ? 0.92 : 0.58, specularIntensity: wool ? 0.35 : 0.75, bumpMap: relief(wool ? 'yarn' : 'strands'), bumpScale: wool ? 2.2 : 0.9, sheen: wool ? 0.35 : 0.25, sheenRoughness: 0.5, sheenColor: new C('#ffe6cf') }), wool ? 0.3 : 0.4, 0.05);
}

/** Fire gives a little light of its own */
export const embers = (c, withRim) => withRim(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, clearcoat: ['vinyl', 'gummy'].includes(c.opts.material) ? 0.5 : 0, clearcoatRoughness: 0.3, emissive: '#ff5a14', emissiveIntensity: 0.22 }), 0.35, 0.1);

/** Builds a hairstyle into `clay`. colors: { hair, tip, tie }, tip may be missing. hidden: a hat covers the top of the head */
export function growHair(c, clay, style, { hair, tip = null, tie, fire = false }, hidden = false) {
  const a = new C(hair), { l } = a.getHSL({}), dark = l < 0.16, dye: Dye = { root: fire ? a : dark ? a.clone().multiplyScalar(0.8) : deep(a, lerp(0.66, 0.9, smooth(l, 0.55, 0.85))), mid: a, tip: tip ? new C(tip) : fire ? new C('#ffd23e') : style === 'quills' ? pale(a, 0.72) : bright(a, dark ? 0.09 : 0.1), from: tip ? 0.52 : 0.45, soft: tip ? 0.16 : 0.5 };
  HAIR[style](new Comb(c, clay, dye, new C(tie)), hidden);
}
