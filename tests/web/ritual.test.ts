import { describe, expect, it } from "vitest";
import { StreamEvent } from "../../src/events.ts";
import { createConductor } from "../../web/src/audio/conductor.ts";
import { demoSource } from "../../web/src/source/demo.ts";
import type { Stage } from "../../web/src/stage/api.ts";
import { createStage } from "../../web/src/stage/index.ts";
import { CRITTERS } from "../../web/src/layout.ts";
import { CANCEL_SECONDS, LOSE_SECONDS, WIN_SECONDS } from "../../web/src/view.ts";
import { expectInvariants } from "./invariants.ts";

const P = "demo";
const S = "s1";
const T0 = Date.UTC(2026, 0, 1, 9, 5);
const DT = 1 / 30;
const started = (extra: object = {}): StreamEvent => ({ type: "ci.started", ts: T0, project: P, ...extra }) as StreamEvent;
const progress = (done: number, total: number): StreamEvent => ({ type: "ci.progress", ts: T0, project: P, done, total });
const tally = (green: number, red: number): StreamEvent => ({ type: "bet.tally", ts: T0, project: P, green, red });
const cancelled = (): StreamEvent => ({ type: "ci.cancelled", ts: T0, project: P });
const finished = (ok: boolean): StreamEvent => ({ type: "ci.finished", ts: T0, project: P, ok });

function mk(): Stage {
  const st = createStage({ project: P });
  st.setLink("live");
  st.apply({ type: "session.started", ts: T0, project: P, session: S });
  return st;
}
function run(st: Stage, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 30); i++) st.step(DT);
}

describe("rule 37: the CI ritual", () => {
  it("is absent without a run, appears on ci.started and counts finished jobs", () => {
    const st = mk();
    expect(st.view().ritual).toBeUndefined();
    st.apply(started({ total: 4 }));
    run(st, 1);
    expect(st.view().ritual).toMatchObject({ state: "run", done: 0, total: 4, green: 0, red: 0, queued: 0 });
    st.apply(progress(2, 4));
    run(st, 3);
    const r = st.view().ritual;
    expect(r).toMatchObject({ done: 2, total: 4 });
    expect(r?.elapsed).toBeGreaterThan(3.5);
    expectInvariants(st.view());
  });

  it("the ticker announces it with a fixed template and the config label", () => {
    const st = mk();
    st.apply(started());
    expect(st.view().hud.ticker.map((l) => l.text)).toContain("Ritual begins · demo");
  });

  it("shows the bet tally as counts only", () => {
    const st = mk();
    st.apply(tally(3, 1)); // bets may land before the run is seen
    st.apply(started({ total: 3 }));
    st.apply(tally(5, 2));
    expect(st.view().ritual).toMatchObject({ green: 5, red: 2 });
    expect(JSON.stringify(st.view().ritual)).not.toMatch(/name|login/i);
  });

  it("green: the result plays as a win, the circle is then gone", () => {
    const st = mk();
    st.apply(started({ total: 2 }));
    run(st, 2);
    st.apply(progress(1, 2));
    st.apply(finished(true));
    run(st, 0.5);
    expect(st.view().ritual).toMatchObject({ state: "win", done: 2, total: 2 });
    run(st, WIN_SECONDS);
    expect(st.view().ritual).toBeUndefined();
  });

  it("red: the circle cracks, the demon leaps out of it a moment later and walks to its place", () => {
    const st = mk();
    st.apply(started({ total: 2 }));
    run(st, 2);
    st.apply(finished(false));
    run(st, 0.3);
    expect(st.view().ritual).toMatchObject({ state: "lose" });
    expect(st.view().bosses).toBeUndefined();
    run(st, 0.8);
    const b = st.view().bosses?.[0];
    expect(b?.state).toBe("arrive");
    // it starts at the circle (350, 271), not at the door, and is off the floor while it leaps
    expect(Math.abs((b?.x ?? 0) - 350)).toBeLessThan(60);
    run(st, LOSE_SECONDS);
    expect(st.view().ritual).toBeUndefined();
    run(st, 6);
    expect(st.view().bosses?.[0]?.state).toBe("fight");
  });

  it("a cancelled run fades the circle quietly: no demon, no cheer, no ticker line, nothing without a run", () => {
    const st = mk();
    st.apply({ type: "agent.spawned", ts: T0, project: P, session: S, agent: "sonnet-1", model: "sonnet", kind: "general", depth: 1 });
    st.apply(cancelled()); // never announced: nothing
    expect(st.view().ritual).toBeUndefined();
    st.apply(started({ total: 3 }));
    run(st, 2);
    const lines = st.view().hud.ticker.map((l) => l.text).join("|");
    st.apply(cancelled());
    run(st, 0.3);
    expect(st.view().ritual).toMatchObject({ state: "cancel" });
    expect(st.view().bosses).toBeUndefined();
    expect(st.view().actors.some((a) => a.pose === "cheer")).toBe(false);
    expect(st.view().hud.ticker.map((l) => l.text).join("|")).toBe(lines);
    run(st, CANCEL_SECONDS);
    expect(st.view().ritual).toBeUndefined();
    expect(st.view().bosses).toBeUndefined();
  });

  it("the circle lies in the hall's centre, on the hearth rug, and the cat naps at its rim", () => {
    const st = mk();
    st.apply(started());
    const r = st.view().ritual;
    expect(r?.x).toBe(350);
    expect(r?.y).toBe(271);
    const dx = (CRITTERS.catNap.x - 350) / 46;
    const dy = (CRITTERS.catNap.y - 271) / 15;
    expect(dx * dx + dy * dy).toBeGreaterThan(1); // outside the ring
  });

  it("a red result without a ritual still sends the demon through the door (rule 33)", () => {
    const st = mk();
    st.apply(finished(false));
    expect(st.view().bosses?.[0]?.state).toBe("arrive");
    expect(st.view().ritual).toBeUndefined();
  });

  it("several runs of different projects: one circle for the one that started first, the others wait as marks", () => {
    const st = createStage({ shared: true });
    st.setLink("live");
    st.apply({ type: "snapshot", ts: T0, paused: false, projects: ["a", "b"].map((id) => ({ id, label: id.toUpperCase(), theme: "forge", goals: [] })), sessions: [] });
    st.apply({ type: "ci.started", ts: T0, project: "a", total: 3 });
    run(st, 1);
    st.apply({ type: "ci.started", ts: T0, project: "b", total: 5 });
    expect(st.view().ritual).toMatchObject({ total: 3, queued: 1 });
    st.apply({ type: "ci.finished", ts: T0, project: "b", ok: true }); // the waiting one resolves quietly
    expect(st.view().ritual).toMatchObject({ state: "run", total: 3, queued: 0 });
  });

  describe("runs are paired by run id, not by project", () => {
    const startedRun = (r: number, total?: number): StreamEvent => ({ type: "ci.started", ts: T0, project: P, run: r, ...(total ? { total } : {}) }) as StreamEvent;
    const progressRun = (r: number, done: number, total: number): StreamEvent => ({ type: "ci.progress", ts: T0, project: P, run: r, done, total });
    const finishedRun = (r: number, ok: boolean): StreamEvent => ({ type: "ci.finished", ts: T0, project: P, run: r, ok });
    const cancelledRun = (r: number): StreamEvent => ({ type: "ci.cancelled", ts: T0, project: P, run: r });

    it("a green run of another branch does not end the circle of a running one", () => {
      const st = mk();
      st.apply(startedRun(101, 2)); // a branch
      run(st, 1);
      st.apply(finishedRun(555, true)); // main finished green: no circle of its own
      expect(st.view().ritual).toMatchObject({ state: "run", total: 2 });
      st.apply(finishedRun(101, true));
      expect(st.view().ritual).toMatchObject({ state: "win" });
    });

    it("progress of another workflow does not move the runes of this circle", () => {
      const st = mk();
      st.apply(startedRun(101, 2));
      st.apply(progressRun(101, 1, 2));
      st.apply(progressRun(202, 6, 8)); // another workflow of the same project, never announced
      const r = st.view().ritual;
      expect(r).toMatchObject({ done: 1, total: 2 });
    });

    it("two runs at once: the first started is shown, the second waits; when the first ends the second takes over", () => {
      const st = mk();
      st.apply(startedRun(101, 2));
      run(st, 2);
      st.apply(startedRun(202, 5));
      st.apply(progressRun(202, 3, 5));
      expect(st.view().ritual).toMatchObject({ state: "run", total: 2, done: 0, queued: 1 });
      st.apply(finishedRun(202, true)); // the waiting run ends first: quietly
      expect(st.view().ritual).toMatchObject({ state: "run", total: 2, queued: 0 });
      st.apply(startedRun(303, 4));
      st.apply(finishedRun(101, false)); // the shown one breaks: the circle cracks, the demon comes
      expect(st.view().ritual).toMatchObject({ state: "lose" });
      run(st, LOSE_SECONDS + 0.1);
      expect(st.view().ritual).toMatchObject({ state: "run", total: 4 }); // the third run takes over
    });

    it("a cancelled run ends only its own circle", () => {
      const st = mk();
      st.apply(startedRun(101, 2));
      st.apply(startedRun(202, 3));
      st.apply(cancelledRun(202));
      expect(st.view().ritual).toMatchObject({ state: "run", total: 2, queued: 0 });
      st.apply(cancelledRun(101));
      expect(st.view().ritual).toMatchObject({ state: "cancel" });
    });

    it("the result of a run without a circle still brings or slays the demon of the project (rule 33)", () => {
      const st = mk();
      st.apply(startedRun(101, 2));
      st.apply(finishedRun(555, false));
      expect(st.view().bosses?.[0]?.state).toBe("arrive");
      expect(st.view().ritual).toMatchObject({ state: "run" }); // and the circle is still there
    });

    it("events without a run id still pair by project, as before", () => {
      const st = mk();
      st.apply(started({ total: 2 }));
      st.apply(progress(1, 2));
      expect(st.view().ritual).toMatchObject({ done: 1, total: 2 });
      st.apply(finished(true));
      expect(st.view().ritual).toMatchObject({ state: "win" });
    });
  });

  it("is hidden while the hall is paused, and a run that never ends is dropped", () => {
    const st = mk();
    st.apply(started());
    st.setLink("paused");
    expect(st.view().ritual).toBeUndefined();
    const st2 = mk();
    st2.apply(started());
    run(st2, 1810);
    expect(st2.view().ritual).toBeUndefined();
  });

  it("is deterministic: the same events give the same frames", () => {
    const frames = (): string => {
      const st = mk();
      st.apply(started({ total: 3 }));
      st.apply(tally(2, 1));
      run(st, 3);
      st.apply(progress(1, 3));
      run(st, 2);
      return JSON.stringify(st.view());
    };
    expect(frames()).toBe(frames());
  });
});

describe("rule 37: the run id in the contract", () => {
  it("the four CI events take an optional positive run id, and still parse without one", () => {
    const base = { ts: 1, project: "demo" };
    const evs = [
      { type: "ci.started", ...base },
      { type: "ci.progress", ...base, done: 1, total: 2 },
      { type: "ci.finished", ...base, ok: true },
      { type: "ci.cancelled", ...base },
    ];
    for (const e of evs) {
      expect(StreamEvent.safeParse(e).success, e.type).toBe(true);
      expect(StreamEvent.safeParse({ ...e, run: 28_913_450_321 }).success, e.type).toBe(true);
      expect(StreamEvent.safeParse({ ...e, run: 0 }).success, e.type).toBe(false);
      expect(StreamEvent.safeParse({ ...e, run: "7" }).success, e.type).toBe(false);
    }
  });
});

describe("rule 37: the props stay in the clear", () => {
  const ZONES = [
    { x0: 214, x1: 290, y0: 276, y1: 312 }, // scale
    { x0: 300, x1: 400, y0: 250, y1: 294 }, // circle
    { x0: 398, x1: 432, y0: 274, y1: 310 }, // sand-glass
  ];
  const inZone = (x: number, y: number): boolean => ZONES.some((z) => x >= z.x0 && x <= z.x1 && y >= z.y0 && y <= z.y1);

  it("figures resting in the hall do not stand at the scale, the circle or the sand-glass while a ritual runs", () => {
    const st = mk();
    for (let i = 1; i <= 12; i++) {
      st.apply({ type: "agent.spawned", ts: T0, project: P, session: S, agent: `sonnet-${i}`, model: "sonnet", kind: "general", depth: 1 } as StreamEvent);
    }
    run(st, 30);
    st.apply(started({ total: 3 }));
    run(st, 20);
    const lead = "s1/lead";
    for (const a of st.view().actors) {
      if (a.id === lead || a.alpha < 1 || a.pose === "walk" || a.pose === "carry") continue;
      expect(inZone(a.x, a.y), `${a.id} at ${a.x},${a.y} (${a.pose})`).toBe(false);
    }
  });
});

describe("rule 37: music and demo", () => {
  it("the conductor raises tension with finished jobs while the ritual runs, and not otherwise", () => {
    const st = mk();
    const c = createConductor();
    expect(c.step(st.view()).tension).toBeUndefined();
    st.apply(started({ total: 4 }));
    run(st, 1);
    const low = c.step(st.view()).tension ?? 0;
    st.apply(progress(3, 4));
    run(st, 1);
    const high = c.step(st.view()).tension ?? 0;
    expect(low).toBeGreaterThan(0);
    expect(high).toBeGreaterThan(low);
    expect(high).toBeLessThanOrEqual(1);
    st.apply(finished(true));
    run(st, 1);
    expect(c.step(st.view()).tension).toBeUndefined();
  });

  it("the demo plays a ritual: started, progress, tallies, then the result", () => {
    const out: StreamEvent[] = [];
    const src = demoSource(16);
    src.start((e) => out.push(e), () => undefined);
    for (let i = 0; i < 300 * 30; i++) src.advance?.(1 / 30);
    const types = out.map((e) => e.type);
    expect(types).toContain("ci.started");
    expect(types).toContain("ci.progress");
    expect(types).toContain("bet.tally");
    const first = types.indexOf("ci.started");
    expect(first).toBeLessThan(types.indexOf("ci.finished"));
    for (const e of out) expect(() => StreamEvent.parse(e)).not.toThrow();
  });
});
