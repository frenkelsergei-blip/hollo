// Home: hollo-engine, characters/costumes.ts. Change it there; the app and the games bring it over.
// (c) 2026 The Hollo authors. All rights reserved: see LICENSE-CHARACTERS.md in Hollo.
// @ts-nocheck: plain JS like the rest of the wardrobe's builders
/**
 * Whole costumes, in the family of the dinosaur and the bee (outfits.ts): a shirt that turns its wearer into something.
 * Each has parts that move by themselves and with the run; four of them give light at night.
 *
 *   COSTUMES   the rows, part of OUTFITS
 *   costume    how each is built. `T` are the tools of dressMore(): places on the cloth, moving parts, felt, metal, lamps
 */
import * as THREE from 'three';
import { capsuleGeo, sphereGeo, torusGeo, tubeGeo } from './geo';
import { bag, belly, flutter, picture, spine } from './outfits';
import { fluffBall, joined, tinted } from './trims';

const TAU = Math.PI * 2, V3 = THREE.Vector3, M4 = THREE.Matrix4, { clamp, lerp } = THREE.MathUtils;

export const COSTUMES = [
  { id: 'ladybug', name: 'Ladybug', slot: 'shirt', style: 'tee', cut: 'knit', lvl: 3, more: 'ladybug', color: '#e5383f', source: 'builtin' },
  { id: 'octopus', name: 'Octopus', slot: 'shirt', style: 'tee', cut: 'knit', lvl: 4, more: 'octopus', color: '#ff8a7a', source: 'builtin' },
  { id: 'astronaut', name: 'Astronaut', slot: 'shirt', style: 'tee', lvl: 4, more: 'astronaut', color: '#f3f5fa', trim: '#ff8a3d', source: 'builtin' },
  { id: 'snail', name: 'Snail with a house', slot: 'shirt', style: 'tee', cut: 'knit', lvl: 5, more: 'snail', color: '#f5d3a4', source: 'builtin' },
  { id: 'dragon', name: 'Dragon', slot: 'shirt', style: 'tee', cut: 'knit', lvl: 5, more: 'dragon', color: '#5a4fc9', source: 'builtin' },
  { id: 'peacock', name: 'Peacock', slot: 'shirt', style: 'tee', lvl: 6, more: 'peacock', color: '#1f86b8', trim: '#f0b93c', source: 'builtin' },
];

/** How much it runs, 0 to 1 */
export const going = (f) => clamp(f.cape * 2.4 + Math.max(0, -f.back) * 6, 0, 1);
/** A tube along points that gets thinner, with a round end */
export const taper = (pts, r0, r1, n = 26, k = 10) => {
  const path = new THREE.CatmullRomCurve3(pts.map((p) => new V3(...p))), g = tubeGeo(path, n, 1, k), p = g.attributes.position, ring = g.parameters.radialSegments + 1, rows = g.parameters.tubularSegments, c = new V3(), v = new V3();
  for (let i = 0; i <= rows; i++) { const u = i / rows, r = lerp(r0, r1, u) * Math.sqrt(Math.max(0, 1 - clamp((u - .92) / .08, 0, 1) ** 2)); path.getPointAt(u, c); for (let j = 0; j < ring; j++) { const q = i * ring + j; v.fromBufferAttribute(p, q).sub(c).multiplyScalar(r).add(c); p.setXYZ(q, v.x, v.y, v.z); } }
  g.computeVertexNormals(); return g;
};
export const gloss = (color, more = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: .3, clearcoat: .7, clearcoatRoughness: .2, ...more });
/** A tongue of fire, yellow at its foot and red at its tip; it needs no light. Its colours are in its points: draw it with FIRE(). */
export const FIRE = () => new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
export const fire = (w, h, k = 24) => { const hues = ['#fff2a0', '#ffd23a', '#ff9d22', '#ff6418'].map((q) => new THREE.Color(q)), s = sphereGeo(1, k, k), p = s.attributes.position, col = []; for (let i = 0; i < p.count; i++) { const v = (p.getY(i) + 1) / 2, a = Math.atan2(p.getX(i), p.getZ(i)), r = w * Math.sin(Math.PI * Math.min(1, v ** .62)) ** .9 * (1 + .10 * Math.cos(a * 3 + v * 3)), u = clamp(v * 3.4 - .15 - .7 * Math.max(0, Math.cos(a)) * (1 - v), 0, 2.999), j = Math.floor(u); p.setXYZ(i, Math.sin(a) * r + .07 * h * Math.sin(v * 4), v * h, Math.cos(a) * r); col.push(...hues[j].clone().lerp(hues[j + 1], u - j).toArray()); } s.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); s.computeVertexNormals(); return s; };
/** A box with soft edges, its back at z = 0 */
export const soft = (w, h, d, r = .03) => { const s = new THREE.Shape(), a = w / 2 - .012, b = h / 2 - .012; s.moveTo(-a + r, -b); s.lineTo(a - r, -b); s.quadraticCurveTo(a, -b, a, -b + r); s.lineTo(a, b - r); s.quadraticCurveTo(a, b, a - r, b); s.lineTo(-a + r, b); s.quadraticCurveTo(-a, b, -a, b - r); s.lineTo(-a, -b + r); s.quadraticCurveTo(-a, -b, -a + r, -b); return new THREE.ExtrudeGeometry(s, { depth: d - .024, bevelEnabled: true, bevelSize: .012, bevelThickness: .012, bevelSegments: 3, curveSegments: 6 }).translate(0, 0, .012); };

/** A round piece sewn on the front, with a picture on it: rx (along the body) by ry around the height y */
const badge = ({ on, add, sweep, withRim }, c, y, rx, ry, mat, map, edge) => {
  const R = c.radiusAt(y), g = sweep((u, v, out) => { const a = u * TAU, k = v; return on(y + Math.sin(a) * k * ry, Math.cos(a) * k * rx / R, .006 + .020 * Math.sqrt(1 - k ** 4), out); }, 60, 10);
  const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) { const a = uv.getX(i) * TAU, k = uv.getY(i); uv.setXY(i, .5 + Math.cos(a) * k * .5, .5 + Math.sin(a) * k * .5); } mat.side = THREE.DoubleSide; if (map) mat.map = map; add(tubeGeo(new THREE.CatmullRomCurve3(Array.from({ length: 48 }, (_, i) => { const a = i / 48 * TAU; return on(y + Math.sin(a) * ry, Math.cos(a) * rx / R, .010, new V3()); }), true), 96, .014, 8, true), edge); return add(g, withRim(mat, .3));
};

export const costume = {
  /** Red wing cases with black dots on the back. They lift when one runs, and clear wings hum underneath. */
  ladybug(c, color, T) {
    const { on, top, low, at, add, live, felt, withRim, sweep, back } = T, black = '#2b2430';
    const roll = sweep((u, v, out) => { const phi = u * TAU, q = -v * TAU; return on(top(phi) + .052 + .062 * Math.sin(q), phi, .030 + .050 * Math.cos(q), out); }, 72, 14, true); add(roll, felt(black));
    const front = []; for (const [phi, k, q] of [[0, .62, .085], [-.34, .30, .075], [.34, .30, .075], [-.62, .66, .085], [.62, .66, .085], [-.98, .28, .070], [.98, .28, .070]]) { const y = lerp(low, top(phi), k); front.push(tinted(sweep((u, v, out) => { const a = u * TAU; return on(y + Math.sin(a) * v * q, phi + Math.cos(a) * v * q / c.radiusAt(y), .004 + .012 * Math.sqrt(1 - v ** 4), out); }, 28, 6), black)); }
    add(joined(front), gloss(black, { side: THREE.DoubleSide, roughness: .5 }));
    if (!back) return;
    const y1 = top(Math.PI) - .055, y0 = low + .010, R = c.radiusAt((y0 + y1) / 2), W = .82 / R, shell = withRim(gloss('#e8343c', { side: THREE.DoubleSide }), .4), dot = gloss(black, { side: THREE.DoubleSide });
    flutter(c, T, [[0, .60, .36, .30], [1, .46, .28, -.25]], { y: lerp(y0, y1, .62), hide: true });
    // the dark shield over the shoulders, with its two white spots and two feelers
    const cap = y1 + .055, shieldP = (u, v, more, out) => { const x = u * 2 - 1, e = Math.sqrt(Math.max(0, 1 - Math.abs(x) ** 3)); return on(cap - .015 + (v - .52) * .205 * (.45 + .55 * e), Math.PI + x * .50 / R, .010 + .135 * e * Math.sin(Math.PI * clamp(v, .001, .999)) ** .6 + more, out); };
    add(sweep((u, v, out) => shieldP(u, v, 0, out), 40, 18), withRim(gloss(black, { side: THREE.DoubleSide }), .5)); add(joined([-1, 1].map((s) => sweep((u, v, out) => { const a = u * TAU; return shieldP(.5 + s * .25 + Math.cos(a) * v * .085, .60 + Math.sin(a) * v * .24, .005 + .006 * Math.sqrt(1 - v ** 4), out); }, 26, 6))), gloss('#fff6ea', { side: THREE.DoubleSide }));
    for (const s of [-1, 1]) live(new M4().setPosition(shieldP(.5 + s * .13, .80, -.01, new V3())), joined([taper([[0, 0, 0], [-s * .02, .08, -.02], [-s * .07, .155, -.05], [-s * .125, .180, -.07]], .013, .010, 20, 8), sphereGeo(.030, 16, 12).translate(-s * .130, .181, -.072)]), gloss(black), (o, t, f) => o.rotation.set(-f.back * 2 + .05 * Math.sin(t * 2.6 + s), 0, f.side * 2 + s * .05 * Math.sin(t * 3.1)));
    const under = sweep((u, v, out) => { const a = u * 2 - 1, k = Math.sqrt(1 - .92 * (v * 2 - 1) ** 2); return on(lerp(y0, y1, v), Math.PI + a * W * .72 * k, .012 + .02 * (1 - a * a) * k, out); }, 30, 20); add(under, felt(black));
    for (const s of [-1, 1]) {
      const pin = at(y1 - .03, Math.PI - s * .05, .04), P = (u, v, more, out) => { const e = clamp(v * 2 - 1, -1, 1), k = Math.sqrt(Math.max(0, 1 - Math.abs(e) ** 2.3)), full = Math.sqrt(Math.max(0, 1 - u * u)); return on(lerp(y0, y1, v), Math.PI - s * (.006 + u * W * k), .022 + .20 * full * k ** .8 * (1 - .18 * e) + more, out).sub(pin); };
      const g = live(new M4().setPosition(pin), sweep((u, v, out) => P(u, v, 0, out), 30, 34), shell, (o, t, f) => { const w = (o.userData.w = lerp(o.userData.w ?? 0, going(f), .12)); o.rotation.set(-.55 * w, s * .50 * w, s * (.62 * w) + .015 * Math.sin(t * 2)); });
      const spots = [[.22, .80, .062], [.62, .62, .070], [.24, .46, .078], [.68, .30, .060], [.26, .17, .055]].map(([u0, v0, r]) => sweep((a, k, out) => { const q = a * TAU, e = k * r; const kk = Math.sqrt(Math.max(.05, 1 - Math.abs(v0 * 2 - 1) ** 2.3)); return P(Math.abs(u0 + Math.cos(q) * e / (W * R * kk)), v0 + Math.sin(q) * e / (y1 - y0), .005 + .006 * Math.sqrt(1 - k * k), out); }, 26, 5));
      const m = new THREE.Mesh(joined(spots.map((q) => tinted(q, black))), dot); m.receiveShadow = true; g.add(m);
    }
  },

  /** Eight arms round the hem that curl and wave. Their suckers shine in the dark, and a sleepy head lies on the back. */
  octopus(c, color, T) {
    const { frame, low, top, add, live, felt, lamp, withRim, back } = T, skin = felt(color, { bumpScale: .25 }), pale = lamp(new THREE.MeshStandardMaterial({ color: '#ffe3d2', emissive: '#ff9d7a', roughness: .5 }), 1.1, .06);
    const line = [[0, .07, -.05], [0, -.01, .08], [0, -.055, .22], [0, -.03, .37], [0, .075, .45], [0, .165, .395], [0, .155, .315]], arm = taper(line, .105, .026, 34, 12), path = new THREE.CatmullRomCurve3(line.map((q) => new V3(...q))), cups = [];
    for (const u of [.22, .32, .42, .51, .59, .67, .74, .81, .87]) { const q = path.getPointAt(u), d = path.getTangentAt(u), rad = lerp(.105, .026, u), n = new V3(0, -d.z, d.y), r = rad * .40; for (const e of [-1, 1]) cups.push(joined([sphereGeo(r, 12, 6).scale(1, 1, .34), torusGeo(r * .66, r * .22, 5, 12).translate(0, 0, r * .28)]).applyMatrix4(new M4().makeBasis(new V3(1, 0, 0), new V3().crossVectors(n, new V3(1, 0, 0)), n).setPosition(q.x + e * rad * .46, q.y + n.y * rad * .86, q.z + n.z * rad * .86))); }
    const cup = joined(cups);
    for (let i = 0; i < 8; i++) {
      const phi = (i + .5) / 8 * TAU, m = frame(low + .065, phi, -.01), g = live(m, arm, skin, (o, t, f) => { const k = going(f), w = t * (1.5 + 3.4 * k) + i * 2.1; o.quaternion.copy(o.userData.sway.rest); o.rotateY(.26 * Math.sin(w) + f.side * 2).rotateX(.10 * Math.sin(w * .8 + 1) - .22 * k * Math.max(-.4, Math.cos(phi + Math.PI))); o.scale.setScalar(1 + .05 * Math.sin(w * 1.1)); });
      g.add(new THREE.Mesh(cup, pale));
    }
    if (back) bag(c, T, { skin, rim: felt(new THREE.Color(color).offsetHSL(0, 0, -.06)), tall: 1.22, eye: .088, spread: .40, blush: '#ff5f7c' });
    const dots = []; for (let i = 0; i < 9; i++) { const phi = -.62 + i % 3 * .62 + (i > 2 && i < 6 ? .31 : 0), y = lerp(low + .16, top(phi) - .08, Math.floor(i / 3) / 2); dots.push(sphereGeo(.030 + .012 * (i * 7 % 3), 16, 10).scale(1, 1, .3).applyMatrix4(frame(y, phi, .004))); } add(joined(dots), withRim(new THREE.MeshStandardMaterial({ color: '#ffb7a3', roughness: .7 }), .3));
  },

  /** A space suit: a ring round the neck, lights on the chest, and a rocket pack whose flames wake when one runs. */
  astronaut(c, color, T) {
    const { on, frame, at, low, top, add, live, lamp, metal, sweep, withRim, back } = T, orange = gloss('#ff8a3d', { roughness: .45, clearcoat: .3 }), grey = metal('#c5ccd8', .32), white = withRim(gloss('#fafbff', { roughness: .4 }), .4);
    const ring = (y, r, off, mat, lift = 0) => add(sweep((u, v, out) => { const phi = u * TAU, q = -v * TAU; return on(y(phi) + lift + r * Math.sin(q), phi, off + r * Math.cos(q), out); }, 84, 12, true), mat);
    ring(top, .046, .030, grey, .035); ring(top, .020, .050, orange, -.030); add(sweep((u, v, out) => on(low + .030 + v * .075, u * TAU, .006 + .022 * Math.sin(Math.PI * v) ** .35, out), 84, 8, true), withRim(gloss('#ff8a3d', { roughness: .55, clearcoat: .2, side: THREE.DoubleSide }), .4));
    const mid = lerp(low, top(0), .52), box = frame(mid, 0, .012), tone = (k, day, hue) => lamp(new THREE.MeshStandardMaterial({ color: hue, emissive: hue, roughness: .35 }), k, day);
    add(soft(.40, .23, .06).applyMatrix4(box), white); add(soft(.17, .125, .02, .02).translate(-.085, .022, .055).applyMatrix4(box), new THREE.MeshStandardMaterial({ color: '#2c3a5c', roughness: .3 }));
    const map = picture(128, 96, (x) => { x.fillStyle = '#10243f'; x.fillRect(0, 0, 128, 96); x.strokeStyle = '#6ff0d2'; x.lineWidth = 6; x.lineJoin = x.lineCap = 'round'; x.beginPath(); x.moveTo(8, 52); x.lineTo(40, 52); x.lineTo(52, 24); x.lineTo(68, 76); x.lineTo(80, 52); x.lineTo(120, 52); x.stroke(); });
    const screen = new THREE.PlaneGeometry(.142, .098).translate(-.085, .022, .0785).applyMatrix4(box); add(screen, lamp(new THREE.MeshStandardMaterial({ map, emissive: '#ffffff', emissiveMap: map, roughness: .3 }), 1, .45), false);
    [['#ff5a5f', .055, .055], ['#ffd23e', .115, .055], ['#4fd08a', .055, -.005], ['#5cb8ff', .115, -.005]].forEach(([hue, x, y], i) => live(box.clone().multiply(new M4().makeTranslation(x, y, .062)), sphereGeo(.021, 16, 10).scale(1, 1, .6), tone(1.3, .25, hue), (o, t) => o.scale.setScalar(Math.floor(t * 1.6) % 4 === i ? 1.22 : 1), false));
    add(joined([-.12, -.04, .04, .12].map((x) => soft(.05, .022, .016, .008).translate(x, -.078, .055))).applyMatrix4(box), orange);
    if (!back) return;
    const y = lerp(low, top(Math.PI), .60), m = frame(y, Math.PI, 0); m.scale(new V3(1.36, 1.36, 1.25));
    // ribbed hoses run from the pack round to the box on the chest
    for (const s of [-1, 1]) { const run = new THREE.CatmullRomCurve3(Array.from({ length: 17 }, (_, i) => { const k = i / 16, phi = s * lerp(.19 / c.radiusAt(mid), Math.PI - .30 / c.radiusAt(y), k); return at(lerp(mid + .01, y - .12, k) - .055 * Math.sin(Math.PI * k), phi, .034 + .020 * Math.sin(Math.PI * k)); })), g = tubeGeo(run, 150, .030, 9), p = g.attributes.position, ringN = g.parameters.radialSegments + 1, rows = g.parameters.tubularSegments, o = new V3(), w = new V3(); for (let i = 0; i <= rows; i++) { run.getPointAt(i / rows, o); const k = 1 + .20 * Math.sin(i / rows * TAU * 27); for (let j = 0; j < ringN; j++) { w.fromBufferAttribute(p, i * ringN + j).sub(o).multiplyScalar(k).add(o); p.setXYZ(i * ringN + j, w.x, w.y, w.z); } } g.computeVertexNormals(); add(g, orange); }
    // a patch of the journey on one side of the chest, a small flag on the other
    const patch = picture(192, 192, (x) => { x.fillStyle = '#23356b'; x.fillRect(0, 0, 192, 192); x.fillStyle = '#fff3c4'; for (const [a, b, q] of [[40, 52, 4], [150, 40, 5], [148, 140, 4], [52, 146, 5], [98, 26, 3]]) { x.beginPath(); x.arc(a, b, q, 0, TAU); x.fill(); } x.fillStyle = '#ff9a5a'; x.beginPath(); x.arc(96, 98, 40, 0, TAU); x.fill(); x.fillStyle = '#ffc08a'; x.beginPath(); x.ellipse(86, 86, 24, 14, -.4, 0, TAU); x.fill(); x.strokeStyle = '#8df0c0'; x.lineWidth = 11; x.beginPath(); x.ellipse(96, 98, 70, 19, -.35, -.55, Math.PI + .55); x.stroke(); });
    { const pm = frame(lerp(low, top(.62), .74), .62, .006); add(new THREE.CircleGeometry(.072, 34).translate(0, 0, .012).applyMatrix4(pm), new THREE.MeshStandardMaterial({ map: patch, roughness: .7 }), false); add(torusGeo(.073, .011, 8, 36).translate(0, 0, .008).applyMatrix4(pm), orange); }
    add(soft(.36, .44, .17, .07).applyMatrix4(m), white); add(soft(.20, .10, .03, .03).translate(0, .07, .165).applyMatrix4(m), orange);
    const tanks = [], ends = [], bands = []; for (const s of [-1, 1]) { tanks.push(capsuleGeo(.092, .30, 8, 22).translate(s * .235, .01, .115)); ends.push(new THREE.CylinderGeometry(.045, .085, .09, 22).translate(s * .235, -.275, .115)); for (const h of [.10, -.08]) bands.push(torusGeo(.093, .014, 8, 26).rotateX(Math.PI / 2).translate(s * .235, h, .115)); } add(joined(tanks).applyMatrix4(m), withRim(gloss('#f2f4fa', { roughness: .25 }), .4)); add(joined(ends).applyMatrix4(m), grey); add(joined(bands).applyMatrix4(m), tone(1.5, .2, '#5cc8ff'));
    const flame = joined([['#ff7a2f', 1, .85], ['#ffd34a', .66, .95], ['#fffbe0', .36, 1]].map(([k, w]) => tinted(spine(.115 * w, .34 * w, .115 * w).rotateX(Math.PI), k))), hot = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: .85, blending: THREE.AdditiveBlending, depthWrite: false });
    for (const s of [-1, 1]) live(m.clone().multiply(new M4().makeTranslation(s * .235, -.30, .115)), flame, hot, (o, t, f) => { const w = (o.userData.w = lerp(o.userData.w ?? 0, going(f), .14)); o.visible = w > .04; o.scale.set(.8 + .2 * w, w * (1 + .16 * Math.sin(t * 41 + s) + .10 * Math.sin(t * 67)), .8 + .2 * w); }, false);
    add(joined([[-.045, -.10], [.045, -.10], [-.045, -.15], [.045, -.15]].map(([a, b]) => soft(.066, .024, .016, .008).translate(a, b, .160))).applyMatrix4(m), grey); add(soft(.30, .035, .02, .010).translate(0, -.045, .158).applyMatrix4(m), withRim(gloss('#dfe4ee'), .3));
    add(new THREE.CylinderGeometry(.008, .010, .20, 8).translate(.10, .30, .08).applyMatrix4(m), grey); live(m.clone().multiply(new M4().makeTranslation(.10, .42, .08)), sphereGeo(.030, 16, 12), tone(1.6, .3, '#ff5a5f'), (o, t) => o.scale.setScalar(t % 1.4 < .7 ? 1.12 : .86), false);
  },

  /** A snail that carries its house: round windows that are lit in the evening, a small door, and smoke from the chimney. */
  snail(c, color, T) {
    const { on, at, frame, low, top, add, live, felt, lamp, sweep, withRim, back } = T;
    add(sweep((u, v, out) => { const phi = u * TAU, q = -v * TAU, w = 1 + .07 * Math.sin(phi * 26); return on(top(phi) + .052 + .060 * w * Math.sin(q), phi, .030 + .050 * w * Math.cos(q), out); }, 150, 12, true), felt('#d9825f'));
    badge(T, c, lerp(low, top(0), .50), .30, .22, felt('#ffffff'), picture(256, 256, (x) => { x.scale(2.56, 2.56); x.fillStyle = '#f0a062'; x.fillRect(0, 0, 100, 100); x.beginPath(); for (let i = 0; i <= 120; i++) { const a = i / 120 * 15.5; x.lineTo(50 + Math.cos(a) * 38 * Math.exp(-.12 * a), 50 + Math.sin(a) * 38 * Math.exp(-.12 * a)); } x.strokeStyle = '#fff0d2'; x.lineWidth = 7; x.lineCap = x.lineJoin = 'round'; x.stroke(); x.beginPath(); x.arc(50, 50, 47, 0, TAU); x.strokeStyle = '#d9693f'; x.lineWidth = 7; x.stroke(); }), felt('#d9825f'));
    // two feelers look over the collar
    for (const s of [-1, 1]) { const y = top(s * 1.02) + .07; live(new M4().setPosition(at(y, s * 1.02, .045)), taper([[0, -.03, 0], [s * .012, .05, .010], [s * .040, .13, .012]], .020, .017, 14, 10), felt('#e9a06e'), (o, t, f) => o.rotation.set(-f.back * 2 + .10 * Math.sin(t * 1.7 + s * 1.3), 0, f.side * 2 - s * .10 * Math.max(0, Math.sin(t * .9 + s)))).add(new THREE.Mesh(joined([tinted(sphereGeo(.034, 18, 14).translate(s * .042, .155, .012), '#2b1d24'), tinted(sphereGeo(.010, 8, 6).translate(s * .042 - .012, .172, .038), '#ffffff')]), new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .25, clearcoat: .8 }))); }
    if (!back) return;
    const y = lerp(low, top(Math.PI), .66), m = frame(y, Math.PI, 0).scale(new V3(1.42, 1.42, 1.35)), b = .150, r0 = .345, end = Math.PI * 5.1, from = -2.0, R = (a) => r0 * Math.exp(-b * a), thick = (a) => .425 * R(a), deep = (a) => .055 + .19 * (1 - R(a) / r0) - .15 * clamp(1 - a / .75, 0, 1) ** 2, heart = (a, out) => out.set(Math.sin(from + a) * R(a), Math.cos(from + a) * R(a), deep(a));
    // the shell: one long horn rolled up, its colour goes from honey to rose, with a darker line now and then
    const P = new V3(), N = 150, K = 18, shell = sweep((u, v, out) => { const a = u * end, q = v * TAU, w = thick(a) * Math.sqrt(1 - clamp((u - .985) / .015, 0, 1) ** 2) * (1 + .026 * Math.sin(a * 5.2)); heart(a, P); return out.set(P.x + Math.sin(from + a) * Math.cos(q) * w, P.y + Math.cos(from + a) * Math.cos(q) * w, P.z + Math.sin(q) * w * 1.08); }, N, K), p = shell.attributes.position, col = new Float32Array(p.count * 3), k = new THREE.Color(), one = new THREE.Color('#e99a5c'), two = new THREE.Color('#e4687c'), line = new THREE.Color('#fbe3bd');
    const row = p.count / Math.round(p.count / (K + 1)), rows = p.count / row; for (let i = 0; i < p.count; i++) { const u = Math.floor(i / row) / (rows - 1), v = i % row / (row - 1); k.copy(one).lerp(two, clamp(u * 1.5, 0, 1)); const band = Math.sin(v * TAU); if (band > .30 && band < .62) k.lerp(line, .8); k.multiplyScalar(1 - .13 * Math.max(0, Math.sin(u * end * 5.2)) ** 3 - .10 * clamp(-Math.sin(v * TAU), 0, 1)); k.toArray(col, i * 3); } shell.setAttribute('color', new THREE.BufferAttribute(col, 3));
    add(shell.applyMatrix4(m), withRim(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .38, clearcoat: .55, side: THREE.DoubleSide }), .4));
    const wood = gloss('#8a5638', { roughness: .6, clearcoat: .2 }), glass = lamp(new THREE.MeshStandardMaterial({ color: '#ffe9a8', emissive: '#ffb93d', roughness: .3 }), 1.7, .10), panes = [], frames = [];
    const spot = (a, tilt = .55) => { heart(a, P); const w = thick(a), sx = Math.sin(from + a), cy = Math.cos(from + a); return new M4().makeRotationFromEuler(new THREE.Euler(-cy * tilt, sx * tilt, 0)).setPosition(P.x + sx * w * Math.sin(tilt), P.y + cy * w * Math.sin(tilt), P.z + Math.cos(tilt) * w * 1.08); };
    for (const [a, r] of [[1.25, .058], [2.75, .052], [6.9, .034]]) { const q = spot(a); panes.push(sphereGeo(r, 22, 10).scale(1, 1, .28).applyMatrix4(q)); frames.push(torusGeo(r, r * .22, 8, 26).applyMatrix4(q), new THREE.BoxGeometry(r * 2, r * .2, r * .3).translate(0, 0, r * .28).applyMatrix4(q), new THREE.BoxGeometry(r * .2, r * 2, r * .3).translate(0, 0, r * .28).applyMatrix4(q)); }
    const dq = spot(.72, .06), door = new THREE.Shape(); door.moveTo(-.052, -.085); door.lineTo(.052, -.085); door.lineTo(.052, .02); door.absarc(0, .02, .052, 0, Math.PI); door.closePath(); add(new THREE.ExtrudeGeometry(door, { depth: .018, bevelEnabled: true, bevelSize: .008, bevelThickness: .008, bevelSegments: 2, curveSegments: 10 }).applyMatrix4(dq).applyMatrix4(m), gloss('#4aa7a0', { roughness: .5 })); panes.push(sphereGeo(.013, 10, 8).translate(.030, -.03, .032).applyMatrix4(dq));
    const lit = add(joined(panes).applyMatrix4(m), glass); lit.geometry.computeBoundingSphere(); const lantern = new THREE.Object3D(); lantern.position.copy(lit.geometry.boundingSphere.center); lit.add(lantern); c.beacon = { color: '#ffc45e', from: lantern }; add(joined(frames).applyMatrix4(m), wood);
    const top0 = heart(2.06, new V3()), up0 = thick(2.06); top0.y += up0 + .045; add(joined([tinted(new THREE.CylinderGeometry(.052, .060, .19, 20).translate(top0.x, top0.y, top0.z), '#c9604a'), tinted(torusGeo(.056, .018, 8, 22).rotateX(Math.PI / 2).translate(top0.x, top0.y + .095, top0.z), '#8a4a3c')]).applyMatrix4(m), withRim(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .7 }), .4));
    const mouth = new V3(top0.x, top0.y + .11, top0.z).applyMatrix4(m), fog = new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, opacity: .62, roughness: 1, depthWrite: false }); for (let i = 0; i < 4; i++) live(new M4().setPosition(mouth), sphereGeo(.05, 14, 10), fog, (o, t, f) => { const n = (t * .34 + i / 4) % 1; o.position.set(mouth.x + .05 * Math.sin(t * 1.4 + i * 2) * n, mouth.y + .36 * n, mouth.z - n * (.05 + f.cape * .8)); o.scale.setScalar(Math.max(.01, (.45 + 1.0 * n) * Math.sin(Math.PI * n) ** .6)); }, false);
  },

  /** Wings that spread when one runs, golden horns and spikes, and a flame at the end of the tail that lights the night. */
  dragon(c, color, T) {
    const { frame, at, low, top, add, live, felt, lamp, back } = T, skin = felt(color, { bumpScale: .4 }), gold = gloss('#f5b93a', { roughness: .32 });
    belly(c, T, ['#ffd98a', '#f29a3a']);
    if (!back) return;
    const y0 = top(Math.PI), hy = bag(c, T, { skin, rim: felt(new THREE.Color(color).offsetHSL(0, 0, -.06)), spread: .44 });
    for (const s of [-1, 1]) { const m = frame(hy + .10, Math.PI + s * .34 / c.radiusAt(y0), .10); add(taper([[0, 0, 0], [s * .02, .07, .05], [s * .055, .15, .07], [s * .06, .22, .045]], .048, .012, 18, 12).applyMatrix4(m), gold); }
    for (let i = 0; i < 5; i++) { const k = i / 4, y = lerp(y0 - .02, low + .13, k), big = lerp(.23, .15, k), m = frame(y, Math.PI, i < 2 ? .125 - .02 * i : .010); m.multiply(new M4().makeRotationX(Math.PI / 2 - .7)); live(m, spine(big * .40, big, big * .34), gold, (g, t, f) => { g.quaternion.copy(g.userData.sway.rest); g.rotateZ(f.side * 1.6 + .04 * Math.sin(t * 2 - i)); }); }
    // the wing: three fingers from the shoulder, with skin stretched between them
    const tips = [[.30, .44], [.70, .30], [.72, -.08], [.42, -.30], [.10, -.24]], pts = [], uv = [], ix = [], nu = 32, nv = 10, big = 1.42, span = tips.length - 1, bend = (x, y) => -.16 * x * x + .05 * y;
    for (let i = 0; i <= nu; i++) { const u = i / nu * span, j = Math.min(span - 1, Math.floor(u)), w = u - j, dip = 1 - (j ? .24 : .10) * Math.sin(Math.PI * w), ex = lerp(tips[j][0], tips[j + 1][0], w) * dip, ey = lerp(tips[j][1], tips[j + 1][1], w) * dip; for (let k = 0; k <= nv; k++) { const v = k / nv, x = ex * v, y = ey * v; pts.push(x, y, bend(x, y) - .035 * Math.sin(Math.PI * w) * v); uv.push(u / span, v); if (i && k) { const a = (i - 1) * (nv + 1) + k - 1, b = a + nv + 1; ix.push(a, b, a + 1, b, b + 1, a + 1); } } }
    const skinGeo = new THREE.BufferGeometry(); skinGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); skinGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); skinGeo.setIndex(ix); skinGeo.computeVertexNormals();
    const map = picture(64, 128, (x) => { const g = x.createLinearGradient(0, 128, 0, 0); g.addColorStop(0, '#e2574c'); g.addColorStop(.55, '#ff8f4d'); g.addColorStop(1, '#ffc765'); x.fillStyle = g; x.fillRect(0, 0, 64, 128); }), web = new THREE.MeshPhysicalMaterial({ map, side: THREE.DoubleSide, roughness: .5, sheen: .5 });
    const bones = joined(tips.slice(0, 4).map(([x, y], i) => taper([[0, 0, .006], [x * .5, y * .5 + (i < 2 ? .05 : .02), bend(x * .5, y * .5) + .010], [x, y, bend(x, y)]], i ? .021 : .032, .010, 18, 8))), wy = lerp(low, y0, .64);
    for (const s of [-1, 1]) { const pin = at(wy, Math.PI - s * .60, .03), g = live(new M4().setPosition(pin), skinGeo, web, (o, t, f) => { const w = (o.userData.w = lerp(o.userData.w ?? 0, going(f), .10)), beat = Math.sin(t * lerp(1.8, 11, w)) * lerp(.05, .34, w); o.rotation.set(0, s * (lerp(.86, .36, w) + beat), s * lerp(-.22, .16, w)); o.scale.set(s * lerp(.80, 1.12, w) * big, lerp(.88, 1.12, w) * big, big); }); g.scale.x = s; const b = new THREE.Mesh(bones, skin); b.castShadow = true; g.add(b); }
    // the tail, with its flame
    const tail = taper([[0, 0, 0], [0, -.05, .20], [0, -.05, .38], [0, .05, .53], [0, .18, .59]], .135, .030, 30, 14), g = live(frame(low + .10, Math.PI, -.06).scale(new V3(1.3, 1.3, 1.3)), tail, skin, (o, t, f) => { const k = going(f); o.quaternion.copy(o.userData.sway.rest); o.rotateY(f.side * 2.6 + (.14 + .20 * k) * Math.sin(t * (2 + 5.5 * k))).rotateX(-.10 * k); fire.scale.set(1 + .06 * Math.sin(t * 13), 1 + .13 * Math.sin(t * 9.3) + .07 * Math.sin(t * 17), 1 + .06 * Math.cos(t * 13)); fire.rotation.z = .10 * Math.sin(t * 7); });
    const ridge = new THREE.Mesh(joined([[-.02 + .115, .16, .5], [-.05 + .10, .30, .45], [.03 + .065, .43, .9]].map(([y, z, a], i) => spine(.046 - .008 * i, .105 - .018 * i, .034).applyMatrix4(new M4().makeRotationX(a - .3).setPosition(0, y, z)))), gold); g.add(ridge);
    const fire = new THREE.Mesh(joined([['#ff6a2e', 1], ['#ffc23a', .68]].map(([k, w], i) => tinted(spine(.095 * w, .27 * w, .095 * w).translate(0, 0, i * .034), k))), lamp(new THREE.MeshStandardMaterial({ vertexColors: true, emissive: '#ff8a2a', roughness: .5 }), 1.7, .35)); fire.position.set(0, .19, .59); g.add(fire); c.beacon = { color: '#ff9a45', from: fire };
  },

  /** A fan of feathers that opens when one stands and streams behind when one runs. At night its eyes light up one after another. */
  peacock(c, color, T) {
    const { on, frame, low, top, add, live, lamp, sweep, withRim, back } = T;
    add(sweep((u, v, out) => { const phi = u * TAU, q = -v * TAU, w = .040 + .010 * Math.abs(Math.sin(phi * 9)); return on(top(phi) + .030 + w * Math.sin(q), phi, .026 + w * Math.cos(q), out); }, 110, 10, true), gloss('#f0b93c', { roughness: .35 }));
    badge(T, c, lerp(low, top(0), .50), .60, (top(0) - low) * .41, gloss('#ffffff', { roughness: .55, clearcoat: .2 }), picture(384, 256, (x) => { x.fillStyle = '#14708f'; x.fillRect(0, 0, 384, 256); const dab = (a, b, r, k) => { x.beginPath(); x.ellipse(a, b, r, r * 1.1, 0, 0, TAU); x.fillStyle = k; x.fill(); }; for (let r = 0; r < 7; r++) for (let i = 0; i < 9; i++) { const a = i * 48 + r % 2 * 24, b = 262 - r * 40; dab(a, b, 34, '#0f4f7d'); dab(a, b + 1, 30, r % 2 ? '#1fa39a' : '#2bb7a4'); dab(a, b - 8, 14, '#f0b93c'); dab(a, b - 9, 8, '#26349c'); } }), gloss('#f0b93c', { roughness: .35 }));
    if (!back) return;
    const draw = (glow) => (x, w, h) => {
      if (glow) { x.fillStyle = '#000'; x.fillRect(0, 0, w, h); } else { const g = x.createLinearGradient(0, h, 0, 0); g.addColorStop(0, '#0f6f78'); g.addColorStop(.55, '#17a086'); g.addColorStop(1, '#7fcf5a'); x.fillStyle = g; x.fillRect(0, 0, w, h); x.lineWidth = 2; for (let i = 0; i < 46; i++) { const y = h - i * h / 42; x.strokeStyle = i % 2 ? 'rgba(255,240,150,.32)' : 'rgba(0,60,80,.30)'; for (const s of [-1, 1]) { x.beginPath(); x.moveTo(w / 2, y); x.quadraticCurveTo(w / 2 + s * w * .3, y - 12, w / 2 + s * w * .55, y - 52); x.stroke(); } } x.strokeStyle = '#f3e3a0'; x.lineWidth = 5; x.beginPath(); x.moveTo(w / 2, h); x.lineTo(w / 2, h * .3); x.stroke(); }
      const eye = (rx, ry, k, y = .20) => { x.beginPath(); x.ellipse(w / 2, h * y, rx * w, ry * h, 0, 0, TAU); x.fillStyle = k; x.fill(); };
      if (glow) { eye(.33, .122, '#c98a18'); eye(.25, .092, '#1fc7c0'); eye(.15, .056, '#3f6bff', .21); } else { eye(.37, .137, '#e9b03a'); eye(.31, .114, '#b5722c'); eye(.25, .092, '#27c4bd'); eye(.155, .058, '#26349c', .21); eye(.05, .018, '#cfe6ff', .185); }
    }, map = picture(128, 384, draw(false)), light = picture(128, 384, draw(true));
    const leaf = (long, wide) => { const n = 24, k = 8, p = [], uv = [], ix = []; for (let i = 0; i <= n; i++) { const v = 1 - (1 - i / n) ** 1.7, w = wide * (.16 + .84 * clamp((v - .10) / .62, 0, 1) ** 1.3) * Math.sqrt(Math.max(0, 1 - clamp((v - .74) / .26, 0, 1) ** 2)); for (let j = 0; j <= k; j++) { const u = j / k - .5; p.push(u * w, v * long, .05 * v * v - 1.1 * u * u * w); uv.push(.5 + u * clamp(w / wide, .1, 1), v); if (i && j) { const a = (i - 1) * (k + 1) + j - 1, b = a + k + 1; ix.push(a, a + 1, b, b, a + 1, b + 1); } } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.computeVertexNormals(); return g; };
    const mats = [0, 1, 2].map(() => new THREE.MeshPhysicalMaterial({ map, emissiveMap: light, emissive: '#ffffff', emissiveIntensity: 0, side: THREE.DoubleSide, roughness: .42, sheen: .6, sheenColor: new THREE.Color('#7df0d0') })), base = frame(low + .22, Math.PI, .03), fan = { w: 1 };
    let last = -1; const step = (t, f) => { if (t === last) return; const dt = clamp(t - last, 0, .05); last = t; fan.w += ((f.cape > .045 ? 0 : 1) - fan.w) * (1 - Math.exp(-dt * (f.cape > .045 ? 7 : 3))); mats.forEach((m, i) => (m.emissiveIntensity = 1.25 * c.dark * (.45 + .55 * Math.max(0, Math.sin(t * 1.5 - i * 2.1))))); };
    for (const [n, long, wide, out, spread, tilt] of [[13, 1.42, .30, 0, 1.40, .26], [10, 1.04, .27, .035, 1.22, .40]]) { const g = leaf(long, wide); for (let i = 0; i < n; i++) { const a = (i / (n - 1) * 2 - 1) * spread; live(base.clone().multiply(new M4().makeTranslation(0, 0, out + .004 * (i % 2))), g, mats[(i + (out ? 1 : 0)) % 3], (o, t, f) => { step(t, f); const w = fan.w, k = w * w * (3 - 2 * w); o.quaternion.copy(o.userData.sway.rest); o.rotateX(lerp(1.26 + .04 * Math.sin(t * 9 + i), tilt, k) + (1 - k) * (.022 * (i - n / 2) + (out ? .16 : 0))).rotateZ(-a * lerp(.44, 1, k) + f.side * 1.4 + .012 * Math.sin(t * 2.2 + i * .7)); }); } }
    add(fluffBall(.17, 420, .62).applyMatrix4(base), withRim(c.clothMaterial(null, '#2a8fa8', { vertexColors: true, roughness: 1, bumpScale: .12, sheen: .6 }), .5));
  },
};
