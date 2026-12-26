// Home: hollo-engine, characters/paws.ts. Change it there; the app and the games bring it over.
// (c) 2026 The Hollo authors. All rights reserved: see LICENSE-CHARACTERS.md in Hollo.
/**
 * The hands and feet of the family: soft mittens with a thumb and three round fingers, and plump paws with
 * three toes. Each is one closed form, melted together from a few round ones, so nothing looks stuck on.
 * Pink pads lie on the palm and under the foot, where one sees them when a character waves, sits or jumps.
 *
 * The colours in the points are a shade of the material's own colour; the pads carry their own.
 */
import * as THREE from 'three';
import { FINE, KNIT_PART, STITCH } from './crochet';
import { fineness, steps } from './geo';

type P = [number, number, number];
type Form = (x: number, y: number, z: number) => number;

const { clamp, lerp, smoothstep } = THREE.MathUtils;

/** Two forms melted together, over a width of k */
const melt = (a: number, b: number, k: number): number => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
/** How far a point is from an egg with these half sizes */
const egg = (x: number, y: number, z: number, [cx, cy, cz]: P, [rx, ry, rz]: P): number => {
  const px = (x - cx) / rx, py = (y - cy) / ry, pz = (z - cz) / rz, far = Math.hypot(px, py, pz);
  return far < 1e-6 ? -Math.min(rx, ry, rz) : (far * (far - 1)) / Math.hypot(px / rx, py / ry, pz / rz);
};
/** How far a point is from a finger: a line from a to b, r0 thick at one end and r1 at the other */
const finger = (x: number, y: number, z: number, a: P, b: P, r0: number, r1: number): number => {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
  const t = clamp(((x - a[0]) * bx + (y - a[1]) * by + (z - a[2]) * bz) / (bx * bx + by * by + bz * bz), 0, 1);
  return Math.hypot(x - a[0] - bx * t, y - a[1] - by * t, z - a[2] - bz * t) - lerp(r0, r1, t);
};

/** A soft paw pad: where the ray from the middle leaves the form, and its half sizes across and along */
interface Pad { from: P; to: P; wide: number; long: number; lift: number }

/** thread, seam: the colours of the stitches and of the line they hold together. r: how thick the thread is */
export interface Sewn { thread: THREE.Color; seam: THREE.Color; r: number }

export interface PawLook {
  /** The colour of the pads as a multiple of the material's own colour; null leaves them out */
  pads?: THREE.Color | null;
  /** Of a cloth doll: a plain stuffed mitten and foot, cut from the cloth of the body and sewn together like it. The colours are multiples of the material's own */
  sewn?: Sewn | null;
  /** 1 = in full; less where fur hides the lines of a coarser one */
  mesh?: number;
  /** Crocheted: a plain mitten and a plain foot, worked in rounds with this many stitches */
  knit?: boolean;
}

/** Collects points and faces, with the colour of each point */
class Skin {
  position: number[] = [];
  normal: number[] = [];
  uv: number[] = [];
  color: number[] = [];
  index: number[] = [];
  bare: number[] = [];
  /** What each point belongs to: the skin, a pad, the yarn or a seam */
  part: number[] = [];

  /** dense: how often the cloth of the pads repeats, across and along */
  constructor(private form: Form, private knit = false, private dense = knit ? [1 / STITCH[0] / FINE / KNIT_PART[0], 1 / STITCH[1] / FINE / KNIT_PART[1]] : [4, 4]) {}

  /** Rounds of stitches on a grid of rows and columns that starts at the first point: so many round it, and as many rounds as it is long */
  rounds(rows: number, cols: number, count: number): void {
    if (!this.knit) return;
    const at = (i: number, j: number) => new THREE.Vector3().fromArray(this.position, (i * (cols + 1) + j) * 3);
    for (let i = 0, long = 0; i <= rows; i++) {
      if (i) for (let j = 0; j < 4; j++) long += at(i, (j * cols) >> 2).distanceTo(at(i - 1, (j * cols) >> 2)) / 4;
      for (let j = 0; j <= cols; j++) {
        this.uv[(i * (cols + 1) + j) * 2] = ((j / cols) * count) / KNIT_PART[0];
        this.uv[(i * (cols + 1) + j) * 2 + 1] = long / STITCH[1] / FINE / KNIT_PART[1];
      }
    }
  }

  /** Cloth with threads as thick as those of the body: so many of them round it and along it */
  cloth(rows: number, cols: number, around: number, along: number): void {
    for (let i = 0; i < (rows + 1) * (cols + 1); i++) {
      this.uv[i * 2] *= around / WEAVE[0];
      this.uv[i * 2 + 1] *= along / WEAVE[1];
    }
  }
  /** A seam with slanted stitches over it. on(t, x): the place at t along it, x to one side */
  seam(on: (t: number, x: number) => THREE.Vector3, r: number, wide: number, every: number): void {
    const line = Array.from({ length: 22 }, (_, i) => on(i / 21, 0));
    this.yarn(line, 0.0052, WHITE, SEAM, 44);
    const long = line.reduce((sum, p, i) => sum + (i ? p.distanceTo(line[i - 1]) : 0), 0), n = Math.round(long / every), lean = 0.011 / long;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      this.yarn([on(t - lean, -wide), this.lifted(on(t, 0), r * 1.3), on(t + lean, wide)], r, WHITE);
    }
  }
  lifted(p: THREE.Vector3, high: number): THREE.Vector3 {
    return p.addScaledVector(this.facing(p.x, p.y, p.z), high);
  }

  /** Which way the form faces at a point */
  facing(x: number, y: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
    const e = 0.0015, f = this.form;
    return out.set(f(x + e, y, z) - f(x - e, y, z), f(x, y + e, z) - f(x, y - e, z), f(x, y, z + e) - f(x, y, z - e)).normalize();
  }
  /** Comes in from outside along a line and stops on the form */
  touch(from: THREE.Vector3, dir: THREE.Vector3, reach = 0.4, out = new THREE.Vector3()): THREE.Vector3 {
    let s = reach;
    for (let i = 0; i < 48; i++) {
      out.copy(from).addScaledVector(dir, s);
      const d = this.form(out.x, out.y, out.z);
      if (Math.abs(d) < 1e-4) break;
      s -= d * 0.92;
      if (s < 0) { s = 0; break; }
    }
    return out.copy(from).addScaledVector(dir, s);
  }
  add(p: THREE.Vector3, n: THREE.Vector3, u: number, v: number, c: P, bare: number, part = 0): number {
    this.position.push(p.x, p.y, p.z);
    this.normal.push(n.x, n.y, n.z);
    this.uv.push(u, v);
    this.color.push(...c);
    this.bare.push(bare);
    this.part.push(part);
    return this.bare.length - 1;
  }
  /** Joins a grid of rows that starts at a point; the faces look outwards */
  weave(first: number, rows: number, cols: number): void {
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), at = (list: number[], i: number, v: THREE.Vector3) => v.set(list[i * 3], list[i * 3 + 1], list[i * 3 + 2]);
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
      const p = first + i * (cols + 1) + j, q = p + cols + 1;
      for (const t of [[p, p + 1, q], [q, p + 1, q + 1]]) {
        at(this.position, t[0], a);
        b.copy(at(this.position, t[1], b)).sub(a);
        c.copy(at(this.position, t[2], c)).sub(a);
        b.cross(c);
        if (b.lengthSq() < 1e-16) continue;
        n.set(0, 0, 0);
        for (const k of t) n.add(at(this.normal, k, a));
        this.index.push(...(b.dot(n) > 0 ? t : [t[0], t[2], t[1]]));
      }
    }
  }
  /** A pad that swells softly out of the form, following its surface */
  pad({ from, to, wide, long, lift }: Pad, tint: THREE.Color): void {
    const start = new THREE.Vector3(...from), dir = new THREE.Vector3(...to).normalize(), mid = this.touch(start, dir), n = this.facing(mid.x, mid.y, mid.z);
    const side = new THREE.Vector3(0, 1, 0).cross(n);
    if (side.lengthSq() < 0.05) side.set(1, 0, 0);
    side.addScaledVector(n, -side.dot(n)).normalize();
    const up = new THREE.Vector3().crossVectors(n, side), cols = steps(18, 9), rows = steps(5, 3), first = this.bare.length;
    const p = new THREE.Vector3(), q = new THREE.Vector3(), back = n.clone().negate(), out = new THREE.Vector3();
    for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) {
      const r = i / rows, a = (j / cols) * Math.PI * 2, high = Math.sqrt(Math.max(0, 1 - r ** 2.6));
      p.copy(mid).addScaledVector(side, Math.cos(a) * r * wide).addScaledVector(up, Math.sin(a) * r * long).addScaledVector(n, 0.06);
      let s = 0; // walk down onto the form
      for (let k = 0; k < 24; k++) { q.copy(p).addScaledVector(back, s); const d = this.form(q.x, q.y, q.z); if (d < 1e-4) break; s += d; }
      this.facing(q.x, q.y, q.z, out);
      q.addScaledVector(out, lift * (high * 1.25 - 0.25));
      const tilt = r ** 2 * 0.95;
      out.addScaledVector(side, Math.cos(a) * tilt).addScaledVector(up, Math.sin(a) * tilt).normalize();
      const f = 1 - 0.16 * r ** 3;
      this.add(q, out, 0.5 + Math.cos(a) * r * wide * this.dense[0], 0.5 + Math.sin(a) * r * long * this.dense[1], [tint.r * f, tint.g * f, tint.b * f], 1, PAD);
    }
    this.weave(first, rows, cols);
  }
  /** A stitch of yarn that lies on the form along points */
  yarn(points: THREE.Vector3[], r: number, tint: THREE.Color, part = YARN, long = 9): void {
    const curve = new THREE.CatmullRomCurve3(points), rows = steps(long, 4), cols = 6, first = this.bare.length, frames = curve.computeFrenetFrames(rows, false), p = new THREE.Vector3(), n = new THREE.Vector3();
    for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) {
      const a = (j / cols) * Math.PI * 2, thick = r * Math.sqrt(Math.max(0.02, 1 - (Math.abs(i / rows - 0.5) * 2) ** 6));
      n.copy(frames.normals[i]).multiplyScalar(Math.cos(a)).addScaledVector(frames.binormals[i], Math.sin(a));
      curve.getPointAt(i / rows, p).addScaledVector(n, thick);
      this.add(p, n, i / rows, j / cols, [tint.r, tint.g, tint.b], 1, part);
    }
    this.weave(first, rows, cols);
  }
  finish(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    g.setIndex(this.index);
    // 1 where no fur grows and no paint of the fur goes: the pads and the yarn
    g.userData.bare = Float32Array.from(this.bare);
    g.userData.part = Uint8Array.from(this.part);
    return g;
  }
}

/** Working out the skin takes time, and every figure of one finish has the same hands and feet: each is made once, and then only coloured. */
const made = new Map<string, THREE.BufferGeometry>();
function cut(what: string, side: number, { pads = null, sewn = null, mesh = 1, knit = false }: PawLook, make: (side: number, look: PawLook) => THREE.BufferGeometry): THREE.BufferGeometry {
  const key = [what, side, mesh, !!pads, sewn?.r, knit, fineness()].join();
  let pattern = made.get(key);
  if (!pattern) made.set(key, (pattern = make(side, { pads: pads && WHITE, sewn, mesh, knit })));
  const g = pattern.clone(), { color } = g.attributes, part = pattern.userData.part as Uint8Array;
  g.userData = { bare: pattern.userData.bare };
  for (let i = 0; i < part.length; i++) {
    const tint = part[i] === PAD ? pads : part[i] === YARN ? sewn?.thread : part[i] === SEAM ? sewn?.seam : null;
    if (tint) color.setXYZ(i, color.getX(i) * tint.r, color.getY(i) * tint.g, color.getZ(i) * tint.b);
  }
  return g;
}
const WHITE = new THREE.Color(1, 1, 1), PAD = 1, YARN = 2, SEAM = 3;
/** How many threads the cloth of a small part has across its picture and along it (wovenCloth in companion.ts) */
const WEAVE = [3.6 * 16, 2.4 * 16];

/** How often the cloth repeats on a pad of a doll, across and along, for each unit of length */
const CUT = [0.58, 0.87];

/** The fur steps back round the pads */
function clearing(skin: Skin, pads: Pad[]): (p: THREE.Vector3) => number {
  const spots = pads.map((k) => ({ at: skin.touch(new THREE.Vector3(...k.from), new THREE.Vector3(...k.to).normalize()), r: Math.max(k.wide, k.long) }));
  return (p) => spots.reduce((most, { at, r }) => Math.max(most, 0.92 * (1 - smoothstep(p.distanceTo(at), r * 0.7, r * 1.35))), 0);
}

/**
 * An arm with its hand. It hangs from the shoulder (y = 0.18) to the finger tips (y = -0.2). side: -1 left, 1 right.
 * The thumb looks forward and the palm to the body, as arms hang; a raised arm turns so the palm looks ahead.
 */
export const handGeo = (side: number, look: PawLook = {}): THREE.BufferGeometry => cut('hand', side, look, makeHand);
function makeHand(side: number, { pads = null, sewn = null, mesh = 1, knit = false }: PawLook): THREE.BufferGeometry {
  const fine = fineness(), lobes = knit || sewn ? 0 : smoothstep(fine, 0.2, 0.45);
  const form: Form = (x, y, z) => {
    // the arm, a little flat, widening to a soft wrist
    let d = finger(x, y, z / 0.84, [0, 0.114, 0], [0, -0.07, 0], 0.066, 0.069);
    d = melt(d, egg(x, y, z, [0, -0.106, 0.002], [0.069, 0.078, 0.083]), 0.05);
    // three fingers in one mitten
    for (let i = -1; i <= 1; i++) d = melt(d, egg(x, y, z, [side * 0.002, -0.158 - (i ? 0 : 0.008), 0.002 + i * 0.045], [0.04, 0.042, 0.03]), lerp(0.06, 0.026, lobes));
    return melt(d, finger(x, y, z, [side * 0.008, -0.08, 0.055], [side * 0.012, -0.108, 0.113], 0.032, 0.0295), 0.03);
  };
  const skin = new Skin(form, knit, sewn ? CUT : undefined), rows = steps(Math.round(34 * mesh), 11), cols = steps(Math.round(36 * mesh), 11), low = -0.112, high = 0.118;
  const palm: Pad[] = pads && fine > 0.3 ? [
    { from: [0, -0.098, 0.002], to: [-side, -0.06, 0], wide: 0.043, long: 0.032, lift: 0.011 },
    ...(sewn ? [] : [-1, 0, 1]).map((i): Pad => ({ from: [0, -0.158, 0.002 + i * 0.045], to: [-side, -0.12, i * 0.08], wide: 0.0145, long: 0.0165, lift: 0.009 })),
  ] : [];
  const open = clearing(skin, palm), from = new THREE.Vector3(), dir = new THREE.Vector3(), p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i <= rows; i++) {
    const t = i / rows, bend = t < 0.45 ? (t / 0.45 - 1) * Math.PI / 2 : t > 0.8 ? ((t - 0.8) / 0.2) * Math.PI / 2 : 0;
    from.set(0, t < 0.45 ? low : t > 0.8 ? high : lerp(low, high, (t - 0.45) / 0.35), 0);
    for (let j = 0; j <= cols; j++) {
      // more points in front, where the thumb is
      const u = (j / cols) * Math.PI * 2, a = u + 0.52 * Math.cos(u) * lobes;
      dir.set(Math.cos(a) * Math.cos(bend), Math.sin(bend), Math.sin(a) * Math.cos(bend));
      skin.touch(from, dir, 0.3, p);
      skin.facing(p.x, p.y, p.z, n);
      // darker towards the shoulder, where the arm goes into the body, and between the fingers
      const up = clamp((p.y + 0.18) / 0.36, 0, 1), gap = Math.max(Math.exp(-(((p.z - 0.0245) / 0.009) ** 2)), Math.exp(-(((p.z + 0.0205) / 0.009) ** 2))) * smoothstep(-p.y, 0.15, 0.18);
      const f = (1 - 0.32 * smoothstep(up, 0.6, 1) - 0.1 * smoothstep(-p.z, 0, 0.08)) * (1 - 0.16 * gap * lobes);
      skin.add(p, n, j / cols, t, [f, f * 0.95, f * 0.92], open(p));
    }
  }
  skin.weave(0, rows, cols);
  skin.rounds(rows, cols, 6);
  if (sewn) skin.cloth(rows, cols, 16, 13);
  if (pads) for (const k of palm) skin.pad(k, pads);
  // down the front of the arm, round the tip of the hand and up its back, where the two halves meet
  if (sewn && fine > 0.3) skin.seam((t, x) => {
    const a = (t - 0.5) * 2, turn = clamp(a / 0.62, -1, 1) * Math.PI / 2, up = Math.max(0, Math.abs(a) - 0.62) / 0.38;
    return skin.touch(from.set(0, -0.112 + 0.16 * up, 0), dir.set(x / 0.075, -Math.cos(turn), -Math.sin(turn)).normalize(), 0.3).clone();
  }, sewn.r, 0.019, 0.045);
  return skin.finish();
}

/**
 * A glove over a hand: the same form, a little thicker below the wrist (y = `cuff`) and hidden in the arm above it.
 * tint: the colour at a place; look.pads gives it pads on the palm; look.knit makes a plain mitten.
 */
export function gloveGeo(side: number, { cuff = -0.05, grow = 0.012, look = {}, weave = [2, 1.4], tint }: { cuff?: number; grow?: number; look?: PawLook; weave?: [number, number]; tint: (x: number, y: number, z: number, out: THREE.Color) => void }): THREE.BufferGeometry {
  const g = handGeo(side, look), { position, normal, color, uv } = g.attributes, bare = g.userData.bare as Float32Array, c = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i), out = lerp(-0.012, grow, smoothstep(cuff - y, -0.016, 0.010));
    position.setXYZ(i, x + normal.getX(i) * out, y + normal.getY(i) * out, z + normal.getZ(i) * out);
    if (bare[i] > 0.999) continue;
    tint(x * side, y, z, c);
    const f = color.getX(i);
    color.setXYZ(i, c.r * f, c.g * f, c.b * f);
    uv.setXY(i, uv.getX(i) * weave[0], uv.getY(i) * weave[1]);
  }
  g.computeVertexNormals();
  return g;
}

/** The middle of a foot, round which it turns, over the floor */
export const FOOT_UP = 0.073;

/** A bare foot, its toes towards +z. It stands on the floor at y = -FOOT_UP */
export const footGeo = (side: number, look: PawLook = {}): THREE.BufferGeometry => cut('foot', side, look, makeFoot);
function makeFoot(side: number, { pads = null, sewn = null, mesh = 1, knit = false }: PawLook): THREE.BufferGeometry {
  const fine = fineness(), lobes = knit || sewn ? 0 : smoothstep(fine, 0.2, 0.45), toes: P[] = [[-0.094, 0.066, 0.132], [0.002, 0.07, 0.158], [0.096, 0.066, 0.13]];
  const form: Form = (x, y, z) => {
    let d = egg(x, y, z, [0, 0.078, -0.052], [0.128, 0.088, 0.142]); // the heel
    d = melt(d, egg(x, y, z, [side * 0.004, 0.072, 0.058], [0.158, 0.082, 0.124]), 0.07);
    for (const [i, at] of toes.entries()) d = melt(d, egg(x, y, z, at, i === 1 ? [0.054, 0.062, 0.058] : [0.052, 0.058, 0.056]), lerp(0.08, 0.03, lobes));
    return -melt(-d, y - 0.006, 0.05); // a flat sole with a soft edge
  };
  const skin = new Skin(form, knit, sewn ? CUT : undefined), rows = steps(Math.round(30 * mesh), 9), cols = steps(Math.round(46 * mesh), 15), from = new THREE.Vector3(0, 0.066, 0.01), dir = new THREE.Vector3(), p = new THREE.Vector3(), n = new THREE.Vector3();
  const sole: Pad[] = pads && fine > 0.3 ? [
    { from: [0, 0.05, 0.03], to: [0, -1, 0], wide: 0.078, long: 0.056, lift: 0.0075 },
    ...(sewn ? [] : toes).map(([x, , z]): Pad => ({ from: [x * 0.98, 0.05, z - 0.008], to: [0, -1, 0], wide: 0.0265, long: 0.029, lift: 0.0065 })),
  ] : [];
  const open = clearing(skin, sole);
  for (let i = 0; i <= rows; i++) {
    const b = (i / rows - 0.5) * Math.PI;
    for (let j = 0; j <= cols; j++) {
      // more points in front, where the toes are; the line where the skin closes is at the heel
      const u = j / cols, a = (u - 0.5) * Math.PI * 2, turn = a - 0.42 * Math.sin(a) * lobes;
      dir.set(Math.sin(turn) * Math.cos(b), Math.sin(b), Math.cos(turn) * Math.cos(b));
      skin.touch(from, dir, 0.4, p);
      skin.facing(p.x, p.y, p.z, n);
      // in the shade of the body at the back, round the sole and between the toes
      const gap = Math.max(Math.exp(-(((p.x - 0.049) / 0.012) ** 2)), Math.exp(-(((p.x + 0.047) / 0.012) ** 2))) * smoothstep(p.z, 0.13, 0.165);
      const f = (1 - 0.26 * smoothstep(-p.z, -0.03, 0.18) - 0.16 * smoothstep(-p.y, -0.055, -0.01)) * (1 - 0.18 * gap * lobes);
      skin.add(p, n, u, i / rows, [f, f * 0.94, f * 0.9], open(p));
    }
  }
  skin.weave(0, rows, cols);
  skin.rounds(rows, cols, 11);
  if (sewn) skin.cloth(rows, cols, 32, 12);
  if (pads) for (const k of sole) skin.pad(k, pads);
  if (sewn && fine > 0.3) {
    // the sole is sewn on all the way round, and two long stitches make the toes
    const on = (turn: number, high: number) => skin.touch(from.set(0, 0.066, 0.01), dir.set(Math.sin(turn), high, Math.cos(turn)).normalize(), 0.4).clone();
    skin.seam((t, x) => on((t - 0.5) * 5.6, -0.06 + x / 0.15), sewn.r, 0.021, 0.052);
    for (const turn of [-0.27, 0.27]) skin.yarn([0.20, 0.36, 0.52, 0.70].map((high, i) => skin.lifted(on(turn * (1 - 0.18 * i), high), sewn.r * 0.5)), sewn.r * 1.1, WHITE, YARN, 14);
  }
  return skin.finish().translate(0, -FOOT_UP, 0);
}

/** Repaints the skin of a limb and leaves the pads and the yarn as they are: paint(x, y, z, colour) */
export function paintPaw(geometry: THREE.BufferGeometry, own: THREE.Color, paint: (x: number, y: number, z: number, c: THREE.Color) => void): void {
  const at = geometry.attributes.position, shade = geometry.attributes.color, bare: Float32Array | undefined = geometry.userData.bare, c = new THREE.Color();
  for (let i = 0; i < at.count; i++) {
    c.copy(own);
    if (!bare || bare[i] < 0.999) paint(at.getX(i), at.getY(i), at.getZ(i), c);
    shade.setXYZ(i, shade.getX(i) * c.r, shade.getY(i) * c.g, shade.getZ(i) * c.b);
  }
}
