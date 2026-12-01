import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../../src/config/load.ts";
import { slugForPath } from "../../src/config/slug.ts";
import { proj, tmp, writeConfig } from "./helpers.ts";

let d: string;
const mk = (...n: string[]) => {
  const p = path.join(d, ...n);
  fs.mkdirSync(p, { recursive: true });
  return p;
};
beforeEach(() => {
  d = tmp();
});
afterEach(() => vi.unstubAllEnvs());

describe("loadConfig", () => {
  it("resolves projects, slugs and dirs", () => {
    const a = mk("a");
    const l = loadConfig(writeConfig(d, { projects: [proj("a", a)], state_dir: "./st", transcripts_dir: d }));
    expect(l.projects[0]!.path).toBe(a);
    expect(l.projects[0]!.slug).toBe(slugForPath(a));
    expect(l.stateDir).toBe(path.join(d, "st"));
    expect(l.transcriptsDir).toBe(d);
  });
  it("passes short through, and rejects more than 12 characters", () => {
    const a = mk("a");
    const l = loadConfig(writeConfig(d, { projects: [proj("a", a, { short: "AB" })], transcripts_dir: d }));
    expect(l.projects[0]!.short).toBe("AB");
    const n = loadConfig(writeConfig(d, { projects: [proj("a", a)], transcripts_dir: d }));
    expect("short" in n.projects[0]!).toBe(false);
    expect(() => loadConfig(writeConfig(d, { projects: [proj("a", a, { short: "x".repeat(13) })] }))).toThrow();
  });
  it("allows !attack by default", () => {
    const a = mk("a");
    const l = loadConfig(writeConfig(d, { projects: [proj("a", a)], transcripts_dir: d }));
    expect(l.config.chat.commands.allow).toContain("attack");
  });
  it("slug replaces non-alphanumerics", () => {
    expect(slugForPath("/home/x/My_Proj.1")).toBe("-home-x-My-Proj-1");
  });
  it("names the project when the directory is missing", () => {
    expect(() => loadConfig(writeConfig(d, { projects: [proj("ghost", path.join(d, "nope"))] }))).toThrow(/ghost/);
  });
  it("rejects a path under never (real path, segment boundary)", () => {
    const secret = mk("secret");
    const inner = mk("secret", "sub");
    const link = path.join(d, "link");
    fs.symlinkSync(inner, link);
    expect(() => loadConfig(writeConfig(d, { projects: [proj("a", link)], never: [secret] }))).toThrow(/real path/);
    expect(() => loadConfig(writeConfig(d, { projects: [proj("a", inner)], never: [secret] }))).toThrow(/never/);
    expect(() => loadConfig(writeConfig(d, { projects: [proj("a", secret)], never: [secret] }))).toThrow(/never/);
    const sib = mk("secret-two");
    expect(() => loadConfig(writeConfig(d, { projects: [proj("a", sib)], never: [secret] }))).not.toThrow();
  });
  it("rejects a path equal to never_exact but allows children", () => {
    const a = mk("a");
    const child = mk("a", "c");
    expect(() => loadConfig(writeConfig(d, { projects: [proj("a", a)], never_exact: [a] }))).toThrow(/never_exact/);
    expect(() => loadConfig(writeConfig(d, { projects: [proj("c", child)], never_exact: [a] }))).not.toThrow();
  });
  it("rejects duplicate id, path and slug", () => {
    const a = mk("a");
    const b = mk("b");
    expect(() => loadConfig(writeConfig(d, { projects: [proj("x", a), proj("x", b)] }))).toThrow(/duplicate project id/);
    const link = path.join(d, "alink");
    fs.symlinkSync(a, link);
    expect(() => loadConfig(writeConfig(d, { projects: [proj("x", a), proj("y", link)] }))).toThrow(/real path/);
    const s1 = mk("a.b");
    const s2 = mk("a_b");
    expect(() => loadConfig(writeConfig(d, { projects: [proj("x", s1), proj("y", s2)] }))).toThrow(/share the slug/);
  });
  it("rejects nested projects", () => {
    const a = mk("a");
    const c = mk("a", "c");
    expect(() => loadConfig(writeConfig(d, { projects: [proj("x", a), proj("y", c)] }))).toThrow(/inside/);
    expect(() => loadConfig(writeConfig(d, { projects: [proj("y", c), proj("x", a)] }))).toThrow(/inside/);
  });
  it("rejects 0.0.0.0 outside the container only", () => {
    const a = mk("a");
    const f = writeConfig(d, { projects: [proj("a", a)], listen: { host: "0.0.0.0", port: 4780 } });
    expect(() => loadConfig(f)).toThrow(/0\.0\.0\.0/);
    vi.stubEnv("CCSTREAM_IN_CONTAINER", "1");
    expect(() => loadConfig(f)).not.toThrow();
  });
  it("rejects schema violations", () => {
    expect(() => loadConfig(writeConfig(d, { projects: [] }))).toThrow(/invalid config/);
  });
});

describe("ended_seconds", () => {
  const cfg = (extra: Record<string, unknown>) => {
    const a = mk("a");
    return loadConfig(writeConfig(d, { projects: [proj("a", a)], transcripts_dir: d, ...extra }));
  };
  it("defaults to 30 minutes", () => {
    expect(cfg({}).config.ended_seconds).toBe(1800);
  });
  it("has an agent timeout of 10 minutes by default, 60..86400", () => {
    expect(cfg({}).config.agent_quiet_seconds).toBe(600);
    expect(cfg({ agent_quiet_seconds: 60 }).config.agent_quiet_seconds).toBe(60);
    expect(() => cfg({ agent_quiet_seconds: 59 })).toThrow();
  });
  it("accepts 60..86400 and rejects the rest", () => {
    expect(cfg({ ended_seconds: 60 }).config.ended_seconds).toBe(60);
    expect(cfg({ ended_seconds: 86400 }).config.ended_seconds).toBe(86400);
    expect(() => cfg({ ended_seconds: 59 })).toThrow();
    expect(() => cfg({ ended_seconds: 86401 })).toThrow();
    expect(() => cfg({ ended_seconds: 90.5 })).toThrow();
  });
});
