import { describe, expect, it } from "vitest";
import { parseCommand, REPLIES } from "../../src/chat/commands.ts";
import type { CommandName } from "../../src/chat/commands.ts";
import { FeedbackStore } from "../../src/chat/feedback.ts";
import { Responder } from "../../src/chat/responder.ts";

function setup(over: { allow?: CommandName[]; project?: { label: string; repo: string | null } | null; pr?: string | null; greet?: boolean; ignoreIds?: string[] } = {}) {
  const t = { now: 1_000_000 };
  const said: string[] = [];
  const fb: { ts: number; user: string; text: string }[] = [];
  let cheers = 0;
  let paused = false;
  const r = new Responder({
    allow: over.allow ?? ["help", "about", "project", "pr", "cheer", "feedback"],
    herald: {
      say: (m) => void said.push(m),
      currentProject: over.project === undefined ? { label: "Demo", repo: "o/r" } : over.project,
      lastPrLine: over.pr === undefined ? "PRLINE" : over.pr,
    },
    greet: over.greet ?? false,
    ...(over.ignoreIds ? { ignoreIds: over.ignoreIds } : {}),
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
    const u = { id: user, login: `login-${user}` };
    r.onMessage(u, parseCommand(text, u));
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

describe("greeting", () => {
  it("greets a new chatter once, with the fixed text and no name", () => {
    const s = setup({ greet: true });
    s.say("hello there", "a");
    s.say("hello again", "a");
    expect(s.said).toEqual([REPLIES.greet]);
    expect(s.said.join()).not.toContain("login-");
    expect(REPLIES.greet.startsWith("👋 Welcome to the guild hall!")).toBe(true);
  });
  it("greets on a command too, after the command's own answer", () => {
    const s = setup({ greet: true });
    s.say("!project", "a");
    expect(s.said).toEqual(["🛠 Now in the hall: Demo · https://github.com/o/r", REPLIES.greet]);
  });
  it("counts a first !help or !about as greeted without an extra line", () => {
    const s = setup({ greet: true });
    s.say("!help", "a");
    s.say("!about", "b");
    s.t.now += 200_000;
    s.say("hi", "a");
    s.say("hi", "b");
    expect(s.said).toEqual([REPLIES.help, REPLIES.about]);
  });
  it("greets at most once per 120 s; others in that time count as greeted", () => {
    const s = setup({ greet: true });
    s.say("hi", "a");
    s.t.now += 119_000;
    s.say("hi", "b");
    s.t.now += 5_000;
    s.say("hi", "b");
    s.say("hi", "c");
    expect(s.said).toEqual([REPLIES.greet, REPLIES.greet]);
  });
  it("does not greet while paused and keeps the person unwelcomed", () => {
    const s = setup({ greet: true });
    s.setPaused(true);
    s.say("hi", "a");
    expect(s.said).toEqual([]);
    s.setPaused(false);
    s.say("hi", "a");
    expect(s.said).toEqual([REPLIES.greet]);
  });
  it("never greets ignored ids and is off by default", () => {
    const s = setup({ greet: true, ignoreIds: ["boss", "bot"] });
    s.say("hi", "boss");
    s.say("hi", "bot");
    expect(s.said).toEqual([]);
    const off = setup();
    off.say("hi", "x");
    expect(off.said).toEqual([]);
  });
  it("remembers at most 5000 ids, oldest first", () => {
    const s = setup({ greet: true });
    for (let i = 0; i < 5001; i++) {
      s.say("hi", `id${i}`);
      s.t.now += 121_000;
    }
    expect(s.said).toHaveLength(5001);
    s.say("hi", "id0"); // dropped from the list: greeted again
    expect(s.said).toHaveLength(5002);
    s.t.now += 121_000;
    s.say("hi", "id5000"); // still remembered
    expect(s.said).toHaveLength(5002);
  });
  it("answers !about with the fixed text", () => {
    const s = setup();
    s.say("!about");
    expect(s.said).toEqual([REPLIES.about]);
    expect(REPLIES.about).toContain("Nothing private is shown.");
  });
});

describe("present chatters", () => {
  it("only remembers the first list, then greets unknown ids once per 120 s", () => {
    const s = setup({ greet: true });
    s.r.onPresent(["a", "b"], true);
    expect(s.said).toEqual([]);
    s.r.onPresent(["a", "b", "c", "d"], false);
    expect(s.said).toEqual([REPLIES.greet]);
    s.t.now += 130_000;
    s.r.onPresent(["a", "b", "c", "d"], false); // c and d count as greeted
    expect(s.said).toHaveLength(1);
  });
  it("shares the list with written messages", () => {
    const s = setup({ greet: true });
    s.say("hi", "a");
    s.t.now += 130_000;
    s.r.onPresent(["a"], false);
    expect(s.said).toEqual([REPLIES.greet]);
  });
  it("skips ignored ids, stays silent while paused and greets later", () => {
    const s = setup({ greet: true, ignoreIds: ["boss"] });
    s.r.onPresent(["boss"], false);
    expect(s.said).toEqual([]);
    s.setPaused(true);
    s.r.onPresent(["x"], false);
    expect(s.said).toEqual([]);
    s.setPaused(false);
    s.r.onPresent(["x"], false);
    expect(s.said).toEqual([REPLIES.greet]);
  });
  it("does nothing when greeting is off", () => {
    const s = setup();
    s.r.onPresent(["x"], false);
    expect(s.said).toEqual([]);
  });
});
