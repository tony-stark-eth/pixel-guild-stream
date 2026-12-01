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
});
