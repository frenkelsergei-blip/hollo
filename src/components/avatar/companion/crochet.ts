// Home: hollo-engine, characters/crochet.ts. Change it there; the app and the games bring it over.
// (c) 2026 The Hollo authors. All rights reserved: see LICENSE-CHARACTERS.md in Hollo.
/**
 * The crocheted doll (amigurumi). It is worked in rounds from the feet to the top of the head, as a real one is:
 * every round has as many stitches as fit round the body there, so they are all the same size and close to a ring
 * at the top. The relief of the body is made for each shape; hands, feet and ears share a small piece of the same work.
 *
 * Which stitch a point of the body belongs to is known (`stitchAt`), so markings can be worked in, stitch by stitch.
 */
import * as THREE from 'three';

/** What a body is turned from: its height, its widest radius and its outline */
export interface Turned { H: number; R: number; f: (s: number, c: number) => number }
interface Round { count: number; shift: number; middle: number }
export interface Rounds {
  list: Round[];
  /** How many rounds lie below a height of the picture (v from 0 at the feet to 1 at the top) */
  at: (v: number) => number;
  /** The height in the picture where so many rounds are done */
  back: (round: number) => number;
}

/** One stitch: how wide it is and how high */
export const STITCH = [0.100, 0.086];
/** How many stitches lie across a part whose picture goes from 0 to 1, and how many rounds */
export const KNIT_PART = [6, 5];
/** The stitches of the ears are a little smaller, as with a thinner needle */
export const FINE = 0.8;

const hash = (n: number): number => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };

const known = new Map<Turned, Rounds>();
/** The rounds of a body */
export function roundsOf(shape: Turned): Rounds {
  const old = known.get(shape);
  if (old) return old;
  const N = 400, long = new Float32Array(N + 1), wide = new Float32Array(N + 1), { H, R, f } = shape;
  for (let i = 0, x0 = 0, y0 = 0; i <= N; i++) {
    const th = (i / N - 0.5) * Math.PI, s = Math.sin(th), x = R * f(s, Math.max(0, Math.cos(th))), y = (H / 2) * (1 + s);
    wide[i] = x;
    long[i] = i ? long[i - 1] + Math.hypot(x - x0, y - y0) : 0;
    x0 = x;
    y0 = y;
  }
  const n = Math.round(long[N] / STITCH[1]), at = (v: number): number => {
    const k = THREE.MathUtils.clamp(v, 0, 1) * N, i = Math.min(N - 1, Math.floor(k));
    return (THREE.MathUtils.lerp(long[i], long[i + 1], k - i) / long[N]) * n;
  };
  const back = (round: number): number => {
    let low = 0, high = 1;
    for (let i = 0; i < 18; i++) { const mid = (low + high) / 2; if (at(mid) < round) low = mid; else high = mid; }
    return (low + high) / 2;
  };
  const list = Array.from({ length: n }, (_, i): Round => {
    const middle = back(i + 0.5);
    // the seam at the back is a place between two stitches in every round, or it would cut one
    return { count: Math.max(6, Math.round((Math.PI * 2 * wide[Math.round(middle * N)]) / STITCH[0])), shift: 0.5 * (i % 2), middle };
  });
  const made = { list, at, back };
  known.set(shape, made);
  return made;
}

/** The stitch at a point of the picture: its round, its number in it, and its middle */
export function stitchAt(rounds: Rounds, u: number, v: number): { key: number; u: number; v: number } {
  const k = Math.min(rounds.list.length - 1, Math.floor(rounds.at(v))), { count, shift, middle } = rounds.list[k], i = Math.floor(u * count + shift);
  return { key: k * 256 + ((i + count) % count), u: (((i + 0.5 - shift) / count) % 1 + 1) % 1, v: middle };
}

const WIDE = 96, HIGH = 112, OVER = 0.12;
let one: Float32Array | undefined;
/** The relief of one stitch: two plump strands that lean apart like a V, each spun of a few threads. It reaches a little into the rounds under and over it. */
function stitch(): Float32Array {
  if (one) return one;
  one = new Float32Array(WIDE * HIGH);
  for (let j = 0; j < HIGH; j++) for (let i = 0; i < WIDE; i++) {
    const a = (i + 0.5) / WIDE, b = ((j + 0.5) / HIGH) * (1 + OVER * 2) - OVER;
    let h = 0;
    for (let cell = -1; cell <= 1; cell++) for (const side of [-1, 1]) {
      const lean = 0.40, dx = (a - cell - 0.5 - side * 0.25) * STITCH[0] / STITCH[1], dy = b - 0.5;
      const along = dy * Math.cos(lean) + side * dx * Math.sin(lean), across = dx * Math.cos(lean) - side * dy * Math.sin(lean);
      const full = 0.31 * (1 - 0.26 * Math.max(0, -along / 0.6)), d = (across / full) ** 2 + Math.abs(along / 0.64) ** 2.6;
      if (d >= 1) continue;
      const round = Math.sqrt(1 - d), twist = Math.sin((along * 3.6 + side * (across / full) * 0.55) * Math.PI * 2);
      h = Math.max(h, round * (0.86 + 0.14 * twist));
    }
    // the rounds lie in rows, with a hollow between two
    one[j * WIDE + i] = h * (1 - 0.30 * between(b));
  }
  return one;
}
const fuzz = Float32Array.from({ length: 4096 }, (_, i) => hash(i) * 7);
/** One line of the picture. pos: how many rounds lie below it */
function line(out: Uint8Array, start: number, width: number, pos: number, round: (k: number) => Round | null): void {
  const form = stitch(), here = Math.floor(pos);
  for (let i = 0; i < width; i++) out[start + i] = 0;
  for (let k = here - 1; k <= here + 1; k++) {
    const r = round(k), b = (pos - k + OVER) / (1 + OVER * 2);
    if (!r || b < 0 || b >= 1) continue;
    const row = Math.floor(b * HIGH) * WIDE, step = r.count / width, noise = (start * 7 + k * 131) & 4095;
    for (let i = 0, last = -1, even = 0; i < width; i++) {
      const a = (i + 0.5) * step + r.shift, cell = Math.floor(a);
      if (cell !== last) {
        last = cell;
        even = 222 * (0.93 + 0.07 * hash((cell % r.count) * 3.7 + k * 19.3)); // no two stitches are pulled equally tight
      }
      const h = 22 + even * form[row + Math.floor((a - cell) * WIDE)] + fuzz[(noise + i * 5) & 4095];
      if (h > out[start + i]) out[start + i] = h;
    }
  }
}
const texture = (data: Uint8Array, width: number, height: number): THREE.DataTexture => {
  const t = new THREE.DataTexture(data, width, height, THREE.RedFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.unpackAlignment = 1;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
};

const bodies = new Map<string, THREE.DataTexture>(), names = new Map<Turned, number>();
let part: THREE.DataTexture | undefined;
/** The relief of a body and that of its parts. fine: full size, for a figure close up */
export function crocheted(shape: Turned, fine: boolean): { body: THREE.DataTexture; part: THREE.DataTexture } {
  if (!names.has(shape)) names.set(shape, names.size);
  const width = fine ? 1536 : 768, height = width / 2, key = `${names.get(shape)},${width}`;
  let body = bodies.get(key);
  if (!body) {
    const rounds = roundsOf(shape), data = new Uint8Array(width * height);
    for (let j = 0; j < height; j++) line(data, j * width, width, rounds.at((j + 0.5) / height), (k) => rounds.list[k] ?? null);
    bodies.set(key, (body = texture(data, width, height)));
  }
  if (!part) {
    const n = 4, size = 256, data = new Uint8Array(size * size);
    for (let j = 0; j < size; j++) line(data, j * size, size, ((j + 0.5) / size) * n, (k) => ({ count: n, shift: 0.5 * (((k % 2) + 2) % 2), middle: 0 }));
    part = texture(data, size, size);
    part.repeat.set(KNIT_PART[0] / n, KNIT_PART[1] / n);
  }
  return { body, part };
}

/** How deep the body sinks in between two rounds, for its outline: 0 in the middle of a round, 1 between two */
export const between = (pos: number): number => (0.5 + 0.5 * Math.cos(pos * Math.PI * 2)) ** 1.6;
