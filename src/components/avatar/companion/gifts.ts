// Home: hollo-engine, characters/gifts.ts. Change it there; the app and the games bring it over.
// (c) 2026 The Hollo authors. All rights reserved: see LICENSE-CHARACTERS.md in Hollo.
// @ts-nocheck: plain JS like the rest of the wardrobe's builders
/**
 * Things to wear that come as gifts for all the games together: a rainbow hat with a pompom, rain boots with wings, and a backpack made of magnetic tiles.
 * What the other gifts are, and which game opens them: src/play/gifts.js.
 */
import * as THREE from 'three';
import { sphereGeo, steps, torusGeo, tubeGeo } from './geo';
import { joined, tinted, woolEnds } from './trims';
import { straps } from './backpack';

const TAU = Math.PI * 2, V2 = THREE.Vector2, V3 = THREE.Vector3, M4 = THREE.Matrix4, { lerp, clamp } = THREE.MathUtils;
/** The colours of the tiles, in the order of a rainbow */
export const RAINBOW = ['#f0483e', '#ff962e', '#ffd02e', '#5fc34a', '#2f9fec', '#8a4fdc'];

/** A knitted hat in six stripes, with a violet cuff and a pompom that holds all the colours */
export function rainbowHat(c, own, { sweep, withRim, textileMap, H, add }) {
  const y0 = Math.max(c.faceY + .27, .74 * H), r0 = c.radiusAt(y0), top = H + .085, hues = RAINBOW.slice(0, 5).reverse().map((k) => new THREE.Color(k).multiplyScalar(.86)), cuffH = .17; // from the cuff up: blue, green, yellow, orange, red
  const wool = (k) => withRim(c.clothMaterial(null, '#ffffff', { vertexColors: true, bumpMap: textileMap('sweater-knit'), bumpScale: k, roughness: .95, sheen: .12, sheenRoughness: .6 }), .2);
  const shape = (a, v, out) => { const th = v * Math.PI / 2, rib = 1 + .018 * Math.cos(a * 22) * Math.sin(Math.PI * Math.min(1, v * 1.15)), y = y0 + (top - y0) * Math.sin(th) ** .92, r = Math.max(y < H ? c.radiusAt(y) + .040 : 0, (r0 + .020) * Math.cos(th) ** .72) * rib; return out.set(r * Math.sin(a), y, r * Math.cos(a)); };
  // every stripe is a piece of its own, so that the colours meet in a clean line. The first begins where the cuff ends
  const from = .10, crowns = hues.map((k, i) => add(sweep((u, v, out) => shape(u * TAU, lerp(i ? lerp(from, .93, i / 5) : 0, i === 4 ? 1 : lerp(from, .93, (i + 1) / 5), v), out), 176, i === 4 ? 9 : 8, true, () => k), wool(.34)));
  add(sweep((u, v, out) => {
    const a = u * TAU, t = v * TAU, rib = Math.abs(Math.cos(a * 30)) ** .7, half = Math.sin(t), y = y0 + .045 + Math.sign(half) * Math.abs(half) ** .72 * cuffH / 2, k = Math.cos(t), far = Math.max(c.radiusAt(y) + .034, r0 + .008), r = far + Math.sign(k) * Math.abs(k) ** .72 * .036 + (k > 0 ? .009 * rib * k : 0);
    return out.set(r * Math.sin(a), y, r * Math.cos(a));
  }, 360, 18, true, () => own), wool(.12));
  // the pompom: threads of every colour, each colour on its own side
  const R = .150, ball = sphereGeo(R * .86, 40, 28), n = ball.attributes.position, way = new V3(), hue = new THREE.Color(), hueAt = (p) => { const k = ((Math.atan2(p.x, p.z) / TAU + 1 + .22 * p.y / R) % 1) * 6, i = Math.floor(k); return hue.set(RAINBOW[i % 6]).lerp(new THREE.Color(RAINBOW[(i + 1) % 6]), k - i); };
  const paint = (g) => { const p = g.attributes.position, l = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { way.fromBufferAttribute(p, i); hueAt(way); hue.multiplyScalar(lerp(.72, 1.12, clamp((way.length() / R - .8) / .35, 0, 1))); l.set([hue.r, hue.g, hue.b], i * 3); } g.setAttribute('color', new THREE.BufferAttribute(l, 3)); return g; };
  for (let i = 0; i < n.count; i++) { way.fromBufferAttribute(n, i); way.multiplyScalar(1 + .045 * Math.sin(way.x * 90) * Math.sin(way.y * 84 + 1) * Math.sin(way.z * 88 + 2)); n.setXYZ(i, way.x, way.y, way.z); } ball.computeVertexNormals();
  const ends = woolEnds(620, (t, k, at, out) => { const y = 1 - 2 * t, r = Math.sqrt(1 - y * y), a = k * TAU; out.set(r * Math.cos(a), y, r * Math.sin(a)); at.copy(out).multiplyScalar(R * .82); }, .052, .0115, .5);
  const fluff = withRim(c.clothMaterial(null, '#ffffff', { vertexColors: true, roughness: 1, sheen: .4, side: THREE.DoubleSide }), .3); for (const g of [ball, ends]) add(paint(g).translate(0, top + .098, 0), fluff);
  c.earHoles(crowns, hues[0].clone().multiplyScalar(.8));
}

/**
 * A magnetic tile on any surface: a frame of strong colour with a clear pane inside, a little lower. `at(x, y, up)` gives the place on the surface, `up` above it.
 * It is made of closed rings that follow the outline inwards, so it bends with whatever it lies on.
 */
function tile(corners, color, at, { up = .020, frame = .034, gap = .004 } = {}) {
  const mid = corners.reduce((a, p) => a.add(p), new V2()).multiplyScalar(1 / corners.length), size = corners.length;
  let near = 1e9; corners.forEach((p, i) => { const q = corners[(i + 1) % size], d = q.clone().sub(p), l = d.length(); near = Math.min(near, Math.abs(d.x * (mid.y - p.y) - d.y * (mid.x - p.x)) / l); });
  // round corners, then even steps along every side
  const line = []; corners.forEach((p, i) => { const a = corners[(i + size - 1) % size], b = corners[(i + 1) % size], ra = Math.min(.30, .022 / p.distanceTo(a)), rb = Math.min(.30, .022 / p.distanceTo(b)), s = p.clone().lerp(a, ra), e = p.clone().lerp(b, rb), n = steps(4, 2); for (let k = 0; k <= n; k++) { const t = k / n; line.push(s.clone().multiplyScalar((1 - t) ** 2).addScaledVector(p, 2 * t * (1 - t)).addScaledVector(e, t * t)); } const next = b.clone().lerp(p, Math.min(.30, .022 / p.distanceTo(b))), m = steps(6, 2); for (let k = 1; k < m; k++) line.push(e.clone().lerp(next, k / m)); });
  const k = (d) => Math.max(.05, 1 - d / near), strong = new THREE.Color(color), clear = strong.clone().lerp(new THREE.Color('#ffffff'), .10), shine = strong.clone().lerp(new THREE.Color('#ffffff'), .30), deep = strong.clone().multiplyScalar(.62);
  const rings = [[k(gap), -.012, deep], [k(gap), up * .55, strong], [k(gap + up * .35), up, strong], [k(frame * .85), up, strong], [k(frame), up * .45, deep], [k(frame), up * .45, clear], [k(frame) * .55, up * .62, clear], [.001, up * .66, shine]];
  const n = line.length, P = [], C = [], I = [], q = new V2(), o = new V3();
  rings.forEach(([s, h, col], r) => { for (const p of line) { q.copy(p).sub(mid).multiplyScalar(s).add(mid); at(q.x, q.y, h, o); P.push(o.x, o.y, o.z); C.push(col.r, col.g, col.b); } if (r && r !== 5) for (let i = 0; i < n; i++) { const a = (r - 1) * n + i, b = (r - 1) * n + (i + 1) % n; I.push(a, b, a + n, b, b + n, a + n); } });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(P.length / 3 * 2), 2)); g.setIndex(I); g.computeVertexNormals(); return g;
}

/** A backpack built of magnetic tiles, like everything in the world of Hollo. x across, y up, z away from the back */
export function buildTilePack(c, kit) {
  const { withRim, bulk: layer } = kit, { H } = c.shape, W = .315, LOW = -.335, ROOF = .335, DEEP = .285, violet = '#8a4fdc', [red, orange, yellow, green, blue, purple] = RAINBOW, list = [], P = (l) => l.map(([x, y]) => new V2(x, y));
  const put = (corners, color, at, more) => list.push(tile(P(corners), color, at, more));
  // the outline: straight sides and a round roof. s runs along it, from the bottom right over the top to the bottom left
  const arch = .10, rr = W, side = arch - LOW, bow = Math.PI * rr * (ROOF - arch) / rr * .86, bend = (p) => { p.z -= .30 * p.x * p.x; return p; }, out2 = (s, up, o) => { // s in 0..1 a side, 1..2 the roof, 2..3 the other side
    if (s < 1) return o.set(W + up, lerp(LOW, arch, s), 0); if (s > 2) return o.set(-W - up, lerp(arch, LOW, s - 2), 0); const a = (s - 1) * Math.PI, sx = Math.cos(a), sy = Math.sin(a), e = .72; return o.set(Math.sign(sx) * Math.abs(sx) ** e * (W + up), arch + sy ** e * (ROOF - arch + up), 0); };
  const rim = (s, z, up, o) => { out2(s, up, o); o.z = z; return bend(o); }, face = (x, y, up, o) => bend(o.set(x, y, DEEP + up)), roofAt = (x) => arch + (ROOF - arch) * (1 - Math.min(1, Math.abs(x) / W) ** (1 / .72 * 2)) ** .36;
  // inside there is one dark block, so that the tiles stand out and nothing shows between them
  { const s = new THREE.Shape(Array.from({ length: 61 }, (_, i) => { const p = out2(i / 20, -.004, new V3()); return new V2(p.x, p.y); })), g = new THREE.ExtrudeGeometry(s, { depth: DEEP - .004, bevelEnabled: false, curveSegments: 4 }), p = g.attributes.position, o = new V3(); for (let i = 0; i < p.count; i++) { bend(o.fromBufferAttribute(p, i)); p.setXYZ(i, o.x, o.y, o.z); } g.computeVertexNormals(); list.push(tinted(g, '#43307a')); }
  // the sides and the roof
  [[0, .52, blue], [.52, 1, green], [1, 1.34, purple], [1.34, 1.66, yellow], [1.66, 2, orange], [2, 2.48, red], [2.48, 3, blue]].forEach(([a, b, k]) => put([[a, 0], [b, 0], [b, 1], [a, 1]], k, (s, z, up, o) => rim(s, lerp(.012, DEEP - .006, z), up, o), { frame: .13, gap: .012 }));
  // the front above the pocket: a tile in the middle, and a pair of triangles on each side under the roof
  const cut = -.045, x1 = .108, high = roofAt(x1) - .006;
  put([[-x1, cut], [x1, cut], [x1, high], [0, ROOF - .006], [-x1, high]], green, face);
  for (const e of [-1, 1]) { const turn = (l) => (e > 0 ? l : l.map(([x, y]) => [-x, y]).reverse()), x2 = W - .008, m = .235; put(turn([[x1, cut], [x2, cut], [x2, arch + .02]]), e > 0 ? yellow : red, face); put(turn([[x1, cut], [x2, arch + .02], [m, roofAt(m) - .01], [x1, high]]), e > 0 ? orange : blue, face); }
  for (const e of [-1, 1]) put(e > 0 ? [[.232, LOW + .006], [W - .008, LOW + .006], [W - .008, cut - .004], [.232, cut - .004]] : [[-W + .008, LOW + .006], [-.232, LOW + .006], [-.232, cut - .004], [-W + .008, cut - .004]], e > 0 ? purple : yellow, face, { frame: .024 });
  // the pocket, a box of tiles with a violet lid
  const PX = .222, PT = -.075, PB = LOW + .010, PD = .105, pocket = (x, y, up, o) => bend(o.set(x, y, DEEP + PD + up)), bandY = PT - .062;
  { const g = new THREE.BoxGeometry(PX * 2 - .008, PT - PB, PD, 12, 1, 1).translate(0, (PT + PB) / 2, DEEP + PD / 2), p = g.attributes.position, o = new V3(); for (let i = 0; i < p.count; i++) { bend(o.fromBufferAttribute(p, i)); p.setXYZ(i, o.x, o.y, o.z); } g.computeVertexNormals(); list.push(tinted(g, '#43307a')); }
  put([[-PX, bandY], [PX, bandY], [PX, PT], [-PX, PT]], violet, pocket, { frame: .020 }); put([[-PX, 0], [PX, 0], [PX, 1], [-PX, 1]].map(([x, y]) => [x, y * PD]), violet, (x, y, up, o) => bend(o.set(x, PT + up, DEEP + PD - y)), { frame: .024 });
  put([[-PX, PB], [0, PB], [-PX, bandY]], green, pocket); put([[0, PB], [PX, PB], [PX, bandY]], red, pocket); put([[-PX, bandY], [0, PB], [PX, bandY]], orange, pocket);
  for (const e of [-1, 1]) put(e > 0 ? [[0, PB], [PD, PB], [PD, PT], [0, PT]] : [[0, PT], [PD, PT], [PD, PB], [0, PB]], e > 0 ? blue : yellow, (z, y, up, o) => bend(o.set(e * (PX + up), y, DEEP + PD - z)), { frame: .022 });

  const place = new THREE.Object3D(), y = .465 * H; c.surface(y, Math.PI, .012 + layer, place.position); c.orientOn(place, y, Math.PI); place.rotateX(.10); place.updateMatrix();
  const add = (l, mat) => { const m = new THREE.Mesh(joined(l), mat); m.applyMatrix4(place.matrix); m.castShadow = m.receiveShadow = true; c.acc.add(m); }, gold = '#f0b93c', o = new V3();
  add(list, withRim(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .16, clearcoat: 1, clearcoatRoughness: .08 }), .35));
  // the small magnets in the corners, the clasp and a handle
  const pin = (at, x, y2, r = .0085) => sphereGeo(r, 10, 7).translate(...at(x, y2, .020, o).toArray()), pins = []; for (const e of [-1, 1]) { for (const [x, h] of [[.092, cut + .018], [.092, high - .022], [.205, bandY - .020]]) pins.push(pin(h > cut ? face : pocket, e * x, h)); pins.push(pin(face, e * (W - .030), cut + .018)); }
  const star = new THREE.Shape(Array.from({ length: 10 }, (_, i) => { const a = i / 10 * TAU + Math.PI / 2, r = i % 2 ? .023 : .042; return new V2(Math.cos(a) * r, Math.sin(a) * r); })); const g = new THREE.ExtrudeGeometry(star, { depth: .010, bevelSize: .006, bevelThickness: .006, bevelSegments: 3 }); g.translate(0, (PT + bandY) / 2, DEEP + PD + .016);
  const plain = (q) => { q = q.index ? q.toNonIndexed() : q; return tinted(q, gold); }; add([...pins, g].map(plain), new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .27, metalness: .4, clearcoat: .6 }));
  add([tinted(tubeGeo(new THREE.CatmullRomCurve3([[-.080, -.020], [-.074, .050], [-.040, .092], [.040, .092], [.074, .050], [.080, -.020]].map(([x, h]) => new V3(x, ROOF + .010 + h, .10))), 40, .0185, 10), violet)], withRim(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .30, clearcoat: .7 }), .35));
  straps(c, kit, { cloth: new THREE.Color(violet), thread: '#ffe08a', gold });
}
