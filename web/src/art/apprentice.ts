/**
 * Rule 41: a viewer apprentice, a small figure (about 60 % of an agent) in a hat and robe of the
 * viewer's colour. Drawn from the ApprenticeView alone: a place, a colour, a few seconds of
 * animation. It breathes; with `!attack` it strikes with a small sword, with `!bet` it throws a
 * coin at the scale. Pure: the same view gives the same picture.
 */
import { glow } from "../hall/hall.ts";
import { GESTURE_SECONDS } from "../view.ts";
import type { ApprenticeView, Ctx } from "../view.ts";

const rgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const shade = (hex: string, k: number): string => {
  const [r, g, b] = rgb(hex);
  const f = (v: number): number => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
};

const SKIN = "#e8b890";
const INK = "#1a1420";

export function drawApprentice(ctx: Ctx, a: ApprenticeView, t: number): void {
  const grow = Math.min(1, a.age / 0.4); // steps in with a puff
  const x = Math.round(a.x);
  const y = Math.round(a.y);
  const bob = Math.floor(a.phase * 2) % 2 === 0 ? 0 : -1;
  const g = a.gesture;
  const f = a.facing;
  const body = a.color;
  const dark = shade(body, 0.62);
  const light = shade(body, 1.25);
  ctx.save();
  ctx.globalAlpha = grow;
  // shadow
  ctx.fillStyle = "rgba(0,0,0,0.3)";
  ctx.fillRect(x - 4, y - 1, 9, 2);
  const top = y - 15 + bob;
  const r = (dx: number, dy: number, w: number, h: number, c: string): void => {
    ctx.fillStyle = c;
    ctx.fillRect(x + (f === 1 ? dx : -dx - w + 1), top + dy, w, h);
  };
  // robe (a small bell shape), belt, feet
  r(-3, 8, 7, 5, body);
  r(-4, 11, 9, 2, body);
  r(-3, 8, 1, 5, dark);
  r(2, 8, 1, 5, dark);
  r(-3, 10, 7, 1, dark);
  r(-2, 13, 2, 1, INK);
  r(1, 13, 2, 1, INK);
  // head and face
  r(-2, 4, 5, 4, SKIN);
  r(-1, 6, 1, 1, INK);
  r(1, 6, 1, 1, INK);
  // pointed hat
  r(-3, 3, 7, 2, body);
  r(-2, 1, 5, 2, body);
  r(-1, -1, 3, 2, body);
  r(0, -3, 1, 2, dark);
  r(-3, 3, 7, 1, light);
  // arm and what it holds
  if (g?.kind === "sword") {
    const p = Math.min(1, g.age / GESTURE_SECONDS.sword);
    const swing = p < 0.5 ? p / 0.5 : 1 - (p - 0.5) / 0.5; // up, then down
    const hy = 9 - Math.round(swing * 6);
    r(3, hy, 2, 2, SKIN);
    // blade: a short bright line that rises and slashes down
    ctx.fillStyle = "#e8eef8";
    for (let k = 0; k < 6; k++) {
      const bx = x + f * (4 + Math.round(k * (0.4 + swing * 0.6)));
      ctx.fillRect(bx, top + hy - 1 - Math.round(k * (1 - swing * 1.4)), 1, 1);
    }
    if (p > 0.45 && p < 0.8) glow(ctx, x + f * 9, top + 9, 8, "#ffe8a0", 0.35);
  } else if (g?.kind === "coin") {
    const p = Math.min(1, g.age / GESTURE_SECONDS.coin);
    r(3, p < 0.3 ? 6 : 9, 2, 2, SKIN); // the hand goes up for the throw
    if (p > 0.15) {
      // the coin flies in an arc to the scale and glints
      const q = (p - 0.15) / 0.85;
      const cx = x + (g.toX - x) * q;
      const cy = top + 6 + (g.toY - (top + 6)) * q - Math.sin(q * Math.PI) * 18;
      ctx.fillStyle = "#f0c040";
      ctx.fillRect(Math.round(cx), Math.round(cy), 2, 2);
      ctx.fillStyle = "#fff2b0";
      ctx.fillRect(Math.round(cx), Math.round(cy), 1, 1);
      if (Math.floor(t * 12 + a.slot) % 2 === 0) glow(ctx, cx, cy, 6, "#ffe08a", 0.25);
    }
  } else {
    r(3, 9, 2, 2, SKIN);
  }
  ctx.restore();
  if (a.age < 0.5) {
    // a puff of colour where it stepped in
    const k = a.age / 0.5;
    ctx.save();
    ctx.globalAlpha = 1 - k;
    ctx.fillStyle = shade(body, 1.4);
    for (let i = 0; i < 6; i++) ctx.fillRect(Math.round(x + (i - 2.5) * 3 * (0.5 + k)), Math.round(y - 4 - k * 9 - (i % 2) * 3), 2, 2);
    ctx.restore();
  }
}
