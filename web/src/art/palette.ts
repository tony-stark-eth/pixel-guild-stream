/**
 * The guild's colours, taken from the chosen mockup
 * (docs/visual-proposals/mockups/03-abenteurergilde.svg). Owned by the lead.
 * Painters use these names; a new colour is added here, not inline.
 */
import type { ModelFamily } from "../../../src/events.ts";

export const C = {
  // outlines and darks
  ink: "#1b1410",
  night: "#16121c",
  shadow: "#120d16",
  // stone wall
  stone: "#40364a",
  stoneDark: "#2d2535",
  stoneLight: "#4a3f55",
  stoneTrim: "#5d5466",
  // wood
  plank: "#7c5433",
  plankLight: "#845a37",
  plankDark: "#523520",
  wood: "#7a4e2c",
  woodDark: "#4a2f1b",
  woodDeep: "#2a1c14",
  woodLight: "#a3703f",
  beam: "#33241b",
  // parchment (HUD, notes, scrolls)
  parchment: "#ead9a8",
  parchmentLight: "#f6e3b0",
  parchmentEdge: "#c9b47c",
  parchmentDark: "#a08a55",
  text: "#3a2a18",
  textSoft: "#5a4326",
  textFaint: "#8a6f3f",
  // accents
  gold: "#f0c040",
  goldDark: "#b8892f",
  red: "#a8322d",
  redDark: "#7a2424",
  blue: "#3f6fb5",
  blueDark: "#335a94",
  green: "#4d8a4a",
  greenDark: "#2f5f46",
  teal: "#2f8f86",
  purple: "#5b3fa8",
  purpleDark: "#4a2f8f",
  // light and fire
  fire: "#ff8a2a",
  fireHot: "#ffd27a",
  fireDeep: "#ff7a1a",
  glow: "#ffe08a",
  crystal: "#58c8e8",
  // metal
  steel: "#aeb6c2",
  steelDark: "#6a707c",
  iron: "#77706a",
  // people
  skin: "#f1c9a0",
  boots: "#33241b",
  belt: "#2a1c14",
  // semantic
  ok: "#4d8a4a",
  fail: "#a8322d",
} as const;

/** Tunic colour per model family: [base, shade]. */
export const TUNIC: Record<ModelFamily, readonly [string, string]> = {
  fable: ["#5b3fa8", "#4a2f8f"],
  opus: ["#9c3b33", "#7a2424"],
  sonnet: ["#3f6fb5", "#335a94"],
  haiku: ["#3d7a5a", "#2f5f46"],
  other: ["#8a6a3f", "#6b4226"],
};

/** Skin and hair per variant (index = variant % length). */
export const SKIN = ["#f1c9a0", "#e0ac7e", "#c68a5c", "#8d5a3c"] as const;
export const HAIR = ["#3f2715", "#6b4226", "#d9a53a", "#16121c", "#9a5430", "#77706a"] as const;

// figures
/** Colours only the figure kit uses. */
export const FIG = {
  white: "#fbf6ea",
  whiteShade: "#cfc6b4",
  eye: "#2a1c14",
  blush: "#f09a8c",
  mouth: "#8a2d2d",
  pants: "#6b5140",
  pantsDark: "#4f3a2d",
  boot: "#7a4e2c",
  bootDark: "#3f2715",
  blade: "#eef3f8",
  glass: "#cfe9ee",
  potion: "#7be06a",
  potionDark: "#3fae4c",
  spark: "#fff3c2",
  hood: "#6a7d3a",
  hoodDark: "#46562a",
  hoodLight: "#8a9d4e",
  navy: "#34396b",
  navyDark: "#22264a",
  navyLight: "#4f5690",
  straw: "#e6c860",
  strawDark: "#b8963c",
  strawLight: "#f6e08e",
  bronze: "#d09a3c",
  bronzeDark: "#9a6a26",
  bronzeLight: "#f0c468",
  leaf: "#4f9a4a",
  leafDark: "#2f6a3a",
  leafLight: "#74bc62",
  tealDark: "#1f6a66",
  orb: "#fff6cf",
} as const;

/** Light edge of the tunic per model family. */
export const TUNIC_HI: Record<ModelFamily, string> = {
  fable: "#7d60cc",
  opus: "#c2574b",
  sonnet: "#62a0e0",
  haiku: "#58a67a",
  other: "#ad8a58",
};

/** Shade per entry of SKIN. */
export const SKIN_SHADE = ["#d9a57e", "#c48a5e", "#a66c44", "#6e4229"] as const;
/** Cheeks per entry of SKIN. */
export const BLUSH = ["#f09a8c", "#e2866f", "#c9684f", "#a85a44"] as const;
/** Shade and light per entry of HAIR. */
export const HAIR_SHADE = ["#2a1a0e", "#4a2d18", "#b07f24", "#0c0a10", "#73391d", "#55504c"] as const;
export const HAIR_LIGHT = ["#5d3c22", "#8a5a36", "#f0c862", "#2c2636", "#bf7242", "#9a938c"] as const;
/** Accent per variant (headbands, caps): [base, shade, light]. */
export const ACCENT = [
  ["#c23a34", "#8a2424", "#e2645a"],
  ["#f0c040", "#b8892f", "#ffe08a"],
  ["#2f9f96", "#1f6a66", "#5cc8be"],
  ["#eee6d2", "#bdb39c", "#ffffff"],
] as const;
