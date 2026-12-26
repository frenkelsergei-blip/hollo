// Home: hollo-engine, characters/trims.ts. Change it there; the app and the games bring it over.
// (c) 2026 The Hollo authors. All rights reserved: see LICENSE-CHARACTERS.md in Hollo.
/**
 * Small finery that many things to wear share: fluffy wool made of many soft ends, puffy stars, hearts and
 * drops, and round stones. Each is one geometry, and what has several colours keeps them in its points, so
 * a trim costs one draw call and looks the same with the simple paints of a phone.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fineness, sphereGeo, steps, torusGeo } from './geo';

const TAU = Math.PI * 2;
const { clamp, lerp } = THREE.MathUtils;
type Point = THREE.Vector3;
type Spread = (i: number, k: number, point: Point, normal: Point) => void;

const chance = (i: number, salt: number): number => {
  const s = Math.sin(i * 127.1 + salt * 311.7 + 17.3) * 43758.5453;
  return s - Math.floor(s);
};

/** The same colour in every point of a geometry */
export function tinted(geometry: THREE.BufferGeometry, color: THREE.ColorRepresentation): THREE.BufferGeometry {
  const c = new THREE.Color(color), n = geometry.attributes.position.count, list = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) list.set([c.r, c.g, c.b], i * 3);
  return geometry.setAttribute('color', new THREE.BufferAttribute(list, 3));
}
/** Joins geometries that nobody needs any more */
export function joined(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(list.map((one) => {
    if (one.index) return one;
    return one.setIndex(Array.from({ length: one.attributes.position.count }, (_, i) => i));
  }));
  for (const one of list) one.dispose();
  return g;
}

/** The same form for the other side of the body */
export function mirrored(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  geometry.scale(-1, 1, 1);
  const index = geometry.index!;
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    index.setX(i, index.getX(i + 1));
    index.setX(i + 1, a);
  }
  return geometry;
}

/**
 * Soft ends of wool standing on a surface. `spread(i, k, point, normal)` gives a place for two numbers from
 * 0 to 1. They are lit like the surface itself, only a little deeper between the ends, so the wool looks soft
 * and light and never prickly. The colours in the points are a shade of the material's own colour.
 */
export function woolEnds(count: number, spread: Spread, long: number, wide: number, lean = 0.45): THREE.BufferGeometry {
  const n = steps(Math.round(count * 0.72), 30), broad = wide * Math.sqrt(count / n), far = fineness() < 0.3, around = far ? 3 : fineness() > 0.5 ? 7 : 4;
  // how far out, how wide and how light the end is, from its root to its tip
  const rings = [[-0.4, 0.8, 0.88], [0.42, 1, 0.97], [0.84, 0.70, 1.02]].filter((_, i) => !far || i !== 1), per = rings.length * around + 1;
  const position = new Float32Array(n * per * 3), normal = position.slice(), color = position.slice(), uv = new Float32Array(n * per * 2), index: number[] = [];
  const p = new THREE.Vector3(), up = new THREE.Vector3(), way = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), q = new THREE.Vector3(), m = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    spread((i + 0.5) / n, (i * 0.6180339887) % 1, p, up);
    a.set(0.3, 1, 0.2).cross(up).normalize();
    b.crossVectors(up, a);
    const turn = chance(i, 1) * TAU, tilt = lean * Math.sqrt(chance(i, 2)), size = long * (0.78 + 0.44 * chance(i, 3)), light = 0.96 + 0.08 * chance(i, 4);
    way.copy(up).addScaledVector(a, Math.cos(turn) * tilt).addScaledVector(b, Math.sin(turn) * tilt).normalize();
    const put = (at: number, c: number) => {
      const j = i * per + at;
      position.set([q.x, q.y, q.z], j * 3);
      normal.set([m.x, m.y, m.z], j * 3);
      color.set([c, c, c], j * 3);
      uv.set([q.x * 3, q.y * 3], j * 2);
    };
    rings.forEach(([far, w, c], r) => {
      for (let k = 0; k < around; k++) {
        const s = (k / around) * TAU + r * 0.6;
        m.copy(a).multiplyScalar(Math.cos(s)).addScaledVector(b, Math.sin(s));
        q.copy(p).addScaledVector(way, far * size).addScaledVector(m, w * broad);
        m.multiplyScalar(0.32).add(up).normalize();
        put(r * around + k, c * light);
        if (r) {
          const o = i * per + r * around, next = (k + 1) % around;
          index.push(o + k - around, o + next - around, o + k, o + k, o + next - around, o + next);
        }
      }
    });
    q.copy(p).addScaledVector(way, size);
    m.copy(up);
    put(per - 1, 1.03 * light);
    const o = i * per + (rings.length - 1) * around;
    for (let k = 0; k < around; k++) index.push(o + k, o + ((k + 1) % around), i * per + per - 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  return g.setIndex(index);
}

/** A fluffy ball of yarn ends; flat < 1 makes it a cushion */
export function fluffBall(r: number, count = 260, flat = 1): THREE.BufferGeometry {
  const core = tinted(sphereGeo(r * 0.8, 24, 16).scale(1, 1, flat), '#efefef');
  const ends = woolEnds(count, (i, k, p, n) => {
    const y = 1 - 2 * i, w = Math.sqrt(Math.max(0, 1 - y * y));
    p.set(w * Math.cos(k * TAU), y, w * Math.sin(k * TAU));
    n.set(p.x, p.y, p.z / flat).normalize();
    p.multiplyScalar(r * 0.8);
    p.z *= flat;
  }, r * 0.23, r * 0.135 * Math.sqrt(260 / count));
  return joined([core, ends]);
}
/** A fluffy roll that follows a closed line: `at(a, t, point)` gives the point of the roll at the angle a, t round it */
export function fluffRoll(at: (a: number, t: number, out: Point) => void, core: THREE.BufferGeometry, count: number, long: number, wide: number): THREE.BufferGeometry {
  const near = new THREE.Vector3(), along = new THREE.Vector3(), over = new THREE.Vector3(), e = 0.01;
  const ends = woolEnds(count, (i, k, p, n) => {
    const a = i * TAU, t = k * TAU;
    at(a, t, p);
    at(a + e, t, near);
    along.copy(near).sub(p);
    at(a, t + e, near);
    over.copy(near).sub(p);
    n.crossVectors(along, over).normalize();
    // outwards: away from the middle of the roll
    at(a, t + Math.PI, near);
    if (near.sub(p).dot(n) > 0) n.negate();
  }, long, wide);
  return joined([tinted(core, '#efefef'), ends]);
}

/** A soft pillow in the outline `far(angle)`, up is 0; it lies in x and y and rises to `deep` along z */
export function pillow(far: (a: number) => number, deep: number, around = 60, full = 0.7): THREE.BufferGeometry {
  const cols = steps(around, 20), rows = steps(8, 4), position: number[] = [], uv: number[] = [], index: number[] = [];
  for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) {
    const v = i / rows, a = -(j / cols) * TAU, r = far(a) * Math.sin((v * Math.PI) / 2);
    position.push(r * Math.sin(a), r * Math.cos(a), deep * Math.cos((v * Math.PI) / 2) ** full);
    uv.push(0.5 + r * Math.sin(a), 0.5 + r * Math.cos(a));
    if (i && j) {
      const o = i * (cols + 1) + j, below = o - cols - 1;
      index.push(below - 1, o - 1, o, below - 1, o, below);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  // the outline closes on itself: no line where it does
  const n = g.attributes.normal;
  for (let i = 0; i <= rows; i++) {
    const a = i * (cols + 1), b = a + cols, x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = Math.hypot(x, y, z) || 1;
    n.setXYZ(a, x / l, y / l, z / l);
    n.setXYZ(b, x / l, y / l, z / l);
  }
  return g;
}
/** Averages an outline a little, so that its corners are round */
const softened = (far: (a: number) => number, by: number) => (a: number): number => [-1, -0.5, 0, 0.5, 1].reduce((sum, k) => sum + far(a + k * by), 0) / 5;
/** A star with five soft points, the first straight up */
export const starShape = (r: number, inner = 0.53) => {
  const half = TAU / 10, dx = r * inner * Math.cos(half) - r, dy = r * inner * Math.sin(half);
  return softened((a) => {
    const t = Math.abs((((a + half) % (2 * half)) + 2 * half) % (2 * half) - half);
    return (r * dy) / (dy * Math.cos(t) - dx * Math.sin(t));
  }, 0.11);
};
/** A drop, its tip straight up */
export const dropShape = (r: number) => (a: number): number => {
  const t = Math.abs(((a + Math.PI) % TAU + TAU) % TAU - Math.PI);
  return r * (1 + 0.85 * Math.exp(-t * 2.6));
};
export const heartShape = (r: number) => softened((a) => {
  const t = Math.abs(((a + Math.PI) % TAU + TAU) % TAU - Math.PI); // 0 up, PI down
  return r * (0.62 + 0.48 * Math.sin(Math.min(Math.PI / 2, t * 1.35)) ** 1.1 - 0.26 * Math.sin(clamp((t - 1.15) / 1.55, 0, 1) * Math.PI) + 0.12 * clamp((t - 2.5) / 0.64, 0, 1));
}, 0.07);

/** Round stones in their gold settings: [stones with their colours, settings] */
export function stones(list: { at: THREE.Matrix4; w: number; h: number; color: THREE.ColorRepresentation }[]): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const gems: THREE.BufferGeometry[] = [], rings: THREE.BufferGeometry[] = [];
  for (const { at, w, h, color } of list) {
    const gem = tinted(sphereGeo(1, 18, 12), color), p = gem.attributes.position, c = gem.attributes.color;
    // lighter where light would come out of the stone, low on the far side
    for (let i = 0; i < p.count; i++) {
      const k = lerp(0.82, 1.5, clamp(0.5 - 0.5 * p.getY(i) - 0.3 * p.getX(i), 0, 1) ** 2);
      c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k);
    }
    gems.push(gem.scale(w, h, Math.min(w, h) * 0.62).applyMatrix4(at));
    const wire = Math.min(w, h) * 0.2;
    rings.push(torusGeo(1, wire / Math.min(w, h), 8, 28).scale(w * 1.04, h * 1.04, Math.min(w, h)).applyMatrix4(at));
  }
  return [joined(gems), joined(rings)];
}

/** A feather along a line: a pale quill, and soft barbs that part here and there */
export function feather(line: THREE.CatmullRomCurve3, wide: number, color: THREE.Color): THREE.BufferGeometry {
  const rows = steps(46, 16), cols = 6, position: number[] = [], uv: number[] = [], shade: number[] = [], index: number[] = [];
  const p = new THREE.Vector3(), t = new THREE.Vector3(), side = new THREE.Vector3(), up = new THREE.Vector3(), c = new THREE.Color(), pale = color.clone().lerp(new THREE.Color('#fffaf0'), 0.6);
  for (let i = 0; i <= rows; i++) {
    const u = i / rows, full = Math.sin(Math.PI * Math.min(1, 0.04 + u * 0.96)) ** 0.62 * (u < 0.12 ? u / 0.12 : 1);
    line.getPoint(u, p);
    line.getTangent(u, t);
    side.set(t.y, -t.x, 0).normalize();
    up.crossVectors(side, t).normalize();
    for (let j = 0; j <= cols; j++) {
      const k = (j / cols) * 2 - 1, far = Math.abs(k), notch = 1 - 0.16 * Math.max(0, Math.sin(u * 41 + (k > 0 ? 1.7 : 0))) ** 3;
      // the barbs lean towards the tip and droop at their ends
      position.push(...[p.x, p.y, p.z].map((x, n) => x + side.getComponent(n) * k * wide * full * notch + t.getComponent(n) * far * wide * 0.75 + up.getComponent(n) * (0.010 * (1 - far) - 0.55 * wide * far * far)));
      uv.push(u, j / cols);
      c.copy(far < 0.1 ? pale : color).multiplyScalar((0.90 + 0.16 * far) * (0.96 + 0.07 * Math.sin(u * 41 + 1)));
      shade.push(c.r, c.g, c.b);
      if (i && j) {
        const o = i * (cols + 1) + j, b = o - cols - 1;
        index.push(b - 1, b, o - 1, o - 1, b, o);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(shade, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}
