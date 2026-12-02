import { describe, expect, it } from "vitest";
import { APPRENTICE_MAX, APPRENTICE_PALETTE, APPRENTICE_TTL_MS, Apprentices } from "../../src/chat/apprentices.ts";
import { Snapshot, StreamEvent } from "../../src/events.ts";

const t = { now: 1_000_000 };
const make = () => new Apprentices({ now: () => t.now });

describe("Apprentices (rule 41)", () => {
  it("a chatter gets a stable place and a colour; the list holds places and colours only", () => {
    const a = make();
    expect(a.touch("u1", "#FF8800")).toBe(true);
    expect(a.touch("u2")).toBe(true);
    expect(a.touch("u1", "#ff8800")).toBe(false); // same place, same colour
    expect(a.list()).toEqual([
      { slot: 0, color: "#ff8800" },
      { slot: 1, color: expect.stringMatching(/^#[0-9a-f]{6}$/) },
    ]);
    expect(APPRENTICE_PALETTE).toContain(a.list()[1]!.color);
    expect(a.slotOf("u1")).toBe(0);
    expect(a.slotOf("nobody")).toBeNull();
    const text = JSON.stringify(a.list());
    expect(text).not.toMatch(/u1|u2/); // no id anywhere in what leaves
  });

  it("a rolled colour is the same for the same viewer, a bad Twitch colour is ignored", () => {
    const a = make();
    const b = make();
    a.touch("same-id");
    b.touch("same-id", "not-a-colour");
    expect(a.list()).toEqual(b.list());
  });

  it("leaves after 10 quiet minutes, and its place is free again", () => {
    const a = make();
    a.touch("u1");
    a.touch("u2");
    t.now += APPRENTICE_TTL_MS - 1000;
    a.touch("u2"); // u2 keeps talking
    t.now += 2000;
    expect(a.prune()).toBe(true);
    expect(a.list().map((x) => x.slot)).toEqual([1]);
    expect(a.slotOf("u1")).toBeNull();
    expect(a.touch("u3")).toBe(true);
    expect(a.slotOf("u3")).toBe(0); // the lowest free place
    expect(a.slotOf("u2")).toBe(1); // unchanged
  });

  it("holds at most 8; the ninth waits without a place; ignored ids never get one", () => {
    const a = new Apprentices({ now: () => t.now, ignoreIds: ["broadcaster"] });
    a.ignore("bot");
    for (let i = 0; i < 10; i++) a.touch(`v${i}`);
    expect(a.list()).toHaveLength(APPRENTICE_MAX);
    expect(a.slotOf("v8")).toBeNull();
    expect(a.touch("broadcaster")).toBe(false);
    expect(a.touch("bot")).toBe(false);
    expect(a.touch("")).toBe(false);
  });
});

describe("rule 41 and 40 in the contract", () => {
  it("accepts the new events and the snapshot fields, nothing more", () => {
    const ok = [
      { type: "viewers.present", ts: 1, apprentices: [{ slot: 0, color: "#aabbcc" }] },
      { type: "viewer.attacked", ts: 1, slot: 3 },
      { type: "viewer.attacked", ts: 1 },
      { type: "viewer.bet", ts: 1, slot: 7, side: "red" },
      { type: "quest.commits", ts: 1, project: "demo", number: 4, commits: 3 },
      { type: "pr.closed", ts: 1, project: "demo", number: 4 },
    ];
    for (const e of ok) expect(StreamEvent.safeParse(e).success, JSON.stringify(e)).toBe(true);
    const bad = [
      { type: "viewers.present", ts: 1, apprentices: [{ slot: 0, color: "#aabbcc", name: "x" }] },
      { type: "viewers.present", ts: 1, apprentices: [{ slot: 8, color: "#aabbcc" }] },
      { type: "viewers.present", ts: 1, apprentices: [{ slot: 0, color: "red" }] },
      { type: "viewer.attacked", ts: 1, slot: 0, user: "x" },
      { type: "viewer.bet", ts: 1, slot: 0, side: "green", login: "x" },
      { type: "pr.closed", ts: 1, project: "demo", number: 4, title: "x" },
      { type: "pr.closed", ts: 1, project: "demo", number: 0 },
    ];
    for (const e of bad) expect(StreamEvent.safeParse(e).success, JSON.stringify(e)).toBe(false);
    const base = { type: "snapshot", ts: 1, paused: false, projects: [], sessions: [] };
    expect(Snapshot.safeParse({ ...base, quests: [{ project: "demo", number: 1, title: "x".repeat(28), commits: 2, ci: "running" }], apprentices: [{ slot: 1, color: "#010203" }] }).success).toBe(true);
    expect(Snapshot.safeParse({ ...base, quests: [{ project: "demo", number: 1, title: "x".repeat(29), commits: 2, ci: "none" }] }).success).toBe(false);
    expect(Snapshot.safeParse({ ...base, quests: Array.from({ length: 5 }, (_, i) => ({ project: "demo", number: i + 1, title: "t", commits: 1, ci: "none" })) }).success).toBe(false);
    expect(Snapshot.safeParse(base).success).toBe(true); // an old snapshot without the fields stays valid
  });
});
