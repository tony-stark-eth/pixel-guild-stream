import { describe, expect, it } from "vitest";
import { Coins, MAX_USERS, PENDING_MS } from "../../src/chat/coins.ts";
import type { CoinsFs } from "../../src/chat/coins.ts";

function setup(over: { windowSeconds?: number; blocklist?: string[]; files?: Map<string, string> } = {}) {
  const t = { now: 1_000_000 };
  const files = over.files ?? new Map<string, string>();
  const io: CoinsFs = { read: (f) => files.get(f) ?? null, write: (f, x) => void files.set(f, x) };
  const mk = () => new Coins({ stateDir: "/s", windowSeconds: over.windowSeconds ?? 120, stake: 10, blocklist: over.blocklist ?? [], io, now: () => t.now });
  return { c: mk(), mk, t, files };
}
const bet = (c: Coins, id: string, side: "green" | "red") => c.bet(id, `user_${id}`, side);

describe("Coins window", () => {
  it("opens once per project and announces", () => {
    const { c } = setup();
    expect(c.openWindow("p", "Demo")).toBe("🎲 Demo sent new work to the trial. Will CI be green or red? !bet green or !bet red (2 min)");
    expect(c.openWindow("p", "Demo")).toBeNull();
    expect(c.openWindow("q", "Other")).not.toBeNull();
  });

  it("takes no bets without a window or after it closed", () => {
    const { c, t } = setup();
    expect(bet(c, "1", "green")).toBe("none");
    c.openWindow("p", "Demo");
    expect(bet(c, "1", "green")).toMatchObject({ first: true });
    t.now += 120_000;
    expect(bet(c, "2", "red")).toBe("none");
  });

  it("one bet per viewer, the last counts", () => {
    const { c, t } = setup();
    c.openWindow("p", "Demo");
    expect(bet(c, "1", "green")).toMatchObject({ first: true, green: 1, red: 0 });
    expect(bet(c, "1", "red")).toMatchObject({ first: false, green: 0, red: 1 });
    bet(c, "2", "green");
    t.now += 1000;
    expect(c.resolve("p", false).message).toMatch(/^🪙 The trial is red! 1 winner share 10 coins\. @user_1/);
  });

  it("goes to the most recent window", () => {
    const { c, t } = setup();
    c.openWindow("a", "A");
    t.now += 5000;
    c.openWindow("b", "B");
    bet(c, "1", "green");
    expect(c.resolve("a", true).message).toBeNull();
    expect(c.resolve("b", true).message).toContain("1 winner share 5 coins");
  });

  it("holds stakes: no bet when the free coins are below the stake", () => {
    const { c } = setup();
    for (let i = 0; i < 10; i++) {
      c.openWindow(`p${i}`, "L");
      expect(bet(c, "1", "green")).toMatchObject({ first: true });
      // the same user in the next window holds another stake
    }
    c.openWindow("z", "Z");
    expect(bet(c, "1", "green")).toBe("poor");
  });
});

describe("Coins payout", () => {
  it("pari-mutuel: losers' stakes shared, rounded down, min +5", () => {
    const { c } = setup();
    c.openWindow("p", "Demo");
    bet(c, "1", "green");
    bet(c, "2", "green");
    bet(c, "3", "green");
    bet(c, "4", "red");
    bet(c, "5", "red");
    bet(c, "6", "red");
    bet(c, "7", "red");
    // 4 losers * 10 = 40 over 3 winners = 13
    const r = c.resolve("p", true);
    expect(r.message).toContain("3 winners share 39 coins");
    expect(c.balance("1", "user_1")).toBe(113);
    expect(c.balance("4", "user_4")).toBe(90);
  });

  it("minimum +5 and +5 when nobody lost", () => {
    const { c } = setup();
    c.openWindow("p", "Demo");
    for (let i = 1; i <= 4; i++) bet(c, String(i), "green");
    bet(c, "9", "red");
    // 10 / 4 = 2 -> 5
    expect(c.resolve("p", true).message).toContain("4 winners share 20 coins");
    expect(c.balance("1", "user_1")).toBe(105);
    c.openWindow("p", "Demo");
    bet(c, "1", "green");
    c.resolve("p", true);
    expect(c.balance("1", "user_1")).toBe(110);
  });

  it("no winners: stakes lost, no names", () => {
    const { c } = setup();
    c.openWindow("p", "Demo");
    bet(c, "1", "red");
    expect(c.resolve("p", true).message).toBe("🪙 The trial is green! No winners this time.");
    expect(c.balance("1", "user_1")).toBe(90);
  });

  it("names at most 3 and only safe logins", () => {
    const { c } = setup({ blocklist: ["secret"] });
    c.openWindow("p", "Demo");
    c.bet("1", "ok_one", "green");
    c.bet("2", "Bad Name!", "green");
    c.bet("3", "has_secret_in", "green");
    c.bet("4", "ok_four", "green");
    c.bet("5", "ok_five", "green");
    c.bet("6", "loser", "red");
    const m = c.resolve("p", true).message!;
    expect(m).toContain("5 winners share 25 coins.");
    expect(m).not.toMatch(/Bad|secret/);
    expect(m.match(/@/g)).toHaveLength(3);
  });

  it("nobody bet: no line", () => {
    const { c } = setup();
    c.openWindow("p", "Demo");
    expect(c.resolve("p", true).message).toBeNull();
  });

  it("resolves after the window closed, if within 30 minutes", () => {
    const { c, t } = setup();
    c.openWindow("p", "Demo");
    bet(c, "1", "green");
    t.now += 10 * 60_000;
    expect(c.resolve("p", true).message).not.toBeNull();
  });

  it("refunds silently on expiry: nothing booked", () => {
    const { c, t } = setup();
    c.openWindow("p", "Demo");
    bet(c, "1", "red");
    t.now += PENDING_MS;
    expect(c.resolve("p", true).message).toBeNull();
    expect(c.balance("1", "user_1")).toBe(100);
    expect(c.openWindow("p", "Demo")).not.toBeNull();
  });
});

describe("Coins persistence", () => {
  it("round trips, key by id, mode-agnostic JSON shape", () => {
    const { c, files, mk } = setup();
    c.openWindow("p", "Demo");
    bet(c, "1", "green");
    bet(c, "2", "red");
    c.resolve("p", true);
    const data = JSON.parse(files.get("/s/coins.json")!);
    expect(data.version).toBe(1);
    expect(data.balances["1"]).toMatchObject({ login: "user_1", coins: 110 });
    const again = mk();
    expect(again.balance("1", "user_1")).toBe(110);
    expect(again.balance("2", "user_2")).toBe(90);
  });

  it("starts empty on a broken file", () => {
    const { mk, files } = setup();
    files.set("/s/coins.json", "{nope");
    expect(mk().balance("1", "user_1")).toBe(100);
  });

  it("caps the file and drops the longest inactive users", () => {
    const { c, files, t } = setup();
    for (let i = 0; i < MAX_USERS + 3; i++) {
      t.now += 1;
      c.balance(String(i), `user_${i}`);
    }
    c.save();
    const ids = Object.keys(JSON.parse(files.get("/s/coins.json")!).balances);
    expect(ids).toHaveLength(MAX_USERS);
    expect(ids).not.toContain("0");
    expect(ids).toContain(String(MAX_USERS + 2));
  });

  it("top: by coins", () => {
    const { c } = setup();
    c.openWindow("p", "Demo");
    bet(c, "1", "green");
    bet(c, "2", "red");
    c.resolve("p", true);
    expect(c.top(3).map((x) => x.coins)).toEqual([110, 90]);
  });
});
