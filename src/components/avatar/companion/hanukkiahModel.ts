import * as THREE from 'three';

export function buildHanukkiah(flameHalo: THREE.Texture) {
  const group = new THREE.Group();
  const brass = new THREE.MeshPhysicalMaterial({ color: '#b88748', metalness: 0.72, roughness: 0.3, clearcoat: 0.25 });
  const edge = new THREE.MeshStandardMaterial({ color: '#dfb16c', metalness: 0.64, roughness: 0.28 });
  const wax = new THREE.MeshPhysicalMaterial({ color: '#efddb2', roughness: 0.63, sheen: 0.26 });
  const soot = new THREE.MeshStandardMaterial({ color: '#55391f' });
  const lathe = (profile: number[][], material: THREE.Material) => new THREE.Mesh(
    new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 36), material,
  );

  group.add(lathe([
    [0, .007], [.225, .007], [.240, .025], [.232, .050], [.186, .057], [.169, .076],
    [.116, .089], [.082, .113], [.054, .218], [.073, .248], [.073, .269], [.056, .281],
    [.043, .325], [.034, .57], [.035, .72], [.046, .752], [0, .755],
  ], brass));
  for (const [r, y] of [[.225, .052], [.169, .076], [.072, .250], [.050, .218]]) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(r, .006, 8, 44), edge);
    band.rotation.x = Math.PI / 2;
    band.position.y = y;
    group.add(band);
  }

  const haloMaterial = new THREE.SpriteMaterial({
    map: flameHalo, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const sockets = [-4, -3, -2, -1, 0, 1, 2, 3, 4].map((column) => {
    const x = column * .148;
    const y = column === 0 ? .752 : .59;
    if (column) {
      const arm = new THREE.CubicBezierCurve3(
        new THREE.Vector3(0, .28 + (.045 * (4 - Math.abs(column))), 0),
        new THREE.Vector3(x * .78, .30 + (.037 * (4 - Math.abs(column))), 0),
        new THREE.Vector3(x, y - .17, 0),
        new THREE.Vector3(x, y, 0),
      );
      group.add(new THREE.Mesh(new THREE.TubeGeometry(arm, 36, .020, 12), brass));
    }
    const cup = lathe([[.019, 0], [.035, .014], [.048, .029], [.056, .041], [.054, .055], [.039, .058], [.033, .041], [0, .029]], edge);
    cup.position.set(x, y - .012, 0);
    group.add(cup);

    const candle = new THREE.Group();
    candle.position.set(x, y + .034, 0);
    const taper = lathe([[0, 0], [.025, 0], [.025, .126], [.021, .149], [.017, .153], [0, .149]], wax);
    const wick = new THREE.Mesh(new THREE.CylinderGeometry(.0028, .0028, .02, 8), soot);
    wick.position.y = .157;
    const outer = new THREE.Mesh(new THREE.SphereGeometry(.021, 16, 12),
      new THREE.MeshBasicMaterial({ color: '#ff9a41', toneMapped: false }));
    outer.scale.set(.83, 1.65, .74);
    outer.position.set(.004, .187, 0);
    const hot = new THREE.Mesh(new THREE.SphereGeometry(.014, 14, 12),
      new THREE.MeshBasicMaterial({ color: '#fff0b0', toneMapped: false }));
    hot.scale.y = 1.45;
    hot.position.set(.002, .179, .011);
    const halo = new THREE.Sprite(haloMaterial);
    halo.scale.setScalar(.14);
    halo.position.y = .184;
    candle.add(taper, wick, outer, hot, halo);
    group.add(candle);
    return { column, candle, outer, hot, halo };
  });
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
      obj.castShadow = obj.receiveShadow = true;
    }
  });
  const light = new THREE.PointLight('#ffc17a', 0, 2, 1.8);
  light.position.set(0, .88, .29);
  group.add(light);

  let count = 0;
  return {
    group,
    setCandles(candles: number) {
      count = Math.max(0, Math.min(8, candles));
      for (const { column, candle } of sockets) candle.visible = column === 0 || (column > 0 ? 5 - column : 4 - column) <= count;
    },
    animate(time: number, still: boolean) {
      for (const [i, { outer, hot, halo }] of sockets.entries()) {
        const flicker = still ? 0 : .11 * Math.sin(time * 8 + i * 2.1) + .05 * Math.sin(time * 13.1 - i * 1.4);
        outer.scale.y = 1.65 + flicker;
        hot.scale.y = 1.45 + flicker;
        outer.rotation.z = flicker * .55;
        halo.scale.setScalar(.14 + flicker * .15);
      }
      light.intensity = .37 + count * .065 + (still ? 0 : Math.sin(time * 5.7) * .072);
    },
  };
}
