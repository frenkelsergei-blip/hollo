// @ts-nocheck: plain JS like the rest of the wardrobe's builders
/**
 * Gloves, one pair per row of GLOVES in extras.ts. A glove is the hand's own form, a little thicker (gloveGeo in paws.ts), with a cuff
 * and something on the back of the hand. In the hand's frame y = -0.2 is at the finger tips, +z the thumb, and `side` * x the back of it.
 */
import * as THREE from 'three';
import { onRed } from './backpack';
import { GLOVES } from './extras';
import { gloveGeo } from './paws';
import { sphereGeo, torusGeo, tubeGeo } from './geo';
import { fluffRoll, heartShape, joined, pillow, tinted } from './trims';
import { blossom, picture, spine } from './outfits';
import { gloss, soft } from './costumes';
import { star3 } from './shoes';

const TAU = Math.PI * 2, V3 = THREE.Vector3, M4 = THREE.Matrix4, { clamp, lerp, smoothstep } = THREE.MathUtils, WRIST = -.050;
const col = (k) => new THREE.Color(k);

export function buildGloves(c, kit, id, side, hand) {
  const { sweep, withRim, textileMap } = kit, row = GLOVES.find((q) => q.id === id), glove = new THREE.Group(), still = new THREE.Group();
  glove.userData.glove = true; glove.add(still); hand.add(glove);
  { const g = hand.geometry, y = g.attributes.position, bare = (g.userData.bare = Float32Array.from(g.userData.bare)); for (let i = 0; i < bare.length; i++) if (y.getY(i) < WRIST + .035) bare[i] = 1; } // no fur under a glove
  const color = col(/^#[0-9a-f]{6}$/i.test(c.opts.glovesColor || '') ? c.opts.glovesColor : id === 'mittens' && onRed(c.base) ? '#3f86c9' : row.color), dark = (k) => color.clone().multiplyScalar(k), pale = (k, to = '#fff6e8') => color.clone().lerp(col(to), k);
  const add = (geo, mat, shadow = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = shadow; m.userData.noShadow = !shadow; m.receiveShadow = true; still.add(m); return m; };
  const live = (m, geo, mat, move, shadow = false) => { const g = new THREE.Group(), mesh = new THREE.Mesh(geo, mat); m.decompose(g.position, g.quaternion, g.scale); mesh.castShadow = shadow; mesh.userData.noShadow = !shadow; g.add(mesh); glove.add(g); const rest = g.quaternion.clone(), pos = g.position.clone(); c.quick.push((t, f) => move(g, t, f, rest, pos)); return g; };
  const cloth = (more = {}) => withRim(c.clothMaterial(null, '#ffffff', { vertexColors: true, roughness: .92, bumpScale: .3, ...more }), .5), felt = (k, more = {}) => withRim(c.clothMaterial(null, k, { roughness: .95, bumpScale: .3, ...more }), .5), lamp = (mat, k = 1, day = .1) => { const q = { m: mat, k, day }; c.glows.push(q); return q; };
  let skin; const body = (mat, tint, { look, ...o } = {}) => { const g = gloveGeo(side, { cuff: WRIST, grow: .018, tint, look: { mesh: 1.7, ...look }, ...o }); skin = g; return add(g, mat); };
  /** On the glove at height y and depth z: on its back, or with s = -1 on the palm. Its z looks away from the hand, y towards the arm */
  const at = (y, z, off = 0, s = 1) => { const p = skin.attributes.position, n = skin.attributes.normal; let best = 9, k = 0; for (let i = 0; i < p.count; i++) if (s * side * n.getX(i) > .3) { const d = (p.getY(i) - y) ** 2 + (p.getZ(i) - z) ** 2; if (d < best) { best = d; k = i; } } const out = new V3().fromBufferAttribute(n, k), up = new V3(0, 1, 0).addScaledVector(out, -out.y).normalize(); return new M4().makeBasis(up.clone().cross(out), up, out).setPosition(new V3(p.getX(k), y, z).addScaledVector(out, off)); };
  /** Something round the wrist: r thick, off from the arm, at height y */
  const cuffAt = (y, r, off, tall = 1, wave = null) => (a, q, out) => { const w = wave ? wave(a) : 1, R = .066 + off + r * Math.cos(q) * w; return out.set(R * Math.cos(a), y + r * tall * Math.sin(q), R / .84 * Math.sin(a)); };
  const cuff = (y, r, off, mat, tall, wave, n = 48) => add(sweep((u, v, out) => cuffAt(y, r, off, tall, wave)(u * TAU, v * TAU, out), n, 12, true), mat);
  GLOVE[id]({ c, side, color, dark, pale, add, live, cloth, felt, lamp, body, at, cuff, cuffAt, sweep, withRim, textileMap, glove });
}

/** The tips of the three fingers and the thumb: where, and which way they point */
const TIPS = (side) => [...[-1, 0, 1].map((i) => [new V3(side * .003, -.196 - (i ? 0 : .010), .002 + i * .047), new V3(side * .10, -1, i * .18)]), [new V3(side * .013, -.110, .142), new V3(side * .05, -.45, 1)]];
const aim = (p, d) => new M4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), d.clone().normalize())).setPosition(p);

const GLOVE = {
  /** Thick wool: a pale band, a heart on the back and a ribbed cuff */
  mittens({ color, pale, add, cloth, felt, body, at, cuff, textileMap }) {
    const wool = { bumpMap: textileMap('sweater-knit'), bumpScale: .42, sheen: .5 }, light = pale(.82);
    body(cloth(wool), (x, y, z, k) => { const near = (h, w) => 1 - smoothstep(Math.abs(y - h), w - .0035, w + .0035); k.copy(color).lerp(light, Math.max(near(-.172, .0065), near(-.080, .0065))); }, { look: { knit: true }, grow: .022, weave: [1.6, 1.1] });
    cuff(-.042, .0215, .012, felt(light, wool), 1.25, (a) => 1 + .10 * Math.cos(a * 18), 110);
    add(pillow(heartShape(.034), .014, 40).applyMatrix4(at(-.128, .004, -.001)), felt(light));
  },
  /** Gloves for the flower bed: dipped finger tips, a scalloped cuff like leaves, a daisy and a ladybug that walks round it */
  garden({ color, dark, pale, add, live, cloth, felt, body, at, sweep, withRim, side, textileMap }) {
    const tip = dark(.52), leaf = col('#5f9a48');
    body(cloth({ bumpMap: textileMap('twill'), bumpScale: .35 }), (x, y, z, k) => { k.copy(color).lerp(pale(.35, '#f7edc4'), smoothstep(-x, .014, .026)).lerp(tip, Math.max(smoothstep(-y, .158, .166), smoothstep(z, .096, .104))); });
    add(sweep((u, v, out) => { const a = u * TAU, w = .5 + .5 * Math.cos(a * 8), h = v * (.055 + .022 * w), R = .078 + .030 * v ** 1.4 + .004 * w; return out.set(R * Math.cos(a), -.062 + h, R / .86 * Math.sin(a)); }, 96, 10, true), felt(pale(.55, '#eaf5c8'), { side: THREE.DoubleSide }));
    add(sweep((u, v, out) => { const a = u * TAU, q = v * TAU, R = .080 + .010 * Math.cos(q); return out.set(R * Math.cos(a), -.060 + .010 * Math.sin(q), R / .85 * Math.sin(a)); }, 44, 10, true), felt(leaf));
    const m = at(-.118, .002, .004); add(blossom(.036, '#ffffff', '#ffc53d', 7).applyMatrix4(m), withRim(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .6 }), .3));
    add(joined([-1, 1].map((s) => sphereGeo(1, 14, 8).scale(.013, .030, .005).translate(0, .042, -.004).rotateZ(s * 1.9).applyMatrix4(m))), felt(leaf));
    const bug = joined([tinted(sphereGeo(.0135, 14, 10).scale(1, 1.1, .75), '#e5383f'), tinted(sphereGeo(.0085, 12, 8).translate(0, .014, 0), '#2b2430'), ...[[-.006, .003], [.006, .003], [-.005, -.007], [.005, -.007]].map(([a, b]) => tinted(sphereGeo(.0032, 8, 6).translate(a, b, .0088), '#2b2430'))]);
    const hold = live(m, bug, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .3, clearcoat: .7 }), (o, t) => { const a = t * .55 + side; o.children[0].position.set(.052 * Math.cos(a) * .8, .050 * Math.sin(a), .004 - .010 * Math.abs(Math.cos(a))); o.children[0].rotation.z = a; });
    hold.renderOrder = 0;
  },
  /** Soft paws of a kitten, with pink pads on the palm and a deep fluffy cuff */
  kitten({ c, color, pale, add, cloth, felt, body, cuffAt, sweep, withRim, at }) {
    const ginger = col('#f0a35e'); body(cloth({ sheen: .8, bumpScale: .45 }), (x, y, z, k) => { const s = Math.sin((y + .02) * 150 + 6 * z); k.copy(color); if (x > -.02 && y > -.135) k.lerp(ginger, .85 * smoothstep(s, .15, .55)); }, { grow: .023, look: { pads: col('#ff8fa5') } });
    const at2 = cuffAt(-.040, .030, .014); add(fluffRoll((a, q, out) => at2(a, q, out), sweep((u, v, out) => at2(u * TAU, -v * TAU, out), 40, 12, true), 300, .024, .012), withRim(c.clothMaterial(null, pale(.4), { vertexColors: true, roughness: 1, bumpScale: .12, sheen: .55 }), .4));
  },
  /** Purple scales, golden claws and a row of spikes to the wrist */
  'dragon-claws'({ color, dark, add, cloth, felt, body, at, cuff, side, withRim }) {
    const deep = dark(.72), belly = col('#ffd98a'); body(cloth({ bumpScale: .3 }), (x, y, z, k) => { const row = Math.floor(y / .024), sc = Math.abs(((z / .034 + (row & 1) * .5) % 1 + 1) % 1 - .5) * 2, v = (y / .024 - row); k.copy(x < -.028 ? belly : sc ** 2 + (1 - v) ** 2 > 1.15 ? deep : color); }, { grow: .020 });
    const gold = withRim(gloss('#f5b93a', { roughness: .3 }), .3); add(joined(TIPS(side).map(([p, d]) => spine(.030, .052, .028).applyMatrix4(aim(p.addScaledVector(d.clone().normalize(), -.012), d)))), gold);
    add(joined([[-.062, .034], [-.094, .040], [-.126, .034]].map(([y, h]) => spine(.034, h, .013).rotateX(Math.PI / 2 - .5).applyMatrix4(at(y, 0, -.002)))), felt('#ff9a4a'));
    cuff(-.046, .013, .016, gold); cuff(-.028, .011, .010, felt(deep));
  },
  /** Part of a space suit: a locking ring, grips on the palm, and a small screen with a planet that shines */
  'space-gloves'({ color, add, body, at, cuff, lamp, withRim, side, live }) {
    const white = withRim(gloss('#ffffff', { roughness: .42, clearcoat: .4, vertexColors: true }), .4), grey = gloss('#8b95ab', { roughness: .55, clearcoat: .2 }), orange = gloss('#ff8a3d', { roughness: .45, clearcoat: .3 }), dusk = col('#8b95ab');
    body(white, (x, y, z, k) => k.copy(color).lerp(dusk, Math.max(smoothstep(-y, .168, .175), smoothstep(z, .104, .111), smoothstep(-x, .030, .038))), { grow: .022 });
    cuff(-.030, .020, .012, white.clone(), 1); cuff(-.054, .013, .020, orange); cuff(-.072, .008, .021, grey);
    const map = picture(128, 128, (x) => { x.fillStyle = '#122a4a'; x.fillRect(0, 0, 128, 128); x.fillStyle = '#ffd86b'; x.beginPath(); x.arc(64, 66, 27, 0, TAU); x.fill(); x.strokeStyle = '#7ff0ff'; x.lineWidth = 8; x.beginPath(); x.ellipse(64, 66, 48, 14, -.35, 0, TAU); x.stroke(); x.fillStyle = '#ffd86b'; x.beginPath(); x.arc(64, 66, 27, Math.PI * .9, Math.PI * 1.9); x.fill(); x.fillStyle = '#fff'; for (const [a, b] of [[22, 26], [104, 30], [98, 106], [28, 104]]) x.fillRect(a, b, 6, 6); }), m = at(-.122, 0, -.002);
    add(soft(.072, .066, .013, .014).applyMatrix4(m), orange); const glass = new THREE.MeshStandardMaterial({ map, emissive: '#ffffff', emissiveMap: map, roughness: .25 }); lamp(glass, 1.0, .25); add(new THREE.PlaneGeometry(.052, .048).translate(0, 0, .0135).applyMatrix4(m), glass, false);
    add(joined([-.018, 0, .018].map((z) => soft(.013, .030, .008, .005).applyMatrix4(at(-.110, z * 1.4, 0, -1)))), grey);
  },
  /** A horseshoe magnet on the back of the hand, and tiles that circle the wrist, faster when one runs */
  'magnet-gloves'({ c, color, dark, add, live, body, at, cuff, lamp, withRim, side, cloth, felt }) {
    const steel = new THREE.MeshPhysicalMaterial({ color: '#d5dbe6', metalness: .75, roughness: .28, clearcoat: .4 }), silver = col('#dfe4ee'); body(cloth({ roughness: .6, clearcoat: .3, bumpScale: .15 }), (x, y, z, k) => k.copy(color).lerp(dark(.6), smoothstep(-x, .026, .034)).lerp(silver, Math.max(smoothstep(-y, .164, .172), smoothstep(z, .100, .108))), { grow: .021 });
    cuff(-.044, .017, .014, felt(dark(.6)), 1.2);
    const m = at(-.122, 0, .008), bend = new THREE.CatmullRomCurve3([[-.027, -.032], [-.028, -.004], [-.020, .018], [0, .027], [.020, .018], [.028, -.004], [.027, -.032]].map(([x, y]) => new V3(x, y, 0))); add(tubeGeo(bend, 34, .0105, 10).applyMatrix4(m), withRim(gloss('#e5483f', { roughness: .28 }), .3)); add(joined([-1, 1].map((s) => new THREE.CylinderGeometry(.0112, .0112, .016, 14).translate(s * .027, -.038, 0).applyMatrix4(m))), steel);
    const arc = new THREE.MeshStandardMaterial({ color: '#9fe6ff', emissive: '#4fc8ff', roughness: .3 }); lamp(arc, 1.6, .5); live(m.clone().multiply(new M4().makeTranslation(0, -.050, 0)), tubeGeo(new THREE.CatmullRomCurve3([[-.026, 0], [-.012, -.007], [0, .004], [.012, -.007], [.026, 0]].map(([x, y]) => new V3(x, y, 0))), 16, .0024, 6), arc, (o, t) => { o.scale.y = Math.sin(t * 29 + side) * 1.5; o.visible = Math.sin(t * 2.1 + side * 2) > -.3; });
    const st = { a: 0, t: 0 }; c.quick.push((t) => { const dt = t - st.t; st.t = t; if (dt > 0 && dt < .2) st.a += dt * (1.1 + 3.2 * clamp(c.drive.ahead / 2.4, 0, 1)); });
    ['#ffcf3f', '#58c46b', '#ff7fae', '#ff8a3d'].forEach((hue, i) => live(new M4(), i % 2 ? new THREE.CylinderGeometry(.024, .024, .011, 3).rotateX(Math.PI / 2) : soft(.036, .036, .011, .008).translate(0, 0, -.0055), withRim(gloss(hue, { roughness: .22 }), .5), (o, t) => { const a = st.a + i / 4 * TAU; o.position.set(.128 * Math.cos(a), -.030 + .010 * Math.sin(t * 2 + i * 1.6), .146 * Math.sin(a)); o.rotation.set(0, Math.PI / 2 - a, a * 1.4, 'YXZ'); }));
  },
  /** The night sky: a moon on the back of the hand, stars in the cloth that shine, and more that rise from the fingers */
  'star-gloves'({ color, pale, add, live, body, at, cuff, lamp, withRim, side, sweep }) {
    const deep = withRim(new THREE.MeshPhysicalMaterial({ color: '#ffffff', vertexColors: true, roughness: .55, sheen: .8, sheenColor: '#8f9bff', clearcoat: .15 }), .7), dusk = pale(.45, '#8a5fd0'), gold = new THREE.MeshPhysicalMaterial({ color: '#f0b93c', metalness: .6, roughness: .28, clearcoat: .5 });
    body(deep, (x, y, z, k) => k.copy(color).lerp(dusk, smoothstep(-y, .09, .21)), { grow: .020 }); cuff(-.046, .011, .016, gold); cuff(-.026, .013, .010, withRim(gloss(dusk, { roughness: .5 }), .4));
    const light = new THREE.MeshStandardMaterial({ color: '#ffe79a', emissive: '#ffc83d', roughness: .35 }); lamp(light, 1.5, .22);
    const moon = new THREE.Shape(); moon.absarc(0, 0, .034, Math.PI * .28, Math.PI * 1.72, false); moon.absarc(.0145, 0, .0275, Math.PI * 1.62, Math.PI * .38, true); add(new THREE.ExtrudeGeometry(moon, { depth: .006, bevelSize: .003, bevelThickness: .003, bevelSegments: 2, curveSegments: 20 }).rotateZ(side * .3).applyMatrix4(at(-.120, 0, .001)), light, false);
    add(joined([[-.150, .046, .010], [-.090, .046, .012], [-.092, -.050, .010], [-.158, -.040, .008], [-.172, .004, .007]].map(([y, z, r]) => star3(r, .003).applyMatrix4(at(y, z, .001)))), light, false);
    for (let i = 0; i < 4; i++) live(new M4(), star3(.013, .004), light, (o, t, f) => { const n = t * .45 + i / 4 + (side > 0 ? .13 : 0), k = n % 1, a = Math.floor(n) * 2.4 + i * 1.7; o.position.set(side * (.02 + .09 * k) + .02 * Math.sin(a + k * 5), -.215 + .17 * k, .05 * Math.sin(a) - .06 * k); o.rotation.set(0, k * 5 + a, 0); o.scale.setScalar(Math.sin(Math.PI * k) * 1.1 + .001); });
  },
};
