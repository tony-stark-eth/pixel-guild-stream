import { describe, expect, it } from "vitest";
import { parseCommand, REPLIES } from "../../src/chat/commands.ts";
import type { CommandName } from "../../src/chat/commands.ts";
import { FeedbackStore } from "../../src/chat/feedback.ts";
import { Responder } from "../../src/chat/responder.ts";
import { COMMIT_JOKES } from "../../src/fun/commit-jokes.ts";
import { scan } from "../../src/redact/scanner.ts";

function setup(over: { allow?: CommandName[]; project?: { label: string; repo: string | null } | null; pr?: string | null; greet?: boolean; ignoreIds?: string[]; jokes?: string[]; random?: () => number } = {}) {
  const t = { now: 1_000_000 };
  const said: string[] = [];
  const fb: { ts: number; user: string; text: string }[] = [];
  let cheers = 0;
  const cmds: string[] = [];
  const greets: boolean[] = [];
  let attacks = 0;
  let paused = false;
  const r = new Responder({
    allow: over.allow ?? ["help", "about", "project", "pr", "commit", "cheer", "attack", "feedback"],
    herald: {
      say: (m) => void said.push(m),
      currentProject: over.project === undefined ? { label: "Demo", repo: "o/r" } : over.project,
      lastPrLine: over.pr === undefined ? "PRLINE" : over.pr,
    },
    greet: over.greet ?? false,
    ...(over.jokes ? { jokes: over.jokes } : {}),
    ...(over.random ? { random: over.random } : {}),
    ...(over.ignoreIds ? { ignoreIds: over.ignoreIds } : {}),
    isPaused: () => paused,
    stats: { command: (n) => void cmds.push(n), greeting: (l) => void greets.push(l) },
    cheer: () => void cheers++,
    attack: () => void attacks++,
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
  return { r, t, said, fb, say, setPaused: (p: boolean) => void (paused = p), cheers: () => cheers, cmds, greets, attacks: () => attacks };
}

describe("Responder stats hooks", () => {
  it("reports commands by name and greetings, lurkers apart", () => {
    const s = setup({ greet: true });
    s.say("!help", "a");
    s.say("hello", "b");
    s.r.onPresent(["x"], true);
    s.t.now += 200_000;
    s.r.onPresent(["x", "y"], false);
    expect(s.cmds).toEqual(["help"]);
    expect(s.greets).toEqual([false, true]);
  });
});

describe("Responder !attack", () => {
  it("emits silently, 10 s per user, at most one per second overall", () => {
    const s = setup();
    s.say("!attack", "a");
    s.say("!attack", "b"); // same instant: global limit
    expect(s.attacks()).toBe(1);
    s.t.now += 1000;
    s.say("!attack", "b");
    expect(s.attacks()).toBe(2);
    s.t.now += 1000;
    s.say("!attack", "a"); // 2 s since a's last: per-user limit
    expect(s.attacks()).toBe(2);
    s.t.now += 8000;
    s.say("!attack", "a");
    expect(s.attacks()).toBe(3);
    expect(s.said).toEqual([]);
  });
  it("is silent while paused and when not allowed", () => {
    const s = setup();
    s.setPaused(true);
    s.say("!attack");
    expect(s.attacks()).toBe(0);
    const t = setup({ allow: ["help"] });
    t.say("!attack");
    expect(t.attacks()).toBe(0);
    expect(t.said).toEqual([]);
  });
});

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
    expect(REPLIES.about).toContain("Voice: ElevenLabs");
    expect(REPLIES.about).toContain("github.com/tony-stark-eth/pixel-guild-stream");
    expect(REPLIES.about.length).toBeLessThanOrEqual(500);
    expect(REPLIES.about.length).toBeLessThanOrEqual(300);
  });
});

describe("!commit", () => {
  const pool = Array.from({ length: 12 }, (_, i) => `joke ${i}`);
  it("answers with a dice and an entry picked by the injected random", () => {
    const s = setup({ jokes: pool, random: () => 0.5 });
    s.say("!commit");
    expect(s.said).toEqual(["🎲 joke 6"]);
  });
  it("never repeats one of the last 10 jokes", () => {
    const s = setup({ jokes: pool, random: () => 0 });
    for (let i = 0; i < 12; i++) {
      s.say("!commit");
      s.t.now += 31_000;
    }
    // random 0 always takes the first fresh entry: 10 distinct, then the oldest returns
    expect(s.said.slice(0, 10)).toEqual(pool.slice(0, 10).map((j) => `🎲 ${j}`));
    expect(s.said[10]).toBe("🎲 joke 10");
    expect(s.said[11]).toBe("🎲 joke 0"); // 0 has left the window of 10
  });
  it("copes with a pool of one", () => {
    const s = setup({ jokes: ["only"] });
    s.say("!commit");
    s.t.now += 31_000;
    s.say("!commit");
    expect(s.said).toEqual(["🎲 only", "🎲 only"]);
  });
  it("shares the 30 s command cooldown and says resting while paused", () => {
    const s = setup({ jokes: pool });
    s.say("!commit");
    s.say("!commit");
    expect(s.said).toHaveLength(1);
    const p = setup({ jokes: pool });
    p.setPaused(true);
    p.say("!commit");
    expect(p.said).toEqual([REPLIES.resting]);
  });
  it("the real pool is usable in chat: short, no command, passes the scanner", () => {
    expect(COMMIT_JOKES.length).toBeGreaterThan(20);
    for (const j of COMMIT_JOKES) {
      expect(`🎲 ${j}`.length).toBeLessThanOrEqual(300);
      expect(j.trimStart().startsWith("!")).toBe(false);
      expect(scan(`🎲 ${j}`, [])).toBe(false);
    }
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

describe("Responder bet.tally hook", () => {
  it("reports counts and the project for every bet that lands, never a name", () => {
    const tallies: unknown[][] = [];
    const said: string[] = [];
    let result: "none" | "poor" | { first: boolean; green: number; red: number; project: string } = { first: true, green: 1, red: 0, project: "demo" };
    const t = { now: 1_000_000 };
    const r = new Responder({
      allow: ["bet"],
      herald: { say: (m) => void said.push(m), currentProject: null, lastPrLine: null },
      isPaused: () => false,
      cheer: () => {},
      attack: () => {},
      feedback: new FeedbackStore("/s", { countLines: () => 0, append: () => {} }),
      coins: { bet: () => result, balance: () => 0, top: () => [], safeLogin: (l) => l },
      tally: (...a) => void tallies.push(a),
      now: () => t.now,
    });
    const bet = (id: string) => r.handle({ name: "bet", arg: "green", user: { id, login: `login_${id}` } });
    bet("a");
    result = { first: false, green: 2, red: 0, project: "demo" };
    bet("b");
    result = "none";
    bet("c");
    result = "poor";
    bet("d");
    expect(tallies).toEqual([["demo", 1, 0], ["demo", 2, 0]]);
    expect(JSON.stringify(tallies)).not.toContain("login_");
  });
});

describe("Responder rule 41 hooks", () => {
  it("passes the viewer id of an attack and of a landed bet to the app, not into any reply", () => {
    const ids: string[] = [];
    const bets: [string, string][] = [];
    const said: string[] = [];
    const r = new Responder({
      allow: ["attack", "bet"],
      herald: { say: (m) => void said.push(m), currentProject: null, lastPrLine: null },
      isPaused: () => false,
      cheer: () => {},
      attack: (id) => void ids.push(id),
      viewerBet: (id, side) => void bets.push([id, side]),
      feedback: new FeedbackStore("/s", { countLines: () => 0, append: () => {} }),
      coins: { bet: () => ({ first: true, green: 1, red: 0, project: "demo" }), balance: () => 0, top: () => [], safeLogin: (l) => l },
      now: () => 1_000_000,
    });
    r.handle({ name: "attack", arg: "", user: { id: "u1", login: "l1" } });
    r.handle({ name: "bet", arg: "red", user: { id: "u2", login: "l2" } });
    expect(ids).toEqual(["u1"]);
    expect(bets).toEqual([["u2", "red"]]);
    expect(said.join()).not.toMatch(/u1|u2|l1|l2/);
  });
});
