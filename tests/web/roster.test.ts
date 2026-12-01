import { describe, expect, it } from "vitest";
import { ROSTER, layoutRoster } from "../../web/src/hud/roster.ts";
import type { RosterEntry } from "../../web/src/view.ts";

const measure = (t: string): number => t.length * 5;
const fit = (t: string, w: number): string => (measure(t) <= w ? t : `${t.slice(0, Math.max(1, Math.floor(w / 5) - 1))}…`);
const entry = (team: number, label: string, level: 0 | 1 | 2 | 3 = 1, agents = 3): RosterEntry => ({ team, label, level, agents });

describe("roster strip layout", () => {
  it("keeps full labels when there is room, in team order", () => {
    const l = layoutRoster([entry(0, "Alpha"), entry(1, "Beta")], 400, measure, fit);
    expect(l.items.map((i) => i.label)).toEqual(["Alpha", "Beta"]);
    expect(l.items[0]!.x).toBe(0);
    expect(l.items[1]!.x).toBe(l.items[0]!.w + ROSTER.between);
    expect(l.width).toBe(l.items[1]!.x + l.items[1]!.w);
  });

  it("cuts labels with an ellipsis when space is short, and never overflows", () => {
    const entries = [entry(0, "A very long project label"), entry(1, "Another long project name"), entry(2, "TCG Scanner")];
    const l = layoutRoster(entries, 190, measure, fit);
    expect(l.width).toBeLessThanOrEqual(190);
    expect(l.items.some((i) => i.label.endsWith("…"))).toBe(true);
    expect(l.items).toHaveLength(3);
  });

  it("drops the labels but keeps swatch, light and count when it is tighter still", () => {
    const entries = [entry(0, "Alpha"), entry(1, "Beta"), entry(2, "Gamma")];
    const l = layoutRoster(entries, 100, measure, fit);
    expect(l.items).toHaveLength(3);
    expect(l.items.every((i) => i.label === "")).toBe(true);
    expect(l.width).toBeLessThanOrEqual(100);
  });

  it("leaves out the last projects if even the swatches do not fit, and copes with none", () => {
    const six = [0, 1, 2, 3, 4, 5].map((n) => entry(n, `P${n}`));
    const l = layoutRoster(six, 80, measure, fit);
    expect(l.items.length).toBeGreaterThan(0);
    expect(l.items.length).toBeLessThan(6);
    expect(l.width).toBeLessThanOrEqual(80);
    expect(layoutRoster([], 100, measure, fit)).toEqual({ items: [], width: 0 });
    expect(layoutRoster(six, 5, measure, fit).items).toHaveLength(0);
  });
});
