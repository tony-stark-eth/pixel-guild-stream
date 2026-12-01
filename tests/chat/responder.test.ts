import { describe, expect, it } from "vitest";
import { parseCommand, REPLIES } from "../../src/chat/commands.ts";
import type { CommandName } from "../../src/chat/commands.ts";
import { FeedbackStore } from "../../src/chat/feedback.ts";
import { Responder } from "../../src/chat/responder.ts";

function setup(over: { allow?: CommandName[]; project?: { label: string; repo: string | null } | null; pr?: string | null } = {}) {
  const t = { now: 1_000_000 };
  const said: string[] = [];
  const fb: { ts: number; user: string; text: string }[] = [];
  let cheers = 0;
  let paused = false;
  const r = new Responder({
    allow: over.allow ?? ["help", "project", "pr", "cheer", "feedback"],
    herald: {
      say: (m) => void said.push(m),
      currentProject: over.project === undefined ? { label: "Demo", repo: "o/r" } : over.project,
      lastPrLine: over.pr === undefined ? "PRLINE" : over.pr,
    },
    isPaused: () => paused,
    cheer: () => void cheers++,
    feedback: new FeedbackStore("/s", {
      countLines: () => 0,
      append: (_f, line) => void fb.push(JSON.parse(line)),
    }),
    now: () => t.now,
  });
  let n = 0;
  const say = (text: string, user = `u${++n}`) => {
    const c = parseCommand(text, { id: user, login: `login-${user}` });
    if (c) r.handle(c);
  };
  return { r, t, said, fb, say, setPaused: (p: boolean) => void (paused = p), cheers: () => cheers };
}

describe("Responder", () => {
  it("answers the fixed texts", () => {
    const s = setup();
    s.say("!help");
    s.say("!project");
    s.say("!pr");
    expect(s.said).toEqual([
      REPLIES.help,
      "🛠 Now in the hall: Demo · https://github.com/o/r",
      "PRLINE",
    ]);
  });
  it("answers the quiet and no-quest texts", () => {
    const a = setup({ project: null, pr: null });
    a.say("!project");
    a.say("!pr");
    expect(a.said).toEqual([REPLIES.quiet, REPLIES.noPr]);
    const b = setup({ project: { label: "X", repo: null } });
    b.say("!project");
    expect(b.said).toEqual([REPLIES.quiet]);
  });
  it("answers each command type once per 30 s, globally", () => {
    const s = setup();
    s.say("!help");
    s.say("!help");
    s.t.now += 29_999;
    s.say("!help");
    expect(s.said).toHaveLength(1);
    s.t.now += 1;
    s.say("!help");
    expect(s.said).toHaveLength(2);
  });
  it("handles one user once per 20 s", () => {
    const s = setup();
    s.say("!help", "same");
    s.say("!project", "same");
    expect(s.said).toHaveLength(1);
    s.t.now += 20_000;
    s.say("!project", "same");
    expect(s.said).toHaveLength(2);
  });
  it("says the guild is resting while paused, and cheers nothing", () => {
    const s = setup();
    s.setPaused(true);
    s.say("!project");
    s.say("!pr");
    s.say("!cheer");
    expect(s.said).toEqual([REPLIES.resting, REPLIES.resting]);
    expect(s.cheers()).toBe(0);
  });
  it("cheer emits at most once per 10 s and gives no reply", () => {
    const s = setup();
    s.say("!cheer");
    s.say("!cheer");
    expect(s.cheers()).toBe(1);
    s.t.now += 10_000;
    s.say("!cheer");
    expect(s.cheers()).toBe(2);
    expect(s.said).toEqual([]);
  });
  it("stores feedback, replies at most once per 60 s, never echoes the text", () => {
    const s = setup();
    s.say("!feedback  add a dragon ");
    s.t.now += 25_000;
    s.say("!feedback more fire");
    expect(s.fb).toEqual([
      { ts: 1_000_000, user: expect.stringContaining("login-"), text: "add a dragon" },
      { ts: 1_025_000, user: expect.stringContaining("login-"), text: "more fire" },
    ]);
    expect(s.said).toEqual([REPLIES.noted]);
    s.t.now += 40_000;
    s.say("!feedback again");
    expect(s.said).toEqual([REPLIES.noted, REPLIES.noted]);
    expect(s.said.join()).not.toContain("dragon");
  });
  it("ignores empty feedback", () => {
    const s = setup();
    s.say("!feedback    ");
    expect(s.fb).toEqual([]);
    expect(s.said).toEqual([]);
  });
  it("respects the allow list", () => {
    const s = setup({ allow: ["help"] });
    s.say("!project");
    s.say("!cheer");
    s.say("!feedback x");
    expect(s.said).toEqual([]);
    expect(s.cheers()).toBe(0);
    expect(s.fb).toEqual([]);
    s.say("!help");
    expect(s.said).toEqual([REPLIES.help]);
  });
});
