import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { StreamEvent } from "../../src/events.ts";
import { History, countHistory, formatHistory, localDay, parseHistoryLine } from "../../src/history/history.ts";
import { StreamConfig } from "../../src/config/schema.ts";
import { tmp } from "../config/helpers.ts";

let dir: string;
const t = { now: new Date(2026, 11, 2, 10, 0, 0).getTime() };
beforeEach(() => {
  dir = tmp();
  t.now = new Date(2026, 11, 2, 10, 0, 0).getTime();
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
const hdir = () => path.join(dir, "history");
const make = (keepDays = 7) => new History({ dir, keepDays, now: () => t.now, setTimer: () => 1, clearTimer: () => {} });
const lines = (day: string) => fs.readFileSync(path.join(hdir(), `${day}.ndjson`), "utf8").trim().split("\n");
const ev = (type = "viewer.cheered", ts = 1) => ({ type, ts }) as unknown;
const snap = { type: "snapshot", ts: 5, paused: false, projects: [], sessions: [] };

describe("History", () => {
  it("appends valid events and snapshots as NDJSON in a local-date file, 0600 in a 0700 dir", () => {
    const h = make();
    h.handle(ev());
    h.handle(snap);
    h.handle(ev("viewer.attacked", 2));
    h.stop();
    const l = lines("2026-12-02");
    expect(l.map((x) => JSON.parse(x).type)).toEqual(["viewer.cheered", "snapshot", "viewer.attacked"]);
    expect(fs.statSync(path.join(hdir(), "2026-12-02.ndjson")).mode & 0o777).toBe(0o600);
    expect(fs.statSync(hdir()).mode & 0o777).toBe(0o700);
  });
  it("writes only StreamEvent-valid objects, exactly as parsed", () => {
    const h = make();
    h.handle(ev());
    h.handle({ type: "viewer.cheered", ts: 1, name: "SECRET" }); // extra field
    h.handle({ type: "nonsense", ts: 1 });
    h.handle({ type: "session.started", ts: 1, project: "p", session: "not-a-ref" });
    h.handle("a string");
    h.handle(null);
    h.stop();
    expect(h.rejected).toBe(5);
    const l = lines("2026-12-02");
    expect(l).toHaveLength(1);
    for (const x of l) expect(parseHistoryLine(x)).not.toBeNull(); // valid once `shown` is taken off
    expect(fs.readFileSync(path.join(hdir(), "2026-12-02.ndjson"), "utf8")).not.toContain("SECRET");
  });
  it("starts a new file at local midnight", () => {
    const h = make();
    h.handle(ev());
    t.now = new Date(2026, 11, 3, 0, 0, 5).getTime();
    h.handle(ev("viewer.attacked"));
    h.stop();
    expect(lines("2026-12-02")).toHaveLength(1);
    expect(lines("2026-12-03")).toHaveLength(1);
  });
  it("deletes day files older than keep_days and leaves other files alone", () => {
    fs.mkdirSync(hdir(), { recursive: true });
    for (const d of ["2026-11-20", "2026-11-25", "2026-11-26", "2026-12-01"]) fs.writeFileSync(path.join(hdir(), `${d}.ndjson`), "{}\n");
    fs.writeFileSync(path.join(hdir(), "notes.txt"), "keep");
    const h = make(7);
    h.handle(ev());
    h.stop();
    expect(fs.readdirSync(hdir()).sort()).toEqual(["2026-11-25.ndjson", "2026-11-26.ndjson", "2026-12-01.ndjson", "2026-12-02.ndjson", "notes.txt"]);
  });
  it("flushes on stop and not before the timer", () => {
    const h = make();
    h.handle(ev());
    expect(fs.existsSync(hdir())).toBe(false);
    h.stop();
    expect(lines("2026-12-02")).toHaveLength(1);
  });
});

describe("History screen time", () => {
  it("every line carries `shown`, the time the gate gave the event to the sinks, which is not the event's own ts", () => {
    const h = make();
    t.now = new Date(2026, 11, 2, 10, 0, 5).getTime();
    h.handle({ type: "viewer.cheered", ts: 1 }); // happened long before, shown now
    t.now += 30_000;
    h.handle({ type: "viewer.attacked", ts: 1 });
    h.stop();
    const rows = lines("2026-12-02").map((x) => JSON.parse(x));
    expect(rows[0]).toMatchObject({ type: "viewer.cheered", ts: 1, shown: new Date(2026, 11, 2, 10, 0, 5).getTime() });
    expect(rows[1].shown - rows[0].shown).toBe(30_000);
    expect(rows[0].shown).not.toBe(rows[0].ts);
  });

  it("parseHistoryLine gives the event exactly as the renderer got it plus the screen time; old lines without it still read", () => {
    const e = { type: "pr.merged", ts: 5, project: "demo", number: 3 };
    expect(parseHistoryLine(JSON.stringify({ ...e, shown: 99 }))).toEqual({ event: e, shown: 99 });
    expect(parseHistoryLine(JSON.stringify(e))).toEqual({ event: e });
    expect(StreamEvent.safeParse(parseHistoryLine(JSON.stringify({ ...e, shown: 99 }))?.event).success).toBe(true);
    expect(parseHistoryLine(JSON.stringify({ ...e, shown: "later" }))).toEqual({ event: e });
    for (const bad of ["not json", "[]", "null", JSON.stringify({ type: "nonsense", ts: 1 }), JSON.stringify({ ...e, extra: 1, shown: 1 })]) {
      expect(parseHistoryLine(bad), bad).toBeNull();
    }
  });
});

describe("History and new events", () => {
  it("stores pr.closed like any other valid event and refuses it with extra fields", () => {
    const h = make();
    h.handle({ type: "pr.closed", ts: 1, project: "demo", number: 4 });
    h.handle({ type: "pr.closed", ts: 1, project: "demo", number: 4, title: "no" });
    h.stop();
    expect(h.rejected).toBe(1);
    expect(lines("2026-12-02").map((x) => JSON.parse(x).type)).toEqual(["pr.closed"]);
  });
});

describe("history CLI and config", () => {
  it("counts events per type for a day", () => {
    const h = make();
    for (const e of [ev(), ev(), ev("viewer.attacked"), snap]) h.handle(e);
    h.stop();
    const c = countHistory(dir, "2026-12-02");
    expect(c).toEqual({ total: 4, types: [["viewer.cheered", 2], ["snapshot", 1], ["viewer.attacked", 1]] });
    expect(formatHistory("2026-12-02", c)).toBe("2026-12-02: 4 events\nviewer.cheered   2\nsnapshot         1\nviewer.attacked  1");
    expect(formatHistory("2026-12-01", countHistory(dir, "2026-12-01"))).toBe("2026-12-01: no history");
    expect(localDay(t.now)).toBe("2026-12-02");
  });
  it("is on by default with 7 days, and validates", () => {
    const base = { projects: [{ id: "a", path: "/x", label: "A", theme: "forge" }] };
    expect(StreamConfig.parse(base).history).toEqual({ enabled: true, keep_days: 7 });
    expect(StreamConfig.safeParse({ ...base, history: { keep_days: 0 } }).success).toBe(false);
    expect(StreamConfig.safeParse({ ...base, history: { keep_days: 30 } }).success).toBe(true);
    expect(StreamConfig.safeParse({ ...base, clips: { enabled: true } }).success).toBe(false);
  });
});
