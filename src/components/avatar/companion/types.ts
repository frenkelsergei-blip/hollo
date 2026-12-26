// Home: hollo-engine, characters/types.ts. Change it there; the app and the games bring it over.
// (c) 2026 The Hollo authors. All rights reserved: see LICENSE-CHARACTERS.md in Hollo.
/** What a look, a piece of clothing and its print are made of. */

/** Hollo's soft 3D companion: body shape, colours and accessories (see Settings → Appearance → Avatar). */
export interface CompanionLook {
  /** Ready-made character this started from, if any */
  preset?: string;
  shape: string;
  color: string;
  ears: string;
  material: string;
  markings: string;
  iris: string;
  head: string;
  face: string;
  neck: string;
  /** A shirt: one that comes with Hollo ("hollo-tee") or one of yours ("w:<id>"); "none" or absent for none */
  shirt?: string;
  footwear?: string;
  /** Footwear colour, when you changed it */
  footwearColor?: string;
  /** Gloves, and their colour when you changed it */
  gloves?: string;
  glovesColor?: string;
  capeColor?: string;
  /** The neck piece's colour, when you changed it */
  neckColor?: string;
  lantern?: string;
  /** What it carries in its hand by day and by night (held.ts); "none" or absent for nothing */
  held?: string;
  /** The shirt's colour, when you changed it */
  shirtColor?: string;
  /** The hat's or cap's colour, when you changed it */
  headColor?: string;
  /** A cap's size: small and perched on top, or big over the whole top of the head */
  capFit?: 'small' | 'big';
  /** How much the thread on a sewn figure shows */
  stitch?: 'quiet' | 'soft' | 'bold';
  /** Glasses' frame shape: round, oval, square, cat-eye, heart or aviator */
  faceStyle?: string;
  /** Glasses' frame colour, when you changed it */
  faceColor?: string;
  /** Your own words printed on the shirt (up to 16 letters) */
  shirtText?: string;
  /** Where your words go: under the print on the front, or across the back */
  shirtTextAt?: 'front' | 'back';
  /** How it is built beyond its body: the words are in traits.ts, and absent is the first of each row */
  hair?: string;
  horns?: string;
  tail?: string;
  nose?: string;
  teeth?: string;
  cheeks?: string;
  lids?: string;
  brows?: string;
  /** Colours of single parts, when you chose them; absent: one that suits the body. pawColor: hands and bare feet; markColor: the markings */
  hairColor?: string;
  /** The tips of the hair, as if dipped in paint */
  tipColor?: string;
  /** Bands and bows in the hair */
  tieColor?: string;
  hornColor?: string;
  tailColor?: string;
  pawColor?: string;
  earColor?: string;
  noseColor?: string;
  markColor?: string;
  /** How dark or light spots and stripes are: "0" (ash) to "100" (palest cream); unset = the marking's own shade */
  markShade?: string;
}

/** Something to wear. A shirt wraps the body; a cap sits on the head. */
export interface WardrobeItem {
  id: string;
  name: string;
  slot: 'shirt' | 'head';
  /** tee: short sleeves and a round collar; jersey: sleeveless basketball top with a V collar and piping; baseball: a cap with a front visor */
  style: 'tee' | 'jersey' | 'baseball';
  /** Main colour (the wearer can change it) */
  color: string;
  /** A cap: small and perched on top (default), or full, covering the top of the head */
  fit?: 'small' | 'full';
  /** Collar, hem, piping; the cap's button and visor edge */
  trim?: string;
  /** What is printed on the front, drawn in order */
  print?: PrintLayer[];
  /** What is printed on the back (a name and number on a jersey) */
  back?: PrintLayer[];
  /** Made by you, or comes with Hollo */
  source?: 'builtin' | 'user';
}

/**
 * One thing printed on a shirt or cap. Positions are in body units from the middle of the chest
 * (x right, y up); size is the height. value:
 * - logo: "mark:<name>" (a built-in symbol), "emoji:<one emoji>", "path:<SVG path d in a 48×48 box>" or "image:<data URL>"
 * - text / number: the words or digits
 * - stripe: a band across the front, like a sash; value = its colours, comma separated
 *   ("#e03a3e,#ffffff"), size = the width of each, rotate = its slant (default -35)
 */
export interface PrintLayer {
  type: 'logo' | 'text' | 'number' | 'stripe';
  value: string;
  x?: number;
  y?: number;
  size?: number;
  color?: string;
  /** For text and numbers: an outline in another colour */
  outline?: string;
  font?: 'block' | 'condensed' | 'serif' | 'classic' | 'rounded' | 'script';
  /** Bend text into an arch (0 = straight, 1 = strong) */
  arc?: number;
  /** Turn in degrees */
  rotate?: number;
}
