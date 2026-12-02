import { describe, expect, it } from "vitest";
import type { StreamEvent } from "../../src/events.ts";
import { createDirector } from "../../web/src/stage/director.ts";
import type { Stage } from "../../web/src/stage/api.ts";
import { createStage } from "../../web/src/stage/index.ts";
import { RELIGHT_SECONDS } from "../../web/src/view.ts";

const P = "demo";
const T0 = Date.UTC(2026, 0, 1, 9, 5);
const DT = 1 / 30;
const ci = (ok: boolean): StreamEvent => ({ type: "ci.finished", ts: T0, project: P, ok });

function mk(): Stage {
  const st = createStage({ project: P });
  st.setLink("live");
  st.apply({ type: "session.started", ts: T0, project: P, session: "s1" });
  return st;
}
function run(st: { step(dt: number): void }, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 30); i++) st.step(DT);
}
const ticker = (st: Stage): string => st.view().hud.ticker.map((l) => l.text).join("|");

describe("rule 33: the demon grows", () => {
  it("is plain at first, 1.25 times as large with an aura after 30 minutes", () => {
    const st = mk();
    st.apply(ci(false));
    run(st, 600);
    expect(st.view().bosses?.[0]?.grow).toBeUndefined();
    expect(st.view().hall.gloom).toBeUndefined();
    run(st, 1200 + 5);
    const b = st.view().bosses?.[0];
    expect(b?.grow).toBe(1.25);
    expect(b?.aura).toBeGreaterThan(0);
    expect(st.view().hall.gloom).toBeUndefined();
    expect(ticker(st)).toContain("The demon grows stronger · demo");
  });

  it("after 60 minutes it puts out candles one by one, the nearest first, up to five", () => {
    const st = mk();
    st.apply(ci(false));
    run(st, 3600 + 1);
    const g1 = st.view().hall.gloom;
    expect(g1?.candles).toBe(1);
    expect(g1?.hearth).toBe(0);
    run(st, 45 * 2);
    expect(st.view().hall.gloom?.candles).toBe(3);
    run(st, 600);
    expect(st.view().hall.gloom?.candles).toBe(5);
    expect(ticker(st)).toContain("The demon steals the candles · demo");
  });

  it("after 180 minutes the hearth shrinks to embers and the hall dims slightly", () => {
    const st = mk();
    st.apply(ci(false));
    run(st, 10800 + 600);
    const g = st.view().hall.gloom;
    expect(g?.hearth).toBeGreaterThan(0.4);
    expect(g?.hearth).toBeLessThan(1);
    expect(g?.dim).toBeGreaterThan(0);
    expect(g?.dim).toBeLessThanOrEqual(0.3);
    run(st, 1200);
    expect(st.view().hall.gloom).toMatchObject({ hearth: 1, dim: 0.3 });
  });

  it("green CI restores everything with a short relight sweep", () => {
    const st = mk();
    st.apply(ci(false));
    run(st, 7200);
    expect(st.view().hall.gloom).toBeDefined();
    st.apply(ci(true));
    run(st, 0.4);
    const v = st.view();
    expect(v.hall.gloom).toBeUndefined();
    expect(v.hall.relight).toBeGreaterThan(0);
    expect(v.hall.relight).toBeLessThan(1);
    run(st, RELIGHT_SECONDS);
    expect(st.view().hall.relight).toBeUndefined();
  });

  it("a demon slain early gets no relight, and none is ever shown while paused", () => {
    const st = mk();
    st.apply(ci(false));
    run(st, 600);
    st.apply(ci(true));
    run(st, 0.4);
    expect(st.view().hall.relight).toBeUndefined();
    const st2 = mk();
    st2.apply(ci(false));
    run(st2, 4000);
    st2.setLink("paused");
    expect(st2.view().hall.gloom).toBeUndefined();
  });

  it("is derived from time only: the same events give the same frames", () => {
    const frames = (): string => {
      const st = mk();
      st.apply(ci(false));
      run(st, 4000);
      const v = st.view();
      return JSON.stringify([v.bosses, v.hall.gloom]);
    };
    expect(frames()).toBe(frames());
  });

  it("the age survives a reload through the memory", () => {
    const st = mk();
    st.apply(ci(false));
    run(st, 4000);
    const mem = st.memory();
    expect(mem?.bosses?.[0]?.age).toBeGreaterThan(3900);
    const again = createStage({ project: P, ...(mem ? { memory: mem } : {}) });
    again.setLink("live");
    again.apply({ type: "snapshot", ts: T0, paused: false, projects: [{ id: P, label: P, theme: "forge", goals: [] }], sessions: [] });
    run(again, 1);
    expect(again.view().bosses?.[0]?.grow).toBe(1.25);
    expect(again.view().hall.gloom?.candles).toBeGreaterThanOrEqual(1);
    // a memory with a silly age is refused, the stage starts fresh
    const bad = createStage({ project: P, memory: { ...(mem as NonNullable<typeof mem>), bosses: [{ project: P, hp: 50, age: -5 }] } });
    expect(bad.memory()?.bosses ?? []).toEqual([]);
  });
});

describe("rule 38: the daily raid in the director", () => {
  const snap = (raid?: { done: number; goal: number; label: string }): StreamEvent => ({ type: "snapshot", ts: T0, paused: false, ...(raid ? { raid } : {}), projects: [{ id: P, label: "Demo", theme: "forge", goals: [] }], sessions: [] });
  const merged = (n: number): StreamEvent => ({ type: "pr.merged", ts: T0, project: P, number: n });
  const mkd = () => {
    const d = createDirector({});
    d.setLink("live");
    return d;
  };

  it("shows nothing without raid data, and the bar with it", () => {
    const d = mkd();
    d.apply(snap());
    expect(d.view().hud.raid).toBeUndefined();
    d.apply(snap({ done: 2, goal: 5, label: "Daily raid" }));
    expect(d.view().hud.raid).toEqual({ label: "Daily raid", done: 2, goal: 5 });
  });

  it("counts merges after the snapshot, celebrates once at the goal with a card and a fanfare", () => {
    const d = mkd();
    d.apply(snap({ done: 3, goal: 5, label: "Daily raid" }));
    d.apply(merged(1));
    expect(d.view().hud.raid?.done).toBe(4);
    expect(d.view().card?.heading).not.toBe("Daily raid complete");
    d.apply(merged(2));
    run(d, 0.5);
    const v = d.view();
    expect(v.hud.raid?.done).toBe(5);
    expect(v.card).toMatchObject({ heading: "Daily raid complete", title: "5 of 5 merges" });
    expect(v.effects.filter((e) => e.kind === "fanfare")).toHaveLength(1);
    d.apply(merged(3)); // beyond the goal: no second celebration, the bar stays full
    expect(d.view().hud.raid?.done).toBe(5);
    run(d, 8);
    expect(d.view().card?.heading).not.toBe("Daily raid complete");
  });

  it("a snapshot that is already complete does not celebrate; a new window resets the bar", () => {
    const d = mkd();
    d.apply(snap({ done: 5, goal: 5, label: "Daily raid" }));
    expect(d.view().card?.heading).not.toBe("Daily raid complete");
    expect(d.view().hud.raid?.done).toBe(5);
    d.apply(snap({ done: 0, goal: 5, label: "Daily raid" }));
    expect(d.view().hud.raid?.done).toBe(0);
  });

  it("the closing chronicle names the result", () => {
    for (const [done, line] of [[5, "Daily raid: complete"], [2, "Daily raid: 2 of 5"]] as const) {
      const d = mkd();
      d.apply(snap({ done, goal: 5, label: "Daily raid" }));
      d.apply({ type: "session.started", ts: T0, project: P, session: "s1" });
      d.apply({ type: "tool.started", ts: T0, project: P, session: "s1", agent: "lead", call: "c1", tool: "read" });
      d.apply({ type: "tool.finished", ts: T0, project: P, session: "s1", agent: "lead", call: "c1", ok: true });
      run(d, 1);
      d.apply({ type: "gate.paused", ts: T0, reason: "closing" });
      run(d, 20);
      const card = d.view().card;
      expect(card?.kind).toBe("chronicle");
      expect(card?.lines?.[0]).toBe(line);
    }
  });
});
