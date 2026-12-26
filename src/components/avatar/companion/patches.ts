// Home: hollo-engine, characters/patches.ts. Change it there; the app and the games bring it over.
// (c) 2026 The Hollo authors. All rights reserved: see LICENSE-CHARACTERS.md in Hollo.
/**
 * Pieces laid on the body, and the thread that holds them: felt sewn on a cloth doll, clay pressed on a clay
 * one, a panel moulded on a vinyl toy. A piece follows the body it lies on, stands up a little from it and has a soft edge, so a spot or a star
 * is a real thing there and not only a colour.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fineness, steps } from './geo';

/** A point of the body: how far round it (phi), how high (y), and how far off its surface */
export type Surface = (y: number, phi: number, off: number, out?: THREE.Vector3) => THREE.Vector3;
/** Where a point of a piece lies on the body: u along it or round it (0 to 1), s from its middle (0) to its edge (1; -1 is the other edge of a strip) */
export type Lay = (u: number, s: number) => [phi: number, y: number];

const TAU = Math.PI * 2, { smoothstep } = THREE.MathUtils;

/** How a piece ends: felt is thin and cut, clay is thick and round, a moulded panel is flat with a short round edge */
const EDGES = {
  felt: { rows: [1, 0.985, 0.94, 0.86, 0.6, 0.3, 0], high: (d: number) => 0.62 * smoothstep(d, 0, 0.02) + 0.38 * smoothstep(d, 0.02, 0.2) },
  clay: { rows: [1, 0.97, 0.91, 0.84, 0.76, 0.66, 0.5, 0.25, 0], high: (d: number) => Math.sqrt(1 - (1 - Math.min(1, d / 0.34)) ** 2) },
  // crocheted: a puffy edge, where the last round turns in
  knit: { rows: [1, 0.97, 0.90, 0.78, 0.55, 0.3, 0], high: (d: number) => Math.sqrt(1 - (1 - Math.min(1, d / 0.2)) ** 2) },
  moulded: { rows: [1, 0.985, 0.955, 0.91, 0.6, 0.3, 0], high: (d: number) => Math.sqrt(1 - (1 - Math.min(1, d / 0.09)) ** 2) },
};

/**
 * One piece. round: it closes round its middle; else it is a strip, with its two edges at s = -1 and 1.
 * The points at the very edge are darker (as a multiple of the material's colour): that is where it meets the body.
 * print: where a point lies in the picture of its material, if that is not the same all over the body.
 * press: how many fingers pressed its edge down on the body; 1 is a thumb in its middle.
 */
export function piece(on: Surface, lay: Lay, { around = 40, thick = 0.012, edge = 'felt' as keyof typeof EDGES, round = true, sink = 0.004, dark = 0.72, press = 0, print = null as null | ((phi: number, y: number, u: number, s: number) => [number, number]) } = {}): THREE.BufferGeometry {
  const { rows, high } = EDGES[edge], side = fineness() > 0.5 ? rows : rows.filter((s, i) => i % 2 === 0 || s < 0.62); // a wide piece still has to bend with the body
  const across = round ? side : [...side, ...side.slice(0, -1).reverse().map((s) => -s)], n = steps(around, 8), w = across.length;
  const position: number[] = [], color: number[] = [], uv: number[] = [], index: number[] = [], p = new THREE.Vector3();
  for (let i = 0; i <= n; i++) {
    for (const s of across) {
      const u = i / n, d = 1 - Math.abs(s), k = dark + (1 - dark) * smoothstep(d, 0, 0.12);
      // under each finger the edge is thinner and flows out a little
      const finger = press > 1 ? (0.5 - 0.5 * Math.cos(TAU * (press * u + 0.12 * Math.sin(TAU * 3 * u)))) ** 2.4 : 0, thumb = press === 1 ? 0.42 * smoothstep(d, 0.35, 0.8) : 0;
      const [phi, y] = lay(u, s * (1 + 0.028 * finger * (1 - smoothstep(d, 0, 0.3))));
      on(y, phi, thick * high(d) * (1 - thumb - 0.55 * finger * (1 - smoothstep(d, 0.1, 0.32))) - (d ? 0 : sink), p);
      position.push(p.x, p.y, p.z);
      color.push(k, k, k);
      uv.push(...(print ? print(phi, y, u, s) : [phi * 0.34, y * 0.42]));
    }
  }
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < w - 1; j++) {
      const a = i * w + j, b = a + w;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  // outwards, whichever way round it was drawn
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let out = 0;
  for (let k = 0; k < index.length; k += 3) {
    a.fromArray(position, index[k] * 3);
    b.fromArray(position, index[k + 1] * 3).sub(a);
    out += b.cross(c.fromArray(position, index[k + 2] * 3).sub(a)).dot(a.setY(0));
  }
  if (out < 0) for (let k = 0; k < index.length; k += 3) [index[k], index[k + 1]] = [index[k + 1], index[k]];
  g.setIndex(index);
  g.computeVertexNormals();
  if (round) {
    // the first and the last ray are one line
    const at = g.attributes.normal;
    for (let j = 0; j < w; j++) {
      a.fromBufferAttribute(at, j).add(b.fromBufferAttribute(at, n * w + j)).normalize();
      at.setXYZ(j, a.x, a.y, a.z);
      at.setXYZ(n * w + j, a.x, a.y, a.z);
    }
    // and its middle is one point
    a.set(0, 0, 0);
    for (let i = 0; i <= n; i++) a.add(b.fromBufferAttribute(at, i * w + w - 1));
    a.normalize();
    for (let i = 0; i <= n; i++) at.setXYZ(i * w + w - 1, a.x, a.y, a.z);
  }
  return g;
}

/** A round piece from its outline: edge(a) gives a point for each angle */
export const rounded = (phi0: number, y0: number, edge: (a: number) => [phi: number, y: number]): Lay => (u, s) => {
  const [phi, y] = edge(u * TAU);
  return [phi0 + (phi - phi0) * s, y0 + (y - y0) * s];
};

/** Collects stitches of thick yarn. Each comes up out of the cloth, bows over it and dives in again. */
export class Thread {
  private list: THREE.BufferGeometry[] = [];
  constructor(private r = 0.0115) {}

  /** from, to: where it dives in; out: which way is up; high: how far it bows */
  add(from: THREE.Vector3, to: THREE.Vector3, out: THREE.Vector3, high = this.r * 1.15, r = this.r): void {
    const fine = fineness(), n = fine > 0.9 ? 7 : fine > 0.3 ? 4 : 1, k = fine > 0.9 ? 6 : fine > 0.3 ? 4 : 3;
    const along = to.clone().sub(from), side = along.clone().cross(out).normalize(), up = out.clone().normalize(), p = new THREE.Vector3(), q = new THREE.Vector3();
    const position: number[] = [], normal: number[] = [], uv: number[] = [], index: number[] = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, bow = Math.sin(Math.PI * t), full = r * (n > 1 ? 0.78 + 0.22 * bow ** 0.6 : 1.15), h = n > 1 ? high * (1.25 * bow ** 0.55 - 0.35) : high * 0.5;
      p.copy(from).addScaledVector(along, t).addScaledVector(up, h);
      for (let j = 0; j <= k; j++) {
        const a = (j / k) * TAU;
        q.copy(side).multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a));
        position.push(p.x + q.x * full, p.y + q.y * full, p.z + q.z * full);
        normal.push(q.x, q.y, q.z);
        uv.push(j / k, t);
      }
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) {
      const a = i * (k + 1) + j, b = a + k + 1;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    this.list.push(g.setIndex(index));
  }

  /** Stitches over the edge of a piece, from the cloth beside it into the piece */
  over(on: Surface, lay: Lay, long: number, { every = 0.078, out = 0.030, into = 0.034, lift = 0.012 } = {}): void {
    const n = Math.max(5, Math.round(long / every)), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), up = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const u = i / n, [p0, y0] = lay(u, 1), [p1, y1] = lay(u, 0.8);
      on(y0, p0, 0, a);
      on(y1, p1, 0, b);
      if (b.distanceTo(a) < 0.006) continue; // the pointed end of a strip
      const inwards = b.sub(a).normalize();
      on(y0, p0, 1, up).sub(a);
      c.copy(a).addScaledVector(inwards, into).addScaledVector(up, lift);
      this.add(a.clone().addScaledVector(inwards, -out).addScaledVector(up, 0.003), c.clone(), up);
    }
  }

  /** A running stitch along a line on the body: at(t) gives its points, t from 0 to 1 */
  along(at: (t: number, out: THREE.Vector3) => THREE.Vector3, up: (t: number) => THREE.Vector3, long: number, { every = 0.085, part = 0.56 } = {}): void {
    const n = Math.max(2, Math.round(long / every)), a = new THREE.Vector3(), b = new THREE.Vector3();
    for (let i = 0; i < n; i++) this.add(at((i + 0.5 - part / 2) / n, a).clone(), at((i + 0.5 + part / 2) / n, b).clone(), up((i + 0.5) / n));
  }

  /** All of them as one form; null if there are none */
  done(): THREE.BufferGeometry | null {
    if (!this.list.length) return null;
    const g = mergeGeometries(this.list);
    for (const one of this.list) one.dispose();
    this.list = [];
    return g;
  }
}

/** The relief of yarn: a few strands wound round each other */
let yarn: THREE.CanvasTexture | undefined;
export function yarnRelief(): THREE.CanvasTexture {
  if (yarn) return yarn;
  const c = document.createElement('canvas'), n = 64;
  c.width = c.height = n;
  const x = c.getContext('2d')!, image = x.createImageData(n, n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const h = Math.abs(Math.sin(((i / n) * 3 + (j / n) * 3) * Math.PI)) ** 0.7, k = (j * n + i) * 4;
    image.data[k] = image.data[k + 1] = image.data[k + 2] = 60 + 190 * h;
    image.data[k + 3] = 255;
  }
  x.putImageData(image, 0, 0);
  yarn = new THREE.CanvasTexture(c);
  yarn.wrapS = yarn.wrapT = THREE.RepeatWrapping;
  yarn.anisotropy = 4;
  return yarn;
}

/** The outline of a heart or of a soft star, about 1 from the middle to its farthest point */
export function sign(kind: 'heart' | 'star', a: number): [number, number] {
  if (kind === 'star') {
    const r = (1 + 0.24 * Math.cos(5 * a) + 0.05 * Math.cos(10 * a)) / 1.29;
    return [r * Math.sin(a), r * Math.cos(a)];
  }
  return [16 * Math.sin(a) ** 3 / 17, (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a) + 2.5) / 17];
}

/** The little cloth label in a seam: it comes out of it, folds over and goes back in. base: where it is sewn in; out, up: its two directions */
export function label(base: THREE.Vector3, out: THREE.Vector3, up: THREE.Vector3, { long = 0.13, wide = 0.092, thick = 0.011 } = {}): THREE.BufferGeometry {
  const n = steps(18, 4), position: number[] = [], uv: number[] = [], index: number[] = [], across = out.clone().cross(up).normalize(), p = new THREE.Vector3();
  for (let i = 0; i <= n; i++) {
    const t = i / n, back = t > 0.5, k = back ? 2 - 2 * t : 2 * t, far = Math.sin(Math.min(1, k * 1.02) * Math.PI / 2);
    const x = long * (k < 0.86 ? k / 0.86 * 0.94 : 0.94 + 0.06 * Math.sin(((k - 0.86) / 0.14) * Math.PI / 2)), z = (back ? -1 : 1) * thick * (k < 0.86 ? 1 : Math.cos(((k - 0.86) / 0.14) * Math.PI / 2)) + 0.022 * far * far;
    for (const v of [0, 1]) {
      p.copy(base).addScaledVector(out, x - 0.012).addScaledVector(up, (v - 0.5) * wide - 0.010 * k * k).addScaledVector(across, z);
      position.push(p.x, p.y, p.z);
      uv.push(back ? 1 - k * 0.98 : k * 0.98, v);
    }
  }
  for (let i = 0; i < n; i++) index.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}
let print: THREE.CanvasTexture | undefined;
/** What is printed on it. Both halves of the label show it the right way round. */
export function labelPrint(): THREE.CanvasTexture {
  if (print) return print;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 192;
  const x = c.getContext('2d')!;
  x.fillStyle = '#fff6e8';
  x.fillRect(0, 0, 256, 192);
  x.strokeStyle = '#e4583e';
  x.lineWidth = 7;
  x.setLineDash([16, 11]);
  x.beginPath();
  x.moveTo(0, 20);
  x.lineTo(256, 20);
  x.moveTo(0, 172);
  x.lineTo(256, 172);
  x.stroke();
  x.fillStyle = '#e4583e';
  x.font = '800 100px "Baloo 2", "Rubik", "Arial Rounded MT Bold", sans-serif';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText('Hollo', 128, 101, 176);
  print = new THREE.CanvasTexture(c);
  print.colorSpace = THREE.SRGBColorSpace;
  print.anisotropy = 8;
  return print;
}
