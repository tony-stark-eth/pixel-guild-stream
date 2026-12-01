import { describe, expect, it } from "vitest";
import type { StreamEvent } from "../../src/events.ts";
import { LEAD_HOMES, STATIONS } from "../../web/src/layout.ts";
import type { Stage } from "../../web/src/stage/api.ts";
import { createDirector } from "../../web/src/stage/director.ts";
import { createStage } from "../../web/src/stage/index.ts";
import type { ActorView } from "../../web/src/view.ts";

const T0 = Date.UTC(2026, 0, 1, 9, 5);
const DT = 1 / 30;

type Ev = StreamEvent;
const proj = (id: string, label: string, goals: { text: string; due?: string }[] = [], short?: string) => ({ id, label, theme: "forge", goals, ...(short ? { short } : {}) });

function snapshot(
  projects: ReturnType<typeof proj>[],
  sessions: { session: string; project: string; agents?: string[] }[],
): Ev {
  return {
    type: "snapshot",
    ts: T0,
    paused: false,
    projects,
    sessions: sessions.map((s) => ({
      session: s.session,
      project: s.project,
      state: "active" as const,
      agents: (s.agents ?? ["lead"]).map((a) => ({
        agent: a,
        model: (a === "lead" ? "fable" : "sonnet") as "fable" | "sonnet",
        kind: (a === "lead" ? "lead" : "general") as "lead" | "general",
        depth: a === "lead" ? 0 : 1,
      })),
    })),
  };
}
const spawn = (project: string, session: string, agent: string): Ev => ({
  type: "agent.spawned", ts: T0, project, session, agent, model: "sonnet", kind: "general", depth: 1, parent: "lead",
});
const tool = (project: string, session: string, agent: string, call: string, file?: string): Ev => ({
  type: "tool.started", ts: T0, project, session, agent, call, tool: "run", ...(file ? { file } : {}),
});
function run(st: Stage, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 30); i++) st.step(DT);
}
function mk(): Stage {
  const st = createStage({ shared: true });
  st.setLink("live");
  st.apply(snapshot([], [])); // the first snapshot opens the doors (rule 32); these tests want the hall as it is
  return st;
}
const twoProjects = () =>
  snapshot([proj("a", "Alpha"), proj("b", "Beta")], [
    { session: "s1", project: "a" },
    { session: "s2", project: "b" },
  ]);
const byId = (st: Stage, id: string): ActorView | undefined => st.view().actors.find((a) => a.id === id);

describe("rule 26: teams", () => {
  it("shows two projects at once, with different teams", () => {
    const st = mk();
    st.apply(twoProjects());
    st.apply(spawn("a", "s1", "sonnet-1"));
    st.apply(spawn("b", "s2", "sonnet-2"));
    run(st, 0.5);
    expect(byId(st, "s1/lead")?.team).toBe(0);
    expect(byId(st, "s2/lead")?.team).toBe(1);
    expect(byId(st, "s1/sonnet-1")?.team).toBe(0);
    expect(byId(st, "s2/sonnet-2")?.team).toBe(1);
  });

  it("numbers projects by snapshot order, else by first appearance, modulo the colours", () => {
    const st = mk();
    st.apply({ type: "session.started", ts: T0, project: "x", session: "s7" });
    st.apply(snapshot([proj("y", "Why"), proj("x", "Ex")], []));
    const roster = st.view().hud.roster!;
    expect(roster.map((r) => [r.label, r.team])).toEqual([["Ex", 0], ["Why", 1]]);
    const many = mk();
    for (let i = 0; i < 7; i++) many.apply({ type: "session.started", ts: T0, project: `p${i}`, session: `s${i}` });
    expect(many.view().hud.roster!.map((r) => r.team)).toEqual([0, 1, 2, 3, 4, 5, 0]);
  });

  it("the single-project stage has neither team nor roster", () => {
    const st = createStage({ project: "a" });
    st.setLink("live");
    st.apply({ type: "session.started", ts: T0, project: "a", session: "s1" });
    const v = st.view();
    expect(v.actors[0]?.team).toBeUndefined();
    expect(v.hud.roster).toBeUndefined();
    expect(v.hud.ticker.every((l) => l.team === undefined)).toBe(true);
  });
});

describe("rule 26: lead tags and places", () => {
  it("the lead's tag is the project label, cut to 20 characters", () => {
    const st = mk();
    st.apply(snapshot([proj("a", "Alpha"), proj("b", "A very long project label indeed")], [
      { session: "s1", project: "a" },
      { session: "s2", project: "b" },
    ]));
    expect(byId(st, "s1/lead")?.label).toBe("Alpha");
    const long = byId(st, "s2/lead")!.label;
    expect([...long]).toHaveLength(20);
    expect(long.endsWith("…")).toBe(true);
    expect("A very long project label indeed".startsWith(long.slice(0, 19))).toBe(true);
  });

  it("agents keep their guild names", () => {
    const st = mk();
    st.apply(twoProjects());
    st.apply(spawn("a", "s1", "sonnet-1"));
    expect(byId(st, "s1/sonnet-1")?.label).toMatch(/^Artisan [A-Z][a-z]+$/);
  });

  it("a lead without a snapshot label is the Guildmaster until the snapshot comes", () => {
    const st = mk();
    st.apply({ type: "session.started", ts: T0, project: "a", session: "s1" });
    expect(byId(st, "s1/lead")?.label).toBe("Guildmaster");
    st.apply(snapshot([proj("a", "Alpha")], [{ session: "s1", project: "a" }]));
    expect(byId(st, "s1/lead")?.label).toBe("Alpha");
  });

  it("leads stand at the guild table, the spot by team index, up to six", () => {
    const st = mk();
    const ids = ["a", "b", "c", "d", "e", "f"];
    st.apply(snapshot(ids.map((i) => proj(i, i.toUpperCase())), ids.map((i, n) => ({ session: `s${n}`, project: i }))));
    const spots = ids.map((_, n) => byId(st, `s${n}/lead`)!);
    spots.forEach((a, n) => expect({ x: a.x, y: a.y }).toEqual(LEAD_HOMES[n]));
    expect(new Set(spots.map((a) => `${a.x},${a.y}`)).size).toBe(6);
  });

  it("agents of a lead report to it, not to the desk", () => {
    const st = mk();
    const ids = ["a", "b"];
    st.apply(snapshot(ids.map((i) => proj(i, i)), ids.map((i, n) => ({ session: `s${n}`, project: i }))));
    st.apply(spawn("b", "s1", "sonnet-1"));
    const home = LEAD_HOMES[1]!;
    let near = false;
    run(st, 8);
    st.apply({ type: "agent.finished", ts: T0, project: "b", session: "s1", agent: "sonnet-1", ok: true });
    for (let i = 0; i < 300; i++) {
      st.step(DT);
      const a = byId(st, "s1/sonnet-1");
      if (a && Math.abs(a.x - (home.x + 16)) < 0.5 && Math.abs(a.y - home.y) < 0.5) near = true;
    }
    expect(near).toBe(true);
  });
});

describe("rule 26: HUD", () => {
  it("has a fixed title, the goals of all projects by date, and sums for the counters", () => {
    const st = mk();
    st.apply(snapshot(
      [proj("a", "Alpha", [{ text: "Late", due: "2026-09-01" }, { text: "Someday" }]), proj("b", "Beta", [{ text: "Early", due: "2026-03-01" }])],
      [{ session: "s1", project: "a" }, { session: "s2", project: "b" }],
    ));
    const hud = st.view().hud;
    expect(hud.title).toBe("Adventurers' Guild");
    expect(hud.goals.map((g) => g.text)).toEqual(["Early", "Late", "Someday"]);
    st.apply({ type: "tool.finished", ts: T0, project: "a", session: "s1", agent: "lead", call: "c1", ok: true });
    st.apply({ type: "tool.finished", ts: T0, project: "b", session: "s2", agent: "lead", call: "c2", ok: true });
    st.apply({ type: "commit.pushed", ts: T0, project: "a", count: 3 });
    st.apply({ type: "commit.pushed", ts: T0, project: "b", count: 2 });
    st.apply({ type: "pr.merged", ts: T0, project: "b", number: 1 });
    expect(st.view().hud.counters).toEqual([
      { label: "Deeds", value: 2 },
      { label: "Agents", value: 2 },
      { label: "Commits", value: 5 },
      { label: "PRs", value: 1 },
    ]);
  });

  it("the roster has levels 0 to 3 and they fade with a half-life of 45 s", () => {
    const st = mk();
    st.apply(twoProjects());
    const level = (label: string) => st.view().hud.roster!.find((r) => r.label === label)!.level;
    expect(level("Alpha")).toBe(0);
    st.apply(tool("a", "s1", "lead", "c1"));
    expect(level("Alpha")).toBe(1); // 1
    for (let i = 2; i <= 5; i++) st.apply(tool("a", "s1", "lead", `c${i}`));
    expect(level("Alpha")).toBe(2); // 5
    for (let i = 6; i <= 15; i++) st.apply(tool("a", "s1", "lead", `c${i}`));
    expect(level("Alpha")).toBe(3); // 15
    expect(level("Beta")).toBe(0);
    run(st, 45); // 7.5
    expect(level("Alpha")).toBe(2);
    run(st, 90); // 1.9
    expect(level("Alpha")).toBe(1);
    run(st, 60); // 0.7
    expect(level("Alpha")).toBe(0);
  });

  it("the roster counts the figures of each project, leads included", () => {
    const st = mk();
    st.apply(twoProjects());
    st.apply(spawn("a", "s1", "sonnet-1"));
    st.apply(spawn("a", "s1", "sonnet-2"));
    expect(st.view().hud.roster!.map((r) => r.agents)).toEqual([3, 1]);
  });

  it("ticker lines and the card carry the team; the card names the project", () => {
    const st = mk();
    st.apply(twoProjects());
    st.apply({ type: "commit.pushed", ts: T0, project: "b", count: 1 });
    st.apply({ type: "pr.merged", ts: T0, project: "b", number: 7, title: "Add things" });
    const v = st.view();
    expect(v.hud.ticker[0]?.team).toBe(1);
    expect(v.card).toMatchObject({ kind: "merged", team: 1, heading: "Quest complete · Beta" });
    st.apply({ type: "gate.paused", ts: T0, reason: "manual" });
    expect(st.view().hud.ticker[0]?.team).toBeUndefined();
  });

  it("only the project's figures cheer for its merge", () => {
    const st = mk();
    st.apply(twoProjects());
    st.apply({ type: "pr.merged", ts: T0, project: "b", number: 7 });
    run(st, 0.1);
    expect(byId(st, "s2/lead")?.pose).toBe("cheer");
    expect(byId(st, "s1/lead")?.pose).not.toBe("cheer");
  });
});

describe("rule 26: crowd", () => {
  it("draws at most 18, every lead, and shares the rest round the teams", () => {
    const st = mk();
    const ids = ["a", "b", "c"];
    st.apply(snapshot(ids.map((i) => proj(i, i)), ids.map((i, n) => ({ session: `s${n}`, project: i }))));
    for (let i = 1; i <= 30; i++) {
      st.apply(spawn("a", "s0", `sonnet-${i}`));
      run(st, 0.05);
    }
    for (let i = 31; i <= 33; i++) st.apply(spawn("b", "s1", `sonnet-${i}`));
    st.apply(spawn("c", "s2", "sonnet-34"));
    run(st, 0.1);
    const v = st.view();
    expect(v.actors.length).toBe(18);
    for (let n = 0; n < 3; n++) expect(byId(st, `s${n}/lead`)).toBeDefined();
    expect(v.actors.filter((a) => a.team === 1).length).toBe(4); // lead + 3
    expect(v.actors.filter((a) => a.team === 2).length).toBe(2);
    expect(v.actors.filter((a) => a.team === 0).length).toBe(12);
    expect(v.hud.crowd).toBe(3 + 30 + 3 + 1 - 18);
  });
});

describe("rule 26: memory", () => {
  it("remembers as project '*' and takes only such a memory", () => {
    const st = mk();
    st.apply(twoProjects());
    st.apply({ type: "commit.pushed", ts: T0, project: "a", count: 4 });
    st.apply({ type: "pr.merged", ts: T0, project: "b", number: 1 });
    const m = st.memory()!;
    expect(m.project).toBe("*");
    expect(m.counters).toEqual([0, 2, 4, 1]);
    const again = createStage({ shared: true, memory: m });
    expect(again.view().hud.counters.map((c) => c.value)).toEqual([0, 2, 4, 1]);
    expect(again.view().hall.trophies).toBe(1);
    const single = createStage({ project: "a", memory: m });
    single.apply({ type: "session.started", ts: T0, project: "a", session: "s1" });
    expect(single.view().hud.counters.map((c) => c.value)).toEqual([0, 1, 0, 0]);
    const other = createStage({ shared: true, memory: { ...m, project: "a" } });
    expect(other.view().hud.counters.map((c) => c.value)).toEqual([0, 0, 0, 0]);
    expect(createStage({ shared: true }).memory()).toBeNull();
  });
});

describe("rule 26: reload", () => {
  it("does not count the figures of the snapshot again", () => {
    const first = mk();
    first.apply(twoProjects());
    const m = first.memory()!;
    expect(m.counters[1]).toBe(2);
    const again = createStage({ shared: true, memory: m });
    again.setLink("live");
    again.apply(twoProjects());
    expect(again.view().actors).toHaveLength(2);
    expect(again.view().hud.counters[1]?.value).toBe(2);
  });
});

describe("rule 26: director", () => {
  it("shared (the default) keeps one hall with both projects and never draws a curtain", () => {
    const d = createDirector();
    d.setLink("live");
    d.apply(twoProjects());
    for (let i = 0; i < 40; i++) d.apply(tool("a", "s1", "lead", `c${i}`));
    let curtain = false;
    for (let i = 0; i < 4000; i++) {
      d.step(DT);
      if (d.view().curtain !== undefined) curtain = true;
    }
    expect(curtain).toBe(false);
    expect(d.view().actors.map((a) => a.team).sort()).toEqual([0, 1]);
    expect(d.current()).toBe("*");
    expect(d.memories()).toHaveLength(1);
    expect(d.memories()[0]?.project).toBe("*");
  });

  it("tour behaves as before: halls change behind a curtain", () => {
    const d = createDirector({ mode: "tour" });
    d.setLink("live");
    d.apply(twoProjects());
    for (let i = 0; i < 4000; i++) {
      d.step(DT);
      if (i % 50 === 0) d.apply(tool("b", "s2", "lead", `d${i}`));
    }
    expect(d.current()).toBe("b");
    expect(d.view().hud.roster).toBeUndefined();
  });

  it("a pinned project ignores the mode", () => {
    const d = createDirector({ project: "a", mode: "shared" });
    d.apply(twoProjects());
    expect(d.current()).toBe("a");
    expect(d.view().hud.roster).toBeUndefined();
  });
});

describe("rule 30: order in the crowd", () => {
  it("leads sit together at the guild table, the spot by team index", () => {
    const st = mk();
    const ids = ["a", "b", "c", "d", "e"];
    st.apply(snapshot(ids.map((i) => proj(i, i)), ids.map((i, n) => ({ session: `s${n}`, project: i }))));
    run(st, 0.1);
    ids.forEach((_, n) => {
      const a = byId(st, `s${n}/lead`)!;
      expect({ x: a.x, y: a.y }).toEqual(LEAD_HOMES[n]);
      expect(a.team).toBe(n);
    });
    // a second session of project b takes the next free spot, not b's
    st.apply({ type: "session.started", ts: T0, project: "b", session: "s9" });
    const second = byId(st, "s9/lead")!;
    run(st, 9);
    const after = byId(st, "s9/lead")!;
    expect(second).toBeDefined();
    expect({ x: after.x, y: after.y }).toEqual(LEAD_HOMES[5]);
  });

  it("idle figures spread over the whole hall, deterministically", () => {
    const build = () => {
      const st = mk();
      const ids = ["a", "b", "c"];
      st.apply(snapshot(ids.map((i) => proj(i, i)), ids.map((i, n) => ({ session: `s${n}`, project: i }))));
      for (let i = 1; i <= 12; i++) st.apply(spawn(ids[i % 3]!, `s${i % 3}`, `sonnet-${i}`));
      run(st, 12);
      return st.view().actors.filter((a) => !a.lead && a.pose !== "sit").map((a) => `${a.id}:${a.x},${a.y}`);
    };
    const first = build();
    expect(build()).toEqual(first);
    const xs = first.map((s) => Number(s.split(":")[1]!.split(",")[0]));
    expect(xs.length).toBeGreaterThanOrEqual(6);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(300);
    expect(new Set(first.map((s) => s.split(":")[1])).size).toBe(first.length); // no two on one spot
  });

  it("name tags fade after 8 s without action and come back when the figure acts", () => {
    const st = mk();
    st.apply(snapshot([proj("a", "Alpha")], [{ session: "s1", project: "a", agents: ["lead", "sonnet-1"] }]));
    run(st, 4);
    expect(byId(st, "s1/sonnet-1")?.tagAlpha).toBe(1);
    run(st, 12);
    const quiet = byId(st, "s1/sonnet-1")!;
    expect(["sit", "stand", "sleep"]).toContain(quiet.pose);
    expect(quiet.tagAlpha).toBe(0);
    expect(byId(st, "s1/lead")?.tagAlpha).toBe(1); // leads never fade
    st.apply(tool("a", "s1", "sonnet-1", "c1"));
    run(st, 0.4);
    expect(byId(st, "s1/sonnet-1")?.tagAlpha).toBe(1);
  });

  it("the roster carries the short name when the snapshot gives one", () => {
    const st = mk();
    st.apply(snapshot([proj("a", "TCG Scanner Pro Edition", [], "TCG"), proj("b", "Beta")], [{ session: "s1", project: "a" }]));
    const roster = st.view().hud.roster!;
    expect(roster[0]).toMatchObject({ label: "TCG Scanner Pro Edition", short: "TCG" });
    expect(roster[1]?.short).toBeUndefined();
  });
});
