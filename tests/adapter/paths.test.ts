import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isTranscriptFile, openTranscript } from "../../src/adapter/paths.ts";
import { slugForPath } from "../../src/adapter/slug.ts";

const U = "11111111-2222-4333-8444-555555555555";

describe("slugForPath", () => {
  it("replaces every character outside [A-Za-z0-9] with a dash", () => {
    expect(slugForPath("/home/user/Projects/tcg-scanner")).toBe("-home-user-Projects-tcg-scanner");
    expect(slugForPath("/tmp/claude-1000/-home-x/my_dir.v2")).toBe("-tmp-claude-1000--home-x-my-dir-v2");
    expect(slugForPath("/a b/ü")).toBe("-a-b--");
  });
});

describe("isTranscriptFile", () => {
  it("accepts exactly the three transcript shapes", () => {
    expect(isTranscriptFile(`${U}.jsonl`)).toBe(true);
    expect(isTranscriptFile(`${U}/subagents/agent-a0123456789abcdef.jsonl`)).toBe(true);
    expect(isTranscriptFile(`${U}/subagents/agent-am6-pdf-c2eb4e7b8323455c.jsonl`)).toBe(true);
    expect(isTranscriptFile(`${U}/subagents/agent-am6-pdf-c2eb4e7b8323455c.meta.json`)).toBe(true);
    expect(isTranscriptFile(`${U}/subagents/agent-a0123456789abcdef.meta.json`)).toBe(true);
  });
  it("rejects everything else", () => {
    for (const p of [
      "memory/MEMORY.md",
      "memory/x.jsonl",
      `${U}/tool-results/x.jsonl`,
      `${U}/workflows/x.jsonl`,
      `${U}/custom-title.json`,
      `${U}/subagents/other.jsonl`,
      `${U}/subagents/agent-am6-pdf-xyz.jsonl`,
      `${U}/subagents/agent-a0123abc.jsonl`,
      `${U}/subagents/agent-a..-c2eb4e7b8323455c/x.jsonl`,
      `${U}/subagents/agent-x.txt`,
      `${U}/subagents/agent-.jsonl`,
      `${U}/subagents/x/agent-a1.jsonl`,
      `${U}.jsonl.bak`,
      `${U}.json`,
      `../${U}.jsonl`,
      `/${U}.jsonl`,
      `${U}/../${U}.jsonl`,
      `${U}\\subagents\\agent-a1.jsonl`,
      `sub/${U}.jsonl`,
      "notauuid.jsonl",
      "",
    ]) {
      expect(isTranscriptFile(p), p).toBe(false);
    }
  });
});

describe("openTranscript", () => {
  it("refuses non-transcript paths without touching the disk", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "paths-"));
    try {
      await mkdir(path.join(dir, "memory"));
      await writeFile(path.join(dir, "memory", "MEMORY.md"), "x");
      await writeFile(path.join(dir, `${U}.jsonl`), "{}\n");
      await expect(openTranscript(dir, "memory/MEMORY.md")).rejects.toThrow(/not a transcript/);
      await expect(openTranscript(dir, `../${U}.jsonl`)).rejects.toThrow(/not a transcript/);
      const fh = await openTranscript(dir, `${U}.jsonl`);
      await fh.close();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
