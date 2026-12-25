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
import { gloss, soft, taper } from './costumes';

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
  SHOE[id]({ c, side, color, dark, foot, add, live, felt, lamp, skin, sole, roll, eyes, lift, sweep, withRim, textileMap });
  if (id !== 'claws') c.ankle((mat, scale, at) => { const m = add(sphereGeo(1, 24, 16), mat); m.scale.set(...scale); m.position.set(...at); }, -.055);
  return foot;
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
    // feathers in three rows, from long and white to short and golden
    const feather = (l, w) => { const g = sphereGeo(1, 14, 10), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = (p.getY(i) + 1) / 2; p.setXYZ(i, p.getX(i) * w * (.55 + .6 * y), y * l, p.getZ(i) * .0085 - .20 * l * y * y); } g.computeVertexNormals(); return g; };
    const rowOf = (n, l0, l1, w, a0, a1, z, k) => Array.from({ length: n }, (_, i) => { const q = i / (n - 1); return tinted(feather(lerp(l0, l1, q) * 1.45, w * 1.4).rotateZ(-lerp(a0, a1, q)).translate(0, 0, z * 1.3 + i * .002), k); });
    const wing = joined([...rowOf(5, .175, .090, .0215, 1.30, .15, 0, '#ffffff'), ...rowOf(4, .110, .065, .020, 1.20, .25, .011, '#fff4dc'), ...rowOf(3, .062, .045, .018, 1.05, .35, .021, '#ffd98a'), tinted(sphereGeo(.017, 12, 8).translate(.004, .004, .022), '#f0b93c')]), white = withRim(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .6, sheen: .5, side: THREE.DoubleSide }), .5);
    for (const e of [side]) { const m = L.at(e * .285, .47, .006), at = new V3().setFromMatrixPosition(m), base = new M4().makeBasis(new V3(0, 0, -1), new V3(0, 1, 0), new V3(e, 0, 0)); const g = live(new M4().setPosition(at), wing, white, (o, t, f) => { const go = clamp(c.drive.ahead / 2.2, 0, 1), air = Math.abs(c.drive.up) > .15 ? 1 : 0, w = (o.userData.w = lerp(o.userData.w ?? 0, Math.max(go, air), .15)); o.rotation.set(0, -e * (.42 + .50 * w + Math.sin(t * lerp(2, 22, w)) * lerp(.06, .34, w)), 0); }); g.children[0].matrixAutoUpdate = false; g.children[0].matrix.copy(base); }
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
};

/** A plump star */
export const star3 = (r, d) => { const s = new THREE.Shape(); for (let i = 0; i < 10; i++) { const a = i / 10 * TAU, q = i % 2 ? r * .52 : r; s[i ? 'lineTo' : 'moveTo'](Math.sin(a) * q, Math.cos(a) * q); } return new THREE.ExtrudeGeometry(s, { depth: d, bevelSize: r * .13, bevelThickness: d * .7, bevelSegments: 3 }); };
/** A flash of lightning */
export const boltGeo = (k = 1) => new THREE.ExtrudeGeometry(new THREE.Shape([[-.028, .040], [.018, .040], [.002, .008], [.030, .008], [-.024, -.046], [-.008, -.010], [-.034, -.010]].map(([a, b]) => new THREE.Vector2(a * k, b * k))), { depth: .005 * k, bevelSize: .003 * k, bevelThickness: .003 * k, bevelSegments: 2 });
/** Thick laces over the instep, crossed from hole to hole */
const laces = (L, add, mat, n, v0, v1) => { const list = [], p = (u, v, off) => new V3().setFromMatrixPosition(L.at(u, v, off)); for (let i = 0; i < n; i++) { const a = lerp(v0, v1, i / n), b = lerp(v0, v1, (i + .8) / n); for (const s of [-1, 1]) list.push(tubeGeo(line([p(-s * .062, a, .001), p(0, (a + b) / 2, s > 0 ? .012 : .007), p(s * .062, b, .001)]), 12, .0066, 7)); } add(joined(list), mat); };
