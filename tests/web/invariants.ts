import { expect } from "vitest";
import { FLOOR_BOTTOM, FLOOR_TOP, W } from "../../web/src/layout.ts";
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
}
