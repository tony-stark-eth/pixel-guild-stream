import { describe, expect, it } from "vitest";
import { KNOWN_IGNORED_TYPES, createParseContext, parseLine } from "../../src/adapter/parse.ts";
import type { RawFact } from "../../src/raw.ts";

const PROJECT = "/work/demo";
const SID = "11111111-2222-4333-8444-555555555555";
const TS = "2030-01-01T10:00:00.000Z";
const AGENT = "a0123456789abcdef";

function ctx(over: Partial<Parameters<typeof createParseContext>[0]> = {}) {
  return createParseContext({
    projectPath: PROJECT,
    sessionId: SID,
    agentId: null,
    knownVersions: ["2.1"],
    now: 42,
    ...over,
  });
}

const line = (o: unknown) => JSON.stringify(o);
const kinds = (f: RawFact[]) => f.map((x) => x.kind);
const entry = (type: string, extra: Record<string, unknown> = {}) => ({
  type,
  timestamp: TS,
  cwd: PROJECT,
  version: "2.1.9",
  ...extra,
});

describe("parseLine", () => {
  it("emits seen once, then again when cwd changes", () => {
    const c = ctx();
    const a = parseLine(line(entry("system")), c);
    expect(a).toEqual([
      expect.objectContaining({ kind: "seen", cwd: PROJECT, version: "2.1.9", ts: Date.parse(TS) }),
    ]);
    expect(parseLine(line(entry("system")), c)).toEqual([]);
    const b = parseLine(line(entry("system", { cwd: PROJECT + "/sub" })), c);
    expect(kinds(b)).toEqual(["seen"]);
  });

  it("reports a rate-limit error entry as exhausted and carries nothing else", () => {
    const c = ctx();
    c.lastCwd = PROJECT;
    const facts = parseLine(
      line(entry("assistant", { error: "rate_limit", isApiErrorMessage: true, apiError: { message: "INVENTED reset 5pm" }, message: { model: "<synthetic>", content: [{ type: "text", text: "INVENTED limit text" }] } })),
      c,
    );
    expect(kinds(facts)).toEqual(["exhausted"]);
    expect(JSON.stringify(facts)).not.toContain("INVENTED");
    // other errors and a bare marker without the flag are ordinary entries
    expect(kinds(parseLine(line(entry("assistant", { error: "overloaded", isApiErrorMessage: true, message: {} })), c))).toEqual(["assistant"]);
    expect(kinds(parseLine(line(entry("assistant", { error: "rate_limit", message: {} })), c))).toEqual(["assistant"]);
  });

  it("drops entries whose cwd left the project, including look-alike prefixes", () => {
    expect(parseLine(line(entry("assistant", { cwd: "/work/demo-other", message: {} })), ctx())).toEqual([]);
    expect(parseLine(line(entry("assistant", { cwd: "/work", message: {} })), ctx())).toEqual([]);
    expect(kinds(parseLine(line(entry("assistant", { cwd: "/work/demo/x", message: {} })), ctx()))).toContain(
      "assistant",
    );
  });

  it("parses assistant fields, thinking duration and allowlisted tool inputs", () => {
    const c = ctx();
    c.lastCwd = PROJECT;
    const facts = parseLine(
      line(
        entry("assistant", {
          thinkingDurationMs: 900,
          message: {
            model: "model-x",
            content: [
              { type: "text", text: "SECRET-TEXT" },
              { type: "tool_use", id: "t1", name: "Read", input: { file_path: "/work/demo/a.ts", offset: 1 } },
              { type: "tool_use", id: "t2", name: "NotebookEdit", input: { notebook_path: "/work/demo/n.ipynb", new_source: "SECRET" } },
              { type: "tool_use", id: "t3", name: "Bash", input: { command: "make test", description: "SECRET" } },
              { type: "tool_use", id: "t4", name: "Agent", input: { subagent_type: "Explore", model: "haiku", prompt: "SECRET", description: "SECRET" } },
              { type: "tool_use", id: "t5", name: "SendMessage", input: { to: "worker", message: "SECRET" } },
              { type: "tool_use", id: "t6", name: "Grep", input: { pattern: "SECRET" } },
              { type: "tool_use", id: "t7", name: "mcp__x__y", input: { file_path: "/nope" } },
            ],
          },
        }),
      ),
      c,
    );
    expect(facts[0]).toMatchObject({ kind: "assistant", model: "model-x", thinkingMs: 900 });
    const uses = facts.filter((f) => f.kind === "tool-use");
    expect(uses.map((u) => ({ ...u, sessionId: undefined, projectPath: undefined, ts: undefined, agentId: undefined }))).toEqual([
      { kind: "tool-use", toolUseId: "t1", name: "Read", filePath: "/work/demo/a.ts" },
      { kind: "tool-use", toolUseId: "t2", name: "NotebookEdit", filePath: "/work/demo/n.ipynb" },
      { kind: "tool-use", toolUseId: "t3", name: "Bash", command: "make test" },
      { kind: "tool-use", toolUseId: "t4", name: "Agent", subagentType: "Explore", subagentModel: "haiku" },
      { kind: "tool-use", toolUseId: "t5", name: "SendMessage", messageTo: "worker" },
      { kind: "tool-use", toolUseId: "t6", name: "Grep" },
      { kind: "tool-use", toolUseId: "t7", name: "mcp__x__y" },
    ].map((e) => ({ ...e, sessionId: undefined, projectPath: undefined, ts: undefined, agentId: undefined })));
    expect(JSON.stringify(facts)).not.toContain("SECRET");
  });

  it("reports thinkingMs null without a duration and model null without a model", () => {
    const c = ctx();
    c.lastCwd = PROJECT;
    expect(parseLine(line(entry("assistant", { message: { content: [] } })), c)).toEqual([
      expect.objectContaining({ kind: "assistant", model: null, thinkingMs: null }),
    ]);
  });

  it("parses tool results", () => {
    const c = ctx();
    c.lastCwd = PROJECT;
    const facts = parseLine(
      line(
        entry("user", {
          message: {
            content: [
              { type: "tool_result", tool_use_id: "t1", content: "SECRET" },
              { type: "tool_result", tool_use_id: "t2", is_error: true, content: "SECRET" },
            ],
          },
        }),
      ),
      c,
    );
    expect(facts).toEqual([
      expect.objectContaining({ kind: "tool-result", toolUseId: "t1", isError: null }),
      expect.objectContaining({ kind: "tool-result", toolUseId: "t2", isError: true }),
    ]);
    expect(JSON.stringify(facts)).not.toContain("SECRET");
  });

  describe("human turns", () => {
    const human = (extra: Record<string, unknown>, c = ctx()) => {
      c.lastCwd = PROJECT;
      return kinds(parseLine(line(entry("user", { message: { content: "x" }, ...extra })), c));
    };
    it("accepts origin.kind human and turnOrigin human", () => {
      expect(human({ origin: { kind: "human" } })).toEqual(["human-turn"]);
      expect(human({ turnOrigin: "human" })).toEqual(["human-turn"]);
    });
    it("rejects every other origin and entries without a marker", () => {
      expect(human({ origin: { kind: "task-notification" }, turnOrigin: "task_notification" })).toEqual([]);
      expect(human({ origin: { kind: "plugin", name: "p" }, turnOrigin: "system" })).toEqual([]);
      expect(human({ turnOrigin: "scheduled", isMeta: true })).toEqual([]);
      expect(human({})).toEqual([]);
      expect(human({ origin: { kind: "human" }, isMeta: true })).toEqual([]);
    });
    it("never reports a human turn from a subagent transcript", () => {
      expect(human({ origin: { kind: "human" } }, ctx({ agentId: AGENT }))).toEqual([]);
    });
  });

  describe("agent-done", () => {
    it("from a task-notification naming an agent", () => {
      const c = ctx();
      c.lastCwd = PROJECT;
      const content = `<task-notification><task-id>${AGENT}</task-id><tool-use-id>t</tool-use-id><status>completed</status><summary>SECRET</summary></task-notification>`;
      const facts = parseLine(line(entry("user", { origin: { kind: "task-notification" }, message: { content } })), c);
      expect(facts).toEqual([expect.objectContaining({ kind: "agent-done", agentId: AGENT, ok: true })]);
      expect(JSON.stringify(facts)).not.toContain("SECRET");
    });
    it("maps failed to false and unknown status to null", () => {
      const c = ctx();
      c.lastCwd = PROJECT;
      const mk = (s: string) =>
        parseLine(
          line(entry("user", { origin: { kind: "task-notification" }, message: { content: `<task-id>${AGENT}</task-id><status>${s}</status>` } })),
          c,
        );
      expect(mk("failed")[0]).toMatchObject({ ok: false });
      expect(mk("weird")[0]).toMatchObject({ ok: null });
    });
    it("ignores notifications of background shell tasks", () => {
      const c = ctx();
      c.lastCwd = PROJECT;
      const content = "<task-id>b1a2c3d4e</task-id><status>completed</status>";
      expect(parseLine(line(entry("user", { origin: { kind: "task-notification" }, message: { content } })), c)).toEqual([]);
    });
    it("from a synchronous Agent tool result, not from async_launched", () => {
      const c = ctx();
      c.lastCwd = PROJECT;
      const mk = (status: string) =>
        parseLine(
          line(entry("user", { toolUseResult: { agentId: AGENT, status, prompt: "SECRET" }, message: { content: [{ type: "tool_result", tool_use_id: "t" }] } })),
          c,
        );
      expect(mk("completed").map((f) => f.kind)).toEqual(["tool-result", "agent-done"]);
      expect(mk("async_launched").map((f) => f.kind)).toEqual(["tool-result"]);
    });
    it("ignores a string toolUseResult", () => {
      const c = ctx();
      c.lastCwd = PROJECT;
      expect(parseLine(line(entry("user", { toolUseResult: "agentId completed", message: { content: "x" } })), c)).toEqual([]);
    });
  });

  it("emits compacted for compact_boundary only", () => {
    const c = ctx();
    c.lastCwd = PROJECT;
    expect(kinds(parseLine(line(entry("system", { subtype: "compact_boundary" })), c))).toEqual(["compacted"]);
    expect(parseLine(line(entry("system", { subtype: "turn_duration" })), c)).toEqual([]);
  });

  it("ignores known entry types silently", () => {
    for (const type of KNOWN_IGNORED_TYPES) {
      expect(parseLine(line({ type, timestamp: TS, secret: "SECRET" }), ctx())).toEqual([]);
    }
    for (const type of ["queue-operation", "pr-link", "last-prompt", "attachment", "progress", "file-history-snapshot"]) {
      expect(KNOWN_IGNORED_TYPES.has(type)).toBe(true);
    }
  });

  it("reports an unknown entry type, including a missing type", () => {
    expect(parseLine(line({ type: "brand-new", timestamp: TS }), ctx())).toEqual([
      { kind: "anomaly", reason: "unknown-entry-type", projectPath: PROJECT, ts: Date.parse(TS) },
    ]);
    expect(parseLine(line({ nothing: 1 }), ctx())[0]).toMatchObject({ reason: "unknown-entry-type", ts: 42 });
  });

  it("reports invalid JSON, non-objects and over-long lines as parse-error", () => {
    expect(parseLine("{nope", ctx())).toEqual([{ kind: "anomaly", reason: "parse-error", projectPath: PROJECT, ts: 42 }]);
    expect(parseLine("[1]", ctx())[0]).toMatchObject({ reason: "parse-error" });
    expect(parseLine("x".repeat(8 * 1024 * 1024 + 1), ctx())[0]).toMatchObject({ reason: "parse-error" });
  });

  it("checks major.minor against knownVersions; empty list accepts all", () => {
    const e = line(entry("assistant", { version: "3.0.1", message: {} }));
    expect(parseLine(e, ctx())).toEqual([
      { kind: "anomaly", reason: "unknown-version", projectPath: PROJECT, ts: Date.parse(TS) },
    ]);
    expect(kinds(parseLine(e, ctx({ knownVersions: [] })))).toContain("assistant");
    expect(kinds(parseLine(line(entry("assistant", { version: "2.1.999", message: {} })), ctx()))).toContain("assistant");
    // a version check also covers entry types that are otherwise ignored
    expect(parseLine(line(entry("attachment", { version: "9.9.9" })), ctx())[0]).toMatchObject({ reason: "unknown-version" });
  });

  it("falls back to ctx.now for a missing or invalid timestamp", () => {
    const c = ctx();
    const f = parseLine(line({ type: "system", subtype: "compact_boundary", timestamp: "garbage", cwd: PROJECT }), c);
    expect(f.at(-1)).toMatchObject({ kind: "compacted", ts: 42 });
  });
});
