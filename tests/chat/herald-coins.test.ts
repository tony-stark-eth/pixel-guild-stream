import { describe, expect, it } from "vitest";
import { Coins } from "../../src/chat/coins.ts";
import { Herald } from "../../src/chat/herald.ts";
import type { StreamEvent } from "../../src/events.ts";

function setup() {
  const t = { now: 1_000_000 };
  const sent: string[] = [];
  const timers: (() => void)[] = [];
  const coins = new Coins({ stateDir: "/s", windowSeconds: 120, stake: 10, blocklist: [], io: { read: () => null, write: () => {} }, now: () => t.now });
  const herald = new Herald({
    projects: [
      { id: "demo", label: "Demo", repo: "o/r" },
      { id: "norepo", label: "No", repo: null },
    ],
    events: ["pr.opened", "ci.finished"],
    minGapSeconds: 10,
    blocklist: [],
    coins,
    send: async (m) => {
      sent.push(m);
      return { ok: true, status: 200 };
    },
    now: () => t.now,
    setTimer: (fn) => (timers.push(fn), 1),
    clearTimer: () => {},
  });
  const flush = () => new Promise((r) => setTimeout(r, 0));
  return { herald, coins, sent, flush, t, timers };
}
const push: StreamEvent = { type: "commit.pushed", ts: 1, project: "demo", count: 1 };
const ci = (ok: boolean): StreamEvent => ({ type: "ci.finished", ts: 2, project: "demo", ok });

describe("Herald bet windows", () => {
  it("announces once per window, on push or PR, only with a repo", async () => {
    const s = setup();
    s.herald.handle({ ...push, project: "norepo" });
    s.herald.handle(push);
    s.herald.handle({ type: "pr.opened", ts: 1, project: "demo", number: 3 });
    await s.flush();
    expect(s.sent.filter((m) => m.startsWith("🎲"))).toEqual([
      "🎲 Demo sent new work to the trial. Will CI be green or red? !bet green or !bet red (2 min)",
    ]);
  });

  it("resolves on ci.finished and says the payout line", async () => {
    const s = setup();
    s.herald.handle(push);
    await s.flush();
    s.coins.bet("1", "alice", "green");
    s.coins.bet("2", "bobby", "red");
    s.herald.handle(ci(true));
    for (let i = 0; i < 4; i++) {
      s.t.now += 11_000;
      s.timers.splice(0).forEach((f) => f());
      await s.flush();
    }
    expect(s.sent.at(-1)).toBe("🪙 The trial is green! 1 winner share 10 coins. @alice");
  });

  it("is off without coins", async () => {
    const s = setup();
    const plain = new Herald({ projects: [{ id: "demo", label: "Demo", repo: "o/r" }], events: [], minGapSeconds: 10, blocklist: [], send: async (m) => (s.sent.push(m), { ok: true, status: 200 }) });
    plain.handle(push);
    await s.flush();
    expect(s.sent).toEqual([]);
  });
});
