import { describe, expect, it } from "vitest";
import { REPLIES, cleanFeedback, commitReply, parseCommand, projectReply } from "../../src/chat/commands.ts";
import { buildMessage } from "../../src/chat/herald.ts";
import { FeedbackStore, FEEDBACK_MAX_LINES } from "../../src/chat/feedback.ts";
import type { FeedbackFs } from "../../src/chat/feedback.ts";

const U = { id: "9", login: "viewer" };

describe("parseCommand", () => {
  it("parses the five commands, case-insensitive, exact word", () => {
    for (const n of ["help", "about", "project", "pr", "commit", "cheer"]) {
      expect(parseCommand(`!${n.toUpperCase()}`, U)).toEqual({ name: n, arg: "", user: U });
    }
    expect(parseCommand("  !Help me please", U)?.name).toBe("help");
    expect(parseCommand("!feedback  make it   louder\t!", U)).toEqual({ name: "feedback", arg: "make it louder !", user: U });
  });
  it("ignores everything else", () => {
    for (const t of ["hello", "help", "!", "!helpme", "!prs", "!unknown x", "x !help", "", "   "]) {
      expect(parseCommand(t, U)).toBeNull();
    }
  });
  it("sees through invisible padding", () => {
    expect(parseCommand("!help͏\u{E0000}", U)?.name).toBe("help");
  });
  it("cleans feedback: control chars, whitespace, 300 characters", () => {
    expect(cleanFeedback("a\u0000b‮c\nd")).toBe("a bc d");
    expect(Array.from(cleanFeedback("x".repeat(500))).length).toBe(300);
    expect(parseCommand("!feedback   ", U)?.arg).toBe("");
  });
});

describe("bot lines never start with !", () => {
  it("fixed replies and herald messages", () => {
    const texts: string[] = [...Object.values(REPLIES), projectReply("Demo", "o/r"), commitReply("x")];
    const P = { id: "d", label: "Demo", repo: "o/r" };
    texts.push(
      buildMessage({ type: "pr.opened", ts: 1, project: "d", number: 1 }, P)!,
      buildMessage({ type: "pr.merged", ts: 1, project: "d", number: 1 }, P)!,
      buildMessage({ type: "ci.finished", ts: 1, project: "d", ok: true }, P)!,
      buildMessage({ type: "ci.finished", ts: 1, project: "d", ok: false }, P)!,
    );
    for (const t of texts) expect(t.startsWith("!")).toBe(false);
    for (const t of texts) expect(parseCommand(t, U)).toBeNull();
  });
});

describe("FeedbackStore", () => {
  it("writes JSON lines and stops at the cap", () => {
    const lines: string[] = [];
    const io: FeedbackFs = { countLines: () => FEEDBACK_MAX_LINES - 1, append: (_f, t) => void lines.push(t) };
    const s = new FeedbackStore("/state", io);
    expect(s.add(5, "viewer", "idea")).toBe(true);
    expect(JSON.parse(lines[0]!)).toEqual({ ts: 5, user: "viewer", text: "idea" });
    expect(lines[0]!.endsWith("\n")).toBe(true);
    expect(s.add(6, "viewer", "more")).toBe(false);
    expect(lines).toHaveLength(1);
  });
});

describe("!attack", () => {
  it("parses without an argument and is in the help text", async () => {
    const { parseCommand, REPLIES } = await import("../../src/chat/commands.ts");
    expect(parseCommand("!Attack now", { id: "1", login: "x" })).toEqual({ name: "attack", arg: "", user: { id: "1", login: "x" } });
    expect(REPLIES.help).toContain("!attack");
  });
});
