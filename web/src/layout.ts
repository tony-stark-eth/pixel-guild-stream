/**
 * Geometry of the hall. Owned by the lead. Stage and painters both read it,
 * so figures stand where the props are drawn.
 *
 * Logical canvas 640×360, shown at an integer scale (2 → 1280×720).
 * Side view: a back wall with the stations, a wooden floor with three lanes.
 */
import type { StationId } from "./view.ts";

export const W = 640;
export const H = 360;
export const DEFAULT_SCALE = 2;

/** Dark beam at the top; the title plate and the live badge hang over it. */
export const TOP_BAND = 26;
/** The wall ends and the floor begins. Props stand on this line or just below. */
export const FLOOR_TOP = 216;
/** The floor ends; below is the HUD (ticker, counters). */
export const FLOOR_BOTTOM = 308;

/** Feet lines. Back lane is at the stations, front lane is for passing by. */
export const LANES = [240, 262, 284] as const;

/** Figure frame: 32×48, anchor between the feet at (16, 46). Body about 12×30, hats above. */
export const FIGURE = { w: 32, h: 48, ax: 16, ay: 46 } as const;

export const WALK_SPEED = 100; // logical px per second

export interface Point {
  x: number;
  y: number;
}

export interface StationLayout {
  /** Horizontal extent of the prop on the wall. */
  x0: number;
  x1: number;
  /** Where the sign hangs (centre x, top y). Empty string: no sign. */
  sign: string;
  signX: number;
  signY: number;
  /** Feet positions for working figures, most prominent first. */
  slots: readonly Point[];
}

export const STATIONS: Record<StationId, StationLayout> = {
  door: { x0: 4, x1: 44, sign: "", signX: 24, signY: 0, slots: [{ x: 24, y: 240 }] },
  library: {
    x0: 52,
    x1: 108,
    sign: "LIBRARY",
    signX: 80,
    signY: 96,
    slots: [
      { x: 66, y: 240 },
      { x: 84, y: 240 },
      { x: 101, y: 240 },
      { x: 75, y: 262 },
    ],
  },
  board: { x0: 118, x1: 152, sign: "QUESTS", signX: 135, signY: 104, slots: [{ x: 135, y: 242 }] },
  desk: {
    x0: 168,
    x1: 240,
    sign: "",
    signX: 204,
    signY: 0,
    // slot 0: the guild master's home; slot 1: where agents receive and report.
    slots: [
      { x: 178, y: 246 },
      { x: 250, y: 252 },
      { x: 192, y: 266 },
    ],
  },
  table: {
    x0: 262,
    x1: 318,
    sign: "",
    signX: 290,
    signY: 0,
    slots: [
      { x: 270, y: 242 },
      { x: 285, y: 242 },
      { x: 300, y: 242 },
      { x: 314, y: 242 },
    ],
  },
  forge: {
    x0: 330,
    x1: 400,
    sign: "FORGE",
    signX: 352,
    signY: 104,
    slots: [
      { x: 378, y: 240 },
      { x: 397, y: 240 },
      { x: 387, y: 262 },
      { x: 365, y: 262 },
    ],
  },
  kitchen: {
    x0: 410,
    x1: 474,
    sign: "ALCHEMY",
    signX: 442,
    signY: 96,
    slots: [
      { x: 424, y: 242 },
      { x: 460, y: 242 },
      { x: 432, y: 262 },
      { x: 452, y: 262 },
      { x: 413, y: 264 },
      { x: 471, y: 264 },
    ],
  },
  yard: {
    x0: 482,
    x1: 522,
    sign: "TRAINING",
    signX: 502,
    signY: 112,
    slots: [
      { x: 489, y: 242 },
      { x: 514, y: 242 },
      { x: 501, y: 266 },
    ],
  },
  tower: {
    x0: 530,
    x1: 580,
    sign: "RAVENS",
    signX: 554,
    signY: 76,
    slots: [
      { x: 540, y: 244 },
      { x: 568, y: 244 },
      { x: 554, y: 266 },
    ],
  },
  gate: {
    x0: 592,
    x1: 636,
    sign: "",
    signX: 614,
    signY: 0,
    slots: [
      { x: 586, y: 252 },
      { x: 604, y: 268 },
      { x: 590, y: 284 },
    ],
  },
};

/**
 * Rule 30: the shared guild table. Leads stand together around it, the spot
 * given by the team index. Two rows (back y 246, front y 270), alternating, so
 * that the tags of neighbours hang at different heights.
 */
export const LEAD_HOMES: readonly Point[] = [
  { x: 236, y: 246 },
  { x: 268, y: 270 },
  { x: 300, y: 246 },
  { x: 332, y: 270 },
  { x: 364, y: 246 },
  { x: 396, y: 270 },
];

/**
 * Where resting guild members stand when the table is full (rule 30): spread
 * over the whole width of the hall, on the middle and front lane. Each figure
 * starts at a point derived from its key and takes the next free one.
 */
export const REST: readonly Point[] = [
  { x: 40, y: 270 },
  { x: 76, y: 288 },
  { x: 118, y: 268 },
  { x: 150, y: 290 },
  { x: 196, y: 292 },
  { x: 224, y: 272 },
  { x: 252, y: 292 },
  { x: 284, y: 298 },
  { x: 330, y: 298 },
  { x: 372, y: 296 },
  { x: 400, y: 290 },
  { x: 440, y: 292 },
  { x: 478, y: 286 },
  { x: 520, y: 290 },
  { x: 548, y: 290 },
  { x: 576, y: 292 },
  { x: 612, y: 298 },
];

/** Fixed prop anchors that both the hall painter and the effects need. */
export const PROPS = {
  /** Banner with the guild crest above the desk. */
  banner: { x: 204, y: 34 },
  /** Trophies hang in a row on the upper wall, left to right. */
  trophies: { x0: 262, x1: 520, y: 44 },
  /** Alarm bell and fanfare banners. */
  bell: { x: 320, y: 40 },
  /** The cart waits here; it rolls out to the right. */
  cart: { x: 610, y: 284 },
  /** The chest stands by the gate. */
  chest: { x: 582, y: 236 },
  /** Cauldron on the kitchen floor. */
  cauldron: { x: 442, y: 232 },
  /** Anvil in front of the forge fire. */
  anvil: { x: 388, y: 232 },
  /** Crystal ball on its pedestal. */
  crystal: { x: 554, y: 214 },
  /** Training dummy. */
  dummy: { x: 502, y: 234 },
} as const;

/**
 * House residents (M3). The stage moves them, the painters draw them. The
 * names are the contract; the art side may tune the values.
 */
export const CRITTERS = {
  /** Where the cat naps while the hall is busy, at the rim of the hearth rug (rule 37: the ritual circle takes the middle). No figure slot is here. */
  catNap: { x: 308, y: 281 },
  /** Where the cat wanders to while the hall is idle. */
  catSpots: [
    { x: 150, y: 286 },
    { x: 224, y: 292 },
    { x: 300, y: 296 },
    { x: 420, y: 292 },
    { x: 520, y: 290 },
    { x: 96, y: 270 },
  ],
  /** The broom spirit sweeps these lines from end to end, front to back. */
  wispLanes: [
    { y: 296, x0: 60, x1: 580 },
    { y: 278, x0: 580, x1: 60 },
  ],
  /** The owl in the tower window: the point under its body. */
  owl: { x: 554, y: 150 },
} as const satisfies {
  catNap: Point;
  catSpots: readonly Point[];
  wispLanes: readonly { y: number; x0: number; x1: number }[];
  owl: Point;
};

/** Rule 29: the break sign hanging at the quest board (logical pixels). */
export const PAUSE_SIGN = { x: 99, y: 122, w: 72, h: 24 } as const;

/**
 * Rule 33: where a bug demon stands (feet), by order of arrival. The first is
 * the free ground in front of the training yard; the others spread to the left.
 * A demon is about twice a figure's size.
 */
/** Rule 41: where the viewer apprentices stand (feet), left to right along the front edge of the floor. */
export const APPRENTICE_AT: readonly Point[] = [
  { x: 66, y: 304 },
  { x: 110, y: 306 },
  { x: 156, y: 304 },
  { x: 252, y: 306 },
  { x: 300, y: 304 },
  { x: 352, y: 306 },
  { x: 404, y: 304 },
  { x: 452, y: 306 },
];

/** Rule 42: the glory banner of a green streak hangs from the beam right of the bell (centre x, top y, size). */
export const STREAK_BANNER = { x: 372, y: 36, w: 32, h: 60 } as const;

/** Rule 40: the quest board on the wall, left of the banner (logical pixels). */
export const QUEST_BOARD = { x: 34, y: 56, w: 150, h: 40 } as const;

export const BOSS_SPOTS: readonly Point[] = [
  { x: 320, y: 302 },
  { x: 196, y: 302 },
  { x: 444, y: 302 },
  { x: 100, y: 300 },
  { x: 540, y: 302 },
  { x: 604, y: 300 },
];

/** Rule 33: the demon is drawn this many times larger than its sprite grid (about 2.5 × a figure). */
export const BOSS_SCALE = 2;
/** Rule 33: resting figures within this many pixels of a demon's place step aside. */
export const BOSS_CLEAR = 56;

/** Rule 33: where a blow lands on a demon, above its feet (the chest). */
export const BOSS_HIT_DY = 30;

/**
 * Rule 33: free floor the demon wanders between (front half of the hall, in plain view). Its
 * home and arrival spot is BOSS_SPOTS[0]; `BOSS_BOUNDS` clamps every position, also after a knock-back.
 */
export const BOSS_ROAM: readonly Point[] = [
  { x: 320, y: 302 },
  { x: 210, y: 298 },
  { x: 430, y: 298 },
  { x: 130, y: 294 },
  { x: 520, y: 296 },
  { x: 270, y: 290 },
  { x: 380, y: 290 },
];
/** The demon's shadow ends 4 px below its feet, so with y1 302 it stays 8 px above the HUD (rule 33). */
export const BOSS_BOUNDS = { x0: 70, x1: 570, y0: 286, y1: 302 } as const;
