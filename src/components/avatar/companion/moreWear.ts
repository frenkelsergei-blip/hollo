// @ts-nocheck — plain JS on the Companion's own rig, like companion.ts
/**
 * More things to wear, each fitted to the body it is put on: hats (hard hat, cowboy hat, chef's hat, flower
 * wreath), neck pieces (backpack, bell, flower garland), dungarees and socks. companion.ts calls these with
 * itself (`c`) and its own building tools (`kit`), so a new piece needs no change there but one line.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { capsuleGeo, sphereGeo, torusGeo, tubeGeo } from './geo';

const TAU = Math.PI * 2;
const { lerp, smoothstep, clamp } = THREE.MathUtils;
const V3 = THREE.Vector3;
const add = (c, geometry, material) => {
  const m = new THREE.Mesh(geometry, material);
  c.acc.add(m);
  return m;
};
const tubeOf = (points, r, closed = false) => tubeGeo(new THREE.CatmullRomCurve3(points, closed), Math.max(32, points.length * 3), r, 10, closed);
const goldOf = () => new THREE.MeshPhysicalMaterial({ color: '#e9b24a', roughness: 0.27, metalness: 0.4, clearcoat: 0.6 });

/** Daisies and blossoms along a line on the body: petals of each colour are one mesh, so a whole wreath is cheap. */
function flowers(c, spots, colors) {
  const petals = new Map(), hearts = [], leaves = [];
  const m = new THREE.Matrix4(), holder = new THREE.Object3D();
  spots.forEach(({ y, phi, off, size, roll }, i) => {
    c.surface(y, phi, off, holder.position);
    c.orientOn(holder, y, phi, roll);
    holder.scale.setScalar(size);
    holder.updateMatrix();
    const color = colors[i % colors.length];
    const list = petals.get(color) || petals.set(color, []).get(color);
    const count = 5 + (i % 2) * 2;
    for (let k = 0; k < count; k++) {
      const g = sphereGeo(0.5, 14, 10);
      const wide = count === 5 ? 0.62 : 0.44;
      g.scale(wide, 0.92, 0.2).translate(0, 0.56, 0).rotateX(0.32).rotateZ((k / count) * TAU);
      list.push(g.applyMatrix4(holder.matrix));
    }
    hearts.push(sphereGeo(0.3, 14, 10).scale(1, 1, 0.6).translate(0, 0, 0.1).applyMatrix4(holder.matrix));
    for (const s of [-1, 1]) {
      const leaf = sphereGeo(0.5, 12, 8).scale(0.42, 1.05, 0.12).translate(0, 0.95, -0.14).rotateZ(s * 1.35 + 0.3);
      leaves.push(leaf.applyMatrix4(holder.matrix));
    }
  });
  const merged = (list, material) => {
    add(c, mergeGeometries(list), material);
    for (const g of list) g.dispose();
  };
  for (const [color, list] of petals) merged(list, new THREE.MeshPhysicalMaterial({ color, roughness: 0.6, sheen: 0.6, sheenColor: '#ffffff', clearcoat: 0.1 }));
  merged(hearts, new THREE.MeshPhysicalMaterial({ color: '#f6b63c', roughness: 0.8 }));
  merged(leaves, new THREE.MeshPhysicalMaterial({ color: '#6da95d', roughness: 0.6, sheen: 0.4, sheenColor: '#d6f5c0' }));
}
/** The picked colour first, with two that go with it */
const bouquet = (c, key) => {
  const own = c.opts[key];
  if (!/^#[0-9a-f]{6}$/i.test(own || '')) return ['#ff9db0', '#fff6ea', '#b79be6'];
  const t = new THREE.Color(own);
  return [own, '#fff6ea', `#${t.clone().lerp(new THREE.Color('#ffffff'), 0.45).getHexString()}`];
};

export const HATS = {
  /** A builder's hard hat: a glossy shell with three ridges, a rim all round and a short peak */
  helmet(c, { sweep, withRim }) {
    const { H } = c.shape;
    const y0 = Math.max(c.faceY + 0.29, 0.71 * H), top = H + 0.085;
    const color = c.pickedColor('headColor', '#f7b52c');
    const shell = withRim(new THREE.MeshPhysicalMaterial({ color, roughness: 0.34, clearcoat: 0.75, clearcoatRoughness: 0.18, side: THREE.DoubleSide }), 0.35);
    const r0 = c.radiusAt(y0) + 0.052;
    const wall = (th) => {
      const y = y0 + (top - y0) * Math.sin(th);
      return [Math.max(y < H ? c.radiusAt(y) + 0.045 : 0, r0 * Math.cos(th) ** 0.66), y];
    };
    const crown = add(c, sweep((u, v, out) => {
      const a = u * TAU, [r, y] = wall((v * Math.PI) / 2);
      const x = r * Math.sin(a), z = r * Math.cos(a);
      const ridge = (at, w) => Math.exp(-(((x - at) / w) ** 6));
      const up = smoothstep(v, 0.1, 0.34) * (0.026 * ridge(0, 0.05) + 0.017 * (ridge(0.155, 0.032) + ridge(-0.155, 0.032)));
      const n = 1 + up * 0.9;
      out.set(x, y + up * 1.25 * Math.sin((v * Math.PI) / 2), z * n);
    }, 180, 60, true), shell);
    // the rim and the peak are one soft-edged piece
    add(c, sweep((u, v, out) => {
      const a = u * TAU, front = Math.max(0, Math.cos(a));
      const reach = 0.040 + 0.165 * front ** 1.6;
      const t = v * TAU, half = Math.cos(t);
      const k = 0.5 + 0.5 * Math.sign(half) * Math.abs(half) ** 0.5;
      const r = r0 - 0.012 + reach * k;
      out.set(r * Math.sin(a), y0 + 0.004 - 0.075 * front * k * k + 0.0135 * Math.sin(t), r * Math.cos(a));
    }, 120, 24, true), shell);
    // a star on the front
    const star = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU, r = i % 2 ? 0.032 : 0.064;
      if (i) star.lineTo(Math.sin(a) * r, Math.cos(a) * r);
      else star.moveTo(Math.sin(a) * r, Math.cos(a) * r);
    }
    const badge = add(c, new THREE.ExtrudeGeometry(star, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.008, bevelSegments: 4 }), new THREE.MeshPhysicalMaterial({ color: '#fff8ec', roughness: 0.4, clearcoat: 0.5 }));
    const [r1, y1] = wall(0.40), [r2, y2] = wall(0.44);
    badge.position.set(0, y1, r1 + 0.022);
    badge.rotation.x = -Math.atan2(r1 - r2, y2 - y1);
    c.earHoles([crown], color.clone().offsetHSL(0, 0, -0.12));
  },

  /** A felt cowboy hat: a pinched crown, a leather band and a brim that curls up at the sides */
  cowboy(c, { sweep, withRim, textileMap }) {
    const { H } = c.shape;
    const y = Math.max(c.faceY + 0.36, H * 0.86), r = c.radiusAt(y) + 0.032;
    const color = c.pickedColor('headColor', '#a8693c');
    const felt = withRim(c.clothMaterial(null, color, { roughness: 0.93, bumpScale: 0.35 }), 0.35);
    const tall = Math.max(0.36, H - y + 0.17);
    const crown = add(c, sweep((u, v, out) => {
      const a = u * TAU, x = Math.sin(a), z = Math.cos(a);
      const wall = clamp(v / 0.66, 0, 1), over = clamp((v - 0.66) / 0.34, 0, 1);
      const bend = Math.sin((over * Math.PI) / 2);
      // straight sides that lean in, then a rounded edge, then the creased top
      const w = r * (1 - 0.17 * wall) * Math.cos((over * Math.PI) / 2) ** 0.55;
      // the pinch either side of the front
      const pinch = 1 - 0.13 * smoothstep(v, 0.35, 0.75) * Math.exp(-(((Math.abs(a > Math.PI ? a - TAU : a) - 0.62) / 0.34) ** 2));
      const px = x * w * 0.93 * pinch, pz = z * w * 1.04;
      const crease = 0.095 * Math.exp(-((px / 0.105) ** 2)) * smoothstep(over, 0.25, 0.9);
      out.set(px, y + tall * (0.80 * wall + 0.20 * bend) - crease + 0.03 * smoothstep(v, 0.4, 0.8) * z, pz);
    }, 120, 48, true), felt);
    const thick = 0.0135, reach = 0.30;
    const brimAt = (a, k, lift, out) => {
      const side = Math.abs(Math.sin(a)) ** 2.4;
      const w = r - 0.02 + (reach + 0.02) * k * (1 - 0.16 * side);
      return out.set(w * Math.sin(a), y + lift + 0.175 * side * k ** 2.2 - 0.06 * (1 - side) * k ** 1.6, w * Math.cos(a) * (1 + 0.05 * k));
    };
    add(c, sweep((u, v, out) => {
      const k = v < 0.46 ? v / 0.46 : v > 0.54 ? (1 - v) / 0.46 : 1;
      brimAt(u * TAU, k, lerp(thick, -thick, smoothstep(v, 0.46, 0.54)), out);
    }, 132, 36, true), felt);
    const edge = Array.from({ length: 72 }, (_, i) => brimAt((i / 72) * TAU, 1, 0, new V3()));
    add(c, tubeOf(edge, 0.0145, true), c.clothMaterial(null, color.clone().multiplyScalar(0.72)));
    add(c, sweep((u, v, out) => {
      const a = u * TAU, k = 0.05 + 0.15 * v;
      const w = r * (1 - 0.17 * k * 1.25) + 0.006 + 0.008 * Math.sin(Math.PI * v) ** 0.4;
      out.set(Math.sin(a) * w * 0.93, y + tall * k + 0.004, Math.cos(a) * w * 1.04);
    }, 96, 8, true), c.clothMaterial(null, '#5b3423', { bumpMap: textileMap('twill'), bumpScale: 0.12, roughness: 0.6 }));
    const star = add(c, new THREE.OctahedronGeometry(0.036), goldOf());
    star.scale.z = 0.4;
    star.position.set(0, y + tall * 0.125, r * 1.04 + 0.006);
    c.earHoles([crown], color.clone().multiplyScalar(0.66), { y: y + tall * 0.52, lean: 0.58 });
  },

  /** A chef's hat: a starched band and a full, pleated top */
  chef(c, { sweep, withRim, textileMap }) {
    const { H } = c.shape;
    const y = Math.max(c.faceY + 0.33, H * 0.84), r = c.radiusAt(y) + 0.030;
    const color = c.pickedColor('headColor', '#fdf8f0');
    const cloth = withRim(c.clothMaterial(null, color, { bumpMap: textileMap('linen'), bumpScale: 0.12, roughness: 0.9, sheen: 0.35 }), 0.3);
    const band = 0.155, rise = Math.max(0.30, H - y + 0.08);
    const puff = add(c, sweep((u, v, out) => {
      const a = u * TAU, th = v * Math.PI;
      // out over the band, then a full round top like a risen loaf
      const over = Math.max(0, (v - 0.42) / 0.58), under = Math.min(1, v / 0.42);
      const pleat = 1 + 0.030 * Math.cos(a * 18) * Math.sin(th) ** 0.7 + 0.03 * Math.sin(a * 5 + 1) * Math.sin(th);
      const w = r * (0.95 + 0.27 * Math.sin(under * Math.PI * 0.5)) * Math.max(0, Math.cos(over * Math.PI * 0.5)) ** 0.62;
      const lift = 0.46 * under + 0.72 * Math.sin(over * Math.PI * 0.5);
      out.set(w * pleat * Math.sin(a), y + band * 0.8 + rise * lift + 0.024 * Math.sin(a * 3) * Math.sin(th), w * pleat * Math.cos(a));
    }, 216, 44, true), cloth);
    add(c, sweep((u, v, out) => {
      const a = u * TAU;
      const w = Math.max(r, c.radiusAt(y + band * v) + 0.022) + 0.012 * Math.sin(Math.PI * v) ** 0.35;
      out.set(w * Math.sin(a), y - 0.012 + (band + 0.012) * v, w * Math.cos(a));
    }, 96, 14, true), withRim(c.clothMaterial(null, color.clone().offsetHSL(0, 0, -0.02), { bumpMap: textileMap('twill'), bumpScale: 0.1 }), 0.3));
    c.earHoles([puff], color.clone().offsetHSL(0, 0, -0.10), { y: y + band + rise * 0.52, lean: 0.60 });
  },

  /** A wreath of flowers and leaves round the top of the head */
  wreath(c) {
    const { H } = c.shape;
    const n = 14, y = Math.max(c.faceY + 0.34, H * 0.85);
    c.surface(y, 0, 0);
    const line = Array.from({ length: 48 }, (_, i) => c.surface(y, (i / 48) * TAU, 0.02));
    add(c, tubeOf(line, 0.017, true), c.clothMaterial(null, '#6b8f4e'));
    flowers(c, Array.from({ length: n }, (_, i) => ({ y: y + (i % 2 ? 0.014 : -0.008), phi: (i / n) * TAU, off: 0.035, size: i % 2 ? 0.108 : 0.134, roll: i * 1.3 })), bouquet(c, 'headColor'));
  },
};

export const NECKS = {
  /** A little backpack with two straps that go round the arms */
  backpack(c, { sweep, withRim, textileMap, bulk: layer }) {
    const { H } = c.shape;
    const main = c.pickedColor('neckColor', '#e2574c');
    const weave = { bumpMap: textileMap('twill'), bumpScale: 0.24, roughness: 0.82, sheen: 0.35 };
    const cloth = withRim(c.clothMaterial(null, main, weave), 0.4);
    const dark = c.clothMaterial(null, main.clone().multiplyScalar(0.62), weave);
    const leather = c.clothMaterial(null, '#8a5a3a', { roughness: 0.62, bumpScale: 0.12 });
    const bag = new THREE.Group();
    const yc = 0.46 * H, wide = 0.33, tall = 0.31, deep = 0.165;
    c.surface(yc, Math.PI, deep * 0.52 + layer, bag.position);
    c.orientOn(bag, yc, Math.PI);
    bag.rotateX(0.10);
    const put = (g, m) => {
      const o = new THREE.Mesh(g, m);
      bag.add(o);
      return o;
    };
    // soft boxes: rounded all over, a little fuller at the bottom
    const box = (w, h, d, sag = 0.08) => sweep((u, v, out) => {
      const a = u * TAU, b = (v - 0.5) * Math.PI;
      const pow = (s, e) => Math.sign(s) * Math.abs(s) ** e;
      const cx = pow(Math.sin(a), 0.5) * Math.cos(b) ** 0.42, cz = pow(Math.cos(a), 0.55) * Math.cos(b) ** 0.42, cy = pow(Math.sin(b), 0.6);
      const full = 1 + sag * (0.5 - 0.5 * cy);
      out.set(cx * w * full, cy * h, cz * d * full);
    }, 56, 30, true);
    put(box(wide, tall, deep), cloth);
    const pocket = put(box(wide * 0.68, tall * 0.42, deep * 0.42), cloth);
    pocket.position.set(0, -tall * 0.42, deep * 0.98);
    const lip = put(sweep((u, v, out) => {
      const x = (u - 0.5) * 2;
      out.set(x * wide * 0.66, -tall * 0.10 - v * 0.055 * (1 - 0.35 * x * x), deep * (1.36 - 0.10 * v * 0) + 0.012 * Math.sin(Math.PI * v) - 0.07 * x ** 6);
    }, 28, 8), dark);
    lip.position.z = 0.006;
    // the lid folds over the top and halfway down the front
    put(sweep((u, v, out) => {
      const x = (u - 0.5) * 2, a = lerp(-0.45, 2.02, v);
      const sx = Math.sign(x) * Math.abs(x) ** 0.9;
      const round = 1 - 0.17 * Math.abs(x) ** 5;
      const drop = v > 0.82 ? 0.030 * (1 - x * x) * ((v - 0.82) / 0.18) : 0;
      const pow = (s, e) => Math.sign(s) * Math.abs(s) ** e;
      out.set(sx * wide * 1.06, pow(Math.cos(a), 0.6) * tall * 1.055 * round - drop, pow(Math.sin(a), 0.55) * deep * 1.13 * round);
    }, 36, 36), cloth);
    const strapDown = put(capsuleGeo(0.021, 0.11, 6, 12), leather);
    strapDown.scale.z = 0.5;
    strapDown.position.set(0, -tall * 0.06, deep * 1.22);
    const buckle = put(torusGeo(0.030, 0.0075, 8, 24), goldOf());
    buckle.position.set(0, -tall * 0.12, deep * 1.30);
    const handle = put(torusGeo(0.055, 0.013, 10, 24, Math.PI), leather);
    handle.position.set(0, tall * 0.98, -deep * 0.1);
    c.acc.add(bag);
    // straps: over the shoulder, down the chest and back under the arm
    const arm = (c.shape.arm || 0.45) * H;
    for (const s of [-1, 1]) {
      const line = new THREE.CatmullRomCurve3([[2.76, arm + 0.17], [2.2, arm + 0.20], [1.57, arm + 0.175], [1.05, arm + 0.10], [0.80, arm - 0.04], [0.90, arm - 0.19], [1.35, arm - 0.27], [2.0, arm - 0.25], [2.72, arm - 0.16]]
        .map(([phi, h]) => new V3(phi, h, 0)));
      const p = new V3(), q = new V3();
      add(c, sweep((u, v, out) => {
        line.getPoint(u, p);
        line.getTangent(u, q);
        // a flat strap lying on the chest: its width runs across its own direction
        const re = c.radiusAt(p.y), len = Math.hypot(q.x * re, q.y) || 1;
        const w = (v - 0.5) * 0.066;
        c.surface(p.y + (w * q.x * re) / len, s * (p.x - (w * q.y) / len / re), 0.012 + layer + 0.010 * Math.sin(Math.PI * v) ** 0.4, out);
      }, 90, 8), dark);
    }
  },

  /** A collar with a round golden bell */
  bell(c, { sweep, layer, strap }) {
    const main = c.pickedColor('neckColor', '#d8483f');
    const y = c.faceY - 0.39;
    strap(y, 0.05, 0.062, 0.006, c.clothMaterial(null, main, { roughness: 0.6, bumpScale: 0.12 }));
    const gold = goldOf();
    const bell = new THREE.Group();
    const r = 0.082;
    const put = (g, m) => {
      const o = new THREE.Mesh(g, m);
      bell.add(o);
      return o;
    };
    put(sphereGeo(r, 32, 24), gold);
    put(torusGeo(r * 1.005, 0.0085, 10, 40), gold).rotation.x = Math.PI / 2;
    const ink = new THREE.MeshStandardMaterial({ color: '#4a2f14', roughness: 0.8 });
    const slit = put(capsuleGeo(0.0085, 0.052, 6, 12), ink);
    slit.position.set(0, -r * 0.52, r * 0.80);
    slit.rotation.x = 0.62;
    put(sphereGeo(0.0165, 14, 10), ink).position.set(0, -r * 0.30, r * 0.925);
    const loop = put(torusGeo(0.020, 0.0065, 8, 20), gold);
    loop.position.y = r + 0.010;
    c.surface(y - 0.098, 0, r * 0.80 + layer, bell.position);
    c.acc.add(bell);
  },

  /** A garland of flowers */
  garland(c, { layer }) {
    const y0 = c.faceY - 0.38, n = 21;
    const dip = (phi) => y0 - 0.11 * Math.max(0, Math.cos(phi)) ** 1.6;
    flowers(c, Array.from({ length: n }, (_, i) => {
      const phi = (i / n) * TAU;
      return { y: dip(phi) + (i % 2 ? 0.012 : -0.012), phi, off: 0.030 + layer, size: i % 2 ? 0.104 : 0.126, roll: i * 1.7 };
    }), bouquet(c, 'neckColor'));
  },
};

/** Dungarees: trousers to the waist, a bib with a pocket, two straps with brass buttons */
export function buildDungarees(c, { sweep, withRim, textileMap }, item, color) {
  const { H } = c.shape;
  const denim = { bumpMap: textileMap('twill'), bumpScale: 0.34, roughness: 0.88, sheen: 0.28 };
  const cloth = withRim(c.clothMaterial(null, color, denim), 0.35);
  const thread = new THREE.MeshStandardMaterial({ color: item.trim || '#f0c070', roughness: 0.9 });
  const seamCloth = c.clothMaterial(null, new THREE.Color(color).multiplyScalar(0.78), denim);
  const low = 0.045 * H, chest = Math.min(c.faceY - 0.33, 0.52 * H);
  const waist = Math.min(0.36 * H, chest - 0.24);
  const loose = (y) => 0.024 + 0.020 * Math.sin(Math.PI * clamp((y - low) / (waist - low), 0, 1));
  add(c, sweep((u, v, out) => {
    const phi = u * TAU, y = lerp(low, waist, v);
    c.surface(y, phi, loose(y) + 0.005 * Math.sin(phi * 9 + v * 4) * Math.sin(Math.PI * v), out);
  }, 120, 26, true), cloth);
  // the waistband
  add(c, sweep((u, v, out) => c.surface(waist - 0.030 + 0.056 * v, u * TAU, 0.030 + 0.011 * Math.sin(Math.PI * v) ** 0.4, out), 120, 8, true), seamCloth);
  const re = c.radiusAt(waist);
  // the bib, narrower at the top with rounded corners
  const half = (v) => (0.37 - 0.085 * v) * (v > 0.9 ? 1 - 0.10 * ((v - 0.9) / 0.1) ** 2 : 1);
  const bib = (u, v, out, extra = 0) => {
    const y = lerp(waist - 0.01, chest, v);
    return c.surface(y, ((u - 0.5) * 2 * half(v)) / re, 0.026 + 0.012 * Math.sin(Math.PI * u) + extra, out);
  };
  add(c, sweep((u, v, out) => bib(u, v, out), 36, 22), cloth);
  const line = (fn, n = 24) => Array.from({ length: n + 1 }, (_, i) => fn(i / n));
  const at = (u, v, extra) => bib(u, v, new V3(), extra);
  add(c, tubeOf([...line((t) => at(0, t, 0)), ...line((t) => at(t, 1, 0)), ...line((t) => at(1, 1 - t, 0))], 0.0095), seamCloth);
  const stitches = (points, r = 0.0030) => {
    const curve = new THREE.CatmullRomCurve3(points), L = curve.getLength(), parts = [];
    for (let d = 0; d + 0.014 < L; d += 0.025) parts.push(tubeGeo(new THREE.LineCurve3(curve.getPointAt(d / L), curve.getPointAt((d + 0.014) / L)), 1, r, 5));
    if (!parts.length) return;
    add(c, mergeGeometries(parts), thread);
    for (const p of parts) p.dispose();
  };
  stitches([...line((t) => at(0.055, 0.03 + t * 0.89, 0.004)), ...line((t) => at(0.055 + t * 0.89, 0.92, 0.004)), ...line((t) => at(0.945, 0.92 - t * 0.89, 0.004))]);
  // a pocket with Hollo's star
  const pocket = (u, v, out, extra = 0) => bib(0.5 + (u - 0.5) * 0.46, 0.16 + 0.44 * v - 0.055 * (1 - v) * (1 - Math.abs(u - 0.5) * 2), out, 0.010 + 0.012 * Math.sin(Math.PI * u) * Math.sin(Math.PI * v) + extra);
  add(c, sweep((u, v, out) => pocket(u, v, out), 20, 14), cloth);
  const pk = (u, v) => pocket(u, v, new V3(), 0.002);
  add(c, tubeOf(line((t) => pk(t, 1)), 0.0075), seamCloth);
  stitches([...line((t) => pk(0.04, 0.96 - t * 0.92), 12), ...line((t) => pk(0.04 + t * 0.92, 0.04), 16), ...line((t) => pk(0.96, 0.04 + t * 0.92), 12)]);
  const spark = add(c, new THREE.OctahedronGeometry(0.036), thread);
  spark.scale.set(0.72, 1, 0.22);
  const sy = lerp(waist - 0.01, chest, 0.40);
  c.surface(sy, 0, 0.066, spark.position);
  c.orientOn(spark, sy, 0);
  // straps over the shoulders, crossing behind
  const brass = goldOf();
  for (const s of [-1, 1]) {
    const u0 = (half(1) * 0.80) / re;
    const arm = (c.shape.arm || 0.45) * H;
    const path = new THREE.CatmullRomCurve3([[u0, chest - 0.045], [u0 + 0.22, chest + 0.055], [1.18, Math.max(chest + 0.10, arm + 0.17)], [1.75, Math.max(chest + 0.10, arm + 0.18)], [2.45, chest + 0.02], [Math.PI + 0.12, waist + 0.10], [Math.PI + 0.42, waist - 0.01]].map(([phi, y]) => new V3(phi, y, 0)));
    const p = new V3(), q = new V3();
    add(c, sweep((u, v, out) => {
      path.getPoint(u, p);
      path.getTangent(u, q);
      const rr = c.radiusAt(p.y), len = Math.hypot(q.x * rr, q.y) || 1, w = (v - 0.5) * 0.074;
      c.surface(p.y + (w * q.x * rr) / len, s * (p.x - (w * q.y) / len / rr), 0.030 + (s > 0 ? 0.008 * smoothstep(u, 0.7, 0.85) : 0) + 0.009 * Math.sin(Math.PI * v) ** 0.4, out);
    }, 96, 8), cloth);
    const button = add(c, sphereGeo(0.034, 20, 14), brass);
    button.scale.z = 0.4;
    c.surface(chest - 0.045, s * u0, 0.047, button.position);
    c.orientOn(button, chest - 0.045, s * u0);
  }
}

/** Cosy striped socks on a bare foot (`foot` is the plain foot's mesh, already shaped and placed) */
export function buildSock(c, { sweep, textileMap, withRim }, color) {
  const g = new THREE.Group();
  const wool = (t) => withRim(c.clothMaterial(null, t, { bumpMap: textileMap('sweater-knit'), bumpScale: 0.3, roughness: 0.96, sheen: 0.45, vertexColors: true }), 0.45);
  const main = new THREE.Color(color), pale = new THREE.Color('#fff6e8'), tip = main.clone().multiplyScalar(0.74);
  const mix = new THREE.Color();
  // toe to heel, then the cuff round the ankle
  const foot = new THREE.Mesh(sweep((u, v, out) => {
    const a = u * TAU, b = v * Math.PI;
    const ring = Math.sin(b) ** 0.72, z = Math.cos(b);
    const up = Math.sin(a), flat = up < 0 ? 0.62 : 1;
    out.set(0.176 * ring * Math.cos(a) * (1 + 0.08 * z), 0.074 + 0.106 * ring * up * flat, 0.196 * z);
  }, 40, 56, true, (u, v) => {
    if (v < 0.24 || v > 0.86) return mix.copy(tip).clone();
    return mix.copy(Math.floor((v - 0.24) * 14.5) % 2 ? pale : main).clone();
  }), wool('#ffffff'));
  g.add(foot);
  const cuff = new THREE.Mesh(sweep((u, v, out) => {
    const a = u * TAU, t = v * TAU, rib = 1 + 0.05 * Math.cos(a * 20);
    const r = (0.098 + 0.020 * Math.cos(t)) * rib;
    out.set(r * Math.sin(a), 0.170 + 0.036 * Math.sin(t), -0.045 + r * Math.cos(a));
  }, 120, 14, true, () => pale), wool('#ffffff'));
  g.add(cuff);
  return g;
}
