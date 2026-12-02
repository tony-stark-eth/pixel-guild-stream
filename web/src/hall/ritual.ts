/**
 * Rule 37: the CI ritual, painted on the world layer, on the hearth rug at the
 * centre of the hall. `drawRitualBack` runs before the figures (glow and the
 * far half of the ring), `drawRitualFront` after them (the near half of the ring,
 * so that no figure covers it, plus scale, sand-glass, light pillar, cracks).
 * Pure: the same view and time give the same pixels.
 */
import { glow, hash, px } from "./hall.ts";
import { CANCEL_SECONDS, LOSE_SECONDS, WIN_SECONDS } from "../view.ts";
import type { Ctx, RitualView } from "../view.ts";

const RX = 46;
const RY = 15;
const GOLD = "#ffd86a";
const GOLD_DIM = "#8a6f3a";
const CHALK = "#c9c2a4";
const GREEN = "#5fd068";
const RED = "#e0524a";
const WOOD = "#6b4a2b";
const BRASS = "#c49a4a";
const GLASS = "#9fd8e8";
/** The sand runs out after this many seconds (a typical CI run). */
const SAND_SECONDS = 240;

const DIGITS: Record<string, readonly string[]> = {
  "0": ["111", "101", "101", "101", "111"],
  "1": ["010", "110", "010", "010", "111"],
  "2": ["111", "001", "111", "100", "111"],
  "3": ["111", "001", "111", "001", "111"],
  "4": ["101", "101", "111", "001", "001"],
  "5": ["111", "100", "111", "001", "111"],
  "6": ["111", "100", "111", "101", "111"],
  "7": ["111", "001", "010", "010", "010"],
  "8": ["111", "101", "111", "101", "111"],
  "9": ["111", "101", "111", "001", "111"],
};

function digits(ctx: Ctx, x: number, y: number, n: number, color: string): void {
  const s = String(Math.min(99, Math.max(0, n)));
  for (let i = 0; i < s.length; i++) {
    const g = DIGITS[s[i] as string] as readonly string[];
    for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) if (g[r]![c] === "1") px(ctx, x + i * 4 + c, y + r, 1, 1, color);
  }
}

/** A straight pixel line, `w` pixels thick. */
function line(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, color: string, w = 1): void {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let i = 0; i <= n; i++) px(ctx, x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, w, w, color);
}

/** Position of rune `i` of `n` on the ellipse: the first half runs over the far side, the second over the near side. */
function runeAt(r: RitualView, i: number, n: number): { x: number; y: number; far: boolean } {
  const a = Math.PI + (i / n) * Math.PI * 2;
  const y = r.y + Math.sin(a) * (RY - 3);
  return { x: r.x + Math.cos(a) * (RX - 5), y, far: y < r.y };
}

/** 0..1, how visible the whole circle is (it fades on a win, a cancel and in the cracks of a loss). */
function visibility(r: RitualView): number {
  if (r.state === "win") return Math.max(0, 1 - Math.max(0, r.age - 0.8) / (WIN_SECONDS - 0.8));
  if (r.state === "lose") return r.age < 0.9 ? 1 : Math.max(0, 1 - (r.age - 0.9) / (LOSE_SECONDS - 0.9));
  if (r.state === "cancel") return Math.max(0, 1 - r.age / CANCEL_SECONDS);
  return Math.min(1, r.age / 0.8);
}

function runeGlyph(ctx: Ctx, x: number, y: number, k: number, color: string): void {
  // three small distinct strokes, so that the runes differ from each other
  const v = Math.floor(hash(k * 7.3) * 3);
  px(ctx, x, y - 3, 2, 6, color);
  if (v === 0) px(ctx, x + 2, y - 3, 2, 2, color);
  else if (v === 1) px(ctx, x - 2, y - 1, 6, 2, color);
  else px(ctx, x + 2, y + 1, 2, 2, color);
}

/** One half of the ring: `far` (the side behind the figures) or the near side. */
function ringHalf(ctx: Ctx, r: RitualView, t: number, far: boolean): void {
  const steps = 120;
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const y = Math.sin(a) * RY;
    if (y < 0 !== far) continue;
    const spark = r.state === "run" && Math.floor((t * 8) % steps) === i;
    const color = r.state === "lose" ? "#ff8a5a" : spark ? "#ffffff" : r.done > 0 ? GOLD : CHALK;
    px(ctx, r.x + Math.cos(a) * RX, r.y + y, 2, 2, color);
    if (i % 2 === 0) px(ctx, r.x + Math.cos(a) * (RX - 9), r.y + Math.sin(a) * (RY - 4.5), 1, 1, GOLD_DIM);
  }
  const n = r.total > 0 ? Math.min(r.total, 12) : 6;
  for (let i = 0; i < n; i++) {
    const p = runeAt(r, i, n);
    if (p.far !== far) continue;
    const done = r.total > 0 && i < Math.round((r.done / r.total) * n);
    if (done) {
      glow(ctx, p.x, p.y, 12, GOLD, 0.6);
      runeGlyph(ctx, p.x, p.y, i, GOLD);
    } else {
      const pulse = r.total === 0 && Math.floor(t * 2) % n === i;
      runeGlyph(ctx, p.x, p.y, i, pulse ? GOLD : GOLD_DIM);
    }
  }
}

/** Before the figures: glow and the far half of the ring. */
export function drawRitualBack(ctx: Ctx, r: RitualView, t: number): void {
  const vis = visibility(r);
  if (vis <= 0) return;
  const lit = r.state === "run" ? 0.55 + 0.25 * Math.sin(t * 3) : 1;
  ctx.save();
  ctx.globalAlpha = vis;
  glow(ctx, r.x, r.y, 70, r.state === "lose" ? RED : GOLD, 0.35 * lit * vis);
  ringHalf(ctx, r, t, true);
  ctx.restore();
}

/** The scale: green pan left, red pan right, the heavier side sinks. About 1.5 times the first size. */
function drawScale(ctx: Ctx, x: number, y: number, green: number, red: number): void {
  const total = green + red;
  const lean = total === 0 ? 0 : (green - red) / total; // -1 red heavier .. 1 green heavier
  const tilt = Math.round(lean * 6);
  px(ctx, x - 1, y - 34, 4, 36, WOOD); // post
  px(ctx, x - 8, y + 2, 18, 3, WOOD); // foot
  px(ctx, x - 2, y - 37, 6, 5, BRASS); // top knob
  const lx = x - 26;
  const rx = x + 27;
  const ly = y - 31 - tilt;
  const ry = y - 31 + tilt;
  line(ctx, lx, ly, rx, ry, BRASS, 2); // beam
  for (const [px0, py0, color, count] of [[lx, ly, GREEN, green], [rx, ry, RED, red]] as const) {
    line(ctx, px0, py0, px0 - 6, py0 + 12, "#8d7a55");
    line(ctx, px0, py0, px0 + 6, py0 + 12, "#8d7a55");
    px(ctx, px0 - 8, py0 + 12, 17, 2, BRASS); // pan
    const coins = Math.min(5, count);
    for (let c = 0; c < coins; c++) {
      px(ctx, px0 - 4, py0 + 9 - c * 3, 9, 3, color);
      px(ctx, px0 - 4, py0 + 9 - c * 3, 9, 1, "#ffffff55");
    }
    if (count > 0) digits(ctx, px0 - (count > 9 ? 3 : 1), py0 + 17, count, color);
  }
}

function drawGlass(ctx: Ctx, x: number, y: number, elapsed: number): void {
  const left = Math.max(0, 1 - elapsed / SAND_SECONDS);
  px(ctx, x - 5, y - 11, 11, 2, WOOD);
  px(ctx, x - 5, y + 10, 11, 2, WOOD);
  for (let i = 0; i < 9; i++) {
    const half = Math.max(1, 5 - Math.abs(4 - i));
    px(ctx, x - half, y - 9 + i, 1, 1, GLASS);
    px(ctx, x + half, y - 9 + i, 1, 1, GLASS);
    px(ctx, x - half, y + 1 + i, 1, 1, GLASS);
    px(ctx, x + half, y + 1 + i, 1, 1, GLASS);
  }
  const top = Math.round(left * 7);
  for (let i = 0; i < top; i++) px(ctx, x - 3, y - 3 - i, 7, 1, "#e8c870");
  for (let i = 0; i < 7 - top; i++) px(ctx, x - 3, y + 9 - i, 7, 1, "#e8c870");
  if (left > 0) px(ctx, x, y - 1, 1, 8, "#e8c870"); // the thin stream
}

/**
 * After the figures and the hall's lighting: the near half of the ring (nothing covers it), the lit
 * parts again additively so that they shine, scale, sand-glass, queue marks, then the result.
 */
export function drawRitualFront(ctx: Ctx, r: RitualView, t: number): void {
  const vis = visibility(r);
  if (vis > 0) {
    ctx.save();
    ctx.globalAlpha = vis;
    ringHalf(ctx, r, t, false);
    ctx.restore();
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 0.6 * vis;
    for (let i = 0; i < 150; i++) {
      const a = (i / 150) * Math.PI * 2;
      px(ctx, r.x + Math.cos(a) * RX, r.y + Math.sin(a) * RY, 2, 2, r.state === "lose" ? "#a03020" : "#9a7a28");
    }
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = vis;
    // a soft dark pool under each prop, so that it reads against whatever stands behind it
    ctx.save();
    ctx.globalAlpha = vis * 0.4;
    ctx.fillStyle = "#0a0610";
    for (const [px0, py0, rx, ry] of [[r.x - 100, r.y + 34, 30, 8], [r.x + 70, r.y + 29, 9, 4]] as const) {
      for (let dy = -ry; dy <= ry; dy++) {
        const half = Math.round(rx * Math.sqrt(1 - (dy / ry) ** 2));
        ctx.fillRect(Math.round(px0 - half), Math.round(py0 + dy), half * 2, 1);
      }
    }
    ctx.restore();
    // the props stand in the front strip of the floor, below the places where the guild masters stand
    drawScale(ctx, r.x - 100, r.y + 33, r.green, r.red);
    drawGlass(ctx, r.x + 70, r.y + 20, r.elapsed);
    // other runs waiting
    for (let i = 0; i < Math.min(5, r.queued); i++) {
      const mx = r.x - 12 + i * 6;
      px(ctx, mx, r.y + RY + 6, 2, 4, GOLD);
      px(ctx, mx - 1, r.y + RY + 7, 4, 2, GOLD);
    }
    ctx.restore();
  }
  if (r.state === "win") {
    // a pillar of light: rises fast, holds, thins out
    const up = Math.min(1, r.age / 0.35);
    const fade = r.age < 1.2 ? 1 : Math.max(0, 1 - (r.age - 1.2) / (WIN_SECONDS - 1.2));
    const top = r.y - 170 * up;
    const half = 10 * (1 - 0.35 * Math.min(1, r.age / WIN_SECONDS));
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let y = Math.round(top); y < r.y; y += 2) {
      const k = (y - top) / (r.y - top);
      const a = fade * (0.16 + 0.34 * k);
      const w = Math.round(half * (0.5 + 0.5 * k));
      ctx.globalAlpha = a;
      px(ctx, r.x - w, y, w * 2 + 1, 2, "#fff2b0");
      ctx.globalAlpha = a * 0.7;
      px(ctx, r.x - Math.round(w / 3), y, Math.round(w / 3) * 2 + 1, 2, "#ffffff");
    }
    ctx.restore();
    glow(ctx, r.x, r.y - 8, 90, GOLD, 0.5 * fade);
    for (let i = 0; i < 18; i++) {
      const phase = (t * 0.7 + hash(i * 3.1)) % 1;
      const sx = r.x + (hash(i * 5.7) - 0.5) * 34;
      px(ctx, sx, r.y - phase * 110, 1, 2, i % 3 === 0 ? "#ffffff" : GOLD);
    }
    return;
  }
  if (r.state === "lose") {
    const grow = Math.min(1, r.age / 0.8);
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * Math.PI * 2 + hash(i) * 0.6;
      const len = (12 + hash(i * 2.3) * 36) * grow;
      let cx = r.x;
      let cy = r.y;
      for (let s = 0; s < len; s++) {
        const wob = (hash(i * 11 + s) - 0.5) * 0.9;
        cx += Math.cos(a + wob);
        cy += Math.sin(a + wob) * 0.4;
        px(ctx, cx, cy, 1, 1, s < 3 ? "#ffd0a0" : "#ff5a3a");
      }
    }
    // the break: a red flash while the demon bursts out
    const burst = r.age > 0.8 ? Math.max(0, 1 - (r.age - 0.8) / 0.5) : 0;
    glow(ctx, r.x, r.y - 8, 80, "#ff4a2a", 0.4 * grow + 0.5 * burst);
    return;
  }
  if (r.state === "cancel") {
    // the circle goes out like a candle: a few grey wisps rise
    for (let i = 0; i < 8; i++) {
      const phase = (r.age / CANCEL_SECONDS + hash(i * 2.9)) % 1;
      px(ctx, r.x + (hash(i * 4.1) - 0.5) * RX * 1.6, r.y - phase * 26, 1, 2, "#b0aca0");
    }
  }
}
