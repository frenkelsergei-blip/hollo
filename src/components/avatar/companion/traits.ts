// Home: hollo-engine, characters/traits.ts. Change it there; the app and the games bring it over.
// (c) 2026 The Hollo authors. All rights reserved: see LICENSE-CHARACTERS.md in Hollo.
/**
 * How a figure is built beyond its body: hair, horns, a tail, a nose, teeth, cheeks, lids and brows, and more ears, patterns and eyes.
 * They were first made in Hollo Arena. Saves, accounts and other players send looks by these words, so a word that is here keeps its name.
 * Only words and colours, without drawing: a server can check a look with normalizeCompanion (looks.ts). parts.ts and patterns.ts build what they mean.
 */
type Words = ReadonlyArray<readonly [string, string]>;

/** New rows of a look. The first word of a row is what a figure has when nobody chose, and may be left out of a look. */
export const COMPANION_PARTS = {
  hair: [['none', 'None'], ['tuft', 'Tuft'], ['swoop', 'Fringe'], ['spikes', 'Spikes'], ['curls', 'Curls'], ['mohawk', 'Mohawk'], ['buns', 'Buns'], ['pigtails', 'Pigtails'], ['long', 'Long hair'], ['flame', 'Flame'], ['mane', 'Mane'], ['braids', 'Plaits'], ['ponytail', 'Ponytail'], ['quills', 'Quills'], ['plumes', 'Plumes']],
  horns: [['none', 'None'], ['imp', 'Little horns'], ['ram', 'Ram'], ['unicorn', 'Unicorn'], ['antlers', 'Antlers'], ['giraffe', 'Giraffe'], ['plates', 'Dinosaur plates'], ['fin', 'Fin']],
  tail: [['none', 'None'], ['puff', 'Puff'], ['cat', 'Cat'], ['fox', 'Fox'], ['lion', 'Lion'], ['curl', 'Curly'], ['dino', 'Dinosaur'], ['imp', 'Imp'], ['fish', 'Fish'], ['bolt', 'Lightning'], ['flow', 'Horse'], ['ringed', 'Ringed']],
  nose: [['none', 'None'], ['dot', 'Button'], ['cat', 'Cat'], ['dog', 'Dog'], ['snout', 'Snout'], ['clown', 'Clown'], ['heart', 'Heart'], ['beak', 'Beak']],
  teeth: [['none', 'None'], ['buck', 'Buck teeth'], ['fangs', 'Fangs'], ['one', 'One tooth']],
  cheeks: [['blush', 'Blush'], ['none', 'None'], ['freckles', 'Freckles'], ['hearts', 'Hearts'], ['stars', 'Stars'], ['stripes', 'Paint stripes'], ['plaster', 'Plaster']],
  lids: [['none', 'Open'], ['lashes', 'Lashes'], ['sleepy', 'Calm'], ['brave', 'Determined']],
  brows: [['plain', 'Plain'], ['thick', 'Thick'], ['thin', 'Thin'], ['none', 'None']],
} as const satisfies Record<string, Words>;

/**
 * More words for rows that COMPANION_OPTIONS (looks.ts) has. They stand apart from it, so that a game whose own screen lists
 * COMPANION_OPTIONS does not suddenly show words it has no name and no picture for.
 */
export const COMPANION_MORE = {
  ears: [['fox', 'Fox'], ['puppy', 'Puppy'], ['elephant', 'Elephant'], ['fins', 'Fins'], ['leaf', 'Leaves'], ['tufts', 'Feather tufts']],
  markings: [['giraffe', 'Giraffe'], ['leopard', 'Leopard'], ['panda', 'Panda'], ['zebra', 'Zebra'], ['stars', 'Stars'], ['hearts', 'Hearts'], ['rainbow', 'Rainbow'], ['splats', 'Paint splats'], ['checks', 'Checks'], ['waves', 'Waves'], ['bolts', 'Lightning'], ['drips', 'Paint drips'], ['camo', 'Camouflage'], ['target', 'Target'], ['capsule', 'Paint ball'], ['feathers', 'Feathers'], ['penguin', 'Penguin'], ['scales', 'Scales']],
  iris: [['rose', 'Pink'], ['sun', 'Gold'], ['slit', 'Reptile'], ['star', 'Star'], ['heart', 'Heart'], ['galaxy', 'Galaxy']],
} as const satisfies Record<string, Words>;

/** Colours of single parts. One that is left out suits the body. markColor also colours the markings that every Hollo figure has. */
export const PART_COLORS = ['hairColor', 'tipColor', 'tieColor', 'hornColor', 'tailColor', 'pawColor', 'earColor', 'noseColor', 'markColor'] as const;

export type PartKey = keyof typeof COMPANION_PARTS;
export const PART_KEYS = Object.keys(COMPANION_PARTS) as PartKey[];
/** What a figure has when nobody chose */
export const PLAIN_PARTS = Object.fromEntries(PART_KEYS.map((k) => [k, COMPANION_PARTS[k][0][0]])) as Record<PartKey, string>;
export const knows = (words: Words, id: unknown): boolean => words.some(([w]) => w === id);

/** Ears at the sides of the head, or none: the top of it is free */
export const LOW_EARS: ReadonlySet<string> = new Set(['none', 'lop', 'puppy', 'elephant', 'fins']);

type Worn = Partial<Record<string, string>>;
/** Hats that leave room for hair: those that are small, hover, or only go round the head */
const OPEN = new Set(['none', 'headphones', 'earmuffs', 'bow', 'crown', 'flower', 'halo', 'sprout', 'wreath', 'boppers', 'unicorn', 'butterflies', 'cloud', 'ufo', 'sweatband', 'sun-visor']);
/** Hats that lie close to the head, so that horns come out through them */
const CLOSE = new Set(['beanie', 'cap', 'mint-bucket', 'baseball', 'beret', 'party', 'helmet', 'hockey-helmet', 'keeper-mask']);
/** How much room the hat leaves: 'all', only 'horns', or 'none' */
export const roomUnder = (head = 'none'): 'all' | 'horns' | 'none' => (!head || OPEN.has(head) ? 'all' : CLOSE.has(head) || head.startsWith('w:') ? 'horns' : 'none');
/** How far hair and horns stand out above the head, in the body's own measure: a halo or a cloud floats above them */
export function standing(look: Worn): number {
  const room = roomUnder(look.head);
  return Math.max(0,
    room === 'none' ? 0 : ({ unicorn: 0.5, antlers: 0.5, giraffe: 0.36, fin: 0.3, imp: 0.24, plates: 0.24 } as Record<string, number>)[look.horns ?? ''] ?? 0,
    room !== 'all' ? 0 : ({ flame: 0.84, spikes: 0.5, mohawk: 0.42, tuft: 0.4, ponytail: 0.26, buns: 0.24, quills: 0.22, plumes: 0.2, curls: 0.18, mane: 0.16 } as Record<string, number>)[look.hair ?? ''] ?? 0);
}
