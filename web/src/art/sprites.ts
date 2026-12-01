/**
 * The figure kit as data. No DOM in here: everything is a list of rectangles
 * on the pixel grid with palette keys, so it can be checked under vitest.
 *
 * Parts are drawn as small character grids (one character = one logical
 * pixel) and compiled to rectangles. A figure is put together from a rig
 * (which legs, which arms, where the head is) plus look (colours, hat) and
 * the item in its hand.
 *
 * Everything is drawn facing right, light from the top left. Facing left is
 * a mirror image, done by the baker.
 *
 * Frame: FIGURE (32×48), feet at (16, 46). Body parts stay inside the frame
 * with one pixel of margin for the outline; items and sparks may bleed up to
 * BLEED pixels over the edge.
 */
import type { FigureLook, ItemId, Pose } from "../view.ts";
import { FIGURE } from "../layout.ts";
import { ACCENT, BLUSH, C, FIG, HAIR, HAIR_LIGHT, HAIR_SHADE, SKIN, SKIN_SHADE, TUNIC, TUNIC_HI } from "./palette.ts";

/** One rectangle: x, y, width, height, colour key. */
export type Px = readonly [x: number, y: number, w: number, h: number, color: string];

/** How far items and effects may reach over the frame. */
export const BLEED = 12;

export interface Layer {
  /** "body" is outlined and must stay in the frame; "item" is outlined; "fx" is drawn last, no outline. */
  kind: "body" | "item" | "fx";
  px: Px[];
}

/** A soft additive light, drawn by the painter on top (not baked). Frame coordinates. */
export interface Glow {
  x: number;
  y: number;
  r: number;
  color: string;
  alpha: number;
}

export interface Sprite {
  /** In drawing order. */
  layers: Layer[];
  glows: Glow[];
  /** The whole figure is drawn this many pixels above its feet point (hops, floating). */
  lift: number;
  /** Half width of the ground shadow. */
  shadow: number;
}

export const POSES: readonly Pose[] = ["stand", "walk", "work", "sit", "think", "carry", "cheer", "meditate", "sleep"];
export const ITEMS: readonly ItemId[] = [
  "book",
  "lens",
  "hammer",
  "sword",
  "flask",
  "wrench",
  "crate",
  "spyglass",
  "parcel",
  "scroll",
  "quill",
];

/** Suggested length of one animation loop per pose, in seconds. */
export const CYCLE_SECONDS: Record<Pose, number> = {
  stand: 2.4,
  walk: 0.5,
  work: 0.9,
  sit: 3.2,
  think: 1.8,
  carry: 0.5,
  cheer: 0.6,
  meditate: 2.4,
  sleep: 4,
};

// ---------------------------------------------------------------------------
// Colours
// ---------------------------------------------------------------------------

/** Character → colour key. A key starting with `$` is a slot of the look. */
const LEGEND: Record<string, string> = {
  s: "$skin",
  d: "$skinShade",
  e: "eye",
  b: "$blush",
  h: "$hair",
  H: "$hairDark",
  l: "$hairLight",
  T: "$tunic",
  D: "$tunicDark",
  L: "$tunicHi",
  a: "$accent",
  A: "$accentDark",
  I: "$accentLight",
  p: "pants",
  P: "pantsDark",
  o: "boot",
  K: "bootDark",
  k: "belt",
  G: "gold",
  g: "goldDark",
  Y: "glow",
  Q: "orb",
  m: "steel",
  M: "steelDark",
  n: "blade",
  u: "woodLight",
  U: "wood",
  v: "woodDark",
  c: "parchmentLight",
  C: "parchmentEdge",
  B: "parchmentDark",
  t: "textFaint",
  r: "red",
  R: "redDark",
  x: "white",
  X: "whiteShade",
  q: "teal",
  Z: "tealDark",
  z: "crystal",
  j: "potion",
  J: "potionDark",
  f: "glass",
};

export type Slots = Record<string, string>;

const SKIN_OF = [0, 1, 0, 2, 1, 3, 0, 2] as const;
const HAIR_OF = [0, 2, 4, 1, 3, 0, 5, 4] as const;

export function variantOf(look: FigureLook): number {
  const v = Math.floor(Math.abs(look.variant));
  return Number.isFinite(v) ? v % 8 : 0;
}

/** The colours that depend on the look. */
export function lookSlots(look: FigureLook): Slots {
  const v = variantOf(look);
  const lead = look.kind === "lead";
  const tunic = TUNIC[look.model] ?? TUNIC.other;
  const skin = SKIN_OF[v] ?? 0;
  const hair = HAIR_OF[v] ?? 0;
  const accent = ACCENT[(v >> 1) % ACCENT.length] ?? ACCENT[0];
  return {
    tunic: tunic[0],
    tunicDark: tunic[1],
    tunicHi: TUNIC_HI[look.model] ?? TUNIC_HI.other,
    skin: SKIN[lead ? 0 : skin] ?? SKIN[0],
    skinShade: SKIN_SHADE[lead ? 0 : skin] ?? SKIN_SHADE[0],
    blush: BLUSH[lead ? 0 : skin] ?? BLUSH[0],
    hair: lead ? FIG.white : (HAIR[hair] ?? HAIR[0]),
    hairDark: lead ? FIG.whiteShade : (HAIR_SHADE[hair] ?? HAIR_SHADE[0]),
    hairLight: lead ? "#ffffff" : (HAIR_LIGHT[hair] ?? HAIR_LIGHT[0]),
    accent: accent[0],
    accentDark: accent[1],
    accentLight: accent[2],
  };
}

const NAMED: Record<string, string> = { ...C, ...FIG };

/** Colour key → CSS colour. Throws on an unknown key. */
export function resolveColor(key: string, slots: Slots): string {
  const value = key.startsWith("$") ? slots[key.slice(1)] : NAMED[key];
  if (value === undefined) throw new Error(`unknown colour key "${key}"`);
  return value;
}

// ---------------------------------------------------------------------------
// Grid helpers
// ---------------------------------------------------------------------------

type Grid = readonly string[];
type Legend = Record<string, string>;

/** Compiles a character grid to rectangles (horizontal runs). */
export function grid(ox: number, oy: number, rows: Grid, legend?: Legend): Px[] {
  const out: Px[] = [];
  const width = rows[0]?.length ?? 0;
  rows.forEach((row, r) => {
    if (row.length !== width) throw new Error(`ragged grid: row ${r} "${row}" is ${row.length}, expected ${width}`);
    let c = 0;
    while (c < row.length) {
      const ch = row[c] as string;
      let end = c + 1;
      while (end < row.length && row[end] === ch) end++;
      if (ch !== ".") {
        const key = legend?.[ch] ?? LEGEND[ch];
        if (key === undefined) throw new Error(`unknown grid character "${ch}" in "${row}"`);
        out.push([ox + c, oy + r, end - c, 1, key]);
      }
      c = end;
    }
  });
  return out;
}

const flip = (rows: Grid): string[] => rows.map((row) => [...row].reverse().join(""));

/** Quarter turn clockwise: what pointed up now points right. */
function turn(rows: Grid): string[] {
  const h = rows.length;
  const w = rows[0]?.length ?? 0;
  const out: string[] = [];
  for (let r = 0; r < w; r++) {
    let line = "";
    for (let c = 0; c < h; c++) line += (rows[h - 1 - c] as string)[r];
    out.push(line);
  }
  return out;
}

const px = (x: number, y: number, w: number, h: number, color: string): Px => [x, y, w, h, color];
const move = (list: readonly Px[], dx: number, dy: number): Px[] =>
  dx === 0 && dy === 0 ? [...list] : list.map(([x, y, w, h, c]) => [x + dx, y + dy, w, h, c] as Px);

/** A four-point sparkle. */
const sparkle = (x: number, y: number, color = "spark"): Px[] => [px(x, y - 1, 1, 3, color), px(x - 1, y, 3, 1, color)];

// ---------------------------------------------------------------------------
// Adventurer parts, drawn two pixels above their final place (see ADV_DROP):
// head at (9, 15), torso at (12, 27), legs at (9, 38).
// ---------------------------------------------------------------------------

const HEAD: Grid = [
  "....ssssss....",
  "..ssssssssss..",
  ".ssssssssssss.",
  "ssssssssssssss",
  "ssssssssssssss",
  "ssssssssssssss",
  "ssssssssssssss",
  "ssssssssssssss",
  "ssssssssssssss",
  "sssssssssssssd",
  ".sssssssssssd.",
  "..ssssssssdd..",
  "....dddddd....",
];

/** Hair styles, placed at (head x − 1, head y − 1). */
const HAIR_TOP: Grid = [
  ".....hhhhhh.....",
  "...hhhlllhhhh...",
  "..hhllhhhhhhhh..",
  ".hhhlhhhhhhhhhh.",
  ".hhhhhhhhhhhhhh.",
  ".HhhhhhhhhhhhhH.",
  ".Hhhhhhh..hhhH..",
];
const HAIR_SHORT: Grid = [...HAIR_TOP, ".HHhh...........", ".HHh............", ".HHh............", ".HH.............", "..H............."];
const HAIR_LONG: Grid = [
  ...HAIR_TOP,
  "HHhhh...........",
  "HHhhh...........",
  "HHhh............",
  "HHhh............",
  "HHhh............",
  "HHhhh...........",
  "HHhhh...........",
  ".HHhh...........",
  ".HHh............",
  "..Hh............",
];
const HAIR_BUN: Grid = [".hh.", "hlhh", "hhhH", ".HH."];

const TORSO: Grid = [
  ".TTTTTT.",
  "LLTTTTTD",
  "LTTTTTTD",
  "LTTTTTTD",
  "TTTTTTTD",
  "TTTTTTDD",
  "kkkGGkkk",
  "TTTTTTDD",
  "TTTTTDDD",
  "TTTTDDDD",
  ".DDDDDD.",
];

type Legs = "stand" | "strideA" | "passA" | "strideB" | "passB" | "wide" | "tuck" | "sit" | "cross";

const LEGS: Record<Exclude<Legs, "sit" | "cross">, Grid> = {
  stand: ["...PPP.pppp...", "...PPP.pppp...", "...PPP.pppp...", "...ooo.oooo...", "...ooo.ooooo..", "...KKK.KKKKK.."],
  strideA: ["...PPP.pppp...", "..PPP...pppp..", ".PPP....pppp..", ".ooo....oooo..", "ooo.....ooooo.", "KKK.....KKKKK."],
  passA: ["...PPPpppp....", "..PPP.pppp....", ".ooo..pppp....", ".KKK..oooo....", "......ooooo...", "......KKKKK..."],
  strideB: ["...PPPpppp....", "...ppppPPP....", "..pppp..PPP...", ".oooo...ooo...", ".oooo...oooo..", ".KKKK...KKKK.."],
  passB: ["....PPPpppp...", ".....PPPpppp..", ".....PPP.ooo..", ".....ooo.KKK..", ".....oooo.....", ".....KKKK....."],
  wide: ["...PPP.pppp...", "..PPP...pppp..", "..PPP...pppp..", "..ooo...oooo..", "..ooo...ooooo.", "..KKK...KKKKK."],
  tuck: ["...PPP.pppp...", "..PPP...pppp..", "..ooo....ooo..", "..KKK....KKK..", "..............", ".............."],
};

/** Sitting brings its own stool. Placed at (9, 38). */
const SIT_BEHIND: Grid = [
  "..................",
  "..................",
  "..................",
  ".uuuuuuuuuuPPP....",
  ".UUUUUUUUUUPPP....",
  "..vv....vv.ooo....",
  "..vv....vv.oooo...",
  "..vv....vv.KKKK...",
];
const SIT_FRONT: Grid = [
  ".....pppppppppp...",
  ".....ppppppppppp..",
  ".....PPPPPPPpppp..",
  "............pppp..",
  "............pppp..",
  "............oooo..",
  "............ooooo.",
  "............KKKKK.",
];
/** Cross-legged on the floor. Placed at (7, 42). */
const CROSS: Grid = ["....pppppppppp....", ".ooppppppppppppoo.", "oooPPPPPPPPPPPPooo", "KKK.PPPPPPPPPP.KKK"];

function legs(shape: Legs): { behind: Px[]; front: Px[] } {
  if (shape === "sit") return { behind: grid(9, 36, SIT_BEHIND), front: grid(9, 36, SIT_FRONT) };
  if (shape === "cross") return { behind: [], front: grid(7, 40, CROSS) };
  return { behind: grid(9, 38, LEGS[shape]), front: [] };
}

// --- arms -------------------------------------------------------------------

type Box = readonly [number, number, number, number];
interface Arm {
  sleeve: readonly Box[];
  hand: Box;
  /** Where an item is held. */
  grip: readonly [number, number];
}

type FrontArm = "down" | "downFwd" | "bent" | "fwd" | "upFwd" | "up" | "upOut" | "back" | "chin";
type BackArm = "down" | "back" | "fwd" | "peek" | "up" | "hidden";

/** The arm on the facing side, drawn over the body. */
const FRONT: Record<FrontArm, Arm> = {
  down: { sleeve: [[20, 29, 3, 5]], hand: [20, 34, 3, 2], grip: [21, 35] },
  downFwd: { sleeve: [[20, 29, 3, 3], [21, 31, 3, 3], [22, 33, 3, 2]], hand: [23, 35, 3, 2], grip: [24, 36] },
  bent: { sleeve: [[20, 29, 3, 4], [21, 32, 4, 3]], hand: [25, 32, 3, 3], grip: [26, 33] },
  fwd: { sleeve: [[20, 29, 6, 3]], hand: [26, 29, 3, 3], grip: [27, 30] },
  upFwd: { sleeve: [[20, 29, 3, 2], [21, 27, 3, 3], [23, 25, 3, 3]], hand: [25, 22, 3, 3], grip: [26, 23] },
  up: { sleeve: [[21, 28, 3, 2], [22, 23, 3, 6]], hand: [22, 20, 3, 3], grip: [23, 21] },
  upOut: { sleeve: [[21, 28, 3, 2], [23, 25, 3, 4], [24, 22, 3, 4]], hand: [25, 19, 3, 3], grip: [26, 20] },
  back: { sleeve: [[19, 29, 3, 3], [18, 31, 3, 3], [17, 33, 3, 2]], hand: [16, 35, 3, 2], grip: [17, 36] },
  chin: { sleeve: [[20, 30, 3, 3], [19, 28, 3, 3]], hand: [17, 26, 3, 3], grip: [18, 27] },
};

/** The far arm, drawn behind the body. */
const BACK: Record<BackArm, Arm> = {
  down: { sleeve: [[9, 29, 3, 5]], hand: [9, 34, 3, 2], grip: [10, 35] },
  back: { sleeve: [[9, 29, 3, 3], [8, 31, 3, 3], [7, 33, 3, 2]], hand: [6, 35, 3, 2], grip: [7, 36] },
  fwd: { sleeve: [[18, 31, 6, 3]], hand: [24, 31, 3, 3], grip: [25, 32] },
  peek: { sleeve: [[19, 32, 4, 3]], hand: [22, 34, 3, 2], grip: [23, 35] },
  up: { sleeve: [[8, 28, 3, 2], [6, 25, 3, 4], [5, 22, 3, 4]], hand: [4, 19, 3, 3], grip: [5, 20] },
  hidden: { sleeve: [], hand: [0, 0, 0, 0], grip: [10, 35] },
};

function sleeve(arm: Arm, dx: number, dy: number, main: string, edge: string): Px[] {
  const out: Px[] = [];
  arm.sleeve.forEach(([x, y, w, h], i) => {
    out.push(px(x + dx, y + dy, w, h, main));
    // a shade edge on the lower right gives the arm some volume
    if (i === arm.sleeve.length - 1 && w >= 3 && h >= 3) out.push(px(x + dx + w - 1, y + dy + 1, 1, h - 1, edge));
  });
  return out;
}

function hand(arm: Arm, dx: number, dy: number, main: string, edge: string): Px[] {
  const [x, y, w, h] = arm.hand;
  if (w === 0) return [];
  return [px(x + dx, y + dy, w, h, main), px(x + dx + w - 1, y + dy + h - 1, 1, 1, edge)];
}

// --- face -------------------------------------------------------------------

type Eyes = "open" | "closed" | "down" | "up" | "happy";

/** Eyes and cheeks, relative to the head origin. */
function face(x0: number, y0: number, eyes: Eyes, mouth: boolean): Px[] {
  const out: Px[] = [];
  const near = x0 + 6;
  const far = x0 + 11;
  if (eyes === "closed") {
    out.push(px(near, y0 + 9, 2, 1, "eye"), px(far, y0 + 9, 2, 1, "eye"));
  } else if (eyes === "happy") {
    out.push(px(near - 1, y0 + 9, 1, 1, "eye"), px(near, y0 + 8, 2, 1, "eye"), px(near + 2, y0 + 9, 1, 1, "eye"));
    out.push(px(far - 1, y0 + 9, 1, 1, "eye"), px(far, y0 + 8, 2, 1, "eye"), px(far + 2, y0 + 9, 1, 1, "eye"));
  } else {
    const dy = eyes === "down" ? 1 : eyes === "up" ? -1 : 0;
    out.push(px(near, y0 + 7 + dy, 2, 3, "eye"), px(far, y0 + 7 + dy, 2, 3, "eye"));
    // the glint sits top left when looking up or ahead, lower when reading
    const gy = eyes === "down" ? 1 : 0;
    out.push(px(near, y0 + 7 + dy + gy, 1, 1, "white"), px(far, y0 + 7 + dy + gy, 1, 1, "white"));
  }
  out.push(px(x0 + 4, y0 + 10, 2, 1, "$blush"), px(x0 + 12, y0 + 10, 2, 1, "$blush"));
  if (mouth) out.push(px(x0 + 8, y0 + 11, 3, 1, "mouth"));
  return out;
}

// --- hats -------------------------------------------------------------------

interface Hat {
  ox: number;
  oy: number;
  rows: Grid;
  legend?: Legend;
}

const HEADBAND: Hat = {
  ox: 4,
  oy: 18,
  rows: ["....IIIaaaaaaaaaaaaa", "..aaAAAAAAAAAAAAAAAA", ".aaA................", "aaA.................", "aA.................."],
};
const CAP: Hat = {
  ox: 7,
  oy: 12,
  rows: [
    "......aaaaaa.......",
    "....aaIIaaaaaa.....",
    "..aaaIIaaaaaaaaA...",
    ".aaaaIaaaaaaaaaAA..",
    ".aaaaaaaaaaaaaaAA..",
    ".aaaaaaaaaaaaaAAAAA",
    ".AAAAAAAAAAAAAAAAAA",
  ],
};
const HOOD: Hat = {
  ox: 6,
  oy: 11,
  legend: { E: "hood", F: "hoodDark", W: "hoodLight" },
  rows: [
    "......EEEEEEE......",
    "....EEWWWEEEEEE....",
    "..EEEWWEEEEEEEEE...",
    ".EEEWEEEEEEEEEEEE..",
    "EEEEEEEEEEEEEEEEEF.",
    "EEEEEEEEEEEEEEEEEF.",
    "EEEEEEEEEEEEEEEEFF.",
    "FEEEEEFFFFFFFFFFFF.",
    ".FEEEF.............",
    ".FEEEF.............",
    ".FEEF..............",
    ".FEEF..............",
    ".FEEF..............",
    ".FEEF..............",
    ".FEEEF.............",
    ".FEEEF.............",
    "..FEEEEEEEEEEEEF...",
    "...FFEEEEEEEEFF....",
  ],
};
const SCHOLAR: Hat = {
  ox: 5,
  oy: 11,
  legend: { N: "navy", V: "navyDark", W: "navyLight" },
  rows: [
    "...........NN.........",
    "..WWWWNNNNNNNNNNNNNN..",
    "WWNNNNNNNNNNNNNNNNNNNN",
    ".VVVVVVVVVVVVVVVVVVVG.",
    "....NNNNNNNNNNNNNN..G.",
    "....WNNNNNNNNNNNNV..G.",
    "....NNNNNNNNNNNNVV.GGG",
    "....VVVVVVVVVVVVVV.gGg",
  ],
};
const WINGED: Hat = {
  ox: 4,
  oy: 9,
  legend: { "3": "bronze", "4": "bronzeDark", "5": "bronzeLight" },
  rows: [
    ".xx..................",
    "xxxx.....33333.......",
    "xxXxx..3355533333....",
    ".xxXxx355333333334...",
    "..xxXx353333333334...",
    "...xxx3333333333344..",
    ".....33333333333344..",
    ".....444444444444444.",
  ],
};
const APPRENTICE: Hat = {
  ox: 5,
  oy: 6,
  rows: [
    "....TTT.............",
    "...TLTTT............",
    ".....TLTTT..........",
    "......TLTTT.........",
    ".....TLTTGTTD.......",
    ".....TLTGGGTDD......",
    "....TLTTTGTTTDD.....",
    "....TLTTTTTTTTDD....",
    "...GGGGGGGGGGGGGG...",
    "...ggggggggggggggg..",
    "DTTLLTTTTTTTTTTTTTDD",
    ".DDDDDDDDDDDDDDDDDD.",
  ],
};
const KNIGHT: Hat = {
  ox: 5,
  oy: 8,
  rows: [
    "..rrr..............",
    ".rrRrr.............",
    ".rRrrrrmmmm........",
    "..rrrmmnnmmmmm.....",
    ".....mnnmmmmmmmm...",
    "....mmnmmmmmmmmmM..",
    "....mnmmmmmmmmmmMM.",
    "....mmmmmmmmmmmmMM.",
    "....mmmmmmmmmmmmMM.",
    "....mmmmmmmmmmmMMM.",
    "....MMMMMMMMMMMMMMM",
    "....mmM............",
    "....mmM............",
    "....mmM............",
    "....mMM............",
    "....MM.............",
  ],
};
const RANGER: Hat = {
  ox: 3,
  oy: 10,
  rows: [
    "...........UUUUUU.........",
    ".........UUuuUUUUUv.......",
    "........UUuUUUUUUUvv......",
    "........UuUUUUUUUUvv......",
    "........rrrrrrrrrrRR......",
    "...UUUUUUUUUUUUUUUUUUUU...",
    "UUuuuuuuUUUUUUUUUUUUUUvvvv",
    ".vvvvvvvvvvvvvvvvvvvvvvvv.",
  ],
};
const STRAW: Hat = {
  ox: 3,
  oy: 9,
  legend: { y: "straw", S: "strawDark", W: "strawLight" },
  rows: [
    "...........yyyy...........",
    ".........yyWyyyyS.........",
    ".......yyyWyyyyyySS.......",
    ".....yyyyWyyyyyyyySSS.....",
    "...yyyyyWyyyyyyyyyyySSS...",
    ".yyyyyyWyyyyyyyyyyyyyySSS.",
    "yyyyyyyyyyyyyyyyyyyyyySSSS",
    ".SSSSSSSSSSSSSSSSSSSSSSSS.",
  ],
};
const ROBIN: Hat = {
  ox: 4,
  oy: 7,
  legend: { "1": "leaf", "2": "leafDark", "3": "leafLight" },
  rows: [
    ".rr.....................",
    ".rRr....................",
    "..rRr...................",
    "...rRr..1111............",
    "....rr11311111..........",
    "....1113111111111.......",
    "...11131111111111111....",
    "...1111111111111111111..",
    "...11111111111111111111.",
    "...222222222222222222222",
  ],
};

const CUSTOM_HATS = [KNIGHT, RANGER, STRAW, ROBIN] as const;

function hatFor(look: FigureLook): Hat | null {
  const v = variantOf(look);
  switch (look.kind) {
    case "general":
      return v % 2 === 0 ? HEADBAND : CAP;
    case "explore":
      return HOOD;
    case "plan":
      return SCHOLAR;
    case "fetch":
      return WINGED;
    case "fork":
      return APPRENTICE;
    case "custom":
      return CUSTOM_HATS[v % CUSTOM_HATS.length] ?? KNIGHT;
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Guild master parts. Head at (9, 13), robe from y 25, staff at the back.
// ---------------------------------------------------------------------------

const LEAD_HAT: Grid = [
  ".......TTTT...............",
  "......TLTTTT..............",
  "......TTLTTTT.............",
  "........TLTTTTT...........",
  "........TLTTTTTT..........",
  ".......TLTTTGTTTD.........",
  ".......TLTTGGGTTDD........",
  "......TLTTTTGTTTTDD.......",
  "......TLTTTTTTTTTDDD......",
  ".....GGGGGGGGGGGGGGGG.....",
  ".....gggggggggggggggg.....",
  "..DDDDDDDDDDDDDDDDDDDDDD..",
  "DTTTLLLTTTTTTTTTTTTTTTTDDD",
  ".DDDDDDDDDDDDDDDDDDDDDDDD.",
];

const BEARD: Grid = [
  ".xxxxxxxxxdxxxx.",
  "xxxxxxxxxxxxxxxX",
  "xxxxxxxxxxxxxxXX",
  "XxxxxxxxxxxxxxXX",
  ".XxxxxxxxxxxxXX.",
  "..XxxxxxxxxxXX..",
  "...XxxxxxxxXX...",
  "....XxxxxxXX....",
  ".....XxxxXX.....",
  "......XxXX......",
];

/** Robe rows from the shoulders (y 25) to the hem (y 45). */
const ROBE: Grid = [
  "......TTTTTTTT......",
  ".....LTTTTTTTTD.....",
  "....LLTTTTTTTTDD....",
  "....LTTTTGGTTTTD....",
  "....LTTTTGGTTTTD....",
  "....LTTTTGGTTTTD....",
  "....LTTTTGGTTTDD....",
  "...LTTTTTGGTTTTDD...",
  "...gggggggGGggggg...",
  "...LTTTTTGGTTTTDD...",
  "...LTTTTTGGTTTTDD...",
  "..LTTTTTTGGTTTTTDD..",
  "..LTTGTTTGGTTTTTDD..",
  "..LTGGGTTGGTTTGTDD..",
  ".LTTTGTTTGGTTTTTTDD.",
  ".LTTTTTTTGGTTTTTTDD.",
  ".LTTTTTTTGGTTGTTTDD.",
  "LTTTTTTTTGGTGGGTTTDD",
  "LTTGTTTTTGGTTGTTTTDD",
  "GGGGGGGGGGGGGGGGGGGG",
  "gggggggggggggggggggg",
];

const ORB: Grid = [".YYY.", "YxQYY", "YQQYY", "YYYYg", ".YYg.", ".GGG.", "..Gg."];

/**
 * The robe, squashed by `drop` rows (crouching, sitting) and with its lower
 * part swung by `sway` pixels (walking).
 */
function robe(drop: number, sway: number): Px[] {
  const rows = ROBE.filter((_, i) => i < 9 || i >= 9 + drop);
  const out: Px[] = [];
  const top = 46 - rows.length;
  rows.forEach((row, i) => {
    const fromBottom = rows.length - 1 - i;
    const dx = fromBottom < 5 ? sway : fromBottom < 9 ? Math.trunc(sway / 2) : 0;
    out.push(...grid(6 + dx, top + i, [row]));
  });
  return out;
}

type StaffMode = "held" | "raised" | "float";

function staff(dy: number): Px[] {
  return [...grid(1, 3 + dy, ORB), px(3, 10 + dy, 1, 36, "woodLight"), px(4, 10 + dy, 1, 36, "wood")];
}

/** The lead's back arm, reaching for the staff. */
const STAFF_ARM: Arm = { sleeve: [[8, 27, 3, 3], [6, 29, 3, 3]], hand: [2, 31, 4, 2], grip: [4, 32] };

// ---------------------------------------------------------------------------
// Items. Each shape has the cell that sits in the hand.
// ---------------------------------------------------------------------------

type Orient = "up" | "upFwd" | "fwd" | "upBack" | "open";

interface Shape {
  rows: Grid;
  gx: number;
  gy: number;
}

const turned = (s: Shape): Shape => ({ rows: turn(s.rows), gx: s.rows.length - 1 - s.gy, gy: s.gx });
const flipped = (s: Shape): Shape => ({ rows: flip(s.rows), gx: (s.rows[0]?.length ?? 1) - 1 - s.gx, gy: s.gy });

const HAMMER_UP: Shape = {
  gx: 3,
  gy: 10,
  rows: ["mnnmmmmM", "mnmmmmmM", "mmmmmmMM", "MMMMMMMM", "...uU...", "...uU...", "...uU...", "...uU...", "...uU...", "...uU...", "...uU..."],
};
const HAMMER_DIAG: Shape = {
  gx: 1,
  gy: 9,
  rows: [
    "......mm...",
    ".....mnnm..",
    "....mnmmmM.",
    "...mmmmmmMM",
    "....mmmmMM.",
    "....uUmMM..",
    "...uU.MM...",
    "..uU.......",
    ".uU........",
    "uU.........",
  ],
};
const SWORD_UP: Shape = {
  gx: 2,
  gy: 14,
  rows: [
    "..n..",
    ".nnm.",
    ".nnm.",
    ".nnm.",
    ".nnm.",
    ".nnm.",
    ".nnm.",
    ".nnm.",
    ".nnm.",
    ".nnm.",
    ".nnm.",
    "GGGGg",
    ".vU..",
    ".vU..",
    ".vU..",
    ".Gg..",
  ],
};
const SWORD_DIAG: Shape = {
  gx: 1,
  gy: 11,
  rows: [
    "...........n",
    ".........nnm",
    "........nnm.",
    ".......nnm..",
    "......nnm...",
    ".....nnm....",
    ".G..nnm.....",
    ".GGnnm......",
    "..GGG.......",
    "..vUGG......",
    ".vU.........",
    "Gg..........",
  ],
};
const FLASK: Shape = {
  gx: 2,
  gy: 9,
  rows: ["..uu..", "..ff..", "..ff..", ".ffff.", "fxffff", "fjjjjf", "fjjjjf", "fjjjJf", ".JJJJ."],
};
const LENS: Shape = {
  gx: 3,
  gy: 11,
  rows: ["..ggg..", ".gfffg.", "gfxfffg", "gxffffg", "gfffffg", ".gfffg.", "..ggg..", "...vU..", "...vU..", "...vU..", "...vU..", "...vU.."],
};
const WRENCH: Shape = {
  gx: 2,
  gy: 10,
  rows: ["mm..mM", "mm..mM", "mnmmmM", ".mnmM.", "..nM..", "..nM..", "..nM..", "..nM..", "..nM..", "..nM..", "..nM..", ".mnmM."],
};
const CRATE: Shape = {
  gx: 7,
  gy: 6,
  rows: [
    "UUUUUUUUUUU",
    "UuuuuuuuuuU",
    "UuuuuuuuuuU",
    "UqqqqxqqqqU",
    "UZZZZZZZZZU",
    "UuuuuuuuuuU",
    "UuuuuuuuuuU",
    "UuuuuuuuuuU",
    "vvvvvvvvvvv",
  ],
};
const PARCEL: Shape = {
  gx: 6,
  gy: 5,
  rows: ["...rr.rr.", "ccccrrccc", "CCCCrCCCC", "rrrrrrrrr", "CCCCrCCCC", "CCCCrCCCC", "BBBBRBBBB"],
};
const BOOK: Shape = {
  gx: 5,
  gy: 6,
  rows: [".ccccccc", "RrrrrrrR", "RrrGGrrR", "RrGGGGrR", "RrrGGrrR", "RrrrrrrR", "RrrrrrrR", "RRRRRRRR"],
};
const BOOK_OPEN: Shape = {
  gx: 8,
  gy: 4,
  rows: [".cccc.cccc.", "ccttcCcttcc", "cccccCccccc", "ccttcCcttcc", "cccccCccccc", "RRRRRRRRRRR"],
};
const SCROLL: Shape = {
  gx: 2,
  gy: 8,
  rows: ["CcccC", ".ccc.", ".ccc.", ".ccc.", ".rrr.", ".rRr.", ".ccc.", ".ccc.", ".ccc.", ".ccc.", "CcccC"],
};
const SCROLL_OPEN: Shape = {
  gx: 6,
  gy: 8,
  rows: [
    "CCCCCCCCC",
    ".ccccccc.",
    ".cttttcc.",
    ".ccccccc.",
    ".ctttttc.",
    ".ccccccc.",
    ".cttttcc.",
    ".ccccccc.",
    ".cccrrcc.",
    ".cccrrcc.",
    "CCCCCCCCC",
  ],
};
const QUILL: Shape = {
  gx: 5,
  gy: 6,
  rows: ["xx......", "xxx.....", ".xXx....", "..xXx...", "...xXx..", "....xX..", ".....Xg.", "......gk"],
};
/** The sheet the quill writes on, held by the far hand. */
const SHEET: Shape = {
  gx: 1,
  gy: 6,
  rows: ["ccccccc", "cttttcc", "ccccccc", "ctttccc", "ccccccc", "cttttcc", "ccccccc", "CCCCCCC"],
};
const SPYGLASS: Shape = {
  gx: 5,
  gy: 2,
  rows: ["....GGGGGg", "gGGGGggggz", "gGGGGggggz", "....ggggGg"],
};

const SHAPES: Record<ItemId, Partial<Record<Orient, Shape>> & { up: Shape }> = {
  hammer: { up: HAMMER_UP, upFwd: HAMMER_DIAG, upBack: flipped(HAMMER_DIAG), fwd: turned(HAMMER_UP) },
  sword: { up: SWORD_UP, upFwd: SWORD_DIAG, upBack: flipped(SWORD_DIAG), fwd: turned(SWORD_UP) },
  flask: { up: FLASK },
  lens: { up: LENS },
  wrench: { up: WRENCH, fwd: turned(WRENCH) },
  crate: { up: CRATE },
  parcel: { up: PARCEL },
  book: { up: BOOK, open: BOOK_OPEN },
  scroll: { up: SCROLL, open: SCROLL_OPEN, fwd: turned(SCROLL) },
  quill: { up: QUILL },
  spyglass: { up: turned(turned(turned(SPYGLASS))), fwd: SPYGLASS },
};

/** Carried in front of the belly with both hands. */
const BOXES: ReadonlySet<ItemId> = new Set<ItemId>(["book", "crate", "parcel"]);

function itemShape(item: ItemId, orient: Orient): Shape {
  const shapes = SHAPES[item];
  return shapes[orient] ?? shapes.up;
}

// ---------------------------------------------------------------------------
// Rigs: one per animation frame.
// ---------------------------------------------------------------------------

interface Rig {
  legs: Legs;
  front: FrontArm;
  back: BackArm;
  /** Upper body down by this many pixels (squash). Never negative. */
  bob?: number;
  /** Whole figure up (hop, float). */
  lift?: number;
  /** Head offset. */
  hx?: number;
  hy?: number;
  eyes?: Eyes;
  mouth?: boolean;
  /** Item: orientation, offset from the grip, which hand. */
  orient?: Orient;
  ix?: number;
  iy?: number;
  hand?: "front" | "back";
  /** Effects relative to the grip of the item hand. */
  ifx?: Px[];
  /** Effects in frame coordinates. */
  fx?: Px[];
  /** Guild master only. */
  staff?: StaffMode;
  /** Quill only: the sheet in the far hand. */
  sheet?: boolean;
}

const REST: Rig = { legs: "stand", front: "down", back: "down" };

function standRigs(): Rig[] {
  const blink: Rig = { ...REST, eyes: "closed" };
  const breathe: Rig = { ...REST, bob: 1 };
  return [REST, REST, REST, blink, REST, breathe, breathe, REST];
}

function walkRigs(): Rig[] {
  return [
    { legs: "strideA", front: "back", back: "peek", bob: 1 },
    { legs: "passA", front: "down", back: "down", lift: 2 },
    { legs: "strideB", front: "downFwd", back: "back", bob: 1 },
    { legs: "passB", front: "down", back: "down", lift: 2 },
  ];
}

function thinkRigs(): Rig[] {
  const base: Rig = { legs: "stand", front: "chin", back: "down", eyes: "up" };
  return [base, base, { ...base, hy: 1, bob: 0, eyes: "up", hx: 1 }, { ...base, eyes: "closed", hx: 1 }];
}

function cheerRigs(): Rig[] {
  return [
    { legs: "stand", front: "downFwd", back: "back", bob: 2, eyes: "happy" },
    { legs: "tuck", front: "upOut", back: "up", lift: 5, eyes: "happy", mouth: true, staff: "raised" },
    { legs: "tuck", front: "upOut", back: "up", lift: 6, eyes: "happy", mouth: true, staff: "raised" },
    { legs: "stand", front: "upOut", back: "up", lift: 2, eyes: "happy", mouth: true, staff: "raised" },
  ];
}

function sitRigs(): Rig[] {
  const base: Rig = { legs: "sit", front: "bent", back: "down", bob: 1 };
  const toss: Rig = { ...base, front: "fwd", hx: 1 };
  const dice: Px[] = [px(31, 27, 2, 2, "white"), px(34, 30, 2, 2, "white"), px(32, 28, 1, 1, "eye")];
  return [base, base, base, { ...base, eyes: "closed" }, base, toss, { ...toss, fx: dice, eyes: "happy" }, base];
}

/** Rule 27: head down, slow breathing (8 frames over 4 s), now and then a small z that floats up. */
function sleepRigs(): Rig[] {
  const base: Rig = { legs: "stand", front: "down", back: "down", eyes: "closed", hy: 1 };
  const z = (x: number, y: number): Px[] => [px(x, y, 3, 1, "white"), px(x + 1, y + 1, 1, 1, "white"), px(x, y + 2, 3, 1, "white")];
  const bobs = [2, 2, 3, 3, 3, 3, 2, 2];
  const zs: (Px[] | undefined)[] = [undefined, z(23, 12), z(24, 9), z(25, 6), z(24, 3), undefined, undefined, undefined];
  return bobs.map((bob, i) => {
    const fx = zs[i];
    return fx ? { ...base, bob, fx } : { ...base, bob };
  });
}

function meditateRigs(): Rig[] {
  const base: Rig = { legs: "cross", front: "downFwd", back: "down", bob: 4, eyes: "closed", staff: "float" };
  return [
    { ...base, lift: 2, fx: sparkle(27, 14) },
    { ...base, lift: 3, fx: [...sparkle(29, 22), px(5, 12, 1, 1, "spark")] },
    { ...base, lift: 4, fx: sparkle(4, 16) },
    { ...base, lift: 3, fx: [...sparkle(2, 26), px(28, 12, 1, 1, "spark")] },
  ];
}

const bubbles = (n: number): Px[] =>
  n === 0
    ? [px(0, -11, 1, 1, "potion"), px(2, -14, 2, 2, "potion")]
    : [px(-1, -13, 2, 2, "potion"), px(2, -11, 1, 1, "potion"), px(1, -17, 1, 1, "potion")];

function workRigs(item: ItemId): Rig[] {
  switch (item) {
    case "book": {
      const base: Rig = { legs: "stand", front: "bent", back: "fwd", eyes: "down", orient: "open" };
      return [base, { ...base, hy: 1 }, { ...base, ifx: [px(-4, -7, 3, 2, "parchmentLight"), px(-3, -8, 2, 1, "parchmentEdge")] }, base];
    }
    case "lens": {
      const look: Rig = { legs: "stand", front: "fwd", back: "down", hx: 1 };
      return [look, { ...look, bob: 1, hx: 2 }, { ...look, front: "upFwd", eyes: "up", ifx: sparkle(0, -8, "white") }, { ...look, front: "upFwd", eyes: "up" }];
    }
    case "hammer": {
      const sparks: Px[] = [px(9, -4, 1, 1, "spark"), px(11, -6, 2, 2, "spark"), px(13, -2, 1, 1, "fireHot"), px(7, -7, 1, 1, "fire"), px(12, 2, 1, 1, "fire")];
      return [
        { legs: "wide", front: "up", back: "back", orient: "upBack", lift: 1, eyes: "up" },
        { legs: "wide", front: "upFwd", back: "down", orient: "upFwd" },
        { legs: "wide", front: "downFwd", back: "down", orient: "fwd", bob: 2, hx: 1, ifx: sparks, eyes: "closed" },
        { legs: "wide", front: "downFwd", back: "down", orient: "fwd", bob: 1, iy: -2 },
      ];
    }
    case "sword": {
      const swoosh: Px[] = [px(-2, -13, 5, 1, "white"), px(3, -12, 4, 1, "white"), px(7, -11, 3, 1, "white"), px(10, -10, 2, 2, "white"), px(12, -8, 1, 3, "white"), px(13, -5, 1, 2, "white")];
      return [
        { legs: "wide", front: "up", back: "back", orient: "upBack", lift: 1 },
        { legs: "wide", front: "upFwd", back: "down", orient: "upFwd", bob: 1 },
        { legs: "wide", front: "fwd", back: "back", orient: "fwd", bob: 1, hx: 2, ifx: swoosh, eyes: "happy" },
        { legs: "wide", front: "fwd", back: "down", orient: "fwd", hx: 1 },
      ];
    }
    case "flask": {
      const base: Rig = { legs: "stand", front: "upFwd", back: "down", orient: "up", eyes: "up" };
      return [base, { ...base, iy: -1, ifx: bubbles(0) }, { ...base, ix: 1, bob: 1 }, { ...base, ix: -1, ifx: bubbles(1) }];
    }
    case "wrench": {
      const base: Rig = { legs: "stand", front: "fwd", back: "down", hx: 1 };
      return [
        { ...base, orient: "up" },
        { ...base, orient: "fwd", bob: 1, iy: 1 },
        { ...base, orient: "up" },
        { ...base, orient: "fwd", bob: 1, iy: 1, ifx: [px(12, -2, 1, 1, "spark"), px(13, 2, 1, 1, "spark")] },
      ];
    }
    case "crate": {
      const base: Rig = { legs: "wide", front: "bent", back: "fwd", orient: "up" };
      return [{ ...base, bob: 2, iy: 2 }, { ...base, bob: 1, eyes: "closed" }, { ...base, iy: -2 }, { ...base, bob: 1 }];
    }
    case "parcel": {
      const base: Rig = { legs: "stand", front: "bent", back: "fwd", orient: "up", eyes: "down" };
      return [base, { ...base, bob: 1 }, { ...base, front: "fwd", iy: 3, ix: -1 }, { ...base, bob: 1, eyes: "happy" }];
    }
    case "spyglass": {
      const base: Rig = { legs: "stand", front: "upFwd", back: "down", orient: "fwd" };
      return [base, { ...base, hx: 1, ix: 1 }, { ...base, hx: 1, ix: 1, ifx: sparkle(6, -1, "white") }, base];
    }
    case "scroll": {
      const read: Rig = { legs: "stand", front: "bent", back: "fwd", orient: "open", eyes: "down" };
      const show: Rig = { legs: "stand", front: "fwd", back: "down", orient: "open", hx: 1 };
      return [read, { ...read, hy: 1 }, show, { ...show, eyes: "happy" }];
    }
    case "quill": {
      const base: Rig = { legs: "stand", front: "bent", back: "fwd", orient: "up", eyes: "down", sheet: true };
      return [base, { ...base, ix: 1, iy: -1 }, { ...base, ix: 2 }, { ...base, ix: 1, iy: 1, hy: 1 }];
    }
  }
}

/** Puts an item into a rig that was made without one. */
function holding(rig: Rig, item: ItemId | null, pose: Pose): Rig {
  if (item === null) return rig;
  if (BOXES.has(item)) return { ...rig, front: "bent", back: rig.back === "back" || rig.back === "peek" ? rig.back : "fwd", orient: "up" };
  if (pose === "carry") return { ...rig, front: "upFwd", orient: "up" };
  if (pose === "cheer") return { ...rig, orient: "up" };
  if (pose === "think") return { ...rig, hand: "back", orient: "up" };
  if (pose === "sit" || pose === "meditate") return { ...rig, front: "bent", orient: "up" };
  // stand, walk: the item hand stays still, forearm forward, item upright
  return { ...rig, front: "bent", orient: "up" };
}

function rigsFor(pose: Pose, item: ItemId | null): Rig[] {
  let base: Rig[];
  switch (pose) {
    case "stand":
      base = standRigs();
      break;
    case "walk":
    case "carry":
      base = walkRigs();
      break;
    case "work":
      // working without an item: a busy shuffle of the hands
      if (item !== null) return workRigs(item);
      base = [
        { legs: "stand", front: "bent", back: "down" },
        { legs: "stand", front: "fwd", back: "down", bob: 1 },
        { legs: "stand", front: "bent", back: "fwd" },
        { legs: "stand", front: "fwd", back: "fwd", bob: 1 },
      ];
      break;
    case "sit":
      base = sitRigs();
      break;
    case "think":
      base = thinkRigs();
      break;
    case "cheer":
      base = cheerRigs();
      break;
    case "meditate":
      base = meditateRigs();
      break;
    case "sleep":
      base = sleepRigs();
      break;
  }
  return base.map((rig) => holding(rig, item, pose));
}

export function frameCount(pose: Pose, item: ItemId | null): number {
  return rigsFor(pose, item).length;
}

// ---------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------

function itemLayers(item: ItemId | null, rig: Rig, grip: readonly [number, number], dy: number): { item: Px[]; fx: Px[] } {
  if (item === null) return { item: [], fx: [] };
  const shape = itemShape(item, rig.orient ?? "up");
  const gx = grip[0] + (rig.ix ?? 0);
  const gy = grip[1] + dy + (rig.iy ?? 0);
  return { item: grid(gx - shape.gx, gy - shape.gy, shape.rows), fx: move(rig.ifx ?? [], gx, gy) };
}

function buildAdventurer(look: FigureLook, rig: Rig, item: ItemId | null): Sprite {
  const bob = Math.max(0, rig.bob ?? 0);
  const hx = rig.hx ?? 0;
  const hy = bob + (rig.hy ?? 0);
  const front = FRONT[rig.front];
  const back = BACK[rig.back];
  const inBack = rig.hand === "back";
  const held = itemLayers(item, rig, inBack ? back.grip : front.grip, bob);
  const limbs = legs(rig.legs);
  const v = variantOf(look);
  const hat = hatFor(look);

  const layers: Layer[] = [];
  if (inBack) layers.push({ kind: "item", px: held.item });

  const body: Px[] = [];
  body.push(...sleeve(back, 0, bob, "$tunicDark", "$tunicDark"), ...hand(back, 0, bob, "$skinShade", "$skinShade"));
  body.push(...limbs.behind);
  body.push(...grid(12, 27 + bob, TORSO));
  body.push(...grid(9 + hx, 15 + hy, HEAD));
  const style = v % 3;
  body.push(...grid(8 + hx, 14 + hy, style === 1 ? HAIR_LONG : HAIR_SHORT));
  if (style === 2) body.push(...grid(5 + hx, 15 + hy, HAIR_BUN));
  body.push(...face(9 + hx, 15 + hy, rig.eyes ?? "open", rig.mouth === true));
  if (hat) body.push(...grid(hat.ox + hx, hat.oy + hy, hat.rows, hat.legend));
  body.push(...limbs.front);
  if (rig.sheet === true) {
    const [sx, sy] = BACK.fwd.grip;
    layers.push({ kind: "body", px: body.splice(0) }, { kind: "item", px: grid(sx - SHEET.gx, sy + bob - SHEET.gy, SHEET.rows) });
  }
  body.push(...sleeve(front, 0, bob, "$tunicHi", "$tunic"));
  layers.push({ kind: "body", px: body });
  if (!inBack) layers.push({ kind: "item", px: held.item });
  layers.push({ kind: "body", px: hand(front, 0, bob, "$skin", "$skinShade") });
  layers.push({ kind: "fx", px: [...held.fx, ...(rig.fx ?? [])] });

  const lift = rig.lift ?? 0;
  for (const layer of layers) layer.px = move(layer.px, 0, ADV_DROP);
  return { layers, glows: [], lift, shadow: Math.max(4, 8 - Math.floor(lift / 2)) };
}

/** The adventurer parts are authored with the feet at y 44; this puts them on the feet line. */
const ADV_DROP = 2;

/** Sway of the robe hem per leg shape. */
const SWAY: Partial<Record<Legs, number>> = { strideA: 1, strideB: -1 };

function buildLead(look: FigureLook, rig: Rig, item: ItemId | null, frame: number): Sprite {
  const bob = Math.max(0, rig.bob ?? 0);
  const hx = rig.hx ?? 0;
  // the master is two pixels taller than an adventurer
  const up = bob - 2;
  const hy = up + (rig.hy ?? 0);
  const front = FRONT[rig.front === "chin" && item !== null ? "down" : rig.front];
  const mode: StaffMode = rig.staff ?? "held";
  const staffDy = mode === "raised" ? -2 : mode === "float" ? (frame % 2 === 0 ? -1 : -2) : 0;
  const held = itemLayers(item, { ...rig, ix: (rig.ix ?? 0) + 1 }, front.grip, up);
  const seated = rig.legs === "sit" || rig.legs === "cross";

  const layers: Layer[] = [];
  const body: Px[] = [];
  body.push(...staff(staffDy));
  if (mode !== "float") body.push(...sleeve(STAFF_ARM, 0, bob + staffDy, "$tunicDark", "$tunicDark"), ...hand(STAFF_ARM, 0, bob + staffDy, "$skinShade", "$skinShade"));
  else body.push(...sleeve(BACK.down, -1, up, "$tunicDark", "$tunicDark"), ...hand(BACK.down, -1, up, "$skinShade", "$skinShade"));
  body.push(...robe(bob, SWAY[rig.legs] ?? 0));
  if (seated) body.push(px(4, 43, 24, 1, "$tunicDark"));
  body.push(...grid(9 + hx, 15 + hy, HEAD));
  // white hair down the back of the head
  body.push(px(8 + hx, 18 + hy, 3, 10, "white"), px(8 + hx, 20 + hy, 1, 8, "whiteShade"));
  body.push(...face(9 + hx, 15 + hy, rig.eyes ?? "open", false));
  // bushy brows
  body.push(px(14 + hx, 21 + hy, 3, 1, "white"), px(19 + hx, 21 + hy, 3, 1, "white"));
  body.push(...grid(8 + hx, 25 + hy, BEARD));
  if (rig.mouth === true) body.push(px(17 + hx, 26 + hy, 3, 2, "mouth"));
  body.push(...grid(3 + hx, 3 + hy, LEAD_HAT));
  body.push(...sleeve(front, 1, up, "$tunicHi", "$tunic"));
  // gold cuff
  const [hxp, hyp, hw] = front.hand;
  body.push(px(hxp + 1, hyp + up + (rig.front === "up" || rig.front === "upOut" || rig.front === "upFwd" ? 3 : -1), hw, 1, "gold"));
  layers.push({ kind: "body", px: body });
  layers.push({ kind: "item", px: held.item });
  layers.push({ kind: "body", px: hand(front, 1, up, "$skin", "$skinShade") });
  layers.push({ kind: "fx", px: [...held.fx, ...(rig.fx ?? [])] });

  const lift = (rig.lift ?? 0) + (rig.legs === "cross" ? 2 : 0);
  const pulse = [0, 1, 2, 1][frame % 4] ?? 0;
  const strong = mode !== "held";
  const glows: Glow[] = [
    { x: 3, y: 5 + staffDy, r: (strong ? 10 : 7) + pulse, color: "fire", alpha: 0.1 },
    { x: 3, y: 5 + staffDy, r: (strong ? 7 : 5) + pulse, color: "fire", alpha: 0.12 },
    { x: 3, y: 5 + staffDy, r: (strong ? 4 : 3) + pulse, color: "glow", alpha: 0.25 },
  ];
  return { layers, glows, lift, shadow: Math.max(6, 11 - Math.floor(lift / 2)) };
}

/** The figure for one animation frame, facing right. */
export function buildSprite(look: FigureLook, pose: Pose, frame: number, item: ItemId | null): Sprite {
  const rigs = rigsFor(pose, item);
  const index = ((Math.floor(frame) % rigs.length) + rigs.length) % rigs.length;
  const rig = rigs[index] as Rig;
  return look.kind === "lead" ? buildLead(look, rig, item, index) : buildAdventurer(look, rig, item);
}

/** Mirror image for facing left. */
export function mirror(list: readonly Px[]): Px[] {
  return list.map(([x, y, w, h, c]) => [FIGURE.w - x - w, y, w, h, c] as Px);
}
