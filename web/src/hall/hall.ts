/**
 * The hall itself: wall, floor, doors, stations and their props, and the
 * light that makes the mood.
 *
 * drawHallBack paints everything behind the figures. drawHallFront paints
 * what lies in front of them: sparks, steam, foreground props and, last, the
 * light layer (a dithered light map multiplied over hall and figures, then a
 * little additive glow and dust).
 *
 * Static surfaces are baked once per theme into an offscreen canvas; only
 * fire, liquids and small creatures are painted per frame. Both painters are
 * pure in (hall, t).
 */
import { C } from "../art/palette.ts";
import { CRITTERS, FLOOR_BOTTOM, STREAK_BANNER, FLOOR_TOP, H, PAUSE_SIGN, PROPS, STATIONS, TOP_BAND, W } from "../layout.ts";
import { STREAK_SECONDS } from "../view.ts";
import type { Ctx, DrawHall } from "../view.ts";
import { X } from "./colors.ts";

// ── helpers (shared with effects.ts) ────────────────────────────────────────

export function px(ctx: Ctx, x: number, y: number, w: number, h: number, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), w, h);
}

/** Deterministic 0..1 noise. */
export function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

export function frac(n: number): number {
  return n - Math.floor(n);
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5] as const;
const bayer = (x: number, y: number): number => ((BAYER[((y & 3) << 2) | (x & 3)] as number) + 0.5) / 16;

/** Ordered dither: paints `level` (0..1) of the pixels of a rectangle. */
export function dither(ctx: Ctx, x: number, y: number, w: number, h: number, color: string, level: number): void {
  if (level <= 0) return;
  ctx.fillStyle = color;
  if (level >= 1) {
    ctx.fillRect(x, y, w, h);
    return;
  }
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) if (bayer(xx, yy) < level) ctx.fillRect(xx, yy, 1, 1);
}

/** A filled circle with hard pixel edges. */
export function disc(ctx: Ctx, cx: number, cy: number, r: number, color: string): void {
  ctx.fillStyle = color;
  const x = Math.round(cx);
  const y = Math.round(cy);
  const rr = Math.max(0, Math.round(r));
  for (let dy = -rr; dy <= rr; dy++) {
    const half = Math.floor(Math.sqrt(rr * rr - dy * dy) + 0.5);
    ctx.fillRect(x - half, y + dy, half * 2 + 1, 1);
  }
}

function newCanvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("no 2d context");
  return [canvas, g];
}

type Rgb = readonly [number, number, number];

const lightSprites = new Map<string, HTMLCanvasElement>();

/**
 * A round light with a dithered falloff in a few steps, on black, meant to be
 * drawn with "lighter". Radii should differ by multiples of 4 so the dither
 * pattern stays put when a light flickers.
 */
export function lightSprite(radius: number, rgb: Rgb, power = 1.5): HTMLCanvasElement {
  const r = Math.max(4, Math.round(radius / 4) * 4);
  const key = `${r}|${rgb.join(",")}|${power}`;
  let canvas = lightSprites.get(key);
  if (canvas) return canvas;
  const size = r * 2;
  const made = newCanvas(size, size);
  canvas = made[0];
  const g = made[1];
  const img = g.createImageData(size, size);
  const LEVELS = 12;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - r + 0.5;
      const dy = y - r + 0.5;
      const d = Math.sqrt(dx * dx + dy * dy) / r;
      const v = d >= 1 ? 0 : Math.pow(1 - d, power);
      const q = Math.min(LEVELS, Math.floor(v * LEVELS + bayer(x, y))) / LEVELS;
      const i = (y * size + x) * 4;
      img.data[i] = rgb[0] * q;
      img.data[i + 1] = rgb[1] * q;
      img.data[i + 2] = rgb[2] * q;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  lightSprites.set(key, canvas);
  return canvas;
}

/** Additive glow on the world layer, e.g. for effects. Dithered, no rings. */
export function glow(ctx: Ctx, cx: number, cy: number, r: number, color: string, alpha: number): void {
  if (alpha <= 0 || r < 4) return;
  const n = parseInt(color.slice(1), 16);
  const sprite = lightSprite(r, [(n >> 16) & 255, (n >> 8) & 255, n & 255]);
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.globalAlpha = Math.min(1, alpha * 3.2);
  ctx.drawImage(sprite, Math.round(cx) - sprite.width / 2, Math.round(cy) - sprite.height / 2);
  ctx.restore();
}

/**
 * Pixel fire: columns of three colours whose heights jump ten times a second.
 * (x0, baseY) is the lower left corner; `col` is the column width in pixels.
 */
export function flames(ctx: Ctx, x0: number, baseY: number, width: number, maxH: number, t: number, seed: number, col = 1): void {
  if (maxH < 1) return;
  const step = Math.floor(t * 10);
  const n = Math.max(1, Math.floor(width / col));
  for (let i = 0; i < n; i++) {
    const u = n === 1 ? 0 : (i / (n - 1)) * 2 - 1;
    const shape = 1 - u * u * 0.85;
    const noise = (hash(seed + i * 7.3 + step * 13.1) + hash(seed + (i - 1) * 7.3 + step * 13.1) + hash(seed + (i + 1) * 7.3 + step * 13.1)) / 3;
    const h = Math.max(1, Math.round(maxH * shape * (0.45 + 0.75 * noise)));
    const x = x0 + i * col;
    px(ctx, x, baseY - h, col, h, C.fireDeep);
    const mid = Math.round(h * 0.62);
    if (mid > 0) px(ctx, x, baseY - mid, col, mid, C.fire);
    const hot = Math.round(h * 0.36 * shape);
    if (hot > 0 && Math.abs(u) < 0.7) px(ctx, x, baseY - hot, col, hot, C.fireHot);
  }
  if (maxH < 6) return;
  for (let k = 0; k < 3; k++) {
    const life = t * 0.9 + hash(seed + k * 3.7);
    const phase = frac(life);
    if (phase > 0.75) continue;
    const ex = x0 + hash(seed + k * 5.1 + Math.floor(life) * 9.7) * width;
    px(ctx, ex, baseY - maxH - phase * maxH * 0.9, 1, 1, phase < 0.4 ? C.fireHot : C.fire);
  }
}

/** Timber posts; four of them carry a torch. */
export const POST_X = [46, 113, 256, 405, 526, 586] as const;
export const TORCH_X = [113, 256, 405, 526] as const;
export const TORCH_Y = 146;
/** Candle sconces beside the crest. */
const SCONCE_X = [174, 234] as const;
const SCONCE_Y = 124;
/** Lantern over the long table and on the last post by the gate. */
const TABLE_LANTERN = { x: 290, y: 150 } as const;
const GATE_LANTERN = { x: 579, y: 152 } as const;
/** The cat's cushion lies on the hearth rug, where the stage lets the cat nap. */
const CAT = CRITTERS.catNap;
/** Hearth rug: an oval in front of the fire. */
const RUG = { x: 350, y: 271, rx: 50, ry: 14 } as const;
/** Chalk circle on the floor below the crystal ball. */
const CIRCLE = { x: 554, y: 274, rx: 24, ry: 8 } as const;
/** A puddle of potion that somebody spilled. */
const PUDDLE = { x: 446, y: 279 } as const;
/** Candle stub on a pile of books at the front edge. */
const FLOOR_CANDLE = { x: 205, y: FLOOR_BOTTOM - 11 } as const;
/** Where the spider lets itself down from the beam. */
const SPIDER_X = 476;

// ── side channel for the critter painter ────────────────────────────────────
//
// drawCritter runs between drawHallBack and drawHallFront. What a critter
// wants to shine after the light pass it registers here; drawHallBack empties
// the lists, drawHallFront uses them. The compositor's order is fixed, so the
// picture still depends only on the FrameView.

interface Shine {
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  alpha: number;
}

const frameLights: { x: number; y: number; r: number; rgb: Rgb; a: number }[] = [];
const frameShine: Shine[] = [];

/** A light for this frame only (radius in logical pixels, alpha 0..1). */
export function addFrameLight(x: number, y: number, r: number, rgb: readonly [number, number, number], a: number): void {
  if (frameLights.length < 16) frameLights.push({ x, y, r, rgb, a });
}

/** Pixels that are painted again after the light pass, so they stay bright in the dark. */
export function addFrameShine(x: number, y: number, w: number, h: number, color: string, alpha = 1): void {
  if (frameShine.length < 96) frameShine.push({ x, y, w, h, color, alpha });
}

const lerp = (a: number, b: number, u: number): number => a + (b - a) * u;
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

// ── static layer ────────────────────────────────────────────────────────────

const baked = new Map<string, HTMLCanvasElement>();

function staticLayer(theme: string): HTMLCanvasElement {
  const key = theme === "forge" ? theme : "forge";
  let canvas = baked.get(key);
  if (!canvas) {
    const made = newCanvas(W, H);
    canvas = made[0];
    paintStatic(made[1]);
    baked.set(key, canvas);
  }
  return canvas;
}

function shade(g: Ctx, x: number, y: number, w: number, h: number, alpha: number): void {
  g.fillStyle = `rgba(18,13,22,${alpha})`;
  g.fillRect(x, y, w, h);
}

/** Soft contact shadow on the floor under a prop. */
function floorShadow(g: Ctx, x0: number, x1: number, y: number, depth = 4): void {
  shade(g, x0, y, x1 - x0, 1, 0.5);
  for (let i = 1; i < depth; i++) shade(g, x0 + i, y + i, x1 - x0 + 1, 1, 0.36 - i * 0.08);
}

function paintWall(g: Ctx): void {
  const bottom = 198;
  px(g, 0, TOP_BAND, W, bottom - TOP_BAND, C.stone);
  const BW = 24;
  const BH = 12;
  const tones = [C.stone, C.stone, C.stone, C.stoneLight, X.stoneWarm, X.stoneCool, X.chimneyDark, C.stoneLight];
  for (let row = 0, y = TOP_BAND; y < bottom; row++, y += BH) {
    const off = row % 2 ? BW / 2 : 0;
    for (let x = -off, col = 0; x < W; x += BW, col++) {
      const h = hash(row * 31 + col * 7);
      const tone = tones[Math.floor(hash(row * 13 + col * 29 + 1) * tones.length)] as string;
      px(g, x + 1, y + 1, BW - 1, BH - 1, tone);
      // relief: light on the top edge, shadow at the bottom
      px(g, x + 1, y + 1, BW - 2, 1, X.stoneEdge);
      px(g, x + 1, y + BH - 1, BW - 1, 1, X.stoneLow);
      px(g, x + BW - 1, y + 2, 1, BH - 2, X.stoneLow);
      if (h < 0.4) px(g, x + 4 + Math.floor(h * 22), y + 4 + Math.floor(hash(col + row * 3) * 4), 4 + Math.floor(h * 6), 1, C.stoneTrim);
      if (h > 0.7) px(g, x + 6 + Math.floor(hash(col * 3 + row) * 10), y + 7, 3, 1, C.stoneDark);
      if (hash(row * 5 + col * 11 + 2) < 0.07) {
        // a crack
        const cx = x + 8 + Math.floor(h * 8);
        px(g, cx, y + 2, 1, 3, C.stoneDark);
        px(g, cx + 1, y + 5, 1, 2, C.stoneDark);
        px(g, cx, y + 7, 1, 3, C.stoneDark);
      }
      px(g, x, y, 1, BH, C.stoneDark);
    }
    px(g, 0, y, W, 1, C.stoneDark);
  }
  // moss creeps in near the doors
  for (const [mx, my, mw] of [
    [0, 150, 8],
    [44, 186, 6],
    [628, 120, 12],
    [588, 180, 6],
    [330, 186, 0],
  ] as const) {
    if (!mw) continue;
    for (let i = 0; i < mw * 5; i++) {
      const sx = mx + Math.floor(hash(mx + i * 3.1) * mw);
      const sy = my + Math.floor(hash(my + i * 5.7) * 16);
      px(g, sx, sy, 1 + (i % 2), 1, i % 3 ? C.greenDark : C.green);
    }
  }
  // darker towards the ceiling
  shade(g, 0, TOP_BAND, W, 10, 0.46);
  shade(g, 0, TOP_BAND + 10, W, 12, 0.31);
  shade(g, 0, TOP_BAND + 22, W, 14, 0.19);
  shade(g, 0, TOP_BAND + 36, W, 16, 0.09);

  // wooden wainscot
  px(g, 0, bottom, W, FLOOR_TOP - bottom, X.wainscot);
  for (let x = 0, i = 0; x < W; x += 10, i++) {
    px(g, x, bottom + 3, 1, FLOOR_TOP - bottom - 3, C.woodDeep);
    px(g, x + 1, bottom + 3, 1, FLOOR_TOP - bottom - 6, X.wainscotLight);
    if (hash(i * 3.3) > 0.6) px(g, x + 4 + Math.floor(hash(i) * 3), bottom + 6 + Math.floor(hash(i * 7) * 6), 1, 3, C.woodDark);
  }
  px(g, 0, bottom, W, 1, C.woodLight);
  px(g, 0, bottom + 1, W, 2, C.wood);
  px(g, 0, bottom + 3, W, 1, C.woodDeep);
  px(g, 0, FLOOR_TOP - 3, W, 3, C.woodDark);
  px(g, 0, FLOOR_TOP - 3, W, 1, C.wood);
  shade(g, 0, bottom - 3, W, 3, 0.22);
}

function paintBeams(g: Ctx): void {
  px(g, 0, 0, W, TOP_BAND, C.beam);
  px(g, 0, 0, W, 2, C.woodDeep);
  px(g, 0, TOP_BAND - 4, W, 1, C.woodDark);
  px(g, 0, TOP_BAND - 3, W, 3, C.woodDeep);
  for (let x = 12; x < W; x += 46) px(g, x, 8 + Math.floor(hash(x) * 8), 14 + Math.floor(hash(x + 1) * 12), 1, C.woodDark);
  // joist ends under the beam
  for (let x = 20; x < W; x += 60) {
    px(g, x - 4, TOP_BAND, 8, 5, C.beam);
    px(g, x - 4, TOP_BAND, 1, 5, C.woodDark);
    px(g, x - 3, TOP_BAND + 1, 6, 3, C.woodDeep);
    px(g, x - 4, TOP_BAND + 5, 8, 1, C.woodDeep);
  }
  for (const x of POST_X) {
    px(g, x - 3, TOP_BAND, 6, 172, C.beam);
    px(g, x - 3, TOP_BAND, 1, 172, X.wainscotLight);
    px(g, x - 2, TOP_BAND, 1, 172, C.woodDark);
    px(g, x + 2, TOP_BAND, 1, 172, C.woodDeep);
    for (let y = TOP_BAND + 14; y < 190; y += 22) px(g, x - 1 + Math.floor(hash(x + y) * 2), y, 1, 6 + Math.floor(hash(x * y) * 6), C.woodDeep);
    // wall shadow to the right of the post
    shade(g, x + 3, TOP_BAND, 2, 172, 0.31);
    // braces to the beam
    for (let i = 0; i < 7; i++) {
      px(g, x + 3 + i * 2, TOP_BAND + 14 - i * 2, 2, 3, C.beam);
      px(g, x + 3 + i * 2, TOP_BAND + 14 - i * 2, 2, 1, C.woodDark);
      px(g, x - 5 - i * 2, TOP_BAND + 14 - i * 2, 2, 3, C.beam);
      px(g, x - 5 - i * 2, TOP_BAND + 14 - i * 2, 2, 1, C.woodDark);
    }
    // foot
    px(g, x - 4, 194, 8, 4, C.beam);
    px(g, x - 4, 194, 8, 1, C.woodDark);
  }
}

function paintFloor(g: Ctx): void {
  const rows = 4;
  const rh = (FLOOR_BOTTOM - FLOOR_TOP) / rows;
  for (let r = 0; r < rows; r++) {
    const y = FLOOR_TOP + r * rh;
    px(g, 0, y, W, rh, r % 2 ? C.plank : C.plankLight);
    px(g, 0, y, W, 1, C.plankDark);
    px(g, 0, y + 1, W, 1, r % 2 ? X.plankHi : X.plankHi2);
    let x = -Math.floor(hash(r * 9 + 1) * 60);
    let k = 0;
    while (x < W) {
      const len = 58 + Math.floor(hash(r * 13 + k) * 44);
      // tint whole boards a little
      const tint = hash(r * 7 + k * 3.1);
      if (tint < 0.3) shade(g, Math.max(0, x + 1), y + 2, Math.min(len - 1, W - x), rh - 2, 0.1);
      else if (tint > 0.75) {
        g.fillStyle = "rgba(255,200,130,0.08)";
        g.fillRect(Math.max(0, x + 1), y + 2, Math.min(len - 1, W - x), rh - 2);
      }
      const gx = x + 6 + Math.floor(hash(r * 3 + k * 5) * 20);
      px(g, gx, y + 6 + Math.floor(hash(r + k * 7) * 12), 12 + Math.floor(hash(k + r * 2) * 12), 1, X.grain);
      px(g, gx + 20, y + 4 + Math.floor(hash(r * 5 + k * 3) * 14), 6, 1, X.plankHi);
      px(g, gx + 9, y + 12 + Math.floor(hash(r * 2 + k) * 6), 9, 1, X.grain);
      if (hash(r * 11 + k * 5) > 0.7) {
        // a knot
        const kx = x + 30 + Math.floor(hash(k * 9 + r) * 20);
        const ky = y + 8 + Math.floor(hash(k + r * 9) * 8);
        px(g, kx, ky, 3, 2, C.plankDark);
        px(g, kx + 1, ky, 1, 1, C.woodDeep);
      }
      x += len;
      px(g, x, y + 1, 1, rh - 1, C.plankDark);
      px(g, x + 1, y + 2, 1, rh - 2, X.plankHi);
      px(g, x - 2, y + 4, 1, 1, C.woodDeep);
      px(g, x + 3, y + 4, 1, 1, C.woodDeep);
      px(g, x - 2, y + rh - 4, 1, 1, C.woodDeep);
      px(g, x + 3, y + rh - 4, 1, 1, C.woodDeep);
      k++;
    }
  }
  // the wall throws a shadow on the first boards; the front edge falls off
  px(g, 0, FLOOR_TOP, W, 1, C.woodDeep);
  shade(g, 0, FLOOR_TOP + 1, W, 2, 0.45);
  shade(g, 0, FLOOR_TOP + 3, W, 2, 0.25);
  shade(g, 0, FLOOR_TOP + 5, W, 3, 0.1);
  // HUD band
  px(g, 0, FLOOR_BOTTOM, W, H - FLOOR_BOTTOM, X.hudBand);
  px(g, 0, FLOOR_BOTTOM, W, 2, C.goldDark);
  px(g, 0, FLOOR_BOTTOM, W, 1, C.gold);
  px(g, 0, FLOOR_BOTTOM + 2, W, 1, C.woodDeep);
}

/** Stone arch from `top` down to the floor; `inner` paints what is seen through it. */
function archway(g: Ctx, x0: number, x1: number, top: number, inner: (ix0: number, ix1: number, itop: number) => void): void {
  const w = x1 - x0;
  px(g, x0 + 8, top, w - 16, 4, C.stoneTrim);
  px(g, x0 + 4, top + 4, w - 8, 4, C.stoneTrim);
  px(g, x0, top + 8, w, FLOOR_TOP - top - 8, C.stoneTrim);
  // light edge on top, block seams on the jambs
  px(g, x0 + 8, top, w - 16, 1, X.chimneyLight);
  px(g, x0 + 4, top + 4, 4, 1, X.chimneyLight);
  px(g, x1 - 8, top + 4, 4, 1, X.chimneyLight);
  px(g, x0, top + 8, 4, 1, X.chimneyLight);
  px(g, x1 - 4, top + 8, 4, 1, X.chimneyLight);
  px(g, x0, top + 8, 1, FLOOR_TOP - top - 8, X.chimneyLight);
  px(g, x1 - 1, top + 8, 1, FLOOR_TOP - top - 8, C.stoneDark);
  for (let y = top + 20; y < FLOOR_TOP; y += 12) {
    px(g, x0, y, 5, 1, C.stoneDark);
    px(g, x1 - 5, y, 5, 1, C.stoneDark);
    px(g, x0 + 1, y + 1, 4, 1, X.chimneyLight);
    px(g, x1 - 5, y + 1, 4, 1, X.chimneyLight);
  }
  // voussoir seams and keystone
  for (let i = 1; i < 4; i++) {
    px(g, x0 + 8 + i * ((w - 16) / 4), top, 1, 4, C.stoneDark);
  }
  px(g, x0 + w / 2 - 3, top - 3, 6, 8, X.chimneyLight);
  px(g, x0 + w / 2 - 3, top - 3, 6, 1, X.stoneEdge);
  px(g, x0 + w / 2 + 2, top - 2, 1, 7, C.stoneTrim);
  px(g, x0 + w / 2 - 3, top + 5, 6, 1, C.stoneDark);
  // wall shadow beside the frame
  shade(g, x1, top + 8, 2, FLOOR_TOP - top - 8, 0.28);
  const ix0 = x0 + 5;
  const ix1 = x1 - 5;
  const iw = ix1 - ix0;
  g.save();
  g.beginPath();
  g.rect(ix0 + 6, top + 5, iw - 12, 3);
  g.rect(ix0 + 2, top + 8, iw - 4, 4);
  g.rect(ix0, top + 12, iw, FLOOR_TOP - top - 12);
  g.clip();
  inner(ix0, ix1, top + 5);
  g.restore();
}

function paintDoors(g: Ctx): void {
  const door = STATIONS.door;
  archway(g, door.x0, door.x1, 140, (ix0, ix1, itop) => {
    const iw = ix1 - ix0;
    px(g, ix0, itop, iw, FLOOR_TOP - itop, C.night);
    // a corridor: far wall, a distant torch, floor boards fading out
    px(g, ix0 + 7, itop + 14, iw - 14, 46, C.shadow);
    px(g, ix0 + 8, itop + 15, iw - 16, 1, C.stoneDark);
    px(g, ix0 + iw / 2 - 1, itop + 30, 2, 3, C.fireDeep);
    px(g, ix0 + iw / 2 - 1, itop + 29, 1, 1, C.fireHot);
    g.fillStyle = "rgba(255,122,26,0.14)";
    g.fillRect(ix0 + iw / 2 - 5, itop + 25, 10, 11);
    g.fillRect(ix0 + iw / 2 - 3, itop + 27, 6, 7);
    px(g, ix0, FLOOR_TOP - 12, iw, 12, C.woodDeep);
    px(g, ix0 + 4, FLOOR_TOP - 12, iw - 8, 1, C.woodDark);
    px(g, ix0, FLOOR_TOP - 6, iw, 1, C.woodDark);
    px(g, ix0, itop, 3, FLOOR_TOP - itop, C.shadow);
  });
  // a pennant above the door
  px(g, 13, 64, 22, 2, C.goldDark);
  px(g, 13, 64, 22, 1, C.gold);
  shade(g, 18, 68, 16, 22, 0.28);
  px(g, 16, 66, 16, 18, C.blue);
  px(g, 16, 66, 3, 18, C.blueDark);
  px(g, 27, 66, 1, 18, X.sealDemoLight);
  for (let i = 0; i < 8; i++) px(g, 16 + i, 84 + i, 16 - i * 2, 1, C.blue);
  for (let i = 0; i < 6; i++) px(g, 16 + i, 84 + i, 2, 1, C.blueDark);
  px(g, 22, 71, 4, 8, C.gold);
  px(g, 20, 73, 8, 4, C.gold);
  px(g, 23, 74, 2, 2, C.blue);

  const gate = STATIONS.gate;
  archway(g, gate.x0, gate.x1, 128, (ix0, ix1, itop) => {
    const iw = ix1 - ix0;
    px(g, ix0, itop, iw, 44, X.sky);
    px(g, ix0, itop + 44, iw, 16, X.skyMid);
    dither(g, ix0, itop + 40, iw, 4, X.skyMid, 0.5);
    px(g, ix0, itop + 60, iw, 12, X.skyLow);
    dither(g, ix0, itop + 56, iw, 4, X.skyLow, 0.5);
    for (const [sx, sy] of [
      [6, 22],
      [15, 30],
      [25, 21],
      [29, 34],
      [10, 40],
      [21, 44],
    ] as const)
      px(g, ix0 + sx, itop + sy, 1, 1, X.star);
    // hills, a far tower with a lit window, and the road out
    px(g, ix0, 194, 12, 12, X.hill);
    px(g, ix0 + 12, 198, 10, 8, X.hill);
    px(g, ix0 + 20, 190, 14, 16, X.hill);
    px(g, ix0 + 3, 191, 6, 3, X.hill);
    px(g, ix0 + 23, 187, 8, 3, X.hill);
    px(g, ix0 + 25, 178, 4, 9, X.hill);
    px(g, ix0 + 24, 176, 6, 2, X.hill);
    px(g, ix0 + 26, 181, 1, 2, C.fireHot);
    px(g, ix0, 204, iw, 12, C.woodDeep);
    px(g, ix0 + 6, 206, iw - 12, 10, C.woodDark);
    px(g, ix0 + 10, 209, iw - 20, 7, X.wainscot);
    // portcullis, drawn up
    px(g, ix0, itop + 9, iw, 2, C.steelDark);
    for (let bx = ix0 + 2; bx < ix1; bx += 6) {
      px(g, bx, itop, 2, 16, C.iron);
      px(g, bx, itop + 16, 1, 2, C.iron);
      px(g, bx, itop, 1, 16, C.steelDark);
    }
  });
}

function paintLibrary(g: Ctx): void {
  const { x0, x1 } = STATIONS.library;
  const top = 132;
  shade(g, x1, top + 2, 3, FLOOR_TOP - top - 2, 0.31);
  px(g, x0, top, x1 - x0, FLOOR_TOP - top, C.wood);
  px(g, x0 + 2, top + 3, x1 - x0 - 4, FLOOR_TOP - top - 5, C.woodDeep);
  px(g, x0, top, 1, FLOOR_TOP - top, C.woodLight);
  px(g, x1 - 1, top, 1, FLOOR_TOP - top, C.woodDark);
  // cornice
  px(g, x0 - 2, top - 3, x1 - x0 + 4, 2, C.woodLight);
  px(g, x0 - 1, top - 1, x1 - x0 + 2, 2, C.wood);
  px(g, x0 - 1, top + 1, x1 - x0 + 2, 1, C.woodDark);
  px(g, x0 + 6, top - 6, x1 - x0 - 12, 3, C.wood);
  px(g, x0 + 6, top - 6, x1 - x0 - 12, 1, C.woodLight);
  px(g, (x0 + x1) / 2 - 2, top - 8, 4, 2, C.gold);
  const shelves = [153, 173, 193, 213];
  shelves.forEach((sy, s) => {
    let x = x0 + 3;
    let k = 0;
    while (x < x1 - 5) {
      const h = hash(s * 41 + k * 7 + 3);
      const w = 2 + Math.floor(hash(s * 13 + k * 5) * 3);
      if (x + w > x1 - 3) break;
      if (h < 0.1) {
        // a gap with a lying stack
        px(g, x, sy - 3, 7, 3, X.book[(k + s) % X.book.length] as string);
        px(g, x, sy - 3, 7, 1, X.white);
        px(g, x + 1, sy - 5, 5, 2, X.book[(k + s + 3) % X.book.length] as string);
        x += 8;
      } else if (h > 0.93) {
        // a little potted plant or a skull-less curio: a candle stub
        px(g, x + 1, sy - 5, 2, 5, C.parchmentLight);
        px(g, x + 1, sy - 6, 1, 1, C.fireHot);
        x += 5;
      } else {
        const bh = 10 + Math.floor(h * 7);
        const color = X.book[Math.floor(hash(s * 7 + k * 11) * X.book.length)] as string;
        px(g, x, sy - bh, w, bh, color);
        px(g, x, sy - bh, 1, bh, "rgba(255,243,194,0.28)");
        px(g, x + w - 1, sy - bh, 1, bh, "rgba(18,13,22,0.4)");
        if (w > 2) {
          px(g, x + 1, sy - bh + 2, w - 2, 1, C.gold);
          px(g, x + 1, sy - 3, w - 2, 1, C.gold);
        }
        x += w;
      }
      k++;
    }
    px(g, x0 + 2, sy, x1 - x0 - 4, 2, C.wood);
    px(g, x0 + 2, sy, x1 - x0 - 4, 1, C.woodLight);
    // shadow under each shelf board
    shade(g, x0 + 2, sy + 2, x1 - x0 - 4, 2, 0.31);
  });
  // a ladder leaning on the right
  px(g, x1 - 10, 148, 1, 68, C.woodLight);
  px(g, x1 - 4, 148, 1, 68, C.woodLight);
  px(g, x1 - 3, 148, 1, 68, C.woodDark);
  for (let y = 156; y < 214; y += 9) {
    px(g, x1 - 10, y, 7, 1, C.woodLight);
    px(g, x1 - 10, y + 1, 7, 1, C.woodDark);
  }
  floorShadow(g, x0, x1, FLOOR_TOP);
}

function paintBoard(g: Ctx): void {
  const { x0, x1 } = STATIONS.board;
  shade(g, x1, 150, 2, 46, 0.28);
  px(g, x0 + 3, 196, 2, 23, C.woodDark);
  px(g, x1 - 5, 196, 2, 23, C.woodDark);
  px(g, x0 + 3, 196, 1, 23, C.wood);
  px(g, x1 - 5, 196, 1, 23, C.wood);
  px(g, x0 + 1, 218, 6, 2, C.woodDark);
  px(g, x1 - 7, 218, 6, 2, C.woodDark);
  px(g, x0, 148, x1 - x0, 48, C.wood);
  px(g, x0, 148, x1 - x0, 1, C.woodLight);
  px(g, x0, 148, 1, 48, C.woodLight);
  px(g, x0, 195, x1 - x0, 1, C.woodDark);
  px(g, x1 - 1, 148, 1, 48, C.woodDark);
  px(g, x0 + 2, 150, x1 - x0 - 4, 44, X.cork);
  dither(g, x0 + 2, 150, x1 - x0 - 4, 44, X.corkDark, 0.22);
  px(g, x0 + 2, 150, x1 - x0 - 4, 1, X.corkDark);
  px(g, x0 + 2, 150, 1, 44, X.corkDark);
  // little roof
  px(g, x0 - 3, 144, x1 - x0 + 6, 4, C.woodDark);
  px(g, x0 - 3, 144, x1 - x0 + 6, 1, C.woodLight);
  px(g, x0 - 2, 142, x1 - x0 + 4, 2, C.wood);
  for (let x = x0 - 2; x < x1 + 2; x += 6) px(g, x, 142, 1, 5, C.woodDeep);
  // a few stray pins and a ribbon stay even when the board is empty
  px(g, x0 + 6, 190, 2, 2, C.gold);
  px(g, x1 - 8, 189, 2, 2, C.red);
  floorShadow(g, x0 + 1, x0 + 7, 220, 2);
  floorShadow(g, x1 - 7, x1 - 1, 220, 2);
}

function paintDesk(g: Ctx): void {
  // carpet
  px(g, 160, 244, 102, 28, C.redDark);
  px(g, 162, 246, 98, 24, C.red);
  for (let y = 247; y < 270; y += 2) px(g, 162, y, 98, 1, X.carpetWeave);
  px(g, 164, 248, 94, 1, X.carpetTrim);
  px(g, 164, 267, 94, 1, X.carpetTrim);
  px(g, 164, 248, 1, 20, X.carpetTrim);
  px(g, 257, 248, 1, 20, X.carpetTrim);
  px(g, 166, 250, 90, 1, C.redDark);
  px(g, 166, 265, 90, 1, C.redDark);
  for (let x = 172; x < 250; x += 14) {
    // diamonds
    px(g, x + 3, 255, 2, 6, X.carpetTrim);
    px(g, x + 1, 257, 6, 2, X.carpetTrim);
    px(g, x + 2, 256, 4, 4, X.carpetTrim);
    px(g, x + 3, 257, 2, 2, C.purple);
    px(g, x + 9, 257, 2, 2, C.redDark);
  }
  for (let y = 245; y < 272; y += 2) {
    px(g, 157, y, 3, 1, X.carpetTrim);
    px(g, 262, y, 3, 1, X.carpetTrim);
  }
  shade(g, 160, 272, 102, 2, 0.25);
  // desk
  const x0 = 196;
  const x1 = 238;
  floorShadow(g, x0 + 1, x1 - 1, 243, 3);
  px(g, x0 + 2, 224, x1 - x0 - 4, 16, C.woodDark);
  px(g, x0 + 2, 224, x1 - x0 - 4, 2, C.woodDeep);
  px(g, x0 + 5, 228, 14, 9, C.wood);
  px(g, x0 + 6, 229, 12, 7, C.woodDark);
  px(g, x0 + 6, 229, 12, 1, C.woodDeep);
  px(g, x0 + 23, 228, 14, 9, C.wood);
  px(g, x0 + 24, 229, 12, 7, C.woodDark);
  px(g, x0 + 24, 229, 12, 1, C.woodDeep);
  px(g, x0 + 11, 232, 2, 2, C.gold);
  px(g, x0 + 29, 232, 2, 2, C.gold);
  px(g, x0 + 2, 240, 3, 3, C.woodDeep);
  px(g, x1 - 5, 240, 3, 3, C.woodDeep);
  px(g, x0, 220, x1 - x0, 4, C.wood);
  px(g, x0, 220, x1 - x0, 1, C.woodLight);
  px(g, x0, 223, x1 - x0, 1, C.woodDark);
  // on the desk: books, scroll, inkwell with quill, hourglass, candle stick
  px(g, x0 + 3, 216, 9, 2, C.red);
  px(g, x0 + 3, 216, 9, 1, X.carpetLight);
  px(g, x0 + 4, 214, 8, 2, C.blue);
  px(g, x0 + 4, 214, 8, 1, X.sealDemoLight);
  px(g, x0 + 3, 218, 10, 2, C.parchment);
  px(g, x0 + 15, 217, 9, 3, C.parchmentLight);
  px(g, x0 + 15, 217, 2, 3, C.parchmentEdge);
  px(g, x0 + 22, 217, 2, 3, C.parchmentEdge);
  px(g, x0 + 17, 218, 4, 1, C.parchmentDark);
  px(g, x0 + 26, 217, 3, 3, C.night);
  px(g, x0 + 26, 217, 3, 1, C.steelDark);
  px(g, x0 + 28, 210, 1, 7, C.parchmentLight);
  px(g, x0 + 29, 209, 1, 4, X.white);
  px(g, x0 + 30, 208, 1, 2, X.white);
  // hourglass
  px(g, x0 + 31, 213, 4, 1, C.goldDark);
  px(g, x0 + 31, 219, 4, 1, C.goldDark);
  px(g, x0 + 32, 214, 2, 2, X.crystalLight);
  px(g, x0 + 32, 217, 2, 2, C.glow);
  px(g, x0 + 32, 216, 1, 1, C.glow);
  // candle
  px(g, x0 + 37, 213, 2, 7, C.parchmentLight);
  px(g, x0 + 38, 213, 1, 7, C.parchmentEdge);
  px(g, x0 + 36, 219, 4, 1, C.gold);
}

function paintBanner(g: Ctx): void {
  const { x, y } = PROPS.banner;
  // shadow on the wall
  shade(g, x - 15, y + 2, 34, 56, 0.31);
  px(g, x - 21, y - 2, 42, 2, C.gold);
  px(g, x - 21, y - 2, 42, 1, C.glow);
  px(g, x - 23, y - 3, 3, 4, C.goldDark);
  px(g, x + 20, y - 3, 3, 4, C.goldDark);
  px(g, x - 17, y, 34, 52, C.purple);
  // swallow tail
  for (let i = 0; i < 8; i++) {
    px(g, x - 17, y + 52 + i, 17 - i * 2, 1, C.purple);
    px(g, x + i * 2, y + 52 + i, 17 - i * 2, 1, C.purple);
  }
  // folds and trim
  px(g, x - 17, y, 3, 54, C.purpleDark);
  px(g, x + 6, y, 2, 56, C.purpleDark);
  px(g, x + 14, y, 3, 54, C.purpleDark);
  px(g, x - 8, y, 2, 56, X.purpleLight);
  px(g, x + 9, y, 1, 54, X.purpleLight);
  shade(g, x - 17, y + 40, 34, 12, 0.14);
  px(g, x - 17, y, 34, 2, C.gold);
  px(g, x - 15, y + 4, 30, 1, C.gold);
  px(g, x - 15, y + 48, 30, 1, C.gold);
  // crest of the forge hall: hammer over anvil
  px(g, x - 8, y + 11, 10, 5, C.gold); // hammer head
  px(g, x - 8, y + 11, 10, 1, C.glow);
  px(g, x - 9, y + 12, 1, 3, C.goldDark);
  px(g, x - 1, y + 16, 2, 2, C.gold);
  for (let i = 0; i < 9; i++) px(g, x + i, y + 16 + i, 2, 2, C.gold); // handle
  px(g, x - 9, y + 29, 16, 3, C.gold); // anvil face
  px(g, x - 12, y + 30, 3, 2, C.gold);
  px(g, x - 5, y + 32, 9, 3, C.gold);
  px(g, x - 7, y + 35, 13, 3, C.gold);
  px(g, x - 9, y + 29, 16, 1, C.glow);
  px(g, x - 7, y + 37, 13, 1, C.goldDark);
  // stars
  px(g, x - 12, y + 42, 2, 2, C.gold);
  px(g, x - 1, y + 43, 2, 2, C.gold);
  px(g, x + 10, y + 42, 2, 2, C.gold);
  // sconces beside it
  for (const sx of SCONCE_X) {
    px(g, sx - 2, SCONCE_Y, 5, 2, C.iron);
    px(g, sx - 2, SCONCE_Y, 5, 1, C.steel);
    px(g, sx, SCONCE_Y + 2, 1, 6, C.iron);
    px(g, sx - 1, SCONCE_Y + 7, 3, 1, C.iron);
    px(g, sx - 1, SCONCE_Y - 5, 2, 5, C.parchmentLight);
    px(g, sx, SCONCE_Y - 5, 1, 5, C.parchmentEdge);
    px(g, sx - 2, SCONCE_Y - 3, 1, 2, C.parchmentLight); // wax drip
  }
}

function lantern(g: Ctx, x: number, y: number): void {
  px(g, x - 3, y, 7, 1, C.iron);
  px(g, x - 1, y - 2, 3, 2, C.iron);
  px(g, x - 3, y + 1, 7, 8, C.woodDeep);
  px(g, x - 2, y + 2, 5, 6, C.fire);
  px(g, x - 1, y + 3, 3, 4, C.fireHot);
  px(g, x, y + 2, 1, 6, C.woodDeep);
  px(g, x - 3, y + 9, 7, 1, C.iron);
  px(g, x - 1, y + 10, 3, 1, C.iron);
}

function paintTable(g: Ctx): void {
  const { x0, x1 } = STATIONS.table;
  // wall shelf with a small keg, tankards and a cheese
  shade(g, x0 + 6, 180, x1 - x0 - 12, 3, 0.31);
  px(g, x0 + 6, 178, x1 - x0 - 12, 2, C.wood);
  px(g, x0 + 6, 178, x1 - x0 - 12, 1, C.woodLight);
  px(g, x0 + 8, 180, 2, 4, C.woodDark);
  px(g, x1 - 10, 180, 2, 4, C.woodDark);
  px(g, x0 + 9, 169, 13, 9, C.wood);
  px(g, x0 + 9, 169, 13, 1, C.woodLight);
  px(g, x0 + 9, 177, 13, 1, C.woodDark);
  px(g, x0 + 11, 169, 1, 9, C.iron);
  px(g, x0 + 19, 169, 1, 9, C.iron);
  px(g, x0 + 15, 174, 2, 2, C.woodDeep);
  px(g, x0 + 15, 176, 1, 2, C.gold);
  for (const tx of [x0 + 26, x0 + 32]) {
    px(g, tx, 172, 4, 6, C.steelDark);
    px(g, tx, 172, 4, 1, C.steel);
    px(g, tx, 173, 1, 4, C.steel);
    px(g, tx + 4, 174, 1, 3, C.steelDark);
  }
  px(g, x0 + 39, 174, 7, 4, C.gold);
  px(g, x0 + 39, 174, 7, 1, C.glow);
  px(g, x0 + 43, 174, 2, 2, C.goldDark);
  // hanging lantern
  px(g, TABLE_LANTERN.x, 138, 1, 10, C.iron);
  px(g, TABLE_LANTERN.x - 3, 137, 7, 1, C.iron);
  lantern(g, TABLE_LANTERN.x, TABLE_LANTERN.y);
  // table
  floorShadow(g, x0 + 2, x1 - 2, 242, 3);
  px(g, x0 + 2, 225, x1 - x0 - 4, 3, C.woodDark);
  px(g, x0 + 3, 228, 3, 10, C.woodDark);
  px(g, x1 - 6, 228, 3, 10, C.woodDark);
  px(g, x0 + 3, 228, 1, 10, C.wood);
  px(g, x1 - 6, 228, 1, 10, C.wood);
  px(g, x0 + 6, 232, x1 - x0 - 12, 1, C.woodDeep);
  px(g, x0, 222, x1 - x0, 3, C.wood);
  px(g, x0, 222, x1 - x0, 1, C.woodLight);
  px(g, x0, 224, x1 - x0, 1, C.woodDark);
  // mugs, dice, bread, candle stick
  px(g, x0 + 7, 217, 4, 5, C.woodLight);
  px(g, x0 + 7, 216, 4, 1, X.white);
  px(g, x0 + 8, 215, 2, 1, X.white);
  px(g, x0 + 11, 218, 1, 3, C.woodLight);
  px(g, x0 + 7, 219, 4, 1, C.iron);
  px(g, x0 + 33, 217, 4, 5, C.steelDark);
  px(g, x0 + 33, 217, 4, 1, C.steel);
  px(g, x0 + 33, 218, 1, 3, C.steel);
  px(g, x0 + 19, 220, 2, 2, X.white);
  px(g, x0 + 22, 219, 2, 3, X.white);
  px(g, x0 + 20, 221, 1, 1, C.ink);
  px(g, x0 + 22, 220, 1, 1, C.ink);
  px(g, x0 + 23, 221, 1, 1, C.ink);
  px(g, x0 + 26, 219, 6, 3, X.straw);
  px(g, x0 + 27, 218, 4, 1, X.straw);
  px(g, x0 + 28, 219, 1, 1, X.strawDark);
  px(g, x0 + 30, 219, 1, 1, X.strawDark);
  px(g, x0 + 44, 215, 2, 7, C.parchmentLight);
  px(g, x0 + 45, 215, 1, 7, C.parchmentEdge);
  px(g, x0 + 43, 221, 4, 1, C.gold);
  // bench in front
  px(g, x0 + 1, 235, x1 - x0 - 2, 2, C.wood);
  px(g, x0 + 1, 235, x1 - x0 - 2, 1, C.woodLight);
  px(g, x0 + 4, 237, 2, 5, C.woodDark);
  px(g, x1 - 6, 237, 2, 5, C.woodDark);
}

function paintForge(g: Ctx): void {
  // chimney from the ceiling
  shade(g, 368, TOP_BAND, 3, 134, 0.31);
  px(g, 336, TOP_BAND, 32, 150, X.chimney);
  for (let y = TOP_BAND, row = 0; y < 164; y += 10, row++) {
    px(g, 336, y, 32, 1, X.chimneyDark);
    for (let x = 336 + (row % 2 ? 8 : 0); x < 368; x += 16) {
      px(g, x, y, 1, 10, X.chimneyDark);
      px(g, x + 1, y + 1, 14, 1, X.chimneyLight);
    }
    if (hash(row * 3) > 0.5) px(g, 340 + Math.floor(hash(row) * 18), y + 5, 6, 1, X.chimneyDark);
  }
  px(g, 336, TOP_BAND, 1, 150, X.chimneyLight);
  px(g, 367, TOP_BAND, 1, 150, X.chimneyDark);
  shade(g, 336, TOP_BAND, 32, 14, 0.43);
  shade(g, 336, TOP_BAND + 14, 32, 16, 0.25);
  // hood
  px(g, 334, 160, 36, 6, X.chimney);
  px(g, 332, 166, 40, 5, X.chimney);
  px(g, 330, 171, 44, 5, X.chimney);
  px(g, 334, 160, 36, 1, X.chimneyLight);
  px(g, 332, 166, 2, 1, X.chimneyLight);
  px(g, 330, 171, 2, 1, X.chimneyLight);
  px(g, 328, 175, 48, 3, X.chimneyLight);
  px(g, 328, 175, 48, 1, X.stoneEdge);
  px(g, 328, 178, 48, 1, X.chimneyDark);
  // soot on the hood
  shade(g, 340, 160, 24, 15, 0.22);
  shade(g, 344, 164, 16, 11, 0.2);
  // hearth body and mouth
  px(g, 330, 179, 44, 37, X.chimney);
  for (let y = 187; y < 216; y += 10) {
    px(g, 330, y, 8, 1, X.chimneyDark);
    px(g, 366, y, 8, 1, X.chimneyDark);
    px(g, 331, y + 1, 7, 1, X.chimneyLight);
    px(g, 367, y + 1, 6, 1, X.chimneyLight);
  }
  px(g, 330, 179, 1, 37, X.chimneyLight);
  px(g, 373, 179, 1, 37, X.chimneyDark);
  px(g, 342, 184, 20, 3, X.soot);
  px(g, 340, 187, 24, 3, X.soot);
  px(g, 338, 190, 28, 26, X.soot);
  px(g, 340, 192, 24, 22, C.shadow);
  // the back of the hearth glows
  px(g, 342, 198, 20, 14, X.ember);
  px(g, 344, 203, 16, 9, X.emberHot);
  // logs
  px(g, 341, 211, 22, 3, C.woodDeep);
  px(g, 343, 209, 8, 2, C.woodDark);
  px(g, 353, 209, 8, 2, C.woodDark);
  px(g, 343, 209, 1, 2, C.woodLight);
  px(g, 360, 209, 1, 2, C.woodLight);
  px(g, 338, 214, 28, 2, X.chimneyDark);
  // iron hook with tongs and a hammer on the side
  px(g, 376, 184, 8, 1, C.iron);
  px(g, 377, 185, 1, 14, C.iron);
  px(g, 379, 185, 1, 14, C.steelDark);
  px(g, 377, 199, 3, 1, C.iron);
  px(g, 382, 185, 1, 10, C.woodLight);
  px(g, 381, 195, 3, 4, C.steelDark);
  px(g, 381, 195, 3, 1, C.steel);
  // stack of firewood on the left
  floorShadow(g, 320, 331, FLOOR_TOP, 2);
  // anvil on its block
  const a = PROPS.anvil;
  floorShadow(g, a.x - 7, a.x + 7, a.y, 3);
  px(g, a.x - 6, a.y - 7, 12, 7, C.woodDark);
  px(g, a.x - 6, a.y - 7, 12, 1, C.wood);
  px(g, a.x - 6, a.y - 7, 1, 7, C.wood);
  px(g, a.x - 6, a.y - 4, 12, 1, C.iron);
  px(g, a.x - 5, a.y - 10, 10, 3, C.steelDark);
  px(g, a.x - 3, a.y - 13, 6, 3, C.steelDark);
  px(g, a.x - 3, a.y - 13, 1, 3, C.iron);
  px(g, a.x - 8, a.y - 17, 17, 4, C.steelDark);
  px(g, a.x - 8, a.y - 17, 17, 1, C.steel);
  px(g, a.x - 7, a.y - 16, 4, 1, X.white);
  px(g, a.x - 12, a.y - 16, 4, 2, C.steelDark);
  px(g, a.x - 12, a.y - 16, 4, 1, C.steel);
  px(g, a.x - 8, a.y - 14, 17, 1, C.iron);
  // quench bucket
  floorShadow(g, 398, 406, 232, 2);
  px(g, 398, 223, 8, 9, C.wood);
  px(g, 398, 223, 1, 9, C.woodLight);
  px(g, 405, 223, 1, 9, C.woodDark);
  px(g, 398, 225, 8, 1, C.iron);
  px(g, 398, 230, 8, 1, C.iron);
  px(g, 399, 223, 6, 1, C.crystal);
  px(g, 400, 223, 2, 1, X.crystalLight);
}

function bottle(g: Ctx, x: number, shelfY: number, kind: number, color: string): void {
  if (kind === 0) {
    // round flask
    px(g, x + 1, shelfY - 8, 2, 3, X.glass);
    px(g, x, shelfY - 5, 4, 5, color);
    px(g, x, shelfY - 5, 4, 1, X.glass);
    px(g, x, shelfY - 4, 1, 2, X.white);
    px(g, x + 1, shelfY - 9, 2, 1, C.woodLight);
  } else if (kind === 1) {
    // tall vial
    px(g, x, shelfY - 9, 3, 9, color);
    px(g, x, shelfY - 9, 3, 3, X.glass);
    px(g, x, shelfY - 10, 3, 1, C.woodLight);
    px(g, x, shelfY - 6, 1, 4, X.white);
  } else {
    // jar with a label
    px(g, x, shelfY - 6, 5, 6, color);
    px(g, x, shelfY - 7, 5, 1, C.parchmentEdge);
    px(g, x + 1, shelfY - 8, 3, 1, C.woodLight);
    px(g, x + 1, shelfY - 4, 3, 2, C.parchmentLight);
    px(g, x, shelfY - 6, 1, 5, "rgba(255,248,230,0.4)");
  }
}

/** Shelf bottles that bubble per frame: [x, shelfY]. */
const LIVE_FLASKS = [
  [STATIONS.kitchen.x0 + 20, 152],
  [STATIONS.kitchen.x0 + 44, 176],
] as const;

function paintKitchen(g: Ctx): void {
  const { x0, x1 } = STATIONS.kitchen;
  for (const [sy, seed] of [
    [152, 1],
    [176, 2],
  ] as const) {
    shade(g, x0 + 4, sy + 2, x1 - x0 - 8, 3, 0.31);
    px(g, x0 + 4, sy, x1 - x0 - 8, 2, C.wood);
    px(g, x0 + 4, sy, x1 - x0 - 8, 1, C.woodLight);
    px(g, x0 + 6, sy + 2, 2, 4, C.woodDark);
    px(g, x1 - 8, sy + 2, 2, 4, C.woodDark);
    let x = x0 + 6;
    let k = 0;
    while (x < x1 - 11) {
      const kind = Math.floor(hash(seed * 17 + k * 3) * 3);
      const color = X.bottle[Math.floor(hash(seed * 5 + k * 7) * X.bottle.length)] as string;
      const live = LIVE_FLASKS.some(([lx, ly]) => ly === sy && Math.abs(lx - x) < 4);
      bottle(g, x, sy, live ? 0 : kind, live ? X.potion : color);
      x += 6 + Math.floor(hash(seed + k * 9) * 3);
      k++;
    }
  }
  // herbs and a string of garlic hanging under the lower shelf
  for (let i = 0; i < 4; i++) {
    const hx = x0 + 12 + i * 11;
    px(g, hx + 1, 178, 1, 3, C.woodLight);
    if (i === 2) {
      px(g, hx, 181, 3, 3, X.white);
      px(g, hx, 185, 3, 3, C.parchment);
      px(g, hx + 1, 184, 1, 1, C.woodLight);
    } else {
      px(g, hx, 181, 3, 6, i % 2 ? C.greenDark : C.green);
      px(g, hx, 181, 1, 4, X.leaf);
      px(g, hx + 1, 187, 1, 2, i % 2 ? C.green : C.greenDark);
    }
  }
  // barrel
  floorShadow(g, 463, 473, 232, 3);
  px(g, 463, 216, 10, 16, C.wood);
  px(g, 463, 216, 10, 1, C.woodLight);
  px(g, 463, 216, 2, 16, C.woodLight);
  px(g, 463, 219, 10, 1, C.iron);
  px(g, 463, 228, 10, 1, C.iron);
  px(g, 462, 221, 1, 6, C.wood);
  px(g, 473, 221, 1, 6, C.woodDark);
  px(g, 467, 216, 1, 16, C.woodDark);
  px(g, 471, 216, 2, 16, C.woodDark);
  // mortar and pestle on the barrel
  px(g, 465, 212, 6, 4, C.stoneTrim);
  px(g, 465, 212, 6, 1, X.chimneyLight);
  px(g, 469, 208, 1, 5, C.woodLight);
  // cauldron
  const c = PROPS.cauldron;
  floorShadow(g, c.x - 11, c.x + 11, c.y, 4);
  px(g, c.x - 7, c.y - 2, 14, 2, C.woodDeep); // logs
  px(g, c.x - 6, c.y - 3, 5, 1, C.woodDark);
  px(g, c.x + 1, c.y - 3, 5, 1, C.woodDark);
  px(g, c.x - 10, c.y - 4, 2, 4, X.cauldron); // legs
  px(g, c.x + 8, c.y - 4, 2, 4, X.cauldron);
  px(g, c.x - 6, c.y - 6, 12, 2, X.cauldron);
  px(g, c.x - 9, c.y - 8, 18, 2, X.cauldron);
  px(g, c.x - 11, c.y - 18, 22, 10, X.cauldron);
  px(g, c.x - 12, c.y - 16, 24, 6, X.cauldron);
  px(g, c.x - 13, c.y - 21, 26, 3, X.cauldronLight);
  px(g, c.x - 13, c.y - 21, 26, 1, C.iron);
  // sheen and rivets
  px(g, c.x - 10, c.y - 17, 2, 7, X.cauldronLight);
  px(g, c.x - 9, c.y - 10, 2, 2, X.cauldronLight);
  px(g, c.x - 8, c.y - 16, 1, 3, C.iron);
  px(g, c.x + 9, c.y - 16, 1, 6, C.shadow);
  for (let i = -8; i <= 8; i += 4) px(g, c.x + i, c.y - 19, 1, 1, C.iron);
  // handle rings
  px(g, c.x - 15, c.y - 18, 2, 4, C.iron);
  px(g, c.x + 13, c.y - 18, 2, 4, C.iron);
  // ladle resting on the rim
  px(g, c.x + 8, c.y - 31, 1, 11, C.woodLight);
  px(g, c.x + 9, c.y - 31, 1, 11, C.woodDark);
}

function paintYard(g: Ctx): void {
  const { x0, x1 } = STATIONS.yard;
  const cx = (x0 + x1) / 2;
  // weapon rack on the wall
  shade(g, cx - 15, 153, 32, 3, 0.28);
  px(g, cx - 16, 150, 32, 3, C.wood);
  px(g, cx - 16, 150, 32, 1, C.woodLight);
  shade(g, cx - 15, 187, 32, 3, 0.28);
  px(g, cx - 16, 184, 32, 3, C.wood);
  px(g, cx - 16, 184, 32, 1, C.woodLight);
  for (const sx of [cx - 12, cx + 11]) {
    px(g, sx, 140, 1, 2, C.steel);
    px(g, sx - 1, 142, 2, 34, C.steel); // blade
    px(g, sx - 1, 142, 1, 34, X.white);
    px(g, sx - 3, 176, 6, 1, C.gold); // guard
    px(g, sx - 1, 177, 2, 6, C.woodDeep);
    px(g, sx - 1, 183, 2, 1, C.gold);
  }
  // round shield
  disc(g, cx, 167, 9, C.woodDeep);
  disc(g, cx, 167, 8, C.red);
  disc(g, cx, 167, 6, C.redDark);
  px(g, cx - 8, 167, 17, 1, C.gold);
  px(g, cx, 159, 1, 17, C.gold);
  disc(g, cx, 167, 2, C.gold);
  px(g, cx - 1, 166, 1, 1, C.glow);
  px(g, cx - 5, 161, 3, 1, X.carpetLight);
  px(g, cx - 6, 162, 1, 3, X.carpetLight);
  // straw bale
  floorShadow(g, x0 + 1, x0 + 10, 232, 2);
  px(g, x0 + 1, 222, 9, 10, X.straw);
  px(g, x0 + 1, 222, 9, 1, X.strawLight);
  px(g, x0 + 1, 225, 9, 1, C.woodDark);
  px(g, x0 + 1, 229, 9, 1, C.woodDark);
  px(g, x0 + 4, 222, 1, 10, X.strawDark);
  px(g, x0 + 7, 223, 1, 9, X.strawDark);
  px(g, x0 + 10, 226, 1, 2, X.straw);
  px(g, x0, 230, 1, 2, X.straw);
  floorShadow(g, PROPS.dummy.x - 7, PROPS.dummy.x + 7, PROPS.dummy.y, 3);
}

function paintTower(g: Ctx): void {
  // window
  const x0 = 537;
  const x1 = 571;
  const top = 92;
  shade(g, x1, top + 8, 2, 142 - top, 0.25);
  px(g, x0 + 8, top, x1 - x0 - 16, 3, C.stoneTrim);
  px(g, x0 + 3, top + 3, x1 - x0 - 6, 4, C.stoneTrim);
  px(g, x0, top + 7, x1 - x0, 143 - top, C.stoneTrim);
  px(g, x0 + 8, top, x1 - x0 - 16, 1, X.chimneyLight);
  px(g, x0 + 3, top + 3, 5, 1, X.chimneyLight);
  px(g, x0, top + 7, 3, 1, X.chimneyLight);
  px(g, x0, top + 7, 1, 143 - top, X.chimneyLight);
  for (let y = top + 18; y < 150; y += 12) {
    px(g, x0, y, 3, 1, C.stoneDark);
    px(g, x1 - 3, y, 3, 1, C.stoneDark);
  }
  px(g, x0 + 10, top + 3, x1 - x0 - 20, 3, X.sky);
  px(g, x0 + 5, top + 6, x1 - x0 - 10, 4, X.sky);
  px(g, x0 + 3, top + 10, x1 - x0 - 6, 140 - top, X.sky);
  px(g, x0 + 3, 136, x1 - x0 - 6, 14, X.skyMid);
  dither(g, x0 + 3, 130, x1 - x0 - 6, 6, X.skyMid, 0.5);
  // moon with a halo
  disc(g, 561, 109, 8, X.skyMid);
  disc(g, 561, 109, 5, X.moon);
  px(g, 559, 107, 2, 2, C.parchmentEdge);
  px(g, 563, 111, 1, 1, C.parchmentEdge);
  px(g, 558, 105, 2, 1, X.white);
  // far roofs
  px(g, x0 + 3, 144, 9, 6, X.hill);
  px(g, x0 + 5, 141, 4, 3, X.hill);
  px(g, x0 + 22, 146, 9, 4, X.hill);
  px(g, x0 + 7, 146, 1, 2, C.fireHot);
  // mullions
  px(g, (x0 + x1) / 2 - 1, top + 3, 2, 147 - top, C.stoneTrim);
  px(g, (x0 + x1) / 2 - 1, top + 3, 1, 147 - top, X.chimneyLight);
  px(g, x0 + 3, 122, x1 - x0 - 6, 2, C.stoneTrim);
  px(g, x0 + 3, 122, x1 - x0 - 6, 1, X.chimneyLight);
  // inner shadow of the reveal
  px(g, x0 + 3, top + 10, 1, 140 - top, C.shadow);
  // sill
  px(g, x0 - 3, 150, x1 - x0 + 6, 3, X.chimneyLight);
  px(g, x0 - 3, 150, x1 - x0 + 6, 1, X.stoneEdge);
  px(g, x0 - 3, 153, x1 - x0 + 6, 1, C.stoneDark);
  shade(g, x0 - 2, 154, x1 - x0 + 4, 3, 0.28);
  px(g, x0 - 1, 154, 3, 3, C.stoneTrim);
  px(g, x1 - 2, 154, 3, 3, C.stoneTrim);
  // perch with a message tube rack under the window
  px(g, x0 + 4, 170, x1 - x0 - 8, 2, C.wood);
  px(g, x0 + 4, 170, x1 - x0 - 8, 1, C.woodLight);
  shade(g, x0 + 4, 172, x1 - x0 - 8, 2, 0.28);
  for (let i = 0; i < 4; i++) {
    px(g, x0 + 7 + i * 6, 165, 4, 5, i % 2 ? C.parchment : C.parchmentLight);
    px(g, x0 + 7 + i * 6, 166, 4, 1, i % 2 ? C.red : C.blue);
  }
  // pedestal for the crystal ball
  const c = PROPS.crystal;
  floorShadow(g, c.x - 7, c.x + 7, 236, 3);
  px(g, c.x - 7, 233, 14, 3, C.stoneTrim);
  px(g, c.x - 7, 233, 14, 1, X.chimneyLight);
  px(g, c.x - 4, 223, 8, 10, C.stoneTrim);
  px(g, c.x - 4, 223, 2, 10, X.chimneyLight);
  px(g, c.x + 2, 223, 2, 10, C.stoneDark);
  px(g, c.x - 6, 220, 12, 3, C.stoneTrim);
  px(g, c.x - 6, 220, 12, 1, X.chimneyLight);
  px(g, c.x - 4, 219, 8, 1, C.gold);
  px(g, c.x - 3, 218, 6, 1, C.goldDark);
  // a rack of rolled maps beside it
  floorShadow(g, 571, 579, 232, 2);
  px(g, 571, 222, 8, 10, C.woodDark);
  px(g, 571, 222, 8, 1, C.wood);
  px(g, 571, 222, 1, 10, C.wood);
  px(g, 572, 214, 2, 9, C.parchment);
  px(g, 575, 212, 2, 11, C.parchmentLight);
  px(g, 577, 216, 1, 7, C.parchmentEdge);
  px(g, 575, 215, 2, 1, C.red);
}

function paintGateSide(g: Ctx): void {
  // lantern on a bracket of the last post
  px(g, GATE_LANTERN.x, GATE_LANTERN.y - 6, 5, 1, C.iron);
  px(g, GATE_LANTERN.x, GATE_LANTERN.y - 5, 1, 3, C.iron);
  lantern(g, GATE_LANTERN.x, GATE_LANTERN.y);
  // chest
  const c = PROPS.chest;
  floorShadow(g, c.x - 8, c.x + 8, c.y, 3);
  px(g, c.x - 8, c.y - 8, 16, 8, C.wood);
  px(g, c.x - 8, c.y - 8, 1, 8, C.woodLight);
  px(g, c.x - 8, c.y - 12, 16, 4, C.woodDark);
  px(g, c.x - 7, c.y - 13, 14, 1, C.woodDark);
  px(g, c.x - 7, c.y - 13, 14, 1, C.wood);
  px(g, c.x - 8, c.y - 12, 16, 1, C.woodLight);
  px(g, c.x - 8, c.y - 8, 16, 1, C.goldDark);
  px(g, c.x - 6, c.y - 13, 2, 13, C.goldDark);
  px(g, c.x + 4, c.y - 13, 2, 13, C.goldDark);
  px(g, c.x - 6, c.y - 13, 1, 13, C.gold);
  px(g, c.x + 4, c.y - 13, 1, 13, C.gold);
  px(g, c.x - 1, c.y - 9, 3, 4, C.gold);
  px(g, c.x, c.y - 7, 1, 1, C.ink);
  px(g, c.x - 8, c.y - 1, 16, 1, C.woodDeep);
  // sacks by the gate
  floorShadow(g, 626, 640, 232, 2);
  px(g, 627, 222, 10, 10, X.sack);
  px(g, 628, 220, 8, 2, X.sack);
  px(g, 631, 218, 3, 2, X.sackDark);
  px(g, 627, 222, 2, 10, X.sackLight);
  px(g, 634, 224, 3, 8, X.sackDark);
}

function paintTorchHolders(g: Ctx): void {
  for (const x of TORCH_X) {
    // soot on the post above
    shade(g, x - 3, TORCH_Y - 30, 6, 16, 0.35);
    px(g, x - 1, TORCH_Y + 2, 2, 11, C.woodDark);
    px(g, x - 1, TORCH_Y + 2, 1, 11, C.woodLight);
    px(g, x - 4, TORCH_Y, 8, 3, C.iron);
    px(g, x - 4, TORCH_Y, 8, 1, C.steel);
    px(g, x - 3, TORCH_Y + 3, 6, 1, C.steelDark);
    px(g, x - 3, TORCH_Y + 11, 6, 2, C.iron);
    px(g, x - 3, TORCH_Y + 11, 6, 1, C.steel);
  }
}

/** Bunting along the beam: a string of little flags. */
function paintBunting(g: Ctx): void {
  const colors = [C.red, C.gold, C.teal, C.purple, C.blue, C.green];
  let i = 0;
  for (let a = 0; a < POST_X.length - 1; a++) {
    const xa = (POST_X[a] as number) + 3;
    const xb = (POST_X[a + 1] as number) - 3;
    const span = xb - xa;
    // the banner and the trophy row keep their place
    if (xb > PROPS.banner.x - 30 && xa < PROPS.trophies.x1) continue;
    for (let x = xa; x < xb; x += 1) {
      const u = (x - xa) / span;
      const sag = Math.round(Math.sin(u * Math.PI) * 9);
      const y = TOP_BAND + 16 + sag;
      px(g, x, y, 1, 1, C.parchmentEdge);
      if ((x - xa) % 9 === 4 && x + 6 < xb) {
        const col = colors[i++ % colors.length] as string;
        for (let k = 0; k < 4; k++) px(g, x + k, y + 1 + k * 2, 7 - k * 2, 2, col);
        px(g, x, y + 1, 1, 2, "rgba(255,248,230,0.35)");
      }
    }
  }
}

/** A filled ellipse with hard pixel edges. */
function oval(g: Ctx, cx: number, cy: number, rx: number, ry: number, color: string): void {
  g.fillStyle = color;
  for (let dy = -ry; dy <= ry; dy++) {
    const half = Math.floor(rx * Math.sqrt(1 - (dy * dy) / ((ry + 0.5) * (ry + 0.5))) + 0.5);
    g.fillRect(cx - half, cy + dy, half * 2 + 1, 1);
  }
}

/** Only the rim of an ellipse, about one pixel wide. */
function ring(g: Ctx, cx: number, cy: number, rx: number, ry: number, color: string, dash = 0): void {
  g.fillStyle = color;
  const n = Math.ceil((rx + ry) * 4);
  let last = "";
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const x = Math.round(cx + Math.cos(a) * rx);
    const y = Math.round(cy + Math.sin(a) * ry);
    const key = `${x},${y}`;
    if (key === last) continue;
    last = key;
    if (dash > 0 && Math.floor((i / n) * dash) % 2 === 1) continue;
    g.fillRect(x, y, 1, 1);
  }
}

/**
 * Flat things on the boards, so the floor is not a bare strip: the hearth rug
 * with the cat's cushion, a straw mat at the training dummy, a chalk circle
 * under the crystal ball, a spilled potion. Figures walk over all of it.
 */
function paintFloorLife(g: Ctx): void {
  // hearth rug: fringe, dark rim, light field with a row of diamonds
  const r = RUG;
  shade(g, r.x - r.rx - 1, r.y + r.ry + 1, r.rx * 2 + 2, 1, 0.25);
  oval(g, r.x, r.y, r.rx + 1, r.ry + 1, C.woodDeep);
  oval(g, r.x, r.y, r.rx, r.ry, X.rugTrim);
  oval(g, r.x, r.y, r.rx - 2, r.ry - 1, X.rugDark);
  oval(g, r.x, r.y, r.rx - 5, r.ry - 3, X.rug);
  ring(g, r.x, r.y, r.rx - 8, r.ry - 5, X.rugLight, 24);
  ring(g, r.x, r.y, r.rx - 3, r.ry - 2, X.rugLight);
  for (let i = -4; i <= 4; i++) {
    const dx = r.x + i * 9;
    px(g, dx - 1, r.y, 3, 1, X.rugTrim);
    px(g, dx, r.y - 1, 1, 3, X.rugTrim);
    px(g, dx, r.y, 1, 1, C.red);
  }
  // fringe at both ends
  for (let k = -3; k <= 3; k += 2) {
    px(g, r.x - r.rx - 3, r.y + k, 2, 1, X.rugTrim);
    px(g, r.x + r.rx + 2, r.y + k, 2, 1, X.rugTrim);
  }
  // weave: darker flecks
  for (let i = 0; i < 40; i++) {
    const a = hash(i * 3.1) * Math.PI * 2;
    const d = Math.sqrt(hash(i * 7.7));
    px(g, r.x + Math.cos(a) * d * (r.rx - 7), r.y + Math.sin(a) * d * (r.ry - 4), 1, 1, i % 3 ? X.rugDark : X.rugLight);
  }

  // the cat's cushion on the rug
  const cx = CAT.x - 10;
  const cy = CAT.y - 1;
  shade(g, cx - 1, cy + 3, 22, 1, 0.35);
  px(g, cx, cy - 2, 20, 5, C.purple);
  px(g, cx - 1, cy - 1, 22, 3, C.purple);
  px(g, cx, cy - 2, 20, 1, X.purpleLight);
  px(g, cx, cy + 2, 20, 1, C.purpleDark);
  px(g, cx - 1, cy - 1, 1, 3, C.gold);
  px(g, cx + 20, cy - 1, 1, 3, C.gold);
  px(g, cx + 6, cy, 8, 1, C.purpleDark);
  // a ball of yarn that rolled off
  disc(g, 396, 287, 2, C.red);
  px(g, 395, 286, 2, 1, X.carpetLight);
  px(g, 398, 289, 4, 1, C.red);
  px(g, 402, 288, 3, 1, C.red);
  px(g, 405, 289, 2, 1, C.red);

  // straw mat at the training dummy, with loose straw around it
  const mx0 = 481;
  const mx1 = 523;
  const my0 = 247;
  const my1 = 271;
  shade(g, mx0 + 1, my1, mx1 - mx0, 1, 0.25);
  px(g, mx0, my0, mx1 - mx0, my1 - my0, X.mat);
  for (let y = my0; y < my1; y += 2) {
    for (let x = mx0; x < mx1; x += 4) px(g, x + ((y / 2) % 2) * 2, y, 2, 1, (x + y) % 3 ? X.matDark : X.matLight);
  }
  px(g, mx0, my0, mx1 - mx0, 1, X.matLight);
  px(g, mx0, my1 - 1, mx1 - mx0, 1, X.matDark);
  px(g, mx0, my0, 1, my1 - my0, X.matDark);
  px(g, mx1 - 1, my0, 1, my1 - my0, X.matDark);
  px(g, mx0 + 3, my0 + 3, mx1 - mx0 - 6, 1, C.red);
  px(g, mx0 + 3, my1 - 4, mx1 - mx0 - 6, 1, C.red);
  for (let i = 0; i < 16; i++) {
    const sx = mx0 - 8 + Math.floor(hash(i * 5.3) * (mx1 - mx0 + 16));
    const sy = my0 - 4 + Math.floor(hash(i * 9.1) * (my1 - my0 + 12));
    if (sx > mx0 && sx < mx1 - 3 && sy > my0 && sy < my1) continue;
    px(g, sx, sy, hash(i) > 0.5 ? 3 : 2, 1, i % 2 ? X.straw : X.strawLight);
  }

  // chalk circle with marks, drawn by someone who talks to ravens
  const c = CIRCLE;
  g.save();
  g.globalAlpha = 0.55;
  ring(g, c.x, c.y, c.rx, c.ry, X.chalk);
  ring(g, c.x, c.y, c.rx - 5, c.ry - 2, X.chalk, 18);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    px(g, c.x + Math.cos(a) * (c.rx - 2.5), c.y + Math.sin(a) * (c.ry - 1), 2, 1, X.white);
  }
  px(g, c.x - 3, c.y, 7, 1, X.chalk);
  px(g, c.x, c.y - 2, 1, 5, X.chalk);
  g.restore();

  // spilled potion
  const p = PUDDLE;
  px(g, p.x - 6, p.y, 13, 3, X.potionDark);
  px(g, p.x - 4, p.y - 1, 8, 1, X.potionDark);
  px(g, p.x - 7, p.y + 1, 15, 1, X.potionDark);
  px(g, p.x - 4, p.y, 9, 2, X.potion);
  px(g, p.x - 2, p.y, 4, 1, X.potionLight);
  px(g, p.x + 10, p.y + 2, 2, 1, X.potionDark);
  px(g, p.x - 11, p.y - 1, 2, 1, X.potionDark);
  // the cat walked through it: paw prints lead to the rug and fade
  const prints = [
    [-12, -2],
    [-17, 0],
    [-22, -3],
    [-27, -1],
    [-32, -4],
    [-37, -2],
    [-42, -5],
  ] as const;
  prints.forEach(([dx, dy], i) => {
    g.save();
    g.globalAlpha = 0.85 - i * 0.11;
    px(g, p.x + dx, p.y + dy, 2, 1, X.potion);
    px(g, p.x + dx, p.y + dy - 1, 1, 1, X.potionDark);
    g.restore();
  });
  // a scroll somebody dropped on the way to the desk
  px(g, 280, 289, 10, 3, C.parchment);
  px(g, 280, 289, 10, 1, C.parchmentLight);
  px(g, 280, 291, 10, 1, C.parchmentEdge);
  px(g, 279, 289, 1, 3, C.parchmentEdge);
  px(g, 290, 289, 1, 3, C.parchmentDark);
  px(g, 284, 289, 2, 3, C.red);
  shade(g, 280, 292, 11, 1, 0.3);
  // coins that fell out of the chest
  for (const [cx2, cy2] of [
    [570, 247],
    [575, 251],
    [566, 252],
  ] as const) {
    px(g, cx2, cy2, 2, 1, C.gold);
    px(g, cx2, cy2 + 1, 2, 1, C.goldDark);
  }
  // the flask it came from
  px(g, p.x + 12, p.y - 3, 5, 3, X.glass);
  px(g, p.x + 17, p.y - 2, 2, 1, X.glass);
  px(g, p.x + 13, p.y - 2, 2, 1, X.potion);
  px(g, p.x + 12, p.y - 3, 5, 1, X.white);
}

function paintStatic(g: Ctx): void {
  g.fillStyle = C.night;
  g.fillRect(0, 0, W, H);
  paintWall(g);
  paintFloor(g);
  paintFloorLife(g);
  paintBeams(g);
  paintBunting(g);
  paintDoors(g);
  paintLibrary(g);
  paintBoard(g);
  paintBanner(g);
  paintDesk(g);
  paintTable(g);
  paintForge(g);
  paintKitchen(g);
  paintYard(g);
  paintTower(g);
  paintGateSide(g);
  paintTorchHolders(g);
}

// ── per frame, behind the figures ───────────────────────────────────────────

const NOTE_SLOTS = [
  [122, 153],
  [132, 152],
  [141, 154],
  [122, 173],
  [131, 174],
  [141, 172],
] as const;

function paintNotes(ctx: Ctx, count: number): void {
  const n = Math.max(0, Math.min(NOTE_SLOTS.length, Math.floor(count)));
  for (let i = 0; i < n; i++) {
    const [x, y] = NOTE_SLOTS[i] as readonly [number, number];
    px(ctx, x + 1, y + 1, 8, 15, "rgba(18,13,22,0.35)");
    px(ctx, x, y, 8, 15, i % 3 === 1 ? C.parchment : C.parchmentLight);
    px(ctx, x, y + 14, 8, 1, C.parchmentEdge);
    px(ctx, x + 7, y, 1, 15, C.parchmentEdge);
    px(ctx, x + 1, y + 4, 5, 1, C.parchmentDark);
    px(ctx, x + 1, y + 6, 6, 1, C.parchmentDark);
    px(ctx, x + 1, y + 8, 4, 1, C.parchmentDark);
    px(ctx, x + 4, y + 10, 3, 3, C.red); // wax seal
    px(ctx, x + 5, y + 11, 1, 1, X.carpetLight);
    px(ctx, x + 3, y, 2, 2, i % 2 ? C.blue : C.gold); // pin
  }
}

/** Rule 29: wooden plate at the board; the words are drawn on the text layer. */
function paintPauseSign(ctx: Ctx): void {
  const { x, y, w, h } = PAUSE_SIGN;
  for (const cx of [x + 6, x + w - 7]) {
    px(ctx, cx, y - 8, 1, 8, C.iron);
    px(ctx, cx - 1, y - 9, 3, 1, C.iron);
  }
  px(ctx, x + 2, y + 2, w, h, "rgba(10,6,14,0.45)");
  px(ctx, x, y, w, h, C.woodDark);
  px(ctx, x, y, w, 1, C.woodLight);
  px(ctx, x, y + h - 1, w, 1, C.woodDeep);
  px(ctx, x, y, 1, h, C.wood);
  px(ctx, x + w - 1, y, 1, h, C.woodDeep);
  px(ctx, x + 3, y + 3, w - 6, 1, C.goldDark);
  px(ctx, x + 3, y + h - 4, w - 6, 1, C.goldDark);
}

/** x of the n-th trophy; the row leaves room for the bell and the chimney. */
export const TROPHY_X = [270, 286, 302, 352, 380, 422, 438, 454, 470, 486, 502, 516] as const;

function paintTrophies(ctx: Ctx, count: number): void {
  const n = Math.max(0, Math.min(TROPHY_X.length, Math.floor(count)));
  const y = PROPS.trophies.y;
  for (let i = 0; i < n; i++) {
    const x = TROPHY_X[i] as number;
    // plaque
    px(ctx, x - 5, y + 1, 12, 14, "rgba(18,13,22,0.5)");
    px(ctx, x - 6, y, 12, 14, C.woodDark);
    px(ctx, x - 5, y - 1, 10, 1, C.woodDark);
    px(ctx, x - 5, y + 14, 10, 1, C.woodDeep);
    px(ctx, x - 6, y, 12, 1, C.woodLight);
    px(ctx, x - 6, y, 1, 14, C.wood);
    px(ctx, x, y - 2, 1, 1, C.steel);
    switch (i % 6) {
      case 0: // cup
        px(ctx, x - 3, y + 3, 6, 4, C.gold);
        px(ctx, x - 4, y + 3, 1, 2, C.goldDark);
        px(ctx, x + 3, y + 3, 1, 2, C.goldDark);
        px(ctx, x - 1, y + 7, 2, 3, C.gold);
        px(ctx, x - 3, y + 10, 6, 1, C.goldDark);
        px(ctx, x - 2, y + 3, 1, 3, C.glow);
        break;
      case 1: // shield
        px(ctx, x - 4, y + 2, 8, 6, C.red);
        px(ctx, x - 3, y + 8, 6, 2, C.red);
        px(ctx, x - 1, y + 10, 2, 1, C.red);
        px(ctx, x - 1, y + 2, 2, 9, C.gold);
        px(ctx, x - 4, y + 5, 8, 1, C.gold);
        break;
      case 2: // gem
        px(ctx, x - 2, y + 3, 4, 1, X.crystalLight);
        px(ctx, x - 3, y + 4, 6, 3, C.crystal);
        px(ctx, x - 2, y + 7, 4, 2, X.crystalDark);
        px(ctx, x - 1, y + 9, 2, 1, X.crystalDark);
        px(ctx, x - 2, y + 4, 1, 2, X.white);
        break;
      case 3: // crossed blades
        for (let k = 0; k < 8; k++) {
          px(ctx, x - 4 + k, y + 3 + k, 1, 1, C.steel);
          px(ctx, x + 3 - k, y + 3 + k, 1, 1, C.steel);
        }
        px(ctx, x - 1, y + 6, 2, 2, C.gold);
        break;
      case 4: // star
        px(ctx, x - 1, y + 2, 2, 9, C.gold);
        px(ctx, x - 4, y + 5, 8, 2, C.gold);
        px(ctx, x - 3, y + 4, 6, 4, C.gold);
        px(ctx, x - 1, y + 5, 2, 2, C.glow);
        break;
      default: // laurel
        px(ctx, x - 4, y + 3, 2, 6, C.green);
        px(ctx, x + 2, y + 3, 2, 6, C.green);
        px(ctx, x - 3, y + 9, 6, 2, C.greenDark);
        px(ctx, x - 4, y + 3, 1, 3, X.leaf);
        px(ctx, x - 1, y + 5, 2, 3, C.gold);
        break;
    }
  }
}

/** More stars for the night; the window and the gate get them as `night` rises. */
const NIGHT_STARS = [
  [541, 109],
  [546, 120],
  [552, 107],
  [557, 126],
  [564, 118],
  [567, 105],
  [543, 133],
  [560, 134],
  [548, 97],
  [566, 131],
  // through the gate
  [600, 150],
  [606, 141],
  [612, 158],
  [619, 147],
  [625, 139],
  [628, 160],
  [603, 166],
  [616, 170],
  [622, 153],
] as const;

function paintNightSky(ctx: Ctx, t: number, night: number): void {
  if (night <= 0) return;
  ctx.save();
  // the sky deepens
  ctx.globalAlpha = night * 0.45;
  px(ctx, 540, 95, 28, 27, X.nightSky);
  px(ctx, 597, 138, 34, 40, X.nightSky);
  // halo, then the moon again on top of it
  ctx.globalAlpha = night * 0.7;
  disc(ctx, 561, 109, 9, X.moonHalo);
  ctx.globalAlpha = night * 0.5;
  disc(ctx, 561, 109, 7, X.skyLow);
  ctx.globalAlpha = 1;
  disc(ctx, 561, 109, 5, lerpColor(X.moon, X.white, night * 0.6));
  px(ctx, 559, 107, 2, 2, C.parchmentEdge);
  px(ctx, 563, 111, 1, 1, C.parchmentEdge);
  px(ctx, 558, 105, 2, 1, X.white);
  NIGHT_STARS.forEach(([x, y], i) => {
    const appear = clamp01(night * 1.6 - (i % 5) * 0.12);
    if (appear <= 0) return;
    const tw = hash(i * 3.7 + Math.floor(t * 1.3 + i * 0.41));
    ctx.globalAlpha = appear * (tw > 0.25 ? 1 : 0.35);
    px(ctx, x, y, 1, 1, X.star);
    if (tw > 0.95) {
      px(ctx, x - 1, y, 3, 1, X.star);
      px(ctx, x, y - 1, 1, 3, X.star);
    }
  });
  // now and then a star falls
  const fall = frac(t / 37);
  if (night > 0.5 && fall < 0.012) {
    const u = fall / 0.012;
    ctx.globalAlpha = 1 - u;
    px(ctx, 544 + u * 8, 98 + u * 5, 2, 1, X.white);
    px(ctx, 542 + u * 8, 97 + u * 5, 2, 1, X.star);
  }
  // the mullions stand in front of all that
  ctx.globalAlpha = 1;
  px(ctx, 553, 95, 2, 55, C.stoneTrim);
  px(ctx, 553, 95, 1, 55, X.chimneyLight);
  px(ctx, 540, 122, 28, 2, C.stoneTrim);
  px(ctx, 540, 122, 28, 1, X.chimneyLight);
  // the portcullis bars in front of the gate sky
  for (let bx = 599; bx < 631; bx += 6) {
    px(ctx, bx, 138, 2, 11, C.iron);
    px(ctx, bx, 138, 1, 11, C.steelDark);
    px(ctx, bx, 149, 1, 2, C.iron);
  }
  px(ctx, 597, 142, 34, 2, C.steelDark);
  ctx.restore();
}

function lerpColor(a: string, b: string, u: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (shift: number): number => Math.round(lerp((pa >> shift) & 255, (pb >> shift) & 255, clamp01(u)));
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

function paintWindowLife(ctx: Ctx, t: number, active: boolean, night: number): void {
  paintNightSky(ctx, t, night);
  const stars = [
    [543, 104],
    [549, 113],
    [545, 128],
    [551, 100],
    [566, 126],
    [558, 131],
    [565, 100],
  ] as const;
  stars.forEach(([x, y], i) => {
    const tw = hash(i * 5.3 + Math.floor(t * 1.6 + i * 0.37));
    if (tw > 0.3) px(ctx, x, y, 1, 1, X.star);
    if (tw > 0.93) {
      px(ctx, x - 1, y, 3, 1, X.star);
      px(ctx, x, y - 1, 1, 3, X.star);
    }
  });
  // the raven on the sill turns its head now and then; at night it is away and the owl keeps watch
  const ravenAlpha = clamp01(1 - (night - 0.3) / 0.2);
  if (ravenAlpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = ravenAlpha;
  paintRaven(ctx, t, active);
  ctx.restore();
}

function paintRaven(ctx: Ctx, t: number, active: boolean): void {
  const beat = Math.floor(t * (active ? 7 : 1.4));
  const hop = active && beat % 4 === 0 ? 1 : 0;
  const look = hash(Math.floor(t / 3.1) * 7.7) > 0.5 ? 1 : -1;
  const nod = !active && hash(beat * 3.1) > 0.75 ? 1 : 0;
  const bx = 545;
  const by = 144 - hop;
  px(ctx, bx - 3, by + 2, 4, 2, X.raven); // tail
  px(ctx, bx - 4, by + 3, 2, 2, X.raven);
  px(ctx, bx, by, 8, 5, X.raven);
  px(ctx, bx + 1, by + 1, 5, 2, X.ravenSheen);
  if (active && beat % 2 === 0) {
    px(ctx, bx, by - 4, 6, 4, X.raven); // wing up
    px(ctx, bx + 1, by - 3, 4, 2, X.ravenSheen);
    px(ctx, bx - 1, by - 5, 3, 2, X.raven);
  }
  const hx = bx + 4;
  px(ctx, hx, by - 3 + nod, 4, 4, X.raven);
  px(ctx, hx + 1, by - 4 + nod, 2, 1, X.raven);
  if (look > 0) {
    px(ctx, hx + 4, by - 2 + nod, 2, 1, C.gold);
    px(ctx, hx + 4, by - 1 + nod, 1, 1, C.goldDark);
    if (hash(Math.floor(t * 2.3) * 1.7) > 0.12) px(ctx, hx + 2, by - 2 + nod, 1, 1, X.star);
  } else {
    px(ctx, hx - 2, by - 2 + nod, 2, 1, C.gold);
    px(ctx, hx - 1, by - 1 + nod, 1, 1, C.goldDark);
    if (hash(Math.floor(t * 2.3) * 1.7) > 0.12) px(ctx, hx + 1, by - 2 + nod, 1, 1, X.star);
  }
  px(ctx, bx + 2, by + 5, 1, 1 + hop, C.goldDark);
  px(ctx, bx + 5, by + 5, 1, 1 + hop, C.goldDark);
}

function paintCauldron(ctx: Ctx, t: number, active: boolean): void {
  const c = PROPS.cauldron;
  flames(ctx, c.x - 7, c.y - 1, 14, active ? 8 : 5, t, 91);
  px(ctx, c.x - 11, c.y - 21, 22, 2, X.potion);
  px(ctx, c.x - 11, c.y - 20, 22, 1, X.potionDark);
  const step = Math.floor(t * 5);
  for (let i = 0; i < 3; i++) px(ctx, c.x - 10 + Math.floor(hash(step * 3.3 + i * 11) * 18), c.y - 21, 2, 1, X.potionLight);
  const n = active ? 7 : 3;
  for (let k = 0; k < n; k++) {
    const life = t * (0.8 + hash(k * 2.9) * 0.9) + hash(k * 7.7);
    const phase = frac(life);
    const bx = c.x - 9 + Math.floor(hash(k * 5.3 + Math.floor(life) * 3.1) * 17);
    const rise = phase * (active ? 12 : 6);
    if (phase < 0.8) {
      const big = phase < 0.5;
      px(ctx, bx, c.y - 22 - rise, big ? 3 : 2, big ? 3 : 2, X.potion);
      px(ctx, bx, c.y - 22 - rise, 1, 1, X.potionLight);
    } else px(ctx, bx - 1, c.y - 23 - rise, 4, 1, X.potionLight); // pop
  }
  // bottles on the shelf that never stop fizzing
  LIVE_FLASKS.forEach(([fx, fy], i) => {
    const life = t * 1.3 + i * 0.4;
    const phase = frac(life);
    px(ctx, fx + 1 + (Math.floor(life) % 2), fy - 9 - Math.floor(phase * 5), 1, 1, phase < 0.7 ? X.potionLight : X.potion);
    px(ctx, fx + 1 + (Math.floor(life * 3) % 2), fy - 3, 1, 1, X.potionLight);
  });
}

function paintCrystal(ctx: Ctx, t: number, active: boolean): void {
  const c = PROPS.crystal;
  disc(ctx, c.x, c.y, 6, X.crystalDark);
  disc(ctx, c.x, c.y, 5, C.crystal);
  const speed = active ? 3.2 : 1.1;
  const sx = Math.round(Math.sin(t * speed) * 2);
  const sy = Math.round(Math.cos(t * speed * 1.3) * 2);
  disc(ctx, c.x + sx, c.y + sy, active ? 2 + (Math.floor(t * 6) % 2) : 2, X.crystalLight);
  px(ctx, c.x - sx, c.y - sy + 1, 2, 1, X.crystalDark);
  if (active) px(ctx, c.x - sx, c.y - sy, 1, 1, X.white);
  px(ctx, c.x - 3, c.y - 4, 2, 1, X.white);
  px(ctx, c.x - 4, c.y - 3, 1, 2, X.white);
  if (active) {
    // sparkles circle the ball
    for (let k = 0; k < 4; k++) {
      const a = t * 2.2 + (k * Math.PI) / 2;
      const r = 9 + (k % 2) * 3;
      if (Math.floor(t * 8 + k) % 3) px(ctx, c.x + Math.cos(a) * r, c.y + Math.sin(a) * r * 0.7, 1, 1, X.white);
    }
  }
}

function paintDummy(ctx: Ctx, t: number, active: boolean): void {
  const d = PROPS.dummy;
  const sway = active ? Math.round(Math.sin(t * 11) * 1.7) : 0;
  const half = Math.round(sway * 0.5);
  px(ctx, d.x - 7, d.y - 2, 14, 2, C.woodDark); // foot
  px(ctx, d.x - 7, d.y - 2, 14, 1, C.wood);
  px(ctx, d.x - 1, d.y - 6, 2, 4, C.woodDark);
  px(ctx, d.x - 1 + half, d.y - 30, 2, 26, C.wood); // post
  px(ctx, d.x - 10 + sway, d.y - 24, 20, 2, C.wood); // arms
  px(ctx, d.x - 10 + sway, d.y - 24, 20, 1, C.woodLight);
  px(ctx, d.x - 11 + sway, d.y - 25, 2, 4, C.woodDark);
  px(ctx, d.x + 9 + sway, d.y - 25, 2, 4, C.woodDark);
  px(ctx, d.x - 6 + half, d.y - 27, 12, 17, X.straw); // sack body
  px(ctx, d.x - 6 + half, d.y - 27, 2, 17, X.strawLight);
  px(ctx, d.x + 4 + half, d.y - 27, 2, 17, X.strawDark);
  px(ctx, d.x - 6 + half, d.y - 11, 12, 1, X.strawDark);
  px(ctx, d.x - 5 + half, d.y - 10, 2, 2, X.straw);
  px(ctx, d.x + 2 + half, d.y - 10, 2, 3, X.straw);
  px(ctx, d.x - 3 + half, d.y - 23, 6, 6, C.red); // target
  px(ctx, d.x - 2 + half, d.y - 22, 4, 4, X.white);
  px(ctx, d.x - 1 + half, d.y - 21, 2, 2, C.red);
  px(ctx, d.x - 6 + half, d.y - 16, 12, 1, C.woodDark); // rope
  px(ctx, d.x - 4 + sway, d.y - 36, 8, 8, X.straw); // head
  px(ctx, d.x - 4 + sway, d.y - 36, 2, 8, X.strawLight);
  px(ctx, d.x - 4 + sway, d.y - 29, 8, 1, X.strawDark);
  px(ctx, d.x - 5 + sway, d.y - 39, 10, 4, C.steelDark); // pot helmet
  px(ctx, d.x - 5 + sway, d.y - 39, 10, 1, C.steel);
  px(ctx, d.x - 4 + sway, d.y - 38, 2, 2, X.white);
  px(ctx, d.x - 6 + sway, d.y - 36, 12, 1, C.iron);
  px(ctx, d.x - 2 + sway, d.y - 33, 1, 2, C.ink); // stitched face
  px(ctx, d.x + 1 + sway, d.y - 33, 1, 2, C.ink);
  px(ctx, d.x - 1 + sway, d.y - 30, 2, 1, C.ink);
}

/** Every so often a mouse runs along the wainscot rail from post to chimney. */
function paintMouse(ctx: Ctx, t: number): void {
  const period = 19;
  const run = frac(t / period) * period;
  if (run > 3.2) return;
  const u = run / 3.2;
  const pause = u > 0.45 && u < 0.6;
  const v = u < 0.45 ? u / 0.45 * 0.5 : u < 0.6 ? 0.5 : 0.5 + ((u - 0.6) / 0.4) * 0.5;
  const x = 262 + v * 62;
  const y = 197;
  const leg = pause ? 0 : Math.floor(t * 14) % 2;
  px(ctx, x - 4, y - 1, 3, 1, X.catNose); // tail
  px(ctx, x - 1, y - 3, 5, 3, X.mouse);
  px(ctx, x + 3, y - 2, 2, 2, X.mouse);
  px(ctx, x + 2, y - 4, 2, 1, X.catNose); // ear
  px(ctx, x + 4, y - 2, 1, 1, C.ink);
  px(ctx, x + leg, y, 1, 1, X.mouse);
  px(ctx, x + 3 - leg, y, 1, 1, X.mouse);
}

/** The candles of the hall, in a fixed order: two sconces, desk, table, floor. Rule 33: the grown demon puts them out. */
const CANDLE_XS = [SCONCE_X[0], SCONCE_X[1], 233, STATIONS.table.x0 + 44, FLOOR_CANDLE.x] as const;

/** Indexes (into CANDLE_XS) of the candles that are out: the nearest to the demon first. */
function candlesOut(hall: Parameters<DrawHall>[1]): ReadonlySet<number> {
  const g = hall.gloom;
  if (!g || g.candles <= 0) return new Set();
  const order = CANDLE_XS.map((x, i) => ({ i, d: Math.abs(x - g.x) })).sort((a, b) => a.d - b.d || a.i - b.i);
  return new Set(order.slice(0, Math.min(CANDLE_XS.length, Math.floor(g.candles))).map((o) => o.i));
}

function paintCandleFlames(ctx: Ctx, t: number, out: ReadonlySet<number> = new Set()): void {
  // sconces
  SCONCE_X.forEach((x, i) => {
    if (!out.has(i)) flames(ctx, x - 1, SCONCE_Y - 5, 2, 5, t, 201 + i * 13);
  });
  // desk and table
  if (!out.has(2)) flames(ctx, 233, 213, 2, 5, t, 131);
  if (!out.has(3)) flames(ctx, STATIONS.table.x0 + 44, 215, 2, 5, t, 151);
  // wax runs down the desk candle
  const drip = frac(t * 0.17);
  if (drip < 0.5) px(ctx, 232, 214 + Math.floor(drip * 12), 1, 2, C.parchmentLight);
}

/** 0..1 from the contract; anything else counts as day. */
function nightOf(hall: Parameters<DrawHall>[1]): number {
  const n = Number.isFinite(hall.night) ? clamp01(hall.night) : 0;
  // rule 29: a little darker during the break; rule 32: candles snuffed, much darker, while away
  return hall.pause ? Math.max(0.3 + 0.5 * clamp01(hall.dim ?? 0), n) : n;
}

/** Glow on the floor that moves: the circle answers the crystal, the puddle bubbles. */
function paintFloorGlow(ctx: Ctx, t: number, hall: Parameters<DrawHall>[1]): void {
  const c = CIRCLE;
  const active = hall.stations.tower.active > 0;
  ctx.save();
  // marks light up one after the other, faster while someone scries
  const speed = active ? 3 : 0.6;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    const on = (Math.floor(t * speed) + i) % 6;
    if (on > (active ? 2 : 0)) continue;
    ctx.globalAlpha = active ? 1 : 0.7;
    px(ctx, c.x + Math.cos(a) * (c.rx - 2.5), c.y + Math.sin(a) * (c.ry - 1), 2, 1, X.crystalLight);
  }
  if (active) {
    ctx.globalAlpha = 0.5 + 0.3 * Math.sin(t * 4);
    ring(ctx, c.x, c.y, c.rx, c.ry, X.crystalLight);
    for (let k = 0; k < 5; k++) {
      const life = frac(t * 0.5 + hash(k * 3.3));
      const a = hash(k * 7.1 + Math.floor(t * 0.5 + hash(k * 3.3))) * Math.PI * 2;
      ctx.globalAlpha = (1 - life) * 0.9;
      px(ctx, c.x + Math.cos(a) * c.rx * 0.8, c.y + Math.sin(a) * c.ry * 0.8 - life * 22, 1, 1, X.crystalLight);
    }
  }
  ctx.restore();
  // potion puddle: a bubble swells and pops
  const p = PUDDLE;
  const life = frac(t * 0.7);
  const bx = p.x - 3 + Math.floor(hash(Math.floor(t * 0.7) * 5.1) * 7);
  if (life < 0.6) px(ctx, bx, p.y, life < 0.3 ? 1 : 2, 1, X.potionLight);
  else if (life < 0.75) px(ctx, bx - 1, p.y - 1, 3, 1, X.potionLight);
}

/** A small spider lets itself down from the beam, looks around and climbs back. */
function paintSpider(ctx: Ctx, t: number): void {
  const period = 53;
  const u = frac(t / period) * period;
  if (u > 16) return;
  const depth = 38;
  const len = u < 4 ? (u / 4) * depth : u < 12 ? depth : ((16 - u) / 4) * depth;
  const sway = u >= 4 && u < 12 ? Math.round(Math.sin(t * 1.7) * 1.5) : 0;
  const x = SPIDER_X + sway;
  const y0 = TOP_BAND;
  const y = y0 + Math.round(len);
  ctx.save();
  ctx.globalAlpha = 0.5;
  px(ctx, SPIDER_X, y0, 1, Math.max(0, Math.round(len / 2)), X.steam);
  px(ctx, x, y0 + Math.round(len / 2), 1, Math.max(0, y - y0 - Math.round(len / 2)), X.steam);
  ctx.globalAlpha = 1;
  const legs = Math.floor(t * 6) % 2;
  px(ctx, x - 1, y, 3, 3, C.ink);
  px(ctx, x - 3 + legs, y, 2, 1, C.ink);
  px(ctx, x + 2 - legs, y, 2, 1, C.ink);
  px(ctx, x - 3, y + 2 - legs, 2, 1, C.ink);
  px(ctx, x + 2, y + 2 - legs, 2, 1, C.ink);
  px(ctx, x - 1, y + 1, 1, 1, C.red);
  px(ctx, x + 1, y + 1, 1, 1, C.red);
  ctx.restore();
}

export const drawHallBack: DrawHall = (ctx, hall, t) => {
  frameLights.length = 0;
  frameShine.length = 0;
  ctx.drawImage(staticLayer(hall.theme), 0, 0);
  const s = hall.stations;
  const night = nightOf(hall);
  const torch = lerp(hall.idle ? 0.55 : 1, 0, clamp01(night * 1.25));

  paintNotes(ctx, hall.notes);
  if (hall.pause) paintPauseSign(ctx);
  paintWindowLife(ctx, t, s.tower.active > 0, night);
  paintMouse(ctx, t);

  TORCH_X.forEach((x, i) => {
    flames(ctx, x - 3, TORCH_Y, 6, 14 * torch, t, 11 + i * 17);
    if (torch < 0.3) {
      // down to embers: a few coals that breathe
      const beat = Math.floor(t * 3 + i * 1.7);
      const glowing = clamp01((0.3 - torch) / 0.3);
      px(ctx, x - 2, TORCH_Y - 1, 4, 1, X.emberHot);
      addFrameShine(x - 2, TORCH_Y - 1, 4, 1, X.emberHot, glowing);
      addFrameShine(x - 2 + Math.floor(hash(beat * 3.1 + i) * 3), TORCH_Y - 1, 1, 1, X.emberGlow, glowing);
      if (hash(beat * 5.3 + i) > 0.5) addFrameShine(x - 1 + Math.floor(hash(beat * 7.7 + i) * 2), TORCH_Y - 2, 1, 1, C.fire, glowing);
    }
  });

  // hearth: at night it is the main light, so it burns higher
  const hearth = clamp01(hall.gloom?.hearth ?? 0); // rule 33: the grown demon lets the fire die down
  const fire = (hall.pause ? 11 : (s.forge.active > 0 ? 26 : hall.idle ? 22 : 18) + night * 6) * (1 - 0.8 * hearth);
  flames(ctx, 341, 211, 22, fire * 0.45, t, 77, 2);
  flames(ctx, 343, 211, 10, fire * 0.8, t, 78, 1);
  flames(ctx, 351, 211, 10, fire, t, 79, 1);
  flames(ctx, 347, 211, 8, fire * 0.6, t, 80, 1);
  px(ctx, 343, 210, 8, 1, C.fireDeep);
  px(ctx, 353, 210, 8, 1, C.fireDeep);

  if (hearth > 0.5) {
    // embers: a few coals that breathe
    const beat = Math.floor(t * 3);
    for (let k = 0; k < 6; k++) {
      const hot = hash(beat * 2.3 + k) > 0.45;
      px(ctx, 343 + k * 3, 209, 2, 1, hot ? X.emberHot : X.emberGlow);
    }
  }
  if ((hall.dim ?? 0) < 0.6) paintCandleFlames(ctx, t, candlesOut(hall));
  paintCauldron(ctx, t, s.kitchen.active > 0);
  paintCrystal(ctx, t, s.tower.active > 0);
  paintDummy(ctx, t, s.yard.active > 0);
  paintFloorGlow(ctx, t, hall);
  paintSpider(ctx, t);
};

// ── per frame, in front of the figures ──────────────────────────────────────

function paintSparks(ctx: Ctx, t: number): void {
  const a = PROPS.anvil;
  const rate = 2.2;
  for (let k = 0; k < 9; k++) {
    const life = t * rate + hash(k * 4.1) * 0.25;
    const phase = frac(life);
    if (phase > 0.65) continue;
    const cyc = Math.floor(life);
    const vx = (hash(k * 3.3 + cyc * 7.7) - 0.5) * 50;
    const vy = -24 - hash(k * 9.1 + cyc * 2.3) * 32;
    const x = a.x + vx * phase;
    const y = a.y - 18 + vy * phase + 74 * phase * phase;
    px(ctx, x, y, 1, 1, phase < 0.25 ? X.white : phase < 0.45 ? C.fireHot : C.fire);
  }
  if (frac(t * rate) < 0.12) {
    px(ctx, a.x - 2, a.y - 19, 5, 2, X.white);
    px(ctx, a.x - 1, a.y - 21, 3, 5, C.fireHot);
  }
}

function paintSteam(ctx: Ctx, t: number, active: boolean): void {
  const c = PROPS.cauldron;
  const n = active ? 8 : 4;
  ctx.save();
  for (let k = 0; k < n; k++) {
    const life = t * 0.38 + hash(k * 3.9);
    const phase = frac(life);
    const x = c.x + (hash(k * 1.7 + Math.floor(life) * 5.1) - 0.5) * 16 + Math.round(Math.sin(phase * 6 + k) * 3);
    const y = c.y - 26 - phase * (active ? 56 : 30);
    const size = phase < 0.3 ? 2 : phase < 0.7 ? 4 : 3;
    ctx.globalAlpha = (active ? 0.55 : 0.34) * (1 - phase);
    px(ctx, x, y, size, size - 1, active && k % 2 === 0 ? X.potionLight : X.steam);
    px(ctx, x + 1, y - 1, Math.max(1, size - 2), 1, active && k % 2 === 0 ? X.potionLight : X.steam);
  }
  // smoke curls from the hearth into the hood
  for (let k = 0; k < 3; k++) {
    const life = t * 0.3 + hash(k * 6.1 + 2);
    const phase = frac(life);
    ctx.globalAlpha = 0.25 * (1 - phase);
    px(ctx, 348 + k * 4 + Math.round(Math.sin(phase * 5 + k) * 2), 186 - phase * 8, 3, 2, X.steam);
  }
  ctx.restore();
}

/** Barrels, a crate and a broom in the near corner, in front of everything. */
function paintForeground(ctx: Ctx): void {
  const y = FLOOR_BOTTOM;
  // barrel
  px(ctx, 2, y - 30, 20, 30, C.woodDark);
  px(ctx, 1, y - 26, 22, 22, C.woodDark);
  px(ctx, 3, y - 30, 18, 2, C.wood);
  px(ctx, 4, y - 31, 16, 1, C.woodLight);
  px(ctx, 1, y - 24, 22, 2, C.iron);
  px(ctx, 1, y - 8, 22, 2, C.iron);
  px(ctx, 1, y - 24, 22, 1, C.steelDark);
  for (const bx of [6, 11, 16]) px(ctx, bx, y - 28, 1, 28, C.woodDeep);
  px(ctx, 3, y - 28, 2, 26, C.wood);
  px(ctx, 20, y - 26, 2, 22, X.wainscotLight);
  px(ctx, 4, y - 31, 16, 1, X.plankHi2);
  // crate
  px(ctx, 24, y - 16, 18, 16, C.woodDark);
  px(ctx, 24, y - 16, 18, 2, C.wood);
  px(ctx, 24, y - 16, 2, 16, C.wood);
  px(ctx, 40, y - 16, 2, 16, C.woodDeep);
  for (let i = 0; i < 14; i += 2) px(ctx, 27 + i, y - 13 + i, 2, 2, C.wood);
  px(ctx, 24, y - 2, 18, 2, C.woodDeep);
  // a sack leaning on it
  px(ctx, 44, y - 10, 10, 10, X.sackDark);
  px(ctx, 45, y - 12, 8, 2, X.sackDark);
  px(ctx, 47, y - 14, 3, 2, X.sack);
  px(ctx, 44, y - 10, 2, 9, X.sack);

  // Low things along the front edge, none taller than 11 px, so no figure
  // and no critter on the front lane is covered.
  // a pile of books with a candle stub
  const c = FLOOR_CANDLE;
  px(ctx, c.x - 9, y - 3, 17, 3, X.book[0] as string);
  px(ctx, c.x - 9, y - 3, 17, 1, C.parchmentLight);
  px(ctx, c.x - 9, y - 3, 2, 3, C.redDark);
  px(ctx, c.x - 7, y - 6, 14, 3, X.book[1] as string);
  px(ctx, c.x - 7, y - 6, 14, 1, C.parchmentEdge);
  px(ctx, c.x + 5, y - 6, 2, 3, C.blueDark);
  px(ctx, c.x - 8, y - 8, 12, 2, X.book[3] as string);
  px(ctx, c.x - 8, y - 8, 12, 1, C.parchmentLight);
  px(ctx, c.x - 1, y - 11, 4, 3, C.parchmentLight);
  px(ctx, c.x - 1, y - 11, 1, 3, X.white);
  px(ctx, c.x + 2, y - 10, 1, 4, C.parchment);
  px(ctx, c.x + 1, y - 12, 1, 1, C.ink);
  // a quill and an ink pot next to it
  px(ctx, c.x + 11, y - 4, 4, 4, C.ink);
  px(ctx, c.x + 11, y - 5, 4, 1, C.steelDark);
  px(ctx, c.x + 14, y - 9, 1, 5, X.white);
  px(ctx, c.x + 15, y - 11, 2, 3, X.white);
  // a basket of apples
  const bx = 468;
  px(ctx, bx, y - 7, 18, 7, X.corkDark);
  px(ctx, bx + 1, y - 7, 16, 1, X.cork);
  for (let i = 0; i < 18; i += 3) px(ctx, bx + i, y - 5, 1, 5, C.woodDark);
  px(ctx, bx, y - 3, 18, 1, C.woodDark);
  for (const [ax, ay, col] of [
    [2, 10, C.red],
    [7, 11, C.green],
    [12, 10, C.red],
    [5, 8, X.carpetLight],
    [10, 8, C.red],
  ] as const) {
    px(ctx, bx + ax, y - ay, 4, 3, col);
    px(ctx, bx + ax, y - ay, 1, 1, X.white);
  }
  // one apple rolled away
  px(ctx, bx + 23, y - 3, 4, 3, C.red);
  px(ctx, bx + 23, y - 3, 1, 1, X.white);
  px(ctx, bx + 25, y - 4, 1, 1, C.greenDark);
  // pumpkins by the kitchen side
  const kx = 548;
  px(ctx, kx, y - 8, 12, 8, C.fire);
  px(ctx, kx + 1, y - 9, 10, 1, C.fire);
  px(ctx, kx, y - 8, 2, 8, C.fireDeep);
  px(ctx, kx + 4, y - 8, 1, 8, C.fireDeep);
  px(ctx, kx + 8, y - 8, 1, 8, C.fireDeep);
  px(ctx, kx + 2, y - 7, 2, 2, C.fireHot);
  px(ctx, kx + 5, y - 11, 2, 3, C.greenDark);
  px(ctx, kx + 13, y - 5, 8, 5, C.fire);
  px(ctx, kx + 13, y - 5, 1, 5, C.fireDeep);
  px(ctx, kx + 17, y - 5, 1, 5, C.fireDeep);
  px(ctx, kx + 16, y - 7, 2, 2, C.greenDark);
}

// light ----------------------------------------------------------------------

interface Light {
  x: number;
  y: number;
  r: number;
  rgb: Rgb;
  /** 0..1 */
  a: number;
}

const WARM: Rgb = [255, 196, 128];
const FIRE: Rgb = [255, 168, 96];
const CANDLE: Rgb = [255, 214, 150];
const GREEN: Rgb = [150, 255, 150];
const CYAN: Rgb = [120, 220, 255];
const MOON: Rgb = [120, 150, 235];

const ambientMaps = new Map<string, HTMLCanvasElement>();

/** Ambient darkness with a dithered vignette; a multiply map (white = no change). */
function ambientMap(key: "day" | "idle" | "night"): HTMLCanvasElement {
  let canvas = ambientMaps.get(key);
  if (canvas) return canvas;
  const made = newCanvas(W, H);
  canvas = made[0];
  const g = made[1];
  // night is blue-violet, never black: figures must stay readable
  const base: Rgb = key === "night" ? [62, 66, 132] : key === "idle" ? [86, 74, 122] : [142, 118, 150];
  const img = g.createImageData(W, H);
  const cy = (TOP_BAND + FLOOR_BOTTOM) / 2 + 20;
  const LEVELS = 12;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = (x - W / 2) / (W / 2);
      const dy = (y - cy) / ((FLOOR_BOTTOM - TOP_BAND) / 2 + 20);
      const d = Math.min(1, Math.sqrt(dx * dx * 0.85 + dy * dy * 0.6));
      const v = 1 - 0.45 * d * d;
      const q = Math.min(LEVELS, Math.floor(v * LEVELS + bayer(x, y))) / LEVELS;
      const i = (y * W + x) * 4;
      img.data[i] = base[0] * q;
      img.data[i + 1] = base[1] * q;
      img.data[i + 2] = base[2] * q;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  ambientMaps.set(key, canvas);
  return canvas;
}

let lightCanvas: HTMLCanvasElement | null = null;
let lightCtx: Ctx | null = null;

function collectLights(hall: Parameters<DrawHall>[1], t: number): Light[] {
  const s = hall.stations;
  const night = nightOf(hall);
  const step = Math.floor(t * 7);
  const flick = (seed: number): number => 0.93 + 0.07 * hash(step * 1.3 + seed);
  const big = (seed: number): number => (hash(step * 0.7 + seed) > 0.5 ? 4 : 0);
  const lights: Light[] = [];
  const dim = (day: number, deep: number): number => lerp(day, deep, night);
  // torches burn down to embers
  const torch = dim(hall.idle ? 0.55 : 1, 0.2);
  TORCH_X.forEach((x, i) => {
    const r = Math.round(dim(hall.idle ? 72 : 100, 28) / 4) * 4;
    lights.push({ x, y: TORCH_Y - 4, r: r + (night < 0.5 ? big(i * 9.7) : 0), rgb: WARM, a: torch * flick(i * 3.1) });
    lights.push({ x, y: 252, r: 60, rgb: WARM, a: dim(hall.idle ? 0.25 : 0.5, 0) * flick(i * 3.1) }); // pool on the floor
  });
  const out = candlesOut(hall);
  const hearth = clamp01(hall.gloom?.hearth ?? 0);
  SCONCE_X.forEach((x, i) => {
    if (!out.has(i)) lights.push({ x, y: SCONCE_Y - 4, r: 40, rgb: CANDLE, a: dim(hall.idle ? 0.5 : 0.8, 0.3) * flick(40 + i * 5) });
  });
  // the hearth: at night the main light, with a long warm reach over the floor
  const forge = s.forge.active > 0;
  const reach = Math.round((night * 56) / 4) * 4;
  lights.push({ x: 352, y: 206, r: Math.round(((forge ? 104 : 88) * (1 - 0.55 * hearth)) / 4) * 4 + reach + big(77), rgb: FIRE, a: (forge ? 1 : 0.9) * flick(55) * (1 - 0.6 * hearth) });
  lights.push({ x: 352, y: 244, r: Math.round((68 * (1 - 0.5 * hearth)) / 4) * 4 + reach, rgb: FIRE, a: dim(0.6, 0.85) * flick(56) * (1 - 0.6 * hearth) }); // pool on the floor
  if (night > 0) {
    const wave = 0.9 + 0.1 * hash(Math.floor(t * 5) * 2.1);
    lights.push({ x: 352, y: 252, r: 208, rgb: FIRE, a: night * 0.5 * wave });
  }
  const brew = s.kitchen.active > 0;
  lights.push({ x: PROPS.cauldron.x, y: PROPS.cauldron.y - 16, r: brew ? 52 : 40, rgb: GREEN, a: (brew ? 0.8 : 0.5) * flick(91) });
  lights.push({ x: PUDDLE.x, y: PUDDLE.y, r: 16, rgb: GREEN, a: 0.45 });
  const tower = s.tower.active > 0;
  const pulse = tower ? 0.8 + 0.2 * Math.sin(t * 5) : 0.9 + 0.1 * Math.sin(t * 1.5);
  lights.push({ x: PROPS.crystal.x, y: PROPS.crystal.y, r: tower ? 60 : 44, rgb: CYAN, a: (tower ? 0.95 : 0.6) * pulse });
  if (tower) lights.push({ x: CIRCLE.x, y: CIRCLE.y, r: 36, rgb: CYAN, a: 0.55 * pulse });
  lights.push({ x: TABLE_LANTERN.x, y: TABLE_LANTERN.y + 6, r: 64, rgb: WARM, a: dim(0.85, 0.5) * flick(3) });
  lights.push({ x: GATE_LANTERN.x, y: GATE_LANTERN.y + 6, r: 56, rgb: WARM, a: dim(0.8, 0.5) * flick(7) });
  if (!out.has(2)) lights.push({ x: 234, y: 212, r: 36, rgb: CANDLE, a: dim(0.7, 0.45) * flick(131) });
  if (!out.has(3)) lights.push({ x: STATIONS.table.x0 + 45, y: 214, r: 32, rgb: CANDLE, a: dim(0.6, 0.4) * flick(151) });
  if (!out.has(4)) lights.push({ x: FLOOR_CANDLE.x + 1, y: FLOOR_CANDLE.y - 4, r: 32, rgb: CANDLE, a: 0.7 * flick(171) });
  // the crest is lit from below so the banner always reads
  lights.push({ x: PROPS.banner.x, y: PROPS.banner.y + 34, r: 60, rgb: CANDLE, a: dim(hall.idle ? 0.5 : 0.85, 0.4) });
  // moonlight through the window and the gate, a hint of the next hall
  lights.push({ x: 554, y: 122, r: night > 0.5 ? 64 : 44, rgb: MOON, a: dim(0.55, 1) });
  lights.push({ x: 614, y: 180, r: night > 0.5 ? 64 : 48, rgb: MOON, a: dim(0.5, 0.9) });
  lights.push({ x: 24, y: 196, r: 36, rgb: FIRE, a: 0.3 });
  for (const l of frameLights) lights.push(l);
  // rule 33: the hall gets darker while a demon has stood for hours
  const gloom = clamp01(hall.gloom?.dim ?? 0);
  return gloom > 0 ? lights.map((l) => ({ ...l, a: l.a * (1 - gloom) })) : lights;
}

/**
 * Moonlight from the tower window: a pale beam through the air and four
 * panes of light on the boards. Painted into the light map.
 */
function paintMoonbeam(lg: Ctx, night: number): void {
  const a = 0.16 + night * 0.34;
  lg.save();
  lg.globalCompositeOperation = "lighter";
  const quad = (x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, alpha: number): void => {
    lg.globalAlpha = alpha;
    lg.fillStyle = `rgb(${MOON[0]},${MOON[1]},${MOON[2]})`;
    lg.beginPath();
    lg.moveTo(x0, y0);
    lg.lineTo(x1, y1);
    lg.lineTo(x2, y2);
    lg.lineTo(x3, y3);
    lg.closePath();
    lg.fill();
  };
  // the beam, from the window down to the floor
  quad(540, 100, 568, 100, 534, 262, 478, 262, a * 0.28);
  // the panes on the floor, with the cross of the mullions between them
  const fx0 = 478;
  const fx1 = 534;
  const fy0 = 262;
  const fy1 = 298;
  const skew = 14;
  const midX = (fx0 + fx1) / 2;
  const midY = fy0 + (fy1 - fy0) * 0.45;
  const at = (x: number, y: number): [number, number] => [x - ((y - fy0) / (fy1 - fy0)) * skew, y];
  const pane = (x0: number, y0: number, x1: number, y1: number): void => {
    const p0 = at(x0, y0);
    const p1 = at(x1, y0);
    const p2 = at(x1, y1);
    const p3 = at(x0, y1);
    quad(p0[0], p0[1], p1[0], p1[1], p2[0], p2[1], p3[0], p3[1], a);
  };
  pane(fx0, fy0, midX - 2, midY - 1);
  pane(midX + 2, fy0, fx1, midY - 1);
  pane(fx0, midY + 2, midX - 2, fy1);
  pane(midX + 2, midY + 2, fx1, fy1);
  lg.restore();
}

function paintLight(ctx: Ctx, hall: Parameters<DrawHall>[1], t: number): void {
  if (!lightCanvas || !lightCtx) {
    const made = newCanvas(W, H);
    lightCanvas = made[0];
    lightCtx = made[1];
  }
  const lights = collectLights(hall, t);
  const lg = lightCtx;
  lg.globalCompositeOperation = "source-over";
  lg.globalAlpha = 1;
  lg.drawImage(ambientMap(hall.idle ? "idle" : "day"), 0, 0);
  const night = nightOf(hall);
  if (night > 0) {
    lg.globalAlpha = night;
    lg.drawImage(ambientMap("night"), 0, 0);
    lg.globalAlpha = 1;
  }
  paintMoonbeam(lg, night);
  lg.globalCompositeOperation = "lighter";
  for (const l of lights) {
    const sprite = lightSprite(l.r, l.rgb);
    lg.globalAlpha = Math.min(1, l.a);
    lg.drawImage(sprite, Math.round(l.x) - sprite.width / 2, Math.round(l.y) - sprite.height / 2);
  }
  const top = TOP_BAND;
  const h = FLOOR_BOTTOM - TOP_BAND;
  ctx.save();
  ctx.globalCompositeOperation = "multiply";
  ctx.drawImage(lightCanvas, 0, top, W, h, 0, top, W, h);
  // a little of the light comes back as glow, so flames bloom
  ctx.beginPath();
  ctx.rect(0, top, W, h);
  ctx.clip();
  ctx.globalCompositeOperation = "lighter";
  for (const l of lights) {
    if (l.rgb === MOON) continue;
    const sprite = lightSprite(Math.max(8, l.r * 0.7), l.rgb, 2);
    ctx.globalAlpha = Math.min(1, l.a * 0.4);
    ctx.drawImage(sprite, Math.round(l.x) - sprite.width / 2, Math.round(l.y) - sprite.height / 2);
  }
  ctx.restore();
}

/** Dust drifting in the light of the torches and the moon. */
function paintDust(ctx: Ctx, t: number, idle: boolean, night = 0): void {
  ctx.save();
  const spots: readonly (readonly [number, number, string])[] = [...TORCH_X.map((x) => [x, TORCH_Y - 4, C.glow] as const), [352, 190, C.fireHot], [554, 150, X.crystalLight], [TABLE_LANTERN.x, 170, C.glow]];
  spots.forEach(([cx, cy, color], si) => {
    for (let k = 0; k < 7; k++) {
      const seed = si * 31 + k * 7.3;
      const life = t * (0.05 + hash(seed) * 0.05) + hash(seed + 1);
      const phase = frac(life);
      const cyc = Math.floor(life);
      const x = cx + (hash(seed + cyc * 3.7) - 0.5) * 80 + Math.sin(t * 0.6 + seed) * 4;
      const y = cy + 40 - phase * 80 + (hash(seed + 2) - 0.5) * 30;
      const tw = 0.5 + 0.5 * Math.sin(t * 2 + seed * 3);
      ctx.globalAlpha = (idle ? 0.25 : 0.45) * (1 - night * 0.6) * Math.sin(phase * Math.PI) * tw;
      px(ctx, x, y, 1, 1, color);
    }
  });
  // motes in the moonbeam: slow, pale, more of them at night
  for (let k = 0; k < 12; k++) {
    const seed = 400 + k * 5.9;
    const life = frac(t * (0.03 + hash(seed) * 0.03) + hash(seed + 1));
    const u = hash(seed + Math.floor(t * (0.03 + hash(seed) * 0.03) + hash(seed + 1)) * 2.3);
    const x = lerp(548, 506, life) + (u - 0.5) * 26 + Math.sin(t * 0.5 + seed) * 2;
    const y = lerp(150, 288, life);
    ctx.globalAlpha = (0.3 + night * 0.5) * Math.sin(life * Math.PI) * (0.6 + 0.4 * Math.sin(t * 1.7 + seed));
    px(ctx, x, y, 1, 1, X.crystalLight);
  }
  ctx.restore();
}

/** Small things that fly and glow in front of the light: moths, embers, fireflies. */
function paintFlyers(ctx: Ctx, t: number, night: number): void {
  ctx.save();
  // moths circle the lanterns
  const lamps = [
    [TABLE_LANTERN.x, TABLE_LANTERN.y + 4, 2],
    [GATE_LANTERN.x + 2, GATE_LANTERN.y + 4, 1],
  ] as const;
  lamps.forEach(([lx, ly, n], li) => {
    for (let k = 0; k < n; k++) {
      const seed = li * 9 + k * 4.3;
      const a = t * (1.6 + hash(seed) * 0.9) + seed * 2;
      const r = 7 + 4 * Math.sin(t * 0.7 + seed);
      const x = lx + Math.cos(a) * r;
      const y = ly + Math.sin(a * 1.3) * r * 0.6;
      ctx.globalAlpha = 0.85;
      px(ctx, x, y, 1, 1, X.moth);
      if (Math.floor(t * 12 + k) % 2 === 0) px(ctx, x - 1, y - 1, 1, 1, X.moth);
      else px(ctx, x + 1, y - 1, 1, 1, X.moth);
    }
  });
  // embers drift out of the hearth into the room
  const embers = 4 + Math.round(night * 5);
  for (let k = 0; k < embers; k++) {
    const life = frac(t * (0.12 + hash(k * 2.9) * 0.08) + hash(k * 5.7));
    const cyc = Math.floor(t * (0.12 + hash(k * 2.9) * 0.08) + hash(k * 5.7));
    const dir = hash(k * 3.3 + cyc * 1.9) - 0.5;
    const x = 352 + dir * 30 + dir * life * 90 + Math.sin(life * 9 + k) * 3;
    const y = 206 - life * (60 + hash(k * 7.1 + cyc) * 50);
    ctx.globalAlpha = Math.sin(Math.min(1, life * 1.4) * Math.PI) * 0.9;
    px(ctx, x, y, 1, 1, life < 0.35 ? C.fireHot : life < 0.7 ? C.fire : X.emberGlow);
  }
  // fireflies wander in through the gate at night
  if (night > 0.25) {
    const amount = clamp01((night - 0.25) / 0.35);
    for (let k = 0; k < 6; k++) {
      const seed = k * 6.7 + 1;
      const x = 606 - k * 16 + Math.sin(t * 0.31 + seed) * 14 + Math.sin(t * 0.9 + seed * 2) * 3;
      const y = 196 + k * 9 + Math.sin(t * 0.47 + seed * 3) * 12;
      const blink = 0.5 + 0.5 * Math.sin(t * 1.9 + seed * 5);
      if (blink < 0.35) continue;
      ctx.globalAlpha = amount * blink;
      px(ctx, x, y, 1, 1, X.firefly);
      ctx.globalAlpha = amount * blink * 0.35;
      px(ctx, x - 1, y, 3, 1, X.firefly);
      px(ctx, x, y - 1, 1, 3, X.firefly);
    }
  }
  ctx.restore();
}

/** The candle stub at the front edge: flame and running wax. */
function paintFloorCandle(ctx: Ctx, t: number, out: ReadonlySet<number>): void {
  const c = FLOOR_CANDLE;
  if (!out.has(4)) flames(ctx, c.x, c.y - 1, 2, 4, t, 171);
}

/** Rule 42: the glory banner of a streak of green CI runs. The number and the label are text (hud/overlays.ts). */
function paintStreakBanner(ctx: Ctx, hall: Parameters<DrawHall>[1], t: number): void {
  const s = hall.streak;
  if (!s) return;
  const b = STREAK_BANNER;
  const rise = clamp01(s.age / 0.8);
  const fadeOut = clamp01((STREAK_SECONDS - s.age) / 1.2);
  const len = Math.round(b.h * rise * rise * (3 - 2 * rise));
  if (len < 3) return;
  const sway = Math.round(Math.sin(t * 1.6) * 1);
  const x0 = b.x - b.w / 2 + sway;
  ctx.save();
  ctx.globalAlpha = fadeOut;
  px(ctx, b.x - b.w / 2 - 3, b.y, b.w + 6, 2, "#6a4a22"); // the rod
  px(ctx, x0, b.y + 2, b.w, len, "#a82838");
  px(ctx, x0, b.y + 2, 2, len, "#6a1424");
  px(ctx, x0 + b.w - 2, b.y + 2, 2, len, "#6a1424");
  px(ctx, x0 + 3, b.y + 4, b.w - 6, 1, "#f0c040");
  if (len > 20) px(ctx, x0 + 3, b.y + len - 6, b.w - 6, 1, "#f0c040");
  // the swallow-tail end
  for (let k = 0; k < 6; k++) px(ctx, x0 + (k < 3 ? k : b.w - 1 - (k - 3)), b.y + 2 + len - 1 - (k % 3), 1, 1, "#6a1424");
  px(ctx, b.x - 1 + sway, b.y + 2 + len - 7, 3, 3, "#1a0a10");
  // a gold glint runs down it
  const g = frac(t * 0.6) * len;
  px(ctx, x0 + 3, b.y + 2 + g, b.w - 6, 1, "#ffe9a0");
  ctx.restore();
  glow(ctx, b.x, b.y + 30, 40, "#f0c040", 0.12 * rise * fadeOut);
}

/** Rule 33: a warm band of light sweeps across the hall when a long-standing demon is slain. */
function paintRelight(ctx: Ctx, p: number): void {
  const centre = -60 + (W + 120) * clamp01(p);
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (let k = -3; k <= 3; k++) {
    ctx.globalAlpha = 0.16 * (1 - Math.abs(k) / 4) * Math.sin(Math.PI * clamp01(p));
    ctx.fillStyle = "#ffd48a";
    ctx.fillRect(Math.round(centre + k * 14), TOP_BAND, 14, H - TOP_BAND);
  }
  ctx.restore();
}

export const drawHallFront: DrawHall = (ctx, hall, t) => {
  const s = hall.stations;
  const night = nightOf(hall);
  if (s.forge.active > 0) paintSparks(ctx, t);
  paintSteam(ctx, t, s.kitchen.active > 0);
  paintForeground(ctx);
  paintFloorCandle(ctx, t, candlesOut(hall));
  paintLight(ctx, hall, t);
  if (hall.relight !== undefined) paintRelight(ctx, hall.relight);
  paintStreakBanner(ctx, hall, t);
  paintDust(ctx, t, hall.idle, night);
  paintFlyers(ctx, t, night);
  if (frameShine.length > 0) {
    ctx.save();
    for (const q of frameShine) {
      ctx.globalAlpha = clamp01(q.alpha);
      px(ctx, q.x, q.y, q.w, q.h, q.color);
    }
    ctx.restore();
  }
  // trophies hang high where no torch reaches; they keep a glint of their own
  paintTrophies(ctx, hall.trophies);
};
