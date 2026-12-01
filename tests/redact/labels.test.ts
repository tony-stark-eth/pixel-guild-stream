import { describe, expect, it } from "vitest";
import { agentKind, fileLabel, modelFamily } from "../../src/redact/labels.ts";

const tracked = new Set(["src/a.ts", "README.md", "weird name.txt"]);

describe("fileLabel", () => {
  const root = "/work/proj";
  it("labels tracked files", () => {
    expect(fileLabel(root, "/work/proj/src/a.ts", tracked)).toBe("src/a.ts");
    expect(fileLabel(root + "/", "/work/proj/./src//a.ts", tracked)).toBe("src/a.ts");
  });
  it("rejects dotdot, outside, untracked, schema failures, unknown tracked", () => {
    expect(fileLabel(root, "/work/proj/src/../src/a.ts", tracked)).toBeNull();
    expect(fileLabel(root, "/work/other/src/a.ts", tracked)).toBeNull();
    expect(fileLabel(root, "/work/proj-evil/src/a.ts", tracked)).toBeNull();
    expect(fileLabel(root, "/work/proj/src/b.ts", tracked)).toBeNull();
    expect(fileLabel(root, "/work/proj/weird name.txt", tracked)).toBeNull();
    expect(fileLabel(root, "relative/src/a.ts", tracked)).toBeNull();
    expect(fileLabel(root, "/work/proj/src/a.ts", null)).toBeNull();
  });
});

describe("modelFamily / agentKind", () => {
  it("maps families", () => {
    expect(modelFamily("claude-opus-4-1")).toBe("opus");
    expect(modelFamily("Sonnet")).toBe("sonnet");
    expect(modelFamily("claude-haiku-4")).toBe("haiku");
    expect(modelFamily("fable")).toBe("fable");
    expect(modelFamily("gpt-5")).toBe("other");
    expect(modelFamily(null)).toBe("other");
  });
  it("maps agent kinds", () => {
    expect(agentKind("general-purpose")).toBe("general");
    expect(agentKind("Explore")).toBe("explore");
    expect(agentKind("Plan")).toBe("plan");
    expect(agentKind("web-fetch")).toBe("fetch");
    expect(agentKind("fork")).toBe("fork");
    expect(agentKind("my-secret-agent")).toBe("custom");
    expect(agentKind("toString")).toBe("custom");
    expect(agentKind(null)).toBe("custom");
  });
});
