import { expect } from "vitest";
import { FLOOR_BOTTOM, FLOOR_TOP, H, W } from "../../web/src/layout.ts";
import type { FrameView } from "../../web/src/view.ts";

/** Facts that must hold in every frame, whatever the events were. */
export function expectInvariants(v: FrameView): void {
  expect(v.actors.length).toBeLessThanOrEqual(16);
  const spots = new Set<string>();
  for (const a of v.actors) {
    for (const n of [a.x, a.y, a.phase, a.alpha]) expect(Number.isFinite(n)).toBe(true);
    expect(a.x).toBeGreaterThanOrEqual(0);
    expect(a.x).toBeLessThanOrEqual(W);
    expect(a.y).toBeGreaterThanOrEqual(FLOOR_TOP);
    expect(a.y).toBeLessThanOrEqual(FLOOR_BOTTOM);
    expect(a.phase).toBeGreaterThanOrEqual(0);
    expect(a.phase).toBeLessThanOrEqual(1);
    expect(a.alpha).toBeGreaterThanOrEqual(0);
    expect(a.alpha).toBeLessThanOrEqual(1);
    if (a.pose === "work" || a.pose === "sit") {
      const k = `${a.x},${a.y}`;
      expect(spots.has(k)).toBe(false);
      spots.add(k);
    }
  }
  expect(v.hud.counters).toHaveLength(4);
  expect(v.hud.ticker.length).toBeLessThanOrEqual(3);
  expect(v.hall.notes).toBeLessThanOrEqual(6);
  expect(v.hall.night).toBeGreaterThanOrEqual(0);
  expect(v.hall.night).toBeLessThanOrEqual(1);
  for (const kind of ["cat", "wisp", "owl"] as const) {
    expect(v.critters.filter((c) => c.kind === kind).length).toBeLessThanOrEqual(1);
  }
  for (const c of v.critters) {
    for (const n of [c.x, c.y, c.phase, c.alpha]) expect(Number.isFinite(n)).toBe(true);
    expect(c.x).toBeGreaterThanOrEqual(0);
    expect(c.x).toBeLessThanOrEqual(W);
    expect(c.y).toBeGreaterThanOrEqual(0);
    expect(c.y).toBeLessThanOrEqual(H);
    expect(c.phase).toBeGreaterThanOrEqual(0);
    expect(c.phase).toBeLessThanOrEqual(1);
    expect(c.alpha).toBeGreaterThanOrEqual(0);
    expect(c.alpha).toBeLessThanOrEqual(1);
  }
  if (v.card) {
    expect(v.card.age).toBeLessThanOrEqual(v.card.seconds);
    expect(v.card.stats.length).toBeLessThanOrEqual(4);
    expect([...(v.card.title ?? "")].length).toBeLessThanOrEqual(60);
  }
}
