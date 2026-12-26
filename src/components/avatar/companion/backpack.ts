// Home: hollo-engine, characters/backpack.ts. Change it there; the app and the games bring it over.
// (c) 2026 The Hollo authors. All rights reserved: see LICENSE-CHARACTERS.md in Hollo.
// @ts-nocheck: plain JS on the Companion's own rig, like moreWear.ts
/**
 * The backpack: a soft round bag that hugs the back, with a lid that folds over it, leather straps with buckles, a pocket
 * with a star, a bottle and a magnet in the side pockets, and a small Hollo that swings from it.
 *
 * Everything is drawn in the bag's own space: x across, y up, z away from the back.
 */
import * as THREE from 'three';
import { capsuleGeo, sphereGeo, torusGeo, tubeGeo } from './geo';
import { joined, pillow, starShape, tinted } from './trims';

const TAU = Math.PI * 2, V3 = THREE.Vector3, M4 = THREE.Matrix4, { lerp, smoothstep, clamp } = THREE.MathUtils;
const pow = (s, e) => Math.sign(s) * Math.abs(s) ** e;
/** How square it is: 1 would be an egg */
const SX = 0.80, SY = 0.80, SZ = 0.82;
const WIDE = 0.345, TALL = 0.335, DEEP = 0.185;
/** The bag bends round the back */
const bend = (p) => { p.z -= 0.34 * p.x * p.x; return p; };
/** A soft box, a little fuller at the bottom. a goes round it (0 = front), b from the bottom (-PI/2) to the top; k makes it bigger all over */
const soft = (w, h, d, sag = 0.10) => (a, b, k, out) => {
  const y = pow(Math.sin(b), SY), c = Math.max(0, Math.cos(b)) ** 0.56, full = 1 + sag * (0.5 - 0.5 * y);
  return out.set(pow(Math.sin(a), SX) * c * (w + k) * full, y * (h + k), pow(Math.cos(a), SZ) * c * (d + k) * full);
};
/** Even steps round a soft box, so that its corners get as many points as its sides */
const round = (u) => u * TAU - 0.08 * Math.sin(u * TAU * 4);

/** A reddish body: a red thing would drown on it */
export const onRed = (base) => { const q = base.getHSL({}); return q.s > 0.3 && (q.h > 0.92 || q.h < 0.075); };

export function buildBackpack(c, { sweep, withRim, textileMap, bulk: layer }) {
  const { H } = c.shape, main = c.pickedColor('neckColor', onRed(c.base) ? '#2b8c97' : '#e2574c'), tone = (h, s, l) => main.clone().offsetHSL(h, s, l), P = new V3(), Q = new V3();
  const twill = { bumpMap: textileMap('twill'), bumpScale: 0.26, roughness: 0.86, sheen: 0.4 };
  const cloth = withRim(c.clothMaterial(null, main, twill), 0.45), lidCloth = withRim(c.clothMaterial(null, tone(0.010, 0.03, 0.055), twill), 0.45);
  const lists = new Map(), put = (kind, geo, color) => { (lists.get(kind) || lists.set(kind, []).get(kind)).push(color ? tinted(geo, color) : geo); };
  const tan = '#a9683c', dark = '#7d4a2b', cream = '#fff0d8', gold = '#e9b24a';
  const body = soft(WIDE, TALL, DEEP), tube = (pts, r, closed = false, n = 0) => tubeGeo(new THREE.CatmullRomCurve3(pts, closed), n || Math.max(24, pts.length * 3), r, 8, closed);
  /** A place on the front of the bag, k above its cloth */
  const front = (x, y, k = 0) => { const sy = clamp(y / (TALL + k), -0.999, 0.999), b = Math.asin(pow(sy, 1 / SY)), w = Math.cos(b) ** 0.56, full = 1 + 0.10 * (0.5 - 0.5 * sy), s = clamp(Math.abs(x) / (w * (WIDE + k) * full), 0, 0.999) ** (1 / SX); return bend(new V3(x, y, Math.sqrt(1 - s * s) ** SZ * w * (DEEP + k) * full)); };

  // the bag, and a leather shoe under it
  put('cloth', sweep((u, v, out) => bend(body(round(u), (v - 0.5) * Math.PI, 0, out)), 64, 28, true));
  const shoe = -0.70; put('hide', sweep((u, v, out) => bend(body(round(u), lerp(shoe, -Math.PI / 2, v), 0.010, out)), 64, 10, true), dark);
  put('hide', tube(Array.from({ length: 72 }, (_, i) => bend(body(round(i / 72), shoe, 0.006, new V3()))), 0.0125, true), tan);

  // the lid: it covers the top and folds over the front in a wide round tongue
  const rim = (a) => lerp(0.66, -0.085, smoothstep(Math.cos(a), 0.05, 0.93));
  put('lid', sweep((u, v, out) => { const a = round(u); return bend(body(a, lerp(Math.PI / 2, rim(a), v), 0.020, out)); }, 76, 20, true));
  put('soft', tube(Array.from({ length: 96 }, (_, i) => { const a = round(i / 96); return bend(body(a, rim(a), 0.016, new V3())); }), 0.0135, true, 150), cream);
  const seam = (at, n, r = 0.0042) => { for (let i = 0; i < n; i++) { at((i + 0.22) / n, P); at((i + 0.78) / n, Q); const d = Q.clone().sub(P), len = d.length(); if (len > 0.06 || len < 0.004) continue; put('soft', new THREE.CylinderGeometry(r, r, len + r, 5).applyMatrix4(new M4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), d.normalize())).setPosition(P.add(Q).multiplyScalar(0.5))), cream); } };
  seam((t, out) => { const a = round(t); return bend(body(a, rim(a) + 0.10, 0.021, out)); }, 62);

  // the pocket, a small bag of its own: its lid is closed by a golden star
  const PY = -0.172, PZ = front(0, PY).z - 0.022, pocket = soft(0.158, 0.108, 0.088, 0.12), move = (p) => p.add(Q.set(0, PY, PZ)), brim = (a) => lerp(0.55, -0.18, smoothstep(Math.cos(a), 0.1, 0.95));
  put('cloth', sweep((u, v, out) => bend(move(pocket(round(u), (v - 0.5) * Math.PI, 0, out))), 44, 18, true));
  put('lid', sweep((u, v, out) => { const a = round(u); return bend(move(pocket(a, lerp(Math.PI / 2, brim(a), v), 0.010, out))); }, 48, 12, true));
  put('soft', tube(Array.from({ length: 64 }, (_, i) => { const a = round(i / 64); return bend(move(pocket(a, brim(a), 0.008, new V3()))); }), 0.0090, true, 90), cream);
  put('gold', pillow(starShape(0.050), 0.022, 50).translate(0, PY - 0.026, PZ + 0.102), '#ffd062');

  // two leather straps come over the lid; each has a buckle, holes and a loose end
  for (const s of [-1, 1]) {
    const x = s * 0.212, y0 = 0.345, y1 = -0.118, half = 0.0235; put('hide', sweep((u, v, out) => { const q = front(x - (v - 0.5) * 2 * half * (u > 0.94 ? 1 - ((u - 0.94) / 0.06) ** 2 * 0.75 : 1), lerp(y0, y1, u), lerp(0.036, 0.040, u)); q.z += 0.010 * Math.sin(Math.PI * v) ** 0.35 * Math.min(1, u * 12); return out.copy(q); }, 26, 6), tan);
    const by = -0.040, m = new M4().makeTranslation(...front(x, by, 0.040).toArray()).multiply(new M4().makeRotationY(-0.68 * x)), w = 0.034, h = 0.028;
    put('gold', tube([[-w, -h], [-w, h], [w, h], [w, -h]].flatMap(([a, b], i, all) => { const [e, f] = all[(i + 1) % 4]; return [0.14, 0.5, 0.86].map((k) => new V3(lerp(a, e, k), lerp(b, f, k), 0.016)); }), 0.0068, true, 48).applyMatrix4(m), gold);
    put('gold', capsuleGeo(0.0048, 0.040, 4, 8).rotateX(0.22).translate(0, 0.004, 0.022).applyMatrix4(m), gold);
    for (const d of [0.030, 0.052]) put('hide', sphereGeo(0.0052, 8, 6).scale(1, 1, 0.5).translate(0, -d, 0.0125).applyMatrix4(m), '#4c2a17');
    // the side pocket, gathered by a band
    const side = soft(0.066, 0.112, 0.108, 0.14), sx = s * (WIDE + 0.012), sz = -0.012, sy = -0.165, shift = (p) => { p.x += sx; p.y += sy; p.z += sz; return p; };
    put('cloth', sweep((u, v, out) => bend(shift(side(round(u), lerp(-Math.PI / 2, 0.95, v), 0, out))), 36, 14, true)); put('soft', tube(Array.from({ length: 40 }, (_, i) => bend(shift(side(round(i / 40), 0.95, 0.002, new V3())))), 0.0120, true, 60), cream);
  }
  // in one a bottle, in the other a magnet: this is a world of magnets
  const L = -(WIDE + 0.022), R = WIDE + 0.022, bz = -0.012 - 0.34 * R * R;
  put('shine', capsuleGeo(0.054, 0.16, 8, 20).translate(L, -0.035, bz), '#7fd0ea'); put('shine', new THREE.CylinderGeometry(0.0555, 0.0555, 0.028, 22).translate(L, -0.002, bz), '#ffffff'); put('shine', new THREE.CylinderGeometry(0.034, 0.040, 0.044, 20).translate(L, 0.108, bz), '#ff8f5a'); put('shine', torusGeo(0.021, 0.0075, 8, 18).translate(L, 0.138, bz), '#ff8f5a');
put('shine', torusGeo(0.050, 0.0265, 12, 22, Math.PI).rotateZ(Math.PI).rotateY(Math.PI / 2).translate(R, -0.010, bz), '#e8413f'); for (const q of [-1, 1]) { put('shine', new THREE.CylinderGeometry(0.0265, 0.0265, 0.060, 14).translate(R, 0.020, bz + q * 0.050), '#e8413f'); put('gold', new THREE.CylinderGeometry(0.0268, 0.0268, 0.046, 14).translate(R, 0.072, bz + q * 0.050), '#dfe6ee'); put('gold', sphereGeo(0.0268, 14, 8).scale(1, 0.32, 1).translate(R, 0.095, bz + q * 0.050), '#dfe6ee'); }
  // a round handle on top
  put('hide', tube([[-0.066, -0.012, 0], [-0.062, 0.040, 0], [-0.034, 0.070, 0], [0.034, 0.070, 0], [0.062, 0.040, 0], [0.066, -0.012, 0]].map(([x, y, z]) => new V3(x, TALL + 0.018 + y, z - 0.02)), 0.0150), tan);

  const place = new THREE.Object3D(), y = 0.465 * H; c.surface(y, Math.PI, DEEP * 0.50 + layer, place.position); c.orientOn(place, y, Math.PI); place.rotateX(0.10); place.updateMatrix();
  const mats = { cloth, lid: lidCloth, hide: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.52, clearcoat: 0.25, clearcoatRoughness: 0.5 }), soft: withRim(c.clothMaterial(null, '#ffffff', { vertexColors: true, roughness: 0.9, bumpScale: 0.08 }), 0.3), gold: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.27, metalness: 0.4, clearcoat: 0.6 }), shine: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.28, clearcoat: 0.7 }) };
  for (const [k, list] of lists) { const m = new THREE.Mesh(joined(list), mats[k]); m.applyMatrix4(place.matrix); m.castShadow = m.receiveShadow = true; c.acc.add(m); }

  // the small Hollo on a chain: it swings with every step
  const pin = front(0.285, -0.045, 0.030).applyMatrix4(place.matrix), charm = new THREE.Group(), fur = '#ffc861', parts = []; charm.position.copy(pin); charm.quaternion.copy(place.quaternion);
  parts.push(tinted(sphereGeo(0.050, 24, 18).scale(0.94, 1.08, 0.86).translate(0, -0.108, 0.012), fur)); for (const s of [-1, 1]) parts.push(tinted(capsuleGeo(0.0125, 0.036, 6, 12).rotateZ(-s * 0.20).translate(s * 0.021, -0.046, 0.010), fur), tinted(sphereGeo(0.0078, 12, 10).scale(1, 1.45, 0.6).translate(s * 0.0185, -0.102, 0.0545), '#2b1d24'), tinted(sphereGeo(0.0085, 10, 6).scale(1.2, 0.8, 0.3).translate(s * 0.031, -0.118, 0.047), '#ff9d8a'), tinted(sphereGeo(0.013, 10, 8).scale(1, 0.7, 1.2).translate(s * 0.019, -0.160, 0.020), fur));
  parts.push(tinted(tubeGeo(new THREE.CatmullRomCurve3([-1, 0, 1].map((u) => new V3(u * 0.0085, -0.1185 - 0.0045 * (1 - u * u), 0.0545))), 8, 0.0024, 6), '#2b1d24'));
  const doll = new THREE.Mesh(joined(parts), withRim(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.6, sheen: 0.5 }), 0.4)), chain = new THREE.Mesh(joined([torusGeo(0.017, 0.0045, 6, 18).rotateY(0.5), torusGeo(0.0095, 0.0036, 6, 14).translate(0, -0.026, 0), torusGeo(0.0095, 0.0036, 6, 14).rotateY(1.4).translate(0, -0.040, 0.003)]), new THREE.MeshPhysicalMaterial({ color: gold, roughness: 0.27, metalness: 0.4, clearcoat: 0.6 }));
  doll.castShadow = true; charm.add(doll, chain); const rest = charm.quaternion.clone(); charm.userData.sway = { y: 0, move: (o, t, f) => { const go = clamp(f.cape * 2.4, 0, 1); o.quaternion.copy(rest); o.rotateZ(f.side * 3 + (0.05 + 0.42 * go) * Math.sin(t * lerp(1.9, 9.5, go))).rotateX(-0.10 - 0.55 * go * (0.6 + 0.4 * Math.sin(t * 11)) - Math.max(0, f.back) * 2); } }; c.loose.add(charm);

  straps(c, { sweep, withRim, textileMap, bulk: layer }, { cloth: tone(0, 0, -0.07), thread: cream, gold });
}

/** Padded straps for whatever hangs on the back: over the shoulder, down the chest and back under the arm. They lie on the cloth where there is cloth, else on the body. */
export function straps(c, { sweep, withRim, textileMap, bulk: layer }, { cloth, thread, gold }) {
  const { H } = c.shape, arm = (c.shape.arm || 0.45) * H, over = c.clothOver, off = (h, phi) => over ? over(h, phi) : layer, pads = [], seams = [], tabs = [];
  for (const s of [-1, 1]) {
    const line = new THREE.CatmullRomCurve3([[2.86, arm + 0.15], [2.4, arm + 0.205], [1.9, arm + 0.215], [1.45, arm + 0.185], [1.05, arm + 0.105], [0.83, arm - 0.03], [0.93, arm - 0.18], [1.35, arm - 0.265], [2.0, arm - 0.255], [2.80, arm - 0.18]].map(([phi, h]) => new V3(phi, h, 0))), p = new V3(), q = new V3();
    const lie = (u, v, lift, out) => { line.getPoint(u, p); line.getTangent(u, q); const re = c.radiusAt(p.y), len = Math.hypot(q.x * re, q.y) || 1, thin = lerp(1, 0.52, smoothstep(u, 0.56, 0.66)), w = v * 0.047 * thin, h = p.y + (w * q.x * re) / len, phi = p.x - (w * q.y) / len / re; return c.surface(h, s * phi, 0.004 + off(p.y, p.x) + lift * thin, out); };
    pads.push(sweep((u, v, out) => { const a = v * 2 - 1; return lie(u, a, 0.034 * Math.max(0, 1 - a ** 4) ** 0.5, out); }, 84, 8));
    for (const e of [-0.66, 0.66]) for (let i = 0; i < 40; i++) { const u = 0.02 + i * 0.0140, A = lie(u, e, 0.0315, new V3()), B = lie(u + 0.0085, e, 0.0315, new V3()), d = B.clone().sub(A), n = d.length(); seams.push(tinted(new THREE.CylinderGeometry(0.0036, 0.0036, n + 0.003, 5).applyMatrix4(new M4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), d.normalize())).setPosition(A.add(B).multiplyScalar(0.5))), thread)); }
    const u = 0.61, loop = []; for (const [a, b] of [[-1.25, -1], [1.25, -1], [1.25, 1], [-1.25, 1]]) loop.push(lie(u + b * 0.014, a * 0.9, 0.040, new V3())); tabs.push(tubeGeo(new THREE.CatmullRomCurve3(loop.flatMap((a, i) => [0.12, 0.5, 0.88].map((k) => a.clone().lerp(loop[(i + 1) % 4], k))), true), 48, 0.0070, 8, true));
  }
  const add = (list, mat) => { const m = new THREE.Mesh(joined(list), mat); m.castShadow = m.receiveShadow = true; c.acc.add(m); }; add(pads, withRim(c.clothMaterial(null, cloth, { bumpMap: textileMap('twill'), bumpScale: 0.26, roughness: 0.86, sheen: 0.4, side: THREE.DoubleSide }), 0.4)); add(seams, withRim(c.clothMaterial(null, '#ffffff', { vertexColors: true, roughness: 0.9, bumpScale: 0.08 }), 0.3)); add(tabs, new THREE.MeshPhysicalMaterial({ color: gold, roughness: 0.27, metalness: 0.4, clearcoat: 0.6 }));
}
