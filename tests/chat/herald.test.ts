import { describe, expect, it } from "vitest";
import { Herald, buildMessage, MAX_MESSAGE } from "../../src/chat/herald.ts";
import type { HeraldOptions } from "../../src/chat/herald.ts";
import type { StreamEvent } from "../../src/events.ts";

const P = { id: "demo", label: "Demo Quest", repo: "o/r" };
const opened = (n: number, title?: string): StreamEvent => ({
  type: "pr.opened", ts: 1, project: "demo", number: n, ...(title ? { title } : {}),
});

function setup(over: Partial<HeraldOptions> = {}, ok = true) {
  const t = { now: 1_000_000 };
  const timers: { fn: () => void; at: number; id: number }[] = [];
  let id = 0;
  const sent: string[] = [];
  const warns: string[] = [];
  const herald = new Herald({
    projects: [P, { id: "norepo", label: "No", repo: null }],
    events: ["pr.opened", "pr.merged", "ci.finished"],
    minGapSeconds: 30,
    blocklist: [],
    send: async (m) => {
      sent.push(m);
      return ok ? { ok: true, status: 200 } : { ok: false, status: 500 };
    },
    now: () => t.now,
    setTimer: (fn, ms) => {
      const x = { fn, at: t.now + ms, id: ++id };
      timers.push(x);
      return x.id;
    },
    clearTimer: (h) => {
      const i = timers.findIndex((x) => x.id === h);
      if (i >= 0) timers.splice(i, 1);
    },
    warn: (l) => warns.push(l),
    ...over,
  });
  const advance = async (ms: number) => {
    t.now += ms;
    for (const x of timers.filter((y) => y.at <= t.now)) {
      timers.splice(timers.indexOf(x), 1);
      x.fn();
    }
    await flush();
  };
  return { herald, t, timers, sent, warns, advance };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

describe("buildMessage", () => {
  it("builds the three message kinds", () => {
    expect(buildMessage(opened(7, "Add thing"), P)).toBe(
      "📜 New quest posted · Demo Quest PR #7: Add thing · https://github.com/o/r/pull/7",
    );
    expect(buildMessage(opened(7), P)).toBe("📜 New quest posted · Demo Quest PR #7 · https://github.com/o/r/pull/7");
    const merged: StreamEvent = { type: "pr.merged", ts: 1, project: "demo", number: 7, title: "T", additions: 10, deletions: 2, files: 3 };
    expect(buildMessage(merged, P)).toBe("🏆 Quest complete · Demo Quest PR #7: T (+10 −2) · https://github.com/o/r/pull/7");
    expect(buildMessage({ ...merged, title: undefined, additions: undefined, deletions: undefined } as StreamEvent, P)).toBe(
      "🏆 Quest complete · Demo Quest PR #7 · https://github.com/o/r/pull/7",
    );
    expect(buildMessage({ ...merged, additions: undefined } as StreamEvent, P)).toContain("(−2)");
    const ci: StreamEvent = { type: "ci.finished", ts: 1, project: "demo", ok: true, branch: "secret-branch", pr: 4 };
    expect(buildMessage(ci, P)).toBe("✅ Trial passed · Demo Quest PR #4 · https://github.com/o/r/pull/4");
    expect(buildMessage({ ...ci, ok: false, pr: undefined } as StreamEvent, P)).toBe("👹 A bug demon broke into the hall (Demo Quest's CI is red). Type !attack to help!");
  });
  it("never uses the branch and gives nothing without a repo", () => {
    const ci: StreamEvent = { type: "ci.finished", ts: 1, project: "demo", ok: true, branch: "feature-xyz" };
    expect(buildMessage(ci, P)).not.toContain("feature-xyz");
    expect(buildMessage(opened(1, "x"), { ...P, repo: null })).toBeNull();
  });
  it("keeps the line within 300 characters by cutting the title", () => {
    const m = buildMessage(opened(12, "word ".repeat(60)), P)!;
    expect(m.length).toBeLessThanOrEqual(MAX_MESSAGE);
    expect(m.endsWith("https://github.com/o/r/pull/12")).toBe(true);
    expect(m).toContain("…");
  });
});

describe("Herald", () => {
  it("sends the first message at once and ignores other event types and projects", async () => {
    const s = setup();
    s.herald.handle({ type: "commit.pushed", ts: 1, project: "demo", count: 1 });
    s.herald.handle({ ...opened(1, "x"), project: "norepo" } as StreamEvent);
    s.herald.handle({ ...opened(1, "x"), project: "unknown" } as StreamEvent);
    s.herald.handle(opened(1, "x"));
    await flush();
    expect(s.sent).toHaveLength(1);
  });
  it("announces an exhausted project once per 10 minutes, with or without repo", async () => {
    const s = setup({ events: ["session.exhausted"] });
    const ex = (project: string, session: string): StreamEvent => ({ type: "session.exhausted", ts: 1, project, session });
    s.herald.handle(ex("demo", "s1"));
    s.herald.handle(ex("demo", "s2"));
    s.herald.handle(ex("norepo", "s3"));
    await flush();
    expect(s.sent).toEqual(["🔮 Demo Quest ran out of mana. The guild rests until it recharges."]);
    await s.advance(30_000);
    expect(s.sent).toEqual([
      "🔮 Demo Quest ran out of mana. The guild rests until it recharges.",
      "🔮 No ran out of mana. The guild rests until it recharges.",
    ]);
    await s.advance(600_000);
    s.herald.handle(ex("demo", "s1"));
    await flush();
    expect(s.sent).toHaveLength(3);
  });
  it("says nothing about exhaustion unless it is in the event list", async () => {
    const s = setup();
    s.herald.handle({ type: "session.exhausted", ts: 1, project: "demo", session: "s1" });
    await flush();
    expect(s.sent).toHaveLength(0);
  });
  it("respects the configured event subset", async () => {
    const s = setup({ events: ["pr.merged"] });
    s.herald.handle(opened(1, "x"));
    await flush();
    expect(s.sent).toHaveLength(0);
  });
  it("keeps the minimum gap", async () => {
    const s = setup();
    s.herald.handle(opened(1, "a"));
    s.herald.handle(opened(2, "b"));
    await flush();
    expect(s.sent).toHaveLength(1);
    await s.advance(29_000);
    expect(s.sent).toHaveLength(1);
    await s.advance(1_000);
    expect(s.sent).toHaveLength(2);
  });
  it("queues at most 5 and drops the oldest first", async () => {
    const s = setup();
    s.herald.handle(opened(1, "first"));
    await flush();
    for (let n = 2; n <= 9; n++) s.herald.handle(opened(n, `t${n}`));
    expect(s.herald.queued).toBe(5);
    for (let i = 0; i < 6; i++) await s.advance(30_000);
    expect(s.sent.map((m) => /PR #(\d+)/.exec(m)![1])).toEqual(["1", "5", "6", "7", "8", "9"]);
  });
  it("sends identical text once within 10 minutes, again afterwards", async () => {
    const s = setup();
    s.herald.handle(opened(1, "same"));
    await flush();
    await s.advance(60_000);
    s.herald.handle(opened(1, "same"));
    await flush();
    expect(s.sent).toHaveLength(1);
    await s.advance(10 * 60_000);
    s.herald.handle(opened(1, "same"));
    await flush();
    expect(s.sent).toHaveLength(2);
  });
  it("drops the queue and the timer on gate.paused, nothing is sent afterwards", async () => {
    const s = setup();
    s.herald.handle(opened(1, "a"));
    s.herald.handle(opened(2, "b"));
    await flush();
    expect(s.herald.queued).toBe(1);
    s.herald.handle({ type: "gate.paused", ts: 2, reason: "manual" });
    expect(s.herald.queued).toBe(0);
    expect(s.timers).toHaveLength(0);
    await s.advance(120_000);
    expect(s.sent).toHaveLength(1);
  });
  it("does not send on a scanner hit, counts it, and does not throw", async () => {
    const s = setup({ blocklist: ["Secret Title"] });
    s.herald.handle(opened(1, "my secret title here"));
    s.herald.handle(opened(2, "contact me@example.org"));
    await flush();
    expect(s.sent).toHaveLength(0);
    expect(s.herald.blocked).toBe(2);
  });
  it("drops a failed send (client error) with one status-only warning and does not retry", async () => {
    const s = setup({ send: async (m) => { s2.push(m); return { ok: false, status: 400 }; } });
    const s2: string[] = [];
    s.herald.handle(opened(1, "a"));
    await flush();
    await s.advance(600_000);
    expect(s2).toHaveLength(1);
    expect(s.warns).toEqual(["chat: message dropped (status 400)"]);
  });
  it("on 5xx backs off 30 s, keeps the line and the queue (max 5), then sends and recovers", async () => {
    let status = 500;
    const s = setup({ send: async (m) => { got.push(m); return status === 200 ? { ok: true, status } : { ok: false, status }; } });
    const got: string[] = [];
    s.herald.handle(opened(1, "a"));
    await flush();
    expect(got).toHaveLength(1);
    expect(s.warns).toEqual(["chat: herald backing off for 30 s (status 500)"]);
    for (let n = 2; n <= 9; n++) s.herald.handle(opened(n, "a"));
    expect(s.herald.queued).toBe(5);
    status = 200;
    await s.advance(29_000);
    expect(got).toHaveLength(1);
    await s.advance(2_000);
    expect(got).toHaveLength(2);
    expect(got[1]).toContain("PR #5"); // the retried line was the oldest and fell out of the full queue
    expect(s.warns).toEqual(["chat: herald backing off for 30 s (status 500)", "chat: herald recovered"]);
    expect(s.herald.sent).toBe(1);
  });
  it("a 429 waits for Ratelimit-Reset", async () => {
    let first = true;
    const got: string[] = [];
    const s = setup({
      send: async (m) => {
        got.push(m);
        if (first) { first = false; return { ok: false, status: 429, resetAt: 1_000_000 + 200_000 }; }
        return { ok: true, status: 200 };
      },
    });
    s.herald.handle(opened(1, "a"));
    await flush();
    await s.advance(190_000);
    expect(got).toHaveLength(1);
    await s.advance(15_000);
    expect(got).toHaveLength(2);
  });
  it("does not put a failed line back after a pause", async () => {
    let release: (r: { ok: boolean; status: number }) => void = () => {};
    const got: string[] = [];
    const s = setup({ send: (m) => { got.push(m); return new Promise((r) => { release = r; }); } });
    s.herald.handle(opened(1, "a"));
    s.herald.handle({ type: "gate.paused", ts: 1, reason: "manual" } as unknown as StreamEvent);
    release({ ok: false, status: 500 });
    await flush();
    await s.advance(60_000);
    expect(got).toHaveLength(1);
    expect(s.herald.queued).toBe(0);
  });
  it("survives a rejecting send", async () => {
    const s = setup({ send: async () => { throw new Error("tok_SECRET"); } });
    s.herald.handle(opened(1, "a"));
    await flush();
    expect(s.warns).toEqual(["chat: herald backing off for 30 s (status 0)"]);
  });
});

describe("Herald boss fight and chronicle", () => {
  const ci = (ok: boolean): StreamEvent => ({ type: "ci.finished", ts: 1, project: "demo", ok, branch: "secret" });
  const RED = "👹 A bug demon broke into the hall (Demo Quest's CI is red). Type !attack to help!";
  const SLAIN = "⚔️ The bug demon is slain! Demo Quest's CI is green again.";

  it("posts the demon on red and the slain line on the next green, then normal greens", async () => {
    const { herald, sent, advance } = setup();
    herald.handle(ci(false));
    await advance(0);
    herald.handle(ci(true));
    await advance(31_000);
    herald.handle(ci(true));
    await advance(31_000);
    expect(sent).toEqual([RED, SLAIN, "✅ Trial passed · Demo Quest"]);
    expect(sent.join()).not.toContain("secret");
  });
  it("keeps the rate limit: the demon waits for the gap", async () => {
    const { herald, sent, advance } = setup();
    herald.handle(opened(1));
    herald.handle(ci(false));
    await advance(0);
    expect(sent).toHaveLength(1);
    await advance(30_000);
    expect(sent[1]).toBe(RED);
  });
  it("posts demon lines for a project without repo", async () => {
    const { herald, sent, advance } = setup();
    herald.handle({ type: "ci.finished", ts: 1, project: "norepo", ok: false });
    await advance(0);
    expect(sent[0]).toContain("No's CI is red");
  });

  const at = (h: number) => new Date(2026, 5, 10, h, 0, 0).getTime();
  const tool = (project: string): StreamEvent =>
    ({ type: "tool.started", ts: 1, project, session: "s", agent: "lead", call: "c", tool: "read" }) as StreamEvent;
  const paused = (reason: string): StreamEvent => ({ type: "gate.paused", ts: 1, reason }) as StreamEvent;

  it("posts the chronicle once per day on the away pause", async () => {
    const s = setup();
    s.t.now = at(10);
    s.herald.handle(tool("demo"));
    s.herald.handle(tool("demo"));
    s.herald.handle(tool("norepo"));
    s.herald.handle({ type: "pr.merged", ts: 1, project: "demo", number: 1 });
    s.herald.handle({ type: "commit.pushed", ts: 1, project: "demo", count: 3 });
    s.t.now = at(20);
    s.herald.handle(paused("closing"));
    await s.advance(0);
    const line = "📜 Chronicle of the day: 1 PR merged, 3 commits, 3 deeds. Busiest: Demo Quest.";
    expect(s.sent.at(-1)).toBe(line);
    const n = s.sent.length;
    s.herald.handle(paused("closing"));
    await s.advance(60_000);
    expect(s.sent).toHaveLength(n);
  });
  it("does not post the chronicle on a manual pause", async () => {
    const s = setup();
    s.t.now = at(10);
    s.herald.handle(tool("demo"));
    s.herald.handle(paused("manual"));
    await s.advance(0);
    expect(s.sent).toEqual([]);
  });
  it("ignores other pause reasons, empty days and counters from yesterday", async () => {
    const s = setup();
    s.t.now = at(10);
    s.herald.handle(tool("demo"));
    s.herald.handle(paused("panic"));
    await s.advance(0);
    expect(s.sent).toEqual([]);
    s.t.now = at(10) + 24 * 3600_000;
    s.herald.handle(paused("closing"));
    await s.advance(0);
    expect(s.sent).toEqual([]);
  });
});
