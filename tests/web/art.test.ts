/** Data checks for the figure kit. No DOM: only the sprite data is looked at. */
import { describe, expect, it } from "vitest";
import { AgentKind, ModelFamily } from "../../src/events.ts";
import { FIGURE } from "../../web/src/layout.ts";
import { BLEED, CYCLE_SECONDS, ITEMS, POSES, buildSprite, frameCount, lookSlots, mirror, resolveColor } from "../../web/src/art/sprites.ts";
import type { Px } from "../../web/src/art/sprites.ts";
import { ITEM_FOR_TOOL } from "../../web/src/view.ts";
import type { FigureLook, ItemId } from "../../web/src/view.ts";

const looks: FigureLook[] = [];
for (const kind of AgentKind.options) {
  for (const model of ModelFamily.options) {
    for (let variant = 0; variant < 8; variant++) looks.push({ kind, model, variant });
  }
}
const items: (ItemId | null)[] = [null, ...ITEMS];

/** One look per kind and variant is enough for geometry; colours are checked on all. */
const shapes = looks.filter((l) => l.model === "sonnet");

function each(run: (look: FigureLook, pose: (typeof POSES)[number], item: ItemId | null, frame: number) => void, set = shapes): void {
  for (const look of set) {
    for (const pose of POSES) {
      for (const item of items) {
        for (let frame = 0; frame < frameCount(pose, item); frame++) run(look, pose, item, frame);
      }
    }
  }
}

describe("figure kit data", () => {
  it("covers every pose and every item the stage can ask for", () => {
    expect([...POSES].sort()).toEqual(["carry", "cheer", "meditate", "sit", "sleep", "stand", "think", "walk", "work"]);
    expect(new Set(Object.values(ITEM_FOR_TOOL))).toEqual(new Set(ITEMS));
    for (const pose of POSES) {
      expect(CYCLE_SECONDS[pose]).toBeGreaterThan(0);
      for (const item of items) {
        const n = frameCount(pose, item);
        expect(n, `${pose}/${item}`).toBeGreaterThanOrEqual(2);
        expect(n, `${pose}/${item}`).toBeLessThanOrEqual(8);
      }
    }
    expect(frameCount("walk", null)).toBe(4);
  });

  it("builds a non-empty sprite for every look, pose, item and frame", () => {
    let count = 0;
    each((look, pose, item, frame) => {
      const sprite = buildSprite(look, pose, frame, item);
      const body = sprite.layers.filter((l) => l.kind === "body").flatMap((l) => l.px);
      expect(body.length, `${look.kind}/${pose}/${item}/${frame}`).toBeGreaterThan(20);
      if (item !== null) {
        const held = sprite.layers.filter((l) => l.kind === "item").flatMap((l) => l.px);
        expect(held.length, `${look.kind}/${pose}/${item}/${frame}`).toBeGreaterThan(0);
      }
      count++;
    });
    expect(count).toBeGreaterThan(1000);
  });

  it("keeps bodies inside the frame with room for the outline, items inside the bleed", () => {
    const wrong: string[] = [];
    each((look, pose, item, frame) => {
      const where = `${look.kind}/v${look.variant}/${pose}/${item}/${frame}`;
      const sprite = buildSprite(look, pose, frame, item);
      for (const layer of sprite.layers) {
        const pad = layer.kind === "body" ? -1 : BLEED - 1;
        for (const [x, y, w, h] of layer.px) {
          const whole = Number.isInteger(x) && Number.isInteger(y) && Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0;
          const inside = x >= -pad && y >= -pad && x + w <= FIGURE.w + pad && y + h <= FIGURE.h + pad;
          if (!whole || !inside) wrong.push(`${where} ${layer.kind} [${x},${y},${w},${h}]`);
        }
      }
      if (sprite.lift < 0 || sprite.lift > 8) wrong.push(`${where} lift ${sprite.lift}`);
    });
    expect(wrong.slice(0, 10)).toEqual([]);
  });

  it("stands on the feet line", () => {
    for (const look of shapes) {
      const sprite = buildSprite(look, "stand", 0, null);
      const bottom = Math.max(...sprite.layers.filter((l) => l.kind === "body").flatMap((l) => l.px.map(([, y, , h]) => y + h)));
      expect(bottom, look.kind).toBe(FIGURE.ay);
    }
  });

  it("resolves every colour key for every look", () => {
    const hex = /^#[0-9a-f]{6}$/i;
    const keys = new Set<string>();
    each((look, pose, item, frame) => {
      const sprite = buildSprite(look, pose, frame, item);
      for (const layer of sprite.layers) for (const p of layer.px) keys.add(p[4]);
      for (const glow of sprite.glows) keys.add(glow.color);
    });
    expect(keys.size).toBeGreaterThan(30);
    for (const look of looks) {
      const slots = lookSlots(look);
      for (const value of Object.values(slots)) expect(value).toMatch(hex);
      for (const key of keys) expect(resolveColor(key, slots), key).toMatch(hex);
    }
    expect(() => resolveColor("nope", lookSlots(looks[0] as FigureLook))).toThrow();
    expect(() => resolveColor("$nope", lookSlots(looks[0] as FigureLook))).toThrow();
  });

  it("gives the model its tunic and the kind its hat", () => {
    const tunic = new Set(ModelFamily.options.map((model) => lookSlots({ kind: "general", model, variant: 0 })["tunic"]));
    expect(tunic.size).toBe(ModelFamily.options.length);
    const signature = (look: FigureLook): string => JSON.stringify(buildSprite(look, "stand", 0, null).layers);
    const kinds = new Set(AgentKind.options.map((kind) => signature({ kind, model: "sonnet", variant: 0 })));
    expect(kinds.size).toBe(AgentKind.options.length);
    const custom = new Set([0, 1, 2, 3].map((variant) => signature({ kind: "custom", model: "sonnet", variant })));
    expect(custom.size).toBe(4);
  });

  it("is deterministic and mirrors cleanly", () => {
    const look: FigureLook = { kind: "custom", model: "opus", variant: 3 };
    expect(buildSprite(look, "work", 2, "hammer")).toEqual(buildSprite(look, "work", 2, "hammer"));
    const list: Px[] = [[3, 4, 5, 6, "ink"]];
    expect(mirror(list)).toEqual([[FIGURE.w - 8, 4, 5, 6, "ink"]]);
    expect(mirror(mirror(list))).toEqual(list);
  });

  it("wraps the frame index", () => {
    const look: FigureLook = { kind: "lead", model: "fable", variant: 0 };
    expect(buildSprite(look, "walk", 4, null)).toEqual(buildSprite(look, "walk", 0, null));
    expect(buildSprite(look, "walk", -1, null)).toEqual(buildSprite(look, "walk", 3, null));
  });
});
