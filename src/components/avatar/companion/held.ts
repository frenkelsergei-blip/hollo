// Home: hollo-engine, characters/held.ts. Change it there; the app and the games bring it over.
// (c) 2026 The Hollo authors. All rights reserved: see LICENSE-CHARACTERS.md in Hollo.
// @ts-nocheck: plain JS like the rest of the wardrobe's builders
/**
 * Things a character carries about in its hand, by day and by night. No weapons, ever.
 *
 *   HELD          the rows. lvl = how rare, 1 (common) to 6 (a wonder), the same steps as the game's finds
 *   HOLDS         how the arm holds each sort: 'hang' from the hand, a 'stick' in the hand, something that 'fly's on a string, a 'palm' under it
 *   buildHeld()   makes one: { group, mode, tick(s), light }
 *
 * The group's origin is the inside of the hand and y points up. tick() gets { t, dt, dark, wet, ahead, up, trail } in each picture.
 * light = { color, at }: what an app may set a real light to; it shines only as far as it is dark.
 * A degree is never only a colour: 3 has a part that moves, 4 answers to the night, 5 tells a small story, 6 is alive.
 */
import * as THREE from 'three';
import { capsuleGeo, fineness, latheGeo, sphereGeo, torusGeo, tubeGeo } from './geo';
import { buildLantern, glowTexture } from './lanterns';
import { butterfly } from './outfits';
import { joined, pillow, starShape, tinted } from './trims';

const TAU = Math.PI * 2, V3 = THREE.Vector3, V2 = THREE.Vector2, { clamp, lerp, smoothstep } = THREE.MathUtils;

export const HELD = [
  { id: 'lollipop', name: 'Lollipop', lvl: 1, mode: 'stick' },
  { id: 'balloon', name: 'Bunny balloon', lvl: 1, mode: 'fly' },
  { id: 'classic', name: 'Brass lantern', lvl: 1, mode: 'hang' },
  { id: 'bouquet', name: 'Flower bouquet', lvl: 2, mode: 'stick' },
  { id: 'umbrella', name: 'Umbrella', lvl: 2, mode: 'stick' },
  { id: 'paper', name: 'Paper lantern', lvl: 2, mode: 'hang' },
  { id: 'pinwheel', name: 'Pinwheel', lvl: 3, mode: 'stick' },
  { id: 'bubbles', name: 'Bubble wand', lvl: 3, mode: 'stick' },
  { id: 'kite', name: 'Kite', lvl: 3, mode: 'fly' },
  { id: 'fireflies', name: 'Firefly jar', lvl: 3, mode: 'hang' },
  { id: 'net', name: 'Butterfly net', lvl: 4, mode: 'stick' },
  { id: 'moon', name: 'Moon lantern', lvl: 4, mode: 'hang' },
  { id: 'fanous', name: 'Star fanous', lvl: 4, mode: 'hang' },
  { id: 'finder', name: 'Finder lantern', lvl: 5, mode: 'hang' },
  { id: 'globe', name: 'Snow globe', lvl: 5, mode: 'palm' },
  { id: 'whale', name: 'Little cloud whale', lvl: 6, mode: 'fly' },
] as const;

/** x: how far forward the arm comes, z: how far out, up: how much higher the shoulder sits (in body heights), long: how far the short arm stretches, turn: the hand round the arm */
export const HOLDS = {
  hang: { x: -.62, z: 1.02, up: .10, long: 1.22, turn: .5 },
  stick: { x: -.98, z: .62, up: .045, long: 1.14, turn: .35 },
  fly: { x: -.50, z: 1.55, up: .13, long: 1.22, turn: .8 },
  palm: { x: -1.12, z: .58, up: .06, long: 1.20, turn: .2 },
};

/** Collects pieces of one finish, each in its own colour, into one mesh */
class Kit {
  list = [];
  add(g, color, m) { if (m) g.applyMatrix4(m); this.list.push(tinted(g, color)); return this; }
  mesh(o = {}) { const { shadow = true, ...more } = o, m = new THREE.Mesh(joined(this.list), new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .42, clearcoat: .35, clearcoatRoughness: .4, ...more })); m.castShadow = shadow; m.receiveShadow = shadow; return m; }
}
const gold = { metalness: .85, roughness: .26, clearcoat: .3 };
const curve = (pts) => new THREE.CatmullRomCurve3(pts.map((p) => new V3(...p)));
const rod = (r, a, b, around = 12) => new THREE.CylinderGeometry(r, r, b - a, around).translate(0, (a + b) / 2, 0);
const picture = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.userData.owned = true; t.anisotropy = 4; return t; };
let softs; const soft = () => (softs ??= glowTexture('rgba(255,255,255,.9)', 'rgba(255,255,255,.22)'));
/** A soft round shine. Its strength is set in tick(). */
const shine = (color, size) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: soft(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 })); s.scale.setScalar(size); s.renderOrder = 6; return s; };
/** A string from the hand to what flies on it. to(point) is set in each picture. */
const string = (color, r = .008) => {
  const n = 12, around = 5, g = new THREE.BufferGeometry(), P = new Float32Array((n + 1) * around * 3), N = P.slice(), index = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < around; j++) { const a = i * around + j, b = i * around + (j + 1) % around; index.push(a, b, a + around, b, b + around, a + around); }
  g.setAttribute('position', new THREE.BufferAttribute(P, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3).setUsage(THREE.DynamicDrawUsage)); g.setIndex(index);
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: .8 })), p = new V3(); m.frustumCulled = false; m.castShadow = false;
  m.userData.to = (end, sag = .10) => { for (let i = 0; i <= n; i++) { const k = i / n; p.copy(end).multiplyScalar(k); p.y -= sag * 4 * k * (1 - k) * end.length(); for (let j = 0; j < around; j++) { const a = j / around * TAU, c = Math.cos(a), s = Math.sin(a), q = (i * around + j) * 3; P[q] = p.x + c * r; P[q + 1] = p.y; P[q + 2] = p.z + s * r; N[q] = c; N[q + 2] = s; } } g.attributes.position.needsUpdate = g.attributes.normal.needsUpdate = true; };
  return m;
};
/** Follows a wish softly: a value that lags behind */
const lag = (from, to, dt, k) => from + (to - from) * (1 - Math.exp(-dt * k));

/** Makes a lamp dark by day and bright at night: everything in it that gives light */
function lamp(group, { day = .12, night = 1.5, halo } = {}) {
  const lit = [], glass = [], flames = [], base = new THREE.Color();
  group.traverse((o) => { for (const m of o.material ? [o.material].flat() : []) { if (m.isSpriteMaterial) glass.push([m, m.opacity || 1]); else if (m.isMeshBasicMaterial) { if (!flames.some((f) => f[0] === m)) flames.push([m, m.color.clone()]); } else if (m.emissive && (m.emissive.r + m.emissive.g + m.emissive.b) > .001 && !lit.some((l) => l[0] === m)) lit.push([m, m.emissiveIntensity]); } });
  return (dark, flicker = 1) => { for (const [m, k] of lit) m.emissiveIntensity = k * lerp(day, night, dark) * flicker; for (const [m, k] of flames) m.color.copy(base.copy(k)).multiplyScalar(lerp(.38, 1.25, dark)); for (const [m, k] of glass) m.opacity = k * dark; if (halo) halo.material.opacity = .85 * dark * flicker; };
}
const GLOW = { classic: '#ffae62', moon: '#a9bcff', fireflies: '#f3d586', paper: '#ff8a6a', fanous: '#ffbb62', finder: '#58c8ff' }, DEEP = { classic: -.24, moon: -.23, fireflies: -.257, paper: -.242, fanous: -.254 };

const MAKE = {
  lollipop(g) {
    const k = new Kit(), R = .255, turns = 2.35, n = 2, w = R / (turns * n + .6);
    for (let j = 0; j < n; j++) { const pts = []; for (let i = 0; i <= 60; i++) { const a = i / 60 * turns * TAU, r = w * .35 + (R - w * .8) * (a / (turns * TAU)); pts.push([Math.cos(a + j * Math.PI) * r, Math.sin(a + j * Math.PI) * r, 0]); } k.add(tubeGeo(curve(pts), 150, w * .60, 9).scale(1, 1, 1.25), j ? '#fff6ee' : '#ff5f8f'); }
    k.add(torusGeo(R, w * .62, 10, 60).scale(1, 1, 1.2), '#ff86ac'); const candy = k.mesh({ roughness: .16, clearcoat: 1, clearcoatRoughness: .06 }); candy.position.y = .62;
    const s = new Kit().add(rod(.021, -.17, .42), '#fffaf0'); for (const x of [-1, 1]) s.add(sphereGeo(1, 20, 14).scale(.075, .048, .030).translate(x * .075, 0, 0).rotateZ(x * .35).translate(0, .33, .028), '#58c4c0'); s.add(sphereGeo(.030, 16, 12).translate(0, .33, .040), '#3aa5a2');
    g.add(candy, s.mesh({ roughness: .6 })); return { lean: .12, tick: ({ t }) => { candy.rotation.y = .25 * Math.sin(t * .9); } };
  },
  balloon(g) {
    const b = new THREE.Group(), pts = Array.from({ length: 25 }, (_, i) => { const a = -Math.PI / 2 + i / 24 * Math.PI, y = Math.sin(a); return new V2(Math.max(0, Math.cos(a) * .30 * (y < 0 ? 1 - .22 * y * y : 1)), y * (y < 0 ? .42 : .33)); });
    const k = new Kit().add(latheGeo(pts, 48).translate(0, .43, 0), '#ff7a63').add(new THREE.ConeGeometry(.036, .05, 14).translate(0, .0, 0), '#e65a47');
    for (const s of [-1, 1]) k.add(capsuleGeo(.066, .17, 8, 20).scale(1, 1, .7).rotateZ(-s * .22).translate(s * .125, .86, 0), '#ff7a63').add(capsuleGeo(.034, .13, 6, 14).scale(1, 1, .4).rotateZ(-s * .22).translate(s * .125, .855, .040), '#ffc2b2');
    for (const s of [-1, 1]) k.add(sphereGeo(1, 16, 12).scale(.024, .036, .014).translate(s * .080, .50, .292), '#2c1f2e').add(sphereGeo(1, 14, 10).scale(.034, .021, .010).translate(s * .145, .43, .264), '#ff9fae'); k.add(torusGeo(.028, .0065, 8, 16, Math.PI * .8).rotateZ(Math.PI * 1.1).translate(0, .455, .300), '#2c1f2e');
    const skin = k.mesh({ roughness: .18, clearcoat: 1, clearcoatRoughness: .08 }); b.add(skin); const line = string('#fff6e6'), at = new V3(.16, .95, -.05), to = new V3(); g.add(b, line); line.userData.to(at);
    return { tick: ({ t, dt, ahead, up, trail }) => { const w = Math.min(1, ahead / 3); to.set(.16 + .05 * Math.sin(t * .9) - trail.side * 1.2, .95 - .16 * w + .03 * Math.sin(t * 1.4) - .05 * clamp(up, -2, 2), -.05 - .62 * w); at.lerp(to, dt ? 1 - Math.exp(-dt * 5) : 0); b.position.copy(at); b.rotation.set(-.55 * w * .8 - at.z * .2, .25 * Math.sin(t * .6), -.10 * Math.sin(t * .9) - trail.side); line.userData.to(at, .05 + .05 * w); } };
  },
  bouquet(g) { // a hand-tied bunch: peonies, daisies, tulips and sprigs over leaves, in two sheets of paper with a satin bow
    const k = new Kit(), green = new Kit(), Z = new V3(0, 0, 1), base = new V3(0, .02, 0);
    /** From the hand outwards: w round the bunch, out how far it leans, far how long the stalk is */
    const seat = (w, out, far, size = 1, roll = 0) => { const d = new V3(Math.sin(w) * Math.sin(out), Math.cos(out), Math.cos(w) * Math.sin(out)), q = new THREE.Quaternion().setFromUnitVectors(Z, d).multiply(new THREE.Quaternion().setFromAxisAngle(Z, roll)); return new THREE.Matrix4().compose(d.multiplyScalar(far).add(base), q, new V3(size, size, size)); };
    const petal = (w, h, deep, tip = 0, fine = 10) => { // a cupped petal: its foot in the middle, its edge a little rolled
      const g = sphereGeo(1, fine, fine > 8 ? 7 : 5), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = (p.getY(i) + 1) / 2, z = p.getZ(i); p.setXYZ(i, x * w * (.45 + .55 * Math.sin(Math.PI * Math.min(1, .12 + y * .62))), y * h * (1 - .10 * (1 - x * x) * tip), z * .012 + deep * (y * y - .35 * x * x * y)); } g.computeVertexNormals(); return g;
    };
    const flower = (m, rows, heart) => { for (const [n, w, h, deep, lean, color, turn = 0] of rows) for (let i = 0; i < n; i++) k.add(petal(w, h, deep, 1, w < .03 ? 7 : 10).rotateX(lean).rotateZ(i / n * TAU + turn), new THREE.Color(color).multiplyScalar(i % 2 ? 1 : .955), m); heart?.(m); };
    const peony = (m, a, b, c) => flower(m, [[7, .066, .130, .046, .05, a], [6, .058, .108, .066, .38, b, .4], [5, .046, .084, .070, .72, b, .9], [4, .034, .062, .066, 1.02, c, .2]], (q) => k.add(sphereGeo(.026, 12, 8).translate(0, 0, .040), c, q));
    const daisy = (m, a = '#fffaf0') => flower(m, [[13, .024, .118, .018, .06, a], [9, .020, .088, .026, .24, a, .2]], (q) => { k.add(sphereGeo(1, 16, 10).scale(.040, .040, .026).translate(0, 0, .022), '#ffb82e', q); for (let i = 0; i < 9; i++) k.add(sphereGeo(.0085, 6, 5).translate(Math.sin(i * 2.4) * .0095 * Math.sqrt(i + 1), Math.cos(i * 2.4) * .0095 * Math.sqrt(i + 1), .046 - .0012 * i), '#f08a1d', q); });
    const tulip = (m, a, b) => { for (let i = 0; i < 6; i++) k.add(petal(.050, .150, i < 3 ? .030 : .022, 0).rotateX(i < 3 ? 1.32 : 1.20).translate(0, i < 3 ? .012 : .020, 0).rotateZ(i / 3 * TAU + (i < 3 ? 0 : Math.PI / 3)), i < 3 ? a : b, m); };
    const sprig = (m, color) => { green.add(rod(.0055, -.20, .10, 6).rotateX(Math.PI / 2), '#6ea35a', m); for (let i = 0; i < 9; i++) k.add(sphereGeo(.017 - .0008 * i, 7, 5).translate(Math.sin(i * 2.4) * .030 * (1 - i / 12), Math.cos(i * 2.4) * .030 * (1 - i / 12), .010 + i * .0135), color, m); };
    peony(seat(.25, .10, .500, 1.22), '#ff7f9f', '#ff9db4', '#ffd0d8'); peony(seat(-.95, .56, .430, 1.08), '#ff9a5c', '#ffb57c', '#ffdcae'); peony(seat(2.9, .52, .440, 1.05), '#ef5f8e', '#ff86ac', '#ffc4d6');
    daisy(seat(1.05, .54, .440, 1.18)); daisy(seat(.02, .66, .425, 1.12)); daisy(seat(-2.35, .62, .430, 1.05)); daisy(seat(.50, .34, .455, .82), '#ffe3ea');
    tulip(seat(1.95, .56, .440, 1.18), '#ffcf3e', '#ffdf70'); tulip(seat(-1.70, .60, .430, 1.12), '#9a7be0', '#b49bee'); tulip(seat(.58, .80, .385, 1.05), '#ff6f61', '#ff9384'); tulip(seat(-.52, .84, .385, 1.0), '#9a7be0', '#b49bee');
    [[.80, .42, .540, '#fff4fb'], [-.38, .38, .545, '#c7b2f5'], [1.5, .74, .500, '#fff4fb'], [-1.32, .78, .490, '#fff4fb'], [2.4, .34, .575, '#c7b2f5'], [-2.9, .36, .560, '#fff4fb']].forEach(([w, o, f, col]) => sprig(seat(w, o, f), col));
    for (let i = 0; i < 11; i++) { // long leaves with a bent rib look out between the flowers
      const w = i / 11 * TAU + .28, l = petal(.052, .30, .085, 0); green.add(l.rotateX(-.10), i % 3 ? (i % 2 ? '#5f9e4e' : '#7cb85c') : '#8fc9a0', seat(w, i % 2 ? .92 : .82, .250, 1, 0).multiply(new THREE.Matrix4().makeRotationX(1.18)));
    }
    green.add(sphereGeo(1, 18, 10).scale(.185, .13, .185).translate(0, .335, 0), '#4f8a45'); // the leaves close up between the flowers
    for (let i = 0; i < 7; i++) { const w = i / 7 * TAU, r = .020; green.add(rod(.0085, -.245 - .018 * (i % 3), -.05, 7).rotateZ(Math.sin(w) * .16).rotateX(-Math.cos(w) * .16).translate(Math.sin(w) * r, 0, Math.cos(w) * r), i % 2 ? '#6ea35a' : '#5a8f49'); }
    // two sheets of paper: the outer one is folded over in front, its edge falls in soft waves
    const paper = (from, to, high, wide, turn, waves) => { const cols = 44, rows = 14, p = [], uv = [], ix = []; for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) { const v = i / rows, u = j / cols, a = lerp(from, to, u) + turn, edge = Math.min(u, 1 - u), corner = 1 - .30 * (1 - smoothstep(edge, 0, .20)), y = -.165 + high * v * corner, r = (.044 + wide * v ** 1.45) * (1 + .050 * v * v * Math.cos(a * waves) + .10 * v * (1 - smoothstep(edge, 0, .10))) + (v > .93 ? .008 * (v - .93) / .07 : 0); p.push(Math.sin(a) * r, y + .022 * v * v * Math.sin(a * waves * .5 + 1), Math.cos(a) * r); uv.push(u, v); if (i && j) { const q = i * (cols + 1) + j; ix.push(q - cols - 2, q - cols - 1, q - 1, q - cols - 1, q, q - 1); } } const s = new THREE.BufferGeometry(); s.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); s.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); s.setIndex(ix); s.computeVertexNormals(); return s; };
    const wrap = new Kit().add(paper(-3.0, 3.0, .520, .205, Math.PI, 9), '#fffaf2').add(paper(-2.5, 2.5, .440, .226, .30, 7), '#f7c4ae'), sheets = wrap.mesh({ roughness: .82, clearcoat: 0, side: THREE.DoubleSide }); sheets.receiveShadow = false; /* thin sheets close together only darken each other */
    // the bow: two full loops, a knot and two ends that follow every step
    const satin = new Kit(), blue = '#4f86d9', deep = '#3d6fc0', loop = (s) => { const g = torusGeo(.052, .0235, 10, 28), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), far = (x + .0755) / .151; p.setXYZ(i, x * 1.25 + .066, y * (.45 + .75 * far), z * 1.5 + .012 * Math.sin(far * 3)); } g.computeVertexNormals(); return g.rotateZ(.30).applyMatrix4(new THREE.Matrix4().makeScale(1, 1, 1)).rotateY(s > 0 ? -.35 : Math.PI + .35).translate(0, 0, 0); };
    satin.add(torusGeo(.056, .017, 10, 36).rotateX(Math.PI / 2).scale(1, 1.5, 1).translate(0, -.085, 0), blue); for (const s of [-1, 1]) satin.add(loop(s).translate(s * .004, -.078, .074), s > 0 ? '#5f97e6' : blue); satin.add(sphereGeo(1, 16, 12).scale(.026, .030, .022).translate(0, -.080, .084), deep);
    const ends = new THREE.Group(); ends.position.set(0, -.085, .082); const tails = new Kit(); for (const s of [-1, 1]) { const line = curve([[0, 0, 0], [s * .030, -.050, .016], [s * .040, -.110, .004], [s * .066, -.170 - .012 * s, .014]]), n = 18, p = [], uv = [], ix = [], q = new V3(); for (let i = 0; i <= n; i++) { const v = i / n; line.getPoint(v, q); const w = lerp(.012, .024, v); for (const e of [-1, 0, 1]) { p.push(q.x + e * w, q.y + (v === 1 ? (e ? -.012 : .014) : 0), q.z + (e ? 0 : .005)); uv.push((e + 1) / 2, v); } if (i) for (const e of [0, 1]) { const a = (i - 1) * 3 + e; ix.push(a, a + 3, a + 1, a + 1, a + 3, a + 4); } } const t = new THREE.BufferGeometry(); t.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); t.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); t.setIndex(ix); t.computeVertexNormals(); tails.add(t, s > 0 ? '#5f97e6' : blue); }
    ends.add(tails.mesh({ roughness: .42, sheen: .5, clearcoat: .1, side: THREE.DoubleSide })); const heads = k.mesh({ roughness: .66, clearcoat: 0, sheen: .5, sheenRoughness: .5 }), stalks = green.mesh({ roughness: .62, clearcoat: .1 });
    g.add(heads, stalks, sheets, satin.mesh({ roughness: .40, sheen: .5, clearcoat: .15 }), ends); g.children.forEach((o) => o.isMesh && o.scale.setScalar(1.06)); return { lean: .30, tick: ({ t, trail }) => { heads.rotation.z = trail.side * .6 + .015 * Math.sin(t * 2.3); heads.rotation.x = trail.back * .8; ends.rotation.set(trail.back * 2.4 + .05 * Math.sin(t * 2.1), 0, trail.side * 1.8 + .06 * Math.sin(t * 1.7)); } };
  },
  umbrella(g) {
    const ribs = 8, rows = 9, per = 6, cols = ribs * per, n = (rows + 1) * (cols + 1), pos = new Float32Array(n * 3), uv = new Float32Array(n * 2), col = new Float32Array(n * 3), index = [], a = new THREE.Color('#ffcf3f'), b = new THREE.Color('#fff6e4'), T = .80, R = .66;
    for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) { const q = i * (cols + 1) + j; (Math.floor(j / per) % 2 ? b : a).toArray(col, q * 3); uv[q * 2] = j / cols; uv[q * 2 + 1] = i / rows; if (i && j) { const c = q - cols - 2, d = q - 1; index.push(c, d, c + 1, d, q, c + 1); } }
    // each panel in its own colour up to the seam: a triangle takes the colour of its three corners, so the seam's points are doubled by hand
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage)); geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setIndex(index);
    const map = picture(512, 64, (x) => { for (let i = 0; i < ribs; i++) { x.fillStyle = i % 2 ? '#fff6e4' : '#ffcb35'; x.fillRect(i * 64, 0, 64, 64); x.fillStyle = i % 2 ? '#ff7f6a' : '#fff6e4'; x.fillRect(i * 64, 0, 64, 7); } }); map.generateMipmaps = true;
    const shape = (o) => { for (let i = 0; i <= rows; i++) { const v = i / rows, ang = v * 1.22; for (let j = 0; j <= cols; j++) { const w = j / cols * TAU, seam = Math.abs(Math.cos(w * ribs / 2)), r = lerp(.018 + .055 * Math.sin(Math.PI * Math.min(1, v * 1.05)) * (.75 + .25 * seam), R * Math.sin(ang) / Math.sin(1.22) * (1 - .055 * v * (1 - seam)), o), y = lerp(-.60 * v, (Math.cos(ang) - 1) * R * .62 - .035 * v * v * seam, o), q = (i * (cols + 1) + j) * 3; pos[q] = Math.sin(w) * r; pos[q + 1] = T + y; pos[q + 2] = Math.cos(w) * r; } } geo.attributes.position.needsUpdate = true; geo.computeVertexNormals(); const N = geo.attributes.normal; for (let i = 0; i <= rows; i++) { const p = i * (cols + 1), q = p + cols; const x = N.getX(p) + N.getX(q), y = N.getY(p) + N.getY(q), z = N.getZ(p) + N.getZ(q), l = Math.hypot(x, y, z) || 1; N.setXYZ(p, x / l, y / l, z / l); N.setXYZ(q, x / l, y / l, z / l); } geo.computeBoundingSphere(); };
    const roof = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({ map, side: THREE.DoubleSide, roughness: .55, clearcoat: .25 })); roof.castShadow = true; roof.receiveShadow = true;
    const s = new Kit().add(rod(.017, -.16, T + .02), '#8a5a38').add(tubeGeo(curve([[0, -.15, 0], [0, -.24, 0], [.025, -.30, 0], [.075, -.31, 0], [.105, -.265, 0]]), 26, .026, 10), '#d9694a').add(sphereGeo(.026, 14, 10).translate(.105, -.262, 0), '#d9694a').add(new THREE.ConeGeometry(.022, .09, 12).translate(0, T + .055, 0), '#d9694a').add(sphereGeo(.030, 14, 10).scale(1, .5, 1).translate(0, T + .008, 0), '#d9694a'); g.add(roof, s.mesh({ roughness: .5 }));
    let o = 1; shape(1); return { lean: -.05, out: .10, tick: ({ dt, wet, up }) => { const to = wet === undefined || wet > .06 || up < -.6 ? 1 : 0, was = o; o = dt ? lag(o, to, dt, to ? 13 : 6) : wet === undefined ? 1 : o; if (Math.abs(o - to) < .004) o = to; if (o !== was) shape(o < .5 ? 2 * o * o : 1 - 2 * (1 - o) ** 2 + (to ? .10 * Math.sin(Math.PI * o) : 0)); } };
  },
  pinwheel(g) {
    const wheel = new THREE.Group(), k = new Kit(), n = 6, C = ['#ff6f61', '#ffd04a', '#49b8b0'], R = .29;
    for (let i = 0; i < n; i++) { // a sail of stiff paper whose corner is bent to the middle
      const rows = 10, cols = 8, p = [], ix = [], uv = []; for (let a = 0; a <= rows; a++) for (let b = 0; b <= cols; b++) { const u = a / rows, v = b / cols, ang = v * (TAU / n) * .98, r = R * u * (1 - .16 * v), lift = .15 * v * v * Math.sin(u * 1.9), pull = 1 - .30 * v ** 3 * u; p.push(Math.cos(ang) * r * pull, Math.sin(ang) * r * pull, lift + .008); uv.push(u, v); if (a && b) { const q = a * (cols + 1) + b; ix.push(q - cols - 2, q - 1, q - cols - 1, q - 1, q, q - cols - 1); } } const s = new THREE.BufferGeometry(); s.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); s.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); s.setIndex(ix); s.computeVertexNormals(); k.add(s.rotateZ(i / n * TAU), C[i % 3]); }
    const sails = k.mesh({ side: THREE.DoubleSide, roughness: .38 }); wheel.add(sails, new Kit().add(sphereGeo(.040, 18, 12).scale(1, 1, .7).translate(0, 0, .055), '#fff6e4').mesh()); wheel.position.set(0, .60, .045); g.add(new Kit().add(rod(.019, -.18, .62), '#fff2dc').add(sphereGeo(.027, 14, 10).translate(0, .62, 0), '#ff6f61').add(rod(.012, 0, .07).rotateX(Math.PI / 2).translate(0, .60, 0), '#c99a4a').mesh(), wheel);
    let a = 0, v = 1; return { lean: .06, tick: ({ t, dt, ahead, up }) => { v = lag(v, 1.2 + .7 * Math.sin(t * .5) + ahead * 4.6 + Math.abs(up) * 3, dt, 1.8); a -= v * dt; wheel.rotation.z = a; } };
  },
  bubbles(g) {
    g.add(new Kit().add(rod(.022, -.18, .34), '#7f6bd0').add(torusGeo(.150, .021, 12, 48).translate(0, .50, 0), '#9b86ea').add(joined([-1, 1].map((e) => torusGeo(.044, .017, 10, 28).scale(1, 1.75, 1).rotateZ(-e * .28).translate(e * .088, .700, 0))), '#9b86ea').add(sphereGeo(.034, 14, 10).translate(0, -.18, 0), '#ffd04a').add(torusGeo(.028, .012, 8, 20).rotateX(Math.PI / 2).translate(0, .33, 0), '#ffd04a').mesh());
    const skin = () => new THREE.MeshPhysicalMaterial({ color: '#d5f3ff', transparent: true, opacity: .34, roughness: .03, clearcoat: 1, clearcoatRoughness: .02, depthWrite: false, side: THREE.DoubleSide }), film = new THREE.Mesh(new THREE.CircleGeometry(.142, 36).translate(0, .50, 0), skin()); g.add(film);
    // bubbles leave the ring, drift behind and go out
    const ball = sphereGeo(1, 22, 16), mat = skin(), list = Array.from({ length: 9 }, (_, i) => { const m = new THREE.Mesh(ball, mat), s = new THREE.Mesh(sphereGeo(.17, 8, 6).scale(1, 1.4, .5).translate(-.42, .52, .66), new THREE.MeshBasicMaterial({ color: '#ffffff' })); m.add(s); m.renderOrder = 4; g.add(m); return { m, k: i / 9, x: 0, y: 0, z: 0, r: .05 + .055 * ((i * .618) % 1), a: i * 2.4 }; });
    return { lean: .18, tick: ({ t, dt, ahead }) => { film.scale.z = 1; film.material.opacity = .22 + .10 * Math.sin(t * 3); for (const q of list) { q.k += dt * (.22 + .05 * Math.min(4, ahead)); if (q.k >= 1) { q.k -= 1; q.x = .05 * Math.sin(q.a * 3); q.y = .50; q.z = .03; } if (!q.y) { q.y = .5 + q.k * .8; q.x = .25 * Math.sin(q.a) * q.k; q.z = .3 * Math.cos(q.a) * q.k; } q.x += dt * .16 * Math.sin(t * .9 + q.a); q.y += dt * (.24 + .08 * Math.sin(t * 1.3 + q.a)); q.z += dt * (.16 * Math.cos(q.a) - ahead * .75); q.m.position.set(q.x, q.y, q.z); const grow = smoothstep(q.k, 0, .16), pop = q.k > .96 ? 1 + (q.k - .96) * 8 : 1; q.m.scale.setScalar(Math.max(.001, q.r * grow * pop * (q.k > .985 ? .01 : 1))); } } };
  },
  kite(g) {
    const kite = new THREE.Group(), s = new Kit(), W = .40, A = .40, B = .62, tri = (a, b, c, k) => { const q = new THREE.BufferGeometry().setFromPoints([a, b, c].map((p) => new V3(...p))); q.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2)); q.computeVertexNormals(); s.add(q, k); }, top = [0, A, 0], low = [0, -B, 0], l = [-W, 0, -.10], r = [W, 0, -.10], m = [0, 0, .05];
    tri(m, top, l, '#ff6f61'); tri(m, r, top, '#ffd04a'); tri(m, l, low, '#49b8b0'); tri(m, low, r, '#5a86d8'); const cloth = s.mesh({ side: THREE.DoubleSide, roughness: .6 }), b = new Kit().add(tubeGeo(curve([top, m, low]), 12, .012, 6), '#8a5a38').add(tubeGeo(curve([l, [0, 0, .04], r]), 16, .012, 6), '#8a5a38').add(tubeGeo(new THREE.CatmullRomCurve3([top, r, low, l].flatMap((p, i, a) => [new V3(...p), new V3(...p).lerp(new V3(...a[(i + 1) % 4]), .5)]), true, 'catmullrom', 0), 80, .011, 6, true), '#fff6e4');
    for (const x of [-1, 1]) b.add(sphereGeo(1, 14, 10).scale(.032, .050, .012).translate(x * .105, .07, .050), '#2c1f2e'); b.add(torusGeo(.045, .010, 8, 18, Math.PI * .8).rotateZ(Math.PI * 1.1).translate(0, -.01, .060), '#2c1f2e'); kite.add(cloth, b.mesh());
    // the tail: a ribbon with bows that swims behind it
    const bows = Array.from({ length: 5 }, (_, i) => { const q = new Kit(); for (const x of [-1, 1]) q.add(sphereGeo(1, 12, 8).scale(.060, .036, .015).rotateZ(x * .3).translate(x * .058, 0, 0), ['#ff6f61', '#ffd04a', '#49b8b0'][i % 3]); q.add(sphereGeo(.020, 10, 8), '#fff6e4'); const o = q.mesh(); g.add(o); return o; }), ribbon = string('#fff6e4', .007), line = string('#fff6e6', .006), at = new V3(.45, 1.75, -.75), to = new V3(), end = new V3(), p = new V3(); g.add(kite, ribbon, line); kite.scale.setScalar(.92);
    return { tick: ({ t, dt, ahead, trail }) => { const w = Math.min(1, ahead / 3); to.set(.42 + .22 * Math.sin(t * .7) - trail.side, 1.72 + .10 * Math.sin(t * 1.4) + .16 * w, -.70 - .45 * w); at.lerp(to, dt ? 1 - Math.exp(-dt * 3) : 0); kite.position.copy(at); kite.rotation.set(-.30 - .25 * w, -.25 + .25 * Math.sin(t * .7 + .6), -.22 * Math.cos(t * .7) - trail.side); line.userData.to(at, .07); end.set(0, -B * .92, 0).applyEuler(kite.rotation).add(at); const wag = (k, o) => o.set(end.x + .15 * k * Math.sin(t * 2.6 - k * 4.2), end.y - .62 * k + .10 * w * k, end.z - .32 * k * (.4 + w) + .06 * k * Math.cos(t * 2.1 - k * 3)); bows.forEach((o, i) => { wag((i + 1) / 5, o.position); o.rotation.z = .5 * Math.sin(t * 2.6 - i * .9); }); const far = wag(1, p).sub(end); ribbon.position.copy(end); ribbon.userData.to(far, 0); } };
  },
  net(g, c) {
    const metal = new Kit().add(torusGeo(.215, .016, 10, 56).rotateX(Math.PI / 2 - .5).translate(0, .62, .06), '#eec05a').add(torusGeo(.032, .012, 8, 22).rotateX(Math.PI / 2).translate(0, .30, 0), '#eec05a').add(sphereGeo(.034, 14, 10).translate(0, -.20, 0), '#eec05a').add(tubeGeo(curve([[0, .30, 0], [0, .40, -.02], [0, .50, -.10], [0, .52, -.128]]), 20, .016, 8), '#eec05a').mesh(gold); g.add(metal, new Kit().add(rod(.024, -.19, .31), '#9a6238').mesh({ roughness: .5 }));
    const weave = picture(128, 128, (x) => { x.clearRect(0, 0, 128, 128); x.strokeStyle = 'rgba(255,252,240,.95)'; x.lineWidth = 7; for (let i = -128; i < 256; i += 32) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 128, 128); x.moveTo(i + 128, 0); x.lineTo(i, 128); x.stroke(); } }); weave.wrapS = weave.wrapT = THREE.RepeatWrapping; weave.repeat.set(5, 3);
    const bag = latheGeo(Array.from({ length: 15 }, (_, i) => { const v = i / 14; return new V2(Math.max(.002, .213 * Math.sqrt(Math.max(0, 1 - v ** 2.4))), -.42 * v); }), 40), cloth = new THREE.Mesh(bag, new THREE.MeshStandardMaterial({ map: weave, transparent: true, alphaTest: .3, side: THREE.DoubleSide, roughness: .8 })), hang = new THREE.Group(); hang.position.set(0, .62, .06); hang.rotation.x = -.5; hang.add(cloth); g.add(hang);
    const glow = shine('#ffe08a', .34), flies = [['#ffb13d', '#6b3a2c', .17, 0], ['#ff86ac', '#5b2f55', .15, 2.2], ['#7fd6ff', '#2f4f7f', .14, 4.1]].map(([a, b, s, o]) => { const f = butterfly(c, s, a, b); g.add(f); return [f, o]; }), lit = flies.map(([f]) => { const q = shine('#ffdf8a', .30); f.add(q); f.traverse((m) => { if (m.material?.emissive) m.material.userData.day = m.material.emissiveIntensity; }); return q; }); void glow;
    return { lean: .16, tick: ({ t, dark, ahead, trail }) => { const w = Math.min(1, ahead / 3); cloth.rotation.x = -.35 * w - trail.back * 3; flies.forEach(([f, o], i) => { const k = t * (.9 + .12 * i) + o, r = .36 + .08 * Math.sin(t * 1.7 + o); f.position.set(Math.sin(k) * r, .78 + .20 * Math.sin(t * 1.25 + o * 2), .02 + Math.cos(k) * r - .35 * w); f.rotation.set(-.3, k + Math.PI / 2, 0); f.userData.flap(t * (9 + i) + o); lit[i].material.opacity = .75 * dark; f.traverse((m) => { if (m.material?.userData.day) m.material.emissiveIntensity = m.material.userData.day + .9 * dark; }); }); } };
  },
  finder(g) { // built from magnets, like the houses. The light inside is a small star that knows where hidden things lie
    const w = .125, h = .30, y0 = -.47, k = new Kit(), frame = [], blue = '#2f6fe0';
    for (const x of [-1, 1]) for (const z of [-1, 1]) { frame.push(rod(.017, y0, y0 + h, 10).translate(x * w, 0, z * w)); for (const y of [y0, y0 + h]) k.add(sphereGeo(.030, 18, 12).translate(x * w, y, z * w), '#eef3fb'); }
    for (const y of [y0, y0 + h]) for (const s of [-1, 1]) { frame.push(rod(.016, -w, w, 10).rotateZ(Math.PI / 2).translate(0, y, s * w), rod(.016, -w, w, 10).rotateX(Math.PI / 2).translate(s * w, y, 0)); }
    const top = y0 + h + .115; for (const x of [-1, 1]) for (const z of [-1, 1]) frame.push(tubeGeo(curve([[x * w, y0 + h, z * w], [0, top, 0]]), 3, .014, 8)); k.add(sphereGeo(.034, 18, 12).translate(0, top, 0), '#eef3fb').add(torusGeo(.056, .011, 10, 36).translate(0, top + .055, 0), '#eef3fb');
    const bars = new Kit(); frame.forEach((f) => bars.add(f, blue)); g.add(bars.mesh({ roughness: .22, clearcoat: 1 }), k.mesh({ metalness: 1, roughness: .16 }));
    const pane = new THREE.MeshPhysicalMaterial({ color: '#7fcaff', emissive: '#2f9dff', emissiveIntensity: .5, transparent: true, opacity: .36, roughness: .06, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false }), P = []; for (let i = 0; i < 4; i++) { P.push(new THREE.PlaneGeometry(w * 1.8, h * .94).translate(0, y0 + h / 2, w).rotateY(i * Math.PI / 2)); const r = new THREE.BufferGeometry().setFromPoints([new V3(-w * .9, y0 + h + .012, w * .95), new V3(w * .9, y0 + h + .012, w * .95), new V3(0, top - .02, 0)]); r.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, .5, 1], 2)); r.computeVertexNormals(); P.push(r.rotateY(i * Math.PI / 2)); } const glass = new THREE.Mesh(joined(P), pane); glass.renderOrder = 3; const floor = new Kit().add(new THREE.BoxGeometry(w * 2, .014, w * 2).translate(0, y0, 0), '#274f9c').mesh(); g.add(glass, floor);
    const starMat = new THREE.MeshPhysicalMaterial({ color: '#eafcff', emissive: '#7fe6ff', emissiveIntensity: .8, roughness: .3 }), star = new THREE.Mesh(pillow(starShape(.082), .045, 50), starMat), halo = shine('#6fd0ff', .85), dust = Array.from({ length: 5 }, (_, i) => { const s = shine('#bdf3ff', .07); g.add(s); return s; }); star.position.y = halo.position.y = y0 + h * .5; star.castShadow = false; g.add(star, halo); g.children.forEach((o) => { if (o.isMesh && o !== star && o !== glass) o.castShadow = true; });
    const lit = lamp(g, { day: .35, night: 1.9, halo }); return { light: { color: GLOW.finder, at: new V3(0, y0 + h / 2, 0), reach: 1.25 }, tick: ({ t, dark, trail }) => { lit(dark, .94 + .06 * Math.sin(t * 2.3)); star.rotation.set(0, t * 1.1, .12 * Math.sin(t * 1.7) + trail.side); star.position.y = y0 + h * .5 + .020 * Math.sin(t * 1.9); dust.forEach((s, i) => { const a = t * (1.1 + .13 * i) + i * 1.26; s.position.set(Math.sin(a) * .19, y0 + h * .5 + .17 * Math.sin(t * .9 + i * 2), Math.cos(a) * .19); s.material.opacity = (.25 + .75 * dark) * (.55 + .45 * Math.sin(t * 4 + i * 2)); }); } };
  },
  globe(g) { // a tiny world: a magnet house by a tree, with snow that whirls when one runs. At night somebody is at home
    const R = .245, y = .30, k = new Kit().add(latheGeo([[0, -.055], [.20, -.055], [.215, -.035], [.205, .0], [.172, .035], [.165, .075], [.180, .095], [0, .095]].map((p) => new V2(...p)), 48), '#8a5338').add(torusGeo(.176, .013, 10, 48).rotateX(Math.PI / 2).translate(0, .088, 0), '#eec05a').add(torusGeo(.209, .010, 10, 48).rotateX(Math.PI / 2).translate(0, -.030, 0), '#eec05a'); for (let i = 0; i < 8; i++) k.add(pillow(starShape(.030), .012, 24).rotateY(0).translate(0, .034, .182).rotateY(i / 8 * TAU), '#eec05a');
    g.add(k.mesh({ roughness: .3, clearcoat: .8 })); const s = new Kit(), snow = '#f6fbff', ground = sphereGeo(R * .955, 40, 24), gp = ground.attributes.position; for (let i = 0; i < gp.count; i++) { const h = -.085 + .018 * Math.sin(gp.getX(i) * 22) * Math.cos(gp.getZ(i) * 19); if (gp.getY(i) > h) gp.setY(i, h); } ground.computeVertexNormals(); s.add(ground.translate(0, y, 0), snow);
    const hx = -.055, by = y - .085; s.add(new THREE.BoxGeometry(.115, .095, .105).translate(hx, by + .045, 0), '#ff7a63').add(new THREE.ConeGeometry(.105, .075, 4).rotateY(Math.PI / 4).translate(hx, by + .128, 0), '#4a86dc').add(new THREE.ConeGeometry(.110, .030, 4).rotateY(Math.PI / 4).translate(hx, by + .158, 0).scale(1, 1, 1), snow).add(new THREE.BoxGeometry(.026, .050, .026).translate(hx + .035, by + .15, .015), '#8a5338').add(new THREE.BoxGeometry(.030, .050, .008).translate(hx - .022, by + .024, .054), '#8a5338');
    for (let i = 0; i < 3; i++) s.add(new THREE.ConeGeometry(.062 - i * .013, .070, 14).translate(.095, by + .060 + i * .040, -.030), i % 2 ? '#4f9e6a' : '#3f8a5a'); s.add(rod(.011, 0, .05, 8).translate(.095, by - .01, -.030), '#8a5338').add(pillow(starShape(.022), .012, 24).translate(.095, by + .190, -.030), '#ffd04a');
    s.add(sphereGeo(.028, 14, 10).translate(.065, by + .022, .085), snow).add(sphereGeo(.020, 14, 10).translate(.065, by + .060, .085), snow).add(new THREE.ConeGeometry(.005, .020, 8).rotateX(Math.PI / 2).translate(.065, by + .060, .110), '#ff8a3c'); const world = s.mesh({ roughness: .55, clearcoat: .2 }); world.receiveShadow = false;
    const pane = new THREE.Mesh(joined([[.022, .055], [-.022, .055]].slice(0, 1).map(([x]) => new THREE.BoxGeometry(.032, .032, .008).translate(hx + x + .006, by + .050, .054)).concat([new THREE.BoxGeometry(.008, .032, .040).translate(hx + .058, by + .050, 0), new THREE.BoxGeometry(.050, .032, .008).translate(hx, by + .050, -.054)])), new THREE.MeshStandardMaterial({ color: '#ffe39a', emissive: '#ffb93d', emissiveIntensity: .4, roughness: .4 }));
    const skin = new THREE.MeshPhysicalMaterial({ color: '#dff3ff', transparent: true, opacity: .20, roughness: .03, clearcoat: 1, clearcoatRoughness: .02, depthWrite: false }), glass = new THREE.Mesh(sphereGeo(R, 48, 32), skin); glass.position.y = y; glass.renderOrder = 5; const spark = new THREE.Mesh(sphereGeo(1, 14, 10).scale(.040, .062, .012), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: .85 })); spark.position.set(-.125, y + .135, .165); spark.lookAt(new V3(-.5, y + .55, .9)); spark.renderOrder = 6;
    const flakes = Array.from({ length: fineness() > .5 ? 34 : 18 }, (_, i) => ({ a: i * 2.39996, r: .03 + .17 * ((i * .618) % 1), y: (i * .381) % 1, s: .0055 + .004 * ((i * .73) % 1) })), dots = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ color: '#ffffff' }), flakes.length), M = new THREE.Matrix4(); dots.frustumCulled = false; dots.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const halo = shine('#ffcf7a', .62); halo.position.y = y - .04; g.add(world, pane, dots, glass, spark, halo); const lit = lamp(pane, { day: .4, night: 2.4 }); let whirl = 1; g.children.forEach((o) => (o.position.y += .02));
    return { lean: .02, out: .02, light: { color: '#ffc46a', at: new V3(0, y, 0), reach: .7 }, tick: ({ t, dt, dark, ahead, up }) => { whirl = lag(whirl, Math.min(1, .16 + ahead * .6 + Math.abs(up)), dt, whirl < ahead ? 6 : .5); lit(dark, 1); halo.material.opacity = .55 * dark; flakes.forEach((f, i) => { f.a += dt * (.25 + 5 * whirl) * (1 + .3 * Math.sin(i)); f.y -= dt * (.10 + .10 * ((i * .27) % 1)) * (1 - 1.7 * whirl * Math.sin(t * 2 + i)); f.y = ((f.y % 1) + 1) % 1; const h = -.085 + .30 * f.y, r = Math.min(f.r, Math.sqrt(Math.max(.0004, (R * .92) ** 2 - h * h))); M.makeScale(f.s, f.s, f.s).setPosition(Math.sin(f.a) * r, y + h, Math.cos(f.a) * r); dots.setMatrixAt(i, M); }); dots.instanceMatrix.needsUpdate = true; } };
  },
  whale(g) { // alive: it swims beside its friend on a ribbon, looks about, blows little stars and shines at night
    const w = new THREE.Group(), body = sphereGeo(1, 56, 36), p = body.attributes.position, col = new Float32Array(p.count * 3), top = new THREE.Color('#5a97d8'), low = new THREE.Color('#fff9f0'), c = new THREE.Color();
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), back = clamp((-z + .1) / 1.1, 0, 1), thin = 1 - .72 * back ** 1.5, line = y + .20 + .24 * back - .10 * z; c.copy(low).lerp(top, smoothstep(line, -.035, .035)); if (line < -.02) c.multiplyScalar(1 - .10 * smoothstep(Math.sin(x * 26), .55, .9)); c.toArray(col, i * 3); p.setXYZ(i, x * .27 * thin, (y * .235 * thin * (y < 0 ? .92 : 1)) + .10 * back ** 2, z * (z < 0 ? .46 : .31)); } body.setAttribute('color', new THREE.BufferAttribute(col, 3)); body.computeVertexNormals();
    const feel = { roughness: .55, clearcoat: .35, sheen: .5 }, soft = (list, o = {}) => { const m = new THREE.Mesh(joined(list), new THREE.MeshPhysicalMaterial({ vertexColors: true, ...feel, ...o })); m.castShadow = true; return m; }; const skin = soft([body], { emissive: '#3f7fd0', emissiveIntensity: 0 }); w.add(skin);
    const f = new Kit(); for (const s of [-1, 1]) { f.add(sphereGeo(1, 18, 14).scale(.030, .043, .015).rotateY(s * .92).translate(s * .188, .010, .195), '#231c30').add(sphereGeo(.0105, 10, 8).translate(s * .190, .026, .217), '#ffffff').add(sphereGeo(1, 14, 10).scale(.036, .022, .010).rotateY(s * .95).translate(s * .205, -.045, .180), '#ff9fb4'); } f.add(torusGeo(.045, .0075, 8, 20, Math.PI * .8).rotateZ(Math.PI * 1.1).rotateX(-.12).translate(0, -.030, .305), '#231c30'); w.add(f.mesh({ roughness: .25, clearcoat: 1 }));
    const leaf = (l, wide) => tinted(sphereGeo(1, 20, 14).scale(l / 2, .020, wide / 2).translate(l / 2, 0, 0), '#4a86c8'), fins = [-1, 1].map((s) => { const q = new THREE.Group(); q.position.set(s * .20, -.095, .03); const m = soft([leaf(.25, .14)]); m.rotation.y = .55; q.add(m); q.scale.x = s; w.add(q); return q; }), tail = new THREE.Group(); tail.position.set(0, .10, -.44); const T = []; for (const s of [-1, 1]) { const q = leaf(.24, .14).rotateY(.62); if (s < 0) { q.scale(-1, 1, 1); const ix = q.index; for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i); ix.setX(i, ix.getX(i + 1)); ix.setX(i + 1, a); } } T.push(q); } tail.add(soft(T)); w.add(tail);
    // it lies on a cloud, and small stars come out of its spout
    const puffs = []; for (const [x, y, z, r] of [[0, -.235, .06, .125], [.13, -.215, -.02, .10], [-.13, -.215, -.01, .105], [.06, -.22, -.16, .095], [-.07, -.215, -.17, .090], [.10, -.22, .15, .080], [-.10, -.22, .15, .085]]) puffs.push(tinted(sphereGeo(r, 20, 14).scale(1, .72, 1).translate(x, y, z), '#ffffff')); const cloud = soft(puffs, { roughness: 1, clearcoat: 0, emissive: '#9fc6ff', emissiveIntensity: .05 }); w.add(cloud);
    const S = tinted(pillow(starShape(.040), .022, 30), '#ffd860'), sm = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .3, emissive: '#ffc23a', emissiveIntensity: .25 }), stars = Array.from({ length: 6 }, (_, i) => { const m = new THREE.Mesh(S, sm); w.add(m); return m; }), halo = shine('#9fd0ff', 1.5), line = string('#ff8fa9', .010), at = new V3(.52, .78, -.10), to = new V3(), knot = new V3(); g.add(w, line); w.add(halo); w.scale.setScalar(.98); let phase = 0, look = 0;
    return { light: { color: '#a8d4ff', at, reach: 1.1 }, tick: ({ t, dt, dark, ahead, up, trail }) => { const go = Math.min(1, ahead / 3); phase += dt * lerp(2.1, 6.5, go); look = lag(look, Math.sin(t * .37) > .55 ? -.75 : .12 * Math.sin(t * .6), dt, 2); to.set(.55 + .07 * Math.sin(t * .8), .80 + .09 * Math.sin(t * 1.15) - .05 * clamp(up, -2, 2), -.05 - .38 * go + .08 * Math.cos(t * .8)); at.lerp(to, dt ? 1 - Math.exp(-dt * 4) : 0); w.position.copy(at); w.rotation.set(.10 * Math.sin(phase) * (.5 + go) - .08, look - trail.side * 1.5, .08 * Math.sin(t * .8)); tail.rotation.x = .42 * Math.sin(phase - .9); fins.forEach((q, i) => { q.rotation.z = (i ? 1 : -1) * (-.35 + .38 * Math.sin(phase * .5 + .3)); }); skin.material.emissiveIntensity = .34 * dark; cloud.material.emissiveIntensity = .05 + .5 * dark; sm.emissiveIntensity = .25 + 1.2 * dark; halo.material.opacity = .5 * dark; stars.forEach((s, i) => { const k = (t * .33 + i / 6) % 1, a = i * 2.4; s.position.set(Math.sin(a) * .16 * k, .22 + .34 * Math.sin(k * 2.3), .05 + Math.cos(a) * .16 * k - .25 * go * k); s.rotation.set(0, t * 2 + i, .3); s.scale.setScalar(Math.max(.01, Math.sin(Math.PI * k) ** .7)); }); knot.set(0, -.20, .16).applyEuler(w.rotation).add(at); line.userData.to(knot, .12); } };
  },
};
/** The five lanterns that Hollo itself holds at night */
for (const id of ['classic', 'moon', 'fireflies', 'paper', 'fanous']) MAKE[id] = (g) => {
  const all = buildLantern(), it = all[id], halo = shine(GLOW[id], .95); it.visible = true; halo.position.y = DEEP[id]; it.add(halo); all.halo.material.dispose(); for (const o of ['classic', 'moon', 'fireflies', 'paper', 'fanous']) if (o !== id) all[o].traverse((m) => { m.geometry?.dispose(); });
  it.scale.multiplyScalar(1.28); g.add(it); it.traverse((m) => { if (m.isMesh) { m.castShadow = !m.material.transparent; m.receiveShadow = false; if (id === 'paper' && m.material.sheen) { m.material.emissive.set('#ff6a3a'); m.material.emissiveIntensity = .32; } } });
  const lit = lamp(it, { day: .12, night: id === 'paper' ? 1.6 : 1.9, halo }), orbit = all.bugs; return { light: { color: GLOW[id], at: new V3(0, DEEP[id] * 1.28, 0), reach: 1 }, tick: ({ t, dark, ahead }) => { lit(dark, id === 'classic' || id === 'fanous' ? .92 + .05 * Math.sin(t * 11) + .04 * Math.sin(t * 17.3) : id === 'moon' ? .9 + .1 * Math.sin(t * 1.4) : 1); if (id === 'fireflies') orbit.forEach(({ bug, origin }, i) => { const k = t * (1.1 + .3 * i + .5 * Math.min(2, ahead)); bug.position.set(origin.x + .026 * Math.sin(k + i * 2), origin.y + .030 * Math.sin(k * 1.3 + i), origin.z - .035 + .034 * Math.cos(k * .9 + i)); }); } };
};

/** What there is to hold under this id, ready to be put in the hand */
export function buildHeld(c, id) {
  const row = HELD.find((h) => h.id === id);
  if (!row) return null;
  const group = new THREE.Group(), made = MAKE[id](group, c);
  return { ...row, ...made, group };
}
