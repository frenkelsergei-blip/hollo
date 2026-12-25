// @ts-nocheck — plain JS on the Companion's own rig, like companion.ts
/**
 * More things to wear, each fitted to the body it is put on: hats (beret, sprout, hard hat, cowboy hat,
 * chef's hat, flower wreath), bows, neck pieces (bandana, scarf, cape, backpack, bell, flower garland), dungarees and socks. companion.ts calls these with
 * itself (`c`) and its own building tools (`kit`), so a new piece needs no change there but one line.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { capsuleGeo, sphereGeo, steps, torusGeo, tubeGeo } from './geo';
import { fluffBall, fluffRoll, joined, pillow, starShape, stones, tinted } from './trims';
import { Thread } from './patches';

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

/** The line cloth lies on round the neck: low in front, higher behind, so it reads as a neck and not as a belt */
const neckline = (y0, lift) => (phi) => y0 + lift * (0.5 - 0.5 * Math.cos(phi)) ** 1.3;
const mix = (color, other, k) => new THREE.Color(color).lerp(new THREE.Color(other), k);

/** Small round dots in a loose diagonal pattern, printed on cloth */
function dotted(cloth, dots) {
  const size = 128, canvas = Object.assign(document.createElement('canvas'), { width: size, height: size }), x = canvas.getContext('2d');
  x.fillStyle = `#${cloth.getHexString()}`;
  x.fillRect(0, 0, size, size);
  x.fillStyle = `#${dots.getHexString()}`;
  for (const [a, b] of [[32, 32], [96, 96]]) {
    x.beginPath();
    x.arc(a, b, 12, 0, TAU);
    x.fill();
  }
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Soft diagonal stripes, a wide and a narrow one, woven into a ribbon */
function slanted(cloth, stripe) {
  const size = 128, canvas = Object.assign(document.createElement('canvas'), { width: size, height: size }), x = canvas.getContext('2d');
  x.fillStyle = `#${cloth.getHexString()}`;
  x.fillRect(0, 0, size, size);
  x.strokeStyle = `#${stripe.getHexString()}`;
  for (const [at, wide] of [[0, 26], [46, 7]]) for (const turn of [-1, 0, 1]) {
    x.lineWidth = wide;
    x.beginPath();
    x.moveTo(-size + at + turn * size, -size);
    x.lineTo(size * 2 + at + turn * size, size * 2);
    x.stroke();
  }
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Hand knitting: columns of plump V stitches, as a bump map and as the soft shade between the stitches */
let knitting;
function knitMaps() {
  if (knitting) return knitting;
  const size = 256, n = 4, make = () => {
    const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
    return [canvas, canvas.getContext('2d')];
  };
  const [bump, bx] = make(), [shade, sx] = make();
  bx.fillStyle = '#202020';
  sx.fillStyle = '#d2c6bf';
  for (const x of [bx, sx]) x.fillRect(0, 0, size, size);
  const w = size / n, leg = (x, cx, cy, s, width, color) => {
    x.strokeStyle = color;
    x.lineWidth = width;
    x.lineCap = 'round';
    x.beginPath();
    x.moveTo(cx + s * w * 0.36, cy - w * 0.44);
    x.quadraticCurveTo(cx + s * w * 0.34, cy + w * 0.12, cx + s * w * 0.09, cy + w * 0.46);
    x.stroke();
  };
  for (let row = -1; row <= n; row++) for (let col = 0; col < n; col++) for (const s of [-1, 1]) {
    const cx = (col + 0.5) * w, cy = (row + 0.5) * w;
    for (let k = 0; k < 7; k++) {
      const v = Math.round(70 + 185 * Math.sin(((k + 1) / 7) * Math.PI * 0.5)), t = Math.round(222 + 33 * ((k + 1) / 7));
      leg(bx, cx, cy, s, w * 0.40 * (1 - k / 7.5), `rgb(${v} ${v} ${v})`);
      leg(sx, cx, cy, s, w * 0.42 * (1 - k / 9), `rgb(${t} ${t - 3} ${t - 5})`);
    }
  }
  return (knitting = { bump, shade });
}
/** Chunky wool: `across` and `along` say how many times four stitches fit; vertex colours give its stripes */
function chunky(c, withRim, tint, across, along) {
  const { bump, shade } = knitMaps(), map = (canvas, srgb) => {
    const t = new THREE.CanvasTexture(canvas);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(across, along);
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return withRim(c.clothMaterial(map(shade, true), '#ffffff', { vertexColors: true, bumpMap: map(bump), bumpScale: 0.8, roughness: 0.95, sheen: 0.55, sheenRoughness: 0.55, sheenColor: mix(tint, '#ffffff', 0.5) }), 0.45);
}
/** A leaf or ribbon end: `spine` runs along it, `wide(u)` is half its width, and it cups a little */
function petal(sweep, spine, wide, across, thick, cup = 0.25, color = null) {
  const p = new V3(), t = new V3(), up = new V3();
  return sweep((u, v, out) => {
    const a = -v * TAU, w = wide(u), k = Math.cos(a);
    spine.getPoint(u, p);
    spine.getTangent(u, t);
    up.crossVectors(across, t).normalize();
    out.copy(p).addScaledVector(across, w * k).addScaledVector(up, thick * Math.sin(a) * Math.min(1, w / thick) + cup * w * (k * k - 0.4));
  }, 28, 20, false, color);
}

/** Soft wool for fluffy trims; the shade between its ends is in the points */
export const woolOf = (c, withRim, color) => withRim(c.clothMaterial(null, color, { vertexColors: true, roughness: 1, bumpScale: 0.12, sheen: 0.55, sheenRoughness: 0.6 }), 0.4);

/** A soft ribbon bow: two full loops with pleats that open from the knot, and two ribbon ends if asked */
export function buildBow({ sweep, withRim }, color, tails = false) {
  const g = new THREE.Group();
  const satin = withRim(new THREE.MeshPhysicalMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.5, sheen: 0.8, sheenRoughness: 0.4, sheenColor: mix(color, '#ffffff', 0.5), clearcoat: 0.12, clearcoatRoughness: 0.6 }), 0.45);
  const shade = (k) => color.clone().multiplyScalar(k), parts = [];
  for (const s of [-1, 1]) {
    // u runs from the knot to the far end of the loop, v round it; the pleats fan out from the knot
    const pleat = (u, high) => Math.cos(high * 7.6) * (1 - smoothstep(u, 0.25, 0.95));
    const around = (u, v) => {
      const a = -v * TAU * s;
      return [Math.sin(a), Math.cos(a)];
    };
    parts.push(sweep((u, v, out) => {
      const [high, front] = around(u, v), end = clamp((u - 0.72) / 0.28, 0, 1);
      const close = Math.sqrt(Math.max(0, 1 - end ** 2.3)), k = Math.sign(high) * Math.abs(high) ** 0.86;
      const tall = lerp(0.034, 0.124, Math.sin((Math.min(1, u * 1.12) * Math.PI) / 2) ** 1.35) * (0.30 + 0.70 * close);
      const deep = (0.026 + 0.050 * Math.sin(Math.PI * Math.min(1, u * 0.80 + 0.06)) ** 0.9) * close;
      // the far end curves in a little between its two round corners
      const x = 0.245 * u ** 0.92 * (1 - 0.035 * end * (1 - k * k));
      return out.set(s * (0.012 + x), tall * k + 0.022 * u * u, deep * front + (front > 0 ? 0.0105 * pleat(u, k) * (0.4 + u) : 0) * close + 0.016 - x * x * 0.8);
    }, 40, 52, false, (u, v) => {
      const [high, front] = around(u, v);
      return shade((front > 0 ? 0.93 + 0.11 * pleat(u, high) + 0.05 * u : 0.78) * (0.80 + 0.20 * smoothstep(u, 0.03, 0.30)));
    }));
    if (tails) {
      const line = new THREE.CatmullRomCurve3([new V3(s * 0.01, -0.02, 0.010), new V3(s * 0.060, -0.080, 0.028), new V3(s * 0.098, -0.128, 0.016), new V3(s * 0.142, -0.178, 0)]);
      const across = new V3(1, s * 0.48, 0).normalize(), p = new V3(), t = new V3(), up = new V3();
      // the end of the ribbon is cut to a V
      parts.push(sweep((u, v, out) => {
        const a = -v * TAU, k = Math.cos(a), w = lerp(0.022, 0.052, u ** 0.8);
        line.getPoint(Math.min(1, u) * (1 - 0.17 * (1 - Math.abs(k)) * smoothstep(u, 0.55, 1)), p);
        line.getTangent(u, t);
        up.crossVectors(across, t).normalize();
        const ripple = 0.010 * Math.cos(k * 3.4 + 0.6) * smoothstep(u, 0.1, 0.6);
        return out.copy(p).addScaledVector(across, w * k).addScaledVector(up, -0.0075 * Math.sin(a) * Math.sqrt(Math.max(0, 1 - u ** 14)) - ripple);
      }, 30, 28, false, (u, v) => shade((0.78 + 0.20 * smoothstep(u, 0, 0.35)) * (0.97 + 0.07 * Math.cos(Math.cos(v * TAU) * 3.4 + 0.6)))));
    }
  }
  // the knot: a band wrapped round the middle, with soft folds along it
  parts.push(sweep((u, v, out) => {
    const a = u * TAU, x = (v - 0.5) * 2, full = Math.sqrt(Math.max(0, 1 - Math.abs(x) ** 3.2)), fold = 1 + 0.045 * Math.cos(x * 7);
    return out.set(x * 0.047 * (1 + 0.10 * Math.cos(a) ** 2), (0.036 + 0.026 * full * fold) * Math.cos(a), 0.022 - (0.020 + 0.034 * full * fold) * Math.sin(a));
  }, 40, 22, true, (u, v) => shade(0.92 + 0.07 * Math.cos((v - 0.5) * 14))));
  const m = new THREE.Mesh(joined(parts), satin);
  m.castShadow = true;
  g.add(m);
  return g;
}

/** Short threads in an even row along `path(u, out)`, as one mesh's geometry */
export function stitches(path, count, r) {
  const list = [], here = new V3(), next = new V3(), one = new THREE.Object3D(), up = new V3(0, 1, 0);
  for (let i = 0; i < count; i++) {
    path(i / count, here);
    path((i + 0.5) / count, next);
    const long = here.distanceTo(next);
    one.position.copy(here).lerp(next, 0.5);
    one.quaternion.setFromUnitVectors(up, next.sub(here).normalize());
    one.updateMatrix();
    list.push(sphereGeo(1, 7, 5).scale(r, long * 0.56, r).applyMatrix4(one.matrix));
  }
  const g = mergeGeometries(list);
  for (const s of list) s.dispose();
  return g;
}

/** The shape under both bucket hats: a soft crown with a gently rounded top, and a brim that falls and waves a little */
function bucketHat(c, { sweep }, cloth, { reach, drop, thick, round }) {
  const { H } = c.shape;
  const y0 = Math.max(c.faceY + 0.3, 0.62 * H), top = H + 0.075, r0 = c.radiusAt(y0) + 0.045;
  const group = new THREE.Group();
  // s runs from the brim to the middle of the top
  const line = Array.from({ length: 65 }, (_, i) => {
    const th = ((i / 64) * Math.PI) / 2, y = y0 + (top - y0) * Math.sin(th) ** 0.96;
    const r = r0 * (1 - 0.10 * Math.sin(th)) * Math.max(0, Math.cos(th)) ** round, head = y < H ? c.radiusAt(y) + 0.036 : 0;
    return [i === 64 ? 0 : (r + head + Math.hypot(r - head, 0.02)) / 2, y];
  });
  const at = (s) => {
    const k = clamp(s, 0, 1) * 64, i = Math.min(63, Math.floor(k)), f = k - i;
    return [lerp(line[i][0], line[i + 1][0], f), lerp(line[i][1], line[i + 1][1], f)];
  };
  const wall = (y) => {
    const i = clamp(line.findIndex((p) => p[1] > y), 1, 64), [r1, y1] = line[i - 1], [r2, y2] = line[i];
    return lerp(r1, r2, clamp((y - y1) / (y2 - y1), 0, 1));
  };
  wall.at = (s, a, off) => {
    const [r, y] = at(s);
    return new V3().setFromCylindricalCoords(r + off, a, y + off);
  };
  const crown = new THREE.Mesh(sweep((u, v, out) => {
    const [r, y] = at(v);
    return out.setFromCylindricalCoords(r, u * TAU, y);
  }, 120, 44, true), cloth);
  const brimAt = (a, k, up, out) => {
    const wave = k * k * (0.012 * Math.cos(a * 2 + 0.3) + 0.007 * Math.cos(a * 5 + 0.6) - 0.004);
    return out.setFromCylindricalCoords(r0 - 0.014 + (reach + 0.014) * k * (1 - 0.10 * k), a, y0 + 0.012 - drop * (0.55 * k + 0.45 * k * k) + wave + up);
  };
  const brim = new THREE.Mesh(sweep((u, v, out) => {
    const b = -v * TAU, s = Math.cos(b), k = 0.5 + 0.5 * Math.sign(s) * Math.abs(s) ** 0.6;
    return brimAt(u * TAU, k, thick * Math.sin(b) * (0.7 + 0.3 * k), out);
  }, 128, 34, true), cloth);
  for (const m of [crown, brim]) m.castShadow = m.receiveShadow = true;
  group.add(crown, brim);
  group.rotation.x = -0.05; // sits level, tipped back a hair
  c.acc.add(group);
  return { group, wall, y0, top, brimAt, crown };
}

export const HATS = {
  /** A ribbon bow over one ear, in a colour that stands out from the fur */
  bow(c, kit) {
    // on a figure whose eyes sit high it moves up with them, or its ribbons hang into the eye
    const { H, face } = c.shape, mine = {}, y = Math.max(0.86, Math.min(0.9, face + 0.175)) * H, phi = 0.62 + 1.2 * (y / H - 0.86);
    c.base.getHSL(mine);
    const rosy = mine.s > 0.3 && (mine.h > 0.86 || mine.h < 0.06);
    const b = buildBow(kit, c.pickedColor('headColor', rosy ? '#fff0dc' : '#ff7d9c'), true);
    c.surface(y, phi, 0.028, b.position);
    c.orientOn(b, y, phi, -0.35);
    b.scale.setScalar(1.16);
    c.acc.add(b);
  },
  /** A golden crown in one soft piece: five round points with pearls, stones in their settings, and velvet inside */
  crown(c, { sweep, withRim }) {
    const { H } = c.shape, color = c.pickedColor('headColor', '#f2b941'), hue = {};
    const gold = withRim(new THREE.MeshPhysicalMaterial({ color, roughness: 0.26, metalness: 0.42, clearcoat: 0.6, clearcoatRoughness: 0.25, side: THREE.DoubleSide }), 0.35);
    const r = clamp(c.radiusAt(H * 0.92) * 0.78, 0.17, 0.27), crown = new THREE.Group();
    const add = (geometry, material) => {
      const m = new THREE.Mesh(geometry, material);
      m.castShadow = true;
      crown.add(m);
      return m;
    };
    const wide = (h) => r * 0.95 + 0.24 * h, topOf = (a) => 0.088 + 0.128 * (0.5 + 0.5 * Math.cos(a * 5)) ** 1.7, thick = 0.0125;
    // up the outside, over the rounded edge and down the inside
    add(sweep((u, v, out) => {
      const a = u * TAU, top = topOf(a), bend = clamp((v - 0.42) / 0.16, 0, 1) * Math.PI;
      const h = v < 0.42 ? (v / 0.42) * top : v > 0.58 ? ((1 - v) / 0.42) * top : top + thick * Math.sin(bend);
      const w = wide(h) + thick * Math.cos(bend);
      return out.set(w * Math.sin(a), h, w * Math.cos(a));
    }, 200, 40, true), gold);
    const beads = [torusGeo(wide(0) + 0.004, 0.019, 12, 72).rotateX(Math.PI / 2)];
    const many = steps(38, 14);
    for (let i = 0; i < many; i++) {
      const a = (i / many) * TAU, w = wide(0.078) + thick + 0.002;
      beads.push(sphereGeo((0.0085 * 38) / many, 8, 6).translate(w * Math.sin(a), 0.078, w * Math.cos(a)));
    }
    add(joined(beads), gold);
    const pearls = Array.from({ length: 5 }, (_, i) => {
      const a = (i / 5) * TAU, h = topOf(0) + 0.028, w = wide(h);
      return sphereGeo(0.030, 18, 12).translate(w * Math.sin(a), h, w * Math.cos(a));
    });
    add(joined(pearls), withRim(new THREE.MeshPhysicalMaterial({ color: '#fff6ea', roughness: 0.24, clearcoat: 0.9, clearcoatRoughness: 0.12, sheen: 0.4, sheenColor: '#ffe3ee' }), 0.3));
    const holder = new THREE.Object3D(), jewels = ['#e23f5f', '#3f8fe8', '#3fbf86', '#3fbf86', '#3f8fe8'];
    const [gems, settings] = stones(jewels.map((shade, i) => {
      const a = (i / 5) * TAU, h = i ? 0.122 : 0.128, w = wide(h) + thick;
      holder.position.set(w * Math.sin(a), h, w * Math.cos(a));
      holder.rotation.set(-0.23, a, 0, 'YXZ');
      holder.updateMatrix();
      return { at: holder.matrix.clone(), w: i ? 0.024 : 0.033, h: i ? 0.030 : 0.042, color: shade };
    }));
    add(gems, new THREE.MeshPhysicalMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05 }));
    add(settings, gold);
    // the velvet cap that shows between the points
    color.getHSL(hue);
    const velvet = new THREE.Color(hue.h < 0.05 || hue.h > 0.9 ? '#5b4bb0' : '#c43a5c');
    add(sweep((u, v, out) => {
      const a = u * TAU, dome = Math.cos((v * Math.PI) / 2), puff = 1 + 0.05 * Math.cos(a * 5) * Math.sin(Math.PI * v), w = (wide(0.04) - 0.008) * dome ** 0.55 * puff;
      return out.set(w * Math.sin(a), 0.02 + 0.125 * Math.sin((v * Math.PI) / 2) ** 0.8, w * Math.cos(a));
    }, 60, 16, true), withRim(new THREE.MeshPhysicalMaterial({ color: velvet, roughness: 0.9, sheen: 1, sheenRoughness: 0.35, sheenColor: mix(velvet, '#ffd9e6', 0.55), side: THREE.DoubleSide }), 0.5));
    c.spreadEars(r + 0.02);
    crown.position.set(0.035, c.yAtRadius(r * 0.94) + 0.012, 0.015);
    crown.rotation.set(0.07, 0, -0.12);
    c.acc.add(crown);
  },
  /** A paper party hat with ribbon stripes and confetti, a fluffy edge and a big pompom */
  party(c, { sweep, withRim, companionAccent }) {
    const main = c.pickedColor('headColor', companionAccent(c.base)), rb = 0.205, tall = 0.50, hat = new THREE.Group();
    c.spreadEars(0.24);
    const size = 512, canvas = Object.assign(document.createElement('canvas'), { width: size, height: size }), x = canvas.getContext('2d');
    x.fillStyle = '#fff8ee';
    x.fillRect(0, 0, size, size);
    x.fillStyle = `#${main.getHexString()}`;
    const band = size / 4;
    for (let i = -4; i < 8; i++) {
      x.beginPath();
      [[0, size], [band * 0.5, size], [band * 0.5 + size, 0], [size, 0]].forEach(([px, py], k) => x[k ? 'lineTo' : 'moveTo'](px + i * band, py));
      x.fill();
    }
    // confetti on the light stripes
    const sprinkle = [mix(main, '#ffffff', 0.35), new THREE.Color('#f4b73f'), new THREE.Color('#6fc1e0')];
    for (let i = 0; i < 20; i++) {
      const row = i % 5, py = ((row + 0.5) / 5) * size, px = (Math.floor(i / 5) + 0.75) * band + (size - py);
      x.fillStyle = `#${sprinkle[(i * 7 + row) % 3].getHexString()}`;
      for (const turn of [0, -size]) {
        x.beginPath();
        x.ellipse(px + turn, py, 9, 14, 0, 0, TAU);
        x.fill();
      }
    }
    const print = new THREE.CanvasTexture(canvas);
    print.wrapS = print.wrapT = THREE.RepeatWrapping;
    print.repeat.set(2, 1);
    print.colorSpace = THREE.SRGBColorSpace;
    print.anisotropy = 8;
    const cone = new THREE.Mesh(sweep((u, v, out) => {
      const a = u * TAU, w = (rb * (1 - v) ** 0.96 + 0.006) * (1 + 0.05 * Math.sin(Math.PI * v));
      return out.set(w * Math.sin(a), tall * v, w * Math.cos(a));
    }, 72, 30, true), withRim(new THREE.MeshPhysicalMaterial({ map: print, roughness: 0.55, clearcoat: 0.3, clearcoatRoughness: 0.4, side: THREE.DoubleSide }), 0.3));
    const edge = new THREE.Mesh(fluffRoll((a, t, out) => out.set((rb + 0.030 * Math.cos(t)) * Math.sin(a), 0.030 * Math.sin(t), (rb + 0.030 * Math.cos(t)) * Math.cos(a)), torusGeo(rb, 0.030, 12, 48).rotateX(Math.PI / 2), 420, 0.026, 0.0145), woolOf(c, withRim, '#fff6ea'));
    const ball = new THREE.Mesh(fluffBall(0.088, 300), woolOf(c, withRim, mix(main, '#fff6e8', 0.72)));
    ball.position.y = tall + 0.045;
    for (const m of [cone, edge, ball]) m.castShadow = true;
    hat.add(cone, edge, ball);
    hat.position.set(0.045, c.yAtRadius(rb * 0.92) + 0.012, 0.02);
    hat.rotation.set(0.06, 0, -0.2);
    c.acc.add(hat);
  },
  /** A big daisy over one ear: two rows of cupped petals, a heart full of seeds, and two leaves behind */
  flower(c, { sweep, withRim }) {
    const { H } = c.shape, color = c.pickedColor('headColor', '#fffaf2'), warm = mix(color, '#f7c35a', 0.38), bloom = new THREE.Group(), petals = [];
    const around = (count, reach, wide, lift, bend, turn) => {
      const spine = new THREE.CatmullRomCurve3([[0.025, lift], [reach * 0.42, lift + 0.026], [reach * 0.8, lift + 0.010 - bend * 0.3], [reach, lift - bend]].map(([y, z]) => new V3(0, y, z)));
      for (let i = 0; i < count; i++) {
        const deep = 0.965 + 0.035 * Math.cos(i * 2.4);
        petals.push(petal(sweep, spine, (u) => wide * Math.sin(Math.PI * Math.min(1, 0.10 + u * 0.56)) ** 1.1 * Math.sqrt(Math.max(0, 1 - clamp((u - 0.68) / 0.32, 0, 1) ** 2.4)) + 0.0006, new V3(1, 0, 0), 0.0085, 0.24,
          (u, v) => warm.clone().lerp(color, smoothstep(u, 0.05, 0.5)).multiplyScalar(deep * (1 - 0.07 * Math.exp(-((Math.cos(v * TAU) / 0.16) ** 2)))))
          .scale(1, 1 - 0.04 * (i % 3), 1).translate(0, 0, i % 2 ? 0.007 : 0).rotateZ(((i + turn) / count) * TAU));
      }
    };
    around(10, 0.205, 0.040, 0.004, 0.060, 0);
    around(8, 0.150, 0.040, 0.022, 0.020, 0.5);
    const put = (geometry, material) => {
      const m = new THREE.Mesh(geometry, material);
      m.castShadow = true;
      bloom.add(m);
    };
    put(joined(petals), withRim(new THREE.MeshPhysicalMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.62, sheen: 0.6, sheenColor: '#ffffff', clearcoat: 0.08, side: THREE.DoubleSide }), 0.35));
    // seeds in a spiral, as in a real daisy
    const seeds = [tinted(sphereGeo(1, 24, 14).scale(0.056, 0.056, 0.034).translate(0, 0, 0.026), '#d98a1f')], many = steps(56, 18);
    for (let i = 0; i < many; i++) {
      const far = Math.sqrt((i + 0.5) / many), a = i * 2.39996, r = 0.054 * far;
      seeds.push(tinted(sphereGeo(0.0072 * Math.sqrt(56 / many), 7, 5), mix('#ffcf4d', '#e8932a', far ** 2)).translate(r * Math.cos(a), r * Math.sin(a), 0.026 + 0.035 * Math.sqrt(Math.max(0, 1 - far * far * 0.94))));
    }
    put(joined(seeds), withRim(new THREE.MeshPhysicalMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.75, sheen: 0.4 }), 0.25));
    const green = new THREE.Color('#6fb35c'), leaf = [1.75, -1.15].map((turn) => petal(sweep, new THREE.CatmullRomCurve3([[0.06, -0.008], [0.15, 0.004], [0.225, -0.03], [0.275, -0.085]].map(([y, z]) => new V3(0, y, z))),
      (u) => 0.052 * Math.sin(Math.PI * Math.min(1, 0.05 + u * 0.95)) ** 0.8 + 0.0006, new V3(1, 0, 0), 0.009, 0.3, (u, v) => green.clone().multiplyScalar(1.08 - 0.20 * Math.exp(-((Math.cos(v * TAU) / 0.1) ** 2)))).rotateZ(turn));
    put(joined(leaf), withRim(new THREE.MeshPhysicalMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.6, sheen: 0.5, sheenColor: '#dcf6c8', side: THREE.DoubleSide }), 0.35));
    const y = 0.865 * H, phi = 0.64;
    c.surface(y, phi, 0.022, bloom.position);
    c.orientOn(bloom, y, phi, -0.3);
    bloom.scale.setScalar(1.04);
    c.acc.add(bloom);
  },
  /** A ring of light over the head, with a soft glow about it and three small stars */
  halo(c, { withRim }) {
    const { H } = c.shape, color = c.pickedColor('headColor', '#ffd36e'), light = mix(color, '#fffbe8', 0.55), tip = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI * 1.5 + 0.22, 0, 0.08));
    const halo = c.hang('float', new V3(0, H + ({ bunny: 0.72, antenna: 0.56, cat: 0.36 }[c.opts.ears] ?? 0.2), -0.02), tip); // above the ears, not through them
    const lit = new THREE.MeshStandardMaterial({ color: light, emissive: color, emissiveIntensity: 0.62, roughness: 0.35 });
    lit.userData.rim = true;
    const add = (geometry, material) => {
      const m = new THREE.Mesh(geometry, material);
      m.userData.noShadow = true;
      halo.add(m);
      return m;
    };
    add(torusGeo(0.25, 0.028, 18, 72), lit);
    // the glow is brightest along the ring and fades to nothing at its edge
    const glow = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.17, depthWrite: false, blending: THREE.AdditiveBlending });
    glow.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace('void main() {', 'varying vec3 vGlowN; varying vec3 vGlowV;\nvoid main() {')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvGlowN = normalMatrix * normal; vGlowV = -mvPosition.xyz;');
      shader.fragmentShader = shader.fragmentShader.replace('void main() {', 'varying vec3 vGlowN; varying vec3 vGlowV;\nvoid main() {')
        .replace('#include <opaque_fragment>', 'diffuseColor.a *= 2.6 * pow(clamp(dot(normalize(vGlowN), normalize(vGlowV)), 0.0, 1.0), 2.6);\n#include <opaque_fragment>');
    };
    glow.customProgramCacheKey = () => 'halo-glow';
    glow.userData.soft = true;
    glow.userData.glow = true;
    add(torusGeo(0.25, 0.100, 18, 72), glow).renderOrder = 4;
    const stars = [[0.9, 0.055, 0.036], [2.55, 0.075, 0.026], [4.35, 0.060, 0.030]].map(([a, up, size]) => {
      const both = [pillow(starShape(size), size * 0.42, 40), pillow(starShape(size), size * 0.42, 40).rotateY(Math.PI)];
      return joined(both).rotateX(Math.PI / 2 - 0.1).translate(0.27 * Math.cos(a), 0.27 * Math.sin(a), up);
    });
    add(joined(stars), lit);
  },
  /** A felt beret: a full, soft top that slouches to one side over a snug band */
  beret(c, { sweep, withRim }) {
    const { H } = c.shape;
    const color = c.pickedColor('headColor', c.suitingColor().offsetHSL(0, -0.02, 0.02));
    const felt = withRim(new THREE.MeshPhysicalMaterial({ color, roughness: 0.94, sheen: 0.8, sheenRoughness: 0.5, sheenColor: mix(color, '#ffffff', 0.4), bumpMap: c.tex.fuzz, bumpScale: 0.35, side: THREE.DoubleSide }), 0.45);
    const rb = Math.max(0.33, c.radiusAt(H * 0.86) * 1.24), rim = rb * 0.72;
    const seat = c.yAtRadius(rim * 0.98), rise = H - seat + 0.075; // always clears the top of the head
    const beret = new THREE.Group();
    // from the band out to the full edge and back over the top; the pleats fade before the middle
    const line = new THREE.CatmullRomCurve3([[rim, -0.012], [rb * 0.9, 0.012], [rb, rise * 0.34], [rb * 0.94, rise * 0.64], [rb * 0.70, rise * 0.88], [rb * 0.34, rise * 0.99], [0.001, rise]].map(([r, y]) => new V3(r, y, 0)));
    const q = new V3();
    const top = new THREE.Mesh(sweep((u, v, out) => {
      const a = u * TAU;
      line.getPoint(v, q);
      const side = Math.sin(a) * smoothstep(v, 0.05, 0.5) * (1 - smoothstep(v, 0.75, 1));
      const pleat = 1 + 0.012 * Math.cos(a * 14) * (1 - smoothstep(v, 0.05, 0.42));
      const r = q.x * pleat * (1 + 0.13 * side);
      out.set(r * Math.sin(a), q.y - 0.055 * side * (q.x / rb), r * Math.cos(a));
    }, 112, 44, true), felt);
    const band = new THREE.Mesh(torusGeo(rim, 0.026, 14, 72).rotateX(Math.PI / 2).translate(0, -0.012, 0), withRim(new THREE.MeshPhysicalMaterial({ color: color.clone().offsetHSL(0, 0, -0.06), roughness: 0.9, sheen: 0.5 }), 0.4));
    const stalk = new THREE.Mesh(tubeOf([new V3(0, rise - 0.012, 0), new V3(0.004, rise + 0.024, 0), new V3(0.02, rise + 0.055, 0)], 0.016), felt);
    const tip = new THREE.Mesh(sphereGeo(0.0175, 14, 10).translate(0.02, rise + 0.055, 0), felt);
    for (const m of [top, band]) m.castShadow = true;
    beret.add(top, band, stalk, tip);
    beret.position.set(0.02, seat - 0.004, 0);
    beret.rotation.set(0.03, 0, -0.13);
    c.acc.add(beret);
    c.earHoles([top], color.clone().offsetHSL(0, 0, -0.05));
  },
  /** A soft felt hat with a wide ribbon and a flat bow at its side */
  cap(c, kit) {
    const color = c.pickedColor('headColor', '#6c62cf');
    const felt = kit.withRim(new THREE.MeshPhysicalMaterial({ color, roughness: 0.95, sheen: 0.85, sheenRoughness: 0.5, sheenColor: mix(color, '#ffffff', 0.4), bumpMap: c.tex.fuzz, bumpScale: 0.45, side: THREE.DoubleSide }), 0.45);
    const { group, wall, y0, crown } = bucketHat(c, kit, felt, { reach: 0.185, drop: 0.135, thick: 0.021, round: 0.62 });
    const ribbon = kit.withRim(c.clothMaterial(null, mix(color, '#fff3e2', 0.80), { bumpMap: kit.textileMap('twill'), bumpScale: 0.12, roughness: 0.7 }), 0.35);
    const put = (geometry, parent = group) => {
      const m = new THREE.Mesh(geometry, ribbon);
      m.castShadow = true;
      parent.add(m);
      return m;
    };
    const low = y0 + 0.020, tall = 0.082;
    put(kit.sweep((u, v, out) => {
      const y = low + tall * v;
      return out.setFromCylindricalCoords(wall(y) + 0.003 + 0.010 * Math.max(0, Math.sin(Math.PI * v)) ** 0.4, u * TAU, y);
    }, 120, 12, true));
    // the bow lies flat on the ribbon
    const bow = new THREE.Group(), phi = 0.72, y = low + tall * 0.50;
    for (const s of [-1, 1]) {
      put(petal(kit.sweep, new THREE.CatmullRomCurve3([new V3(s * 0.006, 0, 0.012), new V3(s * 0.055, 0.006, 0.020), new V3(s * 0.108, 0.004, -0.004)]), (u) => 0.020 + 0.030 * smoothstep(u, 0, 0.75) - 0.012 * smoothstep(u, 0.82, 1), new V3(0, 1, 0), 0.0095, 0.1), bow);
    }
    put(sphereGeo(1, 20, 14).scale(0.021, 0.035, 0.018).translate(0, 0, 0.018), bow);
    bow.position.setFromCylindricalCoords(wall(y) + 0.012, phi, y);
    bow.rotation.y = phi;
    bow.scale.setScalar(1.45);
    group.add(bow);
    c.earHoles([crown], color.clone().offsetHSL(0, -0.03, -0.10));
  },
  /** A summer bucket hat: cotton panels, a stitched brim and two little eyelets on each side */
  'mint-bucket'(c, kit) {
    const color = c.pickedColor('headColor', '#91bca5');
    const cloth = kit.withRim(c.clothMaterial(null, color, { bumpMap: kit.textileMap('twill'), bumpScale: 0.16, roughness: 0.9, sheen: 0.5 }), 0.4);
    const { group, wall, y0, top, brimAt, crown } = bucketHat(c, kit, cloth, { reach: 0.200, drop: 0.140, thick: 0.015, round: 0.5 });
    const piping = kit.withRim(c.clothMaterial(null, color.clone().offsetHSL(0, 0.01, -0.055), { bumpScale: 0.1 }), 0.3);
    const thread = c.clothMaterial(null, mix(color, '#fffaf0', 0.72), { bumpScale: 0 });
    const put = (geometry, material) => {
      const m = new THREE.Mesh(geometry, material);
      m.userData.noShadow = true;
      group.add(m);
    };
    const around = (y, out) => Array.from({ length: 72 }, (_, i) => new V3().setFromCylindricalCoords(wall(y) + out, (i / 72) * TAU, y));
    put(tubeOf(around(y0 + 0.012, 0.004), 0.012, true), piping); // where the crown meets the brim
    // six panels, sewn from the brim to the middle of the top
    const seams = [];
    for (let k = 0; k < 6; k++) {
      const a = ((k + 0.5) / 6) * TAU, path = [];
      for (let i = 0; i <= 18; i++) path.push(wall.at(0.03 + (0.965 * i) / 18, a, 0.0015));
      seams.push(tubeOf(path, 0.0058));
    }
    put(mergeGeometries(seams), piping);
    put(sphereGeo(1, 20, 14).scale(0.030, 0.014, 0.030).translate(0, top + 0.004, 0), piping);
    put(stitches((u, out) => out.setFromCylindricalCoords(wall(y0 + 0.052) + 0.001, u * TAU, y0 + 0.052), 84, 0.0042), thread);
    for (const k of [0.22, 0.44, 0.66, 0.88]) put(stitches((u, out) => brimAt(u * TAU, k, 0.0145, out), 88, 0.0042), thread);
    const holes = [], y = y0 + 0.115;
    for (const s of [-1, 1]) for (const d of [-0.12, 0.12]) {
      const phi = s * (Math.PI / 2) + d, g = torusGeo(0.0165, 0.0052, 8, 20).rotateY(phi);
      const at = new V3().setFromCylindricalCoords(wall(y) + 0.003, phi, y);
      holes.push(g.translate(at.x, at.y, at.z));
    }
    put(mergeGeometries(holes), goldOf());
    c.earHoles([crown], color.clone().offsetHSL(0, -0.03, -0.06));
  },
  /** A seedling with two round, cupped leaves */
  sprout(c, { sweep, withRim }) {
    const { H } = c.shape, color = c.pickedColor('headColor', '#74bf5c');
    const green = withRim(new THREE.MeshPhysicalMaterial({ color, roughness: 0.55, sheen: 0.5, sheenColor: '#e2f8cf', clearcoat: 0.2 }), 0.5);
    const vein = new THREE.MeshPhysicalMaterial({ color: mix(color, '#f4ffe2', 0.45), roughness: 0.6 });
    const root = c.hang('leaf', new V3(0, H - 0.03, 0)), grow = (geometry, material) => {
      const m = new THREE.Mesh(geometry.translate(0, 0.03 - H, 0), material);
      root.add(m);
      return m;
    };
    const fork = new V3(0.008, H + 0.13, 0.004);
    grow(tubeOf([new V3(0, H - 0.03, 0), new V3(0.016, H + 0.055, 0), fork], 0.02), green);
    [[1, 0.30, 0.13, 0.3], [-1, 0.25, 0.17, -0.25]].forEach(([s, reach, rise, turn]) => {
      const spine = new THREE.CatmullRomCurve3([[0, 0], [0.42, 0.62], [0.78, 0.98], [1, 0.9]].map(([x, y]) => new V3(s * x * reach * Math.cos(turn), y * rise, x * reach * Math.sin(turn) * 0.8).add(fork)));
      const across = new V3(-Math.sin(turn) * s, -0.75, Math.cos(turn)).normalize(); // the blades tip forward, so they show from the front
      grow(petal(sweep, spine, (u) => (0.012 + reach * 0.34 * Math.sin(Math.PI * Math.min(1, u * 0.90 + 0.02)) ** 0.72 * (1 - 0.22 * u)) * Math.sqrt(Math.max(0, 1 - clamp((u - 0.70) / 0.30, 0, 1) ** 2.2)) + 0.0006, across, 0.017, 0.3), green).castShadow = true;
      grow(tubeOf(Array.from({ length: 9 }, (_, i) => spine.getPoint(0.06 + i * 0.095).add(new V3(0, 0.008, 0.012))), 0.006), vein);
    });
  },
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
  /** A dotted kerchief: one piece of cloth, rolled at the neck, falling to a soft point in front and tied behind */
  bandana(c, { sweep, withRim, layer, bulk }) {
    const main = c.pickedColor('neckColor', c.suitingColor()), trim = mix(main, '#fff7ea', 0.86);
    const line = neckline(c.faceY - 0.335, 0.15);
    const inside = bulk > 0.1; // under an open jacket it is a small neckerchief; over a jumper it lies on the wool
    const wide = inside ? 0.62 : 1.42;
    const long = Math.min(inside ? 0.25 : 0.40, c.faceY - 0.335 - (layer ? 0.24 : 0.14)); // on a short body the point stops above the floor, and above a shirt's hem
    const fall = (phi) => {
      const x = Math.min(1, Math.abs(phi) / wide);
      const point = 1 - (Math.sqrt(x * x + 0.012) - 0.11) / 0.9; // rounded, not a spike
      return 0.075 + (long - 0.075) * clamp(point, 0, 1) ** 1.25;
    };
    // s = how far down the cloth, off = how far from the body
    const at = (phi, s, out, more = 0) => {
      const front = 1 - smoothstep(Math.abs(phi), 0.9, 1.7);
      const roll = 0.034 * Math.sqrt(Math.max(0, 1 - ((s - 0.034) / 0.036) ** 2));
      const folds = (0.010 * Math.cos(phi * 7.5) + 0.006 * Math.cos(phi * 13 + 0.8)) * front * smoothstep(s, 0.05, 0.12) * (1 - 0.55 * smoothstep(s, 0.15, 0.4));
      return c.surface(line(phi) - s, phi, (inside ? 0.02 : lerp(layer, bulk + (bulk > 0.05 ? 0.012 : 0), smoothstep(s, 0.02, 0.13))) + more + Math.max(roll, 0.016 + folds) - 0.012 * (1 - smoothstep(s, 0, 0.012)), out);
    };
    const cloth = c.clothMaterial(dotted(main, trim), '#ffffff', { roughness: 0.86, sheen: 0.45, bumpMap: c.tex.fuzz, bumpScale: 0.15, sheenColor: mix(main, '#ffffff', 0.4) });
    const sheet = sweep((u, v, out) => {
      const phi = (u - 0.5) * TAU;
      return at(phi, fall(phi) * v ** 1.25, out);
    }, 168, 34, true);
    const p = sheet.attributes.position, uv = sheet.attributes.uv, r = c.radiusAt(c.faceY - 0.45);
    for (let i = 0; i < p.count; i++) uv.setXY(i, ((uv.getX(i) - 0.5) * TAU * r) / 0.17, p.getY(i) / 0.17);
    add(c, sheet, withRim(cloth, 0.4)).castShadow = true;
    // a light ribbon sewn along the lower edge
    const hem = add(c, sweep((u, v, out) => {
      const phi = (u - 0.5) * TAU, a = v * TAU;
      return at(phi, fall(phi) - 0.010 + 0.0165 * Math.cos(a), out, 0.004 + 0.007 * Math.sin(a));
    }, 200, 12, true), withRim(c.clothMaterial(null, trim, { roughness: 0.85, bumpScale: 0.1 }), 0.3));
    hem.castShadow = true;
    // the knot behind, with two short ends
    const plain = withRim(c.clothMaterial(null, main, { roughness: 0.86, bumpScale: 0.15 }), 0.4);
    const y = line(Math.PI) - 0.036, knot = new THREE.Group();
    knot.add(new THREE.Mesh(sphereGeo(1, 24, 18).scale(0.058, 0.05, 0.045), plain));
    for (const s of [-1, 1]) knot.add(new THREE.Mesh(petal(sweep, new THREE.CatmullRomCurve3([new V3(s * 0.02, 0, 0), new V3(s * 0.085, -0.012, 0.012), new V3(s * 0.155, -0.07, -0.012)]), (u) => 0.016 + 0.05 * Math.sin(Math.PI * Math.min(1, u * 0.93)) ** 0.8, new V3(s * 0.35, 1, 0).normalize(), 0.010), plain));
    c.surface(y, Math.PI, 0.04 + layer, knot.position);
    c.orientOn(knot, y, Math.PI);
    c.acc.add(knot);
  },
  /** A smart tie: a soft white collar with two points, a full knot, and a padded striped blade on the tummy */
  tie(c, { sweep, withRim, layer, bulk }) {
    const main = c.pickedColor('neckColor', c.suitingColor()), light = mix(main, '#fff6e8', 0.72);
    const y0 = c.faceY - 0.365, line = neckline(y0, 0.13);
    const cotton = withRim(c.clothMaterial(null, '#fdf8f0', { roughness: 0.88, sheen: 0.5, bumpScale: 0.12 }), 0.35);
    // the collar folds over: rolled at the top, its lower edge drops to a rounded point either side of the knot
    const gap = 0.065, fall = (p) => 0.068 + 0.086 * smoothstep(p, gap, 0.25) * (1 - smoothstep(p, 0.26, 0.60)) ** 1.6;
    add(c, sweep((u, v, out) => {
      const p = lerp(gap, TAU - gap, u), side = p > Math.PI ? TAU - p : p, a = -v * TAU;
      const end = Math.sqrt(clamp(Math.min(side - gap, 0.05) / 0.05, 0, 1)); // soft at the opening
      const s = Math.sin(a), k = Math.sign(s) * Math.abs(s) ** 0.8, h = fall(side) / 2 * (0.45 + 0.55 * end);
      const y = line(p) + 0.036 - h + h * k, low = 0.5 - 0.5 * k;
      return c.surface(y, p, layer + 0.022 + 0.016 * low + 0.012 * Math.cos(a) * (0.35 + 0.65 * end), out);
    }, 260, 20), cotton).castShadow = true;

    // both parts of the tie: `wide` is half the width on its way down, `deep` how plump it is
    const striped = (geometry) => {
      const p = geometry.attributes.position, uv = geometry.attributes.uv;
      for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / 0.145, p.getY(i) / 0.145);
      return geometry;
    };
    const silk = withRim(new THREE.MeshPhysicalMaterial({ map: slanted(main, light), roughness: 0.58, sheen: 0.7, sheenRoughness: 0.4, sheenColor: mix(main, '#ffffff', 0.5), clearcoat: 0.12, clearcoatRoughness: 0.6, side: THREE.DoubleSide }), 0.4);
    const plain = withRim(new THREE.MeshPhysicalMaterial({ color: main.clone().offsetHSL(0, 0.02, -0.03), roughness: 0.58, sheen: 0.7, sheenRoughness: 0.4, sheenColor: mix(main, '#ffffff', 0.5), clearcoat: 0.12, side: THREE.DoubleSide }), 0.4);
    const pad = (from, long, wide, deep, off) => sweep((u, v, out) => {
      const a = -v * TAU, w = wide(u), x = w * Math.sign(Math.cos(a + Math.PI / 2)) * Math.abs(Math.cos(a + Math.PI / 2)) ** 0.85;
      const y = from - long * u, r = Math.max(0.25, c.radiusAt(y));
      return c.surface(y, x / r, off(u) + deep(u) * Math.sin(a + Math.PI / 2), out);
    }, 48, 28);
    // on a short or round body the blade stops above the tummy's curve under it
    const start = y0 - 0.055, long = clamp(start - (bulk > 0.1 ? 0.24 : 0.18) * c.shape.H, 0.24, bulk > 0.1 ? 0.40 : 0.50);
    const on = (u) => lerp(layer, bulk, smoothstep(u, 0, 0.35));
    add(c, striped(pad(start, long, (u) => (0.044 + 0.068 * smoothstep(u, 0, 0.80) ** 0.9) * Math.sqrt(Math.max(0, 1 - clamp((u - 0.80) / 0.20, 0, 1) ** 1.35)), (u) => 0.020 * Math.sqrt(Math.max(0, 1 - smoothstep(u, 0.85, 1))) + 0.001, (u) => on(u) + 0.030 + 0.010 * Math.sin(Math.PI * u))), silk).castShadow = true;
    const round = (u) => Math.max(0, 1 - Math.abs(2 * u - 1) ** 3.4) ** 0.5;
    add(c, pad(y0 + 0.050, 0.138, (u) => (0.080 - 0.030 * u) * round(u), (u) => 0.040 * round(u), () => layer + 0.046), plain).castShadow = true;
  },
  /** A chunky knitted scarf: loose folds round the neck, and two ends that hang from under them with pompoms */
  scarf(c, { sweep, withRim, layer: neck, bulk }) {
    const layer = lerp(neck, bulk, 0.8);
    const main = c.pickedColor('neckColor', c.suitingColor()), cream = mix(main, '#fff6e8', 0.88), soft = mix(main, '#fff1dc', 0.42);
    const line = neckline(c.faceY - 0.41, 0.15), far = c.detail === 'tiny';
    // cloth, not a ring: the folds run at a slant and cross from edge to edge as they go round
    const wrap = (down, tilt, tall, deep, turns, phase) => sweep((u, v, out) => {
      const phi = u * TAU, a = -v * TAU, front = 0.5 + 0.5 * Math.cos(phi);
      const arms = smoothstep(Math.abs(Math.sin(phi)), 0.8, 0.98);
      const y = line(phi) - down - tilt * Math.sin(phi + 0.5) - 0.035 * front ** 3;
      const side = Math.cos(a), k = Math.sign(side) * Math.abs(side) ** 0.7, h = tall * (0.92 + 0.12 * Math.sin(phi * 2 + phase) + 0.10 * front);
      const s = Math.sin(a);
      const folds = side > 0 ? side ** 0.5 * (0.036 * Math.cos(s * 4.4 + phi * turns + phase) + 0.013 * Math.cos(s * 7.5 - phi * (turns + 1) + phase * 2)) : 0;
      return c.surface(y + h * s, phi, layer * 0.85 + Math.max(-0.01, (deep * (0.38 + 0.62 * k) + folds) * (1 - 0.42 * arms)), out);
    }, far ? 100 : 208, far ? 22 : 40, true, (u, v) => {
      const s = Math.sin(-v * TAU), side = Math.cos(v * TAU), phi = u * TAU;
      const fold = 0.5 + 0.5 * Math.cos(s * 4.4 + phi * turns + phase);
      return main.clone().multiplyScalar((0.80 + 0.20 * smoothstep(side, -0.3, 0.6)) * (0.80 + 0.22 * fold));
    });
    const yarn = chunky(c, withRim, main, 31, 4);
    add(c, wrap(0.088, 0.030, 0.086, 0.088, 2, 2.4), yarn).castShadow = true;
    add(c, wrap(-0.030, -0.028, 0.098, 0.108, -1, 0.5), yarn).castShadow = true;

    // the ends come out from under the folds, a little apart, one longer than the other
    const phi0 = 0.40, top = line(phi0) + 0.03, end = chunky(c, withRim, main, 3.4, 2.8), balls = [];
    [{ side: -0.105, drift: -0.12, len: 0.60, wide: 0.112, off: 0.140 }, { side: 0.10, drift: 0.15, len: 0.50, wide: 0.106, off: 0.122 }].forEach((t) => {
      const len = Math.min(t.len, top - 0.20);
      const at = (u, x, off, out) => {
        const y = top - u * len;
        return c.surface(y, phi0 + t.side + t.drift * (len / t.len) * u * u + x / Math.max(0.3, c.radiusAt(y)), t.off * (0.62 + 0.38 * smoothstep(u, 0.05, 0.26) - 0.20 * smoothstep(u, 0.4, 1)) + layer * 0.75 + off, out);
      };
      const strip = sweep((u, v, out) => {
        const a = -v * TAU, w = t.wide * (0.80 + 0.20 * smoothstep(u, 0.1, 0.6)), cs = Math.cos(a), sn = Math.sin(a);
        const x = Math.sign(cs) * Math.abs(cs) ** 0.6;
        const round = u > 0.97 ? 0.8 : 1;
        return at(u, w * x * round, -0.024 * round * Math.sign(sn) * Math.abs(sn) ** 0.7 + 0.012 * Math.cos(x * 4.4 + 0.6) * (1 - 0.6 * u) + 0.007 * Math.sin(u * 6), out);
      }, far ? 48 : 90, far ? 20 : 32, false, (u, v) => {
        const k = 1.02 + 0.13 * Math.cos(Math.cos(v * TAU) * 4.4 + 0.6);
        const stripe = u > 0.92 ? main : u > 0.80 ? cream : u > 0.73 ? main : u > 0.61 ? cream : main;
        return stripe.clone().multiplyScalar(stripe === cream ? 1.08 : k);
      }), uv = strip.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), 1 - uv.getX(i)); // the stitches hang down the length
      add(c, strip, end).castShadow = true;
      // each end is gathered along its hem into three little pompoms
      for (const k of [-1, 0, 1]) {
        const p = at(1.03 + (k ? 0 : 0.03), k * t.wide * 0.74, 0.004, new V3());
        balls.push([fluffBall(0.05, 90).rotateY(k + t.side * 9).translate(p.x, p.y, p.z), k ? cream : soft]);
      }
    });
    for (const color of [cream, soft]) add(c, mergeGeometries(balls.filter((b) => b[1] === color).map((b) => b[0])), woolOf(c, withRim, color)).castShadow = true;
  },
  /** A cape that hangs from the shoulders to the floor behind, with a soft rolled collar and a gold button */
  cape(c, { sweep, withRim, textileMap, layer }) {
    const main = c.pickedColor(c.opts.capeColor ? 'capeColor' : 'neckColor', c.suitingColor()), dark = main.clone().offsetHSL(0, 0.03, -0.07);
    const { H } = c.shape, line = neckline(c.faceY - 0.37, 0.50), bottom = 0.10 * H;
    // gathered at the shoulders, opening into round folds towards the floor
    const foldAt = (across) => Math.cos(across * Math.PI * 5) * (0.8 + 0.2 * Math.cos(across * 7 + 1));
    const drape = (u, v, out) => {
      const across = (v - 0.5) * 2, turn = across * (1.12 + 0.26 * smoothstep(u, 0, 0.7)), phi = Math.PI + turn;
      const top = line(phi) - 0.01, wave = foldAt(across);
      const y = lerp(top, bottom + 0.05 * across * across, u) + 0.016 * wave * u * u;
      const under = Math.max(c.radiusAt(y), c.radiusAt(clamp(0.44 * H, y, top))); // it falls straight from the widest part
      const r = under + 0.030 + layer + 0.055 * u + (0.016 + 0.088 * u) * (0.5 + 0.5 * wave);
      return out.set(r * Math.sin(phi), y, r * Math.cos(phi));
    };
    const hinge = line(Math.PI), cloak = c.hang('cape', new V3(0, hinge, 0));
    const sew = (geometry, material) => {
      const m = new THREE.Mesh(geometry.translate(0, -hinge, 0), material);
      cloak.add(m);
      return m;
    };
    const twill = { bumpMap: textileMap('twill'), bumpScale: 0.2, roughness: 0.74, sheen: 0.75, sheenRoughness: 0.42, sheenColor: mix(main, '#ffffff', 0.4) };
    sew(sweep(drape, 44, 110, false, (u, v) => main.clone().multiplyScalar(0.88 + 0.17 * foldAt((v - 0.5) * 2) * (0.5 + 0.5 * u))), withRim(c.clothMaterial(null, '#ffffff', { ...twill, vertexColors: true }), 0.4)).castShadow = true;
    // a rounded hem down both sides and along the floor
    const edge = [];
    for (let i = 1; i <= 16; i++) edge.push(drape(i / 16, 0, new V3()));
    for (let i = 1; i <= 60; i++) edge.push(drape(1, i / 60, new V3()));
    for (let i = 15; i >= 1; i--) edge.push(drape(i / 16, 1, new V3()));
    sew(tubeOf(edge, 0.0135), withRim(new THREE.MeshPhysicalMaterial({ color: '#efbd55', roughness: 0.42, metalness: 0.25, sheen: 0.4 }), 0.35));
    // small stars of gold thread, thicker towards the floor
    const near = new V3(), aside = new V3(), facing = new V3(), at = new THREE.Matrix4(), stars = [];
    [[0.26, 0.40, 0.030], [0.34, 0.63, 0.036], [0.50, 0.24, 0.036], [0.47, 0.50, 0.056], [0.55, 0.76, 0.034], [0.69, 0.37, 0.042], [0.72, 0.63, 0.046], [0.80, 0.14, 0.034], [0.84, 0.50, 0.036], [0.83, 0.86, 0.040], [0.90, 0.28, 0.030], [0.91, 0.73, 0.030]].forEach(([u, v, r], i) => {
      const p = drape(u, v, new V3());
      aside.copy(drape(u, v - 0.006, near)).sub(p).normalize();
      const down = drape(u + 0.01, v, near).sub(p).normalize();
      facing.crossVectors(down, aside).normalize();
      if (facing.x * p.x + facing.z * p.z < 0) facing.negate();
      const up = down.negate(), right = new V3().crossVectors(up, facing);
      at.makeBasis(right, up, facing).setPosition(p.addScaledVector(facing, 0.004));
      stars.push(pillow(starShape(r), 0.010, 40).rotateZ(((i * 0.7) % 1) - 0.4).applyMatrix4(at));
    });
    sew(joined(stars), withRim(new THREE.MeshPhysicalMaterial({ color: '#ffd062', roughness: 0.5, metalness: 0.2, sheen: 0.5 }), 0.4));
    add(c, sweep((u, v, out) => {
      const phi = u * TAU, a = -v * TAU, behind = smoothstep(Math.abs(phi - Math.PI), Math.PI, 1.2);
      const tall = lerp(0.026, 0.062, behind), deep = lerp(0.032, 0.062, behind);
      return c.surface(line(phi) + tall * Math.sin(a), phi, layer + Math.max(-0.006, deep * (0.45 + 0.55 * Math.cos(a))), out);
    }, 128, 18, true), withRim(c.clothMaterial(null, dark, twill), 0.45)).castShadow = true;
    const button = new THREE.Group(), gold = goldOf();
    button.add(new THREE.Mesh(sphereGeo(1, 28, 18).scale(0.058, 0.058, 0.026), gold), new THREE.Mesh(torusGeo(0.044, 0.0085, 10, 32).translate(0, 0, 0.018), gold));
    c.surface(line(0), 0, 0.036 + layer, button.position);
    c.orientOn(button, line(0), 0);
    c.acc.add(button);
  },
  /** A little backpack with two straps that go round the arms */
  backpack(c, { sweep, withRim, textileMap, bulk: layer }) {
    const { H } = c.shape;
    const main = c.pickedColor('neckColor', '#e2574c');
    const weave = { bumpMap: textileMap('twill'), bumpScale: 0.24, roughness: 0.82, sheen: 0.35 };
    const cloth = withRim(c.clothMaterial(null, main, weave), 0.4);
    const lidCloth = withRim(c.clothMaterial(null, main.clone().offsetHSL(0.012, 0.02, 0.055), weave), 0.4);
    const dark = c.clothMaterial(null, main.clone().multiplyScalar(0.62), weave), cream = c.clothMaterial(null, '#fff1dc', { roughness: 0.85, bumpScale: 0.1 });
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
    const pocket = put(box(wide * 0.68, tall * 0.42, deep * 0.42), lidCloth);
    pocket.position.set(0, -tall * 0.42, deep * 0.98);
    // a small pocket at each side, gathered at its top, with something in it
    for (const s of [-1, 1]) {
      const side = put(box(deep * 0.66, tall * 0.46, deep * 0.42, 0.14), lidCloth);
      side.position.set(s * wide * 0.99, -tall * 0.42, 0);
      side.rotation.y = s * Math.PI / 2;
      const band = put(torusGeo(1, 0.13, 8, 28).scale(deep * 0.43, deep * 0.64, 0.075), dark);
      band.rotation.x = Math.PI / 2;
      band.position.set(s * wide * 0.99, -tall * 0.08, 0);
    }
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
    }, 36, 36), lidCloth);
    // cord along the lid's edge, stitches inside it, and a stitched line round the pocket
    const lidEdge = (inset) => (t, out) => {
      const x = (t - 0.5) * 2, sx = Math.sign(x) * Math.abs(x) ** 0.9, a = 2.02 - inset * 1.5, round = 1 - 0.17 * Math.abs(x) ** 5;
      const pow = (s, e) => Math.sign(s) * Math.abs(s) ** e;
      return out.set(sx * wide * (1.06 - inset * 0.5), pow(Math.cos(a), 0.6) * tall * 1.055 * round - 0.030 * (1 - x * x) * (1 - inset * 5), pow(Math.sin(a), 0.55) * deep * 1.13 * round + 0.004);
    };
    put(tubeOf(Array.from({ length: 30 }, (_, i) => lidEdge(0)((i + 0.5) / 30, new V3())), 0.0115), cream);
    put(stitches(lidEdge(0.10), 20, 0.0042), cream);
    const front = (t, out) => {
      const a = t * TAU, pow = (s, e) => Math.sign(s) * Math.abs(s) ** e, x = pow(Math.sin(a), 0.5), y = pow(Math.cos(a), 0.55);
      return out.set(x * wide * 0.56, -tall * 0.46 + y * tall * 0.26, deep * (1.405 - 0.05 * x ** 4 - 0.03 * y ** 4));
    };
    put(stitches(front, 34, 0.0040), cream);
    const star = put(pillow(starShape(0.058), 0.020, 50), withRim(new THREE.MeshPhysicalMaterial({ color: '#ffd062', roughness: 0.6, sheen: 0.6 }), 0.4));
    star.position.set(0, -tall * 0.50, deep * 1.395);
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
    // a leather collar with a row of stitches along each edge, and a buckle at the side
    const wide = 0.078, gold = goldOf(), along = (phi, v, off) => c.surface(y + 0.05 * (0.5 - 0.5 * Math.cos(phi)) + (v - 0.5) * wide, phi, 0.006 + layer + off);
    strap(y, 0.05, wide, 0.006, c.clothMaterial(null, main, { roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.4, bumpScale: 0.14 }));
    const seams = new Thread(0.0052);
    for (const v of [0.17, 0.83]) seams.along((t, out) => out.copy(along(t * TAU, v, 0.0055)), (t) => c.normalAt(y, t * TAU).clone(), TAU * c.radiusAt(y), { every: 0.062, part: 0.6 });
    c.acc.add(new THREE.Mesh(seams.done(), new THREE.MeshStandardMaterial({ color: '#ffeed8', roughness: 0.9 })));
    const at = -0.72, half = 0.052 / c.radiusAt(y), frame = [[-1, -0.35], [-1, 1.35], [1, 1.35], [1, -0.35]].flatMap(([a, v], i, all) => { const [b, w] = all[(i + 1) % 4]; return [0.12, 0.5, 0.88].map((k) => along(at + half * lerp(a, b, k), lerp(v, w, k), 0.016)); });
    c.acc.add(new THREE.Mesh(joined([tubeGeo(new THREE.CatmullRomCurve3(frame, true), 60, 0.0088, 9, true), tubeGeo(new THREE.CatmullRomCurve3([along(at - half, 0.5, 0.016), along(at, 0.5, 0.022), along(at + half, 0.5, 0.018)]), 12, 0.0062, 7),
      ...[0.13, 0.20, 0.27].map((d) => { const p = along(at + d, 0.5, 0.007); return sphereGeo(0.0088, 10, 7).translate(p.x, p.y, p.z); })]), gold));
    const r = 0.082, bell = c.hang('bob', c.surface(y - 0.098, 0, r * 0.80 + layer).add(new V3(0, r + 0.02, 0)));
    const body = new THREE.Group();
    body.position.y = -r - 0.02;
    bell.add(body);
    const put = (g, m) => {
      const o = new THREE.Mesh(g, m);
      body.add(o);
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
