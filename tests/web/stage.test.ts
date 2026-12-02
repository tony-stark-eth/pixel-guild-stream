import { describe, expect, it } from "vitest";
import type { StreamEvent, ToolKind } from "../../src/events.ts";
import { CRITTERS, REST, STATIONS } from "../../web/src/layout.ts";
import type { Stage, StageMemory } from "../../web/src/stage/api.ts";
import { createStage } from "../../web/src/stage/index.ts";
import type { ActorView, EffectView, StationId } from "../../web/src/view.ts";
import { EFFECT_SECONDS, ITEM_FOR_TOOL, STATION_FOR_TOOL } from "../../web/src/view.ts";
import { COMMIT_JOKES_SHORT } from "../../src/fun/commit-jokes.ts";
import { DREAMS, NAMES, SAY } from "../../web/src/stage/strings.ts";
import { expectInvariants } from "./invariants.ts";

const P = "demo";
const S = "s1";
const T0 = Date.UTC(2026, 0, 1, 9, 5);
const DT = 1 / 30;

let callN = 0;
const base = () => ({ ts: T0, project: P, session: S });

function spawned(agent: string, parent: string | undefined = undefined, kind: "general" | "explore" = "general"): StreamEvent {
  const model = agent.split("-")[0] as "sonnet";
  return { type: "agent.spawned", ...base(), agent, model, kind, depth: 1, ...(parent ? { parent } : {}) };
}
function started(agent: string, tool: ToolKind, file?: string, call = `c${++callN}`): StreamEvent {
  return { type: "tool.started", ...base(), agent, call, tool, ...(file ? { file } : {}) };
}
function finished(agent: string, call: string, ok: boolean | null = true): StreamEvent {
  return { type: "tool.finished", ...base(), agent, call, ok };
}
function mk(opts: Parameters<typeof createStage>[0] = {}): Stage {
  const st = createStage({ project: P, ...opts });
  st.setLink("live");
  st.apply({ type: "session.started", ...base() });
  return st;
}
function run(st: Stage, seconds: number, each?: () => void): void {
  for (let i = 0; i < Math.round(seconds * 30); i++) {
    st.step(DT);
    each?.();
  }
}
const actor = (st: Stage, agent: string): ActorView | undefined => st.view().actors.find((a) => a.id === `${S}/${agent}`);
const near = (a: ActorView | undefined, p: { x: number; y: number }): boolean =>
  !!a && Math.abs(a.x - p.x) < 0.5 && Math.abs(a.y - p.y) < 0.5;
const slotsOf = (id: StationId) => STATIONS[id].slots;
const atStation = (a: ActorView | undefined, id: StationId): boolean => slotsOf(id).some((p) => near(a, p));
const effect = (st: Stage, kind: EffectView["kind"]) => st.view().effects.find((e) => e.kind === kind);

describe("rule 1: arrival", () => {
  it("a first event makes the agent appear at the door and fade in", () => {
    const st = mk();
    st.apply(spawned("sonnet-1"));
    const a = actor(st, "sonnet-1");
    expect(a).toBeDefined();
    expect(near(a, slotsOf("door")[0]!)).toBe(true);
    expect(a?.alpha).toBe(0);
    expect(effect(st, "poof")).toBeDefined();
    run(st, 0.5);
    expect(actor(st, "sonnet-1")?.alpha).toBe(1);
  });

  it("creates an unknown agent lazily from the ref prefix", () => {
    const st = mk();
    st.apply(started("haiku-7", "read"));
    const a = actor(st, "haiku-7");
    expect(a?.label).toMatch(/^Artisan [A-Z][a-z]+$/);
    expect(a?.look).toEqual({ model: "haiku", kind: "general", variant: 7 });
    expect(st.view().hud.counters[1]?.value).toBe(2); // lead + haiku-7
  });

  it("the lead is named after its model and has variant 0", () => {
    const st = mk();
    expect(actor(st, "lead")?.label).toBe("Guildmaster");
    st.apply({ type: "agent.spawned", ...base(), agent: "lead", model: "fable", kind: "lead", depth: 0 });
    const lead = actor(st, "lead");
    expect(lead?.label).toBe("Guildmaster");
    expect(lead?.lead).toBe(true);
    expect(lead?.look.variant).toBe(0);
  });
});

describe("rule 3: work", () => {
  it("goes to the station of each tool kind and holds the matching item", () => {
    const tools: ToolKind[] = ["read", "search", "write", "run", "test", "build", "git", "container", "web", "delegate", "message", "other"];
    const st = mk();
    tools.forEach((tool, i) => st.apply(started(`sonnet-${i + 1}`, tool)));
    run(st, 16);
    tools.forEach((tool, i) => {
      const a = actor(st, `sonnet-${i + 1}`);
      expect(a?.pose, tool).toBe("work");
      expect(a?.item, tool).toBe(ITEM_FOR_TOOL[tool]);
      expect(atStation(a, STATION_FOR_TOOL[tool]), tool).toBe(true);
    });
  });

  it("works at least 3 s even if the call finished before arrival", () => {
    const st = mk();
    st.apply(started("sonnet-1", "read", undefined, "cx"));
    st.apply(finished("sonnet-1", "cx"));
    let guard = 0;
    while (actor(st, "sonnet-1")?.pose !== "work" && guard++ < 600) st.step(DT);
    expect(actor(st, "sonnet-1")?.pose).toBe("work");
    run(st, 2.8);
    expect(actor(st, "sonnet-1")?.pose).toBe("work");
    run(st, 0.4);
    expect(actor(st, "sonnet-1")?.pose).not.toBe("work");
  });

  it("another call at the same station only extends the stay", () => {
    const st = mk();
    st.apply(started("sonnet-1", "read", undefined, "a"));
    st.apply(finished("sonnet-1", "a"));
    let guard = 0;
    while (actor(st, "sonnet-1")?.pose !== "work" && guard++ < 600) st.step(DT);
    run(st, 2);
    st.apply(started("sonnet-1", "search", undefined, "b"));
    st.apply(finished("sonnet-1", "b"));
    const spot = { x: actor(st, "sonnet-1")!.x, y: actor(st, "sonnet-1")!.y };
    run(st, 2.5);
    expect(actor(st, "sonnet-1")?.pose).toBe("work");
    expect(actor(st, "sonnet-1")?.item).toBe("lens");
    expect(near(actor(st, "sonnet-1"), spot)).toBe(true);
    run(st, 1);
    expect(actor(st, "sonnet-1")?.pose).not.toBe("work");
  });

  it("the latest target wins while walking", () => {
    const st = mk();
    st.apply(started("sonnet-1", "read"));
    run(st, 0.2);
    st.apply(started("sonnet-1", "write"));
    const workSpots: ActorView[] = [];
    run(st, 15, () => {
      const a = actor(st, "sonnet-1");
      if (a?.pose === "work") workSpots.push(a);
    });
    expect(workSpots.length).toBeGreaterThan(0);
    expect(workSpots.every((a) => atStation(a, "forge"))).toBe(true);
  });

  it("during the minimum dwell only the newest next target is remembered", () => {
    const st = mk();
    st.apply(started("sonnet-1", "read"));
    let guard = 0;
    while (actor(st, "sonnet-1")?.pose !== "work" && guard++ < 600) st.step(DT);
    st.apply(started("sonnet-1", "write"));
    st.apply(started("sonnet-1", "test"));
    const spots: ActorView[] = [];
    run(st, 15, () => {
      const a = actor(st, "sonnet-1");
      if (a?.pose === "work") spots.push(a);
    });
    expect(spots.some((a) => atStation(a, "forge"))).toBe(false);
    expect(atStation(actor(st, "sonnet-1"), "yard")).toBe(true);
  });

  it("stays at the station while a call is open", () => {
    const st = mk();
    st.apply(started("sonnet-1", "read", undefined, "long"));
    run(st, 30);
    expect(actor(st, "sonnet-1")?.pose).toBe("work");
    st.apply(finished("sonnet-1", "long"));
    run(st, 0.1);
    expect(actor(st, "sonnet-1")?.pose).not.toBe("work");
  });
});

describe("rule 2: handover", () => {
  it("a child with a parent visits the desk, takes a scroll and carries it to work", () => {
    const st = mk();
    st.apply(spawned("sonnet-1", "lead"));
    st.apply(started("sonnet-1", "read"));
    let sawCarryAtDesk = false;
    let sawCarryWalk = false;
    run(st, 15, () => {
      const a = actor(st, "sonnet-1");
      if (a?.pose === "carry" && near(a, slotsOf("desk")[1]!)) sawCarryAtDesk = true;
      else if (a?.pose === "carry") sawCarryWalk = true;
    });
    expect(sawCarryAtDesk).toBe(true);
    expect(sawCarryWalk).toBe(true);
    expect(atStation(actor(st, "sonnet-1"), "library")).toBe(true);
    expect(actor(st, "sonnet-1")?.pose).toBe("work");
  });

  it("with more than three spawns in two seconds only the first three detour", () => {
    const st = mk();
    for (let i = 1; i <= 5; i++) {
      st.apply(spawned(`sonnet-${i}`, "lead"));
      st.apply(started(`sonnet-${i}`, "read"));
    }
    run(st, 2);
    const working = [1, 2, 3, 4, 5].filter((i) => actor(st, `sonnet-${i}`)?.pose === "work");
    expect(working).toEqual([4, 5]);
    run(st, 12);
    expect([1, 2, 3, 4, 5].every((i) => actor(st, `sonnet-${i}`)?.pose === "work")).toBe(false); // library has 4 slots
    expect(st.view().hall.stations.library.active).toBe(4);
    expect(st.view().hall.stations.library.overflow).toBe(1);
  });
});

describe("rule 4 and 5: bubbles", () => {
  it("shows the file name for 2.5 s at the slot", () => {
    const st = mk();
    st.apply(started("sonnet-1", "read", "src/planner/tree.ts"));
    let guard = 0;
    while (actor(st, "sonnet-1")?.pose !== "work" && guard++ < 600) st.step(DT);
    expect(actor(st, "sonnet-1")?.bubble).toEqual({ kind: "file", text: "src/planner/tree.ts" });
    run(st, 2.3);
    expect(actor(st, "sonnet-1")?.bubble).toEqual({ kind: "file", text: "src/planner/tree.ts" });
    run(st, 0.4);
    expect(actor(st, "sonnet-1")?.bubble).toBeNull();
  });

  it("a failed call shows a fail bubble for 1 s, a success shows none", () => {
    const st = mk();
    st.apply(started("sonnet-1", "run", undefined, "a"));
    st.apply(started("sonnet-2", "run", undefined, "b"));
    run(st, 10);
    st.apply(finished("sonnet-1", "a", false));
    st.apply(finished("sonnet-2", "b", true));
    expect(actor(st, "sonnet-1")?.bubble).toEqual({ kind: "fail" });
    expect(actor(st, "sonnet-2")?.bubble).toBeNull();
    run(st, 1.1);
    expect(actor(st, "sonnet-1")?.bubble).toBeNull();
  });
});

describe("rule 6: thinking", () => {
  it("shows a think bubble (or a thought) and the think pose for 1.5 to 4 s", () => {
    const st = mk();
    st.apply(spawned("sonnet-1"));
    st.apply(spawned("sonnet-2"));
    run(st, 7); // greetings are over
    st.apply({ type: "thinking", ...base(), agent: "sonnet-1", ms: 100 });
    st.apply({ type: "thinking", ...base(), agent: "sonnet-2", ms: 60000 });
    run(st, 0.1);
    for (const n of ["sonnet-1", "sonnet-2"]) {
      const b = actor(st, n)?.bubble;
      expect(b?.kind === "think" || (b?.kind === "say" && SAY.thought.includes(b.text as never))).toBe(true);
      expect(["think", "sit"]).toContain(actor(st, n)?.pose); // a seated agent keeps sitting
    }
    run(st, 1.6);
    expect(actor(st, "sonnet-1")?.pose).not.toBe("think");
    run(st, 2.6);
    expect(actor(st, "sonnet-1")?.bubble).toBeNull();
    expect(actor(st, "sonnet-2")?.bubble).toBeNull();
  });

  it("does not change the pose of a working agent", () => {
    const st = mk();
    st.apply(started("sonnet-1", "read", undefined, "k"));
    run(st, 10);
    st.apply({ type: "thinking", ...base(), agent: "sonnet-1" });
    run(st, 0.1);
    expect(actor(st, "sonnet-1")?.pose).toBe("work");
  });
});

describe("rule 7: idle", () => {
  it("the lead returns to desk slot 0 and stands", () => {
    const st = mk();
    st.apply(started("lead", "read", undefined, "k"));
    run(st, 10);
    expect(atStation(actor(st, "lead"), "library")).toBe(true);
    st.apply(finished("lead", "k"));
    run(st, 8);
    const lead = actor(st, "lead");
    expect(near(lead, slotsOf("desk")[0]!)).toBe(true);
    expect(lead?.pose).toBe("stand");
  });

  it("others sit at the table while seats are free, the rest stands", () => {
    const st = mk();
    for (let i = 1; i <= 6; i++) st.apply(spawned(`sonnet-${i}`));
    run(st, 15);
    const poses = [1, 2, 3, 4, 5, 6].map((i) => actor(st, `sonnet-${i}`)?.pose);
    expect(poses.filter((p) => p === "sit")).toHaveLength(4);
    expect(poses.filter((p) => p === "stand")).toHaveLength(2);
  });

  it("an agent with work evicts nothing it does not need: a sitter gives way at the table", () => {
    const st = mk();
    for (let i = 1; i <= 4; i++) st.apply(spawned(`sonnet-${i}`));
    run(st, 12);
    st.apply(started("sonnet-9", "other"));
    run(st, 12);
    expect(actor(st, "sonnet-9")?.pose).toBe("work");
    expect(atStation(actor(st, "sonnet-9"), "table")).toBe(true);
  });
});

describe("rule 8: full station", () => {
  it("hides agents that find no slot and counts them as overflow", () => {
    const st = mk();
    for (let i = 1; i <= 5; i++) st.apply(started(`sonnet-${i}`, "web", undefined, `w${i}`));
    run(st, 15);
    const v = st.view();
    expect(v.hall.stations.tower.active).toBe(3);
    expect(v.hall.stations.tower.overflow).toBe(2);
    expect(v.actors.filter((a) => a.id !== `${S}/lead`)).toHaveLength(3);
    // a freed slot is taken over
    st.apply(finished("sonnet-1", "w1"));
    run(st, 10);
    const w = st.view();
    expect(w.hall.stations.tower.overflow).toBe(1);
    expect(w.hall.stations.tower.active).toBe(3);
  });
});

describe("rule 9: crowd", () => {
  it("draws at most 16, prefers leads and agents with open calls, and counts the rest", () => {
    const st = mk();
    for (let i = 1; i <= 20; i++) {
      st.apply(spawned(`sonnet-${i}`));
      run(st, 0.1);
    }
    st.apply(started("sonnet-1", "read", undefined, "keep"));
    run(st, 0.1);
    const v = st.view();
    expect(v.actors).toHaveLength(16);
    expect(v.hud.crowd).toBe(5);
    expect(actor(st, "lead")).toBeDefined();
    expect(actor(st, "sonnet-1")).toBeDefined(); // oldest, but has an open call
    expect(actor(st, "sonnet-2")).toBeUndefined(); // oldest idle
    expect(actor(st, "sonnet-20")).toBeDefined(); // most recent
    expectInvariants(v);
  });
});

describe("rule 10: departure", () => {
  it("agent.finished: report at the desk with a bubble, then rest as a resident", () => {
    const st = mk();
    st.apply(spawned("sonnet-1"));
    run(st, 3);
    st.apply({ type: "agent.finished", ...base(), agent: "sonnet-1", ok: false });
    let reported = false;
    run(st, 10, () => {
      const a = actor(st, "sonnet-1");
      if (a && near(a, slotsOf("desk")[1]!) && a.bubble?.kind === "fail") reported = true;
    });
    expect(reported).toBe(true);
    const a = actor(st, "sonnet-1");
    expect(a?.pose).toBe("sit");
    expect(atStation(a, "table")).toBe(true);
    expect(st.view().hud.ticker[0]?.tone).toBe("bad");
  });

  it("rests at a spread REST point when the table is full", () => {
    const st = mk();
    for (let i = 1; i <= 10; i++) st.apply(spawned(`sonnet-${i}`));
    run(st, 12);
    const rest = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => actor(st, `sonnet-${i}`)!);
    expect(rest.filter((a) => a.pose === "sit")).toHaveLength(4);
    const standing = rest.filter((a) => a.pose === "stand");
    expect(standing).toHaveLength(6);
    expect(standing.filter((a) => REST.some((p) => near(a, p)))).toHaveLength(6);
    expect(new Set(standing.map((a) => `${a.x},${a.y}`)).size).toBe(6);
  });

  it("a silent agent becomes a resident after 90 s and stays", () => {
    const st = mk();
    st.apply(started("sonnet-1", "run", undefined, "open"));
    st.apply(spawned("sonnet-2"));
    run(st, 100);
    expect(actor(st, "sonnet-2")?.pose).toBe("sleep"); // at its seat, as a resident, dozing
    expect(atStation(actor(st, "sonnet-2"), "table")).toBe(true);
    expect(actor(st, "sonnet-1")?.pose).toBe("work"); // open call: not yet
  });

  it("the waiting times are divided by pace", () => {
    const st = mk({ pace: 10 });
    st.apply(spawned("sonnet-1"));
    run(st, 6);
    expect(actor(st, "sonnet-1")?.pose).toBe("sit");
    run(st, 5); // resident since 9 s, leaves after 60 s of rest at pace 10
    expect(actor(st, "sonnet-1")).toBeDefined();
    run(st, 62);
    expect(actor(st, "sonnet-1")).toBeUndefined();
  });

  it("an open call makes it a resident only after 15 minutes", () => {
    const st = mk();
    st.apply(started("sonnet-1", "run", undefined, "open"));
    run(st, 600);
    expect(actor(st, "sonnet-1")?.pose).toBe("work");
    run(st, 320);
    expect(actor(st, "sonnet-1")?.pose).not.toBe("work");
    expect(actor(st, "sonnet-1")).toBeDefined();
  });

  it("residents leave after 10 minutes of rest", () => {
    const st = mk();
    st.apply(spawned("sonnet-1"));
    run(st, 600);
    expect(actor(st, "sonnet-1")).toBeDefined();
    run(st, 100);
    expect(actor(st, "sonnet-1")).toBeUndefined();
  });

  it("with more than 8 residents the oldest walks to the door", () => {
    const st = mk();
    for (let i = 1; i <= 10; i++) {
      st.apply(spawned(`sonnet-${i}`));
      st.apply({ type: "agent.finished", ...base(), agent: `sonnet-${i}`, ok: true });
      run(st, 0.5);
    }
    run(st, 20);
    expect(actor(st, "sonnet-1")).toBeUndefined();
    expect(actor(st, "sonnet-2")).toBeUndefined();
    expect(actor(st, "sonnet-3")).toBeDefined();
    expect(actor(st, "sonnet-10")).toBeDefined();
  });

  it("any event turns a resident back into a worker", () => {
    const st = mk();
    st.apply(spawned("sonnet-1"));
    st.apply({ type: "agent.finished", ...base(), agent: "sonnet-1", ok: true });
    run(st, 12);
    expect(actor(st, "sonnet-1")?.pose).toBe("sit");
    st.apply(started("sonnet-1", "web", undefined, "w"));
    run(st, 12);
    expect(actor(st, "sonnet-1")?.pose).toBe("work");
    expect(atStation(actor(st, "sonnet-1"), "tower")).toBe(true);
  });

  it("residents have the lowest priority for the cap", () => {
    const st = mk();
    for (let i = 1; i <= 17; i++) {
      st.apply(spawned(`sonnet-${i}`));
      run(st, 0.1);
    }
    st.apply({ type: "agent.finished", ...base(), agent: "sonnet-17", ok: true });
    run(st, 0.1);
    expect(st.view().actors).toHaveLength(16);
    expect(actor(st, "sonnet-17")).toBeUndefined(); // newest, but a resident
    expect(actor(st, "sonnet-1")).toBeUndefined(); // oldest worker goes next
    expect(actor(st, "sonnet-2")).toBeDefined();
  });
});

describe("rule 11: messages", () => {
  it("a courier flies from sender to recipient, or to the door without recipient", () => {
    const st = mk();
    st.apply(started("sonnet-1", "read", undefined, "a"));
    st.apply(started("sonnet-2", "run", undefined, "b"));
    run(st, 12);
    const from = actor(st, "sonnet-1")!;
    const to = actor(st, "sonnet-2")!;
    st.apply({ type: "message.sent", ...base(), from: "sonnet-1", to: "sonnet-2" });
    const c = effect(st, "courier");
    expect(c).toMatchObject({ fromX: from.x, fromY: from.y, toX: to.x, toY: to.y });
    run(st, 2);
    st.apply({ type: "message.sent", ...base(), from: "sonnet-1", to: null });
    expect(effect(st, "courier")).toMatchObject({ toX: slotsOf("door")[0]!.x, toY: slotsOf("door")[0]!.y });
  });

  it("no effect when the sender is not in the picture", () => {
    const st = mk();
    st.apply({ type: "message.sent", ...base(), from: "sonnet-9", to: null });
    expect(effect(st, "courier")).toBeUndefined();
  });
});

describe("rule 12 and 13: orders and compaction", () => {
  it("an order pins a note (max 6), flies a scroll, and the lead visits the board", () => {
    const st = mk();
    run(st, 6);
    st.apply({ type: "order.received", ...base() });
    expect(st.view().hall.notes).toBe(1);
    expect(effect(st, "order")).toBeDefined();
    let atBoard = false;
    run(st, 6, () => {
      if (near(actor(st, "lead"), slotsOf("board")[0]!)) atBoard = true;
    });
    expect(atBoard).toBe(true);
    run(st, 6);
    expect(near(actor(st, "lead"), slotsOf("desk")[0]!)).toBe(true);
    for (let i = 0; i < 9; i++) st.apply({ type: "order.received", ...base() });
    expect(st.view().hall.notes).toBe(6);
  });

  it("compaction sends the lead to the desk to meditate for 4 s", () => {
    const st = mk();
    run(st, 8);
    st.apply({ type: "context.compacted", ...base() });
    run(st, 0.2);
    expect(actor(st, "lead")?.pose).toBe("meditate");
    run(st, 3.5);
    expect(actor(st, "lead")?.pose).toBe("meditate");
    run(st, 0.5);
    expect(actor(st, "lead")?.pose).not.toBe("meditate");
  });
});

describe("rule 14: GitHub", () => {
  it("commits and PRs roll the cart with a label", () => {
    const st = mk();
    st.apply({ type: "commit.pushed", ...base(), count: 3, branch: "main" });
    expect(effect(st, "cart")).toMatchObject({ label: "3 commits" });
    st.apply({ type: "pr.opened", ...base(), number: 12, title: "Add things" });
    expect(st.view().effects.filter((e) => e.kind === "cart").map((e) => (e as { label: string }).label)).toEqual(["3 commits", "PR #12"]);
  });

  it("a merge opens the chest, adds a trophy and everybody cheers for 1.5 s", () => {
    const st = mk();
    st.apply(started("sonnet-1", "run", undefined, "k"));
    run(st, 10);
    st.apply({ type: "pr.merged", ...base(), number: 12, title: "Add things" });
    expect(effect(st, "chest")).toMatchObject({ label: "PR #12" });
    expect(st.view().hall.trophies).toBe(1);
    run(st, 0.1);
    expect(actor(st, "sonnet-1")?.pose).toBe("cheer");
    run(st, 1.5);
    expect(actor(st, "sonnet-1")?.pose).toBe("work");
  });

  it("CI green cheers with a fanfare, CI red sounds the alarm", () => {
    const st = mk();
    st.apply({ type: "ci.finished", ...base(), ok: true });
    expect(effect(st, "fanfare")).toBeDefined();
    expect(actor(st, "lead")?.pose).toBe("cheer");
    st.apply({ type: "ci.finished", ...base(), ok: false });
    expect(effect(st, "alarm")).toBeDefined();
    expect(st.view().hud.ticker.map((l) => l.tone)).toEqual(["bad", "good"]);
  });
});

describe("effects", () => {
  const makers: Record<string, StreamEvent> = {
    order: { type: "order.received", ...base() },
    fanfare: { type: "ci.finished", ...base(), ok: true },
    alarm: { type: "ci.finished", ...base(), ok: false },
    chest: { type: "pr.merged", ...base(), number: 1 },
    cart: { type: "commit.pushed", ...base(), count: 1 },
  };
  for (const [kind, event] of Object.entries(makers)) {
    it(`${kind} is created with age 0 and removed after EFFECT_SECONDS`, () => {
      const st = mk();
      st.apply(event);
      const k = kind as EffectView["kind"];
      expect(effect(st, k)?.age).toBe(0);
      run(st, EFFECT_SECONDS[k] - 0.1);
      expect(effect(st, k)).toBeDefined();
      expect(effect(st, k)?.age).toBeGreaterThan(EFFECT_SECONDS[k] - 0.2);
      run(st, 0.2);
      expect(effect(st, k)).toBeUndefined();
    });
  }

  it("courier and poof are removed after their time", () => {
    const st = mk();
    st.apply(started("sonnet-1", "read", undefined, "k"));
    run(st, 10);
    st.apply({ type: "message.sent", ...base(), from: "sonnet-1", to: null });
    expect(effect(st, "courier")).toBeDefined();
    run(st, EFFECT_SECONDS.courier + 0.1);
    expect(effect(st, "courier")).toBeUndefined();
    expect(effect(st, "poof")).toBeUndefined();
  });
});

describe("rule 15: calm", () => {
  it("session.idle sets hall.idle and everybody without a call sits; session.active reverts", () => {
    const st = mk();
    st.apply(spawned("sonnet-1"));
    st.apply({ type: "session.idle", ...base() });
    expect(st.view().hall.idle).toBe(true);
    run(st, 6);
    expect(actor(st, "sonnet-1")?.pose).toBe("sleep");
    expect(atStation(actor(st, "sonnet-1"), "table")).toBe(true);
    st.apply({ type: "session.active", ...base() });
    expect(st.view().hall.idle).toBe(false);
  });

  it("session.ended sends everybody out", () => {
    const st = mk();
    st.apply(spawned("sonnet-1"));
    run(st, 3);
    st.apply({ type: "session.ended", ...base() });
    run(st, 10);
    expect(st.view().actors).toHaveLength(0);
  });
});

describe("snapshot delay", () => {
  it("reaches the HUD only when the snapshot carries it", () => {
    const st = mk();
    st.apply({ type: "snapshot", ts: T0, paused: false, projects: [], sessions: [] });
    expect(st.view().hud.delaySeconds).toBeUndefined();
    st.apply({ type: "snapshot", ts: T0, paused: false, projects: [], sessions: [], delay: 30 });
    expect(st.view().hud.delaySeconds).toBe(30);
  });
});

describe("rule 16: pause", () => {
  it("clears the hall at once on offline, pause and snapshot with paused", () => {
    const st = mk();
    st.apply(started("sonnet-1", "read"));
    run(st, 1);
    st.setLink("offline");
    expect(st.view().actors).toHaveLength(0);
    expect(st.view().hud.status).toBe("offline");

    const st2 = mk();
    st2.apply(spawned("sonnet-1"));
    st2.apply({ type: "gate.paused", ts: T0, reason: "manual" });
    expect(st2.view().actors).toHaveLength(0);
    expect(st2.view().hud.status).toBe("paused");
    expect(st2.view().hud.ticker.map((l) => l.text)).toEqual(["The guild is on a short break"]);
    st2.apply(spawned("sonnet-2")); // ignored while paused
    expect(st2.view().actors).toHaveLength(0);

    const st3 = mk();
    st3.apply(spawned("sonnet-1"));
    st3.apply({ type: "snapshot", ts: T0, paused: true, projects: [], sessions: [] });
    expect(st3.view().actors).toHaveLength(0);
    expect(st3.view().hud.status).toBe("paused");
  });

  it("gate.resumed waits for the snapshot", () => {
    const st = mk();
    st.apply({ type: "gate.paused", ts: T0, reason: "manual" });
    st.apply({ type: "gate.resumed", ts: T0 });
    expect(st.view().hud.status).toBe("paused");
    st.apply({ type: "snapshot", ts: T0, paused: false, projects: [], sessions: [] });
    expect(st.view().hud.status).toBe("live");
  });
});

describe("rule 17: snapshot", () => {
  const info = { id: P, label: "Demo Guild", theme: "forge", goals: [{ text: "Ship it", due: "2026-03-01" }, { text: "Polish" }] };
  const agent = (name: string, tool?: ToolKind) => ({
    agent: name,
    model: (name === "lead" ? "fable" : "sonnet") as "fable" | "sonnet",
    kind: (name === "lead" ? "lead" : "general") as "lead" | "general",
    depth: 0,
    ...(tool ? { tool } : {}),
  });

  it("creates missing agents in place, removes unmentioned ones, takes project and goals", () => {
    const st = createStage();
    st.setLink("live");
    st.apply({ type: "snapshot", ts: T0, paused: false, projects: [info], sessions: [] }); // consumes the doors of rule 32
    st.apply({
      type: "snapshot",
      ts: T0,
      paused: false,
      projects: [info],
      sessions: [{ session: S, project: P, state: "active", agents: [agent("lead"), agent("sonnet-1", "read")] }],
    });
    const v = st.view();
    expect(v.hud.title).toBe("Demo Guild");
    expect(v.hud.goals).toEqual([{ text: "Ship it", due: "2026-03-01" }, { text: "Polish" }]);
    expect(v.actors).toHaveLength(2);
    const a = actor(st, "sonnet-1");
    expect(a?.alpha).toBe(1);
    expect(a?.pose).toBe("work");
    expect(atStation(a, "library")).toBe(true);
    expect(near(actor(st, "lead"), slotsOf("desk")[0]!)).toBe(true);
    expect(v.effects.every((f) => f.kind === "poof")).toBe(true); // only the broom spirit

    st.apply({
      type: "snapshot",
      ts: T0,
      paused: false,
      projects: [info],
      sessions: [{ session: S, project: P, state: "active", agents: [agent("lead"), agent("sonnet-2")] }],
    });
    expect(actor(st, "sonnet-1")).toBeUndefined();
    expect(actor(st, "sonnet-2")).toBeDefined();
    expect(actor(st, "lead")).toBeDefined();
  });

  it("a snapshot tool call ends with the next finished event", () => {
    const st = createStage();
    st.setLink("live");
    st.apply({ type: "snapshot", ts: T0, paused: false, projects: [info], sessions: [] });
    st.apply({ type: "snapshot", ts: T0, paused: false, projects: [info], sessions: [{ session: S, project: P, state: "active", agents: [agent("sonnet-1", "read")] }] });
    st.apply(finished("sonnet-1", "c-unknown"));
    run(st, 3);
    expect(actor(st, "sonnet-1")?.pose).not.toBe("work");
  });
});

describe("project filter", () => {
  it("shows one project: the first event decides, other projects are ignored", () => {
    const st = createStage();
    st.setLink("live");
    st.apply({ type: "session.started", ts: T0, project: "other", session: "s9" });
    st.apply(spawned("sonnet-1"));
    st.apply({ type: "commit.pushed", ts: T0, project: P, count: 4 });
    expect(st.view().actors.map((a) => a.id)).toEqual(["s9/lead"]);
    expect(st.view().hud.counters[2]?.value).toBe(0);
    st.apply({ type: "gate.paused", ts: T0, reason: "manual" });
    expect(st.view().hud.status).toBe("paused");
  });
});

describe("rule 18 and 19: ticker and counters", () => {
  it("is newest first, at most 3 lines, with UTC time, and rate-limits file lines to one per 3 s", () => {
    const st = mk();
    st.apply(started("sonnet-1", "read", "src/a.ts"));
    st.apply(started("sonnet-2", "read", "src/b.ts"));
    st.apply(started("sonnet-3", "read", "src/c.ts"));
    const texts = () => st.view().hud.ticker.map((l) => l.text);
    const first = actor(st, "sonnet-1")!;
    expect(texts().filter((t) => t.includes("works on"))).toEqual([`${first.label} (Sonnet) works on src/a.ts`]);
    run(st, 3.1);
    st.apply(started("sonnet-4", "read", "src/d.ts"));
    expect(texts()[0]).toBe(`${actor(st, "sonnet-4")!.label} (Sonnet) works on src/d.ts`);
    expect(st.view().hud.ticker.length).toBe(3);
    expect(st.view().hud.ticker[0]?.time).toBe("09:05");
  });

  it("tool calls without a file do not reach the ticker", () => {
    const st = mk();
    st.apply(started("lead", "run"));
    expect(st.view().hud.ticker.every((l) => l.text.startsWith("Chat tip"))).toBe(true); // only the tip of rule 31
  });

  it("counts deeds, agents, commits and merged PRs", () => {
    const st = mk();
    st.apply(spawned("sonnet-1"));
    st.apply(started("sonnet-1", "run", undefined, "a"));
    st.apply(finished("sonnet-1", "a"));
    st.apply(finished("sonnet-1", "b", false));
    st.apply({ type: "commit.pushed", ...base(), count: 3 });
    st.apply({ type: "commit.pushed", ...base(), count: 2 });
    st.apply({ type: "pr.opened", ...base(), number: 1 });
    st.apply({ type: "pr.merged", ...base(), number: 1 });
    expect(st.view().hud.counters).toEqual([
      { label: "Deeds", value: 2 },
      { label: "Agents", value: 2 },
      { label: "Commits", value: 5 },
      { label: "PRs", value: 1 },
    ]);
  });
});

describe("view", () => {
  it("returns copies, not internal state", () => {
    const st = mk();
    st.apply(spawned("sonnet-1"));
    const v = st.view();
    const a = v.actors[0]!;
    a.x = -999;
    a.look.variant = 99;
    v.hud.counters[0]!.value = 42;
    v.hud.ticker.length = 0;
    const w = st.view();
    expect(w.actors[0]?.x).not.toBe(-999);
    expect(w.actors[0]?.look.variant).not.toBe(99);
    expect(w.hud.counters[0]?.value).toBe(0);
    expect(w.hud.ticker.length).toBe(1);
  });

  it("facing follows the walking direction and the phase loops", () => {
    const st = mk();
    st.apply(started("sonnet-1", "web", undefined, "k"));
    run(st, 3);
    const a = actor(st, "sonnet-1")!;
    expect(a.pose).toBe("walk");
    expect(a.facing).toBe(1);
    run(st, 10);
    const b = actor(st, "sonnet-1")!;
    expect(b.pose).toBe("work");
    expect(b.facing).toBe(1); // towards the prop centre
    expect(b.phase).toBeGreaterThanOrEqual(0);
    expect(b.phase).toBeLessThan(1);
  });

  it("the same seed and events give the same frames", () => {
    const frames = () => {
      const st = mk({ seed: 5 });
      for (let i = 1; i <= 8; i++) st.apply(spawned(`sonnet-${i}`, "lead"));
      run(st, 30);
      return JSON.stringify(st.view());
    };
    expect(frames()).toBe(frames());
  });
});

// ------------------------------------------------------------------ M3

const merged = (number: number, extra: Record<string, unknown> = {}): StreamEvent =>
  ({ type: "pr.merged", ...base(), number, ...extra }) as StreamEvent;
const ciFailed = (pr?: number): StreamEvent =>
  ({ type: "ci.finished", ...base(), ok: false, ...(pr ? { pr } : {}) }) as StreamEvent;
const idleNow = (st: Stage): void => st.apply({ type: "session.idle", ...base() });
const activeNow = (st: Stage): void => st.apply({ type: "session.active", ...base() });
const critter = (st: Stage, kind: "cat" | "wisp" | "owl") => st.view().critters.find((c) => c.kind === kind);
const checked = (st: Stage): (() => void) => () => expectInvariants(st.view());

describe("rule 20: cards", () => {
  it("a merged PR shows a card with title and numbers, 8 s, effects stay", () => {
    const st = mk();
    st.apply(merged(42, { title: "Add the card scanner", additions: 120, deletions: 7, files: 5 }));
    const c = st.view().card;
    expect(c?.kind).toBe("merged");
    expect(c?.seconds).toBe(8);
    expect(c?.heading).toBe("Quest complete");
    expect(c?.title).toBe("#42 Add the card scanner");
    expect(c?.stats).toEqual([
      { label: "added", value: "+120" },
      { label: "removed", value: "-7" },
      { label: "files", value: "5" },
    ]);
    expect(effect(st, "chest")).toBeDefined();
    run(st, 7.5, checked(st));
    expect(st.view().card?.age).toBeGreaterThan(7);
    run(st, 1);
    expect(st.view().card).toBeNull();
  });

  it("title is optional and long titles are cut to 60 characters", () => {
    const st = mk();
    st.apply(merged(7));
    expect(st.view().card?.title).toBe("#7");
    expect(st.view().card?.stats).toEqual([]);
    const long = mk();
    long.apply(merged(8, { title: "x".repeat(100) }));
    const title = long.view().card?.title ?? "";
    expect([...title]).toHaveLength(60);
    expect(title.endsWith("…")).toBe(true);
  });

  it("a failed CI run shows a 6 s card, titled only when the PR is known", () => {
    const st = mk();
    st.apply(ciFailed(9));
    expect(st.view().card).toMatchObject({ kind: "failed", seconds: 6, heading: "Trial failed", title: "PR #9", stats: [] });
    expect(effect(st, "alarm")).toBeDefined();
    const none = mk();
    none.apply(ciFailed());
    expect(none.view().card?.title).toBeUndefined();
    const ok = mk();
    ok.apply({ type: "ci.finished", ...base(), ok: true });
    expect(ok.view().card).toBeNull();
  });

  it("further events queue in order, at most 3 wait, and the rest fall away", () => {
    const st = mk();
    st.apply(merged(1));
    st.apply(ciFailed(2));
    st.apply(merged(3));
    st.apply(merged(4));
    st.apply(merged(5)); // queue is full: dropped
    const seen: string[] = [];
    run(st, 40, () => {
      expectInvariants(st.view());
      const c = st.view().card;
      const label = c ? `${c.kind}:${c.title}` : null;
      if (label && seen[seen.length - 1] !== label) seen.push(label);
    });
    expect(seen).toEqual(["merged:#1", "failed:PR #2", "merged:#3", "merged:#4"]);
  });

  it("a result pre-empts a standing recap, which ends within 0.6 s", () => {
    const st = mk();
    idleNow(st);
    run(st, 47);
    expect(st.view().card?.kind).toBe("recap");
    st.apply(merged(5, { title: "Late news" }));
    expect(st.view().card?.kind).toBe("recap");
    run(st, 0.7, checked(st));
    expect(st.view().card).toMatchObject({ kind: "merged", title: "#5 Late news" });
    run(st, 9);
    expect(st.view().card).toBeNull();
  });

  it("pause clears card and queue", () => {
    const st = mk();
    st.apply(merged(1));
    st.apply(merged(2));
    st.setLink("paused");
    expect(st.view().card).toBeNull();
    st.setLink("live");
    st.apply({ type: "session.started", ...base() });
    run(st, 20);
    expect(st.view().card).toBeNull();
  });
});

describe("rule 21: recap", () => {
  it("appears after 45 s of rest, lasts 10 s, and returns every 90 s", () => {
    const st = mk();
    st.apply(started("sonnet-1", "read", undefined, "k"));
    st.apply(finished("sonnet-1", "k"));
    idleNow(st);
    run(st, 44);
    expect(st.view().card).toBeNull();
    run(st, 2, checked(st));
    const c = st.view().card;
    expect(c?.kind).toBe("recap");
    expect(c?.seconds).toBe(10);
    expect(c?.heading).toBe("The story so far");
    expect(c?.title).toBeUndefined();
    expect(c?.stats).toEqual([
      { label: "Deeds", value: "1" },
      { label: "Agents", value: "2" },
      { label: "Commits", value: "0" },
      { label: "PRs", value: "0" },
    ]);
    run(st, 10);
    expect(st.view().card).toBeNull();
    run(st, 70);
    expect(st.view().card).toBeNull();
    run(st, 10); // 90 s after the first recap began
    expect(st.view().card?.kind).toBe("recap");
  });

  it("is divided by pace and only shown when a counter is above 0", () => {
    const empty = createStage({ project: P });
    idleNow(empty);
    run(empty, 60);
    expect(empty.view().hall.idle).toBe(true);
    expect(empty.view().card).toBeNull();
    const fast = mk({ pace: 5 });
    idleNow(fast);
    run(fast, 10);
    expect(fast.view().card?.kind).toBe("recap");
  });

  it("waits for a standing card and work resets the clock", () => {
    const st = mk();
    idleNow(st);
    run(st, 40);
    st.apply(merged(1));
    run(st, 7.5);
    expect(st.view().card?.kind).toBe("merged");
    run(st, 1);
    expect(st.view().card?.kind).toBe("recap");
    const w = mk();
    idleNow(w);
    run(w, 30);
    activeNow(w);
    run(w, 5);
    idleNow(w);
    run(w, 40);
    expect(w.view().card).toBeNull();
  });
});

describe("rule 22: residents", () => {
  it("the cat sleeps by the fire while the hall works", () => {
    const st = mk();
    run(st, 1);
    const cat = critter(st, "cat");
    expect(cat).toMatchObject({ x: CRITTERS.catNap.x, y: CRITTERS.catNap.y, pose: "sleep" });
    expect(st.view().critters.filter((c) => c.kind === "cat")).toHaveLength(1);
    run(st, 60, checked(st));
    expect(critter(st, "cat")?.pose).toBe("sleep");
  });

  it("after 20 s of rest the cat wanders between the spots, slowly, then returns to nap", () => {
    const st = mk();
    idleNow(st);
    run(st, 19);
    expect(critter(st, "cat")?.pose).toBe("sleep");
    run(st, 2);
    const walking = critter(st, "cat");
    expect(walking?.pose).toBe("walk");
    const x0 = walking!.x;
    run(st, 1);
    expect(Math.abs(critter(st, "cat")!.x - x0)).toBeLessThanOrEqual(40.5);
    const poses = new Set<string>();
    const stops = new Set<string>();
    run(st, 90, () => {
      expectInvariants(st.view());
      const c = critter(st, "cat")!;
      poses.add(c.pose);
      if (c.pose === "sit" || c.pose === "look") stops.add(`${Math.round(c.x)},${Math.round(c.y)}`);
    });
    expect(poses.has("sit") || poses.has("look")).toBe(true);
    expect(stops.size).toBeGreaterThanOrEqual(2);
    for (const s of stops) {
      expect(CRITTERS.catSpots.some((p) => `${p.x},${p.y}` === s)).toBe(true);
    }
    activeNow(st);
    run(st, 30);
    expect(critter(st, "cat")).toMatchObject({ x: CRITTERS.catNap.x, y: CRITTERS.catNap.y, pose: "sleep" });
  });

  it("the wisp appears after 30 s of rest at the door with a poof, sweeps, and leaves on tool.started", () => {
    const st = mk();
    idleNow(st);
    run(st, 29);
    expect(critter(st, "wisp")).toBeUndefined();
    run(st, 1.2);
    const w = critter(st, "wisp");
    expect(w?.pose).toBe("sweep");
    expect(effect(st, "poof")).toBeDefined();
    expect(w!.x).toBeLessThan(60);
    run(st, 20, checked(st));
    expect(critter(st, "wisp")!.x).toBeGreaterThan(60);
    st.apply(started("sonnet-1", "read"));
    expect(critter(st, "wisp")).toBeUndefined();
    expect(effect(st, "poof")).toBeDefined();
    run(st, 10);
    expect(critter(st, "wisp")).toBeUndefined(); // stays away while the hall has not worked
    activeNow(st);
    run(st, 0.1);
    idleNow(st);
    run(st, 31);
    expect(critter(st, "wisp")).toBeDefined();
  });

  it("cat wake and wisp are divided by pace", () => {
    const st = mk({ pace: 10 });
    idleNow(st);
    run(st, 1.9);
    expect(critter(st, "cat")?.pose).toBe("sleep");
    expect(critter(st, "wisp")).toBeUndefined();
    run(st, 0.4);
    expect(critter(st, "cat")?.pose).toBe("walk");
    run(st, 1);
    expect(critter(st, "wisp")).toBeDefined();
  });

  it("the wisp leaves when work resumes and nothing shows a label or counts", () => {
    const st = mk();
    idleNow(st);
    run(st, 31);
    const before = st.view();
    expect(before.critters.some((c) => c.kind === "wisp")).toBe(true);
    expect(before.hud.counters.map((c) => c.value)).toEqual([0, 1, 0, 0]);
    expect(before.actors).toHaveLength(1);
    activeNow(st);
    run(st, 0.1);
    expect(critter(st, "wisp")).toBeUndefined();
  });

  it("the owl sits in the window while night is above 0.5 and fades in", () => {
    const st = mk();
    idleNow(st);
    run(st, 20 + 58);
    expect(critter(st, "owl")).toBeUndefined(); // night about 0.48
    run(st, 20);
    const owl = critter(st, "owl");
    expect(owl).toMatchObject({ x: CRITTERS.owl.x, y: CRITTERS.owl.y, pose: "look" });
    expect(owl!.alpha).toBeGreaterThan(0);
    run(st, 40);
    expect(critter(st, "owl")?.alpha).toBe(1);
  });

  it("rule 29: residents stay during the break; after resume the cat naps again", () => {
    const st = mk();
    idleNow(st);
    run(st, 40);
    st.setLink("offline");
    expect(st.view().critters.map((c) => c.kind)).toContain("cat");
    expect(st.view().critters.map((c) => c.kind)).toContain("owl");
    st.setLink("live");
    st.apply({ type: "session.started", ...base() });
    expect(critter(st, "cat")).toMatchObject({ x: CRITTERS.catNap.x, y: CRITTERS.catNap.y, pose: "sleep" });
    run(st, 1);
    expect(critter(st, "cat")?.alpha).toBe(1);
  });
});

describe("rule 29: break scene", () => {
  it("sets hall.pause, empties the figures and shows one ticker line without session text", () => {
    const st = mk();
    st.apply(started("sonnet-1", "read"));
    st.apply({ type: "pr.opened", ...base(), number: 7, title: "Secret title" });
    run(st, 1);
    expect(st.view().hall.pause).toBeUndefined();
    st.apply({ type: "gate.paused", ts: T0, reason: "manual" });
    run(st, 2);
    const v = st.view();
    expect(v.hall.pause).toBe("break");
    expect(v.actors).toHaveLength(0);
    expect(v.card).toBeNull();
    expect(v.effects.every((f) => f.kind === "poof")).toBe(true); // only the broom spirit
    expect(v.hud.ticker).toHaveLength(1);
    expect(v.hud.ticker[0]?.text).toBe("The guild is on a short break");
    st.setLink("offline");
    expect(st.view().hall.pause).toBe("away");
    st.setLink("live");
    st.apply({ type: "snapshot", ts: T0, paused: false, projects: [], sessions: [] });
    expect(st.view().hall.pause).toBeUndefined();
    expect(st.view().hud.ticker.every((l) => l.text !== "The guild is on a short break")).toBe(true);
    expect(JSON.stringify(st.view().hud.ticker)).not.toContain("Secret");
  });

  it("the residents move livelier: the cat strolls, then naps on the desk, the owl is awake", () => {
    const st = mk();
    st.apply({ type: "gate.paused", ts: T0, reason: "manual" });
    let moved = false;
    for (let i = 0; i < 40; i++) {
      run(st, 1);
      if (critter(st, "cat")?.pose === "walk") moved = true;
    }
    expect(moved).toBe(true);
    expect(critter(st, "owl")?.alpha).toBe(1);
    run(st, 40);
    expect(critter(st, "cat")).toMatchObject({ pose: "sleep" });
    expect(critter(st, "wisp")).toBeDefined();
  });
});

describe("rule 23: night", () => {
  it("rises linearly from 20 s after the start of rest over 120 s, and falls in 3 s", () => {
    const st = mk();
    idleNow(st);
    run(st, 19);
    expect(st.view().hall.night).toBe(0);
    run(st, 1 + 60, checked(st));
    expect(st.view().hall.night).toBeCloseTo(0.5, 1);
    run(st, 80);
    expect(st.view().hall.night).toBe(1);
    activeNow(st);
    run(st, 1.5);
    expect(st.view().hall.night).toBeCloseTo(0.5, 1);
    run(st, 1.6);
    expect(st.view().hall.night).toBe(0);
  });

  it("starts 20 s / pace after rest begins", () => {
    const st = mk({ pace: 4 });
    idleNow(st);
    run(st, 4.5);
    expect(st.view().hall.night).toBe(0);
    run(st, 3);
    expect(st.view().hall.night).toBeGreaterThan(0);
  });

  it("is divided by pace and frozen during a pause", () => {
    const st = mk({ pace: 4 });
    idleNow(st);
    run(st, 5 + 15);
    expect(st.view().hall.night).toBeCloseTo(0.5, 1);
    st.setLink("paused");
    run(st, 60);
    expect(st.view().hall.night).toBeCloseTo(0.5, 1);
  });
});

describe("M3 determinism", () => {
  it("the same seed and events give the same frames with residents and cards", () => {
    const frames = (seed: number) => {
      const st = mk({ seed });
      st.apply(merged(3, { title: "Thing" }));
      idleNow(st);
      const out: string[] = [];
      run(st, 150, () => out.push(JSON.stringify(st.view())));
      return out.join("\n");
    };
    expect(frames(3)).toBe(frames(3));
  });
});

describe("memory across a reload", () => {
  const good: StageMemory = { version: 1, project: P, counters: [10, 4, 3, 2], trophies: 2, notes: 3 };

  it("round trip: a new stage continues the counters, trophies and notes", () => {
    const a = mk();
    a.apply(started("sonnet-1", "read", undefined, "k"));
    a.apply(finished("sonnet-1", "k"));
    a.apply({ type: "commit.pushed", ...base(), count: 3 } as StreamEvent);
    a.apply(merged(1));
    a.apply({ type: "order.received", ...base() } as StreamEvent);
    const m = a.memory()!;
    expect(m).toEqual({ version: 1, project: P, counters: [1, 2, 3, 1], trophies: 1, notes: 1, deeds: [[`${S}/sonnet-1`, 1]] }); // deeds: rule 35
    expect(JSON.parse(JSON.stringify(m))).toEqual(m);
    const b = mk({ memory: m });
    expect(b.view().hud.counters.map((c) => c.value)).toEqual([1, 3, 3, 1]); // the new lead joins
    expect(b.view().hall.trophies).toBe(1);
    expect(b.view().hall.notes).toBe(1);
    b.apply(merged(2));
    expect(b.view().hud.counters[3]?.value).toBe(2);
    expect(b.view().hall.trophies).toBe(2);
  });

  it("a reload does not count the figures of the snapshot again", () => {
    const info = { id: P, label: "Demo Guild", theme: "forge", goals: [] };
    const agent = (name: string, tool?: ToolKind) => ({
      agent: name,
      model: name === "lead" ? ("fable" as const) : ("sonnet" as const),
      kind: name === "lead" ? ("lead" as const) : ("general" as const),
      depth: name === "lead" ? 0 : 1,
      ...(tool ? { tool } : {}),
    });
    // a fresh page: no session.started first, the snapshot is the first thing it sees
    const st = createStage({ project: P, memory: good });
    st.setLink("live");
    st.apply({
      type: "snapshot",
      ts: T0,
      paused: false,
      projects: [info],
      sessions: [{ session: S, project: P, state: "active", agents: [agent("lead"), agent("sonnet-1", "read")] }],
    });
    expect(st.memory()?.counters[1]).toBe(4);
    st.apply(started("sonnet-2", "read"));
    expect(st.memory()?.counters[1]).toBe(5);
  });

  it("memory() is null until the project is known, and seeds on the first event", () => {
    const st = createStage({ memory: good });
    expect(st.memory()).toBeNull();
    st.apply({ type: "session.started", ...base() });
    expect(st.memory()?.counters).toEqual([10, 5, 3, 2]); // the lead joined
    expect(st.memory()?.trophies).toBe(2);
  });

  it("a snapshot or a pause does not wipe the remembered counters", () => {
    const st = mk({ memory: good });
    st.setLink("paused");
    st.setLink("live");
    st.apply({ type: "gate.paused", ts: T0, reason: "manual" } as StreamEvent);
    expect(st.memory()).toMatchObject({ counters: [10, 5, 3, 2], trophies: 2, notes: 3 }) // 5: the lead joined;
  });

  const bad: [string, unknown][] = [
    ["wrong version", { ...good, version: 2 }],
    ["wrong project", { ...good, project: "other" }],
    ["three counters", { ...good, counters: [1, 2, 3] }],
    ["five counters", { ...good, counters: [1, 2, 3, 4, 5] }],
    ["negative counter", { ...good, counters: [1, -2, 3, 4] }],
    ["fractional counter", { ...good, counters: [1, 2.5, 3, 4] }],
    ["non-finite counter", { ...good, counters: [1, Infinity, 3, 4] }],
    ["string counter", { ...good, counters: [1, "2", 3, 4] }],
    ["negative trophies", { ...good, trophies: -1 }],
    ["fractional trophies", { ...good, trophies: 1.5 }],
    ["negative notes", { ...good, notes: -1 }],
    ["notes above the board", { ...good, notes: 7 }],
    ["not an object", "junk"],
  ];
  for (const [name, m] of bad) {
    it(`ignores a memory with ${name}`, () => {
      const st = mk({ memory: m as StageMemory });
      expect(st.view().hud.counters.map((c) => c.value)).toEqual([0, 1, 0, 0]);
      expect(st.view().hall.trophies).toBe(0);
      expect(st.view().hall.notes).toBe(0);
    });
  }

  it("ignores the memory of another project, even when the project is set later", () => {
    const st = createStage({ project: "other", memory: good });
    st.apply({ type: "session.started", ...base(), project: "other" });
    expect(st.memory()?.counters).toEqual([0, 1, 0, 0]);
    const late = createStage({ memory: { ...good, project: "x" } });
    late.apply({ type: "session.started", ...base() });
    expect(late.memory()?.counters).toEqual([0, 1, 0, 0]);
  });
});

describe("viewer.cheered", () => {
  const cheer = (): StreamEvent => ({ type: "viewer.cheered", ts: T0 }) as StreamEvent;

  it("figures without an open call cheer for 1.5 s; no card, chest, trophy, ticker or counter", () => {
    const st = mk();
    st.apply(spawned("sonnet-1"));
    st.apply(started("sonnet-2", "read", undefined, "busy"));
    run(st, 6);
    const before = st.view();
    st.apply(cheer());
    const v = st.view();
    expect(actor(st, "sonnet-1")?.pose).toBe("cheer");
    expect(actor(st, "sonnet-2")?.pose).not.toBe("cheer");
    expect(v.card).toBeNull();
    expect(v.effects.map((f) => f.kind)).toEqual(before.effects.map((f) => f.kind));
    expect(v.hall.trophies).toBe(0);
    expect(v.hud.ticker).toEqual(before.hud.ticker);
    expect(v.hud.counters).toEqual(before.hud.counters);
    run(st, 1.6);
    expect(actor(st, "sonnet-1")?.pose).not.toBe("cheer");
  });

  it("a second event within 10 s is ignored, a later one works; paused is ignored", () => {
    const st = mk();
    st.apply(spawned("sonnet-1"));
    run(st, 3);
    st.apply(cheer());
    run(st, 2);
    expect(actor(st, "sonnet-1")?.pose).not.toBe("cheer");
    st.apply(cheer());
    expect(actor(st, "sonnet-1")?.pose).not.toBe("cheer");
    run(st, 9);
    st.apply(cheer());
    expect(actor(st, "sonnet-1")?.pose).toBe("cheer");
    const p = mk();
    p.apply(spawned("sonnet-1"));
    p.setLink("paused");
    p.apply(cheer());
    p.setLink("live");
    p.apply({ type: "session.started", ...base() });
    p.apply(spawned("sonnet-1"));
    run(p, 1);
    p.apply(cheer());
    expect(actor(p, "sonnet-1")?.pose).toBe("cheer");
  });
});

describe("rule 25: guild names", () => {
  const kinds = [
    ["explore", "Scout"],
    ["fetch", "Courier"],
    ["general", "Artisan"],
    ["custom", "Adept"],
    ["plan", "Helper"],
  ] as const;

  it("lists are long enough and short enough", () => {
    expect(NAMES.length).toBeGreaterThanOrEqual(40);
    expect(new Set(NAMES).size).toBe(NAMES.length);
    for (const n of NAMES) expect(n.length).toBeLessThanOrEqual(7);
    const all = [...SAY.thought, ...SAY.greeting, ...SAY.leadDelegates, ...SAY.message, ...Object.values(SAY.tool).flat()];
    for (const text of all) expect(text.length).toBeLessThanOrEqual(22);
    for (const list of Object.values(SAY.tool)) expect(list.length).toBeGreaterThanOrEqual(2);
  });

  it("the tag is class plus name, at most 16 characters, class by kind", () => {
    const st = mk();
    kinds.forEach(([kind], i) => {
      st.apply({ type: "agent.spawned", ...base(), agent: `sonnet-${i + 1}`, model: "sonnet", kind, depth: 1 });
    });
    kinds.forEach(([, cls], i) => {
      const label = actor(st, `sonnet-${i + 1}`)!.label;
      expect(label.startsWith(`${cls} `)).toBe(true);
      expect(label.length).toBeLessThanOrEqual(16);
      expect(NAMES.includes(label.slice(cls.length + 1))).toBe(true);
    });
  });

  it("a kind that arrives later changes the class but not the name", () => {
    const st = mk();
    st.apply(started("sonnet-1", "read", undefined, "k"));
    const before = actor(st, "sonnet-1")!.label;
    st.apply(spawned("sonnet-1", "lead", "explore"));
    const after = actor(st, "sonnet-1")!.label;
    expect(after.startsWith("Scout ")).toBe(true);
    expect(after.split(" ")[1]).toBe(before.split(" ")[1]);
  });

  it("names are deterministic and differ in the hall where possible", () => {
    const names = (seed: number) => {
      const st = mk({ seed });
      for (let i = 1; i <= 12; i++) st.apply(spawned(`sonnet-${i}`));
      run(st, 0.1);
      return st.view().actors.map((a) => a.label);
    };
    expect(names(3)).toEqual(names(3));
    expect(names(3)).not.toEqual(names(4));
    const st = mk();
    for (let i = 1; i <= 15; i++) {
      st.apply(spawned(`sonnet-${i}`));
      run(st, 0.1);
    }
    const labels = [...Array(15).keys()].map((i) => actor(st, `sonnet-${i + 1}`)?.label).filter(Boolean);
    expect(labels.length).toBeGreaterThanOrEqual(10);
    expect(new Set(labels.map((l) => l!.split(" ")[1])).size).toBe(labels.length);
  });

  it("the ticker shows the model as rank", () => {
    const st = mk();
    st.apply({ type: "agent.spawned", ...base(), agent: "haiku-2", model: "haiku", kind: "fetch", depth: 1 });
    const line = st.view().hud.ticker[0]!.text;
    expect(line).toMatch(/^Courier [A-Z][a-z]+ \(Haiku\) joined the guild$/);
  });
});

describe("rule 25: speech bubbles", () => {
  const sayText = (st: Stage, agent: string) => {
    const b = actor(st, agent)?.bubble;
    return b?.kind === "say" ? b.text : null;
  };

  it("a tool without a file says a fixed sentence of its kind, for 2.5 s", () => {
    const st = mk();
    st.apply(started("sonnet-1", "test", undefined, "k"));
    run(st, 7);
    const t0 = st.view().t;
    expect(atStation(actor(st, "sonnet-1"), "yard")).toBe(true);
    const seen = new Set<string>();
    while (st.view().t - t0 < 4) {
      st.step(DT);
      const text = sayText(st, "sonnet-1");
      if (text) seen.add(text);
    }
    expect(seen.size).toBeLessThanOrEqual(1);
    for (const text of seen) expect(SAY.tool.test.includes(text as never)).toBe(true);
  });

  it("the greeting is a fixed sentence, at most one say per 6 s per figure", () => {
    const st = mk();
    st.apply(spawned("sonnet-1"));
    const text = sayText(st, "sonnet-1");
    expect(text !== null && SAY.greeting.includes(text as never)).toBe(true);
    run(st, 2.6);
    expect(sayText(st, "sonnet-1")).toBeNull();
    st.apply({ type: "message.sent", ...base(), from: "lead", to: "sonnet-1" });
    run(st, 0.1);
    expect(sayText(st, "sonnet-1")).toBeNull();
    run(st, 4);
    st.apply({ type: "message.sent", ...base(), from: "lead", to: "sonnet-1" });
    const m = sayText(st, "sonnet-1");
    expect(m !== null && SAY.message.includes(m as never)).toBe(true);
  });

  it("at most three say bubbles in the hall at the same time", () => {
    const st = mk();
    for (let i = 1; i <= 12; i++) st.apply(spawned(`sonnet-${i}`));
    run(st, 0.1);
    const count = () => st.view().actors.filter((a) => a.bubble?.kind === "say").length;
    expect(count()).toBe(3);
    let max = 0;
    run(st, 30, () => (max = Math.max(max, count())));
    expect(max).toBeLessThanOrEqual(3);
  });

  it("file and result bubbles rank above say, say above think", () => {
    const st = mk();
    st.apply(started("sonnet-1", "read", "src/a.ts", "a"));
    let guard = 0;
    while (actor(st, "sonnet-1")?.pose !== "work" && guard++ < 600) st.step(DT);
    expect(actor(st, "sonnet-1")?.bubble).toMatchObject({ kind: "file" }); // over the greeting
    st.apply(finished("sonnet-1", "a", false));
    expect(actor(st, "sonnet-1")?.bubble).toEqual({ kind: "fail" });
    const st2 = mk();
    st2.apply(spawned("sonnet-1"));
    st2.apply({ type: "thinking", ...base(), agent: "sonnet-1", ms: 3000 });
    expect(sayText(st2, "sonnet-1")).not.toBeNull(); // the greeting stays over the dots
  });

  it("the lead says a delegating line when it delegates", () => {
    const st = mk();
    run(st, 7);
    st.apply(started("lead", "delegate", undefined, "d"));
    let text: string | null = null;
    run(st, 8, () => {
      text ??= sayText(st, "lead");
    });
    expect(text !== null && SAY.leadDelegates.includes(text as never)).toBe(true);
  });

  it("is deterministic for a seed", () => {
    const frames = (seed: number) => {
      const st = mk({ seed });
      for (let i = 1; i <= 6; i++) st.apply(started(`sonnet-${i}`, "run", undefined, `c${i}`));
      const out: unknown[] = [];
      run(st, 20, () => out.push(st.view().actors.map((a) => a.bubble)));
      return JSON.stringify(out);
    };
    expect(frames(2)).toBe(frames(2));
  });
});

describe("rule 27: sleep and dreams", () => {
  const dreamOf = (st: Stage, agent: string) => {
    const b = actor(st, agent)?.bubble;
    return b?.kind === "dream" ? b.text : null;
  };

  it("lists: at least 20 dreams, each at most 22 characters, all different", () => {
    expect(DREAMS.length).toBeGreaterThanOrEqual(20);
    expect(new Set(DREAMS).size).toBe(DREAMS.length);
    for (const d of DREAMS) expect(d.length).toBeLessThanOrEqual(22);
  });

  it("session.idle: everybody of the session sleeps where it stands, the lead at its place", () => {
    const st = mk();
    st.apply(spawned("sonnet-1"));
    run(st, 8);
    const before = actor(st, "sonnet-1")!;
    st.apply({ type: "session.idle", ...base() });
    run(st, 0.1);
    const lead = actor(st, "lead")!;
    expect(lead.pose).toBe("sleep");
    expect(near(lead, slotsOf("desk")[0]!)).toBe(true);
    const after = actor(st, "sonnet-1")!;
    expect(after.pose).toBe("sleep");
    expect(near(after, before)).toBe(true); // no walk just to sleep
  });

  it("a session in another project keeps working", () => {
    const st = createStage({ shared: true });
    st.setLink("live");
    st.apply({ type: "session.started", ts: T0, project: "a", session: "sa" });
    st.apply({ type: "session.started", ts: T0, project: "b", session: "sb" });
    run(st, 6);
    st.apply({ type: "session.idle", ts: T0, project: "a", session: "sa" });
    run(st, 0.1);
    const poses = (id: string) => st.view().actors.find((x) => x.id === id)?.pose;
    expect(poses("sa/lead")).toBe("sleep");
    expect(poses("sb/lead")).not.toBe("sleep");
  });

  it("the next event of the session wakes everybody: a stretch of 0.6 s, then as before", () => {
    const st = mk();
    st.apply(spawned("sonnet-1"));
    run(st, 6);
    st.apply({ type: "session.idle", ...base() });
    run(st, 1);
    expect(actor(st, "sonnet-1")?.pose).toBe("sleep");
    st.apply({ type: "order.received", ...base() });
    run(st, 0.1);
    expect(actor(st, "sonnet-1")?.pose).toBe("stand");
    expect(actor(st, "sonnet-1")?.bubble?.kind).not.toBe("dream");
    run(st, 0.7);
    expect(actor(st, "sonnet-1")?.pose).not.toBe("stand");
    expect(["sit", "stand", "walk"]).toContain(actor(st, "sonnet-1")?.pose);
  });

  it("a single figure without an open call falls asleep after 90 s, divided by pace", () => {
    const st = mk();
    st.apply(spawned("sonnet-1"));
    st.apply(started("sonnet-2", "run", undefined, "open"));
    run(st, 85);
    expect(actor(st, "sonnet-1")?.pose).not.toBe("sleep");
    run(st, 10);
    expect(actor(st, "sonnet-1")?.pose).toBe("sleep");
    expect(actor(st, "sonnet-2")?.pose).toBe("work"); // an open call keeps it awake
    const fast = mk({ pace: 10 });
    fast.apply(spawned("sonnet-1"));
    run(fast, 10);
    expect(actor(fast, "sonnet-1")?.pose).toBe("sleep");
  });

  it("an event for the single sleeper wakes it, others stay asleep", () => {
    const st = mk();
    st.apply(spawned("sonnet-1"));
    st.apply(spawned("sonnet-2"));
    run(st, 95);
    expect(actor(st, "sonnet-1")?.pose).toBe("sleep");
    st.apply({ type: "thinking", ...base(), agent: "sonnet-1", ms: 2000 });
    st.apply({ type: "agent.spawned", ...base(), agent: "sonnet-3", model: "sonnet", kind: "general", depth: 1 });
    run(st, 0.1);
    expect(actor(st, "sonnet-1")?.pose).toBe("stand");
    expect(actor(st, "sonnet-2")?.pose).toBe("sleep");
    run(st, 3);
    expect(actor(st, "sonnet-1")?.pose).not.toBe("sleep"); // a 90 s timer restarts at the wake-up
  });

  it("dreams: fixed phrases, 4 s, one per figure every 25 s, two at once in the hall", () => {
    const st = mk();
    for (let i = 1; i <= 5; i++) st.apply(spawned(`sonnet-${i}`));
    run(st, 6);
    st.apply({ type: "session.idle", ...base() });
    run(st, 2.1);
    const dreaming = () => st.view().actors.filter((a) => a.bubble?.kind === "dream");
    expect(dreaming()).toHaveLength(2);
    for (const a of dreaming()) expect(DREAMS.includes((a.bubble as { text: string }).text)).toBe(true);
    let max = 0;
    const first = new Map<string, number>();
    run(st, 60, () => {
      const d = dreaming();
      max = Math.max(max, d.length);
      for (const a of d) if (!first.has(a.id)) first.set(a.id, st.view().t);
    });
    expect(max).toBeLessThanOrEqual(2);
    const lead = actor(st, "lead")!;
    expect(lead.pose).toBe("sleep");
    // every sleeper dreams again later, never twice within 25 s: sample one figure
    const times: number[] = [];
    let was = false;
    const st2 = mk();
    st2.apply({ type: "session.idle", ...base() });
    run(st2, 80, () => {
      const on = dreamOf(st2, "lead") !== null;
      if (on && !was) times.push(st2.view().t);
      was = on;
    });
    expect(times.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < times.length; i++) expect(times[i]! - times[i - 1]!).toBeGreaterThanOrEqual(25);
  });

  it("a dream lasts 4 s", () => {
    const st = mk();
    st.apply({ type: "session.idle", ...base() });
    let start = -1;
    let end = -1;
    run(st, 12, () => {
      const on = dreamOf(st, "lead") !== null;
      const t = st.view().t;
      if (on && start < 0) start = t;
      if (!on && start >= 0 && end < 0) end = t;
    });
    expect(end - start).toBeGreaterThan(3.9);
    expect(end - start).toBeLessThan(4.2);
  });

  it("the sleep phase loops over 4 s", () => {
    const st = mk();
    run(st, 6); // the lead is at its place
    st.apply({ type: "session.idle", ...base() });
    run(st, 1);
    const p0 = actor(st, "lead")!.phase;
    run(st, 2);
    const p1 = actor(st, "lead")!.phase;
    expect(Math.abs(p1 - p0)).toBeGreaterThan(0.4);
    run(st, 2);
    expect(Math.abs(actor(st, "lead")!.phase - p0)).toBeLessThan(0.05);
  });

  it("pause clears sleepers like everybody else", () => {
    const st = mk();
    st.apply({ type: "session.idle", ...base() });
    run(st, 1);
    st.apply({ type: "gate.paused", ts: T0, reason: "manual" });
    expect(st.view().actors).toHaveLength(0);
  });

  it("is deterministic for a seed", () => {
    const frames = (seed: number) => {
      const st = mk({ seed });
      for (let i = 1; i <= 4; i++) st.apply(spawned(`sonnet-${i}`));
      st.apply({ type: "session.idle", ...base() });
      const out: unknown[] = [];
      run(st, 40, () => out.push(st.view().actors.map((a) => a.bubble)));
      return JSON.stringify(out);
    };
    expect(frames(3)).toBe(frames(3));
  });
});

describe("rule 25: commit jokes", () => {
  const sayText = (st: Stage, agent: string) => {
    const b = actor(st, agent)?.bubble;
    return b?.kind === "say" ? b.text : null;
  };
  const push = (st: Stage): void => st.apply({ type: "commit.pushed", ...base(), count: 1 } as StreamEvent);

  it("the lead says a joke from the list for 3.5 s", () => {
    const st = mk();
    run(st, 8); // the lead's greeting is long gone
    push(st);
    const text = sayText(st, "lead");
    expect(text !== null && COMMIT_JOKES_SHORT.includes(text)).toBe(true);
    run(st, 3.3);
    expect(sayText(st, "lead")).toBe(text);
    run(st, 0.4);
    expect(sayText(st, "lead")).toBeNull();
  });

  it("whoever works at the gate brings the news, not the lead", () => {
    const st = mk();
    st.apply(started("sonnet-1", "git", undefined, "g"));
    run(st, 12);
    push(st);
    const text = sayText(st, "sonnet-1");
    expect(text !== null && COMMIT_JOKES_SHORT.includes(text)).toBe(true);
    expect(sayText(st, "lead")).toBeNull();
  });

  it("never the same joke twice in a row, and deterministic for a seed", () => {
    const run1 = (seed: number): string[] => {
      const st = mk({ seed });
      const seen: string[] = [];
      for (let i = 0; i < 30; i++) {
        run(st, 7);
        push(st);
        seen.push(sayText(st, "lead") ?? "");
      }
      return seen;
    };
    const a = run1(4);
    expect(a.every((x) => x !== "")).toBe(true);
    for (let i = 1; i < a.length; i++) expect(a[i]).not.toBe(a[i - 1]);
    expect(run1(4)).toEqual(a);
  });

  it("keeps the 6 s gap per figure", () => {
    const st = mk();
    run(st, 8);
    push(st);
    run(st, 3.6);
    push(st);
    expect(sayText(st, "lead")).toBeNull();
  });

  it("in the shared hall the lead of the right project speaks", () => {
    const st = createStage({ shared: true });
    st.setLink("live");
    st.apply({ type: "session.started", ts: T0, project: "a", session: "sa" });
    st.apply({ type: "session.started", ts: T0, project: "b", session: "sb" });
    run(st, 8);
    st.apply({ type: "commit.pushed", ts: T0, project: "b", count: 2 });
    const bubbles = Object.fromEntries(st.view().actors.map((a) => [a.id, a.bubble?.kind ?? null]));
    expect(bubbles["sb/lead"]).toBe("say");
    expect(bubbles["sa/lead"]).toBeNull();
  });
});

describe("rule 31: the ticker is never empty", () => {
  const tips = (st: Stage) => st.view().hud.ticker.map((l) => l.text);

  it("a fresh hall shows a chat command tip instead of nothing", () => {
    const st = mk();
    expect(tips(st)).toEqual(["Chat tip: try !help"]);
  });

  it("rotates every 20 s: command, commit joke, number of the day", () => {
    const st = mk();
    for (let i = 0; i < 3; i++) st.apply(finished("lead", `x${i}`));
    run(st, 10);
    expect(tips(st)[0]).toBe("Chat tip: try !help");
    run(st, 11);
    expect(COMMIT_JOKES_SHORT).toContain(tips(st)[0]);
    run(st, 20);
    expect(tips(st)[0]).toBe("Number of the day: 3 deeds done");
    run(st, 20);
    expect(tips(st)[0]).toBe("Chat tip: try !about");
  });

  it("real lines stay below the tip once it is quiet, and a new real line takes the top", () => {
    const st = mk();
    st.apply(started("sonnet-1", "read", "src/a.ts"));
    run(st, 5);
    expect(tips(st)[0]).toContain("works on src/a.ts");
    run(st, 20);
    const lines = tips(st);
    expect(lines[0]).toMatch(/^Chat tip/);
    expect(lines.some((l) => l.includes("works on src/a.ts"))).toBe(true);
    expect(lines.length).toBeLessThanOrEqual(3);
    st.apply(started("sonnet-2", "read", "src/b.ts"));
    expect(tips(st)[0]).toContain("works on src/b.ts");
  });

  it("is the same on every run (no random numbers)", () => {
    const seq = () => {
      const st = mk();
      const out: string[] = [];
      for (let i = 0; i < 8; i++) {
        run(st, 20);
        out.push(tips(st)[0]!);
      }
      return out;
    };
    expect(seq()).toEqual(seq());
  });

  it("a pause shows exactly the pause line", () => {
    const st = mk();
    st.setLink("paused");
    expect(tips(st)).toEqual(["The guild is on a short break"]);
  });
});

describe("rule 32: doors and chronicle", () => {
  const snap = (agents: string[]): StreamEvent => ({
    type: "snapshot",
    ts: T0,
    paused: false,
    projects: [{ id: P, label: "Demo Guild", theme: "forge", goals: [] }],
    sessions: [
      {
        session: S,
        project: P,
        state: "active",
        agents: agents.map((a) => ({ agent: a, model: a === "lead" ? ("fable" as const) : ("sonnet" as const), kind: a === "lead" ? ("lead" as const) : ("general" as const), depth: a === "lead" ? 0 : 1 })),
      },
    ],
  });

  it("a first load, a reconnect or a deploy opens no doors; only the end of a real pause does", () => {
    const st = createStage();
    st.setLink("live");
    st.apply(snap(["lead", "sonnet-1"])); // a page load while the stream runs
    expect(effect(st, "doors")).toBeUndefined();
    expect(st.view().hud.ticker.map((l) => l.text)).not.toContain("The doors swing open");
    st.setLink("offline"); // the pipeline is restarted
    st.setLink("live");
    st.apply(snap(["lead", "sonnet-1"]));
    expect(effect(st, "doors")).toBeUndefined();
    expect(st.view().hud.ticker.map((l) => l.text)).not.toContain("The doors swing open");
    // a pause seen while connected and its end: doors
    st.apply({ type: "gate.paused", ts: T0, reason: "manual" });
    st.apply({ type: "gate.resumed", ts: T0 });
    st.apply(snap(["lead", "sonnet-1"]));
    expect(effect(st, "doors")).toBeDefined();
    // a restart that comes back paused (a cold start) and is resumed: doors as well
    const cold = createStage();
    cold.setLink("offline");
    cold.setLink("live");
    cold.apply({ ...snap(["lead"]), paused: true } as StreamEvent);
    cold.apply({ type: "gate.resumed", ts: T0 });
    cold.apply(snap(["lead", "sonnet-1"]));
    expect(effect(cold, "doors")).toBeDefined();
  });

  it("agents walk in one after another when the doors open", () => {
    const st = createStage();
    st.setLink("live");
    st.apply({ type: "gate.resumed", ts: T0 });
    st.apply(snap(["lead", "sonnet-1", "sonnet-2"]));
    expect(effect(st, "doors")).toBeDefined();
    expect(st.view().hud.ticker[0]?.text).toBe("The doors swing open");
    const first = actor(st, "sonnet-2")!;
    expect(near(first, slotsOf("door")[0]!)).toBe(true);
    expect(first.alpha).toBe(0);
    run(st, 0.4);
    expect(actor(st, "lead")?.pose).toBe("walk");
    expect(actor(st, "sonnet-2")?.alpha).toBe(0); // its turn has not come
    run(st, 8);
    expect(actor(st, "sonnet-2")?.alpha).toBe(1);
    expect(actor(st, "sonnet-2")?.pose).toBe("sit");
    expect(effect(st, "doors")).toBeUndefined();
  });

  it("a second snapshot while live does not open the doors again", () => {
    const st = createStage();
    st.setLink("live");
    st.apply(snap(["lead"]));
    run(st, 3);
    st.apply(snap(["lead", "sonnet-1"]));
    expect(effect(st, "doors")).toBeUndefined();
    expect(near(actor(st, "sonnet-1"), slotsOf("table")[0]!) || actor(st, "sonnet-1")!.alpha === 1).toBe(true);
  });

  it("after a pause, gate.resumed and the next snapshot open the doors", () => {
    const st = createStage();
    st.setLink("live");
    st.apply(snap(["lead"]));
    run(st, 3);
    st.apply({ type: "gate.paused", ts: T0, reason: "manual" });
    expect(st.view().actors).toHaveLength(0);
    st.apply({ type: "gate.resumed", ts: T0 });
    st.apply(snap(["lead", "sonnet-1"]));
    expect(effect(st, "doors")).toBeDefined();
    run(st, 0.1);
    expect(actor(st, "lead")?.pose).toBe("walk");
  });

  it("closing: candles are snuffed and the chronicle shows the numbers of the day", () => {
    const st = mk();
    st.apply(started("sonnet-1", "read", "src/a.ts", "k1"));
    st.apply(finished("sonnet-1", "k1"));
    st.apply(started("sonnet-1", "read", "src/b.ts", "k2"));
    st.apply(finished("sonnet-1", "k2"));
    st.apply(started("lead", "run", undefined, "k3"));
    st.apply(finished("lead", "k3"));
    st.apply({ type: "commit.pushed", ...base(), count: 2 });
    st.apply({ type: "pr.merged", ...base(), number: 7 });
    const hero = actor(st, "sonnet-1")!.label;
    run(st, 1);
    expect(st.view().hall.dim).toBeUndefined();
    expect(st.view().card?.kind).not.toBe("chronicle");

    st.apply({ type: "gate.paused", ts: T0, reason: "closing" });
    // the figures do not vanish: they walk out through the door, one after another
    expect(st.view().actors.length).toBe(2);
    expect(st.view().hall.pause).toBeUndefined();
    expect(st.view().hud.status).toBe("paused");
    expect(st.view().hud.ticker.map((l) => l.text)).toEqual(["The guild closes its doors for today"]);
    run(st, 0.6);
    expect(st.view().actors.length).toBe(2); // the second one has not been called yet or is still walking
    run(st, 8);
    expect(st.view().actors).toHaveLength(0);
    expect(st.view().hall.pause).toBe("closing");
    expect(st.view().hud.ticker.map((l) => l.text)).toEqual(["The guild closes its doors for today"]);
    run(st, 1.5);
    expect(st.view().hall.dim).toBeGreaterThan(0.3);
    run(st, 3);
    const v = st.view();
    expect(v.hall.dim).toBe(1);
    expect(v.card).toMatchObject({
      kind: "chronicle",
      heading: "Chronicle of the day",
      stats: [
        { label: "PRs merged", value: "1" },
        { label: "Deeds", value: "3" },
        { label: "Commits", value: "2" },
      ],
      lines: ["Busiest hall: demo", `Hero of the day: ${hero}`],
    });
    run(st, 120);
    expect(st.view().card?.kind).toBe("chronicle"); // stays for the whole pause
  });

  it("a plain break has no chronicle and no extra dimming; nothing done, no card", () => {
    const st = mk();
    st.apply(started("sonnet-1", "read", "src/a.ts", "k1"));
    st.apply(finished("sonnet-1", "k1"));
    st.setLink("paused");
    run(st, 5);
    expect(st.view().card).toBeNull();
    expect(st.view().hall.dim).toBeUndefined();
    const idle = mk();
    idle.apply({ type: "gate.paused", ts: T0, reason: "closing" });
    run(idle, 5);
    expect(idle.view().card).toBeNull();
    const away = mk();
    away.apply(started("sonnet-1", "read", "src/a.ts", "k9"));
    away.apply(finished("sonnet-1", "k9"));
    away.setLink("offline");
    run(away, 5);
    expect(away.view().hall.pause).toBe("away");
    expect(away.view().card).toBeNull();
    const resumed = mk();
    resumed.apply({ type: "gate.paused", ts: T0, reason: "closing" });
    resumed.apply({ type: "gate.resumed", ts: T0 });
    resumed.apply({ type: "gate.paused", ts: T0, reason: "manual" });
    expect(resumed.view().hall.pause).toBe("break");
  });
});
