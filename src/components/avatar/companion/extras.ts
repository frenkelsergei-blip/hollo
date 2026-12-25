/**
 * Newer shoes, gloves and hats: only what they are called and how rare they are, so a settings page can list them without drawing.
 * How they are built: shoes.ts, gloves.ts, hats.ts. lvl: 1 = everybody has it, 6 = hardly anybody (a game's matter; Hollo offers them all).
 */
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
];

export const GLOVES: ReadonlyArray<Extra> = [
  { id: 'mittens', name: 'Knitted mittens', lvl: 1, color: '#e2574c' },
  { id: 'garden', name: 'Garden gloves', lvl: 2, color: '#8fc27a' },
  { id: 'kitten', name: 'Kitten paws', lvl: 3, color: '#f7ead8' },
  { id: 'dragon-claws', name: 'Dragon claws', lvl: 3, color: '#5a4fc9' },
  { id: 'space-gloves', name: 'Space gloves', lvl: 4, color: '#f3f5fa' },
  { id: 'magnet-gloves', name: 'Magnet gloves', lvl: 5, color: '#3b7fd9' },
  { id: 'star-gloves', name: 'Night sky gloves', lvl: 5, color: '#2c3578' },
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
];
