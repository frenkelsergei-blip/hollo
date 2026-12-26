// Home: hollo-engine, characters/geo.ts. Change it there; the app and the games bring it over.
// (c) 2026 The Hollo authors. All rights reserved: see LICENSE-CHARACTERS.md in Hollo.
/**
 * The round shapes the companion is built from, at a chosen fineness. A figure seen close up is built in
 * full; one of many, far away, is built from far fewer triangles (`new Companion({ detail: 'low' })`).
 * The detail is set for the length of one build, which never pauses, so figures of both kinds can live together.
 */
import * as THREE from 'three';

let detail = 1;
/** 'mid' is a creature of the magnet world close up; 'tiny' one that is drawn in one piece, far away or on a phone */
export type Detail = 'high' | 'mid' | 'low' | 'tiny';
export function setDetail(level: Detail): void {
  detail = { high: 1, mid: 0.6, low: 0.42, tiny: 0.24 }[level];
}
/** How many steps to use where the full figure has n */
export const steps = (n: number, min = 6): number => (detail === 1 ? n : Math.max(Math.min(n, detail < 0.3 ? Math.ceil(min * 0.5) : min), Math.round(n * detail)));

export const sphereGeo = (r = 1, w = 32, h = 16, ...rest: number[]) => new THREE.SphereGeometry(r, steps(w, 10), steps(h, 7), ...rest);
export const torusGeo = (r = 1, tube = 0.4, radial = 12, tubular = 48, arc?: number) => new THREE.TorusGeometry(r, tube, steps(radial, 5), steps(tubular, 14), arc);
export const tubeGeo = (path: THREE.Curve<THREE.Vector3>, along = 64, r = 1, around = 8, closed = false) => new THREE.TubeGeometry(path, along < 3 ? along : steps(along, 12), r, steps(around, 5), closed);
export const capsuleGeo = (r = 1, length = 1, cap = 4, around = 8) => new THREE.CapsuleGeometry(r, length, steps(cap, 3), steps(around, 7));
export const latheGeo = (points: THREE.Vector2[], around = 12, ...rest: number[]) => new THREE.LatheGeometry(points, steps(around, 20), ...rest);
/** How fine this build is: 1 in full, less for figures that are far away */
export const fineness = (): number => detail;
