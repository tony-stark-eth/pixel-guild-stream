import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.ts";
import { loadConfig } from "../../src/config/load.ts";
import type { LoadedConfig } from "../../src/config/load.ts";
import type { AliasTables } from "../../src/redact/redactor.ts";
import type { Snapshot } from "../../src/events.ts";
import { consumeWarmAliases, consumeWarmSnapshot, writeWarmAliases, writeWarmSnapshot } from "../../src/gate/warm-snapshot.ts";
import { proj, tmp, writeConfig } from "../config/helpers.ts";

let d: string;
let loaded: LoadedConfig;
const file = () => path.join(loaded.stateDir, "warm-snapshot.json");
const info = (id: string) => ({ id, label: id, theme: "forge", goals: [] });
const snap = (project: string): Snapshot => ({
  type: "snapshot",
  ts: 5,
  paused: false,
  projects: [{ ...info(project), label: "STALE" }],
  sessions: [{ session: "s1", project, state: "active", agents: [{ agent: "lead", model: "opus", kind: "lead", depth: 0 }] }],
});

beforeEach(() => {
  d = tmp();
  const a = path.join(d, "a");
  fs.mkdirSync(a);
  fs.mkdirSync(path.join(d, "tr"));
  loaded = loadConfig(writeConfig(d, { projects: [proj("a", a)], state_dir: "./st", transcripts_dir: path.join(d, "tr"), delay_seconds: 30 }));
});
afterEach(() => fs.rmSync(d, { recursive: true, force: true }));

const make = () => createApp(loaded, { warm: true, github: false, pollMs: 50 });

describe("warm snapshot file", () => {
  it("is written 0600, read back with config projects, and consumed", () => {
    writeWarmSnapshot(loaded.stateDir, snap("a"));
    expect(fs.statSync(file()).mode & 0o777).toBe(0o600);
    const s = consumeWarmSnapshot(loaded.stateDir, true, [info("a")]);
    expect(s?.sessions).toHaveLength(1);
    expect(s?.projects[0]?.label).toBe("a");
    expect(fs.existsSync(file())).toBe(false);
  });
  it("drops sessions of projects that no longer exist, and is ignored on cold or broken", () => {
    writeWarmSnapshot(loaded.stateDir, snap("gone"));
    expect(consumeWarmSnapshot(loaded.stateDir, true, [info("a")])).toBeNull();
    writeWarmSnapshot(loaded.stateDir, snap("a"));
    expect(consumeWarmSnapshot(loaded.stateDir, false, [info("a")])).toBeNull();
    expect(fs.existsSync(file())).toBe(false);
    fs.writeFileSync(file(), "{nope");
    expect(consumeWarmSnapshot(loaded.stateDir, true, [info("a")])).toBeNull();
    expect(fs.existsSync(file())).toBe(false);
  });
});

describe("app warm restart", () => {
  it("seeds the first snapshot on a warm start and consumes the file", async () => {
    const first = createApp(loaded, { warm: true, github: false, pollMs: 50, resumeOnStart: true });
    await first.start();
    await first.stop(); // leaves warm.json (gate open)
    writeWarmSnapshot(loaded.stateDir, snap("a"));
    const app = make();
    await app.start();
    expect(app.gate.paused).toBe(false);
    const s = app.snapshot();
    expect(s.sessions).toHaveLength(1);
    expect(s.paused).toBe(false);
    expect(s.delay).toBe(30);
    expect(fs.existsSync(file())).toBe(false);
    await app.stop();
  });
  it("ignores and deletes the file on a cold start", async () => {
    writeWarmSnapshot(loaded.stateDir, snap("a"));
    const app = make();
    await app.start();
    expect(app.gate.paused).toBe(true);
    expect(app.snapshot().sessions).toEqual([]);
    expect(fs.existsSync(file())).toBe(false);
    await app.stop();
  });
  it("hands over to the real snapshot after the delay", async () => {
    const first = createApp(loaded, { warm: true, github: false, pollMs: 50, resumeOnStart: true });
    await first.start();
    await first.stop();
    writeWarmSnapshot(loaded.stateDir, snap("a"));
    const app = createApp(loaded, { warm: true, github: false, pollMs: 50, delaySeconds: 0 });
    const seen: string[] = [];
    app.onEvent((e) => seen.push(e.type));
    await app.start();
    await new Promise((r) => setTimeout(r, 2300));
    expect(app.snapshot().sessions).toEqual([]);
    expect(seen).toContain("snapshot");
    await app.stop();
  });
});

describe("warm alias tables", () => {
  const tables: AliasTables = { sessionCounter: 2, sessions: [
    { id: "real-id-1", alias: "s2", project: "a", familyCounts: { opus: 1 }, agents: { x: "opus-1" } },
    { id: "real-id-2", alias: "s1", project: "gone", familyCounts: {}, agents: {} },
  ] };
  const afile = () => path.join(loaded.stateDir, "warm-aliases.json");

  it("is 0600, warm only, consumed once, cut to known projects", () => {
    writeWarmAliases(loaded.stateDir, tables);
    expect(fs.statSync(afile()).mode & 0o777).toBe(0o600);
    const t = consumeWarmAliases(loaded.stateDir, true, new Set(["a"]));
    expect(t?.sessions.map((s) => s.alias)).toEqual(["s2"]);
    expect(t?.sessionCounter).toBe(2);
    expect(fs.existsSync(afile())).toBe(false);
    writeWarmAliases(loaded.stateDir, tables);
    expect(consumeWarmAliases(loaded.stateDir, false, new Set(["a"]))).toBeNull();
    expect(fs.existsSync(afile())).toBe(false);
  });
  it("a warm app start consumes the file and a cold start ignores it", async () => {
    const first = createApp(loaded, { warm: true, github: false, pollMs: 50, resumeOnStart: true });
    await first.start();
    await first.stop();
    writeWarmAliases(loaded.stateDir, tables);
    const warm = make();
    await warm.start();
    expect(fs.existsSync(afile())).toBe(false);
    await warm.stop();
    fs.rmSync(path.join(loaded.stateDir, "warm.json"), { force: true });
    writeWarmAliases(loaded.stateDir, tables);
    const cold = make();
    await cold.start();
    expect(cold.gate.paused).toBe(true);
    expect(fs.existsSync(afile())).toBe(false);
    await cold.stop();
  });
});
