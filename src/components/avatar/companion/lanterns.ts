// Home: hollo-engine, characters/lanterns.ts. Change it there; the app and the games bring it over.
// (c) 2026 The Hollo authors. All rights reserved: see LICENSE-CHARACTERS.md in Hollo.
/**
 * The lanterns of the family: brass, moon, fireflies, paper and fanous. Hollo holds one when night comes (stage.ts),
 * and in the game a character can carry one about (held.ts).
 */
import * as THREE from 'three';
import { TessellateModifier } from 'three/examples/jsm/modifiers/TessellateModifier.js';

export function glowTexture(inner: string, outer: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, inner);
  g.addColorStop(0.45, outer);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function buildFanous(brass: THREE.Material, darkMetal: THREE.Material, amber: THREE.Texture) {
  const fanous = new THREE.Group();
  const gold = new THREE.MeshStandardMaterial({ color: '#ce9349', metalness: .64, roughness: .31 });
  const panelMetal = new THREE.MeshStandardMaterial({ color: '#835021', metalness: .58, roughness: .38 });
  const metal = (geometry: THREE.BufferGeometry, y: number, material: THREE.Material = gold) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.y = y;
    fanous.add(mesh);
    return mesh;
  };
  const profile = (points: number[][], segments: number) => new THREE.LatheGeometry(
    points.map(([r, y]) => new THREE.Vector2(r, y)), segments,
  );
  const bead = (radius: number, thickness: number, y: number) => {
    const ring = metal(new THREE.TorusGeometry(radius, thickness, 8, 48), y, brass);
    ring.rotation.x = Math.PI / 2;
  };
  const footRim = (width: number, y: number) => {
    metal(new THREE.CylinderGeometry(width, width, .005, 6), y, brass);
  };

  // The curved shoulder, rim and undercut foot give the lantern a distinct outline at chat size.
  metal(new THREE.TorusGeometry(.043, .0095, 12, 36), -.041);
  metal(profile([[0, -.104], [.029, -.104], [.033, -.094], [.026, -.078], [.018, -.075], [0, -.075]], 36), 0);
  metal(profile([[0, -.183], [.104, -.183], [.116, -.176], [.116, -.169],
    [.106, -.163], [.097, -.148], [.083, -.134], [.062, -.124], [.037, -.110], [.024, -.098], [0, -.098]], 48), 0);
  bead(.096, .0035, -.152);
  bead(.031, .0040, -.107);
  metal(new THREE.CylinderGeometry(.106, .108, .012, 6), -.184, darkMetal);
  footRim(.107, -.190);
  metal(profile([[0, -.374], [.108, -.374], [.119, -.370], [.119, -.363],
    [.115, -.358], [.108, -.354], [.104, -.342], [.105, -.336], [0, -.336]], 6), 0);
  footRim(.107, -.344);
  footRim(.116, -.359);

  const glass = new THREE.MeshPhysicalMaterial({
    color: '#8a4e22', emissive: '#f8ac55', emissiveMap: amber, emissiveIntensity: .78,
    roughness: .32, clearcoat: .43,
  });
  metal(new THREE.CylinderGeometry(.100, .100, .162, 6, 1, true), -.262, glass);

  // Recess the glass behind real openings so the amber light reads through the ornament.
  const grille = new THREE.Shape();
  grille.moveTo(-.052, -.078);
  grille.lineTo(.052, -.078);
  grille.lineTo(.052, .078);
  grille.lineTo(-.052, .078);
  grille.closePath();
  const flower = new THREE.Path();
  for (let i = 0; i <= 64; i++) {
    const a = i / 64 * Math.PI * 2;
    const r = .027 + .0085 * Math.cos(a * 4);
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) flower.moveTo(x, y);
    else flower.lineTo(x, y);
  }
  grille.holes.push(flower);
  const petal = (x: number, y: number, w: number, h: number, tilt: number) => {
    const hole = new THREE.Path();
    hole.absellipse(x, y, w, h, 0, Math.PI * 2, true, tilt);
    grille.holes.push(hole);
  };
  for (const side of [-1, 1]) {
    petal(side * .029, .040, .0075, .013, -side * .48);
    petal(side * .029, -.040, .0075, .013, side * .48);
  }
  petal(0, .057, .0085, .011, 0);
  petal(0, -.057, .0085, .011, 0);
  const cutBrass = new THREE.ExtrudeGeometry(grille, {
    depth: .003, bevelEnabled: true, bevelSize: .0008, bevelThickness: .001, bevelSegments: 1, curveSegments: 12,
  });
  const edge = new THREE.CylinderGeometry(.0060, .0060, .157, 9);
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3;
    const post = metal(edge, -.262);
    post.position.x = Math.sin(a) * .106;
    post.position.z = Math.cos(a) * .106;
    const phi = a + Math.PI / 6;
    const panel = new THREE.Mesh(cutBrass, panelMetal);
    panel.rotation.y = phi;
    panel.position.set(Math.sin(phi) * .091, -.262, Math.cos(phi) * .091);
    fanous.add(panel);
  }
  fanous.scale.set(1.10, 1.02, 1.10);
  return fanous;
}

/**
 * Lantern mode (night): a small brass lantern hanging from the companion's hand, with a warm flame
 * light. Built once; re-attached to the hand whenever the body is rebuilt.
 */
export function buildLantern() {
  const g = new THREE.Group();
  const enamel = new THREE.MeshPhysicalMaterial({ color: '#e0bd89', metalness: .17, roughness: .39, clearcoat: .51 });
  const metal = new THREE.MeshStandardMaterial({ color: '#523622', metalness: 0.75, roughness: 0.36 });
  const brass = new THREE.MeshStandardMaterial({ color: '#b98a4a', metalness: 0.85, roughness: 0.3 });
  // amber glass that glows by itself (lit glass washed out to white under tone mapping): deep at
  // the top and bottom, golden round the flame
  const glassTex = (() => {
    const c = document.createElement('canvas');
    c.width = 4; c.height = 64;
    const x = c.getContext('2d')!;
    const gr = x.createLinearGradient(0, 0, 0, 64);
    gr.addColorStop(0, '#c4480e'); gr.addColorStop(0.36, '#ffa232'); gr.addColorStop(0.55, '#ffd06a'); gr.addColorStop(0.75, '#ff9a2a'); gr.addColorStop(1, '#b23c0a');
    x.fillStyle = gr; x.fillRect(0, 0, 4, 64);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.userData.owned = 'view';
    return t;
  })();
  const glass = new THREE.MeshPhysicalMaterial({ color: '#e2a85c', emissive: '#ed9635', emissiveMap: glassTex, emissiveIntensity: .47, roughness: .22, clearcoat: .75, transparent: true, opacity: .49, depthWrite: false });
  const flameMat = new THREE.MeshBasicMaterial({ color: '#ffd67b', toneMapped: false });
  // hangs from the origin (the hand): bail ring, cap, glass, posts, base
  // a full handle loop: the hand closes round its top
  const bail = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.011, 10, 32), brass);
  bail.position.y = -0.04;
  const capProfile = [[0, 0.068], [0.037, 0.068], [0.050, 0.052], [0.079, 0.029], [0.097, 0.009], [0.095, 0]].map(([r, y]) => new THREE.Vector2(r, y));
  const cap = new THREE.Mesh(new THREE.LatheGeometry(capProfile, 36), enamel);
  cap.position.y = -0.134;
  const capRim = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.016, 24), brass);
  capRim.position.y = -0.138;
  const body = new THREE.Mesh(new THREE.LatheGeometry([[0.056, -.080], [0.064, -.070], [0.072, -.040], [0.071, .045], [0.062, .078]].map(([r, y]) => new THREE.Vector2(r, y)), 36), glass);
  body.position.y = -0.225;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.083, 0.097, 0.041, 32), enamel);
  base.position.y = -0.315;
  const baseRing = new THREE.Mesh(new THREE.TorusGeometry(0.091, 0.006, 12, 36), brass);
  baseRing.rotation.x = Math.PI / 2;
  baseRing.position.y = -0.333;
  const latch = new THREE.Mesh(new THREE.SphereGeometry(0.011, 14, 10), metal);
  latch.position.set(0, -0.313, 0.089);
  const posts = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.17, 6), brass);
    post.position.set(Math.cos(a) * 0.072, -0.225, Math.sin(a) * 0.072);
    posts.add(post);
  }
  const flameGeo = new THREE.LatheGeometry([[0, -.031], [.012, -.022], [.019, -.005], [.015, .011], [.006, .032], [0, .047]]
    .map(([r, y]) => new THREE.Vector2(r, y)), 28);
  const flame = new THREE.Mesh(flameGeo, flameMat);
  flame.position.y = -.242;
  const flameCore = new THREE.Mesh(new THREE.SphereGeometry(.010, 18, 12),
    new THREE.MeshBasicMaterial({ color: '#fff2bf', toneMapped: false }));
  flameCore.scale.y = 1.82;
  flameCore.position.set(0, -.248, .013);
  const wick = new THREE.Mesh(new THREE.CylinderGeometry(.004, .005, .027, 12), metal);
  wick.position.y = -.273;
  const burner = new THREE.Mesh(new THREE.CylinderGeometry(.036, .047, .011, 30), brass);
  burner.position.y = -.287;
  const haloGlow = glowTexture('rgba(255,122,26,0.42)', 'rgba(255,84,14,0.16)'); haloGlow.userData.owned = 'view';
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloGlow, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  halo.scale.setScalar(0.55);
  halo.position.y = -0.225;
  // the flame's light: warm, short reach, so it lights the hand and floor more than the face
  const light = new THREE.PointLight('#ffb04a', 3, 3.4, 1.6);
  light.position.set(0, -0.22, 0.12);
  // the lantern lights the scene but casts no shadow of its own: a hard point-light shadow read as a black slab at night
  light.castShadow = false;
  light.shadow.mapSize.set(512, 512);
  light.shadow.radius = 6;
  light.shadow.bias = -0.002;
  for (const m of [cap, capRim, base, bail]) m.castShadow = true;
  const classic = new THREE.Group();
  classic.add(bail, cap, capRim, body, base, baseRing, latch, posts, burner, wick, flame, flameCore);
  const moon = new THREE.Group();
  const silver = new THREE.MeshStandardMaterial({ color: '#c2d0e5', metalness: 0.72, roughness: 0.27 });
  const loop = new THREE.Mesh(new THREE.TorusGeometry(0.046, 0.012, 12, 32), silver);
  loop.position.y = -0.044;
  const clasp = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.047, 0.028, 30), silver);
  clasp.position.y = -0.098;
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.135, 48, 32),
    new THREE.MeshPhysicalMaterial({
      color: '#727eae', emissive: '#596ab1', emissiveIntensity: 0.22, roughness: 0.39,
      metalness: 0.14, clearcoat: 0.48, clearcoatRoughness: 0.35,
    }));
  orb.position.y = -0.233;
  const moonBase = new THREE.Mesh(new THREE.LatheGeometry([
    [0, -.387], [.062, -.387], [.073, -.382], [.073, -.373], [.065, -.367],
    [.049, -.359], [.039, -.348], [0, -.345],
  ].map(([r, y]) => new THREE.Vector2(r, y)), 32),
  new THREE.MeshStandardMaterial({ color: '#7d789c', metalness: .46, roughness: .38 }));
  const rimBand = new THREE.Mesh(new THREE.TorusGeometry(0.117, 0.0038, 12, 48), silver);
  rimBand.rotation.x = Math.PI / 2;
  rimBand.position.y = -0.304;
  const crescent = new THREE.Shape();
  crescent.moveTo(0.017, 0.077);
  crescent.bezierCurveTo(-0.073, 0.08, -0.103, -0.018, -0.047, -0.063);
  crescent.bezierCurveTo(0.003, -0.103, 0.073, -0.068, 0.079, -0.015);
  crescent.bezierCurveTo(0.037, -0.038, -0.022, -0.018, -0.012, 0.032);
  crescent.quadraticCurveTo(-0.004, 0.062, 0.017, 0.077);
  const moonFace = new THREE.MeshPhysicalMaterial({ color: '#ffe5a1', emissive: '#ffc878', emissiveIntensity: 0.35, roughness: 0.28 });
  const flatRelief = new THREE.ShapeGeometry(crescent, 28);
  const relief = new TessellateModifier(0.017, 5).modify(flatRelief);
  flatRelief.dispose();
  const points = relief.attributes.position;
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i), y = points.getY(i) + 0.023;
    points.setXYZ(i, x, y, Math.sqrt(Math.max(0.003, 0.135 ** 2 - x * x - y * y)) + 0.003);
  }
  relief.computeVertexNormals();
  for (const side of [-1, 1]) {
    const core = new THREE.Mesh(relief, moonFace);
    core.position.y = -0.233;
    core.rotation.y = side < 0 ? Math.PI : 0;
    moon.add(core);
  }
  moon.add(loop, clasp, orb, moonBase, rimBand);
  const fireflies = new THREE.Group();
  const jarBail = new THREE.Mesh(new THREE.TorusGeometry(.091, .006, 12, 40, Math.PI), brass);
  jarBail.position.set(0, -.096, 0);
  const capMaterial = new THREE.MeshStandardMaterial({ color: '#ab814a', metalness: .73, roughness: .32 });
  const lid = new THREE.Mesh(new THREE.LatheGeometry([[0, .027], [.065, .027], [.082, .022], [.094, .015],
    [.102, .007], [.102, -.014], [.095, -.021], [.082, -.021]].map(([r, y]) => new THREE.Vector2(r, y)), 40), capMaterial);
  lid.position.y = -.122;
  for (const x of [-.093, .093]) {
    const eyelet = new THREE.Mesh(new THREE.TorusGeometry(.012, .004, 8, 22), brass);
    eyelet.position.set(x, -.103, 0);
    fireflies.add(eyelet);
  }
  const jarProfile = [[0, -.233], [.084, -.233], [.099, -.228], [.117, -.214], [.124, -.199], [.124, -.066],
    [.121, -.050], [.109, -.031], [.087, -.020], [.085, 0]];
  const jarGlass = new THREE.MeshPhysicalMaterial({ color: '#a7ac6b', emissive: '#5a481d', emissiveIntensity: .24,
    transparent: true, opacity: .41, depthWrite: false, roughness: .16, clearcoat: .92, clearcoatRoughness: .16 });
  jarGlass.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float glassEdge = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
      diffuseColor.a = mix(.14, .70, glassEdge);
      outgoingLight += vec3(.12, .087, .033) * glassEdge;
      #include <opaque_fragment>`);
  };
  const jar = new THREE.Mesh(new THREE.LatheGeometry(jarProfile.map(([r, y]) => new THREE.Vector2(r, y)), 56), jarGlass);
  jar.position.y = -.132;
  const glassEdge = new THREE.MeshPhysicalMaterial({ color: '#87935d', roughness: .25, clearcoat: .7 });
  for (const [r, y] of [[.092, -.151], [.111, -.356]]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, .007, 10, 48), glassEdge);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = y;
    fireflies.add(ring);
  }
  const bottomGlass = new THREE.Mesh(new THREE.CylinderGeometry(.114, .108, .014, 44), glassEdge);
  bottomGlass.position.y = -.357;
  fireflies.add(jarBail, lid, jar, bottomGlass);
  const bugMaterial = new THREE.MeshBasicMaterial({ color: '#fff3ba', toneMapped: false });
  const bugGlow = glowTexture('rgba(255,215,107,.85)', 'rgba(255,183,49,.24)'); bugGlow.userData.owned = 'view';
  const bugs = [new THREE.Vector3(-.052, -.218, .038), new THREE.Vector3(.052, -.252, .049), new THREE.Vector3(-.013, -.304, .069)]
    .map((origin) => {
      const bug = new THREE.Group();
      const core = new THREE.Mesh(new THREE.SphereGeometry(.012, 14, 10), bugMaterial);
      const glimmer = new THREE.Sprite(new THREE.SpriteMaterial({
        map: bugGlow, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
      }));
      glimmer.scale.setScalar(.094);
      bug.add(core, glimmer);
      bug.position.copy(origin);
      fireflies.add(bug);
      return { bug, origin };
    });

  const paper = new THREE.Group();
  const handle = new THREE.Mesh(new THREE.TorusGeometry(.066, .010, 12, 34), brass);
  handle.position.y = -.064;
  const paperGeometry = new THREE.SphereGeometry(1, 96, 40);
  const vertices = paperGeometry.attributes.position;
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i), z = vertices.getZ(i);
    const fluting = 1 + .054 * Math.cos(Math.atan2(x, z) * 12);
    vertices.setXYZ(i, x * .129 * fluting, vertices.getY(i) * .115, z * .129 * fluting);
  }
  paperGeometry.computeVertexNormals();
  const paperMaterial = new THREE.MeshPhysicalMaterial({ color: '#b7453e', roughness: .96, sheen: .10 });
  paperMaterial.onBeforeCompile = (shader) => {
    shader.vertexShader = 'varying vec3 lanternPaperPosition;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n lanternPaperPosition = position;');
    shader.fragmentShader = 'varying vec3 lanternPaperPosition;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `
      #include <emissivemap_fragment>
      float lanternHeat = exp(-pow((lanternPaperPosition.y + .025) / .072, 2.0));
      float lanternPleats = .78 + .22 * cos(12.0 * atan(lanternPaperPosition.x, lanternPaperPosition.z));
      totalEmissiveRadiance += mix(vec3(.22, .027, .016), vec3(.88, .27, .067), lanternHeat) * lanternPleats;
    `);
  };
  const shade = new THREE.Mesh(paperGeometry, paperMaterial);
  shade.position.y = -.242;
  paper.add(handle, shade);
  for (const [r, y] of [[.081, -.139], [.074, -.342]]) {
    const trim = new THREE.Mesh(new THREE.CylinderGeometry(r, r + .003, .027, 36), brass);
    trim.position.y = y;
    const lip = new THREE.Mesh(new THREE.TorusGeometry(r - .002, .006, 10, 42), metal);
    lip.rotation.x = Math.PI / 2;
    lip.position.y = y - .014;
    paper.add(trim, lip);
  }

  const fanous = buildFanous(brass, metal, glassTex);
  moon.visible = fireflies.visible = paper.visible = fanous.visible = false;
  g.add(classic, moon, fireflies, paper, fanous, halo, light);
  g.traverse((n) => { n.userData.styleSkip = true; });
  return { group: g, light, flame, halo, classic, moon, fireflies, paper, fanous, bugs, bugGlow, glassTex };
}
