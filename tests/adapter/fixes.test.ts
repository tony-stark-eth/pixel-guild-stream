import { mkdir, mkdtemp, rm, symlink, writeFile, appendFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TranscriptTailer } from "../../src/adapter/tail.ts";
import { createParseContext, parseLine } from "../../src/adapter/parse.ts";
import { classifyTranscriptPath, openTranscript } from "../../src/adapter/paths.ts";
import type { ResolvedProject } from "../../src/ports.ts";
import type { RawFact } from "../../src/raw.ts";

const SID = "11111111-2222-4333-8444-555555555555";
const NAMED = "am6-pdf-c2eb4e7b8323455c";
const PLAIN = "a0123456789abcdef";
const PROJECT = "/work/demo";
const TS = "2030-01-01T10:00:00.000Z";

describe("F1 named subagent ids", () => {
  it("accepts both id forms in file names", () => {
    expect(classifyTranscriptPath(`${SID}/subagents/agent-${NAMED}.jsonl`)).toMatchObject({ kind: "subagent", agentId: NAMED });
    expect(classifyTranscriptPath(`${SID}/subagents/agent-${NAMED}.meta.json`)).toMatchObject({ kind: "subagent-meta", agentId: NAMED });
    expect(classifyTranscriptPath(`${SID}/subagents/agent-${PLAIN}.jsonl`)).toMatchObject({ agentId: PLAIN });
    expect(classifyTranscriptPath(`${SID}/subagents/agent-am6-pdf.jsonl`)).toBeNull();
  });
  it("accepts a named id in a task-notification", () => {
    const c = createParseContext({ projectPath: PROJECT, sessionId: SID, agentId: null, knownVersions: [] });
    const line = JSON.stringify({
      type: "user", timestamp: TS, cwd: PROJECT, origin: { kind: "task-notification" },
      message: { content: `<task-id>${NAMED}</task-id><status>completed</status>` },
    });
    expect(parseLine(line, c).find((f) => f.kind === "agent-done")).toMatchObject({ agentId: NAMED, ok: true });
  });
  it("does not follow a symlink when opening", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "nofollow-"));
    try {
      await writeFile(path.join(dir, "secret.txt"), "x");
      await symlink(path.join(dir, "secret.txt"), path.join(dir, `${SID}.jsonl`));
      await expect(openTranscript(dir, `${SID}.jsonl`)).rejects.toThrow();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("F2 cwd outside the project", () => {
  it("drops lines without cwd until a cwd inside returns", () => {
    const c = createParseContext({ projectPath: PROJECT, sessionId: SID, agentId: null, knownVersions: [] });
    const asst = (extra: Record<string, unknown>) => JSON.stringify({ type: "assistant", timestamp: TS, message: {}, ...extra });
    expect(parseLine(asst({ cwd: PROJECT }), c).map((f) => f.kind)).toEqual(["seen", "assistant"]);
    expect(parseLine(asst({ cwd: "/elsewhere" }), c)).toEqual([]);
    expect(parseLine(asst({}), c)).toEqual([]);
    expect(parseLine(asst({}), c)).toEqual([]);
    expect(parseLine(asst({ cwd: PROJECT + "/sub" }), c).map((f) => f.kind)).toEqual(["seen", "assistant"]);
    expect(parseLine(asst({}), c).map((f) => f.kind)).toEqual(["assistant"]);
  });
});

describe("F5 meta files", () => {
  let root: string;
  let projDir: string;
  let tailer: TranscriptTailer | null = null;
  const facts: RawFact[] = [];
  const project = {
    id: "demo", path: PROJECT, slug: "-work-demo", repo: null, label: "Demo", theme: "t",
    detail: "labels", sessions: "all", goals: [],
  } as unknown as ResolvedProject;
  const asst = (id: string) =>
    JSON.stringify({ type: "assistant", timestamp: TS, cwd: PROJECT, version: "2.1.5", message: { model: "m", content: [{ type: "tool_use", id, name: "Bash", input: { command: "ls" } }] } });

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "f5-"));
    projDir = path.join(root, "-work-demo");
    await mkdir(projDir, { recursive: true });
    facts.length = 0;
  });
  afterEach(async () => {
    await tailer?.stop();
    await rm(root, { recursive: true, force: true });
  });

  it("skips metas that exist at startup and emits a new meta before the jsonl of its session", async () => {
    const sub = path.join(projDir, SID, "subagents");
    await mkdir(sub, { recursive: true });
    await writeFile(path.join(projDir, `${SID}.jsonl`), asst("m0") + "\n");
    await writeFile(path.join(sub, `agent-${PLAIN}.meta.json`), JSON.stringify({ agentType: "Explore" }));
    tailer = new TranscriptTailer({ transcriptsDir: root, projects: [project], sessions: { isAllowed: () => true }, knownVersions: [], pollMs: 3_600_000 });
    await tailer.start((f) => facts.push(f));
    await tailer.pollOnce();
    expect(facts).toEqual([]);

    await writeFile(path.join(sub, `agent-${NAMED}.meta.json`), JSON.stringify({ agentType: "Plan" }));
    await writeFile(path.join(sub, `agent-${NAMED}.jsonl`), asst("s1") + "\n");
    await appendFile(path.join(projDir, `${SID}.jsonl`), asst("m1") + "\n");
    await tailer.pollOnce();
    const kinds = facts.map((f) => f.kind);
    expect(kinds.filter((k) => k === "agent-meta")).toHaveLength(1);
    expect(kinds.indexOf("agent-meta")).toBeLessThan(kinds.indexOf("tool-use"));
    expect(facts.find((f) => f.kind === "agent-meta")).toMatchObject({ agentId: NAMED });
    expect(Number.isInteger(facts.find((f) => f.kind === "agent-meta")!.ts)).toBe(true);
  });
});
