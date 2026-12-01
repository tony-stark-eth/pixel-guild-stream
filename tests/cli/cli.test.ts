import fs from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import { describe, expect, it, vi } from "vitest";
import { loadConfig } from "../../src/config/load.ts";
import { slugForPath } from "../../src/config/slug.ts";
import { buildCompose } from "../../src/cli/compose.ts";
import { main } from "../../src/cli/main.ts";
import * as c from "../../src/cli/commands.ts";
import { proj, tmp, U1, U2, writeConfig } from "../config/helpers.ts";

function setup() {
  const d = tmp();
  const pa = path.join(d, "proj-a");
  const pb = path.join(d, "proj-b");
  fs.mkdirSync(pa);
  fs.mkdirSync(pb);
  const tr = path.join(d, "transcripts");
  fs.mkdirSync(path.join(tr, slugForPath(pa)), { recursive: true });
  fs.mkdirSync(path.join(tr, "-unrelated-secret"), { recursive: true });
  fs.writeFileSync(path.join(tr, slugForPath(pa), `${U1}.jsonl`), "{}");
  fs.writeFileSync(path.join(tr, slugForPath(pa), `${U2}.jsonl`), "{}");
  const file = writeConfig(d, { projects: [proj("a", pa), proj("b", pb)], transcripts_dir: tr, state_dir: path.join(d, "state") });
  return { d, tr, pa, pb, file, l: loadConfig(file) };
}

describe("sessions / show / hide", () => {
  it("shows a unique prefix, hides, and prints states", () => {
    const { l } = setup();
    expect(c.sessionsTable(l)).toMatch(/not shown/);
    expect(c.showSession(l, U1.slice(0, 6) + "1")).toBe(U1);
    expect(c.sessionsTable(l)).toMatch(/11111111.*\s+shown/);
    c.hideSession(l, U1);
    expect(c.sessionsTable(l)).toMatch(/hidden/);
  });
  it("rejects ambiguous prefixes", () => {
    const { l } = setup();
    expect(() => c.showSession(l, "1111")).toThrow(/ambiguous/);
  });
});

describe("gate commands", () => {
  it("missing file means paused/startup; pause/resume/panic write the file", () => {
    const { l } = setup();
    expect(c.readGate(l.stateDir)).toMatchObject({ paused: true, reason: "startup" });
    c.resume(l.stateDir);
    expect(c.readGate(l.stateDir)).toMatchObject({ paused: false, reason: "manual" });
    c.panic(l.stateDir);
    const raw = JSON.parse(fs.readFileSync(path.join(l.stateDir, "gate.json"), "utf8"));
    expect(raw).toMatchObject({ paused: true, reason: "panic" });
    expect(typeof raw.since).toBe("number");
    expect(c.statusText(l.stateDir)).toMatch(/paused \(reason: panic/);
  });

  it("closing writes a pause with reason closing", () => {
    const { l } = setup();
    c.closing(l.stateDir);
    expect(JSON.parse(fs.readFileSync(path.join(l.stateDir, "gate.json"), "utf8"))).toMatchObject({ paused: true, reason: "closing" });
    expect(c.statusText(l.stateDir)).toMatch(/paused \(reason: closing/);
  });

  it("reads the file the running gate writes when it opens itself (reason null)", () => {
    const { l } = setup();
    fs.mkdirSync(l.stateDir, { recursive: true });
    fs.writeFileSync(path.join(l.stateDir, "gate.json"), JSON.stringify({ paused: false, reason: null, since: 1 }));
    expect(c.readGate(l.stateDir)).toMatchObject({ paused: false, reason: "resumed" });
    expect(c.statusText(l.stateDir)).toMatch(/^running/);
  });
});

describe("compose", () => {
  it("mounts only whitelisted slugs, never the transcripts root", () => {
    const { l, file, tr } = setup();
    const doc = parse(buildCompose(l, { configFile: file, uid: 1000, gid: 1001 }));
    const s = doc.services.ccstream;
    expect(s.user).toBe("1000:1001");
    expect(s.read_only).toBe(true);
    expect(s.cap_drop).toEqual(["ALL"]);
    expect(s.ports).toEqual(["127.0.0.1:4780:4780"]);
    const vols: string[] = s.volumes;
    const transcriptVols = vols.filter((v) => v.startsWith(tr));
    expect(transcriptVols).toHaveLength(l.projects.length);
    for (const p of l.projects) expect(vols).toContain(`${tr}/${p.slug}:/transcripts/${p.slug}:ro`);
    expect(vols.some((v) => v.split(":")[0] === tr)).toBe(false);
    expect(vols.join("\n")).not.toContain("unrelated");
    expect(s.tmpfs).toContain(`/transcripts/${l.projects[0]!.slug}/memory`);
    expect(vols.find((v) => v.includes("stream.config"))).toMatch(/:ro$/);
  });
});

describe("main", () => {
  it("returns 1 for config errors", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await main(["--config", "/nonexistent/x.yaml", "run"])).toBe(1);
    expect(main(["--config", "/nonexistent/x.yaml", "check"])).toBe(1);
    err.mockRestore();
  });
  it("check prints resolved projects", () => {
    const { file } = setup();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    expect(main(["--config", file, "check"])).toBe(0);
    expect(String(log.mock.calls[0]![0])).toMatch(/slug=/);
    log.mockRestore();
  });
});
