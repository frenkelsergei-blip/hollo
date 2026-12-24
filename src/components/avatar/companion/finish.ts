/**
 * The feel of a surface up close: the short pile of plush and the thumb-marks in clay. Both are worked out in
 * the figure's own space from one little block of soft bumps, so nothing is stretched at the top or the bottom
 * of a figure, no picture has to be painted for it, and hands, ears and body match.
 *
 * An app that draws with paints of its own (the magnet game on phones and tablets) reads `material.userData.feel`
 * and puts the same lines (`FEEL`, with `grain()` as uGrain) in its shader.
 */
import * as THREE from 'three';

export type Feel = 'plush' | 'clay' | 'none';

let block: THREE.Data3DTexture | undefined;
/** Soft round bumps with creases between them, 8 to a side, without an edge. rgb: which way they rise, a: how high they are */
export function grain(): THREE.Data3DTexture {
  if (block) return block;
  const N = 40, C = 8, step = C / N, sharp = 5;
  let seed = 29;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const points = Float32Array.from({ length: C ** 3 * 3 }, rnd), data = new Uint8Array(N ** 3 * 4);
  for (let z = 0, i = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, i += 4) {
    const px = (x + 0.5) * step, py = (y + 0.5) * step, pz = (z + 0.5) * step, cx = Math.floor(px), cy = Math.floor(py), cz = Math.floor(pz);
    let all = 0, gx = 0, gy = 0, gz = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      const k = (((cz + c + C) % C) * C * C + ((cy + b + C) % C) * C + ((cx + a + C) % C)) * 3;
      const dx = cx + a + points[k] - px, dy = cy + b + points[k + 1] - py, dz = cz + c + points[k + 2] - pz, d = dx * dx + dy * dy + dz * dz;
      if (d > 1.6) continue;
      const w = Math.exp(-sharp * d);
      all += w;
      gx += w * dx;
      gy += w * dy;
      gz += w * dz;
    }
    all ||= 1e-6;
    data[i] = 127.5 + 127.5 * THREE.MathUtils.clamp((gx / all) * 1.3, -1, 1);
    data[i + 1] = 127.5 + 127.5 * THREE.MathUtils.clamp((gy / all) * 1.3, -1, 1);
    data[i + 2] = 127.5 + 127.5 * THREE.MathUtils.clamp((gz / all) * 1.3, -1, 1);
    data[i + 3] = 255 * THREE.MathUtils.clamp(1 + Math.log(all) / sharp / 0.75, 0, 1);
  }
  block = new THREE.Data3DTexture(data, N, N, N);
  block.wrapS = block.wrapT = block.wrapR = THREE.RepeatWrapping;
  block.minFilter = THREE.LinearMipmapLinearFilter;
  block.magFilter = THREE.LinearFilter;
  block.generateMipmaps = true;
  block.needsUpdate = true;
  return block;
}

/** GLSL: which way the surface leans at a point of the figure's own space (xyz), and how light its colour is there (w). Needs uGrain. */
export const FEEL: Record<'plush' | 'clay', string> = {
  // short soft pile, combed downwards, in locks one can only just make out
  plush: `vec4 feelAt(vec3 p) {
    vec3 q = p + 0.018 * sin(p.yzx * 9.0); vec4 a = texture(uGrain, q * vec3(14.0, 5.0, 14.0)), b = texture(uGrain, q * vec3(3.1, 1.7, 3.1) + 0.31);
    float far = smoothstep(0.4, 1.5, length(fwidth(p)) * 88.0); a = mix(a, vec4(0.5, 0.5, 0.5, 0.62), far);
    return vec4((a.xyz - 0.5) * 0.20 + (b.xyz - 0.5) * 0.08, mix(0.895, 1.07, a.a) * mix(0.965, 1.03, b.a)); }`,
  // worked by hand: broad soft thumb-marks, and the fine skin of the clay
  clay: `vec4 feelAt(vec3 p) {
    vec4 a = texture(uGrain, p * 0.52 + 0.17), b = texture(uGrain, p * 1.35 + 0.53), c = texture(uGrain, p * 9.5);
    float far = smoothstep(0.35, 1.3, length(fwidth(p)) * 70.0); c = mix(c, vec4(0.5), far);
    return vec4((0.5 - a.xyz) * 0.34 + (0.5 - b.xyz) * 0.17 + (c.xyz - 0.5) * 0.05, mix(1.045, 0.965, a.a) * mix(0.985, 1.012, c.a)); }`,
};

type Shader = THREE.WebGLProgramParametersWithUniforms;

/** Gives a material a feel, or takes it away. Call it after `withRim`, which it builds on and which hands it the block of bumps. */
export function withFeel<M extends THREE.Material>(m: M, feel: Feel): M {
  m.userData.feel = feel;
  if (feel === 'none') return m;
  const before = m.onBeforeCompile.bind(m), name = m.customProgramCacheKey();
  m.onBeforeCompile = (shader: Shader, renderer) => {
    before(shader, renderer);
    shader.vertexShader = shader.vertexShader.replace('void main() {', 'varying vec3 vFeel;\nvoid main() {').replace('#include <begin_vertex>', '#include <begin_vertex>\n vFeel = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `uniform mediump sampler3D uGrain; uniform mat3 normalMatrix; varying vec3 vFeel; ${FEEL[feel]}\nvoid main() {`)
      .replace('#include <color_fragment>', '#include <color_fragment>\n vec4 feel = feelAt(vFeel); diffuseColor.rgb *= feel.w;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        #if NUM_DIR_LIGHTS > 0
          feel.xyz *= 0.12 + 0.88 * smoothstep(0.0, 0.34, dot(normal, directionalLights[0].direction)); // calm where the light runs out, or its edge turns ragged
        #endif
        normal = normalize(normal - normalize(normalMatrix * feel.xyz + 1e-5) * length(feel.xyz) * faceDirection);`);
  };
  m.customProgramCacheKey = () => `${name}|feel-${feel}`;
  m.needsUpdate = true;
  return m;
}
