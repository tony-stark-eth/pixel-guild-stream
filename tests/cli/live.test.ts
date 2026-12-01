import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { formatEvent, readRecording, replaySchedule } from "../../src/cli/live.ts";
import type { StreamEvent } from "../../src/events.ts";
import { tmp } from "../config/helpers.ts";

describe("recordings", () => {
  const ok = JSON.stringify({ type: "session.started", ts: 1000, project: "demo", session: "s1" });
  it("formats a line", () => {
    expect(formatEvent(JSON.parse(ok))).toBe("00:00:01 demo s1 - session.started");
  });
  it("reads valid lines and aborts on the first invalid one", () => {
    const d = tmp();
    const good = path.join(d, "a.ndjson");
    fs.writeFileSync(good, ok + "\n" + ok + "\n");
    expect(readRecording(good)).toHaveLength(2);
    const bad = path.join(d, "b.ndjson");
    fs.writeFileSync(bad, ok + "\n" + JSON.stringify({ type: "session.started", ts: 1, project: "demo", session: "real-uuid" }) + "\n");
    expect(() => readRecording(bad)).toThrow(/line 2/);
  });
});

describe("replaySchedule", () => {
  const ev = (ts: number): StreamEvent => ({ type: "session.active", ts, project: "p", session: "s1" });
  it("orders by timestamp and scales by speed", () => {
    const plan = replaySchedule([ev(3000), ev(1000), ev(2000)], 2);
    expect(plan.map((p) => p.event.ts)).toEqual([1000, 2000, 3000]);
    expect(plan.map((p) => p.at)).toEqual([0, 500, 1000]);
  });
  it("cuts long gaps", () => {
    const plan = replaySchedule([ev(0), ev(1000), ev(3_601_000), ev(3_602_000)], 1, 5);
    expect(plan.map((p) => p.at)).toEqual([0, 1000, 6000, 7000]);
  });
});

describe("snapshot delay", () => {
  const base = { type: "snapshot", ts: 1, paused: false, projects: [], sessions: [] };
  it("is optional, an integer and bounded to 0..600", async () => {
    const { Snapshot } = await import("../../src/events.ts");
    expect(Snapshot.safeParse(base).success).toBe(true);
    expect(Snapshot.safeParse({ ...base, delay: 30 }).success).toBe(true);
    expect(Snapshot.safeParse({ ...base, delay: 0 }).success).toBe(true);
    expect(Snapshot.safeParse({ ...base, delay: 601 }).success).toBe(false);
    expect(Snapshot.safeParse({ ...base, delay: -1 }).success).toBe(false);
    expect(Snapshot.safeParse({ ...base, delay: 1.5 }).success).toBe(false);
  });
});
