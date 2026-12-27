// Home: hollo-engine, characters/shoes.ts. Change it there; the app and the games bring it over.
// (c) 2026 The Hollo authors. All rights reserved: see LICENSE-CHARACTERS.md in Hollo.
// @ts-nocheck: plain JS like the rest of the wardrobe's builders
/**
 * Shoes with something of their own: an animal's face, wheels that turn, a sole that flashes at every step. The rows are in extras.ts.
 * A foot is one group: what stands still in `still`, and beside it the parts that move (`c.quick`, called in pose()).
 */
import * as THREE from 'three';
import { SHOES } from './extras';
import { footGeo } from './paws';
import { sphereGeo, torusGeo, tubeGeo } from './geo';
import { joined, tinted } from './trims';
import { blossom, spine } from './outfits';
import { SPORT_SHOE } from './sport';
import { FIRE, fire, gloss, soft, taper } from './costumes';

const TAU = Math.PI * 2, V3 = THREE.Vector3, M4 = THREE.Matrix4, { clamp, lerp, smoothstep } = THREE.MathUtils;
const line = (pts, closed = false) => new THREE.CatmullRomCurve3(pts.map((p) => (p.isVector3 ? p : new V3(...p))), closed);

/** The family's eye, looking along the z of `m`: tall and dark, with two glints */
export const eye = (m, r) => [sphereGeo(1, 20, 14).scale(r * .74, r, r * .46).applyMatrix4(m), joined([sphereGeo(r * .24, 10, 8).scale(1, 1.15, .5).translate(-r * .20, r * .40, r * .40), sphereGeo(r * .11, 8, 6).translate(r * .24, -r * .30, r * .40)]).applyMatrix4(m)];
export const INK = () => new THREE.MeshPhysicalMaterial({ color: '#2b1d24', roughness: .22, clearcoat: .9 });
export const GLINT = () => new THREE.MeshBasicMaterial({ color: '#ffffff' });

/** The round shape of a shoe: from the edge of the sole over the toe and the instep to the ankle. u goes round (0 = toe), v up. */
const last = ({ w = .152, l = .222, bulge = 1.12, toe = .20, y0 = .052, mid = .118, front = .070, ankle = .114, neck = .200, end = .27, flare = .08, az = -.058 } = {}) => {
  const top = new V3(), ring = (a, y, out) => { const r = ankle + flare * Math.max(0, y - neck); return out.set(r * Math.sin(a), y, az + r * 1.04 * Math.cos(a)); };
  const edge = (a, k, y, out) => { const x = Math.sin(a), z = Math.cos(a); return out.set(Math.sign(x) * Math.abs(x) ** .84 * (w + .018 * z) * k, y, .034 + Math.sign(z) * Math.abs(z) ** .86 * l * k); };
  const shell = (u, v, out = new V3()) => {
    const a = u * TAU, f = Math.max(0, Math.cos(a));
    if (v > .78) return ring(a, lerp(neck + .010 * f, end, (v - .78) / .22), out);
    const t = v / .78, e = 1 - t, p = e ** 3, q = 3 * t * e * e, s = 3 * t * t * e, r = t ** 3, k = bulge + toe * f, near = 1 + .30 * f;
    edge(a, 1.0, y0, out); ring(a, neck + .010 * f, top);
    return out.set(out.x * p + out.x * k * q + top.x * near * s + top.x * r, out.y * p + (mid + front * f) * q + (top.y - .022) * s + top.y * r, out.z * p + (.034 + (out.z - .034) * k) * q + (az + (top.z - az) * near) * s + top.z * r);
  };
  /** Stands on the shoe there: z looks away from it, y up along it */
  const at = (u, v, off = 0) => { const p = shell(u, v), x = shell(u + .01, v).sub(shell(u - .01, v)).normalize(), y = shell(u, Math.min(1, v + .01)).sub(shell(u, v - .01)).normalize(), z = x.clone().cross(y).normalize(); y.copy(z).cross(x); return new M4().makeBasis(x, y, z).setPosition(p.addScaledVector(z, off)); };
  return { shell, edge, ring, at };
};

export function buildShoes(c, kit, id, side) {
  const { sweep, withRim, textileMap } = kit, row = SHOES.find((q) => q.id === id), R = c.shape.R, foot = new THREE.Group(), still = new THREE.Group();
  foot.position.set(side * .38 * R, 0, .40 * R); foot.rotation.y = side * .13; foot.add(still); foot.userData.parts = true;
  const color = new THREE.Color(/^#[0-9a-f]{6}$/i.test(c.opts.footwearColor || '') ? c.opts.footwearColor : row.color), dark = (k) => color.clone().multiplyScalar(k);
  const add = (geo, mat, shadow = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = shadow; m.userData.noShadow = !shadow; m.receiveShadow = true; still.add(m); return m; };
  const live = (m, geo, mat, move, shadow = true) => { const g = new THREE.Group(), mesh = new THREE.Mesh(geo, mat); m.decompose(g.position, g.quaternion, g.scale); mesh.castShadow = shadow; mesh.userData.noShadow = !shadow; g.add(mesh); foot.add(g); const rest = g.quaternion.clone(), pos = g.position.clone(); c.quick.push((t, f) => move(g, t, f, rest, pos)); return g; };
  const felt = (k, more = {}) => withRim(c.clothMaterial(null, k, { roughness: .95, bumpScale: .3, ...more }), .5), lamp = (mat, k = 1, day = .1) => { const q = { m: mat, k, day }; c.glows.push(q); return q; };
  const skin = (L, mat, a = 72, b = 40) => add(sweep((u, v, out) => L.shell(1 - u, v, out), a, b, true), mat);
  const sole = (L, mat, y, depth, k = 1, bevel = .007) => { const p = new V3(), s = new THREE.Shape(Array.from({ length: 56 }, (_, i) => { L.edge(i / 56 * TAU, k, 0, p); return new THREE.Vector2(p.x, -p.z); })); return add(new THREE.ExtrudeGeometry(s, { depth, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3 }).rotateX(-Math.PI / 2).translate(0, y, 0), mat); };
  const roll = (L, y, r, off, mat) => add(sweep((u, k, out) => { const a = u * TAU, q = -k * TAU; L.ring(a, y, out); out.x += Math.sin(a) * (off + r * Math.cos(q)); out.z += Math.cos(a) * (off + r * Math.cos(q)); out.y += r * Math.sin(q); return out; }, 60, 12, true), mat);
  const eyes = (list, r) => { const e = list.map((m) => eye(m, r)); add(joined(e.map((q) => q[0])), INK()); add(joined(e.map((q) => q[1])), GLINT(), false); };
  /** How far the foot is off the floor */
  const lift = () => Math.max(0, foot.position.y);
  (SHOE[id] || SPORT_SHOE[id])({ last, laces, star3, boltGeo, c, side, color, dark, foot, add, live, felt, lamp, skin, sole, roll, eyes, lift, sweep, withRim, textileMap });
  if (id !== 'claws') c.ankle((mat, scale, at) => { const m = add(sphereGeo(1, 24, 16), mat); m.scale.set(...scale); m.position.set(...at); if (id === 'ice-skates' || id === 'keeper-pads') { m.scale.y = .125; m.position.y = .255; } /* it ends in the boot, over the blade */ }, -.055);
  return foot;
}

/** A small white wing on the outside of a shoe: it beats while one runs, and spreads in the air. */
function wingOn({ c, L, side, live, withRim }, size = 1, v = .50, lean = 0) {
  // feathers in three rows, from long and white to short and golden
  const feather = (l, w) => { const g = sphereGeo(1, 14, 10), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = (p.getY(i) + 1) / 2; p.setXYZ(i, p.getX(i) * w * (.55 + .6 * y), y * l, p.getZ(i) * .0085 - .20 * l * y * y); } g.computeVertexNormals(); return g; };
  const rowOf = (n, l0, l1, w, a0, a1, z, k) => Array.from({ length: n }, (_, i) => { const q = i / (n - 1); return tinted(feather(lerp(l0, l1, q) * 1.45, w * 1.4).rotateZ(-lerp(a0, a1, q)).translate(0, 0, z * 1.3 + i * .002), k); });
  const wing = joined([...rowOf(5, .175, .090, .0215, 1.30, .15, 0, '#ffffff'), ...rowOf(4, .110, .065, .020, 1.20, .25, .011, '#fff4dc'), ...rowOf(3, .062, .045, .018, 1.05, .35, .021, '#ffd98a'), tinted(sphereGeo(.017, 12, 8).translate(.004, .004, .022), '#f0b93c')]), white = withRim(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .6, sheen: .5, side: THREE.DoubleSide }), .5);
  for (const e of [side]) { const m = L.at(e * .235, v, .006), at = new V3().setFromMatrixPosition(m), base = new M4().makeBasis(new V3(0, 0, -1), new V3(0, 1, 0), new V3(e, 0, 0)).scale(new V3(size, size, size)); const g = live(new M4().setPosition(at), wing, white, (o, t, f) => { const go = clamp(c.drive.ahead / 2.2, 0, 1), air = Math.abs(c.drive.up) > .15 ? 1 : 0, w = (o.userData.w = lerp(o.userData.w ?? 0, Math.max(go, air), .15)); o.rotation.set(0, -e * (.72 + .30 * w + Math.sin(t * lerp(2, 22, w)) * lerp(.06, .34, w)), -e * lean); }); g.children[0].matrixAutoUpdate = false; g.children[0].matrix.copy(base); }
}

const SHOE = {
  /** A duck's head on each foot: it nods, and its beak opens at every step */
  ducks({ color, dark, add, live, felt, skin, sole, roll, eyes, lift, side }) {
    const L = last({ bulge: 1.16, toe: .16, mid: .128, front: .104, y0: .040 }), fluff = felt(color, { bumpScale: .4 });
    sole(L, felt('#f08a35'), .008, .030, 1.0); skin(L, fluff); roll(L, .222, .028, -.012, felt(dark(1).lerp(new THREE.Color('#fff6dc'), .45)));
    eyes([-1, 1].map((s) => L.at(s * .080, .385, -.004)), .038);
    add(joined([-1, 1].map((s) => sphereGeo(.022, 14, 8).scale(1.2, .85, .25).applyMatrix4(L.at(s * .135, .275, .001)))), felt('#ff9d6a'), false);
    const m = L.at(0, .245, -.012), bill = (k) => sphereGeo(1, 26, 14).scale(.074, .0165, .070).translate(0, 0, .036), beak = gloss('#f58a2c', { roughness: .5, clearcoat: .35 });
    add(bill().applyMatrix4(new M4().makeTranslation(m.elements[12], m.elements[13] + .006, m.elements[14])), beak);
    live(new M4().makeTranslation(m.elements[12], m.elements[13] - .012, m.elements[14] - .004), bill().scale(.88, .9, .84), gloss('#dd7020', { roughness: .5, clearcoat: .35 }), (o, t, f) => { const w = (o.userData.w = lerp(o.userData.w ?? 0, clamp(lift() * 7, 0, 1), .3)); o.rotation.x = .16 + .55 * w; });
    const tuft = joined([[-.5, .055], [0, .075], [.5, .052]].map(([a, h]) => taper([[0, 0, 0], [a * .022, h * .55, -.004], [a * .062, h, -.020]], .0105, .004, 10, 7)));
    live(L.at(0, .545, -.006), tuft, fluff, (o, t, f, rest) => { o.quaternion.copy(rest); o.rotateX(-f.back * 4 + .06 * Math.sin(t * 2 + side)).rotateZ(f.side * 3); });
    for (const s of [-1, 1]) live(L.at(s * .245, .36, .004), sphereGeo(1, 20, 12).scale(.058, .036, .016).translate(-s * .034, 0, 0), felt(dark(.90)), (o, t, f, rest) => { o.quaternion.copy(rest); const w = clamp(lift() * 6, 0, 1); o.rotateZ(-s * .30 - s * w * .5); o.rotateY(s * w * .7); });
  },

  /** Rain boots that are frogs: eyes on top of the toes that look about and blink */
  frogs({ color, dark, add, live, skin, sole, roll, side, withRim }) {
    const L = last({ bulge: 1.17, toe: .20, mid: .118, front: .080, end: .300, flare: .10 }), rubber = withRim(gloss(color, { roughness: .30 }), .35), pale = withRim(gloss(dark(1).lerp(new THREE.Color('#f7ffd8'), .62), { roughness: .4 }), .3);
    sole(L, gloss(dark(.48), { roughness: .8, clearcoat: .1 }), .009, .026, 1.02); sole(L, pale, .042, .012, 1.04); skin(L, rubber); roll(L, .300, .020, .006, pale);
    for (const s of [-1, 1]) {
      const m = L.at(s * .078, .470, .010), [ink, lit] = eye(new M4().makeTranslation(0, .004, .0365), .029), at = new V3().setFromMatrixPosition(m), g = live(new M4().makeRotationFromEuler(new THREE.Euler(-.10, s * .24, 0)).setPosition(at.x, at.y + .012, at.z), sphereGeo(.047, 22, 16), rubber, (o, t, f) => { const k = (t * .31 + s * .003 + side * .02) % 1; o.scale.set(1, k > .965 ? .55 : 1 + clamp(-f.back * 2, -.15, .15), 1); });
      g.add(new THREE.Mesh(sphereGeo(.036, 18, 12).scale(1, 1, .45).translate(0, .002, .026), pale), new THREE.Mesh(ink, INK()), new THREE.Mesh(lit, GLINT()));
    }
    add(tubeGeo(line(Array.from({ length: 13 }, (_, i) => { const x = i / 6 - 1; return new V3().setFromMatrixPosition(L.at(x * .135, .205 + .055 * x * x, .001)); })), 34, .0052, 7), new THREE.MeshStandardMaterial({ color: dark(.36), roughness: .5 }));
    add(joined([-1, 1].map((s) => sphereGeo(.021, 14, 8).scale(1.25, .85, .22).applyMatrix4(L.at(s * .155, .330, .001)))), gloss('#ff9f8f', { roughness: .6 }), false);
    const spots = []; for (const [u, v, r] of [[.24, .42, .020], [.29, .60, .015], [.21, .66, .012], [.76, .42, .020], [.71, .60, .015], [.79, .66, .012]]) spots.push(sphereGeo(r, 14, 8).scale(1, 1, .22).applyMatrix4(L.at(u, v, .001))); add(joined(spots), gloss(dark(.78), { roughness: .4 }), false);
  },

  /** Big plush feet of a dinosaur: three toes with claws, and spikes that sway up the back */
  claws({ color, dark, add, live, felt, side }) {
    const g = footGeo(side, {}).translate(0, .073, 0).scale(1.13, 1.20, 1.10), plush = felt('#ffffff', { vertexColors: true, bumpScale: .45 }), hue = color, col = g.attributes.color, p = g.attributes.position, low = new THREE.Color('#fbeebc'), k = new THREE.Color();
    for (let i = 0; i < p.count; i++) { k.copy(hue).lerp(low, 1 - smoothstep(p.getY(i), .014, .034)); col.setXYZ(i, col.getX(i) * k.r, col.getX(i) * k.g, col.getX(i) * k.b); } add(g, plush);
    const horn = gloss('#fff3d8', { roughness: .38 }); add(joined([[-.106, .060, .182], [.002, .064, .217], [.108, .060, .180]].map(([x, y, z], i) => spine(.034, .064, .030).rotateX(1.62).rotateY((i - 1) * .22).translate(x, y, z))), horn);
    const spots = []; for (const [x, z, r] of [[-.082, .060, .024], [.070, .085, .018], [.010, .040, .022], [.105, .010, .015], [-.030, .108, .013]]) { const y = .073 * 1.2 + .082 * 1.2 * Math.sqrt(Math.max(0, 1 - (x / .18) ** 2 - ((z - .06) / .15) ** 2)); spots.push(sphereGeo(r, 14, 8).scale(1, .3, 1).rotateX(.5 * z * 4).rotateZ(-x * 4).translate(side * x, y, z)); } add(joined(spots), felt(dark(.62)), false);
    add(tubeGeo(line(Array.from({ length: 24 }, (_, i) => { const a = i / 24 * TAU; return new V3(.098 * Math.sin(a), .200, -.064 + .100 * Math.cos(a)); }), true), 48, .030, 10, true), felt(dark(.86)));
    for (const [y, z, s] of [[.150, -.170, .085], [.085, -.196, .065]]) live(new M4().makeRotationX(-Math.PI / 2 + .45).setPosition(0, y, z), spine(.060, s, .022), felt('#f08a4a'), (o, t, f, rest) => { o.quaternion.copy(rest); o.rotateX(f.back * 3).rotateZ(f.side * 3); });
  },

  /** A flower that has been put on: petals round the ankle that open while running, and a small blossom on the toe */
  tulips({ color, dark, add, live, felt, skin, sole, withRim, sweep, side }) {
    const L = last({ bulge: 1.08, toe: .16, mid: .100, front: .050, neck: .170, end: .215, ankle: .110 }), leaf = felt('#7fb85c'), satin = withRim(new THREE.MeshPhysicalMaterial({ color: '#ffffff', vertexColors: true, roughness: .55, sheen: .7, sheenColor: '#fff0f6', clearcoat: .12, side: THREE.DoubleSide }), .5);
    sole(L, felt('#5f9a48'), .008, .030, 1.0); skin(L, leaf);
    // two leaves run forward along the sides, and one vein each
    const pale = new THREE.Color('#fff2e2'), petal = (w, h, out) => { const P = (u, v) => { const x = u * 2 - 1, k = Math.sin(Math.PI * Math.min(1, .16 + v * .84)) ** .6 * Math.sqrt(Math.max(0, 1 - clamp((v - .72) / .28, 0, 1) ** 2.2)), e = x * w * k; return new V3(e, v * h, out * Math.sin(v * 2.0) - .9 * e * e / w * .6 + .010 * v * v); }; return sweep((u, v, q) => q.copy(P(u, v)), 14, 16, false, (u, v) => color.clone().lerp(pale, .55 * smoothstep(v, .75, 0) + .12).multiplyScalar(1 - .10 * (Math.abs(u - .5) < .06 ? 1 : 0))); };
    for (const [n, w, h, r, turn, out] of [[6, .066, .150, .102, 0, .066], [6, .060, .120, .116, .5, .088]]) for (let i = 0; i < n; i++) { const a = (i + turn) / n * TAU; live(new M4().makeRotationY(a).setPosition(r * Math.sin(a), .150, -.058 + r * Math.cos(a)), petal(w, h, out), satin, (o, t, f, rest) => { o.quaternion.copy(rest); o.rotateX(.10 + clamp(f.cape * 1.1, 0, .42) + .03 * Math.sin(t * 1.8 + i * 1.3 + side)); }); }
    const m = L.at(0, .36, .012); live(m, blossom(.040, '#fff6fa', '#ffc94a'), withRim(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .6 }), .3), (o, t, f, rest) => { o.quaternion.copy(rest); o.rotateZ(.15 * Math.sin(t * 1.3 + side) + f.side * 6); });
    const drop = (s) => { const g = sphereGeo(1, 22, 10).scale(.036, .078, .010).applyMatrix4(L.at(s * .100, .30, .008).multiply(new M4().makeRotationZ(s * 1.0))); return g; }; add(joined([-1, 1].map(drop)), felt('#9ed072'));
    add(joined([-1, 1].flatMap((s) => [.225, .285].map((u) => sphereGeo(.010, 10, 8).scale(1, 1, .5).applyMatrix4(L.at(s * u, .28, .002))))), gloss('#fff3c4'), false);
  },

  /** Sneakers with lights in a clear sole: they flash when a foot comes down and run round it */
  flashers({ c, color, dark, add, lamp, skin, sole, roll, withRim, lift, sweep, side, felt }) {
    const L = last({ bulge: 1.10, toe: .15, mid: .128, front: .058, y0: .078, neck: .212, end: .262, ankle: .116 }), hot = new THREE.Color('#ff5fa2'), blue = new THREE.Color('#37b6ff'), cloth = withRim(c.clothMaterial(null, color, { roughness: .7, bumpScale: .2 }), .35);
    sole(L, gloss('#ffffff', { roughness: .6, clearcoat: .1 }), .008, .012, 1.0); const clear = sole(L, new THREE.MeshPhysicalMaterial({ color: '#e9f4ff', roughness: .12, clearcoat: 1, transparent: true, opacity: .30, depthWrite: false }), .026, .040, 1.045); clear.renderOrder = 2; sole(L, gloss('#fdfdff', { roughness: .5 }), .072, .010, 1.03); skin(L, cloth);
    const hues = ['#ff4f9a', '#ffc21f', '#2fc4ff'], beads = [[], [], []], n = 18, p = new V3(); for (let i = 0; i < n; i++) { L.edge((i + .5) / n * TAU, 1.045, .048, p); beads[i % 3].push(sphereGeo(.0165, 14, 10).translate(p.x, p.y, p.z)); }
    const lamps = hues.map((hue, i) => { const m = new THREE.MeshStandardMaterial({ color: hue, emissive: hue, roughness: .3 }); add(joined(beads[i]), m, false); return lamp(m, 1.7, .22); }), st = { up: 0, hit: 9, t: 0 };
    c.quick.push((t) => { const y = lift(), dt = clamp(t - st.t, 0, .1); st.t = t; st.hit += dt; if (y > .03) st.up = 1; else if (st.up && y < .012) { st.up = 0; st.hit = 0; } lamps.forEach((q, i) => { const flash = st.hit < .75 ? Math.exp(-st.hit * 3.2) * (Math.floor(st.hit * 13) % 3 === i ? 2.2 : .9) : 0; q.day = .12 + flash; q.k = 1.6 + .5 * Math.sin(t * 2.4 + i * 2.1) + flash; }); });
    // a pink toe cap and heel, a lightning flash on the side, thick laces
    const piece = (u0, v0, v1, w, off, mat, bend = 0) => add(sweep((u, v, out) => { const x = u * 2 - 1, k = v; return L.shell(u0 + x * w, lerp(v0, v1, k) + bend * x * x * k, out).addScaledVector(new V3().setFromMatrixColumn(L.at(u0 + x * w, clamp(lerp(v0, v1, k) + bend * x * x * k, .02, .98)), 2), off * Math.min(1, v * 8 + .1, (1 - v) * 8 + .1, (1 - Math.abs(x)) * 10 + .1)); }, 36, 12), mat);
    const two = (k) => withRim(gloss(k, { roughness: .4, side: THREE.DoubleSide }), .3); piece(0, .02, .34, .165, .008, two(hot), -.30); piece(.5, .02, .70, .085, .008, two(blue));
    const zig = [[-.040, .052], [.022, .052], [.000, .010], [.040, .010], [-.034, -.060], [-.010, -.012], [-.046, -.012]], s = new THREE.Shape(zig.map(([a, b]) => new THREE.Vector2(a * .8, b * .8))); add(joined([-1, 1].map((e) => new THREE.ExtrudeGeometry(s, { depth: .006, bevelSize: .003, bevelThickness: .003, bevelSegments: 2 }).applyMatrix4(L.at(e * .235, .40, .002)))), gloss('#ffc21f', { roughness: .35 }));
    laces(L, add, felt('#ffffff'), 4, .36, .72); roll(L, .262, .020, .002, felt(blue));
  },

  /** Boots on four wheels that turn as fast as one runs */
  skates({ c, color, dark, add, live, skin, sole, roll, withRim, felt, side, sweep }) {
    const L = last({ bulge: 1.08, toe: .14, mid: .178, front: .054, y0: .128, neck: .262, end: .345, ankle: .112, flare: .05 }), leather = withRim(gloss(color, { roughness: .42, clearcoat: .45 }), .35), white = gloss('#fff8ec', { roughness: .5 }), steel = new THREE.MeshPhysicalMaterial({ color: '#c9d0dc', metalness: .8, roughness: .3 });
    sole(L, gloss('#ff6f91', { roughness: .55 }), .104, .016, 1.0); skin(L, leather); roll(L, .345, .024, .004, felt('#fff3dc'));
    add(joined([soft(.10, .30, .014, .02).rotateX(-Math.PI / 2).translate(0, .088, .030), ...[-.075, .150].flatMap((z) => [new THREE.CylinderGeometry(.011, .011, .215, 12).rotateZ(Math.PI / 2).translate(0, .052, z), new THREE.BoxGeometry(.062, .052, .050).translate(0, .074, z)])]), steel);
    add(new THREE.CylinderGeometry(.026, .032, .036, 20).rotateX(.5).translate(0, .064, .252), gloss('#ffc94a', { roughness: .5 }));
    // the wheels: a rubber tyre, and a hub with five dots, so that one sees them turn
    const tyre = joined([torusGeo(.032, .0205, 12, 28).rotateY(Math.PI / 2), new THREE.CylinderGeometry(.034, .034, .036, 24).rotateZ(Math.PI / 2)]), hub = joined([-1, 1].flatMap((e) => [new THREE.CylinderGeometry(.027, .027, .006, 22).rotateZ(Math.PI / 2).translate(e * .020, 0, 0)].map((g) => tinted(g, '#fff6e2')).concat(Array.from({ length: 5 }, (_, i) => tinted(sphereGeo(.0062, 8, 6).scale(.5, 1, 1).translate(e * .0235, .0165 * Math.cos(i / 5 * TAU), .0165 * Math.sin(i / 5 * TAU)), i ? '#39b8b0' : '#e2574c')))));
    const rub = gloss('#ff6f91', { roughness: .45, clearcoat: .5 }), hm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .4 }), st = { t: 0, a: 0 };
    c.quick.push((t) => { const dt = t - st.t; st.t = t; if (dt > 0 && dt < .2) st.a += dt * clamp(c.drive.ahead * c.shape.H, 0, 6) / .11; });
    for (const e of [-1, 1]) for (const z of [-.075, .150]) { const g = live(new M4().makeTranslation(e * .094, .052, z), tyre, rub, (o) => { o.rotation.x = st.a + z * 9; }); g.add(new THREE.Mesh(hub, hm)); }
    add(joined([-1, 1].map((e) => star3(.034, .007).applyMatrix4(L.at(e * .240, .42, .001)))), gloss('#ffd44a', { roughness: .35 }));
    const thread = new THREE.MeshStandardMaterial({ color: '#fff3dc', roughness: .8 }); add(tubeGeo(line(Array.from({ length: 21 }, (_, i) => new V3().setFromMatrixPosition(L.at((i / 10 - 1) * .150, .30 + .10 * (i / 10 - 1) ** 2, .001)))), 40, .0042, 6), thread);
    laces(L, add, felt('#fffaf0'), 5, .42, .90); const bow = new V3().setFromMatrixPosition(L.at(0, .93, .016)); add(joined([-1, 1].map((e) => torusGeo(.022, .0065, 8, 20).scale(1.3, .8, 1).rotateZ(e * .45).translate(bow.x + e * .030, bow.y - .004, bow.z + .004))), felt('#fffaf0'));
  },

  /** Sneakers with a small white wing on the outside: they beat while one runs, and spread in the air */
  winged({ c, color, dark, add, live, skin, sole, roll, withRim, felt, side, sweep }) {
    const L = last({ bulge: 1.08, toe: .14, mid: .110, front: .058, y0: .056, neck: .196, end: .250, ankle: .116 }), gold = new THREE.MeshPhysicalMaterial({ color: '#f0b93c', metalness: .55, roughness: .28, clearcoat: .6 }), cloth = withRim(c.clothMaterial(null, color, { roughness: .72, bumpScale: .22 }), .4);
    sole(L, gloss('#dca038', { roughness: .5 }), .008, .016, 1.0); sole(L, gloss('#ffffff', { roughness: .5 }), .028, .024, 1.03); skin(L, cloth); roll(L, .250, .021, .002, gold);
    const lineOn = (list, r = .0062) => add(tubeGeo(line(list.map(([u, v]) => new V3().setFromMatrixPosition(L.at(u, v, .001)))), 44, r, 8), gold);
    lineOn(Array.from({ length: 21 }, (_, i) => { const x = i / 10 - 1; return [x * .160, .26 + .13 * x * x]; })); for (const e of [-1, 1]) lineOn(Array.from({ length: 13 }, (_, i) => { const k = i / 12; return [e * (.20 + .22 * k), .20 + .46 * k + .10 * Math.sin(k * Math.PI)]; }), .005);
    add(star3(.032, .008).applyMatrix4(L.at(0, .29, .002)), gold); laces(L, add, felt('#f0b93c'), 3, .44, .72);
    wingOn({ c, L, side, live, withRim });
  },

  /** Shiny rain boots on a yellow sole, with the same wings, larger */
  'wing-boots'({ c, color, dark, add, live, skin, sole, roll, withRim, side }) {
    const L = last({ bulge: 1.17, toe: .20, mid: .118, front: .080, end: .320, flare: .10 }), rubber = withRim(gloss(color, { roughness: .24, clearcoat: .9 }), .35), sun = gloss('#ffc52e', { roughness: .42, clearcoat: .4 });
    sole(L, sun, .008, .030, 1.03); roll(L, .320, .015, .004, withRim(gloss(dark(1).lerp(new THREE.Color('#ffffff'), .14), { roughness: .26 }), .3)); skin(L, rubber);
    add(joined(Array.from({ length: 13 }, (_, i) => { const a = (i - 6) * .30, p = L.edge(a, 1.055, .024, new V3()); return sphereGeo(1, 10, 8).scale(.013, .014, .013).translate(p.x, p.y, p.z); })), sun);
    wingOn({ c, L, side, live, withRim }, 1.45, .30, .75); // low and leaning out, or the body would hide it
  },

  /** Thick boots of a space suit: rolls round the ankle, straps, and a sole that glows */
  moonboots({ c, color, dark, add, lamp, skin, sole, roll, withRim, lift }) {
    const L = last({ w: .162, l: .226, bulge: 1.14, toe: .15, mid: .128, front: .070, y0: .066, neck: .205, end: .250, ankle: .122 }), white = withRim(gloss(color, { roughness: .42, clearcoat: .4 }), .4), orange = gloss('#ff8a3d', { roughness: .45, clearcoat: .3 }), grey = gloss('#8b95ab', { roughness: .6, clearcoat: .2 });
    sole(L, grey, .008, .018, 1.0); const glow = new THREE.MeshStandardMaterial({ color: '#7fe9ff', emissive: '#37d3ff', roughness: .3 }), q = lamp(glow, 1.5, .20); sole(L, glow, .032, .014, 1.035).castShadow = false; sole(L, grey, .054, .012, 1.05); skin(L, white);
    c.quick.push((t) => { q.day = .20 + .5 * clamp(lift() * 6, 0, 1); });
    for (const [y, r, off, m] of [[.216, .024, .010, white], [.258, .025, .012, white], [.300, .022, .010, orange]]) roll(L, y, r, off, m);
    const band = (v, w, mat) => add(tubeGeo(line(Array.from({ length: 25 }, (_, i) => { const x = i / 12 - 1; return new V3().setFromMatrixPosition(L.at(x * .230, v - .16 * x * x, -.002)); })), 50, w, 9), mat); band(.46, .0145, orange); band(.63, .0115, grey);
    add(soft(.052, .040, .016, .010).applyMatrix4(L.at(0, .46, .010)), grey); const dot = new THREE.MeshStandardMaterial({ color: '#8ff3c0', emissive: '#4fe39a', roughness: .3 }); lamp(dot, 1.3, .3); add(sphereGeo(.0115, 12, 8).scale(1, 1, .5).applyMatrix4(L.at(0, .46, .029)), dot, false);
    add(joined([-1, 1].flatMap((s) => [.20, .27, .34].map((u) => soft(.030, .022, .012, .006).applyMatrix4(L.at(s * u, .16, .002))))), grey);
  },

  /** Boots with a horseshoe magnet on the toe: a few small tiles hang in the air before it, jump on and let go again */
  magboots({ c, color, dark, add, live, lamp, skin, sole, roll, withRim, side, felt }) {
    const L = last({ w: .156, bulge: 1.12, toe: .10, mid: .128, front: .066, y0: .070, neck: .216, end: .285, ankle: .118 }), red = withRim(gloss(color, { roughness: .28 }), .4), steel = new THREE.MeshPhysicalMaterial({ color: '#d5dbe6', metalness: .75, roughness: .28, clearcoat: .4 }), navy = gloss('#34406b', { roughness: .55, clearcoat: .3 });
    sole(L, navy, .008, .022, 1.02); sole(L, steel, .036, .012, 1.045); sole(L, navy, .054, .012, 1.02); skin(L, red); roll(L, .285, .024, .006, navy); roll(L, .240, .012, .004, steel);
    // the magnet lies on the toe with its poles ahead
    const bend = line([[-.052, .000, .085], [-.052, .004, .030], [-.044, .006, -.012], [0, .008, -.040], [.044, .006, -.012], [.052, .004, .030], [.052, 0, .085]]), hold = new M4().makeRotationX(.30).setPosition(0, .172, .185);
    add(tubeGeo(bend, 40, .0215, 12).applyMatrix4(hold), withRim(gloss('#ffd23e', { roughness: .3 }), .3)); add(joined([-1, 1].map((s) => new THREE.CylinderGeometry(.0225, .0225, .034, 18).rotateX(Math.PI / 2).translate(s * .052, 0, .100).applyMatrix4(hold))), steel);
    const arc = new THREE.MeshStandardMaterial({ color: '#9fe6ff', emissive: '#4fc8ff', roughness: .3 }); lamp(arc, 1.6, .5);
    const spark = live(hold.clone().multiply(new M4().makeTranslation(0, 0, .122)), tubeGeo(line([[-.050, 0, 0], [-.026, .010, .012], [0, -.004, .018], [.026, .010, .012], [.050, 0, 0]]), 20, .0036, 6), arc, (o, t) => { o.scale.y = Math.sin(t * 31 + side) * 1.6; o.visible = Math.sin(t * 2.3 + side) > -.3; }, false);
    const hues = ['#3fa9f5', '#58c46b', '#ff8fb8'], shapes = [soft(.050, .050, .015, .010), new THREE.CylinderGeometry(.030, .030, .015, 3).rotateX(Math.PI / 2), soft(.040, .040, .015, .008).rotateZ(Math.PI / 4)];
    shapes.forEach((g, i) => { const s = [-1, 1, 0][i], home = new V3(s * .052, .020 + (i === 2 ? .030 : 0), i === 2 ? .150 : .126).applyMatrix4(hold); live(new M4().setPosition(home), g.translate(0, 0, -.007), withRim(gloss(hues[i], { roughness: .22, transparent: false }), .5), (o, t, f, rest, pos) => { const k = (t * .27 + i * .31 + (side > 0 ? .5 : 0)) % 1, go = clamp(c.drive.ahead / 2, 0, 1), far = k < .62 ? smoothstep(k, .06, .30) : k < .70 ? 1 - ((k - .62) / .08) ** 2 : 0, d = far * (1 - .5 * go); o.position.set(pos.x + s * .035 * d, pos.y + .050 * d + .008 * d * Math.sin(t * 3 + i), pos.z + .070 * d); o.rotation.set(-.3 + d * .7 * Math.sin(t * 1.7 + i), d * 1.2 * Math.sin(t * 1.3 + i * 2), d * .5); }); });
    add(joined([-1, 1].map((e) => boltGeo().applyMatrix4(L.at(e * .240, .40, .001)))), gloss('#ffffff', { roughness: .4 }));
  },

  /** High leather boots with stitched curls, a star, and a spur whose wheel turns */
  'cowboy-boots'({ c, color, dark, add, live, skin, roll, felt, withRim, sole }) {
    const L = last({ w: .132, l: .250, bulge: 1.04, toe: .10, mid: .108, front: .020, y0: .058, neck: .220, end: .400, ankle: .108, flare: .20 }), leather = withRim(gloss(color, { roughness: .46, clearcoat: .3 }), .35), brown = gloss(dark(.42), { roughness: .6, clearcoat: .2 }), gold = new THREE.MeshPhysicalMaterial({ color: '#f0b93c', metalness: .6, roughness: .28, clearcoat: .5 }), light = felt('#ffe9c4', { bumpScale: .1 });
    sole(L, brown, .030, .022, 1.02); add(soft(.190, .130, .040, .05).rotateX(-Math.PI / 2).translate(0, 0, -.110), brown); add(soft(.250, .230, .022, .09).rotateX(-Math.PI / 2).translate(0, .008, .125), brown);
    skin(L, leather);
    roll(L, .400, .017, .004, felt(dark(.55))); const on = (u, v, off = .001) => new V3().setFromMatrixPosition(L.at(u, v, off)), run = (f, n = 24, r = .0055) => tubeGeo(line(Array.from({ length: n }, (_, i) => f(i / (n - 1)))), n * 2, r, 7);
    // curls in thread on the front and the sides, and a wave over the toe
    add(joined([...[-1, 1].flatMap((s) => [run((k) => on(s * (.045 + .050 * Math.sin(k * Math.PI)), lerp(.70, .985, k))), run((k) => on(s * (.018 + .10 * Math.sin(k * Math.PI) ** 1.5), lerp(.74, .94, k)))]), run((k) => on((k * 2 - 1) * .165, .20 + .22 * Math.abs(k * 2 - 1) ** 1.4 + .05 * Math.cos((k * 2 - 1) * 9)), 40), run((k) => on((k * 2 - 1) * .150, .27 + .22 * Math.abs(k * 2 - 1) ** 1.4 + .05 * Math.cos((k * 2 - 1) * 9)), 40)]), light);
    add(joined([-1, 1].map((e) => star3(.036, .008).applyMatrix4(L.at(e * .240, .86, .001)))), gold);
    add(run((k) => { const a = lerp(.30, .70, k); return on(a > .5 ? a - 1 : a, .30, .010); }, 24, .0105), gold); add(joined([-1, 1].map((s) => taper([[s * .014, .118, -.182], [s * .013, .122, -.225]], .008, .007, 8, 7))), gold); void c;
    live(new M4().makeRotationY(Math.PI / 2).setPosition(0, .124, -.232), star3(.038, .008).translate(0, 0, -.004), gold, (o, t, f, rest) => { const st = o.userData; st.a = (st.a ?? 0) + clamp(c.drive.ahead, 0, 3) * .14; o.quaternion.copy(rest); o.rotateZ(st.a + .12 * Math.sin(t * 2)); });
  },

  /** Shoes of two colours whose toes curl up, a bell on each */
  jester({ c, color, dark, add, live, felt, sole, roll, sweep, withRim, side }) {
    const L = last({ bulge: 1.08, toe: .18, mid: .112, front: .052, y0: .040, neck: .195, end: .250, ankle: .114 }), other = new THREE.Color('#ffcf3f'), one = side > 0 ? color : other, two = side > 0 ? other : color, gold = new THREE.MeshPhysicalMaterial({ color: '#f5b93a', metalness: .5, roughness: .25, clearcoat: .6 });
    sole(L, felt(dark(.55)), .008, .030, 1.0); add(sweep((u, v, out) => L.shell(1 - u, v, out), 96, 40, true, (u) => (Math.sin(u * TAU) > 0 ? one : two).clone()), withRim(c.clothMaterial(null, '#ffffff', { vertexColors: true, roughness: .72, sheen: .9, sheenRoughness: .3, bumpScale: .16 }), .5));
    add(tubeGeo(line([.14, .24, .36, .48, .60, .72].map((v) => new V3().setFromMatrixPosition(L.at(0, v, .001)))), 40, .0085, 8), gold);
    // the collar: points of cloth, each with a bead
    const n = 7; for (let i = 0; i < n; i++) { const a = (i + .5) / n * TAU, g = sweep((u, v, out) => { const s = u * 2 - 1, w = .062 * (1 - v) ** .8; return out.set(s * w, -.010 - v * .092, .012 + .055 * Math.sin(v * 1.7) - s * s * .010); }, 10, 10), m = new M4().makeRotationY(a).setPosition(.112 * Math.sin(a), .246, -.058 + .116 * Math.cos(a)); live(m, g, felt(i % 2 ? one : two, { side: THREE.DoubleSide, bumpScale: .15 }), (o, t, f, rest) => { o.quaternion.copy(rest); o.rotateX(-clamp(f.cape * .9, 0, .5) - .04 * Math.sin(t * 2 + i)); }).add(new THREE.Mesh(sphereGeo(.0135, 12, 8).translate(0, -.106, .064), gold)); }
    roll(L, .250, .017, .003, felt(dark(.75)));
    // the curl and its bell
    const curl = [[0, .092, .190], [0, .094, .275], [0, .135, .335], [0, .200, .335], [0, .225, .285], [0, .200, .255]], tip = new V3(0, .200, .255); add(taper(curl, .074, .018, 40, 14), felt(side > 0 ? two : one, { bumpScale: .15, sheen: .9 }));
    const bell = live(new M4().setPosition(tip), joined([sphereGeo(.030, 20, 14).translate(0, -.036, 0), torusGeo(.030, .0045, 8, 24).rotateX(Math.PI / 2).translate(0, -.036, 0), torusGeo(.009, .003, 6, 12).translate(0, -.005, 0)]), gold, (o, t, f) => { const st = o.userData, y = foot(o); st.v = (st.v ?? 0) + ((y - (st.y ?? y)) * 26 - (st.a ?? 0) * 1.5 - (st.v ?? 0) * .12); st.y = y; st.a = clamp((st.a ?? 0) + st.v * .12, -.9, .9); o.rotation.set(st.a, 0, .5 * st.a + .05 * Math.sin(t * 2.3)); }); bell.add(new THREE.Mesh(joined([sphereGeo(.0065, 8, 6).translate(0, -.058, .017), new THREE.BoxGeometry(.003, .014, .010).translate(0, -.050, .026)]), INK()));
  },

  /** Flippers: long fins that bend at every step. Whoever wears them swims faster */
  flippers({ c, color, dark, add, live, skin, roll, sole, withRim, sweep, lift, side }) {
    const L = last({ w: .146, l: .206, bulge: 1.08, toe: .13, mid: .100, front: .040, y0: .036, neck: .175, end: .215, ankle: .114 }), rubber = withRim(gloss(color, { roughness: .32 }), .45), deep = gloss(dark(.55), { roughness: .5, clearcoat: .3 }), lime = new THREE.Color('#d9f25a');
    sole(L, deep, .008, .026, 1.0); skin(L, rubber); roll(L, .215, .020, .003, deep); add(tubeGeo(line([.50, .56, .64, .70].flatMap((u) => [u]).concat([.76]).map((u, i) => new V3().setFromMatrixPosition(L.at((i / 4 - .5) * .52 + .5 > .5 ? (i / 4 - .5) * .52 - .5 : (i / 4 - .5) * .52 + .5, .66, .002)))), 30, .016, 9), deep);
    const long = .43, at = (s, v, bend, out) => { const w = lerp(.112, .235, v ** .8) * (1 - .10 * Math.max(0, v - .86) / .14), rib = Math.cos(s * Math.PI * 2.5) ** 2, tip = 1 + .10 * Math.cos(s * Math.PI * 2.5 + Math.PI) * v ** 3 - .06 * s * s; const z = v * long * tip; return out.set(s * w, bend * v * v * .34 + .008 * (1 - v) + .010 * rib * (1 - v * .6), z * (1 - .20 * bend * bend * v)); };
    const make = (bend) => sweep((u, v, out) => { const up = u < .5, s = up ? u * 4 - 1 : 3 - u * 4, e = Math.sqrt(Math.max(0, 1 - s ** 8)); at(-s, v, bend, out); out.y += (up ? 1 : -1) * .011 * e * (1 - .5 * v) * (v > .985 ? 0 : 1); return out; }, 72, 22, true, (u, v) => { const s = u < .5 ? u * 4 - 1 : 3 - u * 4; return color.clone().lerp(lime, .85 * smoothstep(Math.cos(s * Math.PI * 2.5) ** 2, .62, .82) * smoothstep(v, .02, .2)).multiplyScalar(1 - .22 * v * (1 - Math.cos(s * Math.PI * 2.5) ** 2)); }), g = make(0), far = make(1).attributes.position, near = g.attributes.position.clone(), p = g.attributes.position; p.setUsage(THREE.DynamicDrawUsage); g.attributes.normal.setUsage(THREE.DynamicDrawUsage); g.attributes.color.setUsage(THREE.DynamicDrawUsage); g.userData.moving = true;
    live(new M4().makeRotationX(-.02).setPosition(0, .034, .150), g, withRim(gloss('#ffffff', { vertexColors: true, roughness: .35, side: THREE.DoubleSide }), .45), (o, t) => { const st = o.userData, y = lift(), up = clamp((y - (st.y ?? y)) * 14, -.7, .7), want = clamp(-up * 1.1 - y * 1.2 + .05 * Math.sin(t * 1.8 + side) + .10, -.75, .85); st.y = y; st.b = lerp(st.b ?? .1, want, .22); if (Math.abs(st.b - (st.was ?? 9)) < .002) return; st.was = st.b; for (let i = 0; i < p.count; i++) p.setXYZ(i, lerp(near.getX(i), far.getX(i), st.b), Math.max(-.026 + y * -.8, lerp(near.getY(i), far.getY(i), st.b)), near.getZ(i)); p.needsUpdate = true; });
  },

  /** Boots of iron, so heavy that the ground shakes */
  ironboots({ c, color, dark, add, live, skin, sole, roll, withRim, sweep, felt }) {
    const L = last({ w: .172, l: .240, bulge: 1.13, toe: .13, mid: .150, front: .074, y0: .098, neck: .240, end: .310, ankle: .128 }), iron = (k) => withRim(new THREE.MeshPhysicalMaterial({ color: k, metalness: .55, roughness: .38, clearcoat: .4, side: THREE.DoubleSide }), .35), steel = iron(color), deep = iron(dark(.52)), brass = new THREE.MeshPhysicalMaterial({ color: '#f0a93c', metalness: .6, roughness: .3, clearcoat: .4 });
    sole(L, deep, .008, .036, 1.05); sole(L, iron(dark(.72)), .050, .012, 1.0); sole(L, deep, .066, .026, 1.06); skin(L, steel); roll(L, .310, .030, .006, deep); roll(L, .262, .016, .006, brass);
    // a cap of iron on the toe, a plate over the instep, and rivets
    const on = (u, v, off = .002) => L.at(u, v, off), plate = (u1, v0, v1, off) => sweep((a, b, out) => { const s = a * 2 - 1, v = lerp(v0, v1, b) + .16 * s * s * (v0 > .3 ? -1 : 1) * (v0 > .3 ? .6 : 1), e = Math.min(1, b * 9, (1 - b) * 9, (1 - Math.abs(s)) * 9), m = L.at(-s * u1, clamp(v, .015, .97)); return out.setFromMatrixPosition(m).addScaledVector(new V3().setFromMatrixColumn(m, 2), off * Math.sqrt(Math.max(0, e)) - .002); }, 40, 14);
    add(joined([plate(.200, .02, .30, .016), plate(.130, .46, .74, .018)]), iron(dark(.80).lerp(new THREE.Color('#ffffff'), .25))); add(joined([...[-.17, -.10, -.03, .03, .10, .17].map((u) => sphereGeo(.0125, 12, 8).scale(1, 1, .7).applyMatrix4(on(u, .235 + 5 * u * u, .014))), ...[-1, 1].flatMap((s) => [.52, .62].map((v) => sphereGeo(.012, 12, 8).scale(1, 1, .7).applyMatrix4(on(s * .098, v - .05, .015)))), ...[.25, .33, .41, .50, .59, .67, .75].map((u) => sphereGeo(.0125, 12, 8).scale(1, 1, .7).applyMatrix4(on(u > .5 ? u - 1 : u, .10, 0)))]), brass);
    // a weight stamped with a star hangs on the outside
    add(joined([-1, 1].map((e) => star3(.040, .010).applyMatrix4(on(e * .250, .40, .001)))), brass); void live; void felt; void c;
  },

  /** Sneakers with flames painted round them. Real ones come out behind while one runs */
  flames({ c, color, dark, add, live, sole, roll, withRim, sweep, felt, side }) {
    const L = last({ bulge: 1.10, toe: .15, mid: .118, front: .058, y0: .058, neck: .205, end: .262, ankle: .116 }), hues = ['#fff0a0', '#ffc93a', '#ff8a22', '#f0402a'].map((q) => new THREE.Color(q)), edge = (u) => { const a = u * TAU, k = .5 - .5 * Math.cos(a); return .30 + .30 * k + (.17 + .10 * k) * Math.abs(((u * 9 + .5) % 1) * 2 - 1) ** 1.4 + .05 * Math.sin(a * 5); };
    sole(L, gloss('#ff5a2a', { roughness: .5 }), .008, .016, 1.0); sole(L, gloss('#fffaf0', { roughness: .5 }), .028, .026, 1.04);
    add(sweep((u, v, out) => L.shell(1 - u, v, out), 150, 60, true, (u, v) => { const e = edge(1 - u), k = clamp(v / e * 2.85, 0, 2.999), j = Math.floor(k); return v < e ? hues[j].clone().lerp(hues[j + 1], k - j) : color.clone(); }), withRim(c.clothMaterial(null, '#ffffff', { vertexColors: true, roughness: .6, bumpScale: .15 }), .4));
    laces(L, add, felt('#fffaf0'), 4, .40, .74); roll(L, .262, .021, .002, felt('#ff8a22')); const hot = FIRE();
    [[0, .30, .052], [-.040, .20, .036], [.040, .21, .036]].forEach(([x, h, w], i) => live(new M4().setPosition(x, .080 + .030 * (i === 0), -.190), fire(w, h, 16), hot, (o, t) => { const k = smoothstep(c.drive.ahead, .5, 2.2); o.visible = k > .03; o.rotation.set(-1.25 - .12 * Math.sin(t * 13 + i), 0, x * 5 + .10 * Math.sin(t * 17 + i * 2)); o.scale.set(k, k * (1 + .28 * Math.sin(t * 23 + i * 1.9 + side)), k); }, false));
  },

  /** Shoes on tracks. The links run round as fast as one walks, and steep hills are no trouble */
  treads({ c, color, dark, add, live, skin, sole, roll, withRim, felt }) {
    const L = last({ w: .140, l: .206, bulge: 1.10, toe: .14, mid: .172, front: .058, y0: .124, neck: .262, end: .322, ankle: .116 }), paint = withRim(gloss(color, { roughness: .36, clearcoat: .55 }), .35), black = gloss('#363c50', { roughness: .65, clearcoat: .2 }), steel = new THREE.MeshPhysicalMaterial({ color: '#c9d0dc', metalness: .7, roughness: .3 });
    sole(L, black, .112, .012, 1.0); skin(L, paint); roll(L, .322, .024, .004, black); add(joined([-1, 0, 1].map((i) => soft(.026, .070, .008, .008).rotateZ(-.5).applyMatrix4(L.at(i * .062, .30 + .2 * Math.abs(i) * .2, .000)))), black);
    // the track: thirty links on a long loop
    const r = .052, half = .165, z0 = .034, y0 = .056, around = 2 * half * 2 + TAU * r, place = (s, out) => { s = ((s % around) + around) % around; if (s < 2 * half) return out.set(z0 - half + s, y0 + r, 0); s -= 2 * half; if (s < Math.PI * r) { const a = s / r; return out.set(z0 + half + r * Math.sin(a), y0 + r * Math.cos(a), a); } s -= Math.PI * r; if (s < 2 * half) return out.set(z0 + half - s, y0 - r, Math.PI); const a = (s - 2 * half) / r; return out.set(z0 - half - r * Math.sin(a), y0 - r * Math.cos(a), Math.PI + a); };
    const n = 30, link = joined([new THREE.BoxGeometry(.262, .013, around / n * .80), new THREE.BoxGeometry(.230, .012, around / n * .34).translate(0, .010, 0)]), k = link.attributes.position.count, belt = joined(Array.from({ length: n }, () => link.clone())), P = belt.attributes.position, N = belt.attributes.normal, lp = link.attributes.position, ln = link.attributes.normal, q = new V3(), st = { t: 0, a: 0, was: -1 }; P.setUsage(THREE.DynamicDrawUsage); N.setUsage(THREE.DynamicDrawUsage); belt.userData.moving = true;
    const lay = () => { for (let i = 0; i < n; i++) { place(st.a + i / n * around, q); const s = Math.sin(q.z), e = Math.cos(q.z); for (let j = 0; j < k; j++) { const y = lp.getY(j), z = lp.getZ(j), ny = ln.getY(j), nz = ln.getZ(j); P.setXYZ(i * k + j, lp.getX(j), q.y + y * e - z * s, q.x + y * s + z * e); N.setXYZ(i * k + j, ln.getX(j), ny * e - nz * s, ny * s + nz * e); } } P.needsUpdate = N.needsUpdate = true; }; lay();
    live(new M4(), belt, black, (o, t) => { const dt = t - st.t; st.t = t; if (dt > 0 && dt < .2) st.a += dt * clamp(c.drive.ahead * c.shape.H, 0, 6) * .32; if (Math.abs(st.a - st.was) > .0005) { st.was = st.a; lay(); } });
    const wheel = joined([-1, 1].flatMap((e) => [tinted(new THREE.CylinderGeometry(.034, .034, .012, 22).rotateZ(Math.PI / 2).translate(e * .112, 0, 0), '#e8edf5'), ...Array.from({ length: 5 }, (_, i) => tinted(sphereGeo(.0068, 8, 6).scale(.6, 1, 1).translate(e * .119, .020 * Math.cos(i / 5 * TAU), .020 * Math.sin(i / 5 * TAU)), i ? '#58627c' : '#e5483f'))])), wm = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .35, clearcoat: .4 });
    for (const z of [-half, -half / 3, half / 3, half]) live(new M4().makeTranslation(0, y0, z0 + z), wheel, wm, (o) => { o.rotation.x = st.a / .040 + z * 7; }); add(new THREE.BoxGeometry(.205, .060, half * 2).translate(0, y0, z0), steel);
  },

  /** Shoes of cut crystal with a heart of light, that shine and sparkle in the dark */
  crystal({ c, color, dark, add, live, lamp, sole, withRim, sweep, side, roll }) {
    const L = last({ bulge: 1.06, toe: .10, mid: .104, front: .040, y0: .044, neck: .180, end: .225, ankle: .112 }), glass = lamp(new THREE.MeshPhysicalMaterial({ color, roughness: .08, metalness: .06, clearcoat: 1, flatShading: true, emissive: color.clone().lerp(new THREE.Color('#ff9fe0'), .35), transparent: true, opacity: .92, side: THREE.DoubleSide }), .62, .10).m, silver = new THREE.MeshPhysicalMaterial({ color: '#eef3fb', metalness: .6, roughness: .22, clearcoat: .6 }); void sweep; void withRim;
    sole(L, silver, .008, .012, 1.0); { const s = sole(L, glass, .022, .018, 1.03); s.castShadow = true; }
    const g = (() => { const nu = 18, nv = 9, pos = [], p = (i, j) => L.shell(1 - ((i + (j % 2) * .5) / nu), j / nv, new V3()); for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = p(i, j), b = p(i, j + 1), d = p(i + 1, j), e = p(i + 1, j + 1); for (const q of j % 2 ? [a, e, b, a, d, e] : [a, d, b, d, e, b]) pos.push(...q.toArray()); } const h = new THREE.BufferGeometry(); h.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); h.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); h.setIndex(Array.from({ length: pos.length / 3 }, (_, i) => i)); h.computeVertexNormals(); return h; })(); add(g, glass);
    roll(L, .225, .015, .002, silver); const gem = (r, h) => { const q = new THREE.CylinderGeometry(r * .78, r, h * .70, 6, 1).translate(0, h * .35, 0), t = new THREE.ConeGeometry(r * .78, h * .30, 6, 1).translate(0, h * .85, 0); return joined([q, t]); }, pink = lamp(new THREE.MeshPhysicalMaterial({ color: '#ffb3e2', roughness: .08, clearcoat: 1, flatShading: true, emissive: '#ff6fcf' }), .9, .12).m, up = (u, v, r, h, lean = 0, turn = 0) => gem(r, h).rotateX(Math.PI / 2 - lean).rotateZ(turn).applyMatrix4(L.at(u, v, -.010));
    add(joined([up(0, .38, .026, .100, .25), up(.052, .34, .020, .070, .1, -.6), up(-.052, .34, .020, .074, .1, .6), up(.028, .44, .016, .064, .6, -.5), up(-.030, .45, .015, .058, .6, .5)]), pink); add(joined([-1, 1].flatMap((s) => [up(s * .235, .52, .020, .070, .5), up(s * .275, .46, .015, .052, .3), up(s * .195, .48, .014, .050, .4)])), glass);
    const light = lamp(new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#cfe6ff', roughness: .3 }), 1.8, .5).m; for (let i = 0; i < 3; i++) live(new M4(), star3(.015, .004), light, (o, t) => { const n = t * .55 + i / 3 + (side > 0 ? .17 : 0), k = n % 1, a = i * 2.1 + Math.floor(n) * 2.4; o.position.set(.17 * Math.sin(a), .08 + .20 * k, .03 + .22 * Math.cos(a)); o.rotation.set(0, t * 2, k * 3); o.scale.setScalar(Math.sin(Math.PI * k) ** 2 + .001); }, false); void c; void dark;
  },

  /** Each foot stands on a small cloud. It gives way at every step, and at night stars fall out of it */
  cloudshoes({ c, color, add, live, lamp, skin, roll, withRim, felt, lift, side }) {
    const L = last({ w: .140, l: .206, bulge: 1.10, toe: .16, mid: .168, front: .060, y0: .096, neck: .250, end: .310, ankle: .114 }), sky = new THREE.Color('#8fc8ff'), soft2 = lamp(withRim(new THREE.MeshPhysicalMaterial({ color, roughness: .92, sheen: 1, sheenColor: '#cfe4ff', emissive: '#8fa8ff' }), .55), .30, 0).m; void c;
    skin(L, felt(sky, { sheen: 1, bumpScale: .3 })); roll(L, .310, .026, .006, felt('#ffffff', { bumpScale: .3 }));
    const puffs = [[0, .060, .205, .080], [.095, .058, .165, .070], [-.095, .058, .165, .070], [.150, .056, .060, .072], [-.150, .056, .060, .072], [.140, .058, -.060, .066], [-.140, .058, -.060, .066], [.070, .060, -.150, .068], [-.070, .060, -.150, .068], [0, .050, .030, .100], [0, .050, -.070, .090], [.052, .046, .120, .074], [-.052, .046, .120, .074]], g = joined(puffs.map(([x, y, z, r]) => sphereGeo(r, 20, 14).translate(x, y, z))), p = g.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) < .012) p.setY(i, .012 - (.012 - p.getY(i)) * .12); g.computeVertexNormals();
    live(new M4(), g, soft2, (o, t) => { const k = clamp(lift() * 5, 0, 1), st = o.userData; st.k = lerp(st.k ?? 0, k, .25); o.scale.set(1.06 - .10 * st.k, .86 + .30 * st.k + .02 * Math.sin(t * 2 + side), 1.06 - .10 * st.k); });
    const e = [-1, 1].map((s) => eye(new M4().makeRotationY(s * .26).setPosition(s * .040, .072, .274), .0215)); add(joined(e.map((q) => q[0])), INK()); add(joined(e.map((q) => q[1])), GLINT(), false); add(joined([-1, 1].map((s) => sphereGeo(.017, 12, 8).scale(1.2, .8, .4).applyMatrix4(new M4().makeRotationY(s * .5).setPosition(s * .078, .050, .254)))), felt('#ffb3c0'), false);
    const star = lamp(new THREE.MeshStandardMaterial({ color: '#ffe79a', emissive: '#ffc83d', roughness: .35 }), 1.6, .3).m; for (let i = 0; i < 4; i++) live(new M4(), star3(.016, .005), star, (o, t, f) => { const n = t * .6 + i / 4 + (side > 0 ? .4 : 0), k = n % 1, a = i * 2.4 + Math.floor(n) * 1.9; o.visible = c.dark > .4; o.position.set(.18 * Math.sin(a), .10 + .16 * k, .03 + .22 * Math.cos(a) - f.cape * .7 * k); o.rotation.set(0, t * 2 + i, 0); o.scale.setScalar(Math.sin(Math.PI * k) + .001); }, false);
  },

  /** Boots with a small engine at each side: fire comes out when one jumps */
  rockets({ c, color, dark, add, live, lamp, skin, sole, roll, withRim, side, lift }) {
    const L = last({ w: .154, bulge: 1.12, toe: .13, mid: .136, front: .064, y0: .072, neck: .224, end: .300, ankle: .118 }), white = withRim(gloss(color, { roughness: .30 }), .4), red = withRim(gloss('#ee4b3f', { roughness: .3 }), .3), steel = new THREE.MeshPhysicalMaterial({ color: '#b9c3d4', metalness: .7, roughness: .28, clearcoat: .4, side: THREE.DoubleSide }), navy = gloss('#34406b', { roughness: .5 }); void dark;
    sole(L, navy, .008, .024, 1.02); sole(L, red, .038, .014, 1.05); sole(L, navy, .058, .010, 1.02); skin(L, white); roll(L, .300, .024, .006, red); roll(L, .254, .013, .004, navy);
    add(sphereGeo(1, 26, 14).scale(.112, .062, .070).translate(0, .118, .222), red); const w = L.at(0, .52, .002); add(torusGeo(.034, .010, 10, 30).applyMatrix4(w), steel); add(sphereGeo(.031, 20, 10).scale(1, 1, .35).applyMatrix4(w), lamp(new THREE.MeshPhysicalMaterial({ color: '#7fe3ff', emissive: '#3fc4ff', roughness: .1, clearcoat: 1 }), 1.2, .2).m, false);
    const body = joined([tinted(new THREE.CylinderGeometry(.042, .046, .120, 24), '#f4f6fb'), tinted(sphereGeo(1, 22, 14).scale(.042, .070, .042).translate(0, .060, 0), '#ee4b3f'), tinted(torusGeo(.045, .007, 8, 24).rotateX(Math.PI / 2).translate(0, .020, 0), '#ffc93a'), ...[0, 1, 2].map((i) => tinted(soft(.050, .064, .012, .016).translate(.052, -.050, -.006).rotateY(i / 3 * TAU + .5), '#ee4b3f'))]), hot = FIRE();
    for (const e of [-1, 1]) { const m = new M4().makeRotationZ(-e * .10).setPosition(e * .172, .190, -.062); add(body.clone().applyMatrix4(m), withRim(gloss('#ffffff', { vertexColors: true, roughness: .3 }), .3)); add(new THREE.CylinderGeometry(.028, .042, .036, 22, 1, true).translate(0, -.076, 0).applyMatrix4(m), steel);
      const tip = new V3(0, -.086, 0).applyMatrix4(m); live(new M4().makeRotationX(Math.PI).setPosition(tip), fire(.036, .22, 16), hot, (o, t) => { const st = o.userData, up = clamp((c.drive.up - .10) * 2.2, 0, 1), go = .16 * clamp(c.drive.ahead / 2.2, 0, 1); st.k = lerp(st.k ?? 0, Math.max(up, go * (lift() > .02 ? 1 : 0)), up > (st.k ?? 0) ? .5 : .10); o.visible = st.k > .04; o.rotation.x = Math.PI + .5 * clamp(c.drive.ahead / 3, 0, 1); o.scale.set(.6 + .5 * st.k, st.k * (1.15 + .30 * Math.sin(t * 37 + e + side)), .6 + .5 * st.k); }, false); }
  },
};
/** How high the foot is to which this part belongs */
const foot = (o) => o.parent?.position.y ?? 0;

/** A plump star */
export const star3 = (r, d) => { const s = new THREE.Shape(); for (let i = 0; i < 10; i++) { const a = i / 10 * TAU, q = i % 2 ? r * .52 : r; s[i ? 'lineTo' : 'moveTo'](Math.sin(a) * q, Math.cos(a) * q); } return new THREE.ExtrudeGeometry(s, { depth: d, bevelSize: r * .13, bevelThickness: d * .7, bevelSegments: 3 }); };
/** A flash of lightning */
export const boltGeo = (k = 1) => new THREE.ExtrudeGeometry(new THREE.Shape([[-.028, .040], [.018, .040], [.002, .008], [.030, .008], [-.024, -.046], [-.008, -.010], [-.034, -.010]].map(([a, b]) => new THREE.Vector2(a * k, b * k))), { depth: .005 * k, bevelSize: .003 * k, bevelThickness: .003 * k, bevelSegments: 2 });
/** Thick laces over the instep, crossed from hole to hole */
const laces = (L, add, mat, n, v0, v1) => { const list = [], p = (u, v, off) => new V3().setFromMatrixPosition(L.at(u, v, off)); for (let i = 0; i < n; i++) { const a = lerp(v0, v1, i / n), b = lerp(v0, v1, (i + .8) / n); for (const s of [-1, 1]) list.push(tubeGeo(line([p(-s * .062, a, .001), p(0, (a + b) / 2, s > 0 ? .012 : .007), p(s * .062, b, .001)]), 12, .0066, 7)); } add(joined(list), mat); };
