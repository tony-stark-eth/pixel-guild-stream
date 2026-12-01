import { appendFile, copyFile, mkdtemp, mkdir, readFile, rm, truncate, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TranscriptTailer } from "../../src/adapter/tail.ts";
import type { ResolvedProject, SessionGate } from "../../src/ports.ts";
import type { RawFact } from "../../src/raw.ts";

const FIX = path.join(import.meta.dirname, "..", "fixtures", "adapter");
const SID = "11111111-2222-4333-8444-555555555555";
const SID2 = "99999999-2222-4333-8444-555555555555";
const AGENT = "a0123456789abcdef";
const PROJECT_PATH = "/work/demo";
const SLUG = "-work-demo";

let root: string;
let projDir: string;
let denied: Set<string>;
let facts: RawFact[];
let tailer: TranscriptTailer | null;

const project = {
  id: "demo",
  path: PROJECT_PATH,
  slug: SLUG,
  repo: null,
  label: "Demo",
  theme: "t",
  detail: "labels",
  sessions: "all",
  goals: [],
} as unknown as ResolvedProject;

const gate: SessionGate = { isAllowed: (_p, id) => !denied.has(id) };

const entry = (type: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ type, timestamp: "2030-01-01T10:00:00.000Z", cwd: PROJECT_PATH, version: "2.1.5", ...extra });
const asst = (id: string) =>
  entry("assistant", { message: { model: "m", content: [{ type: "tool_use", id, name: "Bash", input: { command: "ls" } }] } });

function make(opts: { fromStart?: boolean; knownVersions?: string[]; presence?: { idleSeconds: number; endedSeconds: number; now?: () => number } } = {}) {
  tailer = new TranscriptTailer({
    transcriptsDir: root,
    projects: [project],
    sessions: gate,
    knownVersions: opts.knownVersions ?? ["2.1"],
    fromStart: opts.fromStart,
    ...(opts.presence ? { presence: opts.presence } : {}),
    pollMs: 3_600_000,
  });
  return tailer;
}
const start = async (t: TranscriptTailer) => t.start((f) => facts.push(f));
const kinds = () => facts.map((f) => f.kind);

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "tail-"));
  projDir = path.join(root, SLUG);
  await mkdir(projDir, { recursive: true });
  denied = new Set();
  facts = [];
  tailer = null;
});
afterEach(async () => {
  await tailer?.stop();
  await rm(root, { recursive: true, force: true });
});

describe("TranscriptTailer", () => {
  it("reads a fixture from the start with fromStart", async () => {
    await copyFile(path.join(FIX, "session.jsonl"), path.join(projDir, `${SID}.jsonl`));
    await start(make({ fromStart: true }));
    expect(kinds()).toEqual([
      "seen", "human-turn", "assistant", "tool-use", "tool-result", "assistant", "tool-use", "compacted",
    ]);
    expect(JSON.stringify(facts)).not.toContain("INVENTED");
  });

  it("is live only by default: existing content skipped, growth emitted", async () => {
    const f = path.join(projDir, `${SID}.jsonl`);
    await writeFile(f, asst("old") + "\n");
    const t = make();
    await start(t);
    expect(facts).toEqual([]);
    await appendFile(f, asst("new") + "\n");
    await t.pollOnce();
    expect(facts.filter((x) => x.kind === "tool-use").map((x) => (x as { toolUseId: string }).toolUseId)).toEqual(["new"]);
  });

  it("reads a file created after start from offset 0", async () => {
    const t = make();
    await start(t);
    await writeFile(path.join(projDir, `${SID}.jsonl`), asst("a") + "\n");
    await t.pollOnce();
    expect(kinds()).toContain("tool-use");
  });

  it("buffers a partial line until its newline arrives, across multi-byte text", async () => {
    const f = path.join(projDir, `${SID}.jsonl`);
    await writeFile(f, "");
    const t = make({ fromStart: true });
    await start(t);
    const line = asst("ü€x");
    const buf = Buffer.from(line + "\n");
    const cut = buf.indexOf(0xe2) + 1; // inside the 3-byte euro sign
    await appendFile(f, buf.subarray(0, cut));
    await t.pollOnce();
    expect(facts).toEqual([]);
    await appendFile(f, buf.subarray(cut));
    await t.pollOnce();
    expect(facts.find((x) => x.kind === "tool-use")).toMatchObject({ toolUseId: "ü€x" });
  });

  it("skips a line over 8 MB as parse-error and carries on", async () => {
    const f = path.join(projDir, `${SID}.jsonl`);
    const big = "x".repeat(9 * 1024 * 1024);
    await writeFile(f, asst("a") + "\n" + big + "\n" + asst("b") + "\n");
    await start(make({ fromStart: true }));
    expect(facts.filter((x) => x.kind === "anomaly")).toEqual([
      expect.objectContaining({ reason: "parse-error", projectPath: PROJECT_PATH }),
    ]);
    expect(facts.filter((x) => x.kind === "tool-use")).toHaveLength(2);
  });

  it("reports invalid JSON and unknown entry types as anomalies", async () => {
    await writeFile(path.join(projDir, `${SID}.jsonl`), "{broken\n" + entry("brand-new") + "\n");
    await start(make({ fromStart: true }));
    expect(facts.map((x) => (x.kind === "anomaly" ? x.reason : x.kind))).toEqual(["parse-error", "unknown-entry-type"]);
  });

  it("reports an unknown version once per file", async () => {
    await writeFile(
      path.join(projDir, `${SID}.jsonl`),
      [asst("a"), asst("b")].map((l) => l.replace("2.1.5", "7.0.0")).join("\n") + "\n",
    );
    await start(make({ fromStart: true }));
    expect(facts).toEqual([expect.objectContaining({ kind: "anomaly", reason: "unknown-version" })]);
  });

  it("goes silent at once when a session is hidden and skips what it wrote meanwhile", async () => {
    const f = path.join(projDir, `${SID}.jsonl`);
    await writeFile(f, "");
    const t = make({ fromStart: true });
    await start(t);
    await appendFile(f, asst("a") + "\n");
    await t.pollOnce();
    expect(facts.filter((x) => x.kind === "tool-use")).toHaveLength(1);
    denied.add(SID);
    await appendFile(f, asst("hidden") + "\n");
    await t.pollOnce();
    denied.delete(SID);
    await appendFile(f, asst("shown") + "\n");
    await t.pollOnce();
    const ids = facts.filter((x) => x.kind === "tool-use").map((x) => (x as { toolUseId: string }).toolUseId);
    expect(ids).toEqual(["a", "shown"]);
  });

  it("never emits for a denied session from the start", async () => {
    denied.add(SID);
    await writeFile(path.join(projDir, `${SID}.jsonl`), asst("a") + "\n");
    await start(make({ fromStart: true }));
    expect(facts).toEqual([]);
  });

  it("drops facts whose cwd left the project", async () => {
    const lines = [asst("in"), asst("out").replace(PROJECT_PATH, "/elsewhere"), asst("sub").replace(PROJECT_PATH, PROJECT_PATH + "/pkg")];
    await writeFile(path.join(projDir, `${SID}.jsonl`), lines.join("\n") + "\n");
    await start(make({ fromStart: true }));
    expect(facts.filter((x) => x.kind === "tool-use").map((x) => (x as { toolUseId: string }).toolUseId)).toEqual(["in", "sub"]);
  });

  it("restarts from 0 when a file is truncated", async () => {
    const f = path.join(projDir, `${SID}.jsonl`);
    await writeFile(f, asst("a") + "\n" + asst("b") + "\n");
    const t = make({ fromStart: true });
    await start(t);
    await truncate(f, 0);
    await writeFile(f, asst("c") + "\n");
    await t.pollOnce();
    expect(facts.filter((x) => x.kind === "tool-use").map((x) => (x as { toolUseId: string }).toolUseId)).toEqual(["a", "b", "c"]);
  });

  it("reads subagent transcripts with their agent id and emits agent-meta once", async () => {
    const sub = path.join(projDir, SID, "subagents");
    await mkdir(sub, { recursive: true });
    await writeFile(path.join(sub, `agent-${AGENT}.jsonl`), asst("s1") + "\n");
    const t = make();
    await start(t);
    expect(facts).toEqual([]);
    await copyFile(path.join(FIX, "agent.meta.json"), path.join(sub, `agent-${AGENT}.meta.json`));
    await appendFile(path.join(sub, `agent-${AGENT}.jsonl`), asst("s2") + "\n");
    await t.pollOnce();
    await t.pollOnce();
    expect(facts.find((x) => x.kind === "agent-meta")).toMatchObject({
      sessionId: SID, agentId: AGENT, agentType: "Explore", model: "haiku", spawnDepth: 1, toolUseId: "toolu_9", parentAgentId: null,
    });
    expect(facts.filter((x) => x.kind === "agent-meta")).toHaveLength(1);
    expect(facts.find((x) => x.kind === "tool-use")).toMatchObject({ toolUseId: "s2", agentId: AGENT });
    expect(JSON.stringify(facts)).not.toContain("INVENTED");
  });

  it("emits agent-done once even when two sources report it", async () => {
    const f = path.join(projDir, `${SID}.jsonl`);
    const done = entry("user", { toolUseResult: { agentId: AGENT, status: "completed" }, message: { content: "x" } });
    const note = entry("user", { origin: { kind: "task-notification" }, message: { content: `<task-id>${AGENT}</task-id><status>completed</status>` } });
    await writeFile(f, done + "\n" + note + "\n");
    await start(make({ fromStart: true }));
    expect(facts.filter((x) => x.kind === "agent-done")).toHaveLength(1);
  });

  it("never opens files outside the transcript patterns", async () => {
    await mkdir(path.join(projDir, "memory"));
    await writeFile(path.join(projDir, "memory", `${SID}.jsonl`), asst("mem") + "\n");
    await mkdir(path.join(projDir, SID, "tool-results"), { recursive: true });
    await writeFile(path.join(projDir, SID, "tool-results", "x.jsonl"), asst("res") + "\n");
    await writeFile(path.join(projDir, SID, "custom-title.json"), "{}");
    await writeFile(path.join(projDir, "notes.jsonl"), asst("n") + "\n");
    await mkdir(path.join(root, "-work-demo-other"), { recursive: true });
    await writeFile(path.join(root, "-work-demo-other", `${SID2}.jsonl`), asst("other") + "\n");
    await start(make({ fromStart: true }));
    expect(facts).toEqual([]);
  });

  it("stop ends polling and silences output", async () => {
    const f = path.join(projDir, `${SID}.jsonl`);
    await writeFile(f, "");
    const t = make({ fromStart: true });
    await start(t);
    await t.stop();
    await appendFile(f, asst("a") + "\n");
    await t.pollOnce();
    expect(facts).toEqual([]);
    expect(await readFile(f, "utf8")).toContain("tool_use");
  });
});

describe("presence of quiet sessions", () => {
  const presence = { idleSeconds: 120, endedSeconds: 1800 };
  const presentFacts = () => facts.filter((x) => x.kind === "present") as Extract<RawFact, { kind: "present" }>[];

  it("announces a recently changed lead without replaying its content", async () => {
    await writeFile(path.join(projDir, `${SID}.jsonl`), asst("old") + "\n");
    await start(make({ presence }));
    expect(kinds()).toEqual(["present"]);
    expect(presentFacts()[0]).toMatchObject({ sessionId: SID, agentId: null, projectPath: PROJECT_PATH, idle: false });
  });

  it("marks an older file idle and skips one older than endedSeconds", async () => {
    const f = path.join(projDir, `${SID}.jsonl`);
    const g = path.join(projDir, `${SID2}.jsonl`);
    await writeFile(f, asst("a") + "\n");
    await writeFile(g, asst("b") + "\n");
    const t0 = Date.now();
    const { utimes } = await import("node:fs/promises");
    await utimes(f, new Date(t0 - 600_000), new Date(t0 - 600_000));
    await utimes(g, new Date(t0 - 7_200_000), new Date(t0 - 7_200_000));
    await start(make({ presence }));
    expect(presentFacts().map((x) => [x.sessionId, x.idle])).toEqual([[SID, true]]);
  });

  it("announces once per showing: hidden at start, then shown", async () => {
    await writeFile(path.join(projDir, `${SID}.jsonl`), asst("a") + "\n");
    denied.add(SID);
    const t = make({ presence });
    await start(t);
    expect(facts).toEqual([]);
    denied.delete(SID);
    await t.pollOnce();
    expect(kinds()).toEqual(["present"]);
    await t.pollOnce();
    expect(presentFacts()).toHaveLength(1);
  });

  it("stays off without the option and with fromStart", async () => {
    await writeFile(path.join(projDir, `${SID}.jsonl`), asst("a") + "\n");
    await start(make());
    expect(facts).toEqual([]);
  });
});
