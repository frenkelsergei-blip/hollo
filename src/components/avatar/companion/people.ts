// Home: hollo-engine, characters/people.ts. Change it there; the app and the games bring it over.
// (c) 2026 The Hollo authors. All rights reserved: see LICENSE-CHARACTERS.md in Hollo.
/**
 * Ready characters. The first of them were made in Hollo Arena; the last eight belong to the paint ball game. Each is only a look: one starts from it and changes whatever one likes.
 * They stand beside the seven of COMPANION_PRESETS (looks.ts) and not among them, so a game shows them when its own screen is ready for them.
 */
import type { CompanionLook } from './types';

type Person = CompanionLook & { preset: string };
const PLAIN = { shape: 'egg', ears: 'bunny', material: 'plush', markings: 'belly', iris: 'ink', head: 'none', face: 'none', neck: 'none' };
/** What they are called in English. Hebrew: src/words/parts.js */
export const PEOPLE_NAMES: Record<string, string> = {
  fox: 'Foxy', lion: 'Leo', dino: 'Dino', uni: 'Melody', drake: 'Draco', panda: 'Bamboo', pig: 'Berry', ele: 'Ellie', shark: 'Sharky', zebra: 'Ziggy', giraffe: 'Gobi', leo: 'Spotty', alien: 'Zuzu', rock: 'Rocky', owl: 'Night', pingu: 'Pingi', deer: 'Fawn', sheep: 'Woolly', yeti: 'Yeti', flame: 'Sparky', doll: 'Sweetie', candy: 'Sugar', paint: 'Blot', hedge: 'Spike', skater: 'Skater',
  pop: 'Pop', drip: 'Drippy', camo: 'Camo', bull: 'Bullseye', bandit: 'Bandit', captain: 'Captain', chameleon: 'Cammy',
};
export const COMPANION_PEOPLE: Record<string, Person> = Object.fromEntries(Object.entries<Partial<CompanionLook> & { color: string }>({
  // animals and other friends, each of the stuff that suits it: fur, cloth, wool, wood, clay, vinyl or gummy
  fox: { shape: 'egg', color: '#f2843c', ears: 'fox', tail: 'fox', nose: 'dog', markings: 'belly', iris: 'amber', pawColor: '#6b3a2a', earColor: '#d9642a', material: 'fur' },
  lion: { shape: 'pear', color: '#f5b548', ears: 'bear', hair: 'mane', hairColor: '#a9501f', tail: 'lion', nose: 'cat', markings: 'belly', iris: 'brown', brows: 'thick', material: 'fur' },
  dino: { shape: 'pear', color: '#5fae5a', ears: 'none', horns: 'plates', hornColor: '#f0803c', tail: 'dino', tailColor: '#f0803c', teeth: 'fangs', markings: 'scales', iris: 'sun', material: 'clay' },
  uni: { shape: 'egg', color: '#fbe6ee', ears: 'cat', horns: 'unicorn', hair: 'long', hairColor: '#b06be0', tipColor: '#ff8fc0', tail: 'flow', tailColor: '#b06be0', lids: 'lashes', iris: 'violet', markings: 'plain', cheeks: 'hearts', pawColor: '#c79be8', material: 'crochet' },
  drake: { shape: 'pear', color: '#c8323c', ears: 'fins', earColor: '#8a1f34', horns: 'imp', tail: 'imp', tailColor: '#ffb52e', teeth: 'fangs', lids: 'brave', iris: 'slit', markings: 'scales', material: 'vinyl' },
  panda: { shape: 'pear', color: '#f4ece0', ears: 'bear', earColor: '#33293a', pawColor: '#33293a', tail: 'puff', markings: 'panda', nose: 'dog', iris: 'ink', material: 'fur' },
  pig: { shape: 'round', color: '#f2a0b5', ears: 'puppy', tail: 'curl', nose: 'snout', markings: 'plain', iris: 'blue', cheeks: 'freckles', lids: 'lashes', hair: 'tuft', hairColor: '#d9617f', material: 'vinyl' },
  ele: { shape: 'pear', color: '#8fb2d6', ears: 'elephant', hair: 'tuft', tail: 'lion', markings: 'belly', iris: 'blue', nose: 'none', lids: 'sleepy', material: 'sewn' },
  shark: { shape: 'bean', color: '#5b86b0', ears: 'fins', horns: 'fin', tail: 'fish', markings: 'twotone', teeth: 'fangs', lids: 'brave', iris: 'ink', material: 'vinyl', cheeks: 'stripes' },
  zebra: { shape: 'egg', color: '#f6f1ea', ears: 'fox', hair: 'mohawk', hairColor: '#2b2530', tail: 'flow', tailColor: '#2b2530', markings: 'zebra', pawColor: '#3a3340', iris: 'brown', nose: 'dot', material: 'wood' },
  giraffe: { shape: 'bean', color: '#f6cf7a', ears: 'puppy', horns: 'giraffe', tail: 'lion', markings: 'giraffe', iris: 'brown', lids: 'lashes', pawColor: '#8a5230', nose: 'dot', material: 'wood' },
  leo: { shape: 'peanut', color: '#f3b75a', ears: 'bear', tail: 'cat', nose: 'cat', markings: 'leopard', iris: 'green', teeth: 'fangs', material: 'fur' },
  alien: { shape: 'drop', color: '#8fe070', ears: 'antenna', markings: 'stars', markColor: '#d8ff7a', iris: 'galaxy', material: 'gummy', cheeks: 'none', nose: 'none', brows: 'none' },
  rock: { shape: 'egg', color: '#5d4f8c', ears: 'none', hair: 'mohawk', hairColor: '#ff3f9e', tipColor: '#ffd23e', cheeks: 'stripes', markings: 'bolts', iris: 'rose', brows: 'thick', teeth: 'one' },
  owl: { shape: 'pear', color: '#8a6a52', ears: 'tufts', nose: 'beak', markings: 'feathers', iris: 'sun', material: 'fur', pawColor: '#f0a53a', brows: 'thick' },
  pingu: { shape: 'bean', color: '#3b4a78', ears: 'none', nose: 'beak', markings: 'penguin', tail: 'none', iris: 'ink', pawColor: '#ffab2e', hair: 'plumes', hairColor: '#ffc62e', material: 'clay' },
  deer: { shape: 'egg', color: '#c4854f', ears: 'leaf', earColor: '#c4854f', horns: 'antlers', tail: 'puff', nose: 'dog', markings: 'spots-light', lids: 'lashes', iris: 'brown', material: 'sewn' },
  sheep: { shape: 'round', color: '#f3e6d2', ears: 'puppy', earColor: '#6b5148', pawColor: '#6b5148', hair: 'curls', hairColor: '#fff6e8', tail: 'puff', markings: 'plain', material: 'crochet', iris: 'brown', nose: 'heart' },
  yeti: { shape: 'pear', color: '#8cc4e8', ears: 'none', horns: 'imp', material: 'fur', teeth: 'one', markings: 'belly', iris: 'teal', brows: 'thick', pawColor: '#4f83b8' },
  flame: { shape: 'drop', color: '#ff8a3c', ears: 'none', hair: 'flame', tail: 'bolt', markings: 'ombre', iris: 'sun', lids: 'brave', cheeks: 'none', material: 'vinyl' },
  doll: { shape: 'peanut', color: '#f2b48c', ears: 'none', hair: 'braids', hairColor: '#8a3b22', tieColor: '#38b6f0', cheeks: 'freckles', teeth: 'buck', lids: 'lashes', iris: 'green', markings: 'heart', material: 'sewn' },
  candy: { shape: 'round', color: '#9fd3b4', ears: 'none', hair: 'buns', hairColor: '#ff8fc0', tieColor: '#fff6ea', tail: 'curl', tailColor: '#ff8fc0', markings: 'waves', markColor: '#fff6ea', iris: 'heart', lids: 'lashes', material: 'gummy' },
  hedge: { shape: 'round', color: '#e2b98c', ears: 'mouse', hair: 'quills', hairColor: '#5a3d33', nose: 'clown', noseColor: '#33222c', markings: 'belly', iris: 'ink', cheeks: 'blush' },
  skater: { shape: 'peanut', color: '#f8b23c', ears: 'cat', tail: 'cat', tailColor: '#4a3f56', markings: 'checks', markColor: '#4a3f56', hair: 'swoop', hairColor: '#7a3b2a', tipColor: '#22b8f0', cheeks: 'plaster', lids: 'sleepy', iris: 'teal', footwear: 'varsity', material: 'wood' },
  // the paint ball team: what they wear is paint
  paint: { shape: 'egg', color: '#fbf3e4', ears: 'lop', hair: 'swoop', hairColor: '#22b8f0', tipColor: '#ff4f9a', tail: 'puff', tailColor: '#ff4f9a', markings: 'splats', iris: 'star', cheeks: 'plaster', pawColor: '#ffd23e', earColor: '#8a4dff' },
  pop: { shape: 'round', color: '#22a8f0', ears: 'none', markings: 'capsule', markColor: '#ffd23e', iris: 'star', lids: 'brave', brows: 'thick', cheeks: 'none', teeth: 'one', material: 'gummy' },
  drip: { shape: 'drop', color: '#fbf3e4', ears: 'none', hair: 'tuft', hairColor: '#ff4f9a', markings: 'drips', markColor: '#ff4f9a', pawColor: '#ff4f9a', iris: 'rose', lids: 'lashes', material: 'vinyl' },
  camo: { shape: 'peanut', color: '#8fa05a', ears: 'bear', hair: 'spikes', hairColor: '#4d5a2e', tipColor: '#ff8a1f', markings: 'camo', iris: 'green', lids: 'brave', brows: 'thick', cheeks: 'stripes', neck: 'bandana', neckColor: '#ff8a1f', material: 'sewn' },
  bull: { shape: 'pear', color: '#f3dcb4', ears: 'mouse', earColor: '#e8413c', hair: 'mohawk', hairColor: '#e8413c', markings: 'target', pawColor: '#e8413c', iris: 'brown', brows: 'thick', nose: 'dot', noseColor: '#e8413c', material: 'wood' },
  bandit: { shape: 'pear', color: '#8d95a5', ears: 'bear', earColor: '#5a6070', tail: 'ringed', tailColor: '#3a3f4c', nose: 'dog', markings: 'mask', markColor: '#3a3f4c', pawColor: '#3a3f4c', iris: 'amber', lids: 'brave', cheeks: 'stripes', material: 'fur' },
  captain: { shape: 'peanut', color: '#5b6fd0', ears: 'none', hair: 'ponytail', hairColor: '#4a2f2a', tipColor: '#ffd23e', tieColor: '#ffd23e', markings: 'star', markColor: '#ffd23e', cheeks: 'stripes', iris: 'blue', brows: 'thick', footwear: 'varsity' },
  chameleon: { shape: 'bean', color: '#a9c94f', ears: 'none', horns: 'plates', hornColor: '#ff8a3c', tail: 'curl', tailColor: '#ff4f9a', markings: 'rainbow', iris: 'slit', lids: 'sleepy', brows: 'none', material: 'clay' },
}).map(([id, look]) => [id, { preset: id, ...PLAIN, ...look }]));
/** The team of the paint ball game: everything on them is paint, a ball, a target or something to hide in */
export const PAINT_TEAM = ['paint', 'pop', 'drip', 'camo', 'bull', 'bandit', 'captain', 'chameleon'];
