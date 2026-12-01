import { describe, expect, it } from "vitest";
import { StreamEvent } from "../../src/events.ts";
import { demoSource } from "../../web/src/source/demo.ts";
import { createStage } from "../../web/src/stage/index.ts";
import { expectInvariants } from "./invariants.ts";

function collect(seed: number, seconds: number): StreamEvent[] {
  const out: StreamEvent[] = [];
  const src = demoSource(seed);
  src.start((e) => out.push(e), () => undefined);
  for (let i = 0; i < seconds * 30; i++) src.advance?.(1 / 30);
  return out;
}

describe("demo source", () => {
  it("is deterministic for a seed and differs between seeds", () => {
    expect(collect(7, 300)).toEqual(collect(7, 300));
    expect(collect(7, 120)).not.toEqual(collect(8, 120));
  });

  it("emits only valid events, in time order, starting with the snapshot", () => {
    const events = collect(3, 600);
    expect(events[0]?.type).toBe("snapshot");
    expect(events[1]?.type).toBe("session.started");
    let last = 0;
    for (const e of events) {
      expect(() => StreamEvent.parse(e)).not.toThrow();
      expect(e.ts).toBeGreaterThanOrEqual(last);
      last = e.ts;
    }
    expect(events[0]?.ts).toBe(Date.UTC(2026, 0, 1, 9, 0));
    const types = new Set(events.map((e) => e.type));
    for (const t of ["order.received", "context.compacted", "commit.pushed", "pr.opened", "ci.finished", "message.sent", "agent.finished", "tool.started"]) {
      expect(types.has(t as StreamEvent["type"])).toBe(true);
    }
    expect(events.some((e) => e.type === "tool.started" && e.file !== undefined)).toBe(true);
    expect(events.some((e) => e.type === "tool.finished" && e.ok === false)).toBe(true);
  });

  it("spawns a crowd of 30 within two seconds", () => {
    const events = collect(5, 400);
    const spawns = events.filter((e) => e.type === "agent.spawned").map((e) => e.ts);
    let best = 0;
    for (let i = 0; i < spawns.length; i++) {
      let j = i;
      while (j < spawns.length && (spawns[j] as number) - (spawns[i] as number) <= 2000) j++;
      best = Math.max(best, j - i);
    }
    expect(best).toBeGreaterThanOrEqual(30);
  });

  it("soak: ten simulated minutes keep the stage within its invariants", () => {
    const stage = createStage({ project: "demo" });
    const src = demoSource(11);
    src.start((e) => stage.apply(StreamEvent.parse(e)), (s) => stage.setLink(s));
    let maxCrowd = 0;
    for (let i = 0; i < 600 * 30; i++) {
      src.advance?.(1 / 30);
      stage.step(1 / 30);
      if (i % 10 === 0) {
        const v = stage.view();
        expectInvariants(v);
        maxCrowd = Math.max(maxCrowd, v.hud.crowd);
      }
    }
    expect(maxCrowd).toBeGreaterThan(0);
    expect(stage.view().hud.status).toBe("demo");
    expect(stage.view().hud.title).toBe("Demo Guild");
  }, 30_000);
});
