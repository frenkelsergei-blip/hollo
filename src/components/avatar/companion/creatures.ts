// @ts-nocheck — plain JS on the Companion's own rig, like companion.ts
/**
 * The creatures that live in the magnet world. They are Hollo's family: the same body, eyes, mouth, arms and
 * feet, and the same finishes (fur, sewn cloth, plush, clay, vinyl). What makes a fox a fox is in creature-kinds.ts.
 *
 *   const fox = new Critter('c-fox');            // in full, for close up
 *   const far = new Critter('c-fox', { detail: 'tiny' }); // one draw call, for a distance and for phones
 *   scene.add(fox.root); fox.update(dt, { speed: 1.7 });
 *   creatureGeometry('c-fox')                    // still, for a picture or a figure to stand somewhere
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Companion, HOOKS, joinParts, WEAVE_BODY, WEAVE_PART, withRim } from './companion';
import { withFeel } from './finish';
import { setDetail, sphereGeo, steps } from './geo';
import { KINDS } from './creature-kinds';
import { paintPaw } from './paws';
import { clamp, closeSeam, color, lerp, smoothstep, tinted } from './creature-parts';

const listed = ([id, k]) => ({ id, name: k.name, say: k.say, land: k.land, fly: k.fly || 0, sideways: !!k.side, height: k.height });
/** The friends one meets in the world. New ones go at the end. */
export const CREATURE_LIST = Object.entries(KINDS).filter(([, k]) => !k.extra).map(listed);
/** Animals with a part of their own: the dinosaur one rides, the ducks and the sea */
export const ANIMAL_LIST = Object.entries(KINDS).filter(([, k]) => k.extra).map(listed);

/** How fine the body is: rows from the feet up, columns round it. Fur hides the lines of a coarser one. */
const GRID = { smooth: [72, 120], mid: [48, 72], low: [28, 40], tiny: [18, 30] };

/** A Companion whose body is sculpted and painted by its kind */
class Doll extends Companion {
  reach(y, phi) {
    return this.radiusAt(y) + (this.kind.sculpt?.(y, phi, this) || 0);
  }
  normalAt(y, phi, out = new THREE.Vector3()) {
    if (!this.kind.sculpt) return super.normalAt(y, phi, out);
    const e = 0.008, at = (yy, ph) => { const r = this.reach(yy, ph); return new THREE.Vector3(r * Math.sin(ph), yy, r * Math.cos(ph)); };
    return out.crossVectors(at(y, phi + e).sub(at(y, phi - e)), at(y + e, phi).sub(at(y - e, phi))).normalize();
  }
  buildBody() {
    const { H, R, f } = this.shape, [rows, around] = GRID[this.detail === 'mid' && this.kind.look.material !== 'fur' ? 'smooth' : this.detail], points = [];
    for (let i = 0; i <= rows; i++) {
      const s = Math.sin(-Math.PI / 2 + (i / rows) * Math.PI);
      points.push(new THREE.Vector2(Math.max(0.0001, R * f(s, Math.sqrt(1 - s * s))), (H / 2) * (1 + s)));
    }
    const g = new THREE.LatheGeometry(points, around), at = g.attributes.position;
    if (this.kind.sculpt) {
      const p = new THREE.Vector3();
      for (let i = 0; i < at.count; i++) {
        const x = at.getX(i), y = at.getY(i), z = at.getZ(i), r = Math.hypot(x, z);
        if (r < 0.001) continue;
        const k = 1 + this.kind.sculpt(y, Math.atan2(x, z), this) / r;
        at.setXYZ(i, x * k, y, z * k);
        if (this.kind.form) {
          this.kind.form(p.fromBufferAttribute(at, i));
          at.setXYZ(i, p.x, p.y, p.z);
        }
      }
      g.computeVertexNormals();
      this.joinSides(g, rows, around);
    }
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(at.count * 3), 3));
    this.body.geometry.dispose();
    this.body.geometry = g;
  }
  /** The first and the last column of a lathe are the same line: one light for both */
  joinSides(g, rows, around) {
    const n = g.attributes.normal, a = new THREE.Vector3(), b = new THREE.Vector3();
    for (let j = 0; j <= rows; j++) {
      const k = around * (rows + 1) + j;
      a.fromBufferAttribute(n, j).add(b.fromBufferAttribute(n, k)).normalize();
      n.setXYZ(j, a.x, a.y, a.z);
      n.setXYZ(k, a.x, a.y, a.z);
    }
    for (let i = 0; i <= around; i++) {
      n.setXYZ(i * (rows + 1), 0, -1, 0);
      n.setXYZ(i * (rows + 1) + rows, 0, 1, 0);
    }
  }

  /** The finish of the figure with the colours painted on each part */
  get skin() {
    if (this.partMat) return this.partMat;
    const m = this.bareSkin(this.opts.material === 'sewn' ? 0.55 : 1, 0.25);
    m.color.set('#ffffff');
    m.vertexColors = true;
    return (this.partMat = m);
  }
  /** A joint: what is added to it moves with it */
  bone(name, x, y, z) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.name = name;
    (this.bones ||= {})[name] = g;
    this.pivot.add(g);
    return g;
  }
  /** Adds a painted form to a joint. `fur` = how it is furry; false leaves it bare */
  grow(bone, geometry, fur = null) {
    const m = new THREE.Mesh(geometry, this.skin);
    m.castShadow = m.receiveShadow = true;
    (bone || this.acc).add(m);
    if (fur) (this.furParts ||= []).push([m, { tufts: 500, ...fur }]);
    return m;
  }
  buildEars() {
    super.buildEars();
    this.kind.ears?.(this);
  }
  /** An ear on each side; pose() tilts them. at: how high (part of the height) and how far round the head */
  earPair({ h = 0.88, out = 0.7, z = 0, lean = 0.3, hang = false }, geometry, fur) {
    const y = h * this.shape.H;
    for (const side of [-1, 1]) {
      const pv = this.bone(side < 0 ? 'earL' : 'earR', side * this.radiusAt(y) * out, y, z);
      pv.userData.baseZ = pv.rotation.z = -side * lean;
      this.grow(pv, geometry(side), fur);
      this.ears.push({ pv, side, type: hang ? 'lop' : 'own' });
    }
  }
  buildLimbs() {
    super.buildLimbs();
    const { arm, foot, socks, gloves, sleeves } = this.kind, own = this.base.clone().offsetHSL(0, 0.06, -0.045);
    const both = (meshes, paint) => {
      for (const g of new Set(meshes.map((m) => m.geometry))) paintPaw(g, own, paint);
      for (const m of meshes) m.material.color.set('#ffffff');
    };
    // the arms sit on the sides as they really are, where the kind swells them
    if (this.kind.armPhi) for (const { pv, side } of this.arms) this.surface(pv.position.y, side * this.kind.armPhi, -0.04, pv.position);
    else if (this.kind.sculpt) for (const { pv, side } of this.arms) pv.position.x += side * Math.max(0, this.reach(pv.position.y, Math.PI / 2) - this.radiusAt(pv.position.y));
    const arms = this.arms.map((a) => a.pv.children[0]), feet = this.feetGroup.children.filter((m) => m.isMesh);
    if (arm === null) for (const m of arms) m.removeFromParent();
    else if (arm) this.arms.forEach((a) => { const { pv, side } = a; a.hand = null; pv.clear(); this.grow(pv, arm(side, this)); });
    else both(arms, (x, y, z, c) => { if (sleeves) c.copy(color(sleeves)); if (gloves) c.lerp(color(gloves), 1 - smoothstep(y, -0.06, 0)); });
    if (foot === null) this.clearGroup(this.feetGroup);
    else if (foot) for (const m of feet) {
      const side = Math.sign(m.position.x);
      m.geometry = foot(side, this);
      m.material = this.skin;
      m.scale.setScalar(1);
      m.position.y = 0;
      m.userData.bare = true;
    } else if (feet.length) both(feet, (x, y, z, c) => socks && c.copy(color(socks)));
  }
  buildAccessories() {
    super.buildAccessories();
    this.kind.build?.(this);
  }
  buildFur() {
    // feet of another kind (a hoof, a bird's foot) stay bare
    const bare = this.feetGroup.children.filter((m) => m.userData.bare);
    if (!bare.length) return super.buildFur();
    for (const m of bare) m.removeFromParent();
    super.buildFur();
    this.feetGroup.add(...bare);
  }
}

/** One of the creatures, alive. The game moves and turns `root`; everything else moves by itself. */
export class Critter {
  constructor(id, { detail = 'high', fur = detail === 'high' ? 12 : detail === 'low' ? 5 : 0, env = null } = {}) {
    const kind = KINDS[id];
    if (!kind) throw new Error(`no creature called ${id}`);
    this.id = id;
    this.kind = kind;
    this.doll = new Doll({ detail: detail === 'high' ? 'mid' : detail, join: true, fur, kind });
    this.root = new THREE.Group();
    this.root.add(this.doll.root);
    for (const d of this.doll.dots) d.removeFromParent();
    const { head = 0 } = kind;
    this.scale = kind.height / (this.doll.shape.H + 0.05 + head);
    this.doll.root.scale.setScalar(this.scale);
    this.height = kind.height;
    this.seat = kind.seat ? new THREE.Vector3(...kind.seat).multiplyScalar(this.scale) : null;
    this.time = Math.random() * 20;
    this.step = Math.random() * 6;
    this.walk = this.joy = this.blink = this.asleep = this.waving = this.air = 0;
    this.nextBlink = 1 + Math.random() * 3;
    this.gaze = { x: 0, y: 0, t: 0 };
    if (env) this.doll.root.traverse((m) => { if (m.isMesh && m.material.isMeshStandardMaterial) m.material.envMap = env; });
    this.update(0);
    if (detail === 'tiny') this.one = bake(this);
  }

  /** speed: how fast the ground goes by, in the world's units a second. act: 'hop', 'wave' or 'sleep'. */
  update(dt, { speed = 0, happy = 0, talk = 0, act = '', look = 0 } = {}) {
    const { doll: c, kind } = this, { p } = c, near = (k) => 1 - Math.exp(-dt * k);
    const t = (this.time += dt);
    this.walk += (clamp(speed / 1.4, 0, 1) - this.walk) * near(8);
    this.joy += (Math.max(happy, act === 'hop' ? 1 : 0) - this.joy) * near(7);
    this.asleep += ((act === 'sleep' ? 1 : 0) - this.asleep) * near(3);
    this.waving += ((act === 'wave' ? 1 : 0) - this.waving) * near(9);
    const w = this.walk, hops = kind.gait === 'hop', fly = !!kind.fly, swim = !!kind.swim;
    this.step += dt * (speed ? (hops ? 5.2 : 6.5) + Math.min(speed, 9) * 0.75 : 0);
    const s = Math.sin(this.step), up = Math.abs(s);
    // now and then it looks round
    if ((this.gaze.t -= dt) < 0) Object.assign(this.gaze, { t: 1.2 + Math.random() * 3, x: (Math.random() - 0.5) * 1.1 * (1 - w), y: (Math.random() - 0.5) * 0.5 });
    p.gazeX += (this.gaze.x - p.gazeX) * near(6);
    p.gazeY += (this.gaze.y - p.gazeY) * near(6);
    p.yaw += (look + this.gaze.x * 0.22 - p.yaw) * near(3);
    // blinks, sometimes two in a row
    if ((this.nextBlink -= dt) < 0) { this.blink = 1; this.nextBlink = Math.random() < 0.2 ? 0.25 : 2 + Math.random() * 3.5; }
    this.blink = Math.max(0, this.blink - dt * 7);
    p.eyeOpen = Math.min(1 - Math.sin(Math.min(1, this.blink) * Math.PI) * 0.95, 1 - this.asleep);
    p.happy = this.one ? 0 : this.joy > 0.55 ? 1 : 0;
    p.smile = 0.75 + this.joy * 0.3;
    p.mouthOpen = Math.max(this.joy * 0.5, talk * (0.35 + 0.35 * Math.sin(t * 17) * Math.sin(t * 7.3)));
    p.sleep = this.asleep;
    p.browRaise = 0.9 + this.joy * 0.6;
    const joyHop = Math.abs(Math.sin(t * 7)) * this.joy;
    p.hop = (hops ? Math.max(0, s) * 0.34 : up * 0.055) * w * (fly || swim ? 0 : 1) + joyHop * 0.3;
    p.squash = 1 + (hops ? -0.09 * Math.max(0, -s) + 0.05 * Math.max(0, s) : (up - 0.5) * 0.045) * w + (joyHop - 0.4) * 0.07 * this.joy - this.asleep * 0.08;
    p.tilt = (hops || fly || swim ? 0 : s * 0.075 * w) + 0.02 * Math.sin(t * 1.3) + (fly ? 0.05 * Math.sin(t * 2.1) : 0);
    p.lean = 0.07 * w + (fly || swim ? 0.14 * w : 0);
    p.armL = 0.12 + 0.05 * Math.sin(t * 2.1) + 0.25 * w + this.joy * 1.7;
    p.armR = 0.12 + 0.05 * Math.sin(t * 2.1 + 0.5) + 0.25 * w + this.joy * 1.7 + this.waving * (2.2 + 0.4 * Math.sin(t * 11));
    p.earPerk = 0.25 * this.joy + (hops ? -0.5 * s * w : 0.12 * Math.sin(this.step * 2) * w);
    p.earTwitch = Math.max(0, Math.sin(t * 0.9 + 2) - 0.96) * 14 * Math.sin(t * 24);
    c.pose(t);
    if (this.one) for (const e of c.eyes) { e.hl1.scale.setScalar(e.hl1.visible ? 1 : 0.001); e.shape.scale.y = Math.max(0.012, e.shape.scale.y * (e.shape.visible ? 1 : 0.1)); }
    // arms and feet swing against each other
    const swing = hops || fly || swim ? 0 : s * 0.75 * w;
    if (!kind.wings) { c.arms[0].pv.rotation.x = swing; c.arms[1].pv.rotation.x -= swing; }
    c.feetGroup.children.forEach((f, i) => {
      const home = c.feetRest[i], leg = this.step + (i ? Math.PI : 0), out = hops ? Math.max(0, s) * w : 0;
      f.position.copy(home.position);
      f.rotation.copy(home.rotation);
      f.position.z += (hops ? -0.1 * out : Math.cos(leg) * 0.17 * w) - (fly ? 0.12 : 0);
      f.position.y += hops ? 0 : Math.max(0, -Math.sin(leg)) * 0.13 * w;
      f.rotation.x += hops ? 0.5 * out : Math.max(0, -Math.sin(leg)) * 0.45 * w + (fly ? 0.7 + 0.1 * Math.sin(t * 5) : 0);
    });
    const b = c.bones || {};
    if (b.tail) { b.tail.rotation.y = Math.sin(t * (2.2 + this.joy * 9 + w * 3)) * (kind.wag ?? 0.16) * (1 + this.joy + w * 0.4); b.tail.rotation.x = 0.06 * Math.sin(t * 1.7) + 0.1 * p.hop; }
    this.air += dt * (fly ? 1 : this.joy) * (kind.flap ?? 26);
    for (const side of [-1, 1]) {
      const wing = b[side < 0 ? 'wingL' : 'wingR'];
      if (wing) wing.rotation.y = side * ((fly ? 0.25 : 0.1) + Math.sin(this.air + (fly ? 0 : t * 1.5)) * (fly ? 0.55 : 0.08 + this.joy * 0.4));
    }
    kind.move?.(c, { t, w, step: this.step, joy: this.joy, dt, bones: b });
  }

  dispose() {
    this.root.removeFromParent();
    if (this.one) { this.one.geometry.dispose(); this.one.skeleton.dispose(); return; }
    this.root.traverse((m) => { if (m.isMesh) { m.geometry.dispose(); m.material.dispose(); m.isInstancedMesh && m.dispose(); } });
  }
}

const LOOK = new Map();
/** One material for every small creature of a finish, so they cost little */
function sharedSkin(from, finish) {
  if (LOOK.has(finish)) return LOOK.get(finish);
  const m = withRim(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: finish === 'vinyl' ? 0.35 : 0.8, side: THREE.FrontSide }), finish === 'sewn' ? 0.55 : 0.9, 0.2);
  if (finish === 'sewn') withFeel(Object.assign(m, { bumpMap: from.bumpMap, bumpScale: 0.1 }), 'weave');
  m.userData.figure = true;
  // the eyes stay deep and dark: no light of the edge or the sky on them
  const before = m.onBeforeCompile;
  m.onBeforeCompile = (shader) => {
    before(shader);
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight *= mix(0.22, 1.0, smoothstep(0.0, 0.05, max(max(diffuseColor.r, diffuseColor.g), diffuseColor.b)));\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => `creature-${finish}`;
  LOOK.set(finish, m);
  return m;
}

/** The colour of a material from afar: a printed cloth is the mean of its print */
function toneOf(material, own) {
  const image = material.map?.image;
  if (!image || material.map === own.map || !image.getContext) return material.color;
  const [r, g, b] = mean(image);
  return new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace).multiply(material.color);
}
function mean(image) {
  const c = Object.assign(document.createElement('canvas'), { width: 8, height: 8 }), x = c.getContext('2d', { willReadFrequently: true }), sum = [0, 0, 0];
  x.drawImage(image, 0, 0, 8, 8);
  const { data } = x.getImageData(0, 0, 8, 8);
  for (let i = 0; i < data.length; i++) if (i % 4 < 3) sum[i % 4] += data[i] / 64;
  return sum;
}
/** Thin cloth that shows from both sides, for a material that draws only one */
function twoSided(g) {
  const back = g.clone(), n = back.attributes.normal, index = back.index.array;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1], index[i]];
  return mergeGeometries([g, back]);
}

/** Everything the figure shows, as pieces with their colour in the points, each with the joint it hangs on */
function pieces(critter) {
  const { doll: c } = critter, list = [];
  c.root.updateMatrixWorld(true);
  const shown = (m) => { for (let n = m; n && n !== c.root; n = n.parent) if (!n.visible && !c.eyes.some((e) => e.shape === n)) return false; return true; };
  const skip = new Set(c.eyes.flatMap((e) => [e.closed, e.happy, e.hl2, e.irisPivot.children[0]]));
  const cheeks = new Set(c.cheeks.map((k) => k.mesh));
  c.root.traverse((m) => {
    if (!m.isMesh || m.userData.styleSkip || skip.has(m) || !shown(m)) return;
    const glint = c.eyes.find((e) => e.hl1 === m), source = glint ? new THREE.CircleGeometry(0.03, 7) : m.geometry, n = source.attributes.position.count;
    if (!n) return;
    const g = new THREE.BufferGeometry();
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]]) {
      const a = source.getAttribute(name);
      g.setAttribute(name, a ? new THREE.BufferAttribute(Float32Array.from(a.array), size) : new THREE.BufferAttribute(new Float32Array(n * size), size));
    }
    // the weave repeats more often on the body than on the parts
    if (m === c.body && c.opts.material === 'sewn') for (let i = 0, uv = g.attributes.uv; i < n; i++) uv.setXY(i, uv.getX(i) * WEAVE_BODY[0] / WEAVE_PART[0], uv.getY(i) * WEAVE_BODY[1] / WEAVE_PART[1]);
    g.setIndex(source.index ? [...source.index.array] : Array.from({ length: n }, (_, i) => i));
    const own = m.material.vertexColors && source.getAttribute('color'), tone = glint ? color('#ffffff') : toneOf(m.material, c.limbMat), out = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) out.set(own ? [own.getX(i) * tone.r, own.getY(i) * tone.g, own.getZ(i) * tone.b] : [tone.r, tone.g, tone.b], i * 3);
    if (cheeks.has(m)) {
      // the blush melts into the colour of the body round it
      const skin = c.body.geometry.attributes, at = source.attributes.position, p = new THREE.Vector3(), q = new THREE.Vector3(), pink = color('#ff7d8e');
      for (let i = 0; i < n; i++) {
        p.fromBufferAttribute(at, i);
        const sum = [0, 0, 0];
        let all = 0;
        for (let j = 0; j < skin.position.count; j++) {
          const near = 1 / (1e-6 + q.fromBufferAttribute(skin.position, j).distanceToSquared(p) ** 3);
          all += near;
          sum[0] += near * skin.color.getX(j);
          sum[1] += near * skin.color.getY(j);
          sum[2] += near * skin.color.getZ(j);
        }
        const f = i ? 0 : 0.55;
        out.set([lerp(sum[0] / all, pink.r, f), lerp(sum[1] / all, pink.g, f), lerp(sum[2] / all, pink.b, f)], i * 3);
      }
    }
    g.setAttribute('color', new THREE.BufferAttribute(out, 3));
    const joint = m === c.body ? c.pivot : m.parent === c.feetGroup || glint ? m : m.parent;
    if (joint !== m) { m.updateMatrix(); g.applyMatrix4(m.matrix); }
    list.push({ g: m.material.side === THREE.DoubleSide && m.material.map ? twoSided(g) : g, joint });
  });
  return list;
}

/** The whole creature as one mesh on its own joints: one draw call */
function bake(critter) {
  const { doll: c } = critter, list = pieces(critter), joints = [...new Set(list.map((p) => p.joint))];
  for (const { g, joint } of list) {
    const n = g.attributes.position.count, index = new Uint16Array(n * 4), weight = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { index[i * 4] = joints.indexOf(joint); weight[i * 4] = 1; }
    g.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
  }
  const finish = c.opts.material, one = new THREE.SkinnedMesh(mergeGeometries(list.map((p) => p.g)), sharedSkin(c.limbMat, finish));
  for (const { g } of list) g.dispose();
  // every joint keeps its place in the figure and gives up what it showed
  const old = [];
  c.root.traverse((m) => m.isMesh && old.push(m));
  for (const m of old) {
    if (joints.includes(m)) {
      const g = new THREE.Group(), eye = c.eyes.find((e) => e.hl1 === m);
      g.position.copy(m.position);
      g.rotation.copy(m.rotation);
      g.scale.copy(m.scale);
      joints[joints.indexOf(m)] = g;
      m.parent.children[m.parent.children.indexOf(m)] = g;
      g.parent = m.parent;
      m.parent = null;
      if (eye) eye.hl1 = g;
    } else m.removeFromParent();
    m.geometry.dispose();
  }
  c.cheeks = [];
  c.writePatch = () => {};
  one.bind(new THREE.Skeleton(joints, joints.map(() => new THREE.Matrix4())), new THREE.Matrix4());
  one.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, critter.height * 0.55, 0), critter.height * 1.1);
  one.boundingBox = new THREE.Box3(new THREE.Vector3(-1, 0, -1).multiplyScalar(critter.height), new THREE.Vector3(1, 1.4, 1).multiplyScalar(critter.height));
  one.castShadow = one.receiveShadow = true;
  critter.root.add(one);
  return one;
}

/** A creature standing still, as one geometry with colours (linear, in `aCol`), feet at y = 0. For pictures and figures. */
export function creatureGeometry(id, detail = 'low') {
  const critter = new Critter(id, { detail, fur: 0 });
  critter.time = 0;
  Object.assign(critter.gaze, { x: 0, y: 0, t: 9 });
  Object.assign(critter.doll.p, { yaw: 0, gazeX: 0, gazeY: 0 });
  critter.blink = 0;
  critter.nextBlink = 9;
  critter.update(0);
  const home = new THREE.Matrix4();
  const parts = pieces(critter).map(({ g, joint }) => g.applyMatrix4(home.multiplyMatrices(critter.root.matrixWorld, joint.matrixWorld)));
  const whole = mergeGeometries(parts).toNonIndexed();
  for (const g of parts) g.dispose();
  whole.deleteAttribute('uv');
  whole.setAttribute('aCol', whole.attributes.color);
  whole.deleteAttribute('color');
  whole.setAttribute('aTint', new THREE.BufferAttribute(new Float32Array(whole.attributes.position.count), 1));
  critter.dispose();
  return whole;
}
