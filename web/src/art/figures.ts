/**
 * Draws one figure of the guild: ground shadow, body, hat, item. Name tags
 * and bubbles are the overlay painter's job.
 *
 * Pure: the picture depends only on the ActorView.
 */
import { FIGURE } from "../layout.ts";
import type { ActorView, Ctx, DrawFigure } from "../view.ts";
import { bake } from "./bake.ts";
import { BLEED, frameCount } from "./sprites.ts";

/** A filled disc with hard pixel edges. */
function disc(ctx: Ctx, cx: number, cy: number, r: number): void {
  for (let dy = -r; dy <= r; dy++) {
    const half = Math.floor(Math.sqrt(r * r - dy * dy) + 0.35);
    ctx.fillRect(cx - half, cy + dy, half * 2 + 1, 1);
  }
}

/** Which animation frame a phase of 0..1 means. */
export function frameAt(actor: Pick<ActorView, "pose" | "item" | "phase">): number {
  const n = frameCount(actor.pose, actor.item);
  const phase = Number.isFinite(actor.phase) ? actor.phase - Math.floor(actor.phase) : 0;
  return Math.min(n - 1, Math.floor(phase * n));
}

export const drawFigure: DrawFigure = (ctx, actor) => {
  const alpha = Math.max(0, Math.min(1, actor.alpha));
  if (alpha === 0) return;
  const baked = bake(actor.look, actor.pose, frameAt(actor), actor.item, actor.facing);
  const x = Math.round(actor.x);
  const y = Math.round(actor.y);

  ctx.save();
  const base = ctx.globalAlpha * alpha;
  ctx.globalAlpha = base;

  // ground shadow: a flat ellipse, smaller while the figure is in the air
  const s = baked.shadow;
  ctx.fillStyle = "rgba(0, 0, 0, 0.3)";
  ctx.fillRect(x - s + 2, y - 2, s * 2 - 4, 1);
  ctx.fillRect(x - s, y - 1, s * 2, 2);
  ctx.fillRect(x - s + 2, y + 1, s * 2 - 4, 1);

  const left = x - FIGURE.ax;
  const top = y - FIGURE.ay - baked.lift;
  ctx.drawImage(baked.canvas, left - BLEED, top - BLEED);

  if (baked.glows.length > 0) {
    ctx.globalCompositeOperation = "lighter";
    for (const glow of baked.glows) {
      ctx.globalAlpha = base * glow.alpha;
      ctx.fillStyle = glow.color;
      disc(ctx, left + glow.x, top + glow.y, glow.r);
    }
  }
  ctx.restore();
};
