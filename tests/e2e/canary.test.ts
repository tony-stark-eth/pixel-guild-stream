/**
 * End to end: a synthetic session full of canary tokens goes through the real
 * pipeline (tailer, redactor, scanner, gate). Nothing but the allowed event
 * vocabulary may come out. All data here is invented.
 */
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.ts";
import type { App } from "../../src/app.ts";
import { KNOWN_IGNORED_TYPES } from "../../src/adapter/parse.ts";
import { loadConfig } from "../../src/config/load.ts";
import type { LoadedConfig } from "../../src/config/load.ts";
import { SessionRegistry } from "../../src/config/sessions.ts";
import { slugForPath } from "../../src/config/slug.ts";
import type { StreamEvent } from "../../src/events.ts";
import { tmp, writeConfig } from "../config/helpers.ts";

const SID = "aaaaaaaa-1111-4111-8111-111111111111";
const SID_HIDDEN = "bbbbbbbb-2222-4222-8222-222222222222";
const SID_OTHER = "cccccccc-3333-4333-8333-333333333333";
const PLAIN = "a0123456789abcdef";
const NAMED = "am6-pdf-c2eb4e7b8323455c";
const T0 = Date.parse("2030-01-01T10:00:00.000Z");

// Fields the parser needs to work; every other string gets a canary.
const KEEP = new Set([
  "type", "timestamp", "cwd", "version", "id", "tool_use_id", "name", "subtype", "kind", "turnOrigin",
  "agentId", "status", "subagent_type", "model", "to", "file_path", "command", "agentType", "toolUseId",
  "parentAgentId", "operation",
]);
const tokens: string[] = [];
function fill(v: unknown, key = ""): unknown {
  if (typeof v === "string") {
    if (KEEP.has(key)) return v;
    const t = `CANARY${tokens.length + 1}Z`;
    tokens.push(t);
    return `${t} some words`;
  }
  if (Array.isArray(v)) return v.map((x) => fill(x, key));
  if (v !== null && typeof v === "object") {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x, k)]));
  }
  return v;
}

let root: string;
let proj: string;
let projDir: string;
let loaded: LoadedConfig;
let app: App;
let clockNow = T0 + 10_000;
const events: StreamEvent[] = [];
let lineNo = 0;
const ts = () => new Date(T0 + 1000 * ++lineNo).toISOString();

/** One transcript entry: canary-filled, with `cwd` unless given. */
function entry(type: string, extra: Record<string, unknown> = {}, cwd: string | null = proj): string {
  const base: Record<string, unknown> = {
    type, timestamp: ts(), version: "2.1.5", gitBranch: "feature/x", sessionId: "s", uuid: "u", requestId: "r",
    ...extra,
  };
  if (cwd !== null) base["cwd"] = cwd;
  return JSON.stringify(fill(base));
}
const use = (id: string, name: string, input: Record<string, unknown>, cwd: string | null = proj) =>
  entry("assistant", { message: { model: "claude-sonnet-x", content: [{ type: "text", text: "t" }, { type: "tool_use", id, name, input }] } }, cwd);
const result = (id: string, extra: Record<string, unknown> = {}) =>
  entry("user", { message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: "out", is_error: false }] }, toolUseResult: { stdout: "o", stderr: "e" }, ...extra });

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(cond: () => boolean, ms = 8000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("timeout");
    await wait(25);
  }
}
async function settle(): Promise<void> {
  let last = -1;
  for (;;) {
    await wait(300);
    if (events.length === last && events.length > 0) return;
    last = events.length;
  }
}
const has = (type: string) => events.some((e) => e.type === type);

function fakeFetch(): typeof fetch {
  return (async (input: string) => {
    const p = String(input).replace("https://api.github.com", "");
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    if (p.startsWith("/repos/o/r/git/trees")) return json({ tree: [{ type: "blob", path: "src/passive-tree.ts" }, { type: "tree", path: "src" }] });
    if (p.startsWith("/repos/o/r/pulls?")) return json([{ number: 7, state: "closed", title: "Merge passive tree", merged_at: new Date(T0).toISOString() }]);
    if (p.startsWith("/repos/o/r/pulls/")) return json({ additions: 3, deletions: 1, changed_files: 1 });
    if (p.startsWith("/repos/o/r/commits")) return json([{ sha: "a1" }]);
    if (p.startsWith("/repos/o/r/actions")) return json({ workflow_runs: [] });
    if (p === "/repos/o/r") return json({ private: false, default_branch: "main" });
    return new Response(null, { status: 404 });
  }) as unknown as typeof fetch;
}

beforeAll(async () => {
  root = tmp();
  proj = path.join(root, "work", "demo");
  fs.mkdirSync(proj, { recursive: true });
  const transcripts = path.join(root, "transcripts");
  projDir = path.join(transcripts, slugForPath(proj));
  const stateDir = path.join(root, "state");
  const gateDir = path.join(root, "gate");
  const outside = "/home/someone/CANARYoutsideZ";

  const main: string[] = [
    entry("system", { subtype: "init", content: "c" }),
    entry("user", { origin: { kind: "human" }, message: { role: "user", content: "please do CANARYprompt" } }),
    entry("assistant", { thinkingDurationMs: 1500, message: { model: "claude-opus-4", content: [{ type: "thinking", thinking: "hmm", signature: "sig" }, { type: "text", text: "hi" }] } }),
    use("toolu_bash", "Bash", { command: "curl -H 'x-api-key: sk-FAKEKEY1234567890abcd' https://example.test CANARYcmdZ", description: "d", timeout: 5 }),
    result("toolu_bash"),
    use("toolu_r1", "Read", { file_path: `${outside}/secret.ts` }),
    result("toolu_r1"),
    use("toolu_r2", "Read", { file_path: `${proj}/../other/CANARYdotdotZ.ts` }),
    result("toolu_r2"),
    use("toolu_r3", "Edit", { file_path: `${proj}/src/CANARYuntrackedZ.ts`, old_string: "a", new_string: "b" }),
    result("toolu_r3"),
    use("toolu_pt", "Read", { file_path: `${proj}/src/passive-tree.ts` }),
    result("toolu_pt"),
    use("toolu_ag1", "Agent", { description: "d", prompt: "p", subagent_type: "Explore", model: "haiku" }),
    result("toolu_ag1", { toolUseResult: { agentId: PLAIN, status: "completed", content: "c", prompt: "p" } }),
    use("toolu_ag2", "Agent", { description: "d", prompt: "p", subagent_type: "general-purpose" }),
    use("toolu_sm", "SendMessage", { to: NAMED, message: "m", summary: "s" }),
    use("toolu_sm2", "SendMessage", { to: "someone-CANARYtoZ", message: "m" }),
    entry("user", { origin: { kind: "task-notification" }, message: { role: "user", content: "x" } }),
    entry("system", { subtype: "compact_boundary", content: "c", compactMetadata: { trigger: "auto" } }),
  ];
  // The task-notification turn needs its tags; the rest of the text is canary.
  const notif = JSON.parse(main[main.length - 2]!) as { message: { content: string } };
  notif.message.content = `<task-id>${NAMED}</task-id><status>completed</status> ${(tokens.push("CANARYnotifZ"), "CANARYnotifZ")}`;
  main[main.length - 2] = JSON.stringify(notif);
  for (const t of KNOWN_IGNORED_TYPES) {
    main.push(
      entry(t, {
        content: "c", summary: "s", text: "t", lastPrompt: "lp", blob: "b",
        operation: "enqueue", attachment: { type: "hook", rendered: "r", content: "c" },
        nested: { a: ["x", { b: "y" }], c: { d: "z" } },
      }),
    );
  }

  const plain = [
    entry("user", { message: { role: "user", content: "sub prompt" } }),
    use("toolu_sub1", "Read", { file_path: `${proj}/src/passive-tree.ts` }),
    result("toolu_sub1"),
    entry("assistant", { thinkingDurationMs: 800, message: { model: "claude-haiku-x", content: [{ type: "thinking", thinking: "t" }] } }),
  ];
  const named = [
    use("toolu_n1", "Bash", { command: "ls CANARYnamedZ" }),
    result("toolu_n1"),
    // F2: leaves the project, so the lines after it (even without cwd) are dropped
    use("toolu_n2", "Bash", { command: "cat CANARYleftZ" }, "/home/someone/CANARYelsewhereZ"),
    use("toolu_n3", "Bash", { command: "cat CANARYnocwdZ" }, null),
    entry("assistant", { message: { model: "m", content: [{ type: "thinking", thinking: "CANARYthinkZ" }] }, thinkingDurationMs: 5 }, null),
    use("toolu_n4", "Read", { file_path: `${proj}/src/passive-tree.ts` }),
  ];

  const write = (rel: string, lines: string[] | string, dir = projDir) => {
    const f = path.join(dir, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, typeof lines === "string" ? lines : lines.join("\n") + "\n");
  };
  write(`${SID}.jsonl`, main);
  write(`${SID}/subagents/agent-${PLAIN}.jsonl`, plain);
  write(`${SID}/subagents/agent-${NAMED}.jsonl`, named);
  write(`${SID}/subagents/agent-${PLAIN}.meta.json`, JSON.stringify(fill({ agentType: "Explore", model: "haiku", spawnDepth: 1, toolUseId: "toolu_ag1", description: "d" })));
  write(`${SID}/subagents/agent-${NAMED}.meta.json`, JSON.stringify(fill({ agentType: "my-custom-agent", model: "claude-sonnet-x", spawnDepth: 1, toolUseId: "toolu_ag2", description: "d" })));
  // Must never be opened.
  write("memory/MEMORY.md", "CANARYmemoryZ");
  write(`${SID}/tool-results/x.txt`, "CANARYtoolresultZ");
  write(`${SID}/custom-title.json`, `{"title":"CANARYtitleZ"}`);
  // A session of the same project that is not shown.
  write(`${SID_HIDDEN}.jsonl`, [
    entry("user", { origin: { kind: "human" }, message: { content: "hidden" } }),
    use("toolu_h", "Read", { file_path: `${proj}/src/passive-tree.ts` }),
  ]);
  // A sibling directory that is not whitelisted.
  const sibling = path.join(transcripts, `${slugForPath(proj)}-steuer`);
  write(`${SID_OTHER}.jsonl`, [entry("user", { origin: { kind: "human" }, message: { content: "tax" } })], sibling);

  const file = writeConfig(root, {
    projects: [{ id: "demo", path: proj, repo: "o/r", label: "Demo", theme: "forest", detail: "labels", sessions: "tagged" }],
    transcripts_dir: transcripts,
    state_dir: stateDir,
    delay_seconds: 0,
    known_versions: ["2.1"],
  });
  loaded = loadConfig(file);
  new SessionRegistry(loaded.stateDir).show(SID);

  app = createApp(loaded, {
    fromStart: true, delaySeconds: 0, stateDir: gateDir, resumeOnStart: true,
    fetch: fakeFetch(), now: () => clockNow, pollMs: 50,
  });
  app.onEvent((e) => events.push(e));
  await app.start();
  await settle();
});

afterAll(async () => {
  await app?.stop();
  fs.rmSync(root, { recursive: true, force: true });
});

describe("canary pipeline", () => {
  it("lets no canary, id or path through", () => {
    const json = JSON.stringify([events, app.snapshot()]);
    expect(tokens.length).toBeGreaterThan(100);
    for (const t of tokens) expect(json).not.toContain(t);
    for (const bad of ["CANARY", "FAKEKEY", SID, SID.slice(0, 8), SID_HIDDEN, SID_OTHER, PLAIN, NAMED, "m6-pdf", "/home/", "/tmp/", root, "steuer", "passive-tree.ts.", "api.github"]) {
      expect(json, bad).not.toContain(bad);
    }
    expect(app.gate.paused).toBe(false);
  });

  it("reports the effective gate delay in the snapshot", () => {
    expect(app.snapshot().delay).toBe(0);
  });
  it("shows exactly one session alias", () => {
    const aliases = new Set(events.flatMap((e) => ("session" in e ? [e.session] : [])));
    expect([...aliases]).toEqual(["s1"]);
    expect(app.snapshot().sessions).toHaveLength(1);
  });

  it("emits the expected event types", async () => {
    clockNow += 6 * 60_000;
    app.tick();
    await waitFor(() => has("order.received"));
    const types = new Set(events.map((e) => e.type));
    for (const t of ["session.started", "agent.spawned", "tool.started", "tool.finished", "thinking", "message.sent", "context.compacted", "agent.finished", "order.received"]) {
      expect(types, t).toContain(t);
    }
    const files = events.flatMap((e) => (e.type === "tool.started" && e.file !== undefined ? [e.file] : []));
    expect(files.length).toBeGreaterThan(0);
    expect(new Set(files)).toEqual(new Set(["src/passive-tree.ts"]));
    expect(events.some((e) => e.type === "tool.started" && e.file === "src/passive-tree.ts")).toBe(true);
  });

  it("pauses on an unknown entry type and releases nothing afterwards", async () => {
    const main = path.join(projDir, `${SID}.jsonl`);
    fs.appendFileSync(main, JSON.stringify({ type: "brand-new-type", timestamp: ts(), cwd: proj, version: "2.1.5" }) + "\n");
    await waitFor(() => events.some((e) => e.type === "gate.paused" && e.reason === "unknown-entry-type"));
    expect(app.gate.paused).toBe(true);
    const count = events.length;
    fs.appendFileSync(main, use("toolu_late", "Read", { file_path: `${proj}/src/passive-tree.ts` }) + "\n");
    fs.appendFileSync(main, entry("system", { subtype: "compact_boundary" }) + "\n");
    clockNow += 60_000;
    app.tick();
    await wait(600);
    expect(events.length).toBe(count);
  });
});
