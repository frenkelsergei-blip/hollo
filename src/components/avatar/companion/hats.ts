// Home: hollo-engine, characters/hats.ts. Change it there; the app and the games bring it over.
// (c) 2026 The Hollo authors. All rights reserved: see LICENSE-CHARACTERS.md in Hollo.
// @ts-nocheck: plain JS like the rest of the wardrobe's builders
/**
 * Hats with something that happens on them: a propeller that turns, a rabbit that looks out, a cloud that rains. The rows are in extras.ts.
 * `live()` makes a part that moves by itself; `f` is what swings behind the body (trail in companion.ts), c.drive.ahead how fast it runs.
 */
import * as THREE from 'three';
import { LOW_EARS, standing } from './traits';
import { HATS_NEW } from './extras';
import { capsuleGeo, sphereGeo, torusGeo, tubeGeo } from './geo';
import { joined, tinted } from './trims';
import { blossom, butterfly, spine } from './outfits';
import { gloss, taper } from './costumes';
import { SPORT_HAT } from './sport';
import { FANCY } from './fancy';
import { rainbowHat } from './gifts';
import { HERO, hoodKit } from './heroes';
import { GLINT, INK, eye, star3 } from './shoes';

const TAU = Math.PI * 2, V3 = THREE.Vector3, M4 = THREE.Matrix4, { clamp, lerp, smoothstep } = THREE.MathUtils;
const line = (pts, closed = false) => new THREE.CatmullRomCurve3(pts.map((p) => (p.isVector3 ? p : new V3(...p))), closed), run = (c) => clamp(c.drive.ahead / 2.2, 0, 1);

export const hats = Object.fromEntries(HATS_NEW.map(({ id, color }) => [id, (c, kit) => {
  const { sweep, withRim, textileMap } = kit, { H } = c.shape;
  const add = (geo, mat, shadow = true) => { const m = new THREE.Mesh(geo, mat); m.userData.noShadow = !shadow; c.acc.add(m); return m; };
  const live = (m, geo, mat, move, shadow = true) => { const g = new THREE.Group(); m.decompose(g.position, g.quaternion, g.scale); if (geo) { const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = shadow; g.add(mesh); } g.userData.sway = { move, rest: g.quaternion.clone(), at: g.position.clone(), y: g.position.y, turn: g.quaternion.clone() }; c.loose.add(g); return g; };
  const felt = (k, more = {}) => withRim(c.clothMaterial(null, k, { roughness: .95, bumpScale: .3, ...more }), .5), lamp = (mat, k = 1, day = .1) => { const q = { m: mat, k, day }; c.glows.push(q); return q; };
  /** A cap over the top of the head from height y0: [radius, height] at v (0 = its edge, 1 = its middle) */
  const cap = (y0, over = .075, off = .038, round = .70) => { const top = H + over, r0 = c.radiusAt(y0) + off; return (v) => { const th = v * Math.PI / 2, y = y0 + (top - y0) * Math.sin(th) ** .94; return [Math.max(y < H ? c.radiusAt(y) + off * .85 : 0, r0 * Math.cos(th) ** round), y]; }; };
  /** Stands on such a cap: z away from it, y up along it */
  const on = (wall, a, v, off = 0) => { const p = (k, q) => { const [r, y] = wall(clamp(q, 0, 1)); return new V3(r * Math.sin(k), y, r * Math.cos(k)); }, x = new V3(Math.cos(a), 0, -Math.sin(a)), y = p(a, v + .015).sub(p(a, v - .015)).normalize(), z = x.clone().cross(y).normalize(); return new M4().makeBasis(x, y, z).setPosition(p(a, v).addScaledVector(z, off)); };
  const eyes = (list, r) => { const e = list.map((m) => eye(m, r)); add(joined(e.map((q) => q[0])), INK()); add(joined(e.map((q) => q[1])), GLINT(), false); };
  const tools = { sweep, withRim, textileMap, H, add, live, felt, lamp, cap, on, eyes }, own = c.pickedColor('headColor', color);
  if (HERO[id]) HERO[id](c, own, hoodKit(c, kit, tools)); else if (SPORT_HAT[id]) SPORT_HAT[id](c, own, { ...hoodKit(c, kit, tools), star3 }); else (HAT[id] || FANCY[id])(c, own, tools);
}]));

const HAT = {
  'rainbow-hat': rainbowHat,
  /** A band with two stars on springs. They bob at every step and shine at night. */
  boppers(c, color, { add, live, felt, lamp, H, withRim }) {
    const pts = []; for (let i = 0; i <= 24; i++) { const k = i / 12 - 1, s = Math.sign(k), y = lerp(H, .70 * H, Math.abs(k) ** 1.7); pts.push(Math.abs(k) < .04 ? new V3(0, H + .012, .02) : c.surface(y, s * Math.PI / 2, .012).setZ(.02)); }
    add(tubeGeo(line(pts), 80, .021, 10), felt(color, { bumpScale: .4 })); add(joined([pts[0], pts[24]].map((p) => sphereGeo(.036, 18, 12).scale(.7, 1, 1).translate(p.x, p.y, p.z))), felt(color.clone().multiplyScalar(.8)));
    const star = lamp(withRim(new THREE.MeshPhysicalMaterial({ color: '#ffd23e', emissive: '#ffb21f', roughness: .35, clearcoat: .5 }), .4), 1.0, .10).m, x0 = LOW_EARS.has(c.opts.ears) ? .16 : .09, wire = gloss('#fff3dc', { roughness: .4 });
    for (const s of [-1, 1]) {
      const root = new V3(s * x0, Math.min(H, c.headTopAt(x0)) + .020, .035), coil = line(Array.from({ length: 65 }, (_, i) => { const k = i / 64, a = k * TAU * 7; return [Math.cos(a) * .017, k * .21, Math.sin(a) * .017]; }));
      const st = { x: 0, v: 0, z: 0, w: 0, t: 0 }, g = live(new M4().makeRotationZ(-s * .20).setPosition(root), tubeGeo(coil, 150, .0052, 6), wire, (o, t, f) => { const dt = clamp(t - st.t, 0, .05); st.t = t; const bx = -f.back * 7 + .05 * Math.sin(t * 2.1 + s), bz = f.side * 6 + .04 * Math.sin(t * 1.7 + s * 2); st.v += ((bx - st.x) * 160 - st.v * 5) * dt; st.x += st.v * dt; st.w += ((bz - st.z) * 160 - st.w * 5) * dt; st.z += st.w * dt; o.rotation.set(-clamp(st.x, -.8, .8), 0, -s * .20 + clamp(st.z, -.7, .7)); o.scale.y = 1 + clamp(f.bob * .2 + st.v * .02, -.2, .25); });
      const m = new THREE.Mesh(star3(.092, .026).translate(0, .265, -.013), star); m.castShadow = true; g.add(m);
    }
  },

  /** A cap of four colours. The propeller turns slowly in the wind, and fast while one runs or falls */
  propeller(c, color, { add, live, sweep, cap, on, withRim, felt, H }) {
    const y0 = Math.max(c.faceY + .29, .71 * H), wall = cap(y0, .125, .036), hues = [color, new THREE.Color('#ffd23e'), new THREE.Color('#f0655a'), new THREE.Color('#7ccf8a')], n = 8;
    const crown = add(sweep((u, v, out) => { const a = u * TAU, [r, y] = wall(v), k = 1 - .022 * Math.abs(Math.cos(a * n / 2)) ** 14 * (1 - v); return out.set(r * k * Math.sin(a), y, r * k * Math.cos(a)); }, 192, 34, true, (u) => hues[Math.floor(u * n) % 4].clone()), withRim(c.clothMaterial(null, '#ffffff', { vertexColors: true, roughness: .85, bumpScale: .25 }), .4));
    add(sweep((u, v, out) => { const a = u * TAU, t = v * TAU, [r] = wall(0); return out.set((r + .004 + .012 * Math.cos(t)) * Math.sin(a), y0 + .018 + .026 * Math.sin(t), (r + .004 + .012 * Math.cos(t)) * Math.cos(a)); }, 80, 12, true), felt(color.clone().multiplyScalar(.74)));
    // a short peak in front
    add(sweep((u, v, out) => { const a = lerp(-.88, .88, u), k = Math.cos(a / .88 * Math.PI / 2) ** .55, t = v * TAU, [r] = wall(0), d = .5 + .5 * Math.cos(t), w = r - .02 + .165 * k * d; return out.set(w * Math.sin(a), y0 + .010 - .045 * k * d + .010 * Math.sin(t) + .015 * Math.cos(a) , w * Math.cos(a)); }, 50, 16), felt(color.clone().multiplyScalar(.74), { side: THREE.DoubleSide }));
    const top = wall(1)[1]; add(new THREE.CylinderGeometry(.011, .015, .20, 12).translate(0, top + .090, 0), new THREE.MeshPhysicalMaterial({ color: '#d5dbe6', metalness: .7, roughness: .3 })); add(sphereGeo(.030, 18, 12).scale(1, .7, 1).translate(0, top + .004, 0), gloss('#f0655a'));
    const blade = (s, k) => { const g = sphereGeo(1, 22, 14), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = (p.getX(i) + 1) / 2, w = .042 + .036 * Math.sin(Math.PI * x * .8), z = p.getZ(i) * w, tw = .42; p.setXYZ(i, s * (.010 + x * .275), p.getY(i) * .0075 - z * tw * s, z); } g.computeVertexNormals(); if (s < 0) { const q = g.index.array; for (let i = 0; i < q.length; i += 3) [q[i], q[i + 1]] = [q[i + 1], q[i]]; g.computeVertexNormals(); } return tinted(g, k); }, st = { v: 1.4, a: 0, t: 0 };
    const spin = live(new M4().setPosition(0, top + .195, 0), joined([blade(1, '#f0655a'), blade(-1, '#4fb8e8'), tinted(sphereGeo(.026, 14, 10), '#ffd23e')]), withRim(gloss('#ffffff', { vertexColors: true, side: THREE.DoubleSide }), .4), (o, t) => { const dt = clamp(t - st.t, 0, .1); st.t = t; st.v += (1.4 + 24 * Math.max(run(c), Math.min(1, Math.abs(c.drive.up))) - st.v) * (1 - Math.exp(-dt * 2.2)); st.a += st.v * dt; o.rotation.y = -st.a; });
    c.earHoles([crown], color.clone().multiplyScalar(.74));
  },

  /** A knitted frog: two eyes on top that look round, a smile and rosy cheeks */
  froggy(c, color, { add, live, sweep, cap, on, withRim, felt, H, textileMap }) {
    const y0 = Math.max(c.faceY + .27, .69 * H), wall = cap(y0, .085, .042, .66), knit = { bumpMap: textileMap('sweater-knit'), bumpScale: .36, sheen: .5 }, wool = felt(color, knit), pale = color.clone().lerp(new THREE.Color('#f7ffd8'), .60);
    const crown = add(sweep((u, v, out) => { const a = u * TAU, [r, y] = wall(v); return out.set(r * Math.sin(a), y, r * Math.cos(a)); }, 110, 34, true), wool);
    const edge = add(sweep((u, v, out) => { const a = u * TAU, t = v * TAU, [r] = wall(0), q = r + .006 + .028 * Math.cos(t) * (1 + .10 * Math.cos(a * 46)); return out.set(q * Math.sin(a), y0 + .006 + .036 * Math.sin(t), q * Math.cos(a)); }, 200, 12, true), felt(pale, knit));
    const x = LOW_EARS.has(c.opts.ears) ? .20 : .125, v = .66;
    for (const s of [-1, 1]) { const [r, y] = wall(v), at = new V3(s * x, y + .030, Math.sqrt(Math.max(.01, r * r - x * x)) - .012), [ink, lit] = eye(new M4().makeTranslation(0, .006, .094), .068), g = live(new M4().setPosition(at), sphereGeo(.110, 30, 22), wool, (o, t, f) => { const k = (t * .23) % 1; o.scale.set(1, k > .97 ? .62 : 1 + clamp(-f.back * 1.6, -.12, .12), 1); const look = Math.sin(t * .6) * (Math.sin(t * .23) > 0 ? .22 : 0); o.rotation.set(-.10, look + s * .10, 0); }); g.add(new THREE.Mesh(sphereGeo(.083, 24, 16).scale(1, 1, .5).translate(0, .003, .063), felt(pale, { bumpScale: .1 })), new THREE.Mesh(ink, INK()), new THREE.Mesh(lit, GLINT())); }
    add(tubeGeo(line(Array.from({ length: 15 }, (_, i) => { const k = i / 7 - 1; return new V3().setFromMatrixPosition(on(wall, k * .44, .235 + .085 * k * k, .004)); })), 44, .0095, 8), felt(color.clone().multiplyScalar(.42)));
    add(joined([-1, 1].map((s) => sphereGeo(.036, 18, 10).scale(1.2, .85, .25).applyMatrix4(on(wall, s * .60, .28, .002)))), felt('#ff9f94'), false);
    c.earHoles([crown], color.clone().multiplyScalar(.80));
  },

  /** A toadstool: white dots that shine in the dark, and small lights that rise from it at night */
  toadstool(c, color, { add, live, sweep, withRim, felt, lamp, H }) {
    const y = Math.max(c.faceY + .33, .80 * H), r = c.radiusAt(y) + .030, W = r + .20, tall = H + .22 - y, prof = (v) => { const th = v * Math.PI / 2; return [W * Math.cos(th) ** .80, y + .012 - .055 * (1 - v) ** 3 + tall * Math.sin(th) ** .92]; };
    const crown = add(sweep((u, v, out) => { const a = u * TAU, [q, h] = prof(v); return out.set(q * Math.sin(a), h, q * Math.cos(a)); }, 110, 44, true), withRim(gloss(color, { roughness: .34, clearcoat: .55, side: THREE.DoubleSide }), .45));
    const [w0, h0] = prof(0); add(sweep((u, v, out) => { const a = u * TAU, k = v, q = lerp(w0 - .004, r - .03, k), fold = .006 * Math.cos(a * 60) * Math.sin(Math.PI * k); return out.set(q * Math.sin(a), h0 + .002 + .040 * Math.sin(k * Math.PI * .5) + fold, q * Math.cos(a)); }, 240, 8, true), felt('#fff0d8', { side: THREE.DoubleSide, bumpScale: .1 }));
    add(sweep((u, v, out) => { const a = u * TAU, t = v * TAU; return out.set((w0 + .010 * Math.cos(t)) * Math.sin(a), h0 + .013 * Math.sin(t), (w0 + .010 * Math.cos(t)) * Math.cos(a)); }, 90, 10, true), felt('#fff3e0'));
    const at = (a, v, off) => { const p = (k, q) => { const [d, h] = prof(clamp(q, 0, 1)); return new V3(d * Math.sin(k), h, d * Math.cos(k)); }, x = new V3(Math.cos(a), 0, -Math.sin(a)), up = p(a, v + .01).sub(p(a, v - .01)).normalize(), z = x.clone().cross(up).normalize(); return new M4().makeBasis(x, up, z).setPosition(p(a, v).addScaledVector(z, off)); }, dots = [];
    for (const [a, v, q] of [[-.12, .33, .066], [.62, .20, .046], [1.25, .38, .062], [2.0, .22, .050], [2.7, .40, .066], [3.5, .20, .050], [4.15, .40, .060], [4.8, .20, .048], [5.55, .22, .056], [5.35, .52, .036], [.55, .55, .042], [2.05, .58, .038], [3.4, .62, .042], [1.9, .05, .026], [.18, .07, .028], [4.4, .07, .028], [3.1, .06, .026]]) dots.push(sphereGeo(q, 22, 10).scale(1, 1, .20).applyMatrix4(at(a, v, .001)));
    add(joined(dots), lamp(withRim(new THREE.MeshPhysicalMaterial({ color: '#fff8ea', emissive: '#7dffd0', roughness: .5, clearcoat: .3 }), .3), .75, 0).m, false);
    const dust = lamp(new THREE.MeshStandardMaterial({ color: '#c8ffe8', emissive: '#5ff0c0', roughness: .5 }), 1.6, .2).m; for (let i = 0; i < 6; i++) live(new M4(), sphereGeo(.013, 10, 8), dust, (o, t, f) => { const n = t * .17 + i / 6, k = n % 1, a = i * 2.4 + Math.floor(n) * 1.9 + k * 1.2; o.visible = c.dark > .25; o.position.set((w0 - .05 + .10 * k) * Math.sin(a), h0 - .02 + .55 * k, (w0 - .05 + .10 * k) * Math.cos(a) - f.cape * .5 * k); o.scale.setScalar(Math.sin(Math.PI * k) + .001); }, false);
    const from = new THREE.Object3D(); from.position.set(0, h0 + .1, 0); crown.add(from); const g = live(new M4().setPosition(0, h0 + .1, 0), null, null, () => {}); c.beacon ??= { color: '#8dffd8', from: g };
    c.earHoles([crown], color.clone().multiplyScalar(.72), { y: y + tall * .48, lean: .58 });
  },

  /** A sun helmet with a lamp on the front that lights the way at night */
  'lamp-hat'(c, color, { add, live, sweep, withRim, felt, lamp, cap, on, H, textileMap }) {
    const y0 = Math.max(c.faceY + .33, .76 * H), wall = cap(y0, .150, .040, .62), cloth = felt(color, { bumpMap: textileMap('twill'), bumpScale: .4, side: THREE.DoubleSide }), brown = felt('#6d4526', { bumpScale: .3 }), brass = new THREE.MeshPhysicalMaterial({ color: '#d9a441', metalness: .8, roughness: .28, clearcoat: .3 });
    const crown = add(sweep((u, v, out) => { const a = u * TAU, [r, y] = wall(v), k = 1 + .010 * Math.abs(Math.sin(a * 3)) ** .5 * Math.sin(Math.PI * v); return out.set(r * k * Math.sin(a), y, r * k * Math.cos(a)); }, 150, 40, true), cloth), [r0] = wall(0);
    add(sweep((u, v, out) => { const a = u * TAU, t = v * TAU, d = .5 + .5 * Math.cos(t), w = r0 - .02 + (.150 + .035 * Math.abs(Math.cos(a)) ** 3) * d; return out.set(w * Math.sin(a), y0 + .016 - .085 * d ** 1.6 + .012 * Math.sin(t), w * Math.cos(a)); }, 110, 18, true), cloth);
    add(sweep((u, v, out) => { const a = u * TAU, t = v * TAU, q = clamp(.5 + .62 * Math.sin(t), 0, 1), [r, y] = wall(.02 + .13 * q); return out.set((r + .008 + .010 * Math.cos(t)) * Math.sin(a), y, (r + .008 + .010 * Math.cos(t)) * Math.cos(a)); }, 96, 14, true), brown);
    add(joined([.785, 2.36, 3.93, 5.5].map((a) => torusGeo(.016, .006, 8, 18).applyMatrix4(on(wall, a, .52, .003)))), brass); add(sphereGeo(.036, 20, 12).scale(1, .55, 1).translate(0, wall(1)[1] + .002, 0), brown);
    const m = on(wall, 0, .29, .006).multiply(new M4().makeScale(1.22, 1.22, 1.22)).multiply(new M4().makeRotationX(.28)), glass = lamp(new THREE.MeshPhysicalMaterial({ color: '#fff1b8', emissive: '#ffd05a', roughness: .12, clearcoat: 1 }), 1.9, .18).m;
    add(joined([new THREE.CylinderGeometry(.078, .062, .060, 34).rotateX(Math.PI / 2).translate(0, 0, .034), torusGeo(.078, .013, 12, 40).translate(0, 0, .064), new THREE.CylinderGeometry(.030, .030, .020, 20).translate(0, .078, .030)]).applyMatrix4(m), brass);
    add(sphereGeo(.070, 28, 16).scale(1, 1, .38).translate(0, 0, .062).applyMatrix4(m), glass, false); add(sphereGeo(.013, 10, 8).scale(1.3, .8, .4).translate(-.026, .030, .086).applyMatrix4(m), GLINT(), false);
    // a soft shine round the lamp, only in the dark
    const halo = new THREE.MeshBasicMaterial({ color: '#ffcf6a', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, vertexColors: true }), g = sweep((u, v, out) => out.set(.24 * v * Math.cos(u * TAU), .24 * v * Math.sin(u * TAU), .10), 36, 12, true, (u, v) => new THREE.Color().setScalar((1 - v) ** 2)); lamp(halo, .60, 0);
    const ray = live(m.clone(), g, halo, (o) => { o.visible = c.dark > .05; }, false); c.beacon = { color: '#ffd98a', from: ray, ahead: 1 };
    c.earHoles([crown], new THREE.Color('#6d4526'));
  },

  /** A top hat. Whoever stands still for a moment sees the rabbit look out; it ducks when one runs */
  tophat(c, color, { add, live, sweep, withRim, felt, H }) {
    const r = clamp(c.radiusAt(H * .93) * .80, .17, .25), hat = new THREE.Group(), velvet = withRim(new THREE.MeshPhysicalMaterial({ color, roughness: .85, sheen: 1, sheenRoughness: .35, sheenColor: color.clone().lerp(new THREE.Color('#cbb8ff'), .6), side: THREE.DoubleSide }), .55), tall = .30, y = c.yAtRadius(r * .94) + .010, put = (geo, mat) => { const m = new THREE.Mesh(geo, mat); hat.add(m); return m; };
    c.spreadEars(r + .05);
    const wide = (h) => r * (1 - .10 * Math.sin(Math.PI * h) + .06 * h);
    put(sweep((u, v, out) => { const a = u * TAU, k = v < .5 ? v * 2 : (1 - v) * 2, w = wide(k) - (v < .5 ? 0 : .014); return out.set(w * Math.sin(a), k * tall, w * Math.cos(a)); }, 80, 40, true), velvet); put(torusGeo(wide(1) - .005, .012, 10, 60).rotateX(Math.PI / 2).translate(0, tall, 0), velvet);
    put(sweep((u, v, out) => { const a = u * TAU, t = v * TAU, d = .5 + .5 * Math.cos(t), w = r - .015 + .115 * d; return out.set(w * Math.sin(a), .004 + .035 * Math.abs(Math.sin(a)) ** 2 * d * d + .011 * Math.sin(t), w * Math.cos(a)); }, 90, 16, true), velvet);
    put(sweep((u, v, out) => { const a = u * TAU, t = v * TAU, h = .16 + .115 * Math.sin(t); return out.set((wide(h) + .007 + .005 * Math.cos(t)) * Math.sin(a), h * tall, (wide(h) + .007 + .005 * Math.cos(t)) * Math.cos(a)); }, 70, 12, true), withRim(new THREE.MeshPhysicalMaterial({ color: '#ff7fa8', roughness: .4, sheen: .6, clearcoat: .2 }), .4));
    put(star3(.036, .010).translate(0, .16 * tall, wide(.16) + .012), new THREE.MeshPhysicalMaterial({ color: '#f5c242', metalness: .5, roughness: .28, clearcoat: .5 }));
    put(new THREE.CircleGeometry(wide(.8) - .02, 40).rotateX(-Math.PI / 2).translate(0, .62 * tall, 0), new THREE.MeshStandardMaterial({ color: '#1d1830', roughness: 1 }));
    const pose = new M4().makeRotationFromEuler(new THREE.Euler(.05, 0, -.10)).setPosition(.012, y, .010); pose.decompose(hat.position, hat.quaternion, hat.scale); c.acc.add(hat);
    // the rabbit
    const fur = felt('#fffaf4', { bumpScale: .4 }), rose = '#ffb3c0', q = r / .22, body = joined([sphereGeo(.098, 28, 20).scale(1.06, .94, .98).translate(0, .06, 0), capsuleGeo(.080, .10, 6, 20).translate(0, -.045, 0), ...[-1, 1].map((s) => sphereGeo(.027, 14, 10).scale(1.1, .8, 1.1).translate(s * .078, -.020, .092))]);
    const st = { up: 0, v: 0, t: 0, still: 1 }, inner = pose.clone().multiply(new M4().makeScale(q, q, q)), hop = live(inner, body, fur, (o, t, f) => { const dt = clamp(t - st.t, 0, .05); st.t = t; st.still = c.drive.ahead > .25 || Math.abs(c.drive.up) > .2 ? 0 : st.still + dt; const want = st.still > .7 ? 1 : 0; st.v += ((want - st.up) * 60 - st.v * 9) * dt; st.up += st.v * dt; const d = new V3(0, tall * (.60 + .48 * st.up) / q, 0).applyMatrix4(inner); o.position.copy(d); o.quaternion.copy(o.userData.sway.rest); const w = .30 * Math.sin(t * .8) * clamp(st.up, 0, 1); o.rotateY(w).rotateZ(.05 * Math.sin(t * 1.3)); o.scale.setScalar(q * lerp(.86, 1, clamp(st.up, 0, 1))); });
    const face = [-1, 1].map((s) => eye(new M4().makeRotationY(s * .36).setPosition(s * .040, .072, .087), .0205)); hop.add(new THREE.Mesh(joined(face.map((e) => e[0])), INK()), new THREE.Mesh(joined(face.map((e) => e[1])), GLINT())); hop.add(new THREE.Mesh(joined([sphereGeo(.0095, 10, 8).scale(1.3, .9, .8).translate(0, .046, .100), ...[-1, 1].map((s) => sphereGeo(.018, 12, 8).scale(1.2, .8, .25).applyMatrix4(new M4().makeRotationY(s * .62).setPosition(s * .062, .040, .082)))]), felt(rose)));
    for (const s of [-1, 1]) { const ear = live(inner, sphereGeo(1, 18, 14).scale(.030, .094, .020).translate(0, .080, 0), fur, (o, t, f) => { o.position.copy(hop.position).add(new V3(s * .042, .130, -.004).multiply(hop.scale).applyQuaternion(hop.quaternion)); o.quaternion.copy(hop.quaternion); o.rotateZ(-s * (.16 + .5 * (1 - clamp(st.up, 0, 1)) * .4) + .10 * Math.max(0, Math.sin(t * 1.9 + s))).rotateX(f.back * 3 - (1 - clamp(st.up, 0, 1)) * .3); o.scale.copy(hop.scale); }); ear.add(new THREE.Mesh(sphereGeo(1, 14, 10).scale(.017, .068, .008).translate(0, .080, .015), felt(rose))); }
  },

  /** The glass of a space suit over the whole head, with a ring, an aerial and a small lamp at each side */
  bubble(c, color, { add, live, sweep, withRim, lamp, H }) {
    const y0 = c.faceY - .36, top = H + .13, mid = lerp(y0, top, .40), wall = (v) => { const th = lerp(-.42, Math.PI / 2, v), y = th < 0 ? mid + (mid - y0) * Math.sin(th) / Math.sin(.42) : mid + (top - mid) * Math.sin(th), r = (c.radiusAt(Math.min(y, H * .55)) + .125) * Math.cos(th) ** .72; return [Math.max(r, y < H ? c.radiusAt(y) + .055 : 0), y]; };
    const glass = new THREE.MeshPhysicalMaterial({ color: '#dff4ff', transparent: true, opacity: .15, roughness: .04, clearcoat: 1, clearcoatRoughness: .03, depthWrite: false, side: THREE.FrontSide }); glass.userData.rim = true;
    const dome = add(sweep((u, v, out) => { const a = u * TAU, [r, y] = wall(v); return out.set(r * Math.sin(a), y, r * Math.cos(a)); }, 90, 44, true), glass, false); dome.renderOrder = 5;
    const [r0] = wall(0), white = withRim(gloss('#fafbff', { roughness: .4 }), .4), orange = withRim(gloss(color, { roughness: .42, clearcoat: .35 }), .3), ring = (y, r, off, m) => add(torusGeo(r0 + off, r, 14, 90).rotateX(Math.PI / 2).translate(0, y, 0), m); ring(y0 - .008, .040, -.012, white); ring(y0 + .030, .017, .006, orange);
    // two streaks of light on the glass
    const shine = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: .62, depthWrite: false }), streak = (a0, a1, v, w) => sweep((u, k, out) => { const a = lerp(a0, a1, u), q = v + (k - .5) * w * Math.sin(Math.PI * u) ** .6 + .05 * u, [r, y] = wall(q); return out.set((r + .004) * Math.sin(a), y, (r + .004) * Math.cos(a)); }, 24, 5); shine.side = THREE.DoubleSide; const s = add(joined([streak(-1.02, -.62, .66, .085), streak(-.54, -.44, .705, .045)]), shine, false); s.renderOrder = 6;
    const dot = lamp(new THREE.MeshStandardMaterial({ color: '#8ff3ff', emissive: '#4fd8ff', roughness: .3 }), 1.6, .25).m;
    for (const e of [-1, 1]) { const m = new M4().makeRotationY(e * Math.PI / 2).setPosition(e * (r0 + .010), y0 + .035, 0); add(new THREE.CylinderGeometry(.058, .066, .050, 30).rotateX(Math.PI / 2).translate(0, 0, .010).applyMatrix4(m), white); add(torusGeo(.050, .010, 10, 30).translate(0, 0, .036).applyMatrix4(m), orange); add(sphereGeo(.034, 18, 10).scale(1, 1, .4).translate(0, 0, .034).applyMatrix4(m), dot, false); }
    const mast = live(new M4().makeRotationZ(-.25).setPosition(r0 + .035, y0 + .080, 0), joined([new THREE.CylinderGeometry(.006, .009, .30, 10).translate(0, .15, 0), torusGeo(.013, .006, 8, 16).rotateX(Math.PI / 2).translate(0, .03, 0)]), new THREE.MeshPhysicalMaterial({ color: '#c9d0dc', metalness: .75, roughness: .3 }), (o, t, f) => o.rotation.set(f.back * 2.4, 0, -.25 + f.side * 3)); mast.add(new THREE.Mesh(sphereGeo(.026, 16, 12).translate(0, .31, 0), lamp(new THREE.MeshStandardMaterial({ color: '#ff6a5f', emissive: '#ff3a2f', roughness: .35 }), 1.5, .25).m));
    dome.material.side = THREE.DoubleSide; c.earHoles([dome], new THREE.Color('#fafbff')); dome.material.side = THREE.FrontSide;
  },

  /** A horn of mother-of-pearl wound with gold that shines at night, in a mane that lies on the head: a fringe combed to one side, and tufts down the back. Small flowers grow at its foot. */
  unicorn(c, color, { add, live, withRim, lamp, sweep, H }) {
    const v0 = .930 * H, o3 = new THREE.Object3D(); c.surface(v0, 0, -.030, o3.position); o3.rotation.x = .30; o3.updateMatrix(); const m = o3.matrix.clone();
    // the horn: a cord wound round a cone, with gold in the groove, a little wider at its foot
    const tall = .50, turns = 4.5, groove = (u, v) => Math.abs(Math.sin((u - v ** .85 * turns) * Math.PI)), ivory = new THREE.Color('#fff6e8'), rose = new THREE.Color('#ffd3e6'), gold = new THREE.Color('#e9b35c');
    const horn = sweep((u, v, out) => { const a = u * TAU, r = (.082 * (1 - v) ** .90 + .016 * (1 - smoothstep(v, 0, .12)) + .005 * (1 - v ** 8)) * (.84 + .16 * groove(u, v) ** .55); return out.set(r * Math.sin(a), v * tall, r * Math.cos(a)); }, 64, 130, true, (u, v) => ivory.clone().lerp(rose, smoothstep(v, .25, 1)).lerp(gold, .75 * (1 - smoothstep(groove(u, v), .08, .42))));
    const pearl = withRim(new THREE.MeshPhysicalMaterial({ color: '#ffffff', vertexColors: true, emissive: '#ff9fce', roughness: .26, clearcoat: .8, clearcoatRoughness: .12, sheen: .4, sheenColor: '#cfe4ff' }), .4); lamp(pearl, .45, .02); add(horn.applyMatrix4(m), pearl);
    // one lock of hair on the head: from (height, angle) over a middle to its end, w wide, flat underneath, thin where it ends
    const lilac = new THREE.Color('#a88cf0'), cream = new THREE.Color('#fff1e4'), N = new V3(), T = new V3(), S = new V3(), P = new V3(), Q = new V3();
    const lock = ([y0, a0], [y1, a1], [y2, a2], w, high, hue) => {
      const at = (t, out) => { const k = 1 - t, y = Math.min(.996, k * k * y0 + 2 * k * t * y1 + t * t * y2) * H, a = k * k * a0 + 2 * k * t * a1 + t * t * a2; return c.surface(y, a, .004 + .020 * t ** 4, out); };
      return sweep((u, v, out) => {
        const t = clamp(v, .002, .998); at(t, P); at(Math.min(1, t + .01), Q); T.copy(Q).sub(at(Math.max(0, t - .01), out)).normalize(); N.copy(P).setY(P.y - (H - .55)).normalize(); S.crossVectors(T, N).normalize(); N.crossVectors(S, T).normalize();
        const a = u * TAU, full = Math.sin(Math.PI * Math.min(1, .16 + .84 * t)) ** .75, up = Math.sin(a), strands = 1 + .07 * Math.cos(a * 9);
        return out.copy(P).addScaledVector(S, Math.cos(a) * w * full * strands).addScaledVector(N, (up > 0 ? up * high * strands : up * .012) * full);
      }, 40, 30, true, (u, v) => hue.clone().multiplyScalar(.86 + .14 * Math.cos(u * TAU * 9)).lerp(cream, .30 * v ** 3));
    };
    const tone = (k) => color.clone().lerp(lilac, k), fringe = [
      lock([.985, -.55], [.965, -.62], [.800, -.50], .050, .040, tone(.95)), lock([.990, -.25], [.935, -.45], [.775, -.30], .056, .046, tone(.65)),
      lock([.990, .85], [.955, .85], [.790, .72], .052, .040, tone(.85)), lock([.992, .55], [.930, .72], [.770, .57], .062, .048, tone(.45)), lock([.992, .10], [.900, .42], [.785, .32], .066, .054, tone(.10)),
    ], back = []; for (let i = 0; i < 6; i++) { const y = .985 - .075 * i, s = i % 2 ? 1 : -1; back.push(lock([y, Math.PI + s * .02], [y - .05, Math.PI + s * .20], [y - .21, Math.PI + s * .10], .074, .056, tone(i / 5))); }
    add(joined([...fringe, ...back]), withRim(new THREE.MeshPhysicalMaterial({ color: '#ffffff', vertexColors: true, roughness: .62, sheen: .7, sheenColor: '#ffffff' }), .4));
    // flowers at its foot, more of them on the side the fringe leaves free
    const spots = [[-1.25, .050, '#ffffff'], [-.55, .040, '#ffd9e8'], [1.35, .036, '#e3d6ff'], [-2.1, .036, '#e3d6ff'], [2.2, .040, '#ffffff']].map(([a, r, k]) => blossom(r, k, '#ffcf5a').applyMatrix4(m.clone().multiply(new M4().makeRotationY(a)).multiply(new M4().makeTranslation(0, .052, .098)).multiply(new M4().makeRotationX(-.35)))); add(joined(spots), withRim(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .6, side: THREE.DoubleSide }), .3));
    const light = lamp(new THREE.MeshStandardMaterial({ color: '#fff0b8', emissive: '#ffd86a', roughness: .4 }), 1.6, .3).m, tip = new V3(0, tall, 0).applyMatrix4(m); for (let i = 0; i < 4; i++) live(new M4(), star3(.015, .005), light, (o, t, f) => { const n = t * .5 + i / 4, k = n % 1, a = i * 2 + Math.floor(n) * 2.4; o.position.set(tip.x + Math.sin(a + k * 2) * .11 * k ** .5, tip.y - .05 + .10 * k, tip.z + Math.cos(a + k * 2) * .11 * k ** .5 - f.cape * .6 * k); o.rotation.set(0, a + k * 4, k * 3); o.scale.setScalar(Math.sin(Math.PI * k) + .001); }, false);
    const g = live(new M4().setPosition(tip), null, null, () => {}); c.beacon ??= { color: '#ffb6dc', from: g };
  },

  /** A wreath with three butterflies: they rest on it, and fly round the head while one runs */
  butterflies(c, color, { add, live, felt, withRim, H }) {
    const y = .80 * H, at = (a, off) => c.surface(y + .035 * Math.cos(a), a, off), vine = (k) => line(Array.from({ length: 48 }, (_, i) => { const a = i / 48 * TAU, p = at(a, .018 + .012 * Math.sin(a * 11 + k)); p.y += .013 * Math.cos(a * 11 + k); return p; }), true);
    add(joined([0, Math.PI].map((k) => tubeGeo(vine(k), 150, .0095, 7, true))), felt(color.clone().multiplyScalar(.62)));
    const leaves = [], blooms = []; for (let i = 0; i < 16; i++) { const a = (i + .5) / 16 * TAU, m = new THREE.Object3D(); c.surface(y + .035 * Math.cos(a), a, .030, m.position); c.orientOn(m, y, a, (i % 2 ? 1 : -1) * 1.0); m.updateMatrix(); leaves.push(sphereGeo(1, 12, 8).scale(.030, .066, .010).translate(0, .050, 0).applyMatrix4(m.matrix)); if (i % 4 === 1) { c.orientOn(m, y, a); m.updateMatrix(); blooms.push(blossom(.050, ['#fff3f7', '#ffe1a8'][(i >> 2) % 2], '#ffb52e').applyMatrix4(m.matrix)); } }
    add(joined(leaves), felt(color)); add(joined(blooms), withRim(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .6, side: THREE.DoubleSide }), .3));
    [['#ffb03a', '#7a3d1c', .24, 0], ['#6fc3ff', '#27408a', .21, 2.1], ['#ff8fc0', '#7d2d66', .20, -2.0]].forEach(([light, deep, size, a0], i) => {
      const b = butterfly(c, size, light, deep), home = at(a0 + .35 - .7 * (i === 1), .055), n = c.normalAt(y, a0), st = { w: 0, a: a0, t: 0 }, pos = new V3(), look = new V3(), m = new M4(), q = new THREE.Quaternion(), rest = new THREE.Quaternion().setFromRotationMatrix(new M4().makeBasis(new V3().crossVectors(new V3(0, 1, 0), n).normalize().negate(), n, new V3(0, 1, 0).addScaledVector(n, -n.y).normalize().multiplyScalar(1)));
      { const z = new V3(0, 1, 0).addScaledVector(n, -n.y).normalize(), x = new V3().crossVectors(n, z).normalize(); rest.setFromRotationMatrix(m.makeBasis(x, n, z)); }
      const g = live(new M4().setPosition(home), null, null, (o, t, f) => { const dt = clamp(t - st.t, 0, .1); st.t = t; st.w = lerp(st.w, run(c) > .2 || Math.abs(c.drive.up) > .3 ? 1 : 0, 1 - Math.exp(-dt * 2.4)); st.a += dt * (1.9 + .25 * i) * st.w; const w = smoothstep(st.w, 0, 1), a = st.a + .35 - .7 * (i === 1), R = lerp(0, .62 + .06 * i, 1), h = H + .02 + .11 * i - .10 + .07 * Math.sin(t * 2.3 + i * 2); pos.set(R * Math.sin(a), h, R * Math.cos(a)); at(a, .055).lerp(pos, w).clone(); o.position.copy(at(a, .055)).lerp(pos, w); look.set(Math.cos(a), .15 * Math.cos(t * 2.3 + i * 2), -Math.sin(a)).normalize(); const x = new V3().crossVectors(new V3(0, 1, 0), look).normalize(); q.setFromRotationMatrix(m.makeBasis(x, new V3().crossVectors(look, x), look)); const nn = c.normalAt(y, a), z = new V3(0, 1, 0).addScaledVector(nn, -nn.y).normalize(); rest.setFromRotationMatrix(m.makeBasis(new V3().crossVectors(nn, z).normalize(), nn, z)); o.quaternion.copy(rest).slerp(q, w); b.userData.flap(lerp(t * 1.1 + i, t * 11 + i, w > .3 ? 1 : 0)); });
      g.add(b); g.userData.keep = true;
    });
  },

  /** A small cloud that comes along over the head. By day it rains now and then; at night its drops are stars */
  cloud(c, color, { live, withRim, lamp, H }) {
    const lift = Math.max({ bunny: .62, antenna: .50, cat: .34, mouse: .34, bear: .26, fox: .38, leaf: .40 }[c.opts.ears] ?? .20, standing(c.opts)), home = new V3(0, H + lift + .10, -.02), puffs = [[0, .02, 0, .150], [-.150, -.015, .010, .112], [.150, -.012, .005, .118], [-.070, .085, -.020, .115], [.080, .095, -.025, .105], [-.240, -.045, 0, .070], [.245, -.045, 0, .074], [0, -.02, .070, .120], [-.10, -.030, .055, .095], [.11, -.030, .055, .095]];
    const body = joined(puffs.map(([x, y, z, r]) => sphereGeo(r, 26, 18).translate(x, y, z))), p = body.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) < -.065) p.setY(i, -.065 + (p.getY(i) + .065) * .30); body.computeVertexNormals();
    const soft = withRim(new THREE.MeshPhysicalMaterial({ color, roughness: .9, sheen: 1, sheenColor: '#d8ecff', emissive: '#9db4ff' }), .5); lamp(soft, .30, 0);
    const st = { x: 0, z: 0, t: 0 }, g = live(new M4().setPosition(home), body, soft, (o, t, f) => { const dt = clamp(t - st.t, 0, .1); st.t = t; const k = 1 - Math.exp(-dt * 3); st.z += (-.26 * run(c) - st.z) * k; st.x += (f.side * 3 - st.x) * k; o.position.set(home.x + st.x + .015 * Math.sin(t * .7), home.y + .022 * Math.sin(t * 1.5) - .05 * run(c), home.z + st.z); o.rotation.set(-.10 * run(c), 0, .04 * Math.sin(t * .9)); });
    const face = [-1, 1].map((s) => eye(new M4().makeRotationY(s * .16).setPosition(s * .056, .010, .186), .027)); g.add(new THREE.Mesh(joined(face.map((e) => e[0])), INK()), new THREE.Mesh(joined(face.map((e) => e[1])), GLINT()));
    g.add(new THREE.Mesh(joined([-1, 1].map((s) => sphereGeo(.022, 14, 8).scale(1.25, .8, .3).translate(s * .100, -.022, .170))), new THREE.MeshStandardMaterial({ color: '#ffb0bd', roughness: .8 })), new THREE.Mesh(tubeGeo(line([[-.018, -.018, .190], [0, -.027, .193], [.018, -.018, .190]]), 12, .0042, 6), new THREE.MeshStandardMaterial({ color: '#2b1d24', roughness: .5 })));
    const drop = sphereGeo(.017, 14, 12), d = drop.attributes.position; for (let i = 0; i < d.count; i++) { const y = d.getY(i) / .017; if (y > 0) { const k = 1 - .75 * y; d.setX(i, d.getX(i) * k); d.setZ(i, d.getZ(i) * k); d.setY(i, d.getY(i) * 1.8); } } drop.computeVertexNormals();
    const water = new THREE.MeshPhysicalMaterial({ color: '#58b8ff', roughness: .1, clearcoat: 1, emissive: '#2f8fe0', emissiveIntensity: .15 }), star = lamp(new THREE.MeshStandardMaterial({ color: '#ffe79a', emissive: '#ffc83d', roughness: .35 }), 1.6, .3).m;
    for (let i = 0; i < 7; i++) { const x = (i / 6 - .5) * .44, z = .07 * Math.sin(i * 2.6), o = live(new M4().setPosition(home), drop, water, (o, t, f) => { const night = c.dark > .4, n = t * (night ? .30 : .62) + i * .381, k = n % 1, wet = night || Math.sin(t * .42) > -.35; o.visible = wet; o.children[0].visible = !night; o.children[1].visible = night; const floor = Math.max(c.headTopAt(Math.abs(x)), 0) + .02, y0 = g.position.y - .10, y = lerp(y0, floor, night ? k : k * k); o.position.set(g.position.x + x, y, g.position.z + z - .10 * run(c) * k); o.rotation.set(0, night ? t * 1.6 + i : 0, 0); o.scale.setScalar(Math.min(1, k * 8, (1 - k) * 9) + .001); }, false); o.add(new THREE.Mesh(star3(.021, .006), star)); o.userData.keep = true; }
    c.beacon ??= { color: '#ffe0a0', from: g };
  },
};
