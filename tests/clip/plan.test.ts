import { describe, expect, it } from "vitest";
import { LegacyRuns, allowEvent, findCandidates, formatCandidates, planClip, readHistory } from "../../src/clip/plan.ts";
import type { StreamEvent } from "../../src/events.ts";
import { integratedOf, loudnessChain } from "../../src/clip/render.ts";

const T0 = Date.parse("2026-12-02T07:00:00Z");
const s = (sec: number): number => T0 + sec * 1000;

const snapshot = (sec: number, extra: Partial<Extract<StreamEvent, { type: "snapshot" }>> = {}): StreamEvent => ({
  type: "snapshot",
  ts: s(sec),
  paused: false,
  delay: 30,
  projects: [
    { id: "news", label: "News Aggregator", theme: "newsroom", goals: [] },
    { id: "secret", label: "Secret", theme: "forge", goals: [] },
  ],
  sessions: [
    { session: "s1", project: "news", state: "active", agents: [] },
    { session: "s2", project: "secret", state: "active", agents: [] },
  ],
  ...extra,
});

const text = (events: StreamEvent[]): string => events.map((e) => JSON.stringify(e)).join("\n") + "\n";
const allowed = new Set(["news"]);
const publicRepos = new Set(["news"]);

describe("readHistory", () => {
  it("adds the gate delay to gated events, not to snapshots and viewer events, and never goes back", () => {
    const lines = readHistory(
      text([snapshot(0), { type: "session.started", ts: s(1), project: "news", session: "s1" }, { type: "viewer.cheered", ts: s(20) }, { type: "session.idle", ts: s(2), project: "news", session: "s1" }]) + "not json\n{}\n",
    );
    expect(lines.map((l) => (l.at - T0) / 1000)).toEqual([0, 31, 31, 32]);
  });

  it("takes the recorded screen time (`shown`) where a line has it", () => {
    const withShown = JSON.stringify({ type: "session.started", ts: s(1), project: "news", session: "s1", shown: s(45) });
    const lines = readHistory(text([snapshot(0)]) + withShown + "\n" + JSON.stringify({ type: "session.idle", ts: s(2), project: "news", session: "s1", shown: s(40) }) + "\n");
    expect(lines.map((l) => (l.at - T0) / 1000)).toEqual([0, 45, 45]);
  });
});

describe("findCandidates", () => {
  const ritual = (start: number, end: number, ok: boolean, branch = "main", endBranch = branch): StreamEvent[] => [
    { type: "ci.started", ts: s(start), project: "news", total: 2, branch },
    { type: "ci.finished", ts: s(end), project: "news", ok, branch: endBranch },
  ];

  it("finds rituals with an outcome on screen and a demon slain by the next green run", () => {
    const lines = readHistory(text([snapshot(0), ...ritual(10, 100, false), ...ritual(200, 260, true)]));
    expect(findCandidates(lines).map((c) => [c.kind, c.ok, (c.at - T0) / 1000, ((c.start ?? 0) - T0) / 1000])).toEqual([
      ["ritual", false, 130, 40],
      ["demon", true, 290, 230],
    ]);
  });

  it("without run ids skips a result of another branch and a run that is not the first", () => {
    const other: StreamEvent[] = [
      { type: "ci.started", ts: s(10), project: "tcg", branch: "main" },
      { type: "ci.started", ts: s(11), project: "news", branch: "a" },
      { type: "ci.finished", ts: s(20), project: "news", ok: true, branch: "a" },
      { type: "ci.finished", ts: s(25), project: "tcg", ok: true, branch: "other" },
    ];
    expect(findCandidates(readHistory(text([snapshot(0), ...other])))).toEqual([]);
  });

  it("pairs by run id: another run of the same project neither ends nor hides the circle", () => {
    const runs: StreamEvent[] = [
      { type: "ci.started", ts: s(10), project: "news", run: 1, branch: "a" },
      { type: "ci.started", ts: s(12), project: "news", run: 2, branch: "main" },
      { type: "ci.finished", ts: s(30), project: "news", run: 2, ok: true, branch: "main" },
      { type: "ci.finished", ts: s(40), project: "news", run: 1, ok: false, branch: "a" },
    ];
    expect(findCandidates(readHistory(text([snapshot(0), ...runs]))).map((c) => [c.ok, (c.at - T0) / 1000, ((c.start ?? 0) - T0) / 1000])).toEqual([[false, 70, 40]]);
  });

  it("shows no second result while the first still plays", () => {
    const two: StreamEvent[] = [
      { type: "ci.started", ts: s(10), project: "news", run: 1 },
      { type: "ci.started", ts: s(11), project: "tcg", run: 2 },
      { type: "ci.finished", ts: s(30), project: "news", run: 1, ok: true },
      { type: "ci.finished", ts: s(31), project: "tcg", run: 2, ok: true },
    ];
    expect(findCandidates(readHistory(text([snapshot(0), ...two]))).map((c) => c.project)).toEqual(["news"]);
  });

  it("finds the merge that completes the daily raid, once", () => {
    const merged = (sec: number): StreamEvent => ({ type: "pr.merged", ts: s(sec), project: "news", number: sec });
    const lines = readHistory(text([snapshot(0, { raid: { done: 1, goal: 3, label: "Daily raid" } }), merged(10), merged(20), merged(30)]));
    expect(findCandidates(lines).map((c) => [c.kind, (c.at - T0) / 1000])).toEqual([["raid", 50]]);
    expect(formatCandidates("2026-12-02", findCandidates(lines), new Map([["news", "News Aggregator"]]))).toContain("daily raid complete (News Aggregator)");
  });
});

describe("planClip", () => {
  const ritual: StreamEvent[] = [
    snapshot(0),
    { type: "ci.started", ts: s(100), project: "news", total: 2, branch: "main" },
    { type: "tool.started", ts: s(200), project: "secret", session: "s2", agent: "lead", call: "c1", tool: "read" },
    { type: "ci.progress", ts: s(300), project: "news", done: 1, total: 2 },
    snapshot(350),
    { type: "ci.finished", ts: s(400), project: "news", ok: true, branch: "main" },
  ];

  it("shortens a long ritual: its start, a fast middle, the end", () => {
    const plan = planClip(readHistory(text(ritual)), { at: s(430), allowed, publicRepos });
    expect(plan.kind).toBe("ritual");
    expect(plan.label).toBe("News Aggregator");
    expect(plan.ok).toBe(true);
    const rel = plan.segments.map((g) => [(g.from - T0) / 1000, (g.to - T0) / 1000, g.speed]);
    expect(rel).toEqual([
      [127, 137, 1],
      [137, 418, Math.ceil(281 / 6)],
      [418, 442, 1],
    ]);
    expect(plan.seconds).toBeLessThan(45);
  });

  it("drops other projects and snapshots inside the clip, and starts from the snapshot before it", () => {
    const plan = planClip(readHistory(text(ritual)), { at: s(430), allowed, publicRepos });
    const types = plan.events.map((e) => e.event.type);
    expect(types).toEqual(["snapshot", "ci.started", "ci.progress", "ci.finished"]);
    const first = plan.events[0]!.event;
    expect(first.type === "snapshot" && first.projects.map((p) => p.id)).toEqual(["news"]);
    expect(first.type === "snapshot" && first.sessions.map((p) => p.project)).toEqual(["news"]);
  });

  it("is a plain window without a candidate nearby, and only a public project can be the subject", () => {
    const plan = planClip(readHistory(text(ritual)), { at: s(430), before: 5, after: 5, allowed, publicRepos: new Set() });
    expect(plan.kind).toBe("moment");
    expect(plan.segments).toEqual([{ from: s(425), to: s(435), speed: 1 }]);
    expect(() => planClip(readHistory(text(ritual)), { at: s(430), before: 60, after: 60, allowed, publicRepos })).toThrow(/at most/);
  });

  it("allowEvent keeps events without a project and drops other projects", () => {
    expect(allowEvent({ type: "viewer.cheered", ts: 1 }, allowed)).not.toBeNull();
    expect(allowEvent({ type: "session.started", ts: 1, project: "secret", session: "s2" }, allowed)).toBeNull();
  });
});

describe("loudness", () => {
  it("reads the integrated loudness of the ebur128 summary and builds the chain", () => {
    const stderr = "[Parsed_ebur128_0 @ 0x1] t: 1 M: -20 S: -20 I: -19.0 LUFS\n  Integrated loudness:\n    I:         -18.0 LUFS\n    Threshold: -28.4 LUFS\n";
    expect(integratedOf(stderr)).toBe(-18);
    expect(() => integratedOf("nothing")).toThrow(/integrated/);
    expect(loudnessChain(4)).toBe("volume=4.00dB,aresample=192000,alimiter=limit=0.7:attack=1:release=60:level=disabled,aresample=48000");
  });
});

describe("LegacyRuns", () => {
  it("keeps only the progress of the workflow on the circle when there are no run ids", () => {
    const l = new LegacyRuns();
    const keep = (e: StreamEvent): boolean => l.keep(e);
    expect(keep({ type: "ci.progress", ts: 1, project: "news", done: 6, total: 8 })).toBe(true); // no circle yet
    expect(keep({ type: "ci.started", ts: 1, project: "news", total: 2 })).toBe(true);
    expect(keep({ type: "ci.progress", ts: 2, project: "news", done: 1, total: 2 })).toBe(true);
    expect(keep({ type: "ci.progress", ts: 3, project: "news", done: 6, total: 8 })).toBe(false);
    expect(keep({ type: "ci.progress", ts: 3, project: "news", run: 9, done: 6, total: 8 })).toBe(true);
    expect(keep({ type: "ci.finished", ts: 4, project: "news", ok: true })).toBe(true);
    expect(keep({ type: "ci.progress", ts: 5, project: "news", done: 6, total: 8 })).toBe(true);
  });

  it("takes the first progress as the total when the start did not know it", () => {
    const l = new LegacyRuns();
    l.keep({ type: "ci.started", ts: 1, project: "news" });
    expect(l.keep({ type: "ci.progress", ts: 2, project: "news", done: 0, total: 2 })).toBe(true);
    expect(l.keep({ type: "ci.progress", ts: 3, project: "news", done: 5, total: 7 })).toBe(false);
  });
});
