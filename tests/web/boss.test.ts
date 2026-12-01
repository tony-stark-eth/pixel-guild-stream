import { describe, expect, it } from "vitest";
import type { StreamEvent, ToolKind } from "../../src/events.ts";
import { PROPS } from "../../web/src/layout.ts";
import type { Stage } from "../../web/src/stage/api.ts";
import { RANK_DEEDS, createStage, rankFor } from "../../web/src/stage/index.ts";

const P = "demo";
const S = "s1";
const T0 = Date.UTC(2026, 0, 1, 9, 5);
const DT = 1 / 30;
let callN = 0;
const base = () => ({ ts: T0, project: P, session: S });
const started = (agent: string, tool: ToolKind = "read"): StreamEvent => ({ type: "tool.started", ...base(), agent, call: `c${++callN}`, tool });
const ci = (ok: boolean): StreamEvent => ({ type: "ci.finished", ...base(), ok });
const attack = (): StreamEvent => ({ type: "viewer.attacked", ts: T0 });

function mk(opts: Parameters<typeof createStage>[0] = {}): Stage {
  const st = createStage({ project: P, ...opts });
  st.setLink("live");
  st.apply({ type: "session.started", ...base() });
  return st;
}
function run(st: Stage, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 30); i++) st.step(DT);
}

describe("rule 33: boss fight", () => {
  it("a red CI sends a demon through the door, which walks to its place", () => {
    const st = mk();
    expect(st.view().bosses).toBeUndefined();
    st.apply(ci(false));
    const b = st.view().bosses?.[0];
    expect(b?.state).toBe("arrive");
    expect(b?.hp).toBe(1);
    run(st, 6);
    expect(st.view().bosses?.[0]?.state).toBe("fight");
  });

  it("green CI slays it: death, loot card, cheer, then it is gone", () => {
    const st = mk();
    st.apply({ type: "agent.spawned", ...base(), agent: "sonnet-1", model: "sonnet", kind: "general", depth: 1 });
    st.apply(ci(false));
    run(st, 7); // the "failed" card has gone
    st.apply(ci(true));
    run(st, 0.5);
    const v = st.view();
    expect(v.bosses?.[0]?.state).toBe("die");
    expect(v.card?.kind).toBe("loot");
    expect(v.card?.heading).toBe("Bug demon slain");
    expect(v.actors.find((a) => a.id === `${S}/sonnet-1`)?.pose).toBe("cheer");
    run(st, 2);
    expect(st.view().bosses).toBeUndefined();
  });

  it("agent hits never take it below 10 percent", () => {
    const st = mk();
    st.apply(ci(false));
    run(st, 6);
    for (let i = 0; i < 80; i++) {
      st.apply(started("lead"));
      run(st, 0.1);
    }
    run(st, 1);
    const hp = st.view().bosses?.[0]?.hp ?? 0;
    expect(hp).toBeGreaterThanOrEqual(0.1);
    expect(hp).toBeLessThan(0.5);
    // viewers can wear it down further, but never kill it
    for (let i = 0; i < 60; i++) {
      st.apply(attack());
      run(st, 0.7);
    }
    const low = st.view().bosses?.[0];
    expect(low?.state).toBe("fight");
    expect(low?.hp).toBeGreaterThan(0);
    expect(low?.hp).toBeLessThan(0.1);
  });

  it("a viewer attack flies in and hits the weakest demon", () => {
    const st = mk();
    st.apply(ci(false));
    run(st, 6);
    st.apply(attack());
    const e = st.view().effects.find((x) => x.kind === "attack");
    expect(e && e.kind === "attack" && e.big).toBe(true);
    run(st, 0.7);
    expect(st.view().bosses?.[0]?.hp).toBeLessThan(1);
  });

  it("with no demon a viewer attack hits the training dummy with a poof", () => {
    const st = mk();
    st.apply(attack());
    const e = st.view().effects.find((x) => x.kind === "attack");
    expect(e && e.kind === "attack" && e.toX).toBe(PROPS.dummy.x);
    run(st, 0.7);
    const poof = st.view().effects.find((x) => x.kind === "poof");
    expect(poof && poof.kind === "poof" && poof.x).toBe(PROPS.dummy.x);
  });

  it("survives a reload through the memory", () => {
    const st = mk();
    st.apply(ci(false));
    run(st, 6);
    st.apply(attack());
    run(st, 1);
    const m = st.memory();
    expect(m?.bosses?.[0]?.project).toBe(P);
    const hp = m?.bosses?.[0]?.hp ?? 0;
    const again = createStage({ project: P, ...(m ? { memory: JSON.parse(JSON.stringify(m)) } : {}) });
    again.apply({ type: "snapshot", ts: T0, delay: 0, projects: [{ id: P, label: "Demo", theme: "forge", goals: [] }], sessions: [] } as unknown as StreamEvent);
    const b = again.view().bosses?.[0];
    expect(b?.state).toBe("fight");
    expect(Math.round((b?.hp ?? 0) * 100)).toBe(hp);
  });
});

describe("rule 35: ranks", () => {
  it("thresholds", () => {
    expect(RANK_DEEDS).toEqual([0, 25, 75, 200, 500]);
    expect([0, 24, 25, 74, 75, 199, 200, 499, 500].map(rankFor)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4]);
  });

  it("an agent ranks up with a burst and a fixed bubble; the lead never ranks", () => {
    const st = mk();
    for (let i = 0; i < 24; i++) st.apply(started("sonnet-1"));
    st.apply(started("lead"));
    expect(st.view().actors.find((a) => a.id === `${S}/sonnet-1`)?.rank).toBeUndefined();
    st.apply(started("sonnet-1"));
    const v = st.view();
    const a = v.actors.find((x) => x.id === `${S}/sonnet-1`);
    expect(a?.rank).toBe(1);
    expect(a?.bubble).toEqual({ kind: "say", text: "Rank up: Journeyman" });
    expect(v.effects.some((e) => e.kind === "rankup")).toBe(true);
    expect(v.actors.find((x) => x.lead)?.rank).toBeUndefined();
    for (let i = 0; i < 480; i++) st.apply(started("lead"));
    expect(st.view().actors.find((x) => x.lead)?.rank).toBeUndefined();
  });
});

describe("rule 34: camera", () => {
  const merged = (): StreamEvent => ({ type: "pr.merged", ...base(), number: 1 } as unknown as StreamEvent);

  it("zooms on a merge up to 1.5 and returns to the full view", () => {
    const st = mk();
    st.apply(merged());
    run(st, 1);
    expect(st.view().camera?.zoom).toBeCloseTo(1.5, 5);
    run(st, 4.5);
    expect(st.view().camera).toBeUndefined();
  });

  it("at most 2 zooms per 30 s", () => {
    const st = mk();
    let zooms = 0;
    let was = false;
    for (let i = 0; i < 25 * 30; i++) {
      if (i % 150 === 0) st.apply(merged());
      st.step(DT);
      const on = st.view().camera !== undefined;
      if (on && !was) zooms++;
      was = on;
    }
    expect(zooms).toBe(2);
    run(st, 10);
    st.apply(merged());
    run(st, 0.1);
    expect(st.view().camera).toBeDefined();
  });

  it("none while the hall is paused", () => {
    const st = mk();
    st.apply({ type: "gate.paused", ts: T0 } as unknown as StreamEvent);
    st.apply(merged());
    run(st, 1);
    expect(st.view().camera).toBeUndefined();
  });

  it("a waiting zoom runs after the first (at most one waits)", () => {
    const st = mk();
    st.apply(merged());
    run(st, 2);
    st.apply(merged());
    st.apply(merged());
    run(st, 2.8);
    expect(st.view().camera).toBeDefined(); // the second began at 4.6 s
    run(st, 5);
    expect(st.view().camera).toBeUndefined(); // only one was kept
  });

  it("a boss kill cuts in at once and clears what waits", () => {
    const st = mk();
    st.apply(merged());
    run(st, 1);
    st.apply(ci(false)); // arrival waits
    st.apply(ci(true)); // the kill wins
    run(st, 0.5);
    const cam = st.view().camera;
    expect(cam).toBeDefined();
    run(st, 5.5); // the kill zoom (4.6 s) has ended and nothing waited
    expect(st.view().camera).toBeUndefined();
  });
});

describe("rule 33: polish", () => {
  it("the ticker tells of the demon instead of the bare CI result", () => {
    const st = mk();
    st.apply(ci(false));
    expect(st.view().hud.ticker[0]?.text).toBe("Bug demon in demo's hall! !attack to help");
    expect(st.view().hud.ticker[0]?.icon).toBe("demon");
    run(st, 7);
    st.apply(ci(true));
    expect(st.view().hud.ticker[0]?.text).toBe("Bug demon slain in demo's hall");
    expect(st.view().hud.ticker[0]?.icon).toBe("swords");
    st.apply(ci(true));
    expect(st.view().hud.ticker[0]?.text).toBe("CI passed");
  });

  it("resting figures step aside from the demon's place", () => {
    const st = mk();
    for (let i = 1; i <= 12; i++) st.apply({ type: "agent.spawned", ...base(), agent: `sonnet-${i}`, model: "sonnet", kind: "general", depth: 1 });
    run(st, 12);
    st.apply(ci(false));
    run(st, 4.5); // it has arrived and is still at its home
    const boss = st.view().bosses?.[0];
    expect(boss?.state).toBe("fight");
    for (const a of st.view().actors) {
      if (a.pose === "stand" && a.y > 268) expect(Math.abs(a.x - (boss?.x ?? 320))).toBeGreaterThanOrEqual(50);
    }
  });

  it("the demon roams inside the floor bounds, facing where it walks", () => {
    const st = mk();
    st.apply(ci(false));
    run(st, 6);
    const seen = new Set<number>();
    let walked = 0;
    for (let i = 0; i < 60 * 30; i++) {
      st.step(DT);
      const b = st.view().bosses?.[0];
      if (!b) continue;
      seen.add(Math.round(b.x / 10));
      expect(b.x).toBeGreaterThanOrEqual(70);
      expect(b.x).toBeLessThanOrEqual(570);
      expect(b.y).toBeGreaterThanOrEqual(286);
      expect(b.y).toBeLessThanOrEqual(302);
      if (b.walking) walked++;
    }
    expect(seen.size).toBeGreaterThan(8);
    expect(walked).toBeGreaterThan(60);
  });

  it("a viewer bolt homes in on the moving demon and it staggers back", () => {
    const st = mk();
    st.apply(ci(false));
    run(st, 6);
    for (let i = 0; i < 20 * 30 && !st.view().bosses?.[0]?.walking; i++) st.step(DT);
    st.apply(attack());
    st.step(DT);
    const early = st.view().effects.find((e) => e.kind === "attack");
    run(st, 0.4);
    const b = st.view().bosses?.[0];
    const late = st.view().effects.find((e) => e.kind === "attack");
    expect(early && early.kind === "attack" && late && late.kind === "attack" && late.toX !== early.toX).toBe(true);
    expect(late && late.kind === "attack" && Math.abs(late.toX - (b?.x ?? 0)) < 1).toBe(true);
  });

  it("it startles figures nearby with a fixed bubble and they hop", () => {
    const st = mk();
    for (let i = 1; i <= 12; i++) st.apply({ type: "agent.spawned", ...base(), agent: `sonnet-${i}`, model: "sonnet", kind: "general", depth: 1 });
    run(st, 12);
    st.apply(ci(false));
    let startled = false;
    let hopped = false;
    for (let i = 0; i < 150 * 30; i++) {
      st.step(DT);
      const v = st.view();
      if (v.actors.some((a) => a.bubble?.kind === "say" && a.bubble.text === "!")) startled = true;
      if (v.actors.some((a) => a.bubble?.kind === "say" && a.bubble.text === "!" && a.y < 290 + 1 && a.y !== Math.round(a.y))) hopped = true;
    }
    expect(startled).toBe(true);
    expect(hopped).toBe(true);
  });
});
