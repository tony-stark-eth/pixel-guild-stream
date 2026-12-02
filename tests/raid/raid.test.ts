import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.ts";
import { Herald } from "../../src/chat/herald.ts";
import { loadConfig } from "../../src/config/load.ts";
import { StreamConfig } from "../../src/config/schema.ts";
import { Snapshot } from "../../src/events.ts";
import type { StreamEvent } from "../../src/events.ts";
import { Raid, nextWindow, windowStart } from "../../src/raid/raid.ts";
import { proj, tmp, writeConfig } from "../config/helpers.ts";

let dir: string;
const t = { now: new Date(2026, 11, 2, 10, 0, 0).getTime() };
beforeEach(() => {
  dir = tmp();
  t.now = new Date(2026, 11, 2, 10, 0, 0).getTime();
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
const merged = (n = 1): StreamEvent => ({ type: "pr.merged", ts: 1, project: "demo", number: n });
const make = (goal = 3, onComplete?: () => void) => new Raid({ stateDir: dir, goal, starts: "08:00", label: "Daily raid", now: () => t.now, ...(onComplete ? { onComplete } : {}) });

describe("raid windows", () => {
  it("starts at the latest HH:MM not after now, local time", () => {
    expect(windowStart(new Date(2026, 11, 2, 10, 0).getTime(), "08:00")).toBe(new Date(2026, 11, 2, 8, 0).getTime());
    expect(windowStart(new Date(2026, 11, 2, 7, 59).getTime(), "08:00")).toBe(new Date(2026, 11, 1, 8, 0).getTime());
    expect(nextWindow(new Date(2026, 11, 2, 10, 0).getTime(), "08:00")).toBe(new Date(2026, 11, 3, 8, 0).getTime());
  });
});

describe("Raid", () => {
  it("counts pr.merged only, completes once, and resets at the next window", () => {
    let done = 0;
    const r = make(2, () => done++);
    r.handle({ type: "commit.pushed", ts: 1, project: "demo", count: 1 });
    r.handle(merged(1));
    expect(r.view()).toEqual({ done: 1, goal: 2, label: "Daily raid" });
    r.handle(merged(2));
    r.handle(merged(3));
    expect(r.view().done).toBe(3);
    expect(done).toBe(1);
    t.now = new Date(2026, 11, 3, 8, 0, 1).getTime();
    expect(r.view().done).toBe(0);
    r.handle(merged(4));
    r.handle(merged(5));
    expect(done).toBe(2);
  });
  it("survives a restart in the same window, not into the next", () => {
    const a = make(5);
    a.handle(merged());
    a.handle(merged());
    expect(fs.statSync(path.join(dir, "raid.json")).mode & 0o777).toBe(0o600);
    expect(make(5).view().done).toBe(2);
    t.now = new Date(2026, 11, 3, 9, 0).getTime();
    expect(make(5).view().done).toBe(0);
  });
  it("a restart after completion does not celebrate again", () => {
    let n = 0;
    const a = make(1, () => n++);
    a.handle(merged());
    const b = make(1, () => n++);
    b.handle(merged());
    expect(n).toBe(1);
  });
  it("ignores a broken file", () => {
    fs.writeFileSync(path.join(dir, "raid.json"), "{nope");
    expect(make().view().done).toBe(0);
  });
});

describe("raid config and snapshot", () => {
  const base = { projects: [{ id: "a", path: "/x", label: "A", theme: "forge" }] };
  it("is off by default with goal 5 at 08:00 and validates", () => {
    expect(StreamConfig.parse(base).raid).toEqual({ enabled: false, goal_merges: 5, starts: "08:00", label: "Daily raid" });
    expect(StreamConfig.safeParse({ ...base, raid: { starts: "8:00" } }).success).toBe(false);
    expect(StreamConfig.safeParse({ ...base, raid: { starts: "24:00" } }).success).toBe(false);
    expect(StreamConfig.safeParse({ ...base, raid: { goal_merges: 0 } }).success).toBe(false);
    expect(StreamConfig.safeParse({ ...base, raid: { enabled: true, goal_merges: 7, starts: "06:30", label: "Boss run" } }).success).toBe(true);
  });
  it("the snapshot carries raid {done, goal, label} when on, nothing when off, and still parses", async () => {
    const a = path.join(dir, "a");
    fs.mkdirSync(a);
    fs.mkdirSync(path.join(dir, "tr"));
    const cfg = (raid: object) => loadConfig(writeConfig(dir, { projects: [proj("a", a)], state_dir: "./st", transcripts_dir: path.join(dir, "tr"), raid }));
    const on = createApp(cfg({ enabled: true, goal_merges: 4 }), { warm: true, github: false, now: () => t.now });
    const s = on.snapshot();
    expect(s.raid).toEqual({ done: 0, goal: 4, label: "Daily raid" });
    expect(Snapshot.safeParse(s).success).toBe(true);
    const off = createApp(cfg({ enabled: false }), { warm: true, github: false, now: () => t.now });
    expect(off.snapshot().raid).toBeUndefined();
  });
});

describe("herald: closing chronicle names the raid", () => {
  it("adds complete or not reached", async () => {
    for (const [done, want] of [[5, "Daily raid: complete!"], [3, "Daily raid: 3/5, not reached."]] as const) {
      const sent: string[] = [];
      const h = new Herald({
        projects: [{ id: "demo", label: "Demo", repo: null }],
        events: ["pr.merged"],
        minGapSeconds: 10,
        blocklist: [],
        send: async (m) => (sent.push(m), { ok: true, status: 200 }),
        now: () => t.now,
        raid: () => ({ done, goal: 5 }),
      });
      h.handle({ type: "tool.started", ts: 1, project: "demo", session: "s1", agent: "lead", call: "c1", tool: "read" });
      h.handle({ type: "gate.paused", ts: 1, reason: "closing" });
      await new Promise((r) => setTimeout(r, 5));
      expect(sent.at(-1)).toContain(want);
      h.stop();
    }
  });
});
