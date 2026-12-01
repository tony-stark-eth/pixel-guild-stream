/**
 * Turns sprite data into small canvases and keeps them. One canvas per
 * (look, pose, frame, item, facing); the outline is added here so the data
 * only has to describe the coloured surfaces.
 */
import { FIGURE } from "../layout.ts";
import type { FigureLook, ItemId, Pose } from "../view.ts";
import { C } from "./palette.ts";
import { BLEED, buildSprite, lookSlots, mirror, resolveColor, variantOf } from "./sprites.ts";
import type { Glow, Px, Slots } from "./sprites.ts";

export interface Baked {
  /** (FIGURE.w + 2·BLEED) × (FIGURE.h + 2·BLEED); the frame starts at (BLEED, BLEED). */
  canvas: HTMLCanvasElement;
  /** Frame coordinates, already mirrored for the facing; colours resolved. */
  glows: Glow[];
  lift: number;
  shadow: number;
}

const cache = new Map<string, Baked>();

function hexToRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function fill(ctx: CanvasRenderingContext2D, list: readonly Px[], slots: Slots): void {
  for (const [x, y, w, h, key] of list) {
    ctx.fillStyle = resolveColor(key, slots);
    ctx.fillRect(x + BLEED, y + BLEED, w, h);
  }
}

/** Every transparent pixel next to a filled one becomes ink. */
export function outline(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const image = ctx.getImageData(0, 0, w, h);
  const data = image.data;
  const solid = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) solid[i] = (data[i * 4 + 3] as number) > 0 ? 1 : 0;
  const [r, g, b] = hexToRgb(C.ink);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (solid[i] === 1) continue;
      const near =
        (x > 0 && solid[i - 1] === 1) || (x < w - 1 && solid[i + 1] === 1) || (y > 0 && solid[i - w] === 1) || (y < h - 1 && solid[i + w] === 1);
      if (!near) continue;
      data[i * 4] = r;
      data[i * 4 + 1] = g;
      data[i * 4 + 2] = b;
      data[i * 4 + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
}

export function bake(look: FigureLook, pose: Pose, frame: number, item: ItemId | null, facing: -1 | 1): Baked {
  const key = `${look.model}|${look.kind}|${variantOf(look)}|${pose}|${frame}|${item ?? "-"}|${facing}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const sprite = buildSprite(look, pose, frame, item);
  const slots = lookSlots(look);
  const w = FIGURE.w + 2 * BLEED;
  const h = FIGURE.h + 2 * BLEED;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("no 2d context");
  const turnRound = (list: readonly Px[]): readonly Px[] => (facing === 1 ? list : mirror(list));

  for (const layer of sprite.layers) if (layer.kind !== "fx") fill(ctx, turnRound(layer.px), slots);
  outline(ctx, w, h);
  for (const layer of sprite.layers) if (layer.kind === "fx") fill(ctx, turnRound(layer.px), slots);

  const baked: Baked = {
    canvas,
    glows: sprite.glows.map((g) => ({ ...g, x: facing === 1 ? g.x : FIGURE.w - 1 - g.x, color: resolveColor(g.color, slots) })),
    lift: sprite.lift,
    shadow: sprite.shadow,
  };
  cache.set(key, baked);
  return baked;
}
