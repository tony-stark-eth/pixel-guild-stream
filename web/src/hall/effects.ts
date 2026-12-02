/**
 * One-shot happenings, plus the two props they move: the cart at the gate and
 * the alarm bell. Both are painted here on every frame (parked or hanging
 * still when no effect runs) so that an effect never doubles them.
 *
 * drawEffects paints on the world layer. drawEffectLabels paints the labels of
 * `chest` and `cart` on the text layer; call it after drawOverlays.
 */
import { C } from "../art/palette.ts";
import { FLOOR_BOTTOM, PROPS, STATIONS, TOP_BAND, W } from "../layout.ts";
import type { Ctx, DrawEffects, EffectView } from "../view.ts";
import { ATTACK_FLIGHT, EFFECT_SECONDS } from "../view.ts";
import { X } from "./colors.ts";
import { FONT_PIXEL } from "../hud/fonts.ts";
import { disc, frac, glow, hash, px } from "./hall.ts";

const clamp01 = (n: number): number => (n < 0 ? 0 : n > 1 ? 1 : n);
const easeOut = (n: number): number => 1 - (1 - clamp01(n)) * (1 - clamp01(n));
const easeIn = (n: number): number => clamp01(n) * clamp01(n);

// ── cart ────────────────────────────────────────────────────────────────────

interface CartState {
  x: number;
  /** Distance rolled, for the spokes. */
  roll: number;
  loaded: boolean;
  /** 0..1 while the load drops onto the bed. */
  drop: number;
}

/** Where the cart is during a `cart` effect. Shared by painter and label. */
export function cartState(age: number): CartState {
  const home = PROPS.cart.x;
  const out = W + 40;
  if (age < 0.8) return { x: home, roll: 0, loaded: true, drop: clamp01(age / 0.5) };
  if (age < 3.4) {
    const d = easeIn((age - 0.8) / 2.6) * (out - home);
    return { x: home + d, roll: d, loaded: true, drop: 1 };
  }
  const d = (1 - easeOut((age - 3.4) / 1.5)) * (out - home);
  return { x: home + d, roll: -d, loaded: false, drop: 0 };
}

function wheel(ctx: Ctx, cx: number, cy: number, roll: number): void {
  disc(ctx, cx, cy, 5, C.woodDeep);
  disc(ctx, cx, cy, 4, C.woodDark);
  disc(ctx, cx, cy, 3, C.beam);
  const turn = Math.floor(Math.abs(roll) / 4) % 2;
  if (turn === 0) {
    px(ctx, cx - 3, cy, 7, 1, C.woodLight);
    px(ctx, cx, cy - 3, 1, 7, C.woodLight);
  } else {
    for (let i = -2; i <= 2; i++) {
      px(ctx, cx + i, cy + i, 1, 1, C.woodLight);
      px(ctx, cx + i, cy - i, 1, 1, C.woodLight);
    }
  }
  px(ctx, cx, cy, 1, 1, C.gold);
}

function paintCart(ctx: Ctx, s: CartState): void {
  const x = Math.round(s.x);
  const y = PROPS.cart.y;
  // shadow
  ctx.fillStyle = "rgba(18,13,22,0.35)";
  ctx.fillRect(x - 15, y - 1, 32, 3);
  // shaft
  px(ctx, x + 14, y - 10, 12, 2, C.wood);
  px(ctx, x + 24, y - 12, 2, 5, C.woodDark);
  // load
  if (s.loaded) {
    const fall = Math.round((1 - easeOut(s.drop)) * 26);
    const bounce = s.drop >= 1 ? 0 : 0;
    const ly = y - 14 - fall + bounce;
    px(ctx, x - 11, ly - 9, 10, 9, C.woodLight); // crate
    px(ctx, x - 11, ly - 9, 10, 1, C.parchmentEdge);
    px(ctx, x - 11, ly - 5, 10, 1, C.woodDark);
    px(ctx, x - 7, ly - 9, 1, 9, C.woodDark);
    px(ctx, x + 1, ly - 7, 9, 7, C.parchment); // wrapped parcel
    px(ctx, x + 5, ly - 7, 1, 7, C.red);
    px(ctx, x + 1, ly - 4, 9, 1, C.red);
    px(ctx, x + 4, ly - 5, 3, 3, C.red);
    px(ctx, x - 4, ly - 13, 8, 4, C.parchmentLight); // scroll on top
    px(ctx, x - 4, ly - 13, 2, 4, C.parchmentEdge);
    px(ctx, x + 2, ly - 13, 2, 4, C.parchmentEdge);
  }
  // bed
  px(ctx, x - 15, y - 14, 30, 7, C.wood);
  px(ctx, x - 15, y - 14, 30, 1, C.woodLight);
  px(ctx, x - 15, y - 8, 30, 1, C.woodDark);
  for (let i = -15; i < 15; i += 6) px(ctx, x + i, y - 13, 1, 5, C.woodDark);
  px(ctx, x - 16, y - 16, 2, 9, C.woodDark);
  px(ctx, x + 14, y - 16, 2, 9, C.woodDark);
  px(ctx, x - 15, y - 11, 30, 1, C.iron);
  wheel(ctx, x - 9, y - 5, s.roll);
  wheel(ctx, x + 9, y - 5, s.roll);
}

// ── bell ────────────────────────────────────────────────────────────────────

function paintBell(ctx: Ctx, sway: number): void {
  const { x, y } = PROPS.bell;
  // bracket from the beam
  px(ctx, x - 1, TOP_BAND, 2, y - 7 - TOP_BAND, C.iron);
  px(ctx, x - 4, y - 8, 8, 2, C.iron);
  const rows: readonly (readonly [number, number])[] = [
    [-2, 4],
    [-3, 6],
    [-4, 8],
    [-4, 8],
    [-4, 8],
    [-5, 10],
    [-5, 10],
    [-6, 12],
    [-7, 14],
  ];
  rows.forEach(([dx, w], r) => {
    const sh = Math.round((sway * (r + 3)) / 11);
    px(ctx, x + dx + sh, y - 6 + r, w, 1, r === 8 ? C.goldDark : C.gold);
    px(ctx, x + dx + sh + 1, y - 6 + r, 1, 1, C.glow);
    px(ctx, x + dx + sh + w - 1, y - 6 + r, 1, 1, C.goldDark);
  });
  // clapper swings further than the bell
  const cl = Math.round(sway * 1.5);
  px(ctx, x - 1 + cl, y + 3, 2, 3, C.woodDeep);
}

// ── single effects ──────────────────────────────────────────────────────────

function paintFanfare(ctx: Ctx, age: number): void {
  const dur = EFFECT_SECONDS.fanfare;
  const open = easeOut(age / 0.5) * (1 - easeIn((age - (dur - 0.5)) / 0.5));
  // banners drop from the beam
  const xs = [76, 150, 258, 296, 480, 600];
  xs.forEach((x, i) => {
    const len = Math.round((44 + (i % 2) * 10) * open);
    if (len <= 0) return;
    const sway = Math.round(Math.sin(age * 5 + i) * 1.2);
    const base = i % 2 ? C.gold : C.green;
    const dark = i % 2 ? C.goldDark : C.greenDark;
    px(ctx, x - 8, TOP_BAND, 16, 2, C.goldDark);
    px(ctx, x - 7, TOP_BAND + 2, 14, Math.max(0, len - 6), base);
    px(ctx, x - 7, TOP_BAND + 2, 2, Math.max(0, len - 6), dark);
    for (let k = 0; k < 6 && len > 6; k++) {
      px(ctx, x - 7 + (k > 2 ? sway : 0), TOP_BAND + len - 4 + k, 7 - k, 1, base);
      px(ctx, x + k + (k > 2 ? sway : 0), TOP_BAND + len - 4 + k, 7 - k, 1, base);
    }
    if (len > 26) {
      // check mark
      const cy = TOP_BAND + 14;
      const mark = i % 2 ? C.greenDark : C.glow;
      px(ctx, x - 4, cy + 3, 2, 2, mark);
      px(ctx, x - 2, cy + 5, 2, 2, mark);
      px(ctx, x, cy + 3, 2, 2, mark);
      px(ctx, x + 2, cy + 1, 2, 2, mark);
      px(ctx, x + 3, cy - 1, 2, 2, mark);
    }
  });
  // two horns beside the crest
  if (open > 0.3) {
    for (const dir of [-1, 1] as const) {
      const hx = PROPS.banner.x + dir * 34;
      const blow = Math.floor(age * 6) % 2;
      const hy = TOP_BAND + 16;
      for (let k = 0; k < 10; k++) px(ctx, hx + dir * k - (dir < 0 ? 1 : 0), hy + k, 2, 2 + (k > 6 ? k - 6 : 0), C.gold);
      for (let k = 0; k < 10; k += 3) px(ctx, hx + dir * k - (dir < 0 ? 1 : 0), hy + k, 1, 1, C.glow);
      px(ctx, hx + dir * 10 - 2, hy + 9, 5, 7, C.gold);
      px(ctx, hx + dir * 10 - 2, hy + 9, 5, 1, C.glow);
      px(ctx, hx + dir * 10 - 2, hy + 15, 5, 1, C.goldDark);
      px(ctx, hx - dir * 2, hy - 2, 3, 3, C.goldDark); // mouthpiece
      px(ctx, hx + dir * (16 + blow * 2), hy + 18 + blow, 2, 2, C.glow);
      px(ctx, hx + dir * (20 + blow * 2), hy + 23 - blow, 2, 1, C.glow);
      px(ctx, hx + dir * (15 + blow), hy + 10, 1, 2, C.glow);
    }
  }
  // confetti
  const n = 170;
  for (let i = 0; i < n; i++) {
    const start = hash(i * 3.7) * 1.6;
    const life = age - start;
    if (life < 0) continue;
    const speed = 46 + hash(i * 1.9) * 60;
    const y = TOP_BAND + life * speed;
    if (y > FLOOR_BOTTOM - 4) continue;
    const x = hash(i * 7.1) * W + Math.sin(life * 4 + i) * 6;
    const flip = Math.floor(life * 8 + i) % 2;
    const big = i % 3 === 0 ? 1 : 0;
    px(ctx, x, y, flip ? 3 + big : 2, flip ? 2 : 3 + big, X.confetti[i % X.confetti.length] as string);
  }
}

function paintAlarm(ctx: Ctx, age: number): void {
  const dur = EFFECT_SECONDS.alarm;
  const fade = 1 - easeIn((age - (dur - 0.8)) / 0.8);
  const beat = Math.sin(age * 7) * Math.sin(age * 7);
  ctx.fillStyle = `rgba(168,50,45,${(0.08 + 0.14 * beat) * fade})`;
  ctx.fillRect(0, TOP_BAND, W, FLOOR_BOTTOM - TOP_BAND);
  // sound rings from the bell
  const { x, y } = PROPS.bell;
  for (let k = 0; k < 3; k++) {
    const p = frac(age * 1.6 + k / 3);
    const r = 10 + p * 26;
    ctx.save();
    ctx.globalAlpha = (1 - p) * fade;
    for (let a = -3; a <= 3; a++) {
      const ang = a * 0.22;
      px(ctx, x - Math.cos(ang) * r, y + Math.sin(ang) * r, 2, 2, k % 2 ? C.gold : C.red);
      px(ctx, x + Math.cos(ang) * r, y + Math.sin(ang) * r, 2, 2, k % 2 ? C.gold : C.red);
    }
    ctx.restore();
  }
  glow(ctx, x, y, 26, C.red, 0.1 * beat * fade);
}

/** Where the result card of a `chest` effect floats. Shared by painter and label. */
export function chestCard(age: number): { x: number; y: number; w: number; h: number; alpha: number } {
  const c = PROPS.chest;
  const rise = easeOut((age - 0.5) / 1.0);
  const bob = Math.round(Math.sin(age * 2.4) * 1.5);
  const alpha = clamp01((age - 0.5) / 0.3) * (1 - clamp01((age - 5.2) / 0.8));
  return { x: c.x - 26, y: Math.round(c.y - 22 - rise * 44) + bob, w: 52, h: 16, alpha };
}

/** Rule 42: a treasure chest opens in the middle of the hall; rays out of the open lid, a coin rain, sparkles. Lasts EFFECT_SECONDS.legendary. */
function paintLegendary(ctx: Ctx, age: number): void {
  const dur = EFFECT_SECONDS.legendary;
  const cx = 320;
  const cy = 250;
  const fade = clamp01(1 - easeIn((age - (dur - 0.9)) / 0.9));
  const pop = easeOut(age / 0.45);
  const open = easeOut((age - 0.45) / 0.45);
  const lift = Math.round((1 - pop) * 14);
  // the opening of the chest in world coordinates (the chest is drawn at twice the size about its feet)
  const mouthY = cy + (lift - 15) * 2;
  ctx.save();
  ctx.globalAlpha = fade;
  // behind the chest: the flash, a wide warm glow and the rays out of the open lid. All additive, none of it on the chest itself.
  if (age < 0.7) glow(ctx, cx, cy - 30, 200, "#ffe9a0", 0.3 * (1 - age / 0.7));
  if (open > 0.05) {
    glow(ctx, cx, mouthY - 10, 84 + Math.sin(age * 6) * 4, C.gold, 0.2 * open * fade);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let k = -5; k <= 5; k++) {
      const len = (96 + (Math.floor(age * 5 + k * 2) % 3) * 8) * open;
      ctx.globalAlpha = 0.2 * fade * (1 - Math.abs(k) / 7);
      for (let j = 0; j < len; j += 2) px(ctx, cx + k * (2 + j * 0.34), mouthY - 6 - j, 2, 2, "#fff0b0");
    }
    ctx.restore();
  }
  // the chest: dark wood, gold fittings, a dark outline, the lid standing open behind the opening. Opaque.
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(2, 2);
  ctx.translate(-cx, -cy);
  const y = cy + lift;
  const INK = "#1a0e08";
  const WOOD = "#6a3e1c";
  const WOOD_DARK = "#44260f";
  const WOOD_LIGHT = "#8a5428";
  const GOLD = "#d8a830";
  const GOLD_DARK = "#8a6418";
  const up = Math.round(open * 12); // how far the lid has swung up
  if (open > 0.05) {
    // the lid, open: its inner face looks at us, framed in gold
    px(ctx, cx - 14, y - 15 - up - 9, 28, 10, INK);
    px(ctx, cx - 13, y - 15 - up - 8, 26, 8, WOOD_DARK);
    px(ctx, cx - 12, y - 15 - up - 7, 24, 6, "#7a4a22");
    px(ctx, cx - 13, y - 15 - up - 8, 26, 1, GOLD);
    px(ctx, cx - 13, y - 15 - up - 1, 26, 1, GOLD_DARK);
    px(ctx, cx - 13, y - 15 - up - 8, 2, 8, GOLD);
    px(ctx, cx + 11, y - 15 - up - 8, 2, 8, GOLD);
    // the hinges tying it to the body
    px(ctx, cx - 9, y - 15 - up, 2, up + 2, GOLD_DARK);
    px(ctx, cx + 7, y - 15 - up, 2, up + 2, GOLD_DARK);
  }
  // the body
  px(ctx, cx - 15, y - 15, 30, 16, INK);
  px(ctx, cx - 14, y - 14, 28, 14, WOOD);
  for (let r = 0; r < 3; r++) px(ctx, cx - 14, y - 11 + r * 4, 28, 1, WOOD_DARK); // planks
  px(ctx, cx - 14, y - 14, 28, 1, WOOD_LIGHT);
  px(ctx, cx - 14, y - 14, 28, 3, WOOD_LIGHT);
  px(ctx, cx - 14, y - 12, 28, 1, WOOD);
  for (const bx of [cx - 13, cx - 5, cx + 3, cx + 11]) {
    px(ctx, bx, y - 14, 3, 14, GOLD); // iron-and-gold bands
    px(ctx, bx, y - 14, 1, 14, "#f0c850");
    px(ctx, bx + 2, y - 14, 1, 14, GOLD_DARK);
  }
  px(ctx, cx - 14, y - 1, 28, 1, WOOD_DARK);
  px(ctx, cx - 3, y - 9, 6, 7, INK); // lock plate
  px(ctx, cx - 2, y - 8, 4, 5, GOLD);
  px(ctx, cx - 1, y - 6, 2, 2, INK);
  if (open > 0.05) {
    // inside: a heap of gold, lighter than the wood, with bright coins on top
    px(ctx, cx - 13, y - 18, 26, 4, INK);
    px(ctx, cx - 12, y - 17, 24, 3, "#e8b838");
    px(ctx, cx - 10, y - 19, 20, 2, "#f6d060");
    px(ctx, cx - 6, y - 20, 12, 1, "#fff0a0");
    for (let k = 0; k < 7; k++) px(ctx, cx - 11 + k * 3 + (k % 2), y - 18 - (k % 3 === 0 ? 1 : 0), 2, 1, "#fff6c8");
  }
  ctx.restore();
  // over the open chest: only a small warm shimmer of the gold inside, not a wash over the wood
  if (open > 0.05) glow(ctx, cx, mouthY - 4, 30, "#ffe08a", 0.12 * open * fade);
  // the rain of coins: they fall from above, land, bounce a little and lie there until the end
  for (let i = 0; i < 70; i++) {
    const start = 0.7 + hash(i * 5.1) * 3.8;
    if (age < start) continue;
    const x = cx + (hash(i * 3.7) - 0.5) * 190;
    const floorY = 250 + hash(i * 9.3) * 44;
    const fall = (age - start) * 130;
    const y0 = -6 + fall;
    const landed = y0 >= floorY;
    const bounce = landed ? Math.max(0, 5 - (age - start - (floorY + 6) / 130) * 14) : 0;
    const yy = landed ? floorY - Math.abs(Math.sin((age - start) * 9)) * bounce : y0;
    const w = landed ? 3 : 1 + (Math.floor(age * 12 + i) % 3);
    px(ctx, x - 1, yy, w + 1, 4, "#1a0e08");
    px(ctx, x - 1, yy, w, 3, "#e8b838");
    px(ctx, x - 1, yy, w, 1, "#fff0a0");
  }
  // sparkles rising from the opening
  for (let k = 0; k < 12; k++) {
    const p = frac(age * 0.8 + hash(k * 3.1));
    const sx = cx + (hash(k * 5.7) - 0.5) * 60;
    const sy = mouthY - 6 - p * 70;
    if (open < 0.2 || Math.floor(age * 8 + k) % 3 === 0) continue;
    px(ctx, sx, sy, 1, 1, X.white);
    if (p < 0.5) {
      px(ctx, sx - 1, sy, 3, 1, C.glow);
      px(ctx, sx, sy - 1, 1, 3, C.glow);
    }
  }
  ctx.restore();
}

/** Rule 42: night shift: the moon rises larger for a moment and an owl lands on the sill. Lasts EFFECT_SECONDS.nightshift. */
function paintNightShift(ctx: Ctx, age: number): void {
  const dur = EFFECT_SECONDS.nightshift;
  const bump = Math.sin(Math.PI * clamp01(age / dur)) ** 0.6;
  const mx = 557;
  const my = 108;
  ctx.save();
  glow(ctx, mx, my, 40 + 18 * bump, "#8aa0f0", 0.28 * bump);
  // the moon: a disc that swells, with a few craters
  const r = Math.round(5 + 6 * bump);
  for (let dy = -r; dy <= r; dy++) {
    const half = Math.floor(Math.sqrt(r * r - dy * dy) + 0.5);
    px(ctx, mx - half, my + dy, half * 2 + 1, 1, "#eef2ff");
  }
  px(ctx, mx - Math.round(r * 0.4), my - Math.round(r * 0.3), 2, 2, "#c6cff0");
  px(ctx, mx + Math.round(r * 0.2), my + Math.round(r * 0.3), 3, 2, "#c6cff0");
  // the owl: swoops in from the left, lands on the sill, blinks, stays until the end
  const sill = { x: 552, y: 144 };
  const flight = clamp01(age / 2.2);
  const settle = easeOut(flight);
  const ox = 380 + (sill.x - 380) * settle;
  const arc = Math.sin(flight * Math.PI) * 34;
  const oy = 96 + (sill.y - 96) * settle - arc;
  const flying = flight < 1;
  const flap = Math.floor(age * 10) % 2 === 0;
  const fadeOut = clamp01(1 - easeIn((age - (dur - 0.8)) / 0.8));
  ctx.globalAlpha = fadeOut;
  const bx = Math.round(ox);
  const by = Math.round(oy);
  px(ctx, bx - 3, by - 8, 7, 8, "#5a4630"); // body
  px(ctx, bx - 2, by - 6, 5, 5, "#d8c8a0"); // chest
  px(ctx, bx - 3, by - 10, 2, 3, "#5a4630"); // ear tufts
  px(ctx, bx + 2, by - 10, 2, 3, "#5a4630");
  const blink = !flying && Math.floor(age * 1.3) % 4 === 0 && frac(age * 1.3) < 0.18;
  px(ctx, bx - 2, by - 8, 2, 2, blink ? "#5a4630" : "#ffd040");
  px(ctx, bx + 1, by - 8, 2, 2, blink ? "#5a4630" : "#ffd040");
  if (flying) {
    // wings out, beating
    const wy = flap ? by - 11 : by - 4;
    px(ctx, bx - 11, wy, 8, 3, "#4a3826");
    px(ctx, bx + 4, wy, 8, 3, "#4a3826");
    px(ctx, bx - 13, wy + (flap ? 2 : -1), 3, 2, "#4a3826");
    px(ctx, bx + 11, wy + (flap ? 2 : -1), 3, 2, "#4a3826");
  } else {
    px(ctx, bx - 4, by - 6, 2, 5, "#4a3826"); // folded wings
    px(ctx, bx + 3, by - 6, 2, 5, "#4a3826");
    px(ctx, bx - 2, by, 2, 1, "#c08a3a"); // feet
    px(ctx, bx + 1, by, 2, 1, "#c08a3a");
  }
  ctx.restore();
}

function paintChest(ctx: Ctx, age: number): void {
  const c = PROPS.chest;
  const dur = EFFECT_SECONDS.chest;
  const open = easeOut(age / 0.4) * (1 - easeIn((age - (dur - 0.5)) / 0.5));
  if (open > 0.1) {
    // lid thrown back
    const lift = Math.round(open * 7);
    px(ctx, c.x - 8, c.y - 13, 16, 5, C.shadow);
    px(ctx, c.x - 7, c.y - 12, 14, 3, C.gold); // treasure inside
    px(ctx, c.x - 5, c.y - 13, 3, 1, C.glow);
    px(ctx, c.x + 2, c.y - 13, 2, 1, C.glow);
    px(ctx, c.x - 8, c.y - 14 - lift, 16, 3, C.woodDark);
    px(ctx, c.x - 8, c.y - 14 - lift, 16, 1, C.woodLight);
    px(ctx, c.x - 6, c.y - 14 - lift, 2, 3, C.goldDark);
    px(ctx, c.x + 4, c.y - 14 - lift, 2, 3, C.goldDark);
    // rays
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let k = -3; k <= 3; k++) {
      const len = 20 + (Math.floor(age * 6 + k) % 2) * 6;
      ctx.globalAlpha = 0.16 * open;
      for (let j = 0; j < len; j += 2) px(ctx, c.x + k * (1 + j * 0.28), c.y - 14 - j, 2, 2, C.glow);
    }
    ctx.restore();
    glow(ctx, c.x, c.y - 12, 26 + Math.sin(age * 5) * 2, C.gold, 0.12 * open);
    // sparkles
    for (let k = 0; k < 8; k++) {
      const p = frac(age * 0.9 + hash(k * 3.1));
      const sx = c.x + (hash(k * 5.7) - 0.5) * 44;
      const sy = c.y - 14 - p * 46;
      if (Math.floor(age * 8 + k) % 3 === 0) continue;
      px(ctx, sx, sy, 1, 1, X.white);
      if (p < 0.5) {
        px(ctx, sx - 1, sy, 3, 1, C.glow);
        px(ctx, sx, sy - 1, 1, 3, C.glow);
      }
    }
  }
  // result card
  const card = chestCard(age);
  if (card.alpha > 0) {
    ctx.save();
    ctx.globalAlpha = card.alpha;
    px(ctx, card.x + 2, card.y + 2, card.w, card.h, "rgba(18,13,22,0.45)");
    px(ctx, card.x, card.y, card.w, card.h, C.parchment);
    px(ctx, card.x, card.y, card.w, 1, C.parchmentLight);
    px(ctx, card.x, card.y + card.h - 1, card.w, 1, C.parchmentDark);
    px(ctx, card.x, card.y, 3, card.h, C.parchmentEdge);
    px(ctx, card.x + card.w - 3, card.y, 3, card.h, C.parchmentEdge);
    // green seal with ribbon
    disc(ctx, card.x + card.w - 3, card.y + card.h - 2, 4, C.green);
    disc(ctx, card.x + card.w - 3, card.y + card.h - 2, 2, C.greenDark);
    px(ctx, card.x + card.w - 5, card.y + card.h + 2, 2, 4, C.green);
    px(ctx, card.x + card.w - 2, card.y + card.h + 2, 2, 3, C.greenDark);
    ctx.restore();
  }
}

/** Where the flag above the loaded cart is. Null when no flag shows. */
export function cartFlag(age: number): { x: number; y: number; w: number; h: number } | null {
  const s = cartState(age);
  if (!s.loaded || s.drop < 1) return null;
  const w = 46;
  const x = Math.round(s.x) - 30;
  if (x > W - 8) return null;
  return { x, y: PROPS.cart.y - 46, w, h: 12 };
}

function paintCartFlag(ctx: Ctx, age: number): void {
  const f = cartFlag(age);
  if (!f) return;
  const wave = Math.floor(age * 6) % 2;
  px(ctx, f.x + f.w, f.y - 2, 1, 32, C.woodLight); // pole on the cart
  px(ctx, f.x + f.w - 1, f.y - 3, 3, 2, C.gold);
  px(ctx, f.x + 1, f.y + 1, f.w, f.h, "rgba(18,13,22,0.4)");
  px(ctx, f.x, f.y, f.w, f.h, C.parchment);
  px(ctx, f.x, f.y, f.w, 1, C.parchmentLight);
  px(ctx, f.x, f.y + f.h - 1, f.w, 1, C.parchmentDark);
  px(ctx, f.x - 2, f.y + 1 + wave, 2, f.h - 2, C.parchment);
  px(ctx, f.x - 3, f.y + 3 + wave, 1, f.h - 6, C.parchmentEdge);
}

function paintOrder(ctx: Ctx, age: number): void {
  const fromX = STATIONS.door.slots[0]?.x ?? 24;
  const fromY = 196;
  const toX = 136;
  const toY = 168;
  const p = easeOut(age / 1.5);
  if (age < 1.5) {
    const x = fromX + (toX - fromX) * p;
    const y = fromY + (toY - fromY) * p - Math.sin(p * Math.PI) * 44;
    // trail
    for (let k = 1; k <= 5; k++) {
      const q = Math.max(0, p - k * 0.035);
      const tx = fromX + (toX - fromX) * q;
      const ty = fromY + (toY - fromY) * q - Math.sin(q * Math.PI) * 44;
      if (k % 2) px(ctx, tx, ty + 2, 1, 1, C.glow);
    }
    const spin = Math.floor(age * 10) % 2;
    if (spin) {
      px(ctx, x - 4, y, 9, 4, C.parchmentLight);
      px(ctx, x - 5, y - 1, 2, 6, C.parchmentEdge);
      px(ctx, x + 4, y - 1, 2, 6, C.parchmentEdge);
      px(ctx, x - 1, y + 1, 3, 3, C.red);
    } else {
      px(ctx, x - 2, y - 3, 5, 9, C.parchmentLight);
      px(ctx, x - 3, y - 4, 7, 2, C.parchmentEdge);
      px(ctx, x - 3, y + 5, 7, 2, C.parchmentEdge);
      px(ctx, x - 1, y, 3, 3, C.red);
    }
  } else {
    // lands: a burst on the board
    const q = clamp01((age - 1.5) / 0.5);
    const r = 3 + q * 12;
    ctx.save();
    ctx.globalAlpha = 1 - q;
    for (let k = 0; k < 8; k++) {
      const ang = (k / 8) * Math.PI * 2;
      px(ctx, toX + Math.cos(ang) * r, toY + Math.sin(ang) * r, 2, 2, k % 2 ? C.gold : X.white);
    }
    ctx.restore();
    glow(ctx, toX, toY, 18, C.glow, 0.14 * (1 - q));
  }
}

function paintCourier(ctx: Ctx, e: Extract<EffectView, { kind: "courier" }>): void {
  const p = clamp01(e.age / EFFECT_SECONDS.courier);
  const q = p * p * (3 - 2 * p);
  const lift = 34;
  const x0 = e.fromX;
  const y0 = e.fromY - lift;
  const x1 = e.toX;
  const y1 = e.toY - lift;
  const at = (u: number): [number, number] => [x0 + (x1 - x0) * u, y0 + (y1 - y0) * u - Math.sin(u * Math.PI) * 26];
  for (let k = 1; k <= 9; k++) {
    const u = q - k * 0.028;
    if (u < 0) break;
    const [tx, ty] = at(u);
    if (k % 3 === 0) px(ctx, tx, ty + 1, 2, 2, C.gold);
    else px(ctx, tx, ty + 2, 1, 1, k % 2 ? X.white : C.parchmentEdge);
  }
  const [x, y] = at(q);
  const dir = x1 >= x0 ? 1 : -1;
  const flap = Math.floor(e.age * 12) % 2;
  glow(ctx, x, y, 12, C.glow, 0.08);
  // paper bird with a wax seal
  px(ctx, x - 5, y, 10, 3, C.parchmentLight);
  px(ctx, x - 5, y + 2, 10, 1, C.parchmentEdge);
  px(ctx, x + dir * 5, y, 2, 2, C.parchmentLight); // head
  px(ctx, x + dir * 7, y + 1, 1, 1, C.gold); // beak
  px(ctx, x - dir * 6, y - 1, 2, 3, C.parchment); // tail
  px(ctx, x - dir * 8, y - 2, 2, 2, C.parchmentEdge);
  if (flap) {
    px(ctx, x - 3, y - 4, 6, 4, C.parchment);
    px(ctx, x - 2, y - 6, 4, 2, C.parchmentLight);
    px(ctx, x - 1, y - 7, 2, 1, X.white);
  } else {
    px(ctx, x - 3, y + 3, 6, 3, C.parchment);
    px(ctx, x - 2, y + 6, 4, 1, C.parchmentEdge);
  }
  px(ctx, x - 1, y, 2, 2, C.red);
}

function paintPoof(ctx: Ctx, e: Extract<EffectView, { kind: "poof" }>): void {
  const p = clamp01(e.age / EFFECT_SECONDS.poof);
  const cy = e.y - 16;
  ctx.save();
  ctx.globalAlpha = 1 - p * p;
  for (let k = 0; k < 7; k++) {
    const ang = (k / 7) * Math.PI * 2 + 0.4;
    const r = 3 + p * 13;
    const size = p < 0.35 ? 4 : p < 0.7 ? 3 : 2;
    px(ctx, e.x + Math.cos(ang) * r - size / 2, cy + Math.sin(ang) * r * 0.8 - size / 2, size, size, k % 2 ? C.parchmentLight : X.white);
  }
  if (p < 0.3) disc(ctx, e.x, cy, 5 - p * 10, X.white);
  ctx.restore();
}

/** Rule 32: the two door leaves swing open inward, warm light spills across the floor. */
function paintDoors(ctx: Ctx, age: number): void {
  const d = STATIONS.door;
  const open = easeOut(age / 0.9);
  const fade = 1 - clamp01((age - 1.7) / 0.8);
  const top = 150;
  const bottom = 216;
  ctx.save();
  ctx.globalAlpha = fade;
  // light on the floor, fanning out to the right
  for (let k = 0; k < 6; k++) {
    const len = (30 + k * 9) * open;
    ctx.globalAlpha = fade * (0.16 - k * 0.02);
    ctx.fillStyle = "#ffd98a";
    ctx.fillRect(d.x1 - 4, bottom + 4 + k * 5, len, 5);
  }
  ctx.globalAlpha = fade * 0.28 * open;
  ctx.fillStyle = "#ffe9b0";
  ctx.fillRect(d.x0 + 4, top + 2, d.x1 - d.x0 - 8, bottom - top - 2);
  ctx.globalAlpha = fade;
  // leaves, hinged at the jambs, narrowing as they swing open
  const half = (d.x1 - d.x0) / 2;
  const w = Math.max(1, Math.round(half * (1 - open * 0.85)));
  for (const side of [-1, 1] as const) {
    const x = side < 0 ? d.x0 : d.x1 - w;
    px(ctx, x, top, w, bottom - top, C.woodDark);
    px(ctx, x, top, w, 1, C.woodLight);
    px(ctx, side < 0 ? x + w - 1 : x, top, 1, bottom - top, C.woodDeep);
    if (w > 5) for (let y = top + 8; y < bottom - 4; y += 10) px(ctx, x + 1, y, w - 2, 1, C.iron);
  }
  ctx.restore();
}


/** Rule 33: a small star of rays that grows and fades. */
function burstStar(ctx: Ctx, x: number, y: number, q: number, reach: number, rays: number, c1: string, c2: string): void {
  ctx.save();
  ctx.globalAlpha = 1 - q;
  for (let k = 0; k < rays; k++) {
    const ang = (k / rays) * Math.PI * 2 + 0.3;
    const r = reach * (0.35 + q * 0.65);
    px(ctx, x + Math.cos(ang) * r - 1, y + Math.sin(ang) * r - 1, 2, 2, k % 2 ? c1 : c2);
    if (q < 0.5) px(ctx, x + Math.cos(ang) * r * 0.6 - 0.5, y + Math.sin(ang) * r * 0.6 - 0.5, 1, 1, X.white);
  }
  ctx.restore();
}

/** Rule 33: the swing and the spark of an agent, the arrow-borne magic bolt of a viewer, and the flash where it lands. */
function paintAttack(ctx: Ctx, e: Extract<EffectView, { kind: "attack" }>): void {
  const flight = e.big ? ATTACK_FLIGHT.big : ATTACK_FLIGHT.small;
  const dir = e.toX >= e.fromX ? 1 : -1;
  if (e.age < flight) {
    const p = clamp01(e.age / flight);
    const lift = e.big ? 20 : 6;
    const at = (u: number): [number, number] => [e.fromX + (e.toX - e.fromX) * u, e.fromY + (e.toY - e.fromY) * u - Math.sin(u * Math.PI) * lift];
    if (e.big) {
      for (let k = 1; k <= 9; k++) {
        const u = p - k * 0.03;
        if (u < 0) break;
        const [tx, ty] = at(u);
        ctx.save();
        ctx.globalAlpha = 1 - k / 10;
        px(ctx, tx - 1, ty - 1, k < 4 ? 3 : 2, k < 4 ? 3 : 2, k % 2 ? C.crystal : X.white);
        ctx.restore();
      }
      // sparkles shed along the path: they hang where the bolt was and twinkle out
      for (let k = 0; k < 16; k++) {
        const u = p - 0.02 - k * 0.04;
        if (u < 0) break;
        const [sx, sy] = at(u);
        const dx = (hash(k * 3.1 + 1) - 0.5) * 10;
        const dy = (hash(k * 5.3 + 2) - 0.5) * 10 + k * 0.6;
        if (Math.floor(e.age * 14 + k) % 3 === 0) continue;
        ctx.save();
        ctx.globalAlpha = 1 - k / 17;
        px(ctx, sx + dx, sy + dy, 1, 1, k % 2 ? X.white : C.glow);
        if (k % 4 === 1) {
          px(ctx, sx + dx - 1, sy + dy, 3, 1, C.crystal);
          px(ctx, sx + dx, sy + dy - 1, 1, 3, C.crystal);
        }
        ctx.restore();
      }
      const [x, y] = at(p);
      glow(ctx, x, y, 16, C.crystal, 0.18);
      disc(ctx, x, y, 3, C.crystal);
      disc(ctx, x, y, 2, X.white);
      px(ctx, x - dir * 6, y - 1, 3, 2, C.glow);
    } else {
      const [x, y] = at(p);
      px(ctx, x - 1, y - 1, 3, 3, C.glow);
      px(ctx, x, y, 1, 1, X.white);
      const [tx, ty] = at(Math.max(0, p - 0.12));
      px(ctx, tx, ty, 1, 1, C.gold);
    }
    // the swing at the source: a crescent in front of the agent
    if (!e.big && e.age < 0.16) {
      ctx.save();
      ctx.globalAlpha = 1 - e.age / 0.16;
      const sweep = e.age / 0.16;
      for (let a = -3; a <= 3; a++) {
        const ang = (a / 3) * 1.0 + (sweep - 0.5) * 1.1;
        px(ctx, e.fromX + dir * (8 + Math.cos(ang) * 9 - 6) - 1, e.fromY + Math.sin(ang) * 9 - 1, 2, 2, Math.abs(a) < 2 ? X.white : C.steel);
      }
      ctx.restore();
    }
    return;
  }
  const q = clamp01((e.age - flight) / (e.big ? 0.45 : 0.3));
  if (q >= 1) return;
  const size = e.big ? 1 : 0.55;
  if (q < 0.4) {
    ctx.save();
    ctx.globalAlpha = 1 - q / 0.4;
    disc(ctx, e.toX, e.toY, (e.big ? 9 : 5) * (1 - q * 0.8), X.white);
    ctx.restore();
  }
  glow(ctx, e.toX, e.toY, 30 * size, C.glow, 0.28 * (1 - q));
  burstStar(ctx, e.toX, e.toY, q, 18 * size, e.big ? 12 : 6, C.gold, X.white);
  if (e.big) {
    ctx.save();
    ctx.globalAlpha = (1 - q) * 0.8;
    for (let k = 0; k < 16; k++) {
      const ang = (k / 16) * Math.PI * 2;
      px(ctx, e.toX + Math.cos(ang) * (6 + q * 22) - 1, e.toY + Math.sin(ang) * (6 + q * 22) * 0.7 - 1, 2, 2, C.crystal);
    }
    ctx.restore();
  }
}

/** Rule 35: a short golden burst, sparks rising, a ring spreading. */
function paintRankUp(ctx: Ctx, e: Extract<EffectView, { kind: "rankup" }>): void {
  const p = clamp01(e.age / EFFECT_SECONDS.rankup);
  const cy = e.y - 22;
  glow(ctx, e.x, cy, 34, C.gold, 0.28 * (1 - p));
  ctx.save();
  ctx.globalAlpha = 1 - p * p;
  for (let k = 0; k < 14; k++) {
    const ang = (k / 14) * Math.PI * 2;
    const r = 6 + easeOut(p) * 24;
    px(ctx, e.x + Math.cos(ang) * r - 1, cy + Math.sin(ang) * r * 0.7 - 1, 2, 2, k % 2 ? C.gold : C.glow);
  }
  for (let k = 0; k < 8; k++) {
    const life = frac(p * 1.1 + hash(k * 2.3) * 0.4);
    const sx = e.x + (hash(k * 4.1) - 0.5) * 26;
    const sy = cy + 8 - life * 34;
    px(ctx, sx, sy, 1, 3, X.white);
    px(ctx, sx - 1, sy + 1, 3, 1, C.glow);
  }
  ctx.restore();
}

export const drawEffects: DrawEffects = (ctx, effects, _hall, _t) => {
  let cart: CartState = { x: PROPS.cart.x, roll: 0, loaded: false, drop: 0 };
  let cartAge = -1;
  let sway = 0;
  for (const e of effects) {
    if (e.kind === "cart") {
      cart = cartState(e.age);
      cartAge = e.age;
    } else if (e.kind === "alarm") {
      const fade = 1 - clamp01((e.age - 3) / 1);
      sway = Math.sin(e.age * 13) * 5 * fade;
    }
  }
  paintBell(ctx, sway);
  paintCart(ctx, cart);
  if (cartAge >= 0) paintCartFlag(ctx, cartAge);

  for (const e of effects) {
    switch (e.kind) {
      case "fanfare":
        paintFanfare(ctx, e.age);
        break;
      case "alarm":
        paintAlarm(ctx, e.age);
        break;
      case "chest":
        paintChest(ctx, e.age);
        break;
      case "order":
        paintOrder(ctx, e.age);
        break;
      case "courier":
        paintCourier(ctx, e);
        break;
      case "poof":
        paintPoof(ctx, e);
        break;
      case "doors":
        paintDoors(ctx, e.age);
        break;
      case "attack":
        paintAttack(ctx, e);
        break;
      case "rankup":
        paintRankUp(ctx, e);
        break;
      case "legendary":
        paintLegendary(ctx, e.age);
        break;
      case "nightshift":
        paintNightShift(ctx, e.age);
        break;
      case "cart":
        break;
    }
  }
};

/** Labels of `chest` and `cart` on the text layer (output resolution). */
export function drawEffectLabels(ctx: Ctx, effects: readonly EffectView[], scale: number): void {
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `700 ${Math.round(6.5 * scale)}px ${FONT_PIXEL}`;
  ctx.fillStyle = C.text;
  for (const e of effects) {
    if (e.kind === "chest") {
      const card = chestCard(e.age);
      if (card.alpha <= 0) continue;
      ctx.globalAlpha = card.alpha;
      ctx.fillText(fit(ctx, e.label, (card.w - 12) * scale), (card.x + card.w / 2 - 1) * scale, (card.y + card.h / 2) * scale + 1);
    } else if (e.kind === "cart") {
      const f = cartFlag(e.age);
      if (!f) continue;
      ctx.globalAlpha = 1;
      ctx.fillText(fit(ctx, e.label, (f.w - 4) * scale), (f.x + f.w / 2) * scale, (f.y + f.h / 2) * scale + 1);
    }
  }
  ctx.restore();
}

function fit(ctx: Ctx, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(`${s}…`).width > maxWidth) s = s.slice(0, -1);
  return `${s}…`;
}
