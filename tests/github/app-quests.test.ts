import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.ts";
import { loadConfig } from "../../src/config/load.ts";
import type { LoadedConfig } from "../../src/config/load.ts";
import type { StreamEvent } from "../../src/events.ts";
import { proj, tmp, writeConfig } from "../config/helpers.ts";

let d: string;
let loaded: LoadedConfig;
beforeEach(() => {
  d = tmp();
  const a = path.join(d, "a");
  fs.mkdirSync(a);
  fs.mkdirSync(path.join(d, "tr"));
  loaded = loadConfig(writeConfig(d, { projects: [proj("a", a, { repo: "o/r" })], state_dir: "./st", transcripts_dir: path.join(d, "tr") }));
});
afterEach(() => fs.rmSync(d, { recursive: true, force: true }));

const json = (body: unknown): Response => new Response(JSON.stringify(body), { status: 200 });
const fakeFetch = (async (input: string) => {
  const p = input.replace("https://api.github.com", "");
  if (p === "/repos/o/r") return json({ private: false, default_branch: "main" });
  if (p.startsWith("/repos/o/r/git/trees")) return json({ tree: [] });
  if (p.startsWith("/repos/o/r/pulls?")) return json([{ number: 7, state: "open", title: "Add passive tree search feature now", merged_at: null, updated_at: "2026-01-02T10:00:00Z" }]);
  if (p.startsWith("/repos/o/r/pulls/7")) return json({ commits: 3 });
  if (p.startsWith("/repos/o/r/commits")) return json([{ sha: "a1" }]);
  if (p.startsWith("/repos/o/r/actions/runs")) return json({ workflow_runs: [{ id: 1, status: "in_progress", conclusion: null, head_branch: "x", pull_requests: [{ number: 7 }], updated_at: "2026-01-02T10:00:00Z" }] });
  return new Response(null, { status: 404 });
}) as unknown as typeof fetch;

describe("quest board at start (rule 40)", () => {
  it("`ready` resolves right after the gate is decided, before the first GitHub poll is done", async () => {
    let release: () => void = () => {};
    const hold = new Promise<void>((r) => (release = r));
    const slow = (async (input: string) => {
      await hold;
      return fakeFetch(input);
    }) as unknown as typeof fetch;
    const app = createApp(loaded, { fetch: slow, resumeOnStart: true });
    const started = app.start();
    await app.ready; // does not wait for the poll
    expect(app.gate.paused).toBe(false);
    release();
    await started;
    await app.stop();
  });

  it("clients that connected during the first poll get a snapshot with the quests once it is done", async () => {
    const app = createApp(loaded, { fetch: fakeFetch, resumeOnStart: true });
    const events: StreamEvent[] = [];
    app.onEvent((e) => events.push(e));
    await app.start();
    const snaps = events.filter((e): e is Extract<StreamEvent, { type: "snapshot" }> => e.type === "snapshot");
    expect(snaps.at(-1)?.quests).toEqual([{ project: "a", number: 7, title: "Add passive tree search fea…", commits: 3, ci: "running" }]);
    expect(app.snapshot().quests).toHaveLength(1);
    await app.stop();
  });

  it("a paused start sends no early snapshot", async () => {
    const app = createApp(loaded, { fetch: fakeFetch });
    const events: StreamEvent[] = [];
    app.onEvent((e) => events.push(e));
    await app.start();
    expect(events.some((e) => e.type === "snapshot")).toBe(false);
    expect(app.snapshot().quests).toHaveLength(1); // a client that connects later still gets them
    await app.stop();
  });
});
