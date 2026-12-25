/**
 * The feel of a surface up close: the short pile of plush and the thumb-marks in clay. Both are worked out in
 * the figure's own space from one little block of soft bumps, so nothing is stretched at the top or the bottom
 * of a figure, no picture has to be painted for it, and hands, ears and body match.
 *
 * An app that draws with paints of its own (the magnet game on phones and tablets) reads `material.userData.feel`
 * and puts the same lines (`FEEL`, with `grain()` as uGrain) in its shader.
 */
import * as THREE from 'three';

export type Feel = 'plush' | 'clay' | 'weave' | 'knit' | 'none';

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
  // worked by hand: small dents side by side, here and there the print of a thumb, thin streaks of two clays that were not mixed to the end
  clay: `vec4 feelAt(vec3 p) {
    vec4 a = texture(uGrain, p * 0.62 + 0.17), b = texture(uGrain, p * 1.5 + 0.53), c = texture(uGrain, p * 9.5);
    float wide = length(fwidth(p)), far = smoothstep(0.35, 1.3, wide * 70.0); c = mix(c, vec4(0.5), far);
    vec3 q = p * 2.1 + vec3(0.37, 0.12, 0.71), i = floor(q), h = fract(sin(vec3(dot(i, vec3(127.1, 311.7, 74.7)), dot(i, vec3(269.5, 183.3, 246.1)), dot(i, vec3(113.5, 271.9, 124.6)))) * 43758.5453), d = q - i - 0.5 - (h - 0.5) * 0.24;
    float r = length(d) + 1e-4, some = step(h.x, 0.5), thumb = smoothstep(0.37, 0.25, r) * some; vec3 e = d + (h.yzx - 0.5) * vec3(0.62, 0.70, 0.62); float far1 = length(e * vec3(1.0, 0.60, 1.0)) + 1e-4, line = (far1 + 0.03 * sin(d.x * 9.0 + h.y * 6.0) + 0.03 * sin(d.y * 8.0 + h.z * 6.0)) * 118.0, fine = thumb * smoothstep(0.018, 0.007, wide); // the lines of a thumb are bows, not rings
    float streak = smoothstep(0.80, 1.0, sin(p.y * 7.0 + p.x * 3.0 + (a.x + a.z) * 9.0 + b.y * 3.0)) * b.a;
    vec3 dent = e / far1 * sin(line) * fine * 0.12 - d / r * smoothstep(0.10, 0.30, r) * smoothstep(0.40, 0.31, r) * some * 0.30;
    return vec4((0.5 - a.xyz) * 0.30 + (0.5 - b.xyz) * 0.24 + (c.xyz - 0.5) * 0.07 + dent, mix(1.035, 0.965, a.a) * mix(0.98, 1.015, c.a) * (1.0 - 0.045 * thumb + 0.022 * cos(line) * fine + 0.05 * streak)); }`,
};

type Shader = THREE.WebGLProgramParametersWithUniforms;

/** GLSL: knit, felt and twill are a little deeper and warmer in the hollows of their relief. Every material with a `bumpMap` has it, through `withRim`. */
export const HOLLOWS = `#if defined(USE_BUMPMAP) && !defined(WOVEN)
    diffuseColor.rgb *= mix(vec3(0.80, 0.755, 0.745), vec3(1.07), texture2D(bumpMap, vBumpMapUv).x);
  #endif`;
/** GLSL: how light woven cloth is where its threads stand h high. The gaps between them are deeper and warm. */
export const WEAVE = 'vec3 weaveAt(float h) { return mix(vec3(0.77, 0.71, 0.70), vec3(1.07), smoothstep(0.12, 0.86, h)); }';

/**
 * Gives a material a feel, or takes it away. Call it after `withRim`, which it builds on and which hands it the block of bumps.
 * 'weave' takes the colour of the threads from the relief (`bumpMap`), so `map` stays free for a print. 'knit' does the
 * same for thick yarn, and there `bumpScale` is how high it really stands: three makes a relief flatter the closer one comes.
 */
export function withFeel<M extends THREE.Material>(m: M, feel: Feel): M {
  m.userData.feel = feel;
  if (feel === 'none') return m;
  const before = m.onBeforeCompile.bind(m), name = m.customProgramCacheKey();
  m.onBeforeCompile = (shader: Shader, renderer) => {
    before(shader, renderer);
    if (feel === 'weave' || feel === 'knit') {
      if (feel === 'knit') shader.fragmentShader = shader.fragmentShader.replace('#include <bumpmap_pars_fragment>', THREE.ShaderChunk.bumpmap_pars_fragment.replace(/normalize\( (dFd[xy]\( surf_pos\.xyz \)) \)/g, '$1'));
      shader.fragmentShader = shader.fragmentShader.replace('void main() {', `#define WOVEN\n${WEAVE}\nvoid main() {`)
        .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= weaveAt(texture2D(bumpMap, vBumpMapUv).x);');
      return;
    }
    shader.vertexShader = shader.vertexShader.replace('void main() {', 'varying vec3 vFeel;\nvoid main() {').replace('#include <begin_vertex>', '#include <begin_vertex>\n vFeel = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `uniform mediump sampler3D uGrain; uniform mat3 normalMatrix; varying vec3 vFeel; ${FEEL[feel]}\nvoid main() {`)
      .replace('#include <color_fragment>', '#include <color_fragment>\n vec4 feel = feelAt(vFeel); diffuseColor.rgb *= feel.w;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        #if NUM_DIR_LIGHTS > 0
          feel.xyz *= ${feel === 'clay' ? '0.45 + 0.55' : '0.12 + 0.88'} * smoothstep(0.0, 0.34, dot(normal, directionalLights[0].direction)); // calm where the light runs out, or its edge turns ragged
        #endif
        normal = normalize(normal - normalize(normalMatrix * feel.xyz + 1e-5) * length(feel.xyz) * faceDirection);`);
  };
  m.customProgramCacheKey = () => `${name}|feel-${feel}`;
  m.needsUpdate = true;
  return m;
}
