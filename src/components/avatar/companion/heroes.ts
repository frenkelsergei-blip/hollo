// Home: hollo-engine, characters/heroes.ts. Change it there; the app and the games bring it over.
// (c) 2026 The Hollo authors. All rights reserved: see LICENSE-CHARACTERS.md in Hollo.
// @ts-nocheck: plain JS like the rest of the wardrobe's builders
/**
 * Hoods with holes for the eyes: Hollo's own heroes and whole-head costumes. The wearer's own eyes look out, so every mood still shows.
 * The rows are in extras.ts. The heroes, their shapes and their emblems are ours: never a copy of a hero from a film or a comic.
 */
import * as THREE from 'three';
import { LOW_EARS, standing } from './traits';
import { capsuleGeo, sphereGeo, torusGeo, tubeGeo } from './geo';
import { joined, tinted } from './trims';
import { spine } from './outfits';
import { gloss, soft, taper } from './costumes';
import { GLINT, INK, boltGeo, eye, star3 } from './shoes';

const TAU = Math.PI * 2, V3 = THREE.Vector3, M4 = THREE.Matrix4, Col = THREE.Color, { clamp, lerp, smoothstep } = THREE.MathUtils;
const line = (pts, closed = false) => new THREE.CatmullRomCurve3(pts.map((p) => (p.isVector3 ? p : new V3(...p))), closed), run = (c) => clamp(c.drive.ahead / 2.2, 0, 1);
const bump = (x, w) => Math.exp(-((x / w) ** 2));

/** A round hole with, if wanted, a corner drawn out (at the angle `to`, by `by`). power > 2 makes it squarer. */
export const round = (x, y, rx, ry, { to = 0, by = 0, power = 2 } = {}) => ({ x, y, R: (a) => (Math.abs(Math.cos(a) / rx) ** power + Math.abs(Math.sin(a) / ry) ** power) ** (-1 / power) + by * Math.max(0, Math.cos(a - to)) ** 9 });
/** Two holes, one for each eye; the corner goes up and out */
export const eyeHoles = (rx = .150, ry = .176, by = 0) => [-1, 1].map((s) => round(s * .252, .004, rx, ry, { to: s > 0 ? .62 : Math.PI - .62, by }));

/**
 * The tools for a hood. Flat places are [x, y] on the face: x to its left, y up from the middle of the eyes.
 * low(x) = how low its edge hangs, off(phi, y) = how far it stands off the head, tone(x, y, phi) = its colour there.
 */
export function hoodKit(c, kit, T) {
  const { sweep, withRim } = kit, { H } = c.shape, fy = c.faceY, R = c.radiusAt(fy);
  const hood = ({ holes, low, off = () => .034, tone = null, cols = 112, rows = 62, mat, edge = null, thick = .013 }) => {
    const spot = [], flat = (u, v) => {
      const s = u * 2 - 1, phi = Math.sign(s) * Math.PI * (.42 * Math.abs(s) + .58 * Math.abs(s) ** 2.6), x = phi * R, y0 = clamp(fy + low(x, phi), .05, H - .1);
      const a0 = Math.asin(clamp(y0 / H * 2 - 1, -1, 1)), y = H / 2 * (1 + Math.sin(lerp(a0, Math.PI / 2, v))); return [x, y - fy];
    };
    const g = sweep((u, v, out) => {
      let [x, y] = flat(u, v), inside = false;
      if (v < .999) for (const h of holes) { const dx = x - h.x, dy = y - h.y, d = Math.hypot(dx, dy), a = Math.atan2(dy, dx), r = h.R(a); if (Math.abs(d - r) < .0125) { x = h.x + Math.cos(a) * r; y = h.y + Math.sin(a) * r; } else if (d < r) inside = true; }
      spot.push([x, y, inside]); return c.surface(Math.min(H, fy + y), x / R, off(x / R, y), out);
    }, cols, rows, true, tone ? (u, v) => { const [x, y] = flat(u, v); return tone(x, y, x / R); } : null);
    const q = g.index.array, keep = []; for (let i = 0; i < q.length; i += 3) { const l = [spot[q[i]], spot[q[i + 1]], spot[q[i + 2]]]; if (l.some((p) => p[2])) continue; const x = (l[0][0] + l[1][0] + l[2][0]) / 3, y = (l[0][1] + l[1][1] + l[2][1]) / 3; if (holes.some((h) => { const dx = x - h.x, dy = y - h.y; return Math.hypot(dx, dy) < h.R(Math.atan2(dy, dx)) - 1e-4; }) && l.every((p) => Math.abs(p[0]) < 1.4)) continue; keep.push(q[i], q[i + 2], q[i + 1]); } g.setIndex(keep); { const n = g.attributes.normal.array; for (let i = 0; i < n.length; i++) n[i] = -n[i]; }
    if (holes.length) c.framed = holes.length > 1 ? [.05, .025] : [.09, .04];
    const m = T.add(g, mat), rim = (h, r = thick, more = .002, n = 80) => tubeGeo(line(Array.from({ length: n }, (_, i) => { const a = i / n * TAU, d = h.R(a), x = h.x + Math.cos(a) * d, y = h.y + Math.sin(a) * d; return c.surface(fy + y, x / R, off(x / R, y) + more); }), true), 110, r, 9, true);
    const hem = (r = thick, more = 0) => tubeGeo(line(Array.from({ length: 90 }, (_, i) => { const phi = (i / 90 * 2 - 1) * Math.PI, y = low(phi * R, phi); return c.surface(fy + y, phi, off(phi, y) + more); }), true), 180, r, 9, true);
    if (edge) T.add(joined([hem(), ...holes.map((h) => rim(h))]), edge); return { m, rim, hem };
  };
  /** Stands on the head at the flat place x, y: z looks away from it, y up along it */
  // what sits over the brow moves down on a head with a low forehead, and up on a high one
  const lift = clamp((H - fy - .24) / .39, .5, 1.12), up = (y) => (y > .24 ? .24 + (y - .24) * lift : y);
  const O = new THREE.Object3D(), at = (x, y, off = .036, roll = 0) => { y = up(y); O.rotation.set(0, 0, 0); c.surface(fy + y, x / R, off, O.position); c.orientOn(O, fy + y, x / R, roll); O.updateMatrix(); return O.matrix.clone(); };
  return { ...T, hood, at, up, back: (y, off, roll) => at(Math.PI * R, y, off, roll), fy, R, sweep, withRim, cloth: (more = {}) => withRim(c.clothMaterial(null, '#ffffff', { vertexColors: true, roughness: .74, sheen: .8, sheenRoughness: .35, bumpScale: .16, ...more }), .45) };
}
/** The edge of a hero's hood: up over the nose, down at the cheeks, deepest behind */
const heroLow = (deep = .27, nose = .075) => (x, phi) => { const a = Math.abs(phi); return -nose - (deep - nose) * smoothstep(Math.abs(x), .03, .30) - .13 * smoothstep(a, .9, 2.2); };

/** A strip of cloth that swims in the wind behind the head: `from` its beginning, long, wide. It is bent anew in every picture. */
const streamer = (c, T, from, long, wide, mat, { phase = 0, side = 0, point = .5 } = {}) => {
  const n = 18, g = new THREE.BufferGeometry(), pos = new THREE.BufferAttribute(new Float32Array((n + 1) * 6), 3), nor = new THREE.BufferAttribute(new Float32Array((n + 1) * 6), 3), index = []; pos.setUsage(THREE.DynamicDrawUsage); nor.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('position', pos); g.setAttribute('normal', nor); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(Array.from({ length: n + 1 }, (_, i) => [0, i / n * 2, .3, i / n * 2]).flat()), 2)); for (let i = 0; i < n; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3); g.setIndex(index); g.boundingSphere = new THREE.Sphere(new V3(), long * 1.3);
  const st = { k: 0, t: 0 }, p = new V3(), q = new V3(), w = new V3(), m = new V3(), pts = Array.from({ length: n + 1 }, () => new V3()), way = new V3();
  const bend = (o, t, f) => { const dt = clamp(t - st.t, 0, .1); st.t = t; const want = Math.max(run(c), clamp(-c.drive.up * .5, 0, .6)); st.k += (want - st.k) * (1 - Math.exp(-dt * 5)); const k = st.k;
    pts[0].set(0, 0, 0); for (let i = 1; i <= n; i++) { const u = i / n, wave = Math.sin(t * lerp(1.6, 10, k) - u * lerp(3, 6.5, k) + phase), hang = lerp(1.32, .18, k) + .22 * wave * u; way.set(side * lerp(.18, .30, k) + lerp(.10, .34, k) * u * Math.sin(t * lerp(1.1, 7, k) - u * 4 + phase * 2) + f.side * 2, -Math.sin(hang), -Math.cos(hang) - .10).normalize(); pts[i].copy(pts[i - 1]).addScaledVector(way, long / n); }
    for (let i = 0; i <= n; i++) { p.copy(pts[Math.min(n, i + 1)]).sub(pts[Math.max(0, i - 1)]).normalize(); q.set(.35 * side, 1, .15).addScaledVector(p, -p.dot(q)).normalize(); w.crossVectors(p, q).normalize(); const u = i / n, b = wide / 2 * (1 + .35 * u) * (u > 1 - .14 ? lerp(1, point, (u - .86) / .14) : 1) * Math.min(1, .45 + u * 5); m.crossVectors(q, p); const N = q; w.applyAxisAngle(p, .9 + .5 * Math.sin(u * 3 + t * lerp(.8, 5, k) + phase)); N.crossVectors(w, p).normalize(); pos.setXYZ(i * 2, pts[i].x - w.x * b, pts[i].y - w.y * b, pts[i].z - w.z * b); pos.setXYZ(i * 2 + 1, pts[i].x + w.x * b, pts[i].y + w.y * b, pts[i].z + w.z * b); nor.setXYZ(i * 2, N.x, N.y, N.z); nor.setXYZ(i * 2 + 1, N.x, N.y, N.z); } pos.needsUpdate = nor.needsUpdate = true; };
  const o = T.live(new M4().setPosition(from), g, mat, bend); o.userData.keep = true; bend(o, 0, { side: 0 }); return o;
};
/** Plays a glow's strength like far lightning: dark, and then two quick flashes */
const flash = (t, seed = 0) => { const k = (t * .37 + seed) % 1; return k < .05 ? 1 : k > .085 && k < .15 ? .75 : 0; };

export const HERO = {
  /** Captain of the magnets: half red, half blue, and a horseshoe on the forehead between whose tips sparks jump */
  'hero-magnet'(c, color, T) {
    const { hood, at, cloth, add, live, lamp, withRim, fy, R } = T, blue = new Col('#2f7de0'), silver = new THREE.MeshPhysicalMaterial({ color: '#eef1f6', metalness: .55, roughness: .25, clearcoat: .6 });
    const shade = (k, y) => k.clone().multiplyScalar(.80 + .28 * smoothstep(y, -.25, .5)), glow = lamp(withRim(new THREE.MeshPhysicalMaterial({ color: '#ffffff', emissive: '#8fdcff', roughness: .3, clearcoat: .6 }), .3), .8, .05).m;
    const { m, rim, hem } = hood({ holes: eyeHoles(.150, .172, .045), low: heroLow(), tone: (x, y) => shade(x < 0 ? color : blue, y), mat: cloth({ sheen: .5, roughness: .6 }) });
    add(joined([hem(.015), ...eyeHoles(.150, .172, .045).map((h) => rim(h, .0175, .004))]), glow);
    // the seam from the nose over the head
    add(T.sweep((u, v, out) => { const a = lerp(Math.asin(clamp((fy - .075) / c.shape.H * 2 - 1, -1, 1)), Math.PI - Math.asin(clamp((fy - .395) / c.shape.H * 2 - 1, -1, 1)), u), up = a <= Math.PI / 2, y = c.shape.H / 2 * (1 + Math.sin(a)), t = (1 - v) * Math.PI, w = .024; c.surface(y, up ? 0 : Math.PI, .036 + .010 * Math.sin(t), out); out.x += Math.cos(t) * w; return out; }, 90, 8), glow);
    // the crest
    const k = 1.62, arc = (x) => torusGeo(.092, .036, 14, 22, Math.PI / 2).rotateZ(x < 0 ? Math.PI : -Math.PI / 2).scale(k, k, k * .82), leg = (x) => new THREE.CylinderGeometry(.036, .036, .075, 18).translate(x * .092, .0375, 0).scale(k, k, k * .82), tip = (x) => new THREE.CylinderGeometry(.037, .037, .050, 18).translate(x * .092, .100, 0).scale(k, k, k * .82);
    const M = at(0, .50, .020).multiply(new M4().makeRotationX(.55)).multiply(new M4().makeTranslation(0, .215, 0));
    add(joined([arc(-1), leg(-1)]).applyMatrix4(M), withRim(gloss(color), .3)); add(joined([arc(1), leg(1)]).applyMatrix4(M), withRim(gloss(blue), .3)); add(joined([tip(-1), tip(1)]).applyMatrix4(M), silver); add(sphereGeo(.055, 20, 12).scale(1.2, .6, 1).applyMatrix4(M.clone().multiply(new M4().makeTranslation(0, -.205, 0))), silver);
    { const B = T.back(.06, .040).multiply(new M4().makeRotationZ(Math.PI)).multiply(new M4().makeScale(1.5, 1.5, .8)); add(joined([arc(-1), leg(-1)]).applyMatrix4(B), withRim(gloss(blue.clone().multiplyScalar(1.05)), .3)); add(joined([arc(1), leg(1)]).applyMatrix4(B), withRim(gloss(color), .3)); add(joined([tip(-1), tip(1)]).applyMatrix4(B), glow); }
    const spark = lamp(new THREE.MeshStandardMaterial({ color: '#d8f6ff', emissive: '#5fd8ff', roughness: .3 }), 2, .9).m, zig = (seed) => { const p = Array.from({ length: 7 }, (_, i) => [lerp(-.075, .075, i / 6), i % 6 ? .026 * Math.sin(i * 2.7 + seed) + .016 : 0, .012 * Math.cos(i * 3.1 + seed)]); return joined(p.slice(1).map((b, i) => tubeGeo(new THREE.LineCurve3(new V3(...p[i]), new V3(...b)), 1, .0055, 6))); };
    [0, 2, 4].forEach((seed, i) => live(M.clone().multiply(new M4().makeTranslation(0, .205, 0)).multiply(new M4().makeScale(1.6, 1.6, 1.6)), zig(seed), spark, (o, t) => { const n = Math.floor(t * (9 + 9 * run(c)) + i * .1); o.visible = n % 3 === i && Math.sin(t * 1.7) > -.55 - run(c); o.scale.y = 1 + .5 * Math.sin(t * 40); }, false));
    for (const s of [-1, 1]) { const q = at(s * .86, -.02, .030); add(joined([new THREE.CylinderGeometry(.075, .085, .030, 30).rotateX(Math.PI / 2).translate(0, 0, .012), torusGeo(.052, .011, 10, 30).translate(0, 0, .030)]).applyMatrix4(q), silver); add(sphereGeo(.040, 20, 12).scale(1, 1, .5).translate(0, 0, .028).applyMatrix4(q), withRim(gloss(s < 0 ? color : blue), .3)); }
    c.earHoles([m], new Col('#eef4ff')); c.beacon ??= { color: '#9fe4ff', from: live(M.clone(), null, null, () => {}) };
  },

  /** The one who brings the weather: clouds sit on the hood and lightning flickers in them */
  'hero-storm'(c, color, T) {
    const { hood, at, cloth, add, live, lamp, withRim, felt } = T, low = heroLow(.29, .06), deep = color.clone().offsetHSL(.02, 0, -.10), light = color.clone().lerp(new Col('#9fd4ff'), .55);
    const gold = lamp(withRim(new THREE.MeshPhysicalMaterial({ color: '#ffd84a', emissive: '#ffc21f', roughness: .3, clearcoat: .7 }), .3), .9, .10), white = lamp(withRim(new THREE.MeshPhysicalMaterial({ color: '#f4f2ff', roughness: .85, sheen: 1, sheenColor: '#cfe0ff', emissive: '#a9b8ff' }), .5), .25, 0);
    const holes = eyeHoles(.150, .174, .075), { m, rim, hem } = hood({ holes, low, tone: (x, y) => deep.clone().lerp(color, smoothstep(y, -.25, .30)).lerp(light, .55 * bump(Math.hypot((Math.abs(x) - .25) / 1.0, y / 1.0) - .24, .06)), mat: cloth() });
    add(joined([hem(.013), ...holes.map((h) => rim(h, .0165, .004))]), gold.m);
    const bolt = (k, d) => { const s = new THREE.Shape([[-.05, .17], [.055, .17], [.015, .035], [.075, .035], [-.050, -.19], [-.018, -.030], [-.075, -.030]].map(([x, y]) => new THREE.Vector2(x * k, y * k))); return new THREE.ExtrudeGeometry(s, { depth: d, bevelSize: .007, bevelThickness: .007, bevelSegments: 2 }); };
    add(bolt(1.25, .024).applyMatrix4(at(0, .360, .040, .08)), gold.m);
    add(bolt(1.9, .024).applyMatrix4(T.back(-.15, .040, .10)), gold.m);
    for (const s of [-1, 1]) live(at(s * .60, .150, .050), bolt(1.75, .022).rotateZ(-s * .95).translate(s * .20, .13, 0), gold.m, (o, t, f) => { o.quaternion.copy(o.userData.sway.rest); o.rotateY(s * (-.10 + clamp(f.cape * .8, 0, .4) + .05 * Math.sin(t * 2.3 + s))); });
    // the clouds, a curly crest from the forehead to the neck
    const crest = [[.86, 0, .125], [1.22, 0, .165], [1.62, 0, .185], [2.06, 0, .170], [2.50, 0, .130], [1.02, -1, .095], [1.02, 1, .100], [1.40, -1, .125], [1.40, 1, .120], [1.84, -1, .125], [1.84, 1, .130], [2.27, -1, .110], [2.27, 1, .105]];
    crest.forEach(([a, s, r], i) => { if (i > 4) return; const side = crest.slice(5).filter((q) => q[0] - a < .30 && q[0] > a), y = c.shape.H / 2 * (1 + Math.sin(.46 + a * .82)), p = c.surface(Math.min(c.shape.H, y), a * .82 + .46 <= Math.PI / 2 ? 0 : Math.PI, r * .45); live(new M4().setPosition(p), joined([sphereGeo(r, 24, 16), ...side.map(([, e, q]) => sphereGeo(q, 20, 14).translate(e * r * .85, -.030, -.06))]), white.m, (o, t, f) => { const k = 1 + .035 * Math.sin(t * 1.9 - i * .8); o.scale.set(k, k * (1 + clamp(f.bob * .3, -.12, .12)), k); o.position.copy(o.userData.sway.at); o.position.z -= .05 * run(c) * i / 5; }); });
    live(new M4(), null, null, (o, t) => { const k = Math.max(flash(t), flash(t * 1.3, .5) * .8, run(c) * flash(t * 3, .2)); gold.k = .9 + 1.6 * k; gold.day = .10 + 1.2 * k; white.k = .25 + 1.1 * k; white.day = .5 * k; }); c.beacon ??= { color: '#ffe28a', from: live(at(0, .345, .08), null, null, () => {}) };
    c.earHoles([m], deep);
  },

  /** The night guard: an owl of deep blue, whose rings round the eyes shine so that nobody gets lost */
  'hero-owl'(c, color, T) {
    const { hood, at, cloth, add, live, lamp, withRim, felt, R, fy } = T, deep = color.clone().multiplyScalar(.70), pale = color.clone().lerp(new Col('#e9f3ff'), .72), holes = eyeHoles(.146, .170, 0);
    const { m, rim, hem } = hood({ holes, low: heroLow(.31, .115), cols: 124, rows: 76, tone: (x, y, phi) => { const k = ((y * 8.5 + .28 * Math.abs(Math.sin(phi * 9 + (Math.floor(y * 8.5) % 2) * 1.57))) % 1 + 1) % 1; return color.clone().lerp(deep, .95 * (1 - smoothstep(k, 0, .75))).lerp(pale, .18 * smoothstep(k, .7, 1)).lerp(pale, .55 * smoothstep(-y, .1, .32) * bump(phi, .7)); }, mat: cloth({ roughness: .9 }) });
    const glow = lamp(withRim(new THREE.MeshPhysicalMaterial({ color: '#ffe6a3', emissive: '#ffc94a', roughness: .35, clearcoat: .5 }), .3), 1.15, .06).m; add(joined(holes.map((h) => rim(h, .019, .006))), glow); add(hem(.014), felt(deep));
    // feathers round the eyes, longest on the outside
    const quill = (l, w) => { const g = new THREE.SphereGeometry(1, 7, 6), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const v = (p.getY(i) + 1) / 2; p.setXYZ(i, p.getX(i) * w * (.55 + .75 * v), v * l, p.getZ(i) * .012 + .012 * Math.sin(v * 3)); } g.computeVertexNormals(); return g; };
    const outer = [], inner = []; for (const h of holes) for (let i = 0; i < 24; i++) { const s = Math.sign(h.x), a = i / 24 * TAU, out = Math.cos(a) * s, d = h.R(a); if (out < -.86) continue; const l = .105 + .095 * Math.max(0, out) + .055 * Math.max(0, Math.sin(a)); for (const [k, set, q] of [[1, outer, 1], [.62, inner, 1.35]]) set.push(tinted(quill(l * k * (.92 + .16 * (i % 2)), .027 * q).rotateX(.10).applyMatrix4(at(h.x + Math.cos(a) * (d + .004), h.y + Math.sin(a) * (d + .004), .038 + .010 * (q > 1), a - Math.PI / 2)), k === 1 ? pale.clone().lerp(color, .28 + .22 * (i % 2)) : new Col('#fbf4e2'))); }
    add(joined([...outer, ...inner]), cloth({ roughness: .9 }));
    // the beak, and the tufts
    const beak = sphereGeo(1, 20, 16), b = beak.attributes.position; for (let i = 0; i < b.count; i++) { const v = (1 - b.getY(i)) / 2, w = Math.sqrt(Math.max(0, 1 - b.getY(i) ** 2)), a = Math.atan2(b.getX(i), b.getZ(i)), r = w * (1 - .62 * v); b.setXYZ(i, Math.sin(a) * r * .082, .080 - v * .215, Math.cos(a) * r * .082 + .070 * Math.sin(v * 2.2)); } beak.computeVertexNormals(); add(beak.applyMatrix4(at(0, .000, .036)), withRim(gloss('#f7a93b', { roughness: .35 }), .3));
    const tall = LOW_EARS.has(c.opts.ears) ? 1 : .86, tuft = (s) => joined([[0, .44, 1.5], [.055, .34, 1.3], [.100, .25, 1.1], [-.045, .27, 1.15]].map(([x, l, w], i) => tinted(spine(.046 * w, l * tall, .018).rotateZ(-s * (x * 3.2)).translate(s * x, 0, -.010 * i), [color, deep, pale.clone().lerp(color, .4), deep][i])));
    for (const s of [-1, 1]) live(at(s * .30, .400, .020, -s * .62), tuft(s), cloth({ roughness: .9 }), (o, t, f) => { o.quaternion.copy(o.userData.sway.rest); const k = (t * .21 + s * .03) % 1; o.rotateX(.42 - f.back * 4 - .25 * run(c)).rotateZ(s * (k > .94 ? .22 * Math.sin((k - .94) / .06 * TAU) : 0) + f.side * 3); });
    // a moon on the forehead
    const moon = new THREE.Shape(); moon.moveTo(.052, .088); moon.bezierCurveTo(-.045, .118, -.118, .040, -.100, -.038); moon.bezierCurveTo(-.082, -.108, .010, -.128, .070, -.078); moon.bezierCurveTo(.005, -.078, -.040, -.040, -.036, .010); moon.bezierCurveTo(-.032, .050, .010, .080, .052, .088); { const luna = new THREE.ExtrudeGeometry(moon, { depth: .012, bevelSize: .006, bevelThickness: .006, bevelSegments: 2, curveSegments: 14 }); add(joined([luna.clone().applyMatrix4(at(0, .430, .038, .30)), luna.scale(2, 2, 1.3).applyMatrix4(T.back(-.02, .040, .30)), ...[[.20, .13, .040], [.27, -.06, .028], [-.24, .20, .030]].map(([x, y, q]) => star3(q, .012).applyMatrix4(at(Math.PI * R + x, y, .038)))]), glow); }
    c.earHoles([m], deep); c.beacon = { color: '#ffdf95', from: live(at(0, .05, .10), null, null, () => {}), ahead: 1 };
  },

  /** A runner of the wind: wrapped in cloth, with two long ends that fly behind */
  'hero-wind'(c, color, T) {
    const { hood, at, cloth, add, live, lamp, withRim, felt, R, fy } = T, dark = color.clone().multiplyScalar(.66), band = new Col('#ff7b3d'), H = c.shape.H, H1 = H - fy;
    const hole = round(0, .000, .500, .202, { power: 3.1 }), fold = (phi, y) => .5 + .5 * Math.sin((y + .10 * Math.sin(phi * 1 + .6) + .05 * Math.cos(phi * 2)) * 46), near = (phi, y) => { const x = phi * R, d = Math.hypot(x, y), r = hole.R(Math.atan2(y, x)); return smoothstep(d, r, r + .09); };
    const { m, rim, hem } = hood({ holes: [hole], low: (x, phi) => -.36 - .05 * smoothstep(Math.abs(phi), .4, 1.6), off: (phi, y) => .034 + .013 * fold(phi, y) * near(phi, y) * (1 - smoothstep(y, H1 - .16, H1 - .02)), tone: (x, y, phi) => color.clone().lerp(dark, .55 * (1 - fold(phi, y)) * near(phi, y)), mat: cloth({ roughness: .88, bumpScale: .26 }) });
    add(joined([rim(hole, .020, .004, 100), hem(.020)]), felt(dark));
    // the band round the forehead and its knot
    const cloth2 = felt(band, { side: THREE.DoubleSide, bumpScale: .3 }), y0 = T.up(.350), tilt = (phi) => y0 + .035 * Math.cos(phi) - .10 * smoothstep(Math.abs(phi), 1.2, Math.PI);
    add(T.sweep((u, v, out) => { const phi = u * TAU - Math.PI, t = v * TAU, w = .078 + .007 * Math.sin(phi * 9); return c.surface(fy + tilt(phi) + w * Math.sin(t), phi, .046 + .012 * Math.cos(t) + .004 * Math.sin(phi * 14 + 2 * Math.sin(t)), out); }, 120, 12, true), cloth2);
    const back = c.surface(fy + tilt(Math.PI), Math.PI - .35, .075); add(joined([sphereGeo(.062, 20, 14).scale(1.1, .95, .8), sphereGeo(.070, 18, 12).scale(1.25, .62, .42).rotateZ(.7).translate(.085, .055, -.010), sphereGeo(.070, 18, 12).scale(1.25, .62, .42).rotateZ(-.6).translate(-.085, .050, -.010)]).translate(back.x, back.y, back.z), cloth2);
    for (const [i, l, s] of [[0, .92, .5], [1, .74, -.25]]) streamer(c, T, back.clone().add(new V3(0, -.02, -.035)), l, .115, cloth2, { phase: i * 1.7, side: s, point: .35 });
    // the emblem: a gust that rolls up
    const gold = lamp(withRim(new THREE.MeshPhysicalMaterial({ color: '#fff3d6', emissive: '#7dffe4', roughness: .3, clearcoat: .6 }), .3), .9, .05).m, curl = (x0, y1, r, turn, s = 1) => tubeGeo(line(Array.from({ length: 30 }, (_, i) => { const k = i / 29, q = k < .4 ? [lerp(x0, 0, k / .4), y1] : [s * 0 + Math.sin((k - .4) / .6 * turn) * r * (1 - .72 * (k - .4) / .6), y1 + s * (r - Math.cos((k - .4) / .6 * turn) * r * (1 - .72 * (k - .4) / .6)) ]; return [q[0], q[1], 0]; })), 60, .0105, 8);
    const plate = at(0, .385, .062).multiply(new M4().makeScale(1.45, 1.45, 1.3)); add(sphereGeo(1, 34, 14).scale(.108, .078, .016).applyMatrix4(plate), withRim(gloss(new Col('#26314f'), { roughness: .4 }), .3)); add(joined([curl(-.080, .004, .031, 5.2), curl(-.060, -.020, .019, 4.6, -1).translate(.030, 0, 0)]).translate(-.004, -.012, .020).applyMatrix4(plate), gold);
    c.earHoles([m], dark);
  },

  /** A robot's head: the wearer looks out of its window, lights run along the brow, a dish turns on top */
  robot(c, color, T) {
    const { hood, at, add, live, lamp, withRim, R, fy } = T, H = c.shape.H, H1 = H - fy, hole = round(0, -.055, .505, .290, { power: 4.2 }), square = (phi) => .030 * Math.abs(Math.sin(phi * 2)) ** 1.4, off = (phi, y) => .060 + square(phi) * (1 - smoothstep(y, H1 - .30, H1 - .04)) + .020 * (1 - smoothstep(y, H1 - .2, H1));
    const shell = withRim(gloss('#ffffff', { vertexColors: true, roughness: .34, metalness: .10, clearcoat: .6 }), .35), white = new Col('#eef1f7'), grey = new Col('#c3cbda');
    const { m, rim, hem } = hood({ holes: [hole], low: () => -.40, off, tone: (x, y, phi) => (Math.abs(phi) > 1.02 && Math.abs(phi) < 1.09 ? grey : y > T.up(.445) && y < T.up(.465) ? grey : Math.abs(phi) > 1.09 && y < T.up(.445) ? white : y > T.up(.465) ? color : white).clone(), mat: shell, cols: 128, rows: 70 });
    add(joined([rim(hole, .034, .004, 110), hem(.030)]), withRim(gloss(color, { roughness: .36 }), .35)); add(rim(hole, .013, -.014, 110), new THREE.MeshStandardMaterial({ color: '#3a4260', roughness: .7 }));
    // lights over the brow run to and fro
    const lamps = []; add(T.sweep((u, v, out) => { const t = -v * TAU, x = lerp(-.38, .38, u), w = .045 * Math.sqrt(Math.max(0, 1 - Math.abs(u * 2 - 1) ** 14)); return c.surface(fy + T.up(.345) + w * Math.sin(t), x / R, off(x / R, T.up(.345)) + .010 * Math.cos(t), out); }, 50, 12), withRim(gloss('#2b3350', { roughness: .25 }), .3));
    for (let i = 0; i < 7; i++) { const x = (i - 3) * .106, q = lamp(new THREE.MeshStandardMaterial({ color: '#9ff4ff', emissive: '#35d6ff', roughness: .3 }), 1.2, .2); lamps.push(q); add(sphereGeo(.027, 14, 10).scale(1.3, .8, .5).applyMatrix4(at(x, .345, off(x / R, .345) + .011)), q.m, false); }
    live(new M4(), null, null, (o, t) => { const k = (Math.sin(t * lerp(2.4, 7, run(c))) * .5 + .5) * 6; lamps.forEach((q, i) => { const w = bump(i - k, .95); q.day = .10 + 1.3 * w; q.k = .35 + 1.9 * w; }); });
    // ears of a robot, each with a ring
    const steel = new THREE.MeshPhysicalMaterial({ color: '#cfd6e2', metalness: .65, roughness: .28, clearcoat: .4 }), dial = lamp(new THREE.MeshStandardMaterial({ color: '#ffd98a', emissive: '#ffae2e', roughness: .35 }), 1.4, .25).m;
    for (const s of [-1, 1]) { const q = new M4().makeRotationY(s * Math.PI / 2).setPosition(s * (c.radiusAt(fy) + .055), fy - .02, 0); add(joined([new THREE.CylinderGeometry(.120, .135, .050, 36).rotateX(Math.PI / 2).translate(0, 0, .020), torusGeo(.096, .014, 10, 40).translate(0, 0, .048), new THREE.CylinderGeometry(.030, .040, .050, 20).rotateX(Math.PI / 2).translate(0, 0, .060)]).applyMatrix4(q), steel); add(torusGeo(.066, .013, 10, 36).translate(0, 0, .050).applyMatrix4(q), dial, false); add(sphereGeo(.028, 16, 10).translate(0, 0, .090).applyMatrix4(q), withRim(gloss(color), .3)); }
    // behind: a small panel with two vents and a light that breathes
    const panel = T.back(-.02, off(Math.PI, 0) - .012); add(soft(.46, .34, .040, .09).applyMatrix4(panel), withRim(gloss(color, { roughness: .4 }), .3)); add(joined([-1, 1].flatMap((s) => [torusGeo(.052, .013, 10, 30), torusGeo(.026, .010, 8, 24)].map((g) => g.translate(s * .125, -.030, .042)))).applyMatrix4(panel), steel); add(joined([-1, 0, 1].map((i) => sphereGeo(.017, 12, 8).scale(1.3, .8, .5).translate(i * .052, .100, .042))).applyMatrix4(panel), dial, false);
    // the dish on a mast
    const top = H + .060; add(joined([new THREE.CylinderGeometry(.075, .100, .035, 30).translate(0, top + .012, 0), new THREE.CylinderGeometry(.018, .026, .22, 14).translate(0, top + .12, 0)]), steel);
    const dish = T.sweep((u, v, out) => { const a = u * TAU, r = v * .165; return out.set(r * Math.cos(a), r * Math.sin(a), 2.6 * r * r); }, 40, 10, true), g = live(new M4().makeTranslation(0, top + .245, 0), dish.rotateX(-.35), withRim(gloss(color, { side: THREE.DoubleSide, roughness: .35 }), .35), (o, t) => { o.rotation.y = Math.sin(t * .8) * 1.1 + Math.sin(t * .31) * 1.4; });
    g.add(new THREE.Mesh(joined([new THREE.CylinderGeometry(.007, .010, .13, 8).rotateX(Math.PI / 2 - .35).translate(0, .022, .066), sphereGeo(.030, 16, 12).translate(0, -.005, -.012)]), steel), new THREE.Mesh(sphereGeo(.028, 14, 10).translate(0, .048, .135), lamp(new THREE.MeshStandardMaterial({ color: '#ff7a6b', emissive: '#ff3d2e', roughness: .3 }), 1.9, .4).m)); c.beacon ??= { color: '#8fe9ff', from: g };
    c.earHoles([m], white);
  },

  /** A chameleon: its two eyes on top look each its own way, and its colour never stays the same */
  chameleon(c, color, T) {
    const { hood, at, cloth, add, live, lamp, withRim, felt, R, fy } = T, H = c.shape.H, H1 = H - fy, hole = round(0, -.05, .470, .300, { power: 2.7 }), white = new Col('#ffffff');
    const spots = Array.from({ length: 46 }, (_, i) => { const y = lerp(-.42, H1 * .96, (i * .7549) % 1), phi = (i * .5698 % 1) * TAU - Math.PI; return [phi, y, .045 + .040 * ((i * .37) % 1)]; }), skin = cloth({ roughness: .62, sheen: .9 });
    const { m, rim, hem } = hood({ holes: [hole], low: (x, phi) => -.41, off: () => .038, tone: (x, y, phi) => { let k = 0; const r = c.radiusAt(clamp(fy + y, .05, H - .02)); for (const [p, q, s] of spots) { let d = Math.abs(phi - p); if (d > Math.PI) d = TAU - d; k = Math.max(k, 1 - smoothstep(Math.hypot(d * r, y - q), s * .72, s * 1.05)); } return white.clone().multiplyScalar(lerp(.80, 1, smoothstep(y, -.4, .4))).lerp(new Col('#fff3a8'), .75 * k).multiplyScalar(1 + .15 * k); }, mat: skin, cols: 128, rows: 72 });
    const lip = felt('#ffffff', { bumpScale: .2 }); add(joined([rim(hole, .024, .004, 100), hem(.020)]), lip);
    // the crest, one soft tooth after the other from the brow to the neck
    const teeth = felt('#ffffff', { bumpScale: .2 }); for (let i = 0; i < 9; i++) { const a = lerp(.80, 2.95, i / 8), y = H / 2 * (1 + Math.sin(a)), k = Math.sin(Math.PI * (i + 1) / 10), p = c.surface(Math.min(H, y), a <= Math.PI / 2 ? 0 : Math.PI, .025), tilt = Math.PI / 2 - a; live(new M4().makeRotationX(tilt).setPosition(p), spine(.042, .13 + .15 * k, .075), teeth, (o, t, f) => { o.quaternion.copy(o.userData.sway.rest); o.rotateX(-f.back * 2.4 + .05 * Math.sin(t * 1.7 - i * .6)).rotateZ(f.side * 2); }); }
    // a tail rolled up behind
    { const pts = Array.from({ length: 34 }, (_, i) => { const k = i / 33, a = k * TAU * 1.55, d = lerp(.165, .030, k); return [Math.cos(a) * d, Math.sin(a) * d, .030 * k]; }); live(T.back(-.13, .070, .4), taper([[.150, -.26, -.05], [.172, -.12, -.01], ...pts], .056, .018, 70, 12), skin, (o, t, f) => { o.quaternion.copy(o.userData.sway.rest); o.rotateZ(.10 * Math.sin(t * 1.3) + f.side * 5).rotateX(-f.back * 3); }); }
    // the eyes that turn
    const x = LOW_EARS.has(c.opts.ears) ? .30 : .335, y = .420; for (const s of [-1, 1]) { const base = at(s * x, y, .030).multiply(new M4().makeScale(1.5, 1.5, 1.5)), g = live(base, sphereGeo(.125, 30, 22).scale(1, 1, .92), skin, (o, t) => { const n = t * .55 + (s > 0 ? 0 : 3.3), k = Math.floor(n), e = smoothstep(n % 1, 0, .22), way = (q) => [.55 * Math.sin(q * 2.1 + s), .5 * Math.sin(q * 3.7 + 1 + s * 2)], [a0, b0] = way(k - 1), [a1, b1] = way(k), look = o.children[1]; look.rotation.set(-lerp(b0, b1, e) * .8, lerp(a0, a1, e) + s * .10, 0); });
      const look = new THREE.Group(), [ink, lit] = eye(new M4().makeTranslation(0, .002, .124), .052); look.add(new THREE.Mesh(joined([0, 1].map((i) => torusGeo(.090 - i * .020, .015, 10, 36).translate(0, 0, .076 + i * .022))), lip), new THREE.Mesh(sphereGeo(.066, 24, 16).scale(1, 1, .7).translate(0, 0, .096), felt('#fff7d6', { bumpScale: .1 })), new THREE.Mesh(ink, INK()), new THREE.Mesh(lit, GLINT())); g.add(look); }
    // colour wanders: calm while standing, faster on the run; at night it glows a little
    const hsl = {}; color.getHSL(hsl); const q = lamp(skin, .22, 0), st = { h: 0, t: 0 }, set = () => { skin.color.setHSL((hsl.h + st.h) % 1, clamp(hsl.s * 1.05, .35, .85), clamp(hsl.l * 1.12, .45, .66)); skin.emissive.copy(skin.color); lip.color.setHSL((hsl.h + st.h + .08) % 1, clamp(hsl.s, .35, .8), .42); teeth.color.setHSL((hsl.h + st.h + .42) % 1, .80, .64); }; void q; set();
    live(new M4(), null, null, (o, t) => { const dt = clamp(t - st.t, 0, .1); st.t = t; st.h = (st.h + dt * (.018 + .10 * run(c))) % 1; set(); });
    c.earHoles([m], new Col('#ffffff'));
  },

  /** Looking out of a shark's mouth */
  shark(c, color, T) {
    const { hood, at, cloth, add, live, withRim, felt, eyes, R, fy } = T, H = c.shape.H, H1 = H - fy, hole = round(0, -.045, .485, .305, { power: 2.5 }), pale = new Col('#f4f8ff'), snout = (phi, y) => .150 * bump(phi, .52) * bump(y - .400, .175) + .030 * bump(phi, .62) * bump(y + .385, .06), off = (phi, y) => .036 + snout(phi, y);
    const { m, rim, hem } = hood({ holes: [hole], low: () => -.43, off, tone: (x, y, phi) => { const line2 = .16 - .10 * Math.cos(phi) + .03 * Math.sin(phi * 6); return pale.clone().lerp(color, smoothstep(y + .02 * Math.sin(phi * 9), line2 - .05, line2 + .05)).multiplyScalar(.93 + .10 * smoothstep(y, 0, .5)); }, mat: cloth({ roughness: .60, sheen: .6 }), cols: 132, rows: 76 });
    add(rim(hole, .036, .000, 110), withRim(gloss('#f0738a', { roughness: .4, clearcoat: .4 }), .3)); add(hem(.018), felt(pale));
    const teeth = []; for (let i = 0; i < 30; i++) { const a = i / 30 * TAU, up = Math.sin(a), k = up > 0 ? 1 : .72, r = hole.R(a) + .004, x = hole.x + Math.cos(a) * r, y = hole.y + Math.sin(a) * r, big = (up > 0 ? .135 : .095) * (i % 2 ? .82 : 1); if (Math.abs(up) < .16) continue; const g = new THREE.ConeGeometry(.048 * k, big, 12, 3).scale(1, 1, .5).translate(0, big / 2 - .012, 0); teeth.push(g.applyMatrix4(at(x, y, off(x / R, y) + .008, Math.atan2(-Math.sin(a) / .305, -Math.cos(a) / .485) - Math.PI / 2))); } add(joined(teeth), withRim(gloss('#ffffff', { roughness: .22 }), .25));
    eyes([-1, 1].map((s) => at(s * .50, .440, off(.50 / R, .440) - .010)), .098); add(joined([-1, 1].flatMap((s) => [sphereGeo(.018, 12, 8).scale(1, .7, .5).applyMatrix4(at(s * .085, .470, off(0, .470) - .001)), ...[0, 1, 2].map((i) => capsuleGeo(.012, .15 - i * .02, 4, 8).rotateZ(-s * .25).scale(1, 1, .5).applyMatrix4(at(s * (.86 + i * .075), .060, .037)))])), felt(color.clone().multiplyScalar(.45)));
    const fin = (w, h, d, lean) => { const g = sphereGeo(1, 24, 18), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const v = clamp((p.getY(i) + 1) / 2, 0, 1), k = (1 - v) ** .55 * .95 + .05, flat = Math.sqrt(Math.max(0, 1 - p.getY(i) ** 2)) > .001 ? 1 : 0, n = Math.hypot(p.getX(i), p.getZ(i)) || 1; p.setXYZ(i, p.getX(i) / n * d * k * flat, v * h, p.getZ(i) / n * w * k * flat - lean * v * v); } g.computeVertexNormals(); return g; }, coat = felt(color, { bumpScale: .15, roughness: .7 });
    live(new M4().makeRotationX(-.30).setPosition(c.surface(.985 * H, Math.PI, -.01)), fin(.24, .52, .055, .30), coat, (o, t, f) => { o.quaternion.copy(o.userData.sway.rest); o.rotateZ(f.side * 4 + .06 * Math.sin(t * 1.4) + .14 * run(c) * Math.sin(t * 9)); });
    { const lobe = (a, l) => fin(.085, l, .034, .03).rotateX(a).translate(0, 0, -.13); live(T.back(-.20, .0).multiply(new M4().makeRotationY(Math.PI)), joined([lobe(-.75, .34), lobe(Math.PI + .95, .25), sphereGeo(1, 20, 14).scale(.050, .085, .16).translate(0, 0, -.06)]), coat, (o, t, f) => { o.quaternion.copy(o.userData.sway.rest); o.rotateY(.20 * Math.sin(t * 1.8) + .5 * run(c) * Math.sin(t * 11) + f.side * 5); }); }
    for (const s of [-1, 1]) live(at(s * 1.02, -.20, .020, -s * 1.95), fin(.120, .34, .035, .06), coat, (o, t, f) => { o.quaternion.copy(o.userData.sway.rest); o.rotateX(.42 + .12 * Math.sin(t * 1.6) + run(c) * .30 * Math.sin(t * 11 + s)); });
    c.earHoles([m], color.clone().multiplyScalar(.8));
  },

  /** A helmet of shining steel. Its plume streams behind, and the visor drops at every landing and is pushed up again */
  knight(c, color, T) {
    const { hood, at, add, live, withRim, felt, R, fy } = T, H = c.shape.H, H1 = H - fy, hole = round(0, -.045, .470, .285, { power: 3.2 }), steel = (k = '#ffffff') => withRim(new THREE.MeshPhysicalMaterial({ color: k, vertexColors: k === '#ffffff', metalness: .62, roughness: .26, clearcoat: .5, side: THREE.DoubleSide }), .35), gold = new THREE.MeshPhysicalMaterial({ color: '#f0b93f', metalness: .7, roughness: .26, clearcoat: .5 }), a0 = new Col('#dfe5ef'), a1 = new Col('#aab5c8');
    const ridge = (phi) => .020 * bump(Math.min(Math.abs(phi), Math.PI - Math.abs(phi)), .075), off = (phi, y) => .052 + ridge(phi) * smoothstep(y, .20, .34);
    const { m, rim, hem } = hood({ holes: [hole], low: (x, phi) => -.42 + .03 * Math.cos(phi * 2), off, tone: (x, y, phi) => a1.clone().lerp(a0, smoothstep(y, -.35, .35) + .25 * Math.sin(phi * 3)), mat: steel() });
    add(joined([rim(hole, .023, .004, 100), hem(.026)]), gold); add(joined(Array.from({ length: 18 }, (_, i) => { const a = i / 18 * TAU, q = .43, d = hole.R(a) + .062; return Math.sin(a) > .55 ? null : sphereGeo(.013, 12, 8).scale(1, 1, .6).applyMatrix4(at(hole.x + Math.cos(a) * d, hole.y + Math.sin(a) * d, .054)); }).filter(Boolean)), gold);
    // the visor: a bowed plate with slits that turns on two bolts
    const st = { a: 1, v: 0, t: 0, up: 0 }, axis = fy - .02, far = R + .080, plate = T.sweep((u, v, out) => { const s = u * 2 - 1, phi = s * 1.42, y = lerp(-.235, .215, v), r = far + .045 * bump(phi, .55) * (1 - .8 * Math.abs(y + .02) / .23) - .02 * Math.abs(s) ** 3; const k = Math.sqrt(Math.max(.12, 1 - Math.abs(s) ** 6 * .82)); return out.set(r * Math.sin(phi), y * k, r * Math.cos(phi)); }, 80, 24, false, (u, v) => a1.clone().lerp(a0, v)), visor = live(new M4().setPosition(0, axis, 0), plate, steel(), (o, t) => { const dt = clamp(t - st.t, 0, .05); st.t = t; const up = c.drive.up; if (st.up < -.35 && up > -.12) st.hold = .55; st.up = up; st.hold = Math.max(0, (st.hold || 0) - dt); const want = st.hold > .25 ? .30 : 1; st.v += ((want - st.a) * 150 - st.v * 13) * dt; st.a += st.v * dt; o.rotation.x = -.80 * st.a; });
    const slits = []; for (const s of [-1, 1]) for (let i = 0; i < 3; i++) slits.push(capsuleGeo(.011, .16, 4, 10).rotateZ(Math.PI / 2).scale(1, 1, .5).applyMatrix4(new M4().makeRotationY(s * .30).setPosition(s * .30 * (far + .035) * .98, .055 - i * .062, Math.cos(.30) * (far + .035) + .003))); visor.add(new THREE.Mesh(joined(slits), new THREE.MeshStandardMaterial({ color: '#2b3044', roughness: .8 })));
    add(joined([-1, 1].flatMap((s) => { const q = new M4().makeRotationY(s * Math.PI / 2).setPosition(s * (far - .012), axis, 0); return [new THREE.CylinderGeometry(.052, .058, .030, 28).rotateX(Math.PI / 2).applyMatrix4(q), sphereGeo(.026, 16, 10).scale(1, 1, .6).translate(0, 0, .018).applyMatrix4(q)]; })), gold);
    add(star3(.130, .030).applyMatrix4(T.back(-.05, .050)), gold);
    // the plume
    const root = c.surface(.99 * H, Math.PI, .060), red = [color, color.clone().offsetHSL(.02, 0, .08), color.clone().multiplyScalar(.82)]; add(joined([new THREE.CylinderGeometry(.044, .060, .10, 20), torusGeo(.052, .010, 10, 24).rotateX(Math.PI / 2).translate(0, .030, 0)]).translate(root.x, root.y + .010, root.z), gold);
    [[0, .92, 0], [-.05, .80, -.30], [.05, .82, .30], [-.02, .66, -.55], [.03, .64, .55], [0, .54, 0]].forEach(([x, l, s], i) => live(new M4().makeRotationY(s * .5).setPosition(root.x, root.y + .035, root.z), taper([[0, 0, 0], [x * .3, l * .30, -.02], [x, l * .46, -l * .34], [x * 1.6, l * .28, -l * .72], [x * 1.8, -.02, -l * .92]], (.088 - .005 * i), .026, 26, 10), felt(red[i % 3], { bumpScale: .4, roughness: .9 }), (o, t, f) => { o.quaternion.copy(o.userData.sway.rest); o.rotateX(-clamp(f.back * 5, -.5, .5) - .22 * run(c) + .05 * Math.sin(t * 1.5 + i) + run(c) * .09 * Math.sin(t * 11 + i * 1.3)); o.rotateZ(f.side * 4); }));
    c.earHoles([m], a0);
  },
};
