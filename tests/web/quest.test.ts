import { describe, expect, it } from "vitest";
import type { StreamEvent } from "../../src/events.ts";
import { APPRENTICE_AT } from "../../web/src/layout.ts";
import { createDirector } from "../../web/src/stage/director.ts";
import type { Stage } from "../../web/src/stage/api.ts";
import { createStage } from "../../web/src/stage/index.ts";
import { demoSource } from "../../web/src/source/demo.ts";
import { GESTURE_SECONDS, QUEST_STRIKE_SECONDS } from "../../web/src/view.ts";
import { expectInvariants } from "./invariants.ts";

const P = "demo";
const T0 = Date.UTC(2026, 0, 1, 9, 5);
const DT = 1 / 30;
const mk = (): Stage => {
  const st = createStage({ project: P });
  st.setLink("live");
  st.apply({ type: "session.started", ts: T0, project: P, session: "s1" });
  return st;
};
function run(st: { step(dt: number): void }, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 30); i++) st.step(DT);
}
const opened = (n: number, title?: string): StreamEvent => ({ type: "pr.opened", ts: T0, project: P, number: n, ...(title ? { title } : {}) });
const snap = (extra: object = {}): StreamEvent => ({ type: "snapshot", ts: T0, paused: false, projects: [{ id: P, label: "Demo", theme: "forge", goals: [] }], sessions: [], ...extra }) as StreamEvent;

describe("rule 40: the quest board", () => {
  it("is absent without quests; a snapshot fills it (titles cut to 28, notches, seals), only for this hall's project", () => {
    const st = mk();
    expect(st.view().hall.quests).toBeUndefined();
    st.apply(
      snap({
        quests: [
          { project: P, number: 1, title: "Add passive tree search", commits: 3, ci: "green" },
          { project: P, number: 2, title: "x".repeat(28), commits: 12, ci: "running" },
          { project: "other", number: 3, title: "Not for this hall", commits: 1, ci: "red" },
        ],
      }),
    );
    expect(st.view().hall.quests).toEqual([
      { title: "Add passive tree search", notches: 3, seal: "green" },
      { title: "x".repeat(28), notches: 8, seal: "running" },
    ]);
  });

  it("a new PR is a new slip at the front with a cut title; the board holds four", () => {
    const st = mk();
    for (let n = 1; n <= 5; n++) st.apply(opened(n, n === 5 ? "A very long title that cannot fit on the board" : `PR title ${n}`));
    const q = st.view().hall.quests ?? [];
    expect(q).toHaveLength(4);
    expect(q[0]?.title).toBe("A very long title that cann…");
    expect([...(q[0]?.title ?? "")].length).toBeLessThanOrEqual(28);
    expect(q.map((x) => x.title)).not.toContain("PR title 1");
    st.apply(opened(9)); // no title: a fixed label
    expect(st.view().hall.quests?.[0]?.title).toBe("PR #9");
  });

  it("commit counts and CI results update the slip of that PR only", () => {
    const st = mk();
    st.apply(opened(1, "One"));
    st.apply(opened(2, "Two"));
    st.apply({ type: "quest.commits", ts: T0, project: P, number: 1, commits: 4 });
    st.apply({ type: "ci.started", ts: T0, project: P, pr: 1 });
    expect(st.view().hall.quests).toEqual([
      { title: "Two", notches: 1, seal: "none" },
      { title: "One", notches: 4, seal: "running" },
    ]);
    st.apply({ type: "ci.finished", ts: T0, project: P, ok: false, pr: 1 });
    st.apply({ type: "ci.finished", ts: T0, project: P, ok: true }); // without a PR: no slip changes
    expect(st.view().hall.quests?.map((x) => x.seal)).toEqual(["none", "red"]);
  });

  it("a merge strikes the slip off, then it is gone", () => {
    const st = mk();
    st.apply(opened(1, "One"));
    st.apply(opened(2, "Two"));
    st.apply({ type: "pr.merged", ts: T0, project: P, number: 1 });
    run(st, 0.5);
    const q = st.view().hall.quests ?? [];
    expect(q.find((x) => x.title === "One")?.struck).toBeGreaterThan(0.4);
    expect(q.find((x) => x.title === "Two")?.struck).toBeUndefined();
    run(st, QUEST_STRIKE_SECONDS);
    expect(st.view().hall.quests?.map((x) => x.title)).toEqual(["Two"]);
  });

  it("a PR closed without a merge leaves quietly: no strike, no cheer, no ticker line; unknown PRs change nothing", () => {
    const st = mk();
    st.apply(opened(1, "One"));
    st.apply(opened(2, "Two"));
    const ticker = st.view().hud.ticker.map((l) => l.text).join("|");
    st.apply({ type: "pr.closed", ts: T0, project: P, number: 1 });
    st.apply({ type: "pr.closed", ts: T0, project: P, number: 99 });
    run(st, 0.5);
    const q = st.view().hall.quests ?? [];
    expect(q.find((x) => x.title === "One")).toMatchObject({ closed: expect.any(Number) });
    expect(q.find((x) => x.title === "One")?.struck).toBeUndefined();
    expect(q.find((x) => x.title === "Two")?.closed).toBeUndefined();
    expect(st.view().hud.ticker.map((l) => l.text).join("|")).toBe(ticker);
    expect(st.view().card).toBeNull();
    run(st, QUEST_STRIKE_SECONDS);
    expect(st.view().hall.quests?.map((x) => x.title)).toEqual(["Two"]);
  });

  it("is hidden while the hall is paused", () => {
    const st = mk();
    st.apply(opened(1, "One"));
    st.setLink("paused");
    expect(st.view().hall.quests).toBeUndefined();
  });
});

describe("rule 41: viewer apprentices", () => {
  const present = (list: [number, string][]): StreamEvent => ({ type: "viewers.present", ts: T0, apprentices: list.map(([slot, color]) => ({ slot, color })) });

  it("stand at their stable places in their colours; the view has no names, ids or hashes", () => {
    const d = createDirector({ project: P });
    d.setLink("live");
    d.apply(snap());
    d.apply(present([[0, "#e05a4a"], [3, "#4a8ae0"]]));
    run(d, 1);
    const a = d.view().apprentices ?? [];
    expect(a.map((x) => [x.slot, x.color, x.x, x.y])).toEqual([
      [0, "#e05a4a", APPRENTICE_AT[0]!.x, APPRENTICE_AT[0]!.y],
      [3, "#4a8ae0", APPRENTICE_AT[3]!.x, APPRENTICE_AT[3]!.y],
    ]);
    expect(Object.keys(a[0]!).sort()).toEqual(["age", "color", "facing", "phase", "slot", "x", "y"]);
    expectInvariants(d.view());
  });

  it("a new list replaces the old: places that went are gone, the others keep their place and age", () => {
    const st = mk();
    st.apply(present([[0, "#e05a4a"], [1, "#4a8ae0"]]));
    run(st, 2);
    st.apply(present([[1, "#5fbf5a"], [2, "#8a6ae0"]]));
    const a = st.view().apprentices ?? [];
    expect(a.map((x) => x.slot)).toEqual([1, 2]);
    expect(a[0]?.color).toBe("#5fbf5a");
    expect(a[0]?.age).toBeGreaterThan(1.9);
    expect(a[1]?.age).toBeLessThan(0.1);
    st.apply(present([]));
    expect(st.view().apprentices).toBeUndefined();
  });

  it("the snapshot sets them too, and a hidden hall shows none", () => {
    const st = mk();
    st.apply(snap({ apprentices: [{ slot: 4, color: "#010203" }] }));
    expect(st.view().apprentices?.map((x) => x.slot)).toEqual([4]);
    st.setLink("paused");
    expect(st.view().apprentices).toBeUndefined();
  });

  it("!attack makes that apprentice strike and the bolt starts at it; !bet makes it throw a coin to the scale", () => {
    const st = mk();
    st.apply(present([[2, "#e05a4a"], [5, "#4a8ae0"]]));
    run(st, 1);
    st.apply({ type: "viewer.attacked", ts: T0, slot: 2 });
    const v = st.view();
    expect(v.apprentices?.find((x) => x.slot === 2)?.gesture).toMatchObject({ kind: "sword", age: 0 });
    expect(v.apprentices?.find((x) => x.slot === 5)?.gesture).toBeUndefined();
    const bolt = v.effects.find((e) => e.kind === "attack");
    expect(bolt && "fromX" in bolt ? bolt.fromX : -1).toBe(APPRENTICE_AT[2]!.x);
    run(st, GESTURE_SECONDS.sword + 0.1);
    expect(st.view().apprentices?.find((x) => x.slot === 2)?.gesture).toBeUndefined();
    st.apply({ type: "viewer.bet", ts: T0, slot: 5, side: "green" });
    expect(st.view().apprentices?.find((x) => x.slot === 5)?.gesture).toMatchObject({ kind: "coin" });
    run(st, GESTURE_SECONDS.coin + 0.1);
    expect(st.view().apprentices?.find((x) => x.slot === 5)?.gesture).toBeUndefined();
  });

  it("an attack or bet of a viewer without a place, or of an empty place, changes no apprentice", () => {
    const st = mk();
    st.apply(present([[0, "#e05a4a"]]));
    st.apply({ type: "viewer.attacked", ts: T0 });
    st.apply({ type: "viewer.attacked", ts: T0, slot: 6 });
    st.apply({ type: "viewer.bet", ts: T0, slot: 7, side: "red" });
    expect(st.view().apprentices?.[0]?.gesture).toBeUndefined();
  });

  it("reaches every hall of the tour", () => {
    const d = createDirector({ mode: "tour" });
    d.setLink("live");
    d.apply({ ...snap(), projects: [{ id: "a", label: "A", theme: "forge", goals: [] }, { id: "b", label: "B", theme: "forge", goals: [] }] } as StreamEvent);
    d.apply(present([[0, "#e05a4a"]]));
    run(d, 1);
    expect(d.view().apprentices).toHaveLength(1);
  });
});

describe("rules 40 and 41 in the demo", () => {
  it("the demo has a board, viewers who come and go, strokes and bets, all valid", () => {
    const out: StreamEvent[] = [];
    const src = demoSource(16);
    src.start((e) => out.push(e), () => undefined);
    for (let i = 0; i < 300 * 30; i++) src.advance?.(1 / 30);
    const snapshot = out[0] as Extract<StreamEvent, { type: "snapshot" }>;
    expect(snapshot.quests?.length).toBeGreaterThan(0);
    expect(snapshot.apprentices?.length).toBeGreaterThan(0);
    const types = new Set(out.map((e) => e.type));
    for (const t of ["viewers.present", "viewer.attacked", "viewer.bet", "quest.commits"]) expect(types.has(t as StreamEvent["type"]), t).toBe(true);
  });
});
