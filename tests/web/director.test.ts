import { describe, expect, it } from "vitest";
import type { StreamEvent } from "../../src/events.ts";
import type { Director, StageMemory } from "../../web/src/stage/api.ts";
import { createDirector } from "../../web/src/stage/director.ts";
import { expectInvariants } from "./invariants.ts";

const T0 = Date.UTC(2026, 0, 1, 9, 5);
const DT = 1 / 30;

let callN = 0;
const tool = (project: string): StreamEvent =>
  ({ type: "tool.started", ts: T0, project, session: `${project}-s`, agent: "lead", call: `c${++callN}`, tool: "read" }) as StreamEvent;
const toolEnd = (project: string, call: string): StreamEvent =>
  ({ type: "tool.finished", ts: T0, project, session: `${project}-s`, agent: "lead", call, ok: true }) as StreamEvent;
const started = (project: string): StreamEvent =>
  ({ type: "session.started", ts: T0, project, session: `${project}-s` }) as StreamEvent;
const merged = (project: string, number: number): StreamEvent => ({ type: "pr.merged", ts: T0, project, number }) as StreamEvent;
const snapshot = (...ids: string[]): StreamEvent =>
  ({
    type: "snapshot",
    ts: T0,
    paused: false,
    projects: ids.map((id) => ({ id, label: id, theme: "forge", goals: [] })),
    sessions: [],
  }) as StreamEvent;
const feed = (d: Director, project: string, n: number): void => {
  for (let i = 0; i < n; i++) d.apply(tool(project));
};
function run(d: Director, seconds: number, each?: () => void): void {
  for (let i = 0; i < Math.round(seconds * 30); i++) {
    d.step(DT);
    each?.();
  }
}
const curtain = (d: Director): number | undefined => d.view().curtain;

describe("rule 24: first hall", () => {
  it("is the project of the first event with weight", () => {
    const d = createDirector({ mode: "tour" });
    expect(d.current()).toBeNull();
    d.apply(tool("b"));
    d.apply(tool("a"));
    expect(d.current()).toBe("b");
  });

  it("a first event without weight is only a guess", () => {
    const d = createDirector({ mode: "tour" });
    d.apply(started("a"));
    expect(d.current()).toBe("a");
    d.apply(tool("b"));
    expect(d.current()).toBe("b");
    expect(curtain(d)).toBeUndefined();
  });

  it("a snapshot picks its first project", () => {
    const d = createDirector({ mode: "tour" });
    d.apply(snapshot("c", "a"));
    expect(d.current()).toBe("c");
    d.apply(tool("a"));
    expect(d.current()).toBe("c");
  });

  it("a pinned project is the only hall and never switches", () => {
    const d = createDirector({ project: "a" });
    expect(d.current()).toBe("a");
    d.apply(tool("a"));
    feed(d, "b", 200);
    // coarse steps keep this fast on a busy machine; the invariants are checked now and then
    for (let i = 0; i < 2000; i++) {
      d.step(0.2);
      if (i % 100 === 0) expectInvariants(d.view());
    }
    expect(d.current()).toBe("a");
    expect(curtain(d)).toBeUndefined();
    expect(d.memories().map((m) => m.project)).toEqual(["a"]);
  });
});

describe("rule 24: switching", () => {
  it("to a much busier project only after 60 s in the hall", () => {
    const d = createDirector({ mode: "tour" });
    feed(d, "a", 20);
    run(d, 55);
    feed(d, "b", 40);
    run(d, 4, () => expect(curtain(d)).toBeUndefined());
    expect(d.current()).toBe("a");
    run(d, 2);
    expect(curtain(d)).toBeDefined();
    run(d, 2);
    expect(d.current()).toBe("b");
    expect(curtain(d)).toBeUndefined();
  });

  it("does not switch to a project that is not busy enough", () => {
    const d = createDirector({ mode: "tour" });
    feed(d, "a", 20);
    run(d, 55);
    feed(d, "b", 10);
    run(d, 30);
    expect(d.current()).toBe("a");
  });

  it("leaves an empty hall after 20 s", () => {
    const d = createDirector({ mode: "tour" });
    feed(d, "a", 1);
    feed(d, "b", 5);
    run(d, 18);
    expect(d.current()).toBe("a");
    expect(curtain(d)).toBeUndefined();
    run(d, 3);
    expect(curtain(d)).toBeDefined();
    run(d, 2);
    expect(d.current()).toBe("b");
  });

  it("tours to the most active other project after 300 s, or stays", () => {
    const d = createDirector({ mode: "tour" });
    d.apply(tool("a"));
    d.apply(started("b"));
    run(d, 5);
    let n = 0;
    run(d, 295, () => {
      if (++n % 150 === 0) {
        d.apply(tool("a"));
        d.apply(tool("a"));
        d.apply(tool("b"));
      }
    });
    expect(d.current()).toBe("a");
    run(d, 8);
    expect(d.current()).toBe("b");

    const lone = createDirector({ mode: "tour" });
    lone.apply(tool("a"));
    lone.apply(started("b"));
    run(lone, 20);
    feed(lone, "a", 30);
    run(lone, 300);
    expect(lone.current()).toBe("a");
    expect(curtain(lone)).toBeUndefined();
  });

  it("does not switch while the hall shows a card", () => {
    const d = createDirector({ mode: "tour" });
    feed(d, "a", 20);
    run(d, 57);
    d.apply(merged("a", 1));
    feed(d, "b", 100);
    run(d, 4);
    expect(d.view().card).not.toBeNull();
    expect(curtain(d)).toBeUndefined();
    run(d, 6);
    expect(d.view().card).toBeNull();
    run(d, 2);
    expect(d.current()).toBe("b");
  });

  it("does not switch while the link is not live", () => {
    const d = createDirector({ mode: "tour" });
    feed(d, "a", 20);
    run(d, 55);
    feed(d, "b", 40);
    d.setLink("offline");
    run(d, 20);
    expect(d.current()).toBe("a");
    expect(curtain(d)).toBeUndefined();
    d.setLink("live");
    run(d, 3);
    expect(d.current()).toBe("b");
  });

  it("closes the curtain 0 to 1, swaps at 1, and opens it again", () => {
    const d = createDirector({ mode: "tour" });
    feed(d, "a", 1);
    feed(d, "b", 5);
    const seen: number[] = [];
    let swappedAt: number | undefined;
    run(d, 25, () => {
      expectInvariants(d.view());
      const c = curtain(d);
      if (c !== undefined) seen.push(c);
      if (swappedAt === undefined && d.current() === "b") swappedAt = c;
    });
    expect(swappedAt).toBeGreaterThan(0.9);
    const peak = seen.indexOf(Math.max(...seen));
    expect(Math.max(...seen)).toBeGreaterThan(0.95);
    expect(seen.slice(0, peak).every((v, i, a) => i === 0 || v >= (a[i - 1] as number))).toBe(true);
    expect(seen.slice(peak).every((v, i, a) => i === 0 || v <= (a[i - 1] as number))).toBe(true);
    expect(seen[0]).toBeLessThan(0.2);
    expect(seen[seen.length - 1]).toBeLessThan(0.2);
    expect(curtain(d)).toBeUndefined();
    expect(seen.length).toBeGreaterThan(25); // about one second
    expect(seen.length).toBeLessThan(35);
  });

  it("pace divides all the times", () => {
    const d = createDirector({ mode: "tour", pace: 5 });
    feed(d, "a", 1);
    feed(d, "b", 5);
    run(d, 3.5);
    expect(curtain(d)).toBeUndefined();
    let frames = 0;
    run(d, 1.5, () => {
      if (curtain(d) !== undefined) frames++;
    });
    expect(frames).toBeGreaterThan(3); // 1 s of curtain, divided by 5
    expect(frames).toBeLessThan(9);
    expect(d.current()).toBe("b");
    expect(curtain(d)).toBeUndefined();
  });

  it("a tie goes to the snapshot order, else to the first appearance", () => {
    const go = (snap: boolean): string | null => {
      const d = createDirector({ mode: "tour" });
      if (snap) d.apply(snapshot("a", "c", "b"));
      feed(d, "a", 20);
      run(d, 55);
      feed(d, "b", 40);
      feed(d, "c", 40);
      run(d, 8);
      return d.current();
    };
    expect(go(false)).toBe("b");
    expect(go(true)).toBe("c");
    expect(go(true)).toBe("c");
  });
});

describe("rule 24: memories", () => {
  it("gives one entry per hall and takes them back", () => {
    const d = createDirector({ mode: "tour" });
    for (const p of ["a", "b"]) {
      d.apply(started(p));
      const t = tool(p);
      d.apply(t);
      d.apply(toolEnd(p, (t as { call: string }).call));
    }
    d.apply(merged("b", 1));
    const m = d.memories();
    expect(m.map((x) => x.project)).toEqual(["a", "b"]);
    expect(m[1]?.trophies).toBe(1);
    const again = createDirector({ mode: "tour", memories: JSON.parse(JSON.stringify(m)) as StageMemory[] });
    expect(again.memories().map((x) => x.project)).toEqual(["a", "b"]); // kept before any event
    again.apply(started("a"));
    again.apply(started("b"));
    const [a, b] = again.memories();
    expect(a?.counters).toEqual([1, 2, 0, 0]);
    expect(b?.counters).toEqual([1, 2, 0, 1]);
    expect(b?.trophies).toBe(1);
  });

  it("a pause does not lose the memories", () => {
    const d = createDirector({ mode: "tour" });
    d.apply(tool("a"));
    d.apply(tool("b"));
    d.setLink("offline");
    expect(d.memories()).toHaveLength(2);
  });
});
