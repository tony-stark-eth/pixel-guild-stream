/**
 * Painter for the house residents (rule 22): cat, broom spirit, owl.
 *
 * The data lives in critter-sprites.ts. A sprite is baked once per (kind,
 * pose, frame, facing) with the same ink outline as the figures. Called by
 * the compositor in the y sort of the figures, so it runs before
 * drawHallFront: the light pass falls on the critters too. What must shine in
 * the dark (the spirit's glow, eyes at night) is handed to the hall painter
 * through addFrameLight / addFrameShine and drawn there, after the light.
 */
import type { CritterKind, CritterPose, CritterView, DrawCritter } from "../view.ts";
import { addFrameLight, addFrameShine } from "../hall/hall.ts";
import { X } from "../hall/colors.ts";
import { outline } from "./bake.ts";
import { CRITTER_FRAME, buildCritter, critterFrameCount } from "./critter-sprites.ts";
import type { CritterPx } from "./critter-sprites.ts";

const PAD = 2;

interface BakedCritter {
  canvas: HTMLCanvasElement;
  lift: number;
  shadow: number;
  /** Frame coordinates, already mirrored. */
  shine: CritterPx[];
}

const cache = new Map<string, BakedCritter>();

function mirror(list: readonly CritterPx[]): CritterPx[] {
  return list.map(([x, y, w, h, c]) => [CRITTER_FRAME.w - x - w, y, w, h, c] as CritterPx);
}

function bake(kind: CritterKind, pose: CritterPose, frame: number, facing: -1 | 1): BakedCritter {
  const key = `${kind}|${pose}|${frame}|${facing}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const sprite = buildCritter(kind, pose, frame);
  const w = CRITTER_FRAME.w + PAD * 2;
  const h = CRITTER_FRAME.h + PAD * 2;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d", { willReadFrequently: true });
  if (!g) throw new Error("no 2d context");
  const turn = (list: readonly CritterPx[]): readonly CritterPx[] => (facing === 1 ? list : mirror(list));
  const fill = (list: readonly CritterPx[]): void => {
    for (const [x, y, pw, ph, color] of list) {
      g.fillStyle = color;
      g.fillRect(x + PAD, y + PAD, pw, ph);
    }
  };
  fill(turn(sprite.body));
  outline(g, w, h);
  fill(turn(sprite.fx));
  const baked: BakedCritter = { canvas, lift: sprite.lift, shadow: sprite.shadow, shine: [...turn(sprite.shine)] };
  cache.set(key, baked);
  return baked;
}

/** Which animation frame a phase of 0..1 means. */
export function critterFrameAt(c: Pick<CritterView, "kind" | "pose" | "phase">): number {
  const n = critterFrameCount(c.kind, c.pose);
  const phase = Number.isFinite(c.phase) ? c.phase - Math.floor(c.phase) : 0;
  return Math.min(n - 1, Math.floor(phase * n));
}

function shadow(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  if (s <= 0) return;
  ctx.fillStyle = "rgba(0, 0, 0, 0.28)";
  ctx.fillRect(x - s + 2, y - 1, s * 2 - 4, 1);
  ctx.fillRect(x - s, y, s * 2, 1);
  ctx.fillRect(x - s + 2, y + 1, s * 2 - 4, 1);
}

/** Little z's rising from the sleeping cat. */
function snore(ctx: CanvasRenderingContext2D, x: number, y: number, phase: number, facing: -1 | 1, alpha: number): void {
  for (let k = 0; k < 2; k++) {
    const life = (phase + k * 0.5) % 1;
    if (life > 0.85) continue;
    const zx = x + facing * (5 + Math.round(life * 7)) - 1;
    const zy = y - 10 - Math.round(life * 13);
    const big = life > 0.4;
    ctx.globalAlpha = alpha * (life < 0.6 ? 0.9 : 0.9 * (1 - (life - 0.6) / 0.25));
    ctx.fillStyle = X.white;
    const w = big ? 4 : 3;
    ctx.fillRect(zx, zy, w, 1);
    ctx.fillRect(zx + w - 2, zy + 1, 1, 1);
    if (big) ctx.fillRect(zx + 1, zy + 2, 1, 1);
    ctx.fillRect(zx, zy + (big ? 3 : 2), w, 1);
  }
}

export const drawCritter: DrawCritter = (ctx, critter) => {
  const alpha = Math.max(0, Math.min(1, critter.alpha));
  if (alpha === 0) return;
  const frame = critterFrameAt(critter);
  const baked = bake(critter.kind, critter.pose, frame, critter.facing);
  const x = Math.round(critter.x);
  const y = Math.round(critter.y);
  const phase = Number.isFinite(critter.phase) ? critter.phase - Math.floor(critter.phase) : 0;

  ctx.save();
  const base = ctx.globalAlpha * alpha;
  ctx.globalAlpha = base;
  shadow(ctx, x, y, baked.shadow);

  // the spirit floats: a slow bob on top of its frames, and it is a little see-through
  const float = critter.kind === "wisp" ? Math.round(Math.sin(phase * Math.PI * 2) * 1) : 0;
  const left = x - CRITTER_FRAME.ax;
  const top = y - CRITTER_FRAME.ay - baked.lift + float;
  if (critter.kind === "wisp") ctx.globalAlpha = base * 0.88;
  ctx.drawImage(baked.canvas, left - PAD, top - PAD);
  ctx.globalAlpha = base;

  if (critter.kind === "cat" && critter.pose === "sleep") snore(ctx, x, y, phase, critter.facing, base);

  if (critter.kind === "wisp") {
    // its own light, so it reads in the dim hall, and a few motes that stay bright
    addFrameLight(x, y - 12, 28, [150, 240, 225], 0.75 * alpha);
    for (let k = 0; k < 3; k++) {
      const life = (phase + k / 3) % 1;
      const mx = x - critter.facing * (6 + k * 3) + Math.round(Math.sin(life * 6.28 + k) * 2);
      const my = y - 6 - Math.round(life * 14);
      addFrameShine(mx, my, 1, 1, X.wispLight, alpha * 0.8 * (1 - life));
    }
  }
  for (const [sx, sy, sw, sh, color] of baked.shine) addFrameShine(left + sx, top + sy, sw, sh, color, alpha);
  ctx.restore();
};
