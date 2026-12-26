// Home: hollo-engine, characters/moves.ts. Change it there; the app and the games bring it over.
// (c) 2026 The Hollo authors. All rights reserved: see LICENSE-CHARACTERS.md in Hollo.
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
  /** A hand laid on the body or held in front of it (Companion.touch): left, right */
  hands?: [Touch | null, Touch | null];
  /** Each foot: how high, how far forward, and toes up, in body units and radians: left, right */
  feet?: [Step, Step];
  /** A turn of the whole body, in radians */
  spin?: number;
  /** The whole body goes over round its middle, in radians: forward (+) or back (-), and onto its left (+) or right (-) side */
  over?: Over;
}
/** phi: round the body from the middle of the front, in radians; y: in body heights, or a place of the face; k: how much of the way */
export interface Touch { phi: number; y: number | 'mouth' | 'cheek'; up?: number; off?: number; k?: number; meet?: boolean }
export type Over = { flip?: number; roll?: number };
type Step = { up?: number; forward?: number; toes?: number; out?: number };
export interface Move {
  name: string;
  /** How long one round takes */
  seconds: number;
  /** Goes on until something else is asked for */
  loop?: boolean;
  /**
   * 'air': made for the middle of a jump or a fall, so it brings no height of its own.
   * 'go': made for a character on the way; the app moves it along, about its own height for each round.
   */
  when?: 'air' | 'go';
  /** k: 0 to 1 through the move; t: seconds; H: the body's height */
  at(k: number, t: number, H: number): MovePose;
}

/** Standing at ease */
export const REST_POSE: Readonly<Record<string, number>> = {
  lean: 0, tilt: 0, yaw: 0, faceYaw: 0, facePitch: 0, squash: 1, hop: 0, sleep: 0, earPerk: 0, earDroop: 0, earTwitch: 0,
  browRaise: 0.6, browTilt: 0, eyeOpen: 1, eyeScale: 1, gazeX: 0, gazeY: 0, happy: 0, armL: 0, armR: 0, chin: 0,
  mouthOpen: 0, mouthWidth: 1, mouthRound: 0, smile: 0.85, mouthShift: 0, think: 0, armUp: 0, earFold: 0, raiseL: 0, raiseR: 0,
};

const { sin, cos, PI, abs, max, min } = Math;
const TAU = PI * 2;
const ease = (x: number) => { const v = min(1, max(0, x)); return v * v * (3 - 2 * v); };
/** Rises at the start, falls at the end, so a move begins and ends standing */
const span = (k: number, edge = 0.18) => ease(k / edge) * ease((1 - k) / edge);
/** A turn that starts and ends softly but is quick in between, like a body let go in the air */
const whirl = (u: number) => { const v = min(1, max(0, u)); return v - (0.7 * sin(v * TAU)) / TAU; };
/** How much higher the middle of the body has to be, for it to roll on the ground and not through it */
const rolling = (a: number, H: number) => H * (0.1 * abs(sin(a)) + 0.02 * cos(a) - 0.02);
/** Curled up: hands and feet in, eyes shut with joy */
const tuck = (s: number) => ({ squash: 1 - 0.1 * s, armL: 0.45 * s, armR: 0.45 * s, happy: s, smile: 1, mouthOpen: 0.35 * s, earFold: s });
const feetIn = (H: number, s: number, hop = 0): [Step, Step] => { const f = { up: hop + 0.05 * H * s, forward: 0.09 * H * s, toes: 0.7 * s }; return [f, f]; };
/** Crouch, fly and land, for everything that starts and ends on the ground */
const leap = (k: number, up = 0.2, down = 0.8) => ({
  crouch: ease(k / (up * 0.75)) * (1 - ease((k - up * 0.75) / (up * 0.35))),
  u: min(1, max(0, (k - up) / (down - up))),
  air: k > up && k < down ? sin(((k - up) / (down - up)) * PI) : 0,
  land: ease((k - down + 0.02) / 0.05) * (1 - ease((k - down - 0.05) / (1 - down - 0.05))),
});
const over = (dir: 1 | -1, high: number) => (k: number, _t: number, H: number): MovePose => {
  const { crouch, u, air, land } = leap(k), s = sin(PI * min(1, max(0, (u - 0.05) / 0.9))) ** 0.6, hop = high * H * air, curl = tuck(s);
  return {
    p: { ...curl, hop, squash: 1 - 0.2 * crouch + 0.06 * air - 0.12 * s - 0.17 * land, armL: 1.5 * air * (1 - s) + 0.45 * s + 0.5 * land, armR: 1.5 * air * (1 - s) + 0.45 * s + 0.5 * land, lean: 0.1 * dir * crouch, happy: max(s, ease((k - 0.85) / 0.05) * ease((1 - k) / 0.08)) },
    reach: [-0.8 * crouch + 1.1 * s, -0.8 * crouch + 1.1 * s], feet: feetIn(H, s, hop), over: { flip: dir * TAU * whirl(u) },
  };
};
const airborne = (k: number) => sin(PI * k) ** 0.6;
const glad = { smile: 1, mouthOpen: 0.22, eyeScale: 1.03 };

/** The same for both hands, on either side of the middle */
const both = (phi: number, y: Touch['y'], k: number, more: Partial<Touch> = {}): [Touch, Touch] => [{ phi: -phi, y, k, ...more }, { phi, y, k, ...more }];

const MOVE_LIST = {
  wave: { name: 'Wave', seconds: 1.9, at: (k) => { const s = span(k), w = sin(k * TAU * 3.5); return { p: { ...glad, smile: 0.85 + 0.15 * s, mouthOpen: 0.25 * s, armL: 0.12 * s, armR: s * (2.1 + 0.38 * w), raiseR: 0.62 * s, tilt: -0.08 * s + 0.012 * w * s, faceYaw: 0.06 * s, earPerk: 0.4 * s, squash: 1 + 0.02 * s } }; } },
  cheer: { name: 'Cheer', seconds: 1.5, at: (k, _t, H) => { const s = span(k), j = abs(sin(k * PI * 3)); return { p: { ...glad, happy: s, mouthOpen: 0.55 * s, armL: s * (1.95 + 0.35 * j), armR: s * (1.95 + 0.35 * j), armUp: 0.6 * s, hop: 0.13 * H * j * s, squash: 1 + s * (0.09 * j - 0.05), earPerk: s }, feet: [{ up: 0.13 * H * j * s, toes: -0.3 * j * s }, { up: 0.13 * H * j * s, toes: -0.3 * j * s }] }; } },
  clap: { name: 'Clap', seconds: 1.8, at: (k) => { const s = span(k, 0.14), c = 0.5 + 0.5 * cos(k * TAU * 6), open = (1 - c) * 0.30; return { p: { ...glad, happy: 0.9 * s, mouthOpen: 0.35 * s, squash: 1 - 0.03 * s * c, tilt: 0.04 * s * sin(k * TAU * 1.5), earPerk: 0.3 * s * c }, hands: both(0.055 + open, 0.40, s, { off: 0.17, meet: true }) }; } },
  dance: { name: 'Dance', seconds: 2.4, loop: true, at: (_k, t, H) => { const b = (t / 0.6) * PI, side = sin(b), beat = abs(cos(b)); return { p: { ...glad, happy: 1, mouthOpen: 0.3, tilt: 0.15 * side, yaw: 0.22 * sin(b / 2), hop: 0.035 * H * beat, squash: 0.95 + 0.085 * beat, armL: 0.9 + 0.7 * side, armR: 0.9 - 0.7 * side, earTwitch: 0.7 * side }, feet: [{ up: 0.09 * H * max(0, side), toes: 0.3 * max(0, side) }, { up: 0.09 * H * max(0, -side), toes: 0.3 * max(0, -side) }] }; } },
  twirl: { name: 'Twirl', seconds: 1.2, at: (k, _t, H) => { const s = span(k, 0.25), j = sin(k * PI); return { spin: TAU * ease(k), p: { ...glad, happy: 0.7 * s, mouthOpen: 0.4 * s, armL: 1.35 * s, armR: 1.35 * s, hop: 0.07 * H * j, squash: 1 + 0.06 * j }, feet: [{ up: 0.07 * H * j }, { up: 0.07 * H * j }] }; } },
  jump: { name: 'Jump', seconds: 0.95, at: (k, _t, H) => { const crouch = ease(k / 0.18) * (1 - ease((k - 0.18) / 0.1)), air = k > 0.22 && k < 0.8 ? sin(((k - 0.22) / 0.58) * PI) : 0, land = ease((k - 0.78) / 0.05) * (1 - ease((k - 0.86) / 0.14)); return { p: { ...glad, mouthOpen: 0.45 * air, hop: 0.42 * H * air, squash: 1 - 0.17 * crouch + 0.1 * air - 0.14 * land, armL: 1.8 * air + 0.3 * crouch, armR: 1.8 * air + 0.3 * crouch, earPerk: air - 0.4 * crouch, eyeScale: 1 + 0.06 * air }, feet: [{ up: 0.40 * H * air, toes: -0.35 * air }, { up: 0.40 * H * air, toes: -0.35 * air }], reach: [-0.6 * crouch, -0.6 * crouch] }; } },
  nod: { name: 'Nod yes', seconds: 1.1, at: (k) => { const s = span(k); const n = max(0, sin(k * TAU * 2)); return { p: { smile: 0.95, facePitch: -0.10 * n * s, lean: 0.07 * n * s, happy: 0.3 * s, earPerk: 0.3 * n * s } }; } },
  no: { name: 'Shake no', seconds: 1.2, at: (k) => { const s = span(k), n = sin(k * TAU * 2.5); return { p: { faceYaw: 0.34 * n * s, tilt: 0.02 * n * s, smile: 0.85 - 0.75 * s, browRaise: 0.6 - 0.5 * s, earTwitch: 0.4 * n * s } }; } },
  think: { name: 'Think', seconds: 3, loop: true, at: (_k, t) => ({ p: { chin: 1, think: 1, gazeX: 0.45, gazeY: 0.6 + 0.1 * sin(t * 1.3), browRaise: 0.9, browTilt: 0.5, smile: 0.35, tilt: 0.06, mouthShift: 0.02 } }) },
  laugh: { name: 'Laugh', seconds: 1.7, at: (k) => { const s = span(k), h = abs(sin(k * TAU * 4)); return { p: { happy: s, smile: 1, mouthOpen: s * (0.45 + 0.25 * h), lean: -0.11 * s, squash: 1 - 0.045 * h * s, earDroop: 0.25 * s }, hands: both(0.42, 0.30, s, { up: 0.02 * h, off: 0.03 }) }; } },
  shy: { name: 'Shy', seconds: 2.2, at: (k, t) => { const s = span(k, 0.25), w = sin(t * 5.5); return { p: { tilt: 0.10 * s, faceYaw: -0.24 * s, facePitch: -0.05 * s, gazeX: 0.5 * s, gazeY: -0.5 * s, smile: 0.7, earDroop: 0.8 * s, browTilt: -0.4 * s, yaw: 0.10 * s * sin(t * 2.2) }, hands: both(0.10 + 0.05 * max(0, w), 0.33, s, { off: 0.07 }), feet: [{}, { toes: 0.3 * s * max(0, sin(t * 5)), out: 0.12 * s }] }; } },
  surprised: { name: 'Surprised', seconds: 1.3, at: (k, _t, H) => { const s = span(k, 0.12), j = k < 0.3 ? sin((k / 0.3) * PI) : 0; return { p: { eyeScale: 1 + 0.14 * s, browRaise: 0.6 + 0.8 * s, mouthOpen: 0.5 * s, mouthRound: 0.95 * s, smile: 0.85 - 0.8 * s, hop: 0.09 * H * j, squash: 1 + 0.07 * j, lean: -0.09 * s, earPerk: s }, hands: both(0.60, 'cheek', s, { up: -0.03, off: 0.035 }), feet: [{ up: 0.09 * H * j }, { up: 0.09 * H * j }] }; } },
  yawn: { name: 'Yawn', seconds: 2.6, at: (k) => { const s = span(k, 0.35), pat = sin(k * TAU * 5) * s; return { p: { eyeOpen: 1 - s, mouthOpen: 0.75 * s, mouthRound: 0.75 * s, smile: 0.4, lean: -0.12 * s, squash: 1 + 0.045 * s, armL: 0.35 * s, earDroop: 0.6 * s, browRaise: 0.6 + 0.5 * s }, hands: [null, { phi: 0.13, y: 'mouth', up: -0.10, off: 0.09 + 0.03 * pat, k: s }] }; } },
  stretch: { name: 'Stretch', seconds: 2.2, at: (k, t) => { const s = span(k, 0.3), w = sin(t * 3); return { p: { squash: 1 + 0.10 * s, armL: (2.5 + 0.1 * w) * s, armR: (2.5 - 0.1 * w) * s, armUp: 0.85 * s, happy: 0.9 * s, smile: 0.9, tilt: 0.08 * s * w, earPerk: 0.8 * s }, feet: [{ toes: -0.18 * s }, { toes: -0.18 * s }] }; } },
  bow: { name: 'Bow', seconds: 1.7, at: (k) => { const s = span(k, 0.35); return { p: { lean: 0.27 * s, happy: 0.7 * s, smile: 0.95, armL: 0.85 * s, earDroop: 0.5 * s }, reach: [-0.6 * s, 0], hands: [null, { phi: 0.10, y: 0.32, off: 0.03, k: s }] }; } },
  stomp: { name: 'Stomp', seconds: 1.4, at: (k, _t, H) => { const s = span(k, 0.12), a = max(0, sin(k * TAU * 3)), b = max(0, -sin(k * TAU * 3)); return { p: { smile: 0.1, browRaise: 0.1, browTilt: 0, tilt: 0.09 * s * (b - a), squash: 1 - 0.03 * s, armL: 0.55 * s, armR: 0.55 * s, mouthWidth: 0.8 }, feet: [{ up: 0.10 * H * a * s, toes: 0.25 * a * s }, { up: 0.10 * H * b * s, toes: 0.25 * b * s }], reach: [0.5 * s * (a - b), 0.5 * s * (b - a)] }; } },
  sit: { name: 'Sit', seconds: 2, loop: true, at: (_k, t, H) => { const s = ease(t / 0.35), kick = (v: number) => max(0, v) ** 2; return { p: { ...glad, mouthOpen: 0.05, squash: 1 - 0.05 * s, lean: -0.05 * s, tilt: 0.025 * sin(t * 1.4), armL: 0.3 * s, armR: 0.3 * s }, feet: [{ forward: 0.17 * s, up: 0.066 * H * s + 0.05 * s * kick(sin(t * 3)), toes: 1.05 * s - 0.25 * s * kick(sin(t * 3)), out: 0.10 * s }, { forward: 0.17 * s, up: 0.066 * H * s + 0.05 * s * kick(-sin(t * 3)), toes: 1.05 * s - 0.25 * s * kick(-sin(t * 3)), out: 0.10 * s }] }; } },
  sleep: { name: 'Sleep', seconds: 4, loop: true, at: (_k, t) => { const s = ease(t / 0.8); return { p: { sleep: s, eyeOpen: 1 - s, mouthWidth: 0.6, mouthOpen: s * (0.05 + 0.04 * sin(t * 1.4)), mouthRound: 0.6 * s, tilt: 0.09 * s, lean: 0.05 * s, squash: 1 + 0.018 * s * sin(t * 1.4), browRaise: 0.4 }, hands: both(0.24, 0.31, s, { off: 0.03, up: 0.008 * sin(t * 1.4) }) }; } },
  // ---------- acrobatics ----------
  somersault: { name: 'Somersault', seconds: 1.15, at: over(1, 0.78) },
  backflip: { name: 'Backflip', seconds: 1.2, at: over(-1, 0.86) },
  airflip: { name: 'Flip in the air', seconds: 0.6, when: 'air', at: (k, _t, H) => { const s = airborne(k); return { p: tuck(s), reach: [1.1 * s, 1.1 * s], feet: feetIn(H, s), over: { flip: TAU * whirl(k) } }; } },
  airback: { name: 'Backflip in the air', seconds: 0.65, when: 'air', at: (k, _t, H) => { const s = airborne(k); return { p: tuck(s), reach: [1.1 * s, 1.1 * s], feet: feetIn(H, s), over: { flip: -TAU * whirl(k) } }; } },
  airspin: { name: 'Corkscrew', seconds: 0.7, when: 'air', at: (k) => { const s = airborne(k); return { p: { ...glad, happy: s, mouthOpen: 0.5 * s, armL: 1.45 * s, armR: 1.45 * s, squash: 1 + 0.06 * s, earFold: 0.4 * s }, spin: 2 * TAU * whirl(k), over: { roll: 0.3 * s } }; } },
  dive: { name: 'Dive', seconds: 0.5, loop: true, when: 'air', at: (_k, t, H) => {
    // hands swing back, then round and out over the head; the body tips over after them and stretches, the feet kick
    const back = ease(t / 0.12) * (1 - ease((t - 0.12) / 0.16)), swing = ease((t - 0.14) / 0.3), long = ease((t - 0.3) / 0.25), tip = ease((t - 0.12) / 0.75);
    const kick = sin(t * TAU * 4) * long, foot = (v: number): Step => ({ up: -0.05 * H * long, forward: (0.1 * v - 0.03 * long) * H, toes: -1.15 * long - 0.35 * v });
    return {
      p: { smile: 0.75, mouthOpen: 0.3 * back, browRaise: 0.6 - 0.5 * long, browTilt: 0.16 * long, eyeOpen: 1 - 0.12 * long, gazeY: 0.7 * long, facePitch: 0.16 * long,
        armL: 0.9 * back + 2.95 * swing + 0.05 * kick, armR: 0.9 * back + 2.95 * swing - 0.05 * kick, armUp: ease((t - 0.2) / 0.28), squash: 1 - 0.13 * back + 0.15 * long, earFold: long },
      reach: [-1.1 * back, -1.1 * back], feet: [foot(kick), foot(-kick)],
      over: { flip: -0.22 * back + 2.4 * tip + 0.03 * kick, roll: 0.1 * sin(t * 3.2) * long },
    };
  } },
  stroke: { name: 'Swim under water', seconds: 1.5, loop: true, when: 'go', at: (k, t, H) => {
    // glide with the hands ahead, pull them out and back, bring them in under the chin, shoot ahead with a kick
    const on = ease(t / 0.35), pull = ease((k - 0.3) / 0.3), back = ease((k - 0.68) / 0.24), out = pull * (1 - back), under = ease((k - 0.55) / 0.15) * (1 - ease((k - 0.78) / 0.14));
    const legs = ease((k - 0.58) / 0.16) * (1 - ease((k - 0.78) / 0.1)), snap = ease((k - 0.78) / 0.1) * (1 - ease((k - 0.9) / 0.1)), wave = sin(k * TAU);
    const arm = on * (2.95 - 2.3 * out), foot: Step = { up: H * on * (0.07 * legs - 0.05), forward: 0.08 * H * legs, toes: on * (-1.1 + 1.5 * legs), out: on * (0.7 * legs + 0.5 * snap) };
    return {
      p: { smile: 0.95, happy: 0, mouthOpen: 0.08 * out, browRaise: 0.8, eyeScale: 1.05, gazeY: 0.6 * on, facePitch: 0.2 * on, armL: arm, armR: arm, armUp: on * (1 - out), squash: 1 + on * (0.1 - 0.17 * max(legs, 0.6 * out)), earFold: on * (0.9 - 0.4 * legs) },
      reach: [1.25 * under * on, 1.25 * under * on], feet: [foot, foot], over: { flip: on * (1.15 - 0.14 * out + 0.06 * wave) },
    };
  } },
  roll: { name: 'Roll', seconds: 0.62, loop: true, when: 'go', at: (k, t, H) => { const s = ease(t / 0.12), a = TAU * k; return { p: { ...tuck(s), hop: rolling(a, H) }, reach: [1.2 * s, 1.2 * s], feet: feetIn(H, s, rolling(a, H)), over: { flip: a } }; } },
  cartwheel: { name: 'Cartwheel', seconds: 1.15, when: 'go', at: (k, _t, H) => { const s = span(k, 0.2), a = TAU * whirl((k - 0.1) / 0.8), hop = s * (0.07 * H + 0.1 * H * sin(a / 2) ** 2); return { p: { ...glad, happy: s, mouthOpen: 0.45 * s, armL: 1.95 * s, armR: 1.95 * s, hop, earFold: s }, feet: [{ up: hop, out: 0.35 * s }, { up: hop, out: 0.35 * s }], over: { roll: -a } }; } },
  headspin: { name: 'Head spin', seconds: 2.6, at: (k, _t, H) => { const s = ease((k - 0.05) / 0.2) * ease((0.97 - k) / 0.2), spin = TAU * 3 * ease((k - 0.2) / 0.6), kick = sin(k * TAU * 5) * s; return { p: { ...glad, happy: s, mouthOpen: 0.4 * s, hop: H * (0.045 * s + 0.17 * sin(PI * s)), armL: 1.25 * s, armR: 1.25 * s, tilt: 0.06 * sin(k * TAU * 6) * s, earFold: s }, spin, feet: [{ toes: 0.5 * kick, out: 0.4 * s }, { toes: -0.5 * kick, out: 0.4 * s }], over: { flip: PI * s } }; } },
  jacks: { name: 'Star jumps', seconds: 0.9, loop: true, at: (k, _t, H) => { const o = 0.5 - 0.5 * cos(k * TAU * 2), j = abs(sin(k * TAU * 2)); return { p: { ...glad, mouthOpen: 0.3, armL: 0.25 + 2.2 * o, armR: 0.25 + 2.2 * o, armUp: 0.6 * o, hop: 0.11 * H * j, squash: 0.96 + 0.08 * j }, feet: [{ up: 0.11 * H * j, out: 0.5 * o }, { up: 0.11 * H * j, out: 0.5 * o }] }; } },
  // ---------- dances ----------
  floss: { name: 'Floss', seconds: 1.6, loop: true, at: (_k, t) => { const b = t * PI / 0.4, side = Math.tanh(2.2 * sin(b)), front = sin(b / 2) > 0 ? 1 : -1; return { p: { ...glad, happy: 1, tilt: -0.13 * side, yaw: 0.1 * side, armL: 0.55 + 0.6 * side, armR: 0.55 - 0.6 * side, squash: 0.97 + 0.03 * abs(side), mouthWidth: 0.9 }, reach: [0.75 * side * front, 0.75 * side * front], feet: [{ toes: 0.12 * max(0, side) }, { toes: 0.12 * max(0, -side) }] }; } },
  disco: { name: 'Disco', seconds: 1.92, loop: true, at: (k, t, H) => { const right = k < 0.5, u = (k * 2) % 1, point = ease(u / 0.16) * ease((1 - u) / 0.16), beat = abs(sin((t / 0.48) * PI)), up = 0.35 + 1.75 * point, low = 0.35 + 0.45 * point; return { p: { ...glad, happy: 1, mouthOpen: 0.32, armL: right ? low : up, armR: right ? up : low, tilt: (right ? 1 : -1) * 0.13 * point, yaw: (right ? -1 : 1) * 0.22 * point, gazeX: right ? 0.6 : -0.6, hop: 0.02 * H * beat, raiseL: right ? 0 : 0.6 * point, raiseR: right ? 0.6 * point : 0, squash: 0.96 + 0.06 * beat }, feet: right ? [{ toes: 0.35 * beat }, {}] : [{}, { toes: 0.35 * beat }] }; } },
  robot: { name: 'Robot dance', seconds: 3.2, loop: true, at: (k) => { const beats = [[0.3, 1.55, 0.35, 0], [1.55, 0.3, -0.35, 0], [1.55, 1.55, 0, 0.1], [0.3, 0.3, 0.3, -0.1], [2.3, 0.3, -0.2, 0.1], [0.3, 2.3, 0.2, -0.1], [1.55, 1.55, -0.35, 0], [0.9, 0.9, 0, 0]], n = beats.length, i = Math.floor(k * n) % n, e = ease(((k * n) % 1) / 0.28), a = beats[(i + n - 1) % n], b = beats[i], q = a.map((v, j) => v + (b[j] - v) * e), jolt = 0.02 * sin(e * PI * 3) * (1 - e); return { p: { smile: 0.5, mouthWidth: 0.7, browRaise: 0.8, eyeScale: 1.03, armL: q[0] + jolt * 3, armR: q[1] + jolt * 3, yaw: q[2] + jolt, tilt: q[3] + jolt, squash: 1 - 0.03 * sin(e * PI) }, reach: [i % 2 ? 0.9 * e : 0.9 * (1 - e), i % 2 ? 0.9 * (1 - e) : 0.9 * e] }; } },
  moonwalk: { name: 'Moonwalk', seconds: 1.2, loop: true, when: 'go', at: (k, _t, H) => { const s = sin(k * TAU), c = cos(k * TAU), foot = (v: number, lift: number): Step => ({ forward: 0.13 * H * v, toes: -0.55 * max(0, lift), up: 0.045 * H * max(0, lift) }); return { p: { ...glad, happy: 0, mouthOpen: 0.1, lean: 0.1, tilt: 0.035 * s, armL: 0.4, armR: 0.4, hop: 0 }, reach: [0.6 * s, -0.6 * s], feet: [foot(c, s), foot(-c, -s)] }; } },
  // ---------- feelings ----------
  flex: { name: 'So strong', seconds: 2, at: (k) => { const s = span(k, 0.15), b = max(0, sin(k * TAU * 2.5 - 0.6)); return { p: { ...glad, mouthOpen: 0.12, browTilt: 0.1, armL: s * (1.75 + 0.6 * b), armR: s * (1.75 + 0.6 * b), squash: 1 + s * (0.05 * b - 0.01), lean: -0.1 * s } }; } },
  hug: { name: 'Hug', seconds: 2.2, at: (k, t) => { const s = span(k, 0.22), w = sin(t * 3.4); return { p: { happy: s, smile: 1, tilt: 0.09 * s * w, squash: 1 - 0.05 * s, earDroop: 0.35 * s, lean: 0.04 * s, armL: 0.9 * s * (1 - s), armR: 0.9 * s * (1 - s) }, hands: [{ phi: 0.10, y: 0.36, off: 0.085, k: s }, { phi: -0.10, y: 0.31, off: 0.03, k: s }] }; } },
  kiss: { name: 'Blow a kiss', seconds: 1.9, at: (k) => { const hold = ease(k / 0.16) * (1 - ease((k - 0.42) / 0.12)), send = ease((k - 0.42) / 0.12) * ease((1 - k) / 0.2); return { p: { armR: 1.15 * send, mouthRound: 0.9 * hold, mouthOpen: 0.12 * hold, mouthWidth: 1 - 0.45 * hold, smile: 0.85 + 0.15 * send, happy: max(hold, send), lean: 0.09 * send, tilt: 0.06 * (hold + send), earPerk: 0.4 * send, armL: 0.25 * send }, hands: [null, { phi: 0.10 + 0.32 * send, y: 'mouth', up: -0.06 + 0.10 * send, off: 0.07 + 0.22 * send, k: max(hold, send) }] }; } },
} satisfies Record<string, Move>;
export type MoveId = keyof typeof MOVE_LIST;
export const MOVES: Readonly<Record<MoveId, Move>> = MOVE_LIST;

interface Joint { position: { copy(v: unknown): unknown; x: number; y: number; z: number }; rotation: { copy(v: unknown): unknown; x: number; y: number; z: number } }
export interface MovableCompanion {
  p: Record<string, number>;
  shape: { H: number };
  arms: Array<{ pv: Joint; side: number }>;
  hands: Array<Touch | null>;
  feetGroup: { children: unknown[] };
  feetRest: Array<{ position: unknown; rotation: unknown }>;
  root: { position: { x: number; y: number; z: number }; rotation: { x: number; y: number; z: number; order: string }; scale: { y: number }; userData: Record<string, unknown> };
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
 * Turns the whole figure over round its middle. Call it after pose(), and every frame, so that it stands again
 * once a move asks for nothing (`turn` left out).
 */
export function turnOver(c: MovableCompanion, turn?: Over): void {
  const { root } = c, home = root.userData.home as { x: number; z: number } | undefined;
  if (!turn) {
    if (!home) return;
    Object.assign(root.position, home);
    root.rotation.x = root.rotation.z = 0;
    delete root.userData.home;
    return;
  }
  const { x, z } = home ?? (root.userData.home = { x: root.position.x, z: root.position.z }) as { x: number; z: number };
  const { flip = 0, roll = 0 } = turn, yaw = root.rotation.y, middle = (c.shape.H / 2) * root.scale.y;
  root.rotation.order = 'YXZ'; // it goes over the way it looks
  root.rotation.x = flip;
  root.rotation.z = roll;
  // where the turn takes the middle of the body, to bring it back
  const mx = -sin(roll) * middle, my = cos(roll) * cos(flip) * middle, mz = cos(roll) * sin(flip) * middle;
  root.position.x = x - (mx * cos(yaw) + mz * sin(yaw));
  root.position.y += middle - my;
  root.position.z = z - (mz * cos(yaw) - mx * sin(yaw));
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
  c.hands = pose.hands ?? [null, null];
  c.pose(clock);
  resetFeet(c);
  if (pose.spin) c.root.rotation.y += pose.spin;
  turnOver(c, pose.over);
  if (pose.reach) for (const a of c.arms) if (!c.hands[a.side < 0 ? 0 : 1]) a.pv.rotation.x -= pose.reach[a.side < 0 ? 0 : 1];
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
