import { describe, expect, it } from "vitest";
import { CLIP_COOLDOWN_MS, Clipper } from "../../src/clips/clipper.ts";
import type { ClipKind } from "../../src/clips/clipper.ts";
import { StreamConfig } from "../../src/config/schema.ts";
import type { StreamEvent } from "../../src/events.ts";

function setup(kinds: ClipKind[] = ["boss", "pr", "closing"]) {
  const t = { now: 1_000_000 };
  const calls: { script: string; args: string[] }[] = [];
  const c = new Clipper({ kinds, beforeS: 6, afterS: 20, now: () => t.now, spawn: (script, args) => void calls.push({ script, args }), script: "/x/clip.sh" });
  return { c, t, calls };
}
const ci = (project: string, ok: boolean): StreamEvent => ({ type: "ci.finished", ts: 1, project, ok });
const merged: StreamEvent = { type: "pr.merged", ts: 1, project: "demo", number: 1, title: "SECRET title" };
const paused = (reason: string): StreamEvent => ({ type: "gate.paused", ts: 1, reason }) as StreamEvent;

describe("Clipper", () => {
  it("clips a merged PR with fixed arguments only", () => {
    const s = setup();
    s.c.handle(merged);
    expect(s.calls).toEqual([{ script: "/x/clip.sh", args: ["pr", "6", "20"] }]);
    expect(JSON.stringify(s.calls)).not.toContain("SECRET");
  });
  it("clips the boss kill only on a green after a red of the same project", () => {
    const s = setup();
    s.c.handle(ci("a", true));
    s.c.handle(ci("a", false));
    s.c.handle(ci("b", true));
    expect(s.calls).toEqual([]);
    s.c.handle(ci("a", true));
    expect(s.calls.map((x) => x.args[0])).toEqual(["boss"]);
    s.t.now += CLIP_COOLDOWN_MS;
    s.c.handle(ci("a", true)); // boss is gone
    expect(s.calls).toHaveLength(1);
  });
  it("clips the closing pause but not other pauses", () => {
    const s = setup();
    s.c.handle(paused("manual"));
    s.c.handle(paused("panic"));
    expect(s.calls).toEqual([]);
    s.c.handle(paused("closing"));
    expect(s.calls.map((x) => x.args[0])).toEqual(["closing"]);
  });
  it("keeps a 120 s cooldown and respects the kinds list", () => {
    const s = setup(["pr"]);
    s.c.handle(paused("closing"));
    expect(s.calls).toEqual([]);
    s.c.handle(merged);
    s.t.now += CLIP_COOLDOWN_MS - 1;
    s.c.handle(merged);
    expect(s.calls).toHaveLength(1);
    s.t.now += 1;
    s.c.handle(merged);
    expect(s.calls).toHaveLength(2);
  });
  it("survives a spawn that throws", () => {
    const c = new Clipper({ kinds: ["pr"], beforeS: 1, afterS: 1, spawn: () => { throw new Error("nope"); } });
    expect(() => c.handle(merged)).not.toThrow();
  });
});

describe("clips config", () => {
  const base = { projects: [{ id: "a", path: "/x", label: "A", theme: "forge" }] };
  it("is off by default and validates", () => {
    expect(StreamConfig.parse(base).clips).toEqual({ enabled: false, before_s: 6, after_s: 20, kinds: ["boss", "pr", "closing"] });
    expect(StreamConfig.parse({ ...base, clips: { enabled: true, kinds: ["pr"] } }).clips.kinds).toEqual(["pr"]);
    expect(StreamConfig.safeParse({ ...base, clips: { kinds: ["x"] } }).success).toBe(false);
    expect(StreamConfig.safeParse({ ...base, clips: { after_s: 0 } }).success).toBe(false);
    expect(StreamConfig.safeParse({ ...base, clips: { after_s: 41 } }).success).toBe(false);
    expect(StreamConfig.safeParse({ ...base, clips: { before_s: 40, after_s: 40 } }).success).toBe(true);
    expect(StreamConfig.safeParse({ ...base, clips: { before_s: 40, after_s: 41 } }).success).toBe(false);
  });
});
