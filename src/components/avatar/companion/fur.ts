/**
 * Short, soft fur for the 'fur' finish. The skin steps a little inwards and thin layers of strands grow from it
 * back to where the smooth surface was, so the silhouette, the clothes and the glasses stay exactly in place.
 * One extra draw call for each furry part. The face stays bare round the eyes and the mouth, wherever they look.
 */
import * as THREE from 'three';

type Shader = THREE.WebGLProgramParametersWithUniforms;

/** Tileable field of strands: R = how near the middle of a strand, G = a number of its own for every strand. */
let strands: THREE.Data3DTexture | undefined;
function strandField(): THREE.Data3DTexture {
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
}
export const furFace = (): FurFace => ({
  eyes: { value: [new THREE.Vector4(0, -9, 0, 0.1), new THREE.Vector4(0, -9, 0, 0.1)] },
  eyeFlat: { value: 0.72 },
  mouth: { value: new THREE.Vector4(0, -9, 0, 0.1) },
  mouthTall: { value: 0.03 },
  cheeks: { value: [new THREE.Vector4(0, -9, 0, 0), new THREE.Vector4(0, -9, 0, 0)] },
});

const HEAD = (face: boolean) => `
  uniform float uFurLen; uniform vec3 uFurScale; varying float vFur;
  ${face ? `uniform vec4 uFurEyes[2]; uniform float uFurEyeFlat; uniform vec4 uFurMouth; uniform float uFurMouthTall;
  float furAt(vec3 p) {
    float k = 1.0;
    for (int i = 0; i < 2; i ++) { vec3 d = p - uFurEyes[i].xyz; d.y *= uFurEyeFlat; k = min(k, smoothstep(0.92, 1.4, length(d) / uFurEyes[i].w)); }
    vec3 m = p - uFurMouth.xyz; m.y *= uFurMouth.w / uFurMouthTall; k = min(k, smoothstep(0.85, 1.3, length(m) / uFurMouth.w));
    // the muzzle is clipped a little shorter than the rest, like on a real plush toy
    return k * mix(0.5, 1.0, smoothstep(0.18, 0.6, distance(p, uFurMouth.xyz)));
  }` : 'float furAt(vec3 p) { return 1.0; }'}`;

/** How far the skin steps in, as a part of the fur's length; the rest stands out over the old surface. */
const INSET = 0.8;

function uniforms(shader: Shader, length: number, scale: THREE.Vector3, face: FurFace | null) {
  shader.uniforms.uFurLen = { value: length };
  shader.uniforms.uFurScale = { value: scale };
  if (face) {
    shader.uniforms.uFurEyes = face.eyes;
    shader.uniforms.uFurEyeFlat = face.eyeFlat;
    shader.uniforms.uFurMouth = face.mouth;
    shader.uniforms.uFurMouthTall = face.mouthTall;
    shader.uniforms.uFurCheeks = face.cheeks;
  }
}

function chain<M extends THREE.Material>(m: M, key: string, extra: (shader: Shader) => void): M {
  const before = m.onBeforeCompile.bind(m), name = m.customProgramCacheKey();
  m.onBeforeCompile = (shader, renderer) => { before(shader, renderer); extra(shader); };
  m.customProgramCacheKey = () => `${name}|${key}`;
  m.needsUpdate = true;
  return m;
}

/** The skin under the fur: a step in, and a touch warmer, like light that has been through the fur. */
function furSkin(m: THREE.Material, length: number, scale: THREE.Vector3, face: FurFace | null) {
  chain(m, `skin${face ? 1 : 0}_${length}_${scale.toArray()}`, (shader) => {
    uniforms(shader, length, scale, face);
    shader.vertexShader = shader.vertexShader.replace('void main() {', `${HEAD(!!face)}\nvoid main() {`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vFur = furAt(position); transformed -= normalize(normal) / uFurScale * uFurLen * ${INSET.toFixed(2)} * vFur;`);
    shader.fragmentShader = shader.fragmentShader.replace('void main() {', 'varying float vFur;\nvoid main() {')
      .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= mix(vec3(1.0), vec3(0.90, 0.84, 0.82), vFur);');
  });
}

function furLayers(m: THREE.MeshPhysicalMaterial, layers: number, length: number, scale: THREE.Vector3, face: FurFace | null) {
  m.transparent = true; // soft tips; every layer still hides what is behind it
  m.bumpMap = null;
  m.clearcoat = 0;
  m.roughness = 0.86;
  chain(m, `fur${face ? 1 : 0}_${layers}_${length}_${scale.toArray()}`, (shader) => {
    uniforms(shader, length, scale, face);
    shader.uniforms.uStrands = { value: strandField() };
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', `${HEAD(!!face)}\nvarying float vH; varying vec3 vRoot;\nvoid main() {`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vH = float(gl_InstanceID + 1) / ${layers.toFixed(1)}; vFur = furAt(position); vRoot = position * uFurScale;
        vec3 fn = normalize(normal), hang = vec3(0.0, -1.0, 0.0) + 0.5 * vec3(sin(vRoot.y * 9.0 + vRoot.z * 5.0), sin(vRoot.x * 11.0 + vRoot.z * 7.0), cos(vRoot.y * 8.0 + vRoot.x * 6.0));
        hang -= fn * dot(fn, hang);
        transformed += (fn * (vH - ${INSET.toFixed(2)}) + hang * vH * vH * 0.12) / uFurScale * uFurLen * vFur;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `uniform mediump sampler3D uStrands; varying float vH; varying float vFur; varying vec3 vRoot; ${face ? 'uniform vec4 uFurCheeks[2];' : ''}\nvoid main() {`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 fq = vRoot * 4.9; vec2 st = texture(uStrands, fq).rg; float tuft = texture(uStrands, vRoot * 0.9).r;
        float far = smoothstep(0.55, 1.7, length(fwidth(fq)) * 12.0); // strands thinner than a dot melt together
        float tall = vH / mix(0.66, 1.0, clamp(st.g * 0.85 + mix(smoothstep(0.35, 0.75, tuft), 0.5, far) * 0.2, 0.0, 1.0));
        float cut = mix(0.34, 0.86, tall), cover = smoothstep(cut - 0.10, cut + 0.07, st.r);
        cover = mix(cover, 1.0 - smoothstep(0.35, 1.0, vH) * 0.8, far);
        if (vFur < 0.04 || cover < 0.12 || tall > 1.02) discard;
        diffuseColor.a *= cover;
        // soft all the way down: the roots are a fuller shade of the same colour, never dark
        vec3 own = diffuseColor.rgb;
        diffuseColor.rgb = mix(pow(own, vec3(1.22)) * mix(vec3(0.90, 0.84, 0.83), vec3(0.99, 0.94, 0.91), smoothstep(0.35, 0.8, min(own.r, min(own.g, own.b)))), own * 1.07 + 0.012, smoothstep(0.05, 0.85, vH)) * mix(0.95, 1.05, st.g) * mix(0.95, 1.04, mix(smoothstep(0.35, 0.75, tuft), 0.5, far));
        ${face ? 'for (int i = 0; i < 2; i ++) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.24, 0.30), uFurCheeks[i].w * smoothstep(0.17, 0.02, distance(vRoot, uFurCheeks[i].xyz)));' : ''}`);
  });
}

/** The layers of the big body follow every second line of its mesh: a quarter of the triangles, and strands hide the rest. */
function lighter(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  if (geometry.userData.fur) return geometry.userData.fur as THREE.BufferGeometry;
  const { points, segments } = (geometry as THREE.LatheGeometry).parameters ?? {};
  const rows = (points?.length ?? 0) - 1;
  if (!points || rows % 2 || segments % 2 || segments < 48) return geometry;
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

/** Grows fur on a mesh. The mesh keeps its material; the fur is its child and goes with it. */
export function growFur(mesh: THREE.Mesh, { length = 0.045, layers = 16, face = null }: { length?: number; layers?: number; face?: FurFace | null } = {}): THREE.InstancedMesh {
  const scale = mesh.scale.clone();
  const material = mesh.material as THREE.MeshPhysicalMaterial;
  const coat = material.clone();
  coat.onBeforeCompile = material.onBeforeCompile;
  coat.customProgramCacheKey = material.customProgramCacheKey;
  furLayers(coat, layers, length, scale, face);
  furSkin(material, length, scale, face);
  const fur = new THREE.InstancedMesh(lighter(mesh.geometry), coat, layers);
  const id = new THREE.Matrix4();
  for (let i = 0; i < layers; i++) fur.setMatrixAt(i, id);
  fur.receiveShadow = true;
  fur.renderOrder = -1; // before glass, cheeks and glints
  fur.raycast = () => {};
  fur.userData.styleSkip = true;
  mesh.add(fur);
  return fur;
}
