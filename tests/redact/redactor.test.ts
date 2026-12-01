import { describe, expect, it } from "vitest";
import { StreamEvent } from "../../src/events.ts";
import type { PauseReason } from "../../src/events.ts";
import type { ResolvedProject } from "../../src/ports.ts";
import type { RawFact } from "../../src/raw.ts";
import { Redactor } from "../../src/redact/redactor.ts";

const ROOT = "/work/proj";
const SID = "11111111-2222-3333-4444-555555555555";

function project(detail: "abstract" | "labels"): ResolvedProject {
  return { id: "proj", path: ROOT, slug: "x", repo: null, label: "Proj", theme: "forest", detail, sessions: "all", goals: [] };
}

function make(detail: "abstract" | "labels" = "labels", blocklist: string[] = []) {
  const raised: PauseReason[] = [];
  const r = new Redactor({
    projects: [project(detail)],
    tracked: { get: () => new Set(["src/a.ts"]) },
    blocklist,
    idleSeconds: 60,
    raise: (x) => raised.push(x),
  });
  return { r, raised };
}

const o = (ts: number, agentId: string | null = null) => ({ sessionId: SID, agentId, projectPath: ROOT, ts });
const types = (e: StreamEvent[]) => e.map((x) => x.type);

describe("Redactor", () => {
  it("starts a session once and aliases it", () => {
    const { r } = make();
    const a = r.push({ ...o(1000), kind: "seen", cwd: ROOT, version: "1" });
    expect(a).toEqual([{ type: "session.started", ts: 1000, project: "proj", session: "s1" }]);
    expect(r.push({ ...o(1001), kind: "seen", cwd: ROOT, version: "1" })).toEqual([]);
  });

  it("drops unknown projects and raises on anomalies", () => {
    const { r, raised } = make();
    expect(r.push({ ...o(1), projectPath: "/elsewhere", kind: "compacted" })).toEqual([]);
    expect(r.push({ kind: "anomaly", reason: "parse-error", projectPath: ROOT, ts: 1 })).toEqual([]);
    expect(raised).toEqual(["parse-error"]);
  });

  it("emits tool started/finished with file label only at labels detail", () => {
    const { r } = make("labels");
    r.push({ ...o(1), kind: "seen", cwd: ROOT, version: null });
    const e = r.push({ ...o(2), kind: "tool-use", toolUseId: "tu1", name: "Read", filePath: `${ROOT}/src/a.ts` });
    expect(e[0]).toMatchObject({ type: "tool.started", tool: "read", file: "src/a.ts", call: "c1", agent: "lead" });
    const f = r.push({ ...o(3), kind: "tool-result", toolUseId: "tu1", isError: false });
    expect(f[0]).toMatchObject({ type: "tool.finished", call: "c1", ok: true });
    expect(r.push({ ...o(4), kind: "tool-result", toolUseId: "tu1", isError: false })).toEqual([]);
    const { r: r2 } = make("abstract");
    const g = r2.push({ ...o(2), kind: "tool-use", toolUseId: "t", name: "Read", filePath: `${ROOT}/src/a.ts` });
    expect(JSON.stringify(g)).not.toContain("src/a.ts");
  });

  it("numbers agents per family and resolves parents and messages", () => {
    const { r } = make();
    const meta = (id: string, model: string, parent: string | null): RawFact => ({
      ...o(5, id), kind: "agent-meta", agentId: id, agentType: "Explore", model, spawnDepth: null, toolUseId: null, parentAgentId: parent,
    });
    const e1 = r.push(meta("a1", "claude-sonnet-4", null));
    const e2 = r.push(meta("a2", "claude-sonnet-4", "a1"));
    const e3 = r.push(meta("a3", "weird", "nope"));
    expect(e1.find((e) => e.type === "agent.spawned")).toMatchObject({ agent: "sonnet-1", parent: "lead", kind: "explore", depth: 1 });
    expect(e2.find((e) => e.type === "agent.spawned")).toMatchObject({ agent: "sonnet-2", parent: "sonnet-1", depth: 2 });
    expect(e3.find((e) => e.type === "agent.spawned")).toMatchObject({ agent: "agent-1", parent: "lead" });
    const m = r.push({ ...o(6), kind: "tool-use", toolUseId: "m", name: "SendMessage", messageTo: "a2" });
    expect(types(m)).toEqual(["tool.started", "message.sent"]);
    expect(m[1]).toMatchObject({ from: "lead", to: "sonnet-2" });
    const m2 = r.push({ ...o(7), kind: "tool-use", toolUseId: "m2", name: "SendMessage", messageTo: "stranger" });
    expect(m2[1]).toMatchObject({ to: null });
    const d = r.push({ ...o(8), kind: "agent-done", agentId: "a1", ok: true });
    expect(d[0]).toMatchObject({ type: "agent.finished", agent: "sonnet-1", ok: true });
  });

  it("thinking and compaction", () => {
    const { r } = make();
    const t = r.push({ ...o(1), kind: "assistant", model: "claude-opus-4", thinkingMs: 1200 });
    expect(t.map((e) => e.type)).toEqual(["session.started", "agent.spawned", "thinking"]);
    expect(r.push({ ...o(2), kind: "assistant", model: null, thinkingMs: null })).toEqual([]);
    expect(r.push({ ...o(3), kind: "compacted" })[0]?.type).toBe("context.compacted");
  });

  it("idles, reactivates, and batches orders", () => {
    const { r } = make();
    const T = 10 * 300_000;
    r.push({ ...o(T), kind: "seen", cwd: ROOT, version: null });
    expect(r.push({ ...o(T + 1000), kind: "human-turn" })).toEqual([]);
    r.push({ ...o(T + 2000), kind: "human-turn" });
    const t1 = r.tick(T + 10_000);
    expect(t1).toHaveLength(1);
    expect(t1[0]).toMatchObject({ type: "order.received", ts: T });
    r.push({ ...o(T + 11_000), kind: "human-turn" });
    expect(r.tick(T + 20_000)).toEqual([]);
    const t2 = r.tick(T + 400_000);
    expect(types(t2)).toEqual(["session.idle", "order.received"]);
    expect(t2[1]).toMatchObject({ ts: T + 300_000 });
    expect(r.tick(T + 500_000)).toEqual([]);
    const back = r.push({ ...o(T + 600_000), kind: "compacted" });
    expect(types(back)).toEqual(["session.active", "context.compacted"]);
  });

  it("snapshot shows current tool", () => {
    const { r } = make();
    r.push({ ...o(1), kind: "tool-use", toolUseId: "x", name: "Bash", command: "make test" });
    const s = r.snapshot(5, false);
    expect(s.sessions[0]?.agents[0]).toMatchObject({ agent: "lead", tool: "test" });
    r.push({ ...o(2), kind: "tool-result", toolUseId: "x", isError: null });
    expect(r.snapshot(5, true).sessions[0]?.agents[0]?.tool).toBeUndefined();
  });

  it("drops events and raises on scanner hits", () => {
    const { r, raised } = make("labels", ["proj"]);
    // blocklist hits the project id in every event: all dropped.
    expect(r.push({ ...o(1), kind: "compacted" })).toEqual([]);
    expect(raised).toContain("scanner-hit");
  });

  it("announces the lead's model once it is known, and again when it changes", () => {
    const { r } = make();
    r.push({ ...o(1), kind: "seen", cwd: ROOT, version: "1" });
    const first = r.push({ ...o(2), kind: "assistant", model: "claude-opus-4", thinkingMs: null });
    expect(first).toEqual([{ type: "agent.spawned", ts: 2, project: "proj", session: "s1", agent: "lead", model: "opus", kind: "lead", depth: 0 }]);
    expect(r.push({ ...o(3), kind: "assistant", model: "claude-opus-4", thinkingMs: null })).toEqual([]);
    expect(types(r.push({ ...o(4), kind: "assistant", model: "claude-sonnet-4", thinkingMs: null }))).toEqual(["agent.spawned"]);
  });
});

describe("Redactor alias tables (warm restart)", () => {
  const SID2 = "99999999-2222-3333-4444-555555555555";
  const fact = (sessionId: string, ts: number, agentId: string | null = null): RawFact =>
    ({ sessionId, agentId, projectPath: ROOT, ts, kind: "assistant", model: "claude-opus-4", thinkingMs: null }) as RawFact;

  function first() {
    const { r } = make();
    r.push(fact(SID, 1000));
    r.push(fact(SID2, 1001));
    r.push(fact(SID2, 1002, "agentX"));
    r.push(fact(SID2, 1003, "agentY"));
    return r;
  }

  it("reuses session and agent aliases after a restore, whatever the order", () => {
    const tables = first().exportAliases();
    const { r } = make();
    r.restoreAliases(JSON.parse(JSON.stringify(tables)));
    const started = r.push(fact(SID2, 2000));
    expect(started[0]).toMatchObject({ type: "session.started", session: "s2" });
    const spawned = r.push(fact(SID2, 2001, "agentY"));
    expect(spawned.find((e) => e.type === "agent.spawned")).toMatchObject({ agent: "opus-2" });
    const other = r.push(fact(SID, 2002));
    expect(other[0]).toMatchObject({ session: "s1" });
    // a new agent and a new session do not collide with the restored ones
    expect(r.push(fact(SID2, 2003, "agentZ")).find((e) => e.type === "agent.spawned")).toMatchObject({ agent: "opus-3" });
    expect(r.push(fact("77777777-2222-3333-4444-555555555555", 2004))[0]).toMatchObject({ session: "s3" });
  });

  it("starts fresh without a restore", () => {
    const { r } = make();
    expect(r.push(fact(SID2, 2000))[0]).toMatchObject({ session: "s1" });
  });
});
