/**
 * Things a character can do, for any app that has one on screen: wave, cheer, dance, sit, yawn and more.
 * Each move only says what changes from standing, on the character's own parameters (Companion.p) plus the
 * few joints that have none (feet, arms forward and back, a turn of the whole body).
 *
 *   doMove(companion, 'wave', secondsSinceItStarted)   every frame; false once it is over
 */
export interface MovePose {
  /** Values for Companion.p */
  p?: Record<string, number>;
  /** Arms forward (+) and back (-), in radians: left, right */
  reach?: [number, number];
  /** Each foot: how high, how far forward, and toes up, in body units and radians: left, right */
  feet?: [Step, Step];
  /** A turn of the whole body, in radians */
  spin?: number;
}
type Step = { up?: number; forward?: number; toes?: number; out?: number };
export interface Move {
  name: string;
  /** How long one round takes */
  seconds: number;
  /** Goes on until something else is asked for */
  loop?: boolean;
  /** k: 0 to 1 through the move; t: seconds; H: the body's height */
  at(k: number, t: number, H: number): MovePose;
}

/** Standing at ease */
export const REST_POSE: Readonly<Record<string, number>> = {
  lean: 0, tilt: 0, yaw: 0, faceYaw: 0, facePitch: 0, squash: 1, hop: 0, sleep: 0, earPerk: 0, earDroop: 0, earTwitch: 0,
  browRaise: 0.6, browTilt: 0, eyeOpen: 1, eyeScale: 1, gazeX: 0, gazeY: 0, happy: 0, armL: 0, armR: 0, chin: 0,
  mouthOpen: 0, mouthWidth: 1, mouthRound: 0, smile: 0.85, mouthShift: 0, think: 0,
};

const { sin, cos, PI, abs, max, min } = Math;
const TAU = PI * 2;
const ease = (x: number) => { const v = min(1, max(0, x)); return v * v * (3 - 2 * v); };
/** Rises at the start, falls at the end, so a move begins and ends standing */
const span = (k: number, edge = 0.18) => ease(k / edge) * ease((1 - k) / edge);
const glad = { smile: 1, mouthOpen: 0.22, eyeScale: 1.03 };

const MOVE_LIST = {
  wave: { name: 'Wave', seconds: 1.9, at: (k) => { const s = span(k); return { p: { ...glad, smile: 0.85 + 0.15 * s, mouthOpen: 0.25 * s, armR: s * (1.8 + 0.42 * sin(k * TAU * 3.5)), tilt: -0.07 * s, faceYaw: 0.06 * s, earPerk: 0.4 * s } }; } },
  cheer: { name: 'Cheer', seconds: 1.5, at: (k, _t, H) => { const s = span(k), j = abs(sin(k * PI * 3)); return { p: { ...glad, happy: s, mouthOpen: 0.55 * s, armL: s * (1.75 + 0.35 * j), armR: s * (1.75 + 0.35 * j), hop: 0.13 * H * j * s, squash: 1 + s * (0.09 * j - 0.05), earPerk: s }, feet: [{ up: 0.13 * H * j * s }, { up: 0.13 * H * j * s }] }; } },
  clap: { name: 'Clap', seconds: 1.8, at: (k) => { const s = span(k), c = 0.5 + 0.5 * cos(k * TAU * 6); return { p: { ...glad, happy: 0.9 * s, mouthOpen: 0.35 * s, armL: s * (0.55 - 0.38 * c), armR: s * (0.55 - 0.38 * c), squash: 1 - 0.025 * s * c, tilt: 0.04 * s * sin(k * TAU * 1.5) }, reach: [1.25 * s, 1.25 * s] }; } },
  dance: { name: 'Dance', seconds: 2.4, loop: true, at: (_k, t, H) => { const b = (t / 0.6) * PI, side = sin(b), beat = abs(cos(b)); return { p: { ...glad, happy: 1, mouthOpen: 0.3, tilt: 0.15 * side, yaw: 0.22 * sin(b / 2), hop: 0.035 * H * beat, squash: 0.95 + 0.085 * beat, armL: 0.9 + 0.7 * side, armR: 0.9 - 0.7 * side, earTwitch: 0.7 * side }, feet: [{ up: 0.09 * H * max(0, side), toes: 0.3 * max(0, side) }, { up: 0.09 * H * max(0, -side), toes: 0.3 * max(0, -side) }] }; } },
  twirl: { name: 'Twirl', seconds: 1.2, at: (k, _t, H) => { const s = span(k, 0.25), j = sin(k * PI); return { spin: TAU * ease(k), p: { ...glad, happy: 0.7 * s, mouthOpen: 0.4 * s, armL: 1.35 * s, armR: 1.35 * s, hop: 0.07 * H * j, squash: 1 + 0.06 * j }, feet: [{ up: 0.07 * H * j }, { up: 0.07 * H * j }] }; } },
  jump: { name: 'Jump', seconds: 0.95, at: (k, _t, H) => { const crouch = ease(k / 0.18) * (1 - ease((k - 0.18) / 0.1)), air = k > 0.22 && k < 0.8 ? sin(((k - 0.22) / 0.58) * PI) : 0, land = ease((k - 0.78) / 0.05) * (1 - ease((k - 0.86) / 0.14)); return { p: { ...glad, mouthOpen: 0.45 * air, hop: 0.42 * H * air, squash: 1 - 0.17 * crouch + 0.1 * air - 0.14 * land, armL: 1.8 * air + 0.3 * crouch, armR: 1.8 * air + 0.3 * crouch, earPerk: air - 0.4 * crouch, eyeScale: 1 + 0.06 * air }, feet: [{ up: 0.40 * H * air, toes: -0.35 * air }, { up: 0.40 * H * air, toes: -0.35 * air }], reach: [-0.6 * crouch, -0.6 * crouch] }; } },
  nod: { name: 'Nod yes', seconds: 1.1, at: (k) => { const s = span(k); const n = max(0, sin(k * TAU * 2)); return { p: { smile: 0.95, facePitch: -0.10 * n * s, lean: 0.07 * n * s, happy: 0.3 * s, earPerk: 0.3 * n * s } }; } },
  no: { name: 'Shake no', seconds: 1.2, at: (k) => { const s = span(k), n = sin(k * TAU * 2.5); return { p: { faceYaw: 0.34 * n * s, tilt: 0.02 * n * s, smile: 0.85 - 0.75 * s, browRaise: 0.6 - 0.5 * s, earTwitch: 0.4 * n * s } }; } },
  think: { name: 'Think', seconds: 3, loop: true, at: (_k, t) => ({ p: { chin: 1, think: 1, gazeX: 0.45, gazeY: 0.6 + 0.1 * sin(t * 1.3), browRaise: 0.9, browTilt: 0.5, smile: 0.35, tilt: 0.06, mouthShift: 0.02 } }) },
  laugh: { name: 'Laugh', seconds: 1.7, at: (k) => { const s = span(k), h = abs(sin(k * TAU * 4)); return { p: { happy: s, smile: 1, mouthOpen: s * (0.45 + 0.25 * h), lean: -0.10 * s, squash: 1 - 0.035 * h * s, armL: 0.35 * s, armR: 0.35 * s, earDroop: 0.25 * s }, reach: [0.7 * s, 0.7 * s] }; } },
  shy: { name: 'Shy', seconds: 2.2, at: (k, t) => { const s = span(k, 0.25); return { p: { tilt: 0.10 * s, faceYaw: -0.24 * s, facePitch: -0.05 * s, gazeX: 0.5 * s, gazeY: -0.5 * s, smile: 0.7, armL: 0.12 * s, armR: 0.12 * s, earDroop: 0.8 * s, browTilt: -0.4 * s, yaw: 0.10 * s * sin(t * 2.2) }, reach: [1.05 * s, 1.05 * s], feet: [{}, { toes: 0.3 * s * max(0, sin(t * 5)), out: 0.12 * s }] }; } },
  surprised: { name: 'Surprised', seconds: 1.3, at: (k, _t, H) => { const s = span(k, 0.12), j = k < 0.3 ? sin((k / 0.3) * PI) : 0; return { p: { eyeScale: 1 + 0.14 * s, browRaise: 0.6 + 0.8 * s, mouthOpen: 0.5 * s, mouthRound: 0.95 * s, smile: 0.85 - 0.8 * s, armL: 1.1 * s, armR: 1.1 * s, hop: 0.09 * H * j, squash: 1 + 0.07 * j, lean: -0.09 * s, earPerk: s }, feet: [{ up: 0.09 * H * j }, { up: 0.09 * H * j }] }; } },
  yawn: { name: 'Yawn', seconds: 2.6, at: (k) => { const s = span(k, 0.35); return { p: { eyeOpen: 1 - s, mouthOpen: 0.75 * s, mouthRound: 0.75 * s, smile: 0.4, lean: -0.12 * s, squash: 1 + 0.045 * s, armL: 0.25 * s, armR: 1.9 * s, earDroop: 0.6 * s, browRaise: 0.6 + 0.5 * s } }; } },
  stretch: { name: 'Stretch', seconds: 2.2, at: (k, t) => { const s = span(k, 0.3); return { p: { squash: 1 + 0.10 * s, armL: 2.35 * s, armR: 2.35 * s, happy: 0.9 * s, smile: 0.9, tilt: 0.07 * s * sin(t * 3), earPerk: 0.8 * s } }; } },
  bow: { name: 'Bow', seconds: 1.7, at: (k) => { const s = span(k, 0.35); return { p: { lean: 0.27 * s, happy: 0.7 * s, smile: 0.95, armL: 0.7 * s, armR: 0.12 * s, earDroop: 0.5 * s }, reach: [-0.5 * s, 0.9 * s] }; } },
  stomp: { name: 'Stomp', seconds: 1.4, at: (k, _t, H) => { const s = span(k, 0.12), a = max(0, sin(k * TAU * 3)), b = max(0, -sin(k * TAU * 3)); return { p: { smile: 0.1, browRaise: 0.1, browTilt: 0, tilt: 0.09 * s * (b - a), squash: 1 - 0.03 * s, armL: 0.55 * s, armR: 0.55 * s, mouthWidth: 0.8 }, feet: [{ up: 0.10 * H * a * s, toes: 0.25 * a * s }, { up: 0.10 * H * b * s, toes: 0.25 * b * s }], reach: [0.5 * s * (a - b), 0.5 * s * (b - a)] }; } },
  sit: { name: 'Sit', seconds: 2, loop: true, at: (_k, t) => { const s = ease(t / 0.35); return { p: { ...glad, mouthOpen: 0.05, squash: 1 - 0.05 * s, lean: -0.05 * s, tilt: 0.025 * sin(t * 1.4), armL: 0.3 * s, armR: 0.3 * s }, feet: [{ forward: 0.17 * s, up: 0.05 * s + 0.02 * s * max(0, sin(t * 3)), toes: 1.05 * s, out: 0.10 * s }, { forward: 0.17 * s, up: 0.05 * s + 0.02 * s * max(0, -sin(t * 3)), toes: 1.05 * s, out: 0.10 * s }] }; } },
  sleep: { name: 'Sleep', seconds: 4, loop: true, at: (_k, t) => { const s = ease(t / 0.8); return { p: { sleep: s, eyeOpen: 1 - s, mouthWidth: 0.6, mouthOpen: s * (0.05 + 0.04 * sin(t * 1.4)), mouthRound: 0.6 * s, tilt: 0.09 * s, lean: 0.05 * s, browRaise: 0.4 } }; } },
} satisfies Record<string, Move>;
export type MoveId = keyof typeof MOVE_LIST;
export const MOVES: Readonly<Record<MoveId, Move>> = MOVE_LIST;

interface Joint { position: { copy(v: unknown): unknown; x: number; y: number; z: number }; rotation: { copy(v: unknown): unknown; x: number; y: number; z: number } }
export interface MovableCompanion {
  p: Record<string, number>;
  shape: { H: number };
  arms: Array<{ pv: Joint; side: number }>;
  feetGroup: { children: unknown[] };
  feetRest: Array<{ position: unknown; rotation: unknown }>;
  root: { rotation: { y: number } };
  pose(t: number): void;
}

/** Feet back where they stand */
export function resetFeet(c: MovableCompanion): void {
  (c.feetGroup.children as Joint[]).forEach((foot, i) => {
    const rest = c.feetRest[i];
    if (!rest) return;
    foot.position.copy(rest.position);
    foot.rotation.copy(rest.rotation);
  });
}

/**
 * Put the character in a move, t seconds after it began; `clock` keeps the breathing going between moves.
 * Returns false once the move is over (a looping one goes on until you stop calling it).
 */
export function doMove(c: MovableCompanion, id: MoveId, t: number, clock = t): boolean {
  const move = MOVES[id];
  const over = !move.loop && t >= move.seconds;
  const k = move.loop ? (t % move.seconds) / move.seconds : min(1, t / move.seconds);
  const pose = over ? {} : move.at(k, t, c.shape.H);
  Object.assign(c.p, REST_POSE, pose.p);
  c.pose(clock);
  resetFeet(c);
  if (pose.spin) c.root.rotation.y += pose.spin;
  if (pose.reach) for (const a of c.arms) a.pv.rotation.x -= pose.reach[a.side < 0 ? 0 : 1];
  if (pose.feet) {
    // the body's hop already carries the feet (they hang from the same root), so a step is what is left above it
    (c.feetGroup.children as Joint[]).forEach((foot, i) => {
      const step: Step = pose.feet![i] ?? {};
      foot.position.y += max(0, (step.up ?? 0) - (c.p.hop || 0));
      foot.position.z += step.forward ?? 0;
      foot.rotation.x -= step.toes ?? 0;
      foot.rotation.y += (i ? 1 : -1) * (step.out ?? 0);
    });
  }
  return !over;
}
