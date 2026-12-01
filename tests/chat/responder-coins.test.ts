import { describe, expect, it } from "vitest";
import { Coins } from "../../src/chat/coins.ts";
import { parseCommand, REPLIES } from "../../src/chat/commands.ts";
import { FeedbackStore } from "../../src/chat/feedback.ts";
import { Responder } from "../../src/chat/responder.ts";

function setup() {
  const t = { now: 1_000_000 };
  const said: string[] = [];
  let paused = false;
  const coins = new Coins({ stateDir: "/s", windowSeconds: 120, stake: 10, blocklist: ["bad"], io: { read: () => null, write: () => {} }, now: () => t.now });
  const r = new Responder({
    allow: ["help", "bet", "coins", "top"],
    herald: { say: (m) => void said.push(m), currentProject: null, lastPrLine: null },
    coins,
    isPaused: () => paused,
    cheer: () => {},
    attack: () => {},
    feedback: new FeedbackStore("/s", { countLines: () => 0, append: () => {} }),
    now: () => t.now,
  });
  const say = (text: string, id: string, login = `user_${id}`) => {
    const u = { id, login };
    r.onMessage(u, parseCommand(text, u));
  };
  return { r, t, said, say, coins, setPaused: (p: boolean) => void (paused = p) };
}

describe("parseCommand bet", () => {
  it("keeps only green or red", () => {
    const u = { id: "1", login: "x" };
    expect(parseCommand("!bet GREEN now", u)?.arg).toBe("green");
    expect(parseCommand("!bet red", u)?.arg).toBe("red");
    expect(parseCommand("!bet hello <script>", u)?.arg).toBe("");
    expect(parseCommand("!bet", u)?.arg).toBe("");
  });
});

describe("Responder !bet", () => {
  it("hints at most once per 60 s outside a window", () => {
    const s = setup();
    s.say("!bet green", "1");
    s.say("!bet red", "2");
    expect(s.said).toEqual([REPLIES.noTrial]);
    s.t.now += 60_000;
    s.say("!bet red", "3");
    expect(s.said).toHaveLength(2);
  });

  it("confirms the first bet of a viewer, combined, at most every 15 s", () => {
    const s = setup();
    s.coins.openWindow("p", "Demo");
    s.say("!bet green", "1");
    expect(s.said).toEqual(["Bets are in: 1 for green, 0 for red."]);
    s.say("!bet red", "2"); // throttled
    s.say("!bet red", "1"); // change: silent
    expect(s.said).toHaveLength(1);
    s.t.now += 15_000;
    s.say("!bet red", "3");
    expect(s.said.at(-1)).toBe("Bets are in: 0 for green, 3 for red.");
  });

  it("ignores bad arguments and the paused state", () => {
    const s = setup();
    s.coins.openWindow("p", "Demo");
    s.say("!bet maybe", "1");
    s.setPaused(true);
    s.say("!bet green", "2");
    expect(s.said).toEqual([]);
  });
});

describe("Responder !coins and !top", () => {
  it("!coins: 30 s per user, 3 s global", () => {
    const s = setup();
    s.say("!coins", "1");
    s.say("!coins", "2"); // global
    expect(s.said).toEqual(["@user_1 has 100 coins"]);
    s.t.now += 3000;
    s.say("!coins", "1"); // user cooldown
    expect(s.said).toHaveLength(1);
    s.say("!coins", "2");
    expect(s.said).toHaveLength(2);
    s.t.now += 30_000;
    s.say("!coins", "1");
    expect(s.said).toHaveLength(3);
  });

  it("never echoes an unsafe login", () => {
    const s = setup();
    s.say("!coins", "1", "Weird Name");
    s.say("!coins", "2", "bad_guy");
    s.t.now += 3000;
    s.say("!coins", "2", "bad_guy");
    expect(s.said[0]).toBe("You have 100 coins");
    expect(s.said.join()).not.toMatch(/Weird|bad_guy/);
  });

  it("!top: top three, 60 s global", () => {
    const s = setup();
    for (const i of ["1", "2", "3", "4"]) s.coins.balance(i, `user_${i}`);
    s.say("!top", "1");
    expect(s.said[0]).toMatch(/^🏅 Top of the guild: user_\d 100 · user_\d 100 · user_\d 100$/);
    s.t.now += 59_000;
    s.say("!top", "2");
    expect(s.said).toHaveLength(1);
    s.t.now += 1000;
    s.say("!top", "2");
    expect(s.said).toHaveLength(2);
  });

  it("does nothing without coins", () => {
    const s = setup();
    const r = new Responder({ allow: ["coins"], herald: { say: (m) => void s.said.push(m), currentProject: null, lastPrLine: null }, isPaused: () => false, cheer: () => {}, attack: () => {}, feedback: new FeedbackStore("/s", { countLines: () => 0, append: () => {} }) });
    const u = { id: "1", login: "abc" };
    r.onMessage(u, parseCommand("!coins", u));
    expect(s.said).toEqual([]);
  });
});
