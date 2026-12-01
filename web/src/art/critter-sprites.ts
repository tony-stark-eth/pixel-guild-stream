/**
 * The house residents as data: the cat, the broom spirit ("wisp") and the owl.
 * No DOM in here; web/src/art/critters.ts bakes and draws them.
 *
 * Every critter lives in a 24×24 frame with the feet point at (12, 22): row 21
 * is the lowest row a body may fill, row 22 is left for the outline. Grids are
 * drawn facing right.
 */
import type { CritterKind, CritterPose } from "../view.ts";
import { C } from "./palette.ts";
import { X } from "../hall/colors.ts";

/** One rectangle in frame coordinates with its CSS colour. */
export type CritterPx = readonly [x: number, y: number, w: number, h: number, color: string];

export const CRITTER_FRAME = { w: 24, h: 24, ax: 12, ay: 22 } as const;

export interface CritterSprite {
  /** Outlined. */
  body: CritterPx[];
  /** Drawn after the outline: eyes that shine, dust, the broom's glint. */
  fx: CritterPx[];
  /** The sprite is drawn this many pixels above its feet point (the wisp hovers). */
  lift: number;
  /** Half width of the ground shadow; 0 for none. */
  shadow: number;
  /** Pixels that keep their colour in the dark (redrawn after the light pass). */
  shine: CritterPx[];
}

/** Suggested length of one animation loop, in seconds. */
export const CRITTER_CYCLE_SECONDS: Record<CritterKind, Record<CritterPose, number>> = {
  cat: { walk: 0.56, sit: 3.2, sleep: 4, sweep: 3.2, look: 2.8 },
  wisp: { walk: 0.9, sit: 1.8, sleep: 1.8, sweep: 0.9, look: 1.8 },
  owl: { walk: 6, sit: 5, sleep: 5, sweep: 6, look: 6 },
};

const LEGEND: Record<string, string> = {
  // cat
  c: X.cat,
  l: X.catLight,
  p: X.catPatch,
  n: X.catNose,
  k: C.ink,
  g: X.catEye,
  // wisp
  w: X.wisp,
  h: X.wispLight,
  s: X.wispShade,
  i: X.wispInk,
  b: X.wispBlush,
  o: C.wood,
  O: C.woodLight,
  t: X.straw,
  T: X.strawDark,
  // owl
  u: X.owl,
  d: X.owlDark,
  f: X.owlFace,
  y: X.owlEye,
  q: X.owlBeak,
  v: X.owlChest,
};

type Grid = readonly string[];

function compile(rows: Grid, top: number, dx = 0): CritterPx[] {
  const out: CritterPx[] = [];
  rows.forEach((row, r) => {
    if (row.length !== CRITTER_FRAME.w) throw new Error(`critter grid row "${row}" is ${row.length} wide`);
    let c = 0;
    while (c < row.length) {
      const ch = row[c] as string;
      let end = c + 1;
      while (end < row.length && row[end] === ch) end++;
      if (ch !== ".") {
        const color = LEGEND[ch];
        if (color === undefined) throw new Error(`unknown critter grid character "${ch}"`);
        out.push([c + dx, top + r, end - c, 1, color]);
      }
      c = end;
    }
  });
  return out;
}

const flip = (rows: Grid): string[] => rows.map((row) => [...row].reverse().join(""));

// ── cat ─────────────────────────────────────────────────────────────────────

// Rows 12..21. Head to the right, tail up at the left.
const CAT_WALK_TOP = 11;
const CAT_BODY: Grid = [
  "..............c...c.....",
  ".p............c...c.....",
  ".p............ccccc.....",
  ".c............ckckc.....",
  ".c...ppccccccccccncc....".slice(0, 24),
  "..c.pppccccccccclll.....",
  "..ccccccccccccccll......",
  "...ccccccccccccc........",
];
const CAT_LEGS: readonly Grid[] = [
  // contact: legs spread
  ["...cc..c.....cc.c.......", "..cc...c.....c...c......", "..l....l.....l...l......"],
  // passing: legs under the body
  ["....cc.c....cc.c........", "....c..c....c..c........", "....l..l....l..l........"],
  // contact, other pair
  ["...c..cc....c..cc.......", "...c...cc...c...cc......", "...l....l...l....l......"],
  ["....cc.c....cc.c........", "....c..c....c..c........", "....l..l....l..l........"],
];
/** The tail sways while walking: the two top rows shift by a pixel. */
const CAT_TAIL_SWAY = [0, 0, 1, 1] as const;

function catWalk(frame: number): CritterSprite {
  const f = frame % 4;
  const rows = [...CAT_BODY];
  if (CAT_TAIL_SWAY[f] === 1) {
    rows[1] = `p${(rows[1] as string).slice(2, 24)}.`.replace(/^p/, "p.").slice(0, 24);
    rows[1] = `p.${(CAT_BODY[1] as string).slice(2)}`;
  }
  const bob = f === 1 || f === 3 ? 1 : 0;
  const body = [...compile(rows, CAT_WALK_TOP - bob), ...compile(CAT_LEGS[f] as Grid, CAT_WALK_TOP + 8)];
  return { body, fx: [], lift: 0, shadow: 7, shine: [] };
}

// Rows 9..21: upright, tail curled round the paws.
const CAT_SIT: Grid = [
  ".........c...c..........",
  ".........c...c..........",
  ".........ccccc..........",
  ".........ckckc..........",
  ".........ccncc..........",
  "........cccccc..........",
  ".......ccclllcc.........",
  ".......ccclllcc.........",
  "......pccclllcc.........",
  "......ppccllccc.........",
  "......ppccccccc.........",
  ".....pppccccccc.........",
  "....ppp.cl..cl..........",
];
const CAT_SIT_TOP = 9;

function withRow(rows: Grid, index: number, row: string): string[] {
  const out = [...rows];
  out[index] = row;
  return out;
}

function catSit(frame: number): CritterSprite {
  // 0,1 calm · 2 blink · 3 tail tip flicks
  let rows: string[] = [...CAT_SIT];
  if (frame % 4 === 2) rows = withRow(rows, 3, ".........ccccc..........");
  if (frame % 4 === 3) rows = withRow(withRow(rows, 12, "....pp..cl..cl.........."), 11, "....pppccccccc..........".replace("....ppp", "...p.pp").padEnd(24, "."));
  return { body: compile(rows, CAT_SIT_TOP), fx: [], lift: 0, shadow: 6, shine: [] };
}

function catLook(frame: number): CritterSprite {
  // Ears up, wide green eyes; the head turns: 0,1 right · 2 middle · 3,4 left · 5 middle
  const f = frame % 6;
  const shift = f <= 1 ? 1 : f === 3 || f === 4 ? -1 : 0;
  const head = [".........c...c..........", ".........c...c..........", ".........ccccc..........", ".........cgcgc..........", ".........ccncc.........."];
  const body = compile(CAT_SIT.slice(5), CAT_SIT_TOP + 5);
  const top = compile(head, CAT_SIT_TOP - 1, shift);
  // neck: the head sits one pixel higher, fill the gap
  body.push([9 + Math.min(0, shift), CAT_SIT_TOP + 4, 5 + Math.abs(shift), 1, X.cat]);
  const tail: CritterPx[] = f % 2 === 0 ? [] : [[4, 20, 1, 1, X.catPatch]];
  const eyes: CritterPx[] = [
    [10 + shift, CAT_SIT_TOP + 2, 1, 1, X.catEye],
    [12 + shift, CAT_SIT_TOP + 2, 1, 1, X.catEye],
  ];
  return { body: [...body, ...top, ...tail], fx: [], lift: 0, shadow: 6, shine: eyes };
}

// Rows 15..21: a curled loaf, head on the paws. Drawn head-left, then flipped.
const CAT_SLEEP: readonly Grid[] = [
  [
    "........................",
    ".....cc..pplllllc.......",
    ".....ppccccccppppc......",
    ".....ppccccccppppcc.....",
    ".....ckkckccccccppp.....".slice(0, 24),
    ".....ccncccccccccpp.....",
    ".....cccccpppppppp......",
  ],
  [
    ".........pplllllc.......",
    ".....cc.cccccccccc......",
    ".....ppccccccppppc......",
    ".....ppccccccppppcc.....",
    ".....ckkckccccccppp.....",
    ".....ccncccccccccpp.....",
    ".....cccccpppppppp......",
  ],
];

function catSleep(frame: number): CritterSprite {
  // 0,1 breathe out · 2,3 breathe in
  const rows = flip(CAT_SLEEP[frame % 4 < 2 ? 0 : 1] as Grid);
  return { body: compile(rows, 15), fx: [], lift: 0, shadow: 8, shine: [] };
}

// ── wisp ────────────────────────────────────────────────────────────────────

// Rows 3..16; it hovers, so the hem never touches the floor.
const WISP_BODY: Grid = [
  "..........h.............",
  ".........hw.............",
  ".......hwwww............",
  "......hhwwwww...........",
  ".....whhwwwwww..........",
  ".....wwwwiwwiw..........",
  ".....wwwwiwwiw..........",
  ".....wwwbwwwwb..........",
  ".....swwwwiiww..........",
  ".....swwwwwwww..........",
  ".....sswwwwwws..........",
  "......swwwwwws..........",
  "......sww.sww.s.........",
  ".......s...s............",
];
const WISP_HEM_B: Grid = ["......s.sww.sws.........", "........s...s..........."];
const WISP_TOP = 3;

/** Handle from the hand down to the floor, bristles at `reach` pixels in front. */
function broomDown(reach: number, lift: number): CritterPx[] {
  const out: CritterPx[] = [];
  // hand at (14, 14); bristle top at (15 + reach, 18 - lift)
  const x0 = 14;
  const y0 = 12;
  const x1 = 15 + reach;
  const y1 = 18 - lift;
  const steps = y1 - y0;
  for (let k = 0; k <= steps; k++) {
    const x = Math.round(x0 + ((x1 - x0) * k) / steps);
    out.push([x, y0 + k, 1, 1, k % 3 === 0 ? C.woodLight : C.wood]);
  }
  // bristles: a wedge, 4 rows
  for (let r = 0; r < 4; r++) {
    const y = y1 + r;
    if (y > 21) break;
    const w = 3 + r;
    const x = x1 - 1 + (reach > 2 ? 0 : reach < 2 ? -r + 1 : 0);
    out.push([x, y, w, 1, r === 0 ? X.strawDark : X.straw]);
    if (r > 0) out.push([x + 1 + ((r + reach) % 2), y, 1, 1, X.strawDark]);
  }
  return out;
}

function wispBody(hem: number): CritterPx[] {
  const rows = [...WISP_BODY];
  if (hem === 1) {
    rows[12] = WISP_HEM_B[0] as string;
    rows[13] = WISP_HEM_B[1] as string;
  }
  return compile(rows, WISP_TOP);
}

function wispSweep(frame: number): CritterSprite {
  // 0 broom far forward · 1 pulling back · 2 under the body · 3 swinging out
  const f = frame % 4;
  const reach = [5, 3, 1, 3][f] as number;
  const lift = f === 3 ? 1 : 0;
  const bob = f === 1 || f === 2 ? 1 : 0;
  const body = wispBody(f % 2).map(([x, y, w, h, c]) => [x, y + bob, w, h, c] as CritterPx);
  // arm reaching for the handle
  body.push([13, 12 + bob, 2, 1, X.wisp]);
  const broom = broomDown(reach, lift);
  const fx: CritterPx[] = [];
  // dust kicked up by the stroke
  if (f === 1) fx.push([20, 20, 1, 1, X.wispDust], [22, 19, 1, 1, X.wispDust]);
  if (f === 2) fx.push([19, 19, 1, 1, X.wispDust], [21, 17, 1, 1, X.wispDust], [23, 18, 1, 1, X.wispDust]);
  if (f === 3) fx.push([21, 15, 1, 1, X.wispDust]);
  return { body: [...broom, ...body], fx, lift: 0, shadow: 6, shine: [] };
}

function wispWalk(frame: number): CritterSprite {
  // The broom rests on the shoulder, bristles up; the spirit bobs along.
  const f = frame % 4;
  const bob = f === 1 ? 1 : f === 3 ? -1 : 0;
  const body = wispBody(f % 2).map(([x, y, w, h, c]) => [x, y + bob, w, h, c] as CritterPx);
  const broom: CritterPx[] = [];
  for (let k = 0; k < 11; k++) broom.push([15 - Math.round(k / 5), 4 + k + bob, 1, 1, k % 3 === 0 ? C.woodLight : C.wood]);
  broom.push([12, 0 + bob, 5, 1, X.straw], [12, 1 + bob, 5, 1, X.straw], [13, 2 + bob, 4, 1, X.straw], [13, 3 + bob, 3, 1, X.strawDark]);
  broom.push([13, 0 + bob, 1, 2, X.strawDark], [15, 0 + bob, 1, 2, X.strawDark]);
  body.push([13, 12 + bob, 2, 1, X.wisp]);
  return { body: [...broom, ...body], fx: [], lift: 0, shadow: 5, shine: [] };
}

// ── owl ─────────────────────────────────────────────────────────────────────

// Rows 10..21: head and shoulders, sitting on the window sill. Round head,
// ear tufts, big eyes in pale face discs, a speckled chest.
const OWL: Grid = [
  ".......d.........d......",
  ".......du.......ud......",
  ".......uuuuuuuuuuu......",
  ".......uffffuffffu......",
  ".......ufyyfufyyfu......",
  ".......ufyyfqfyyfu......",
  ".......uffffqffffu......",
  ".......uuuuvvvuuuu......",
  ".......duvvvvvvvud......",
  ".......duvdvvvdvud......",
  ".......duvvvdvvvud......",
  "........duvvvvvud.......",
];
const OWL_TOP = 10;
const OWL_LID_TOP = ".......ufddfufddfu......";
const OWL_SHUT_TOP = ".......uffffuffffu......";
const OWL_SHUT_LOW = ".......ufddfqfddfu......";

function owl(pose: CritterPose, frame: number): CritterSprite {
  let rows: string[] = [...OWL];
  let pupils: CritterPx[] = [];
  const eyeY = OWL_TOP + 5;
  const shut = (): void => {
    rows = withRow(withRow(rows, 4, OWL_SHUT_TOP), 5, OWL_SHUT_LOW);
  };
  if (pose === "look") {
    // 8 frames: ahead, ahead, left, left, ahead, blink, right, right
    const f = frame % 8;
    if (f === 5) shut();
    else {
      const dir = f === 2 || f === 3 ? -1 : f === 6 || f === 7 ? 1 : 0;
      pupils = [
        [dir < 0 ? 9 : 10, eyeY, 1, 1, C.ink],
        [dir > 0 ? 15 : 14, eyeY, 1, 1, C.ink],
      ];
    }
  } else {
    // dozing: heavy lids, one slow blink
    if (frame % 4 === 3) shut();
    else {
      rows = withRow(rows, 4, OWL_LID_TOP);
      pupils = [
        [10, eyeY, 1, 1, C.ink],
        [14, eyeY, 1, 1, C.ink],
      ];
    }
  }
  const body = compile(rows, OWL_TOP);
  const eyes: CritterPx[] = body.filter((p) => p[4] === X.owlEye);
  return { body, fx: pupils, lift: 0, shadow: 0, shine: [...eyes, ...pupils] };
}

// ── entry ───────────────────────────────────────────────────────────────────

const FRAMES: Record<CritterKind, Record<CritterPose, number>> = {
  cat: { walk: 4, sit: 4, sleep: 4, sweep: 4, look: 6 },
  wisp: { walk: 4, sit: 4, sleep: 4, sweep: 4, look: 4 },
  owl: { walk: 8, sit: 4, sleep: 4, sweep: 8, look: 8 },
};

export function critterFrameCount(kind: CritterKind, pose: CritterPose): number {
  return FRAMES[kind][pose];
}

/** Poses a critter has no drawing of fall back to its nearest one. */
export function buildCritter(kind: CritterKind, pose: CritterPose, frame: number): CritterSprite {
  switch (kind) {
    case "cat":
      if (pose === "walk") return catWalk(frame);
      if (pose === "sleep") return catSleep(frame);
      if (pose === "look") return catLook(frame);
      return catSit(frame);
    case "wisp":
      return pose === "sweep" ? wispSweep(frame) : wispWalk(frame);
    case "owl":
      return owl(pose === "look" || pose === "walk" || pose === "sweep" ? "look" : "sit", frame);
  }
}
