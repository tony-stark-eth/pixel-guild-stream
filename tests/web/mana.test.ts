import { describe, expect, it } from "vitest";
import type { StreamEvent } from "../../src/events.ts";
import type { Stage } from "../../web/src/stage/api.ts";
import { createStage } from "../../web/src/stage/index.ts";
import { MANA_SAYS } from "../../web/src/stage/strings.ts";

const T0 = Date.UTC(2026, 0, 1, 9, 5);
const DT = 1 / 30;
const P = "demo";
const S = "s1";
const base = { ts: T0, project: P, session: S };

const exhausted = (session = S, project = P): StreamEvent => ({ type: "session.exhausted", ts: T0, project, session });
const spawned = (agent: string): StreamEvent => ({ type: "agent.spawned", ...base, agent, model: "sonnet", kind: "general", depth: 1, parent: "lead" });
const tool = (agent: string, call: string, session = S, project = P): StreamEvent => ({ type: "tool.started", ts: T0, project, session, agent, call, tool: "read" });
const snapshot = (label: string): StreamEvent => ({
  type: "snapshot", ts: T0, paused: false, projects: [{ id: P, label, theme: "forge", goals: [] }],
  sessions: [{ session: S, project: P, state: "active", agents: [{ agent: "lead", model: "fable", kind: "lead", depth: 0 }] }],
});

function mk(opts: Parameters<typeof createStage>[0] = {}): Stage {
  const st = createStage({ project: P, ...opts });
  st.setLink("live");
  st.apply({ type: "session.started", ...base });
  return st;
}
function run(st: Stage, seconds: number, each?: () => void): void {
  for (let i = 0; i < Math.round(seconds * 30); i++) {
    st.step(DT);
    each?.();
  }
}
const lead = (st: Stage) => st.view().actors.find((a) => a.id === `${S}/lead`);
const cat = (st: Stage) => st.view().critters.find((c) => c.kind === "cat");

describe("rule 28: the lead", () => {
  it("collapses with an empty mana flask instead of a dream cloud", () => {
    const st = mk();
    run(st, 6);
    st.apply(exhausted());
    run(st, 0.1);
    expect(lead(st)?.pose).toBe("sleep");
    expect(lead(st)?.bubble).toEqual({ kind: "mana" });
    const spot = { x: lead(st)!.x, y: lead(st)!.y };
    let dreamed = false;
    run(st, 60, () => {
      if (lead(st)?.bubble?.kind === "dream") dreamed = true;
    });
    expect(dreamed).toBe(false);
    expect(lead(st)).toMatchObject(spot);
  });

  it("now and then says a fixed sentence, then the flask comes back", () => {
    const st = mk();
    run(st, 6);
    st.apply(exhausted());
    const said: string[] = [];
    let flaskAfter = false;
    run(st, 70, () => {
      const b = lead(st)?.bubble;
      if (b?.kind === "say" && !said.includes(b.text)) said.push(b.text);
      if (said.length > 0 && b?.kind === "mana") flaskAfter = true;
    });
    expect(said.length).toBeGreaterThanOrEqual(2);
    for (const text of said) expect(MANA_SAYS.includes(text)).toBe(true);
    for (const text of MANA_SAYS) expect(text.length).toBeLessThanOrEqual(22);
    expect(flaskAfter).toBe(true);
  });
});

describe("rule 28: the agents", () => {
  it("walk out one after another, at most one every 2 s, without a report", () => {
    const st = mk();
    for (let i = 1; i <= 4; i++) st.apply(spawned(`sonnet-${i}`));
    run(st, 8);
    st.apply(exhausted());
    const gone = new Map<number, number>();
    let reported = false;
    run(st, 30, () => {
      const v = st.view();
      for (let i = 1; i <= 4; i++) {
        const a = v.actors.find((x) => x.id === `${S}/sonnet-${i}`);
        if (!a && !gone.has(i)) gone.set(i, v.t);
        if (a?.bubble?.kind === "ok" || a?.bubble?.kind === "fail") reported = true;
      }
    });
    expect(gone.size).toBe(4);
    expect(reported).toBe(false);
    const times = [...gone.values()].sort((a, b) => a - b);
    // four figures at 2 s apart: the walks differ in length, but they are clearly staggered
    expect(times[3]! - times[0]!).toBeGreaterThanOrEqual(4);
    expect(lead(st)).toBeDefined();
  });
});

describe("rule 28: the hall", () => {
  it("the ticker names the project from the snapshot", () => {
    const st = mk();
    st.apply(snapshot("Demo Guild"));
    st.apply(exhausted());
    expect(st.view().hud.ticker[0]).toMatchObject({ text: "Demo Guild ran out of mana", tone: "bad" });
    st.apply(tool("lead", "c1"));
    expect(st.view().hud.ticker[0]).toMatchObject({ text: "Demo Guild is back with full mana", tone: "good" });
  });

  it("the shared hall's ticker line carries the team", () => {
    const st = createStage({ shared: true });
    st.setLink("live");
    st.apply({ ...snapshot("Alpha"), projects: [{ id: P, label: "Alpha", theme: "forge", goals: [] }] } as StreamEvent);
    st.apply(exhausted());
    expect(st.view().hud.ticker[0]?.team).toBe(0);
  });

  it("when every session is exhausted the residents take over", () => {
    const st = mk();
    run(st, 6);
    st.apply(exhausted());
    expect(st.view().hall.idle).toBe(true);
    let onDesk = false;
    let wisp = false;
    run(st, 14, () => {
      const c = cat(st);
      if (c && c.pose === "sleep" && Math.abs(c.x - 214) < 1 && Math.abs(c.y - 232) < 1) onDesk = true;
      if (st.view().critters.some((x) => x.kind === "wisp")) wisp = true;
    });
    expect(onDesk).toBe(true);
    expect(wisp).toBe(true); // after 8 s instead of 30 s
    run(st, 40);
    expect(st.view().hall.night).toBeGreaterThan(0.9); // the owl comes early
  });

  it("with another session still working, the cat stays at the fire and nothing else changes", () => {
    const st = mk();
    st.apply({ type: "session.started", ts: T0, project: P, session: "s2" });
    run(st, 6);
    st.apply(exhausted());
    run(st, 30);
    expect(st.view().hall.idle).toBe(false);
    expect(cat(st)?.x).toBeGreaterThan(300);
  });

  it("shows a recap card with the day's numbers, and again every 90 s", () => {
    const st = mk();
    st.apply(tool("lead", "c1"));
    st.apply({ type: "tool.finished", ...base, agent: "lead", call: "c1", ok: true });
    run(st, 6);
    st.apply(exhausted());
    const starts: number[] = [];
    let was = false;
    run(st, 200, () => {
      const on = st.view().card?.kind === "recap";
      if (on && !was) starts.push(st.view().t);
      was = on;
    });
    expect(starts.length).toBeGreaterThanOrEqual(2);
    expect(starts[1]! - starts[0]!).toBeGreaterThanOrEqual(89);
    expect(starts[1]! - starts[0]!).toBeLessThan(100);
  });
});

describe("rule 28: the return", () => {
  it("the first normal event of the session ends it: the lead drinks a potion and cheers for 1 s", () => {
    const st = mk();
    run(st, 6);
    st.apply(exhausted());
    run(st, 5);
    st.apply({ type: "thinking", ...base, agent: "lead", ms: 2000 });
    expect(st.view().effects.some((e) => e.kind === "poof")).toBe(true);
    run(st, 0.1);
    expect(lead(st)?.pose).toBe("cheer");
    expect(lead(st)?.bubble?.kind).not.toBe("mana");
    run(st, 1.1);
    expect(lead(st)?.pose).not.toBe("cheer");
    run(st, 40);
    expect(lead(st)?.bubble?.kind).not.toBe("mana");
    expect(st.view().hall.idle).toBe(false);
  });

  it("GitHub events, session.idle and a second exhausted do not end it", () => {
    const st = mk();
    run(st, 6);
    st.apply(exhausted());
    st.apply({ type: "commit.pushed", ts: T0, project: P, count: 1 });
    st.apply({ type: "session.idle", ...base });
    st.apply(exhausted());
    run(st, 3);
    expect(["mana", "say"]).toContain(lead(st)?.bubble?.kind); // the commit joke may be showing
    expect(lead(st)?.pose).toBe("sleep");
    expect(st.view().hud.ticker.filter((l) => l.text.includes("ran out of mana"))).toHaveLength(1);
  });

  it("session.ended and a pause clear the state", () => {
    const st = mk();
    st.apply(exhausted());
    st.apply({ type: "session.ended", ...base });
    run(st, 5);
    expect(st.view().actors).toHaveLength(0);
    const p = mk();
    p.apply(exhausted());
    p.apply({ type: "gate.paused", ts: T0, reason: "manual" });
    expect(p.view().actors).toHaveLength(0);
  });

  it("is deterministic for a seed", () => {
    const frames = (seed: number) => {
      const st = mk({ seed });
      for (let i = 1; i <= 3; i++) st.apply(spawned(`sonnet-${i}`));
      run(st, 5);
      st.apply(exhausted());
      const out: unknown[] = [];
      run(st, 60, () => out.push(st.view().actors.map((a) => [a.x, a.pose, a.bubble])));
      return JSON.stringify(out);
    };
    expect(frames(2)).toBe(frames(2));
  });
});
