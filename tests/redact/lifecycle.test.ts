import { describe, expect, it } from "vitest";
import { Redactor } from "../../src/redact/redactor.ts";
import type { ResolvedProject } from "../../src/ports.ts";

const ROOT = "/work/proj";
const SID = "11111111-2222-3333-4444-555555555555";
const project: ResolvedProject = { id: "proj", path: ROOT, slug: "x", repo: null, label: "Proj", theme: "forest", detail: "abstract", sessions: "all", goals: [] };
const make = (endedSeconds?: number) =>
  new Redactor({ projects: [project], tracked: { get: () => null }, blocklist: [], idleSeconds: 60, ...(endedSeconds ? { endedSeconds } : {}), raise: () => {} });
const o = (ts: number, agentId: string | null) => ({ sessionId: SID, agentId, projectPath: ROOT, ts });
const types = (e: { type: string }[]) => e.map((x) => x.type);
const meta = (ts: number, agentId: string) => ({
  ...o(ts, null), kind: "agent-meta" as const, agentId, agentType: "Explore", model: "haiku", spawnDepth: 1, toolUseId: null, parentAgentId: null,
});

describe("Redactor lifecycle", () => {
  it("announces a lazily created agent and re-announces on meta", () => {
    const r = make();
    r.push({ ...o(1000, null), kind: "seen", cwd: ROOT, version: null });
    const a = r.push({ ...o(1001, "a1"), kind: "assistant", model: "haiku", thinkingMs: null });
    expect(types(a)).toEqual(["agent.spawned"]);
    const ref = (a[0] as { agent: string }).agent;
    const m = r.push(meta(1002, "a1"));
    expect(m).toEqual([expect.objectContaining({ type: "agent.spawned", agent: ref, kind: "explore" })]);
  });
  it("announces a meta-first agent once", () => {
    const r = make();
    r.push({ ...o(1000, null), kind: "seen", cwd: ROOT, version: null });
    expect(types(r.push(meta(1001, "a1")))).toEqual(["agent.spawned"]);
  });
  it("hides a finished agent from the snapshot and revives it with the same ref", () => {
    const r = make();
    r.push({ ...o(1000, null), kind: "seen", cwd: ROOT, version: null });
    const ref = (r.push(meta(1001, "a1"))[0] as { agent: string }).agent;
    r.push({ ...o(1002, null), kind: "agent-done", agentId: "a1", ok: true });
    expect(r.snapshot(1003, false).sessions[0]!.agents.map((a) => a.agent)).toEqual(["lead"]);
    const again = r.push({ ...o(1004, "a1"), kind: "tool-use", toolUseId: "t", name: "Read" });
    expect(again[0]).toMatchObject({ type: "agent.spawned", agent: ref });
    expect(r.snapshot(1005, false).sessions[0]!.agents.map((a) => a.agent)).toContain(ref);
  });
  it("ends a session after endedSeconds and restarts it with the same alias", () => {
    const r = make(100);
    r.push({ ...o(1000, null), kind: "seen", cwd: ROOT, version: null });
    r.push(meta(1001, "a1"));
    expect(types(r.tick(1001 + 100_000))).toContain("session.ended");
    expect(r.snapshot(200_000, false).sessions).toEqual([]);
    expect(types(r.tick(300_000))).toEqual([]);
    const back = r.push({ ...o(400_000, null), kind: "compacted" });
    expect(back[0]).toEqual({ type: "session.started", ts: 400_000, project: "proj", session: "s1" });
    expect(r.snapshot(400_001, false).sessions[0]!.agents.map((a) => a.agent)).toEqual(["lead"]);
  });
  it("finishes a quiet agent, never the lead, and revives it on activity", () => {
    const r = new Redactor({ projects: [project], tracked: { get: () => null }, blocklist: [], idleSeconds: 60, agentQuietSeconds: 100, raise: () => {} });
    r.push({ ...o(1000, null), kind: "seen", cwd: ROOT, version: null });
    const ref = (r.push(meta(1000, "a1"))[0] as { agent: string }).agent;
    expect(types(r.tick(1000 + 99_000))).not.toContain("agent.finished");
    const done = r.tick(1000 + 100_000).filter((e) => e.type === "agent.finished");
    expect(done).toEqual([{ type: "agent.finished", ts: 101_000, project: "proj", session: "s1", agent: ref, ok: null }]);
    expect(r.tick(1000 + 500_000).filter((e) => e.type === "agent.finished")).toEqual([]);
    expect(r.snapshot(600_000, false).sessions[0]!.agents.map((a) => a.agent)).toEqual(["lead"]);
    const again = r.push({ ...o(700_000, "a1"), kind: "assistant", model: "haiku", thinkingMs: null });
    expect(again).toContainEqual(expect.objectContaining({ type: "agent.spawned", agent: ref }));
  });
  it("gives an agent with an open tool call three times as long", () => {
    const r = new Redactor({ projects: [project], tracked: { get: () => null }, blocklist: [], idleSeconds: 60, agentQuietSeconds: 100, raise: () => {} });
    r.push({ ...o(1000, null), kind: "seen", cwd: ROOT, version: null });
    r.push(meta(1000, "a1"));
    r.push({ ...o(1000, "a1"), kind: "tool-use", toolUseId: "t", name: "Bash", command: "npm test" });
    expect(types(r.tick(1000 + 299_000))).not.toContain("agent.finished");
    expect(types(r.tick(1000 + 300_000))).toContain("agent.finished");
  });
});

describe("present facts", () => {
  const present = (ts: number, idle: boolean) => ({ kind: "present" as const, sessionId: "real-id", agentId: null, projectPath: ROOT, ts, idle });
  it("starts a quiet session, idle or not, and shows it in the snapshot", () => {
    const r = make();
    expect(types(r.push(present(1000, false)))).toEqual(["session.started"]);
    expect(r.snapshot(2000, false).sessions.map((s) => s.state)).toEqual(["active"]);
    const r2 = make();
    expect(types(r2.push(present(1000, true)))).toEqual(["session.started", "session.idle"]);
    expect(r2.snapshot(2000, false).sessions.map((s) => s.state)).toEqual(["idle"]);
  });
  it("does nothing for a session that is already known", () => {
    const r = make();
    r.push(present(1000, false));
    expect(r.push(present(2000, true))).toEqual([]);
  });
});

describe("exhausted facts (rule 28)", () => {
  const ex = (ts: number) => ({ ...o(ts, null), kind: "exhausted" as const });
  const normal = (ts: number) => ({ ...o(ts, null), kind: "assistant" as const, model: "haiku", thinkingMs: null });
  it("emits session.exhausted once per state; a normal event ends the state", () => {
    const r = make();
    expect(types(r.push(ex(1000)))).toEqual(["session.started", "session.exhausted"]);
    expect(r.push(ex(2000))).toEqual([]);
    expect(types(r.push(normal(3000)))).not.toContain("session.exhausted");
    expect(types(r.push(ex(4000)))).toEqual(["session.exhausted"]);
  });
  it("carries only fixed fields", () => {
    const r = make();
    const e = r.push(ex(1000)).find((x) => x.type === "session.exhausted");
    expect(Object.keys(e!).sort()).toEqual(["project", "session", "ts", "type"]);
  });
});
