import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../../src/config/load.ts";
import { proj, tmp, writeConfig } from "./helpers.ts";

afterEach(() => vi.unstubAllEnvs());

describe("canonical project paths and container mode", () => {
  it("rejects a non-canonical project path", () => {
    const d = tmp();
    const a = path.join(d, "a");
    fs.mkdirSync(a);
    expect(() => loadConfig(writeConfig(d, { projects: [proj("a", a + "/")] }))).not.toThrow();
    expect(() => loadConfig(writeConfig(d, { projects: [proj("a", path.join(d, "x", "..", "a"))] }))).not.toThrow();
    fs.symlinkSync(a, path.join(d, "l"));
    expect(() => loadConfig(writeConfig(d, { projects: [proj("a", path.join(d, "l"))] }))).toThrow(/real path/);
  });
  it("in a container skips existence checks and reads env dirs", () => {
    const d = tmp();
    vi.stubEnv("CCSTREAM_IN_CONTAINER", "1");
    vi.stubEnv("CCSTREAM_TRANSCRIPTS_DIR", "/transcripts");
    vi.stubEnv("CCSTREAM_STATE_DIR", "/state");
    const l = loadConfig(writeConfig(d, { projects: [proj("a", "/does/not/exist")], never: ["/also/missing"] }));
    expect(l.projects[0]!.path).toBe("/does/not/exist");
    expect(l.transcriptsDir).toBe("/transcripts");
    expect(l.stateDir).toBe("/state");
  });
});
