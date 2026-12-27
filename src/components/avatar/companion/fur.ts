// Home: hollo-engine, characters/fur.ts. Change it there; the app and the games bring it over.
// (c) 2026 The Hollo authors. All rights reserved: see LICENSE-CHARACTERS.md in Hollo.
/**
 * Real plush fur for the 'fur' finish, made of two things that need each other:
 *  - shells: thin layers of strands that grow from the skin. They make the soft pelt you look down on.
 *  - tufts: little locks that turn to the camera and show only where the surface turns away from it. Without them
 *    the outline of shells is a smooth line and the figure looks sprayed, not furry.
 * The fur is combed outwards from the face, is short round the eyes and the mouth, wherever they look, and is
 * pressed flat under whatever the character wears, so clothes and glasses keep their place.
 */
import * as THREE from 'three';

type Shader = THREE.WebGLProgramParametersWithUniforms;

/** Tileable field of strands: R = how near the middle of a strand, G = a number of its own for every strand. */
let strands: THREE.Data3DTexture | undefined;
export function strandField(): THREE.Data3DTexture {
  if (strands) return strands;
  const N = 60, C = 12, step = C / N;
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const points = Float32Array.from({ length: C ** 3 * 4 }, rnd);
  const data = new Uint8Array(N ** 3 * 2);
  for (let z = 0, i = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, i += 2) {
    const px = (x + 0.5) * step, py = (y + 0.5) * step, pz = (z + 0.5) * step;
    const cx = Math.floor(px), cy = Math.floor(py), cz = Math.floor(pz);
    let best = 9, id = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      const k = (((cz + c + C) % C) * C * C + ((cy + b + C) % C) * C + ((cx + a + C) % C)) * 4;
      const dx = cx + a + points[k] - px, dy = cy + b + points[k + 1] - py, dz = cz + c + points[k + 2] - pz;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < best) { best = d; id = points[k + 3]; }
    }
    data[i] = Math.max(0, 1 - Math.sqrt(best)) * 255;
    data[i + 1] = id * 255;
  }
  strands = new THREE.Data3DTexture(data, N, N, N);
  strands.format = THREE.RGFormat;
  strands.wrapS = strands.wrapT = strands.wrapR = THREE.RepeatWrapping;
  strands.minFilter = THREE.LinearMipmapLinearFilter;
  strands.magFilter = THREE.LinearFilter;
  strands.generateMipmaps = true;
  strands.needsUpdate = true;
  return strands;
}

/** Where the face is now, in the body's own space: centre and half width of each eye and of the mouth; the cheeks blush through the fur. */
export interface FurFace {
  eyes: { value: THREE.Vector4[] };
  /** How flat the bare patch round the eyes is: 0.72 for open eyes, more when they are only a line */
  eyeFlat: { value: number };
  mouth: { value: THREE.Vector4 };
  /** Half the height of the mouth, for when it opens */
  mouthTall: { value: number };
  cheeks: { value: THREE.Vector4[] };
  /** The point the fur is combed away from */
  nose: { value: THREE.Vector3 };
}
export const furFace = (): FurFace => ({
  eyes: { value: [new THREE.Vector4(0, -9, 0, 0.1), new THREE.Vector4(0, -9, 0, 0.1)] },
  eyeFlat: { value: 0.72 },
  mouth: { value: new THREE.Vector4(0, -9, 0, 0.1) },
  mouthTall: { value: 0.03 },
  cheeks: { value: [new THREE.Vector4(0, -9, 0, 0), new THREE.Vector4(0, -9, 0, 0)] },
  nose: { value: new THREE.Vector3(0, 1, 1) },
});

/** Where the character is covered: a coarse grid round it, marked by everything worn. */
export class Covered {
  private static readonly CELL = 0.04;
  private static readonly N = 96;
  private grid = new Uint8Array(Covered.N ** 3);
  private at(x: number, y: number, z: number): number {
    const { CELL, N } = Covered;
    const i = Math.floor(x / CELL + N / 2), j = Math.floor(y / CELL + 6), k = Math.floor(z / CELL + N / 2);
    return i < 1 || j < 1 || k < 1 || i > N - 2 || j > N - 2 || k > N - 2 ? -1 : (i * N + j) * N + k;
  }
  /** Marks a mesh; `toBody` takes its points into the body's space */
  add(mesh: THREE.Mesh, toBody: THREE.Matrix4): void {
    const position = mesh.geometry.getAttribute('position'), index = mesh.geometry.index;
    if (!position) return;
    const p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], q = new THREE.Vector3();
    const count = index ? index.count : position.count;
    for (let t = 0; t + 2 < count; t += 3) {
      for (let v = 0; v < 3; v++) p[v].fromBufferAttribute(position, index ? index.getX(t + v) : t + v).applyMatrix4(toBody);
      const steps = Math.min(24, Math.ceil(Math.max(p[0].distanceTo(p[1]), p[1].distanceTo(p[2]), p[2].distanceTo(p[0])) / Covered.CELL));
      for (let a = 0; a <= steps; a++) for (let b = 0; b <= steps - a; b++) {
        q.copy(p[0]).multiplyScalar((steps - a - b) / (steps || 1)).addScaledVector(p[1], a / (steps || 1)).addScaledVector(p[2], b / (steps || 1));
        const cell = this.at(q.x, q.y, q.z);
        if (cell >= 0) this.grid[cell] = 3;
      }
    }
  }
  /** Lets the marks spread by two cells, weaker each time, so the fur rises gently next to the clothes */
  spread(): this {
    const { N } = Covered;
    for (const level of [3, 2]) {
      const from: number[] = [];
      for (let i = 0; i < this.grid.length; i++) if (this.grid[i] === level) from.push(i);
      for (const i of from) for (const step of [1, N, N * N]) for (const j of [i - step, i + step]) if (this.grid[j] < level) this.grid[j] = level - 1;
    }
    return this;
  }
  /** How long the fur may be here: 1 in the open, almost nothing under clothes */
  free(p: THREE.Vector3, n: THREE.Vector3): number {
    let most = 0;
    for (const h of [0, 0.035, 0.07]) {
      const cell = this.at(p.x + n.x * h, p.y + n.y * h, p.z + n.z * h);
      if (cell >= 0) most = Math.max(most, this.grid[cell]);
    }
    return [1, 0.6, 0.25, 0.08][most];
  }
}

/** The pink inside of an ear, brushed onto the fur: middle and half size on the front of the mesh, and its colour */
export interface FurInner { x: number; y: number; w: number; h: number; color: THREE.Color }

interface Coat {
  /** How long the shells are, how much of that lies inside the old surface, and how long the tufts are */
  length: number;
  tuft: number;
  scale: THREE.Vector3;
  face: FurFace | null;
  inner: FurInner | null;
  /** Which way the fur is combed where there is no face to comb it away from */
  comb: THREE.Vector3;
  /** Or a point it is combed away from: a mane */
  from: THREE.Vector3 | null;
  /** A foot: no locks under it, they would go through the floor */
  sole: boolean;
}
const INSET = 0.45;

const HEAD = (coat: Coat) => `
  uniform float uFurLen; uniform vec3 uFurScale; varying float vFur;
  ${coat.face ? `uniform vec4 uFurEyes[2]; uniform float uFurEyeFlat; uniform vec4 uFurMouth; uniform float uFurMouthTall; uniform vec3 uFurNose;
  float furAt(vec3 p) {
    float k = 1.0, near = distance(p, uFurMouth.xyz);
    for (int i = 0; i < 2; i ++) { vec3 d = p - uFurEyes[i].xyz; near = min(near, length(d)); d.y *= uFurEyeFlat; k = min(k, smoothstep(0.92, 1.5, length(d) / uFurEyes[i].w)); }
    vec3 m = p - uFurMouth.xyz; m.y *= uFurMouth.w / uFurMouthTall; k = min(k, smoothstep(0.85, 1.4, length(m) / uFurMouth.w));
    // short on the face, full on the sides, the back and the tummy
    return k * mix(0.34, 1.0, smoothstep(0.12, 0.62, near));
  }
  vec3 combAt(vec3 p) { return normalize(p - uFurNose + vec3(0.0, 0.0001, 0.0)) + vec3(0.0, -0.35, 0.0); }` : `uniform vec3 uFurComb;
  float furAt(vec3 p) { return 1.0; }
  vec3 combAt(vec3 p) { return ${coat.from ? 'normalize(p - uFurComb) + vec3(0.0, -0.25, 0.0)' : 'uFurComb'}; }`}
  vec3 combed(vec3 p, vec3 n) {
    vec3 c = combAt(p) + 0.42 * vec3(sin(p.y * 7.0 + p.z * 4.0), sin(p.x * 8.0 + p.z * 5.0), cos(p.y * 6.0 + p.x * 5.0));
    return c - n * dot(n, c);
  }`;
const INNER = `uniform vec4 uFurInner; uniform vec3 uFurInnerColor;
  vec3 furInner(vec3 own, vec3 p) {
    float d = length((p.xy - uFurInner.xy) / uFurInner.zw);
    return mix(own, uFurInnerColor, (1.0 - smoothstep(0.55, 1.0, d)) * smoothstep(-0.005, 0.02, p.z));
  }`;

/**
 * What a material of the fur adds to an ordinary shader: lines that change `transformed` (or, for the locks, `gl_Position`)
 * and `diffuseColor`. An app that draws with paints of its own (the magnet game on phones and tablets) finds them here.
 */
export interface FurBits {
  part: 'skin' | 'shell' | 'lock';
  key: string;
  uniforms: Shader['uniforms'];
  vertexHead: string;
  vertex: string;
  fragmentHead: string;
  fragment: string;
}
export const furOf = new WeakMap<THREE.Material, FurBits>();

function uniforms(shader: { uniforms: Shader['uniforms'] }, { length, scale, face, inner, comb, from }: Coat) {
  shader.uniforms.uFurLen = { value: length };
  shader.uniforms.uFurScale = { value: scale };
  shader.uniforms.uFurComb = { value: from ?? comb };
  if (inner) {
    shader.uniforms.uFurInner = { value: new THREE.Vector4(inner.x, inner.y, inner.w, inner.h) };
    shader.uniforms.uFurInnerColor = { value: inner.color };
  }
  if (face) {
    shader.uniforms.uFurEyes = face.eyes;
    shader.uniforms.uFurEyeFlat = face.eyeFlat;
    shader.uniforms.uFurMouth = face.mouth;
    shader.uniforms.uFurMouthTall = face.mouthTall;
    shader.uniforms.uFurCheeks = face.cheeks;
    shader.uniforms.uFurNose = face.nose;
  }
}
const kind = (coat: Coat) => `${coat.face ? 1 : 0}${coat.inner ? 1 : 0}${coat.from ? 1 : ''}`;

/** The light at the edges is softer on dark fur: there every strand would shine like a wire */
const softRim = (shader: Shader) => {
  shader.fragmentShader = shader.fragmentShader.replace('uRimColor * rimF', 'uRimColor * rimF * mix(0.25, 1.0, smoothstep(0.02, 0.32, dot(diffuseColor.rgb, vec3(0.3, 0.5, 0.2))))');
};

function chain<M extends THREE.Material>(m: M, key: string, extra: (shader: Shader) => void): M {
  const before = m.onBeforeCompile.bind(m), name = m.customProgramCacheKey();
  m.onBeforeCompile = (shader, renderer) => { before(shader, renderer); extra(shader); };
  m.customProgramCacheKey = () => `${name}|${key}`;
  m.needsUpdate = true;
  return m;
}

/** Weaves the fur into a material, and notes how for whoever paints it another way */
function weave(m: THREE.Material, bits: FurBits, extra?: (shader: Shader) => void) {
  furOf.set(m, bits);
  chain(m, bits.key, (shader) => {
    Object.assign(shader.uniforms, bits.uniforms);
    extra?.(shader);
    const place = bits.part === 'lock' ? '#include <project_vertex>' : '#include <begin_vertex>';
    shader.vertexShader = shader.vertexShader.replace('void main() {', `${bits.vertexHead}\nvoid main() {`).replace(place, `${bits.part === 'lock' ? '' : place}\n${bits.vertex}`);
    shader.fragmentShader = shader.fragmentShader.replace('void main() {', `${bits.fragmentHead}\nvoid main() {`).replace('#include <color_fragment>', `#include <color_fragment>\n${bits.fragment}`);
  });
}
const numbers = (coat: Coat, more: Shader['uniforms'] = {}) => {
  const box = { uniforms: more };
  uniforms(box, coat);
  return box.uniforms;
};

/** The skin under the fur: a step in, and a fuller shade of its colour, like light that has been through the fur. */
function furSkin(m: THREE.Material, coat: Coat) {
  weave(m, {
    part: 'skin',
    key: `skin${kind(coat)}`,
    uniforms: numbers(coat),
    vertexHead: `${HEAD(coat)}\nattribute float aFur; varying vec3 vRoot;`,
    // it slides along with the lower half of the strands, so what shows between them has their colour
    vertex: `vRoot = position; vFur = furAt(position); vec3 fn = normalize(normal);
        transformed += (combed(position, fn) * 0.30 - fn * ${INSET.toFixed(2)}) / uFurScale * uFurLen * vFur * aFur;`,
    fragmentHead: `varying float vFur; varying vec3 vRoot; ${coat.inner ? INNER : ''}`,
    fragment: `${coat.inner ? 'diffuseColor.rgb = furInner(diffuseColor.rgb, vRoot);' : ''}
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.92, 0.86, 0.84), vFur);`,
  });
}

function furLayers(m: THREE.MeshPhysicalMaterial, layers: number, coat: Coat) {
  m.transparent = true; // soft tips; every layer still hides what is behind it
  m.bumpMap = null;
  m.clearcoat = 0;
  m.roughness = 0.9;
  weave(m, {
    part: 'shell',
    key: `fur${kind(coat)}`,
    uniforms: numbers(coat, { uStrands: { value: strandField() }, uFurLayers: { value: layers } }),
    vertexHead: `${HEAD(coat)}\nuniform float uFurLayers; attribute float aFur; varying float vH; varying vec3 vRoot; varying vec3 vPlace;`,
    vertex: `vH = float(gl_InstanceID + 1) / uFurLayers; vFur = furAt(position) * aFur; vPlace = position; vRoot = position * uFurScale;
        vec3 fn = normalize(normal);
        transformed += (fn * (vH - ${INSET.toFixed(2)}) + combed(position, fn) * mix(0.28, 0.88, pow(vH, 1.4))) / uFurScale * uFurLen * vFur;`,
    fragmentHead: `uniform mediump sampler3D uStrands; varying float vH; varying float vFur; varying vec3 vRoot; varying vec3 vPlace;
        ${coat.face ? 'uniform vec4 uFurCheeks[2];' : ''} ${coat.inner ? INNER : ''}`,
    fragment: `vec3 fq = vRoot * 6.2; vec2 st = texture(uStrands, fq).rg; vec2 lock = texture(uStrands, vRoot * 1.55).rg;
        float far = smoothstep(0.55, 1.7, length(fwidth(fq)) * 12.0); // strands thinner than a dot melt together
        float soft = smoothstep(0.05, 0.62, lock.r); // strands gather in soft locks, highest in the middle of each
        float tall = vH / mix(0.60, 1.0, clamp(soft * 0.75 + st.g * 0.3, 0.0, 1.0));
        float cut = mix(0.30, 0.84, tall), cover = smoothstep(cut - 0.12, cut + 0.09, st.r);
        cover = mix(cover, 1.0 - smoothstep(0.30, 1.05, tall) * 0.85, far);
        if (vFur < 0.02 || cover < 0.10 || tall > 1.04) discard;
        diffuseColor.a *= cover;
        ${coat.inner ? 'diffuseColor.rgb = furInner(diffuseColor.rgb, vPlace);' : ''}
        // soft all the way down: the roots are a fuller shade of the same colour, never dark
        vec3 own = diffuseColor.rgb;
        vec3 deep = pow(own, vec3(1.16)) * mix(vec3(0.92, 0.86, 0.85), vec3(0.99, 0.95, 0.92), smoothstep(0.35, 0.8, min(own.r, min(own.g, own.b))));
        diffuseColor.rgb = mix(deep, own * 1.06 + 0.012, smoothstep(0.1, 0.95, vH) * mix(0.55, 1.0, soft)) * mix(0.97, 1.03, st.g);
        ${coat.face ? 'for (int i = 0; i < 2; i ++) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.24, 0.30), uFurCheeks[i].w * smoothstep(0.08, 0.5, own.r) * smoothstep(0.17, 0.02, distance(vRoot, uFurCheeks[i].xyz)));' : ''}`,
  }, softRim);
}

/** Four locks of fur side by side, white on nothing: fine strands that lean together towards the tip */
let locks: THREE.CanvasTexture | undefined;
function lockTexture(): THREE.CanvasTexture {
  if (locks) return locks;
  const W = 128, H = 128, c = Object.assign(document.createElement('canvas'), { width: W * 4, height: H }), x = c.getContext('2d')!;
  let seed = 11;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  x.fillStyle = '#fff';
  for (let k = 0; k < 4; k++) for (let i = 0; i < 22; i++) {
    const at = (i + rnd()) / 22 * 2 - 1, root = W * (k + 0.5 + at * 0.36), tall = H * (0.5 + 0.46 * (1 - at * at) * (0.75 + 0.25 * rnd()));
    const tip = W * (k + 0.5 + at * 0.2 + (rnd() - 0.5) * 0.16), wide = 2.6 + rnd() * 2.4;
    x.globalAlpha = 0.55 + 0.45 * rnd();
    x.beginPath();
    x.moveTo(root - wide, H);
    x.quadraticCurveTo(root - wide * 0.7, H - tall * 0.55, tip, H - tall);
    x.quadraticCurveTo(root + wide * 0.7, H - tall * 0.55, root + wide, H);
    x.fill();
  }
  locks = new THREE.CanvasTexture(c);
  locks.anisotropy = 4;
  return locks;
}

/** The locks that make the outline furry: spread over the mesh, turned to the camera, seen only at its edge. */
function growTufts(mesh: THREE.Mesh, coat: Coat, count: number, aFur: Float32Array, soft: THREE.MeshPhysicalMaterial): THREE.Mesh {
  const { position, normal, color } = mesh.geometry.attributes, index = mesh.geometry.index;
  const tris = (index ? index.count : position.count) / 3, corner = (t: number, v: number) => (index ? index.getX(t * 3 + v) : t * 3 + v);
  const area = new Float32Array(tris), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let whole = 0;
  for (let t = 0; t < tris; t++) {
    a.fromBufferAttribute(position, corner(t, 0)).multiply(coat.scale);
    b.fromBufferAttribute(position, corner(t, 1)).multiply(coat.scale).sub(a);
    c.fromBufferAttribute(position, corner(t, 2)).multiply(coat.scale).sub(a);
    area[t] = whole += b.cross(c).length();
  }
  let seed = 97;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const roots: number[] = [], normals: number[] = [], colors: number[] = [], sizes: number[] = [];
  const tint = new THREE.Color(), inner = coat.inner, uv = mesh.geometry.attributes.uv;
  const own = soft.color;
  // markings painted in a picture: each lock has the colour of the picture at its root
  const marks = soft.map?.userData.pixels as ImageData | undefined, dot = new THREE.Color();
  soft.map = null;
  for (let i = 0; i < count; i++) {
    // evenly along the area, so the locks are spread out and not in heaps
    const want = ((i + rnd()) / count) * whole;
    let lo = 0, hi = tris - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (area[m] < want) lo = m + 1; else hi = m; }
    let u = rnd(), v = rnd();
    if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const at = [1 - u - v, u, v], id = [0, 1, 2].map((k) => corner(lo, k));
    const mixed = (q: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, k: number) => at.reduce((sum, w, j) => sum + w * q.getComponent(id[j], k), 0);
    const free = at.reduce((sum, w, j) => sum + w * aFur[id[j]], 0);
    if (free < 0.45 || (coat.sole && mixed(normal, 1) < 0)) continue;
    const p = [0, 1, 2].map((k) => mixed(position, k));
    roots.push(...p);
    normals.push(...[0, 1, 2].map((k) => mixed(normal, k)));
    tint.setRGB(1, 1, 1);
    if (color) tint.setRGB(mixed(color, 0), mixed(color, 1), mixed(color, 2));
    if (marks) {
      const { width, height, data } = marks, x = Math.min(width - 1, Math.floor(mixed(uv, 0) * width)), y = Math.min(height - 1, Math.floor((1 - mixed(uv, 1)) * height)), k = (y * width + x) * 4;
      tint.multiply(dot.setRGB(data[k] / 255, data[k + 1] / 255, data[k + 2] / 255, THREE.SRGBColorSpace));
    }
    if (inner) tint.multiply(own); // the whole colour stands on the lock: a pure blue has no red that could be raised to the pink inside
    if (inner && p[2] > 0) {
      const d = Math.hypot((p[0] - inner.x) / inner.w, (p[1] - inner.y) / inner.h), k = 1 - THREE.MathUtils.smoothstep(d, 0.55, 1);
      tint.lerp(inner.color, k);
    }
    colors.push(tint.r, tint.g, tint.b);
    sizes.push(free * (0.72 + 0.5 * rnd()), 0.8 + 0.5 * rnd(), Math.floor(rnd() * 4), rnd() * 2 - 1);
  }
  if (inner) soft.color.set('#ffffff');
  const g = new THREE.InstancedBufferGeometry();
  // a card of three steps, so it can bend; x = -1 to 1 across, y = 0 to 1 along
  g.setAttribute('aCard', new THREE.Float32BufferAttribute([0, 1, 2, 3].flatMap((i) => [-1, i / 3, 1, i / 3]), 2));
  g.setIndex([0, 1, 2].flatMap((i) => [i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3]));
  g.setAttribute('position', new THREE.InstancedBufferAttribute(new Float32Array(roots), 3));
  g.setAttribute('normal', new THREE.InstancedBufferAttribute(new Float32Array(normals), 3));
  g.setAttribute('color', new THREE.InstancedBufferAttribute(new Float32Array(colors), 3));
  g.setAttribute('aTuft', new THREE.InstancedBufferAttribute(new Float32Array(sizes), 4));
  g.instanceCount = roots.length / 3;
  mesh.geometry.computeBoundingSphere();
  g.boundingSphere = mesh.geometry.boundingSphere!.clone();
  g.boundingSphere.radius += coat.tuft * 2;

  soft.vertexColors = true;
  soft.transparent = true;
  soft.depthWrite = false;
  soft.side = THREE.DoubleSide;
  soft.forceSinglePass = true; // three draws see-through things with two sides twice, and here one time is enough
  soft.bumpMap = null;
  soft.clearcoat = 0;
  soft.roughness = 0.95;
  weave(soft, {
    part: 'lock',
    key: `tuft${kind(coat)}`,
    uniforms: numbers(coat, { uTuft: { value: coat.tuft }, uLocks: { value: lockTexture() } }),
    vertexHead: `${HEAD(coat)}\nuniform float uTuft; attribute vec2 aCard; attribute vec4 aTuft; varying vec2 vLock; varying float vShow; varying float vAlong;`,
    vertex: `vec3 fn = normalize(position == vec3(0.0) ? vec3(0.0, 1.0, 0.0) : normal);
        vFur = furAt(position);
        vec3 fc = combed(position, fn);
        vec3 along = normalize(normalMatrix * normalize(fn + fc * 0.62 + 0.22 * aTuft.w * cross(fn, fc)));
        vec3 bend = normalMatrix * (fc * 0.35 + vec3(0.0, -0.12, 0.0));
        vec4 mvPosition = modelViewMatrix * vec4(position - fn / uFurScale * uFurLen * ${INSET.toFixed(2)} * vFur, 1.0);
        vec3 look = normalize(-mvPosition.xyz);
        float turn = dot(normalize(normalMatrix * fn), look);
        vShow = smoothstep(-0.45, -0.1, turn) * (1.0 - smoothstep(0.22, 0.62, turn)) * smoothstep(0.25, 0.6, vFur);
        float grow = uTuft * aTuft.x * vFur * mix(0.6, 1.0, vShow) * (vShow > 0.0 ? 1.0 : 0.0);
        vec3 aside = cross(along, look); aside /= max(0.05, length(aside));
        mvPosition.xyz += along * aCard.y * grow + bend * aCard.y * aCard.y * grow * 0.7 + aside * aCard.x * grow * 0.42 * aTuft.y;
        vLock = vec2((aTuft.z + 0.5 + aCard.x * 0.48) / 4.0, aCard.y); vAlong = aCard.y;
        gl_Position = projectionMatrix * mvPosition;`,
    fragmentHead: 'uniform sampler2D uLocks; varying vec2 vLock; varying float vShow; varying float vAlong; varying float vFur;',
    fragment: `float hair = texture(uLocks, vLock).a * vShow * (1.0 - 0.62 * vAlong);
        if (hair < 0.02) discard;
        diffuseColor.a *= hair;
        diffuseColor.rgb = diffuseColor.rgb * mix(0.98, 1.10, vAlong) + 0.02 * vAlong;`,
  }, softRim);
  return new THREE.Mesh(g, soft);
}

/** The layers of the big body follow every second line of its mesh: a quarter of the triangles, and strands hide the rest. */
function lighter(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  if (geometry.userData.fur) return geometry.userData.fur as THREE.BufferGeometry;
  const { points, segments } = (geometry as THREE.LatheGeometry).parameters ?? {};
  const rows = (points?.length ?? 0) - 1;
  if (!points || rows % 2 || segments % 2 || segments < 36) return geometry;
  const index: number[] = [];
  for (let i = 0; i < segments; i += 2) for (let j = 0; j < rows; j += 2) {
    const a = i * (rows + 1) + j, d = a + 2 * (rows + 1);
    index.push(a, d, a + 2, d + 2, a + 2, d); // the same winding as LatheGeometry
  }
  const light = new THREE.BufferGeometry();
  for (const name in geometry.attributes) light.setAttribute(name, geometry.attributes[name]);
  light.setIndex(index);
  geometry.userData.fur = light;
  geometry.addEventListener('dispose', () => light.dispose()); // they share their buffers, so they go together
  return light;
}

/** Grows fur on a mesh. The mesh keeps its material; the fur is its children and goes with it. */
export function growFur(mesh: THREE.Mesh, { length = 0.05, tuft = 0.08, layers = 16, tufts = 300, face = null, inner = null, comb = [0, -1, 0], from = null, sole = false, behind = true, covered = null, toBody = null }: {
  length?: number; tuft?: number; layers?: number; tufts?: number; face?: FurFace | null; inner?: FurInner | null; comb?: [number, number, number]; from?: THREE.Vector3 | null; sole?: boolean; behind?: boolean;
  covered?: Covered | null; toBody?: THREE.Matrix4 | null;
} = {}): THREE.Mesh[] {
  const coat: Coat = { length, tuft, scale: mesh.scale.clone(), face, inner, comb: new THREE.Vector3(...comb), from, sole };
  const material = mesh.material as THREE.MeshPhysicalMaterial;
  const same = () => Object.assign(material.clone(), { onBeforeCompile: material.onBeforeCompile, customProgramCacheKey: material.customProgramCacheKey });
  const { position, normal } = mesh.geometry.attributes, bare = mesh.geometry.userData.bare as Float32Array | undefined, free = new Float32Array(position.count).fill(1);
  if (covered) {
    const p = new THREE.Vector3(), n = new THREE.Vector3();
    for (let i = 0; i < free.length; i++) {
      p.fromBufferAttribute(position, i);
      n.fromBufferAttribute(normal, i);
      if (toBody) { p.applyMatrix4(toBody); n.transformDirection(toBody); }
      free[i] = covered.free(p, n);
    }
  }
  if (bare) for (let i = 0; i < free.length; i++) free[i] *= 1 - bare[i]; // paw pads
  const pressed = new THREE.BufferAttribute(free, 1), light = lighter(mesh.geometry);
  mesh.geometry.setAttribute('aFur', pressed);
  light.setAttribute('aFur', pressed);

  const coatMaterial = same(), tuftMaterial = same();
  const edge = growTufts(mesh, coat, tufts, free, tuftMaterial);
  furLayers(coatMaterial, layers, coat);
  furSkin(material, coat);
  const fur = new THREE.InstancedMesh(light, coatMaterial, layers), id = new THREE.Matrix4();
  for (let i = 0; i < layers; i++) fur.setMatrixAt(i, id);
  fur.receiveShadow = true;
  fur.renderOrder = -2; // before glass, cheeks and glints
  edge.renderOrder = -1;
  // the same locks once more behind the shells, so nothing bright shines through their thin rim
  const back = new THREE.Mesh(edge.geometry, tuftMaterial);
  back.renderOrder = -3;
  edge.userData.twice = behind; // an app in a hurry may draw only the set behind
  const all = behind ? [back, fur, edge] : [fur, edge];
  for (const m of all) {
    m.raycast = () => {};
    m.userData.styleSkip = true;
    mesh.add(m);
  }
  return all;
}
