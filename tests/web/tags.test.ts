import { describe, expect, it } from "vitest";
import { TAG_LEVELS, TAG_SLACK, layoutTags } from "../../web/src/hud/tags.ts";
import type { TagBox, TagInput } from "../../web/src/hud/tags.ts";

const tag = (id: string, x: number, y: number, over: Partial<TagInput> = {}, w = 40, h = 9): TagInput => ({
  id, lead: false, box: { x, y, w, h }, keep: false, ...over,
});
const covers = (a: TagBox, b: TagBox): boolean =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > TAG_SLACK && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > TAG_SLACK;

describe("name tag layout", () => {
  it("leaves tags that do not collide where they are", () => {
    const m = layoutTags([tag("a", 10, 100), tag("b", 100, 100)]);
    expect(m.get("a")).toMatchObject({ level: 0, box: { x: 10, y: 100 } });
    expect(m.get("b")).toMatchObject({ level: 0, box: { x: 100, y: 100 } });
  });

  it("raises a colliding tag by its own height plus a pixel", () => {
    const m = layoutTags([tag("a", 10, 100), tag("b", 20, 100)]);
    expect(m.get("b")).toMatchObject({ level: 1, box: { y: 90 }, home: { y: 100 } });
  });

  it("places leads first, so a lead is never pushed away by an agent", () => {
    const m = layoutTags([tag("agent", 10, 100), tag("lead", 15, 100, { lead: true, keep: true })]);
    expect(m.get("lead")?.level).toBe(0);
    expect(m.get("agent")?.level).toBe(1);
  });

  it("no shown tag covers another by more than the slack, with up to 4 in a pile", () => {
    const inputs = [0, 1, 2, 3].map((i) => tag(`t${i}`, 10 + i * 3, 100));
    const m = layoutTags(inputs);
    expect(m.size).toBe(4);
    const boxes = [...m.values()].map((p) => p.box);
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(covers(boxes[i]!, boxes[j]!)).toBe(false);
    expect(Math.max(...[...m.values()].map((p) => p.level))).toBe(TAG_LEVELS);
  });

  it("leaves out a tag with no room unless it must be kept; a kept one overlaps least", () => {
    const pile = [0, 1, 2, 3].map((i) => tag(`t${i}`, 10, 100));
    const m = layoutTags([...pile, tag("extra", 10, 100), tag("must", 10, 100, { keep: true })]);
    expect(m.has("extra")).toBe(false);
    expect(m.has("must")).toBe(true);
  });

  it("does not raise a tag above the minimum y", () => {
    const m = layoutTags([tag("a", 10, 30), tag("b", 12, 30)], 28);
    expect(m.get("b")?.box.y ?? 30).toBeGreaterThanOrEqual(28);
  });

  it("is deterministic", () => {
    const inputs = [0, 1, 2, 3, 4].map((i) => tag(`t${i}`, 10 + i * 5, 100 + (i % 2)));
    expect([...layoutTags(inputs)]).toEqual([...layoutTags(inputs)]);
  });
});
