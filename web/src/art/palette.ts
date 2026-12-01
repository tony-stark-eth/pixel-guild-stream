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
