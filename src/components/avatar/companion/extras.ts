// Home: hollo-engine, characters/extras.ts. Change it there; the app and the games bring it over.
// (c) 2026 The Hollo authors. All rights reserved: see LICENSE-CHARACTERS.md in Hollo.
/**
 * Newer shoes, gloves and hats: only what they are called and how rare they are, so a settings page can list them without drawing.
 * How they are built: shoes.ts, gloves.ts, hats.ts. lvl: 1 = everybody has it, 6 = hardly anybody (a game's matter; Hollo offers them all).
 */
/** What hangs on the back: one thing at a time, and no wings beside it. */
export const ON_BACK: readonly string[] = ['cape', 'backpack', 'tile-pack'];
export type Extra = { id: string; name: string; lvl: number; color: string };

export const SHOES: ReadonlyArray<Extra & { high: number }> = [
  { id: 'ducks', name: 'Duck slippers', lvl: 2, color: '#ffd044', high: 0.078 },
  { id: 'frogs', name: 'Frog boots', lvl: 2, color: '#6cbf5a', high: 0.084 },
  { id: 'claws', name: 'Dinosaur feet', lvl: 3, color: '#63b35a', high: 0.084 },
  { id: 'tulips', name: 'Tulip shoes', lvl: 3, color: '#f58fb0', high: 0.078 },
  { id: 'flashers', name: 'Light-up sneakers', lvl: 3, color: '#f7f4ff', high: 0.104 },
  { id: 'skates', name: 'Roller skates', lvl: 4, color: '#39b8b0', high: 0.158 },
  { id: 'winged', name: 'Winged sneakers', lvl: 4, color: '#fbf6ea', high: 0.09 },
  { id: 'moonboots', name: 'Moon boots', lvl: 4, color: '#f3f5fa', high: 0.112 },
  { id: 'magboots', name: 'Magnet boots', lvl: 5, color: '#e5483f', high: 0.104 },
  { id: 'cowboy-boots', name: 'Cowboy boots', lvl: 2, color: '#a9663c', high: 0.09 },
  { id: 'jester', name: 'Curly shoes with bells', lvl: 2, color: '#8a5fd0', high: 0.078 },
  { id: 'flippers', name: 'Flippers', lvl: 3, color: '#2fb6d8', high: 0.078 },
  { id: 'ironboots', name: 'Heavy iron boots', lvl: 3, color: '#8b99b3', high: 0.122 },
  { id: 'flames', name: 'Flame sneakers', lvl: 4, color: '#2b3157', high: 0.09 },
  { id: 'treads', name: 'Tread shoes', lvl: 4, color: '#f5b52e', high: 0.142 },
  { id: 'crystal', name: 'Crystal shoes', lvl: 4, color: '#a9d8ff', high: 0.09 },
  { id: 'cloudshoes', name: 'Cloud shoes', lvl: 5, color: '#ffffff', high: 0.128 },
  { id: 'rockets', name: 'Rocket boots', lvl: 5, color: '#f4f6fb', high: 0.112 },
  { id: 'wing-boots', name: 'Rain boots with wings', lvl: 5, color: '#e5322d', high: 0.086 }, // a gift (gifts.ts)
  // for sport (sport.ts)
  { id: 'football-boots', name: 'Football boots', lvl: 2, color: '#1f8fe8', high: 0.092 },
  { id: 'high-tops', name: 'Basketball shoes', lvl: 2, color: '#6f42e0', high: 0.100 },
  { id: 'tennis-shoes', name: 'Tennis shoes', lvl: 2, color: '#17996b', high: 0.090 },
  { id: 'running-shoes', name: 'Running shoes', lvl: 2, color: '#ff3f86', high: 0.110 },
  { id: 'ice-skates', name: 'Ice skates', lvl: 2, color: '#26304f', high: 0.150 },
  { id: 'keeper-pads', name: 'Ice hockey goalkeeper pads', lvl: 2, color: '#e5343f', high: 0.150 },
];

export const GLOVES: ReadonlyArray<Extra> = [
  { id: 'mittens', name: 'Knitted mittens', lvl: 1, color: '#e2574c' },
  { id: 'garden', name: 'Garden gloves', lvl: 2, color: '#8fc27a' },
  { id: 'kitten', name: 'Kitten paws', lvl: 3, color: '#f7ead8' },
  { id: 'dragon-claws', name: 'Dragon claws', lvl: 3, color: '#5a4fc9' },
  { id: 'space-gloves', name: 'Space gloves', lvl: 4, color: '#f3f5fa' },
  { id: 'magnet-gloves', name: 'Magnet gloves', lvl: 5, color: '#3b7fd9' },
  { id: 'star-gloves', name: 'Night sky gloves', lvl: 5, color: '#2c3578' },
  { id: 'crab', name: 'Crab claws', lvl: 3, color: '#ee5a42' },
  { id: 'hero-gloves', name: "Hero's gauntlets", lvl: 3, color: '#3f6fe0' },
  { id: 'robot-hands', name: 'Robot hands', lvl: 4, color: '#f58a3c' },
  { id: 'suckers', name: 'Octopus gloves', lvl: 4, color: '#a678e0' },
  { id: 'wing-gloves', name: 'Feather gloves', lvl: 4, color: '#3f9ed0' },
  { id: 'lava-gloves', name: 'Lava gloves', lvl: 5, color: '#4a3d46' },
  { id: 'wristbands', name: 'Wristbands', lvl: 2, color: '#e5343f' }, // sport.ts
  { id: 'keeper-gloves', name: 'Goalkeeper gloves', lvl: 2, color: '#ff8a1f' }, // sport.ts
  { id: 'hockey-gloves', name: 'Ice hockey gloves', lvl: 2, color: '#26304f' }, // sport.ts
  { id: 'hockey-keeper-gloves', name: 'Ice hockey goalkeeper gloves', lvl: 2, color: '#e5343f' }, // sport.ts
];

export const HATS_NEW: ReadonlyArray<Extra> = [
  { id: 'boppers', name: 'Star boppers', lvl: 2, color: '#ff7fa8' },
  { id: 'propeller', name: 'Propeller cap', lvl: 3, color: '#4f8fe0' },
  { id: 'froggy', name: 'Frog hat', lvl: 2, color: '#6cbf5a' },
  { id: 'toadstool', name: 'Mushroom hat', lvl: 4, color: '#e5453f' },
  { id: 'lamp-hat', name: "Explorer's lamp hat", lvl: 4, color: '#c9a068' },
  { id: 'tophat', name: 'Top hat with a rabbit', lvl: 4, color: '#3a3357' },
  { id: 'bubble', name: 'Astronaut helmet', lvl: 4, color: '#ff8a3d' },
  { id: 'unicorn', name: 'Unicorn horn', lvl: 5, color: '#f9b9d2' },
  { id: 'butterflies', name: 'Butterfly crown', lvl: 5, color: '#8ac46a' },
  { id: 'cloud', name: 'Little cloud', lvl: 5, color: '#ffffff' },
  // Hollo's own heroes, and whole-head costumes (heroes.ts)
  { id: 'hero-magnet', name: 'Captain Magnet', lvl: 4, color: '#e5483f' },
  { id: 'hero-storm', name: 'Stormlight', lvl: 5, color: '#5b52c9' },
  { id: 'hero-owl', name: 'Night Owl', lvl: 5, color: '#2f5f8f' },
  { id: 'hero-wind', name: 'Wind Runner', lvl: 4, color: '#2f9c95' },
  { id: 'robot', name: 'Robot helmet', lvl: 4, color: '#f58a3c' },
  { id: 'chameleon', name: 'Chameleon hood', lvl: 5, color: '#4fbf6b' },
  { id: 'shark', name: 'Shark hood', lvl: 4, color: '#5f8fc4' },
  { id: 'knight', name: "Knight's helmet", lvl: 4, color: '#e0463f' },
  // hats for dressing up, and small friends on the head (fancy.ts)
  { id: 'pirate', name: "Captain's hat with a parrot", lvl: 3, color: '#33406b' },
  { id: 'icecream', name: 'Upside-down ice cream', lvl: 3, color: '#ff9fc0' },
  { id: 'octo-hat', name: 'Octopus friend', lvl: 4, color: '#a678e0' },
  { id: 'hatchling', name: 'Hatching dragon', lvl: 5, color: '#54b98a' },
  { id: 'ember', name: 'Little fire friend', lvl: 5, color: '#f7a22c' },
  { id: 'volcano', name: 'Volcano hat', lvl: 4, color: '#9a6a50' },
  { id: 'jelly', name: 'Jellyfish hat', lvl: 5, color: '#6fa8f5' },
  { id: 'ufo', name: 'Flying saucer', lvl: 6, color: '#8a6fe0' },
  { id: 'rainbow-hat', name: 'Rainbow pompom hat', lvl: 4, color: '#8a4fdc' }, // a gift (gifts.ts); the colour is that of the cuff
  { id: 'sweatband', name: 'Sweatband', lvl: 2, color: '#e5343f' }, // sport.ts
  { id: 'sun-visor', name: 'Sun visor', lvl: 2, color: '#fffaf0' }, // sport.ts
  { id: 'hockey-helmet', name: 'Ice hockey helmet', lvl: 2, color: '#e5343f' }, // sport.ts
  { id: 'keeper-mask', name: 'Ice hockey goalkeeper mask', lvl: 2, color: '#e5343f' }, // sport.ts
];
