import { describe, expect, it } from "vitest";
import { TitleUpdater, buildTitle } from "../../src/chat/title.ts";
import type { ApiResult } from "../../src/chat/twitch.ts";
import type { StreamEvent } from "../../src/events.ts";

const TPL = "Guild | Now: {project} | CC";
const flush = () => new Promise((r) => setTimeout(r, 0));
const ev = (type: string, project: string): StreamEvent =>
  ({ type, ts: 1, project, session: "s" }) as unknown as StreamEvent;

function setup(answers: ApiResult[] = [], over: { paused?: boolean; blocklist?: string[] } = {}) {
  const t = { now: 10_000_000 };
  const calls: { url: string; body: unknown }[] = [];
  const warns: string[] = [];
  const state = { paused: over.paused ?? false };
  const timers: { fn: () => void; id: number }[] = [];
  let id = 0;
  const u = new TitleUpdater({
    api: {
      credentials: { clientId: "c", chatUserId: "42", broadcasterId: "43", accessToken: "a", refreshToken: "r" },
      patchJson: async (url, body) => {
        calls.push({ url, body });
        return answers.shift() ?? { status: 204, body: null };
      },
    },
    projects: [{ id: "a", label: "Alpha" }, { id: "b", label: "Beta" }],
    template: TPL,
    minMinutes: 15,
    blocklist: over.blocklist ?? [],
    isPaused: () => state.paused,
    now: () => t.now,
    setTimer: (fn) => {
      timers.push({ fn, id: ++id });
      return id;
    },
    clearTimer: () => {},
    warn: (l) => warns.push(l),
  });
  u.start();
  return { u, t, calls, warns, state, timers };
}

describe("buildTitle", () => {
  it("fills the label and cuts only the label to 140 characters", () => {
    expect(buildTitle(TPL, "Alpha")).toBe("Guild | Now: Alpha | CC");
    const long = buildTitle("x".repeat(110) + " {project} end", "L".repeat(40));
    expect(long.length).toBeLessThanOrEqual(140);
    expect(long).toContain("…");
    expect(long.endsWith(" end")).toBe(true);
  });
  it("cuts the whole title when the template alone is too long", () => {
    expect(buildTitle("y".repeat(200), "A")).toHaveLength(140);
  });
});

describe("title updater", () => {
  it("waits for activity of at least 3, then PATCHes the channel with the label only", async () => {
    const s = setup();
    s.u.handle(ev("tool.started", "a"));
    s.u.handle(ev("tool.started", "a"));
    await flush();
    expect(s.calls).toHaveLength(0);
    s.u.handle(ev("tool.started", "a"));
    await flush();
    expect(s.calls).toEqual([{ url: "https://api.twitch.tv/helix/channels?broadcaster_id=43", body: { title: "Guild | Now: Alpha | CC" } }]);
    expect(s.u.currentProject).toBe("a");
  });
  it("changes only when another project leads and min_minutes passed", async () => {
    const s = setup();
    s.u.handle(ev("pr.opened", "a"));
    await flush();
    expect(s.calls).toHaveLength(1);
    s.t.now += 60_000;
    s.u.handle(ev("pr.merged", "b"));
    s.u.handle(ev("pr.merged", "b"));
    await flush();
    expect(s.calls).toHaveLength(1);
    s.t.now += 15 * 60_000;
    s.u.handle(ev("pr.merged", "b"));
    await flush();
    expect(s.calls).toHaveLength(2);
    expect((s.calls[1]!.body as { title: string }).title).toContain("Beta");
  });
  it("sets nothing while paused, and ignores events without weight", async () => {
    const s = setup([], { paused: true });
    s.u.handle(ev("pr.merged", "a"));
    s.u.handle(ev("session.started", "a"));
    await flush();
    expect(s.calls).toHaveLength(0);
    s.state.paused = false;
    s.timers.at(-1)!.fn();
    await flush();
    expect(s.calls).toHaveLength(1);
  });
  it("backs off on 500 with one warning, retries later, and does not lose the title", async () => {
    const s = setup([{ status: 500, body: null }, { status: 503, body: null }]);
    s.u.handle(ev("pr.merged", "a"));
    await flush();
    expect(s.warns).toEqual(["chat: title backing off for 30 s (status 500)"]);
    s.u.handle(ev("pr.merged", "a"));
    await flush();
    expect(s.calls).toHaveLength(1);
    s.t.now += 31_000;
    s.u.handle(ev("pr.merged", "a"));
    await flush();
    expect(s.calls).toHaveLength(2);
    s.t.now += 61_000;
    s.u.handle(ev("pr.merged", "a"));
    await flush();
    expect(s.calls).toHaveLength(3);
    expect(s.warns.at(-1)).toBe("chat: title recovered");
    expect(s.u.currentProject).toBe("a");
  });
  it("turns itself off with one warning on a 403", async () => {
    const s = setup([{ status: 403, body: null }]);
    s.u.handle(ev("pr.merged", "a"));
    await flush();
    s.t.now += 3_600_000;
    s.u.handle(ev("pr.merged", "a"));
    await flush();
    expect(s.calls).toHaveLength(1);
    expect(s.warns).toHaveLength(1);
    expect(s.warns[0]).not.toMatch(/Alpha|token/i);
  });
  it("sends nothing on stop", async () => {
    const s = setup();
    s.u.handle(ev("pr.merged", "a"));
    await flush();
    s.u.stop();
    expect(s.calls).toHaveLength(1);
  });
  it("skips a title that hits the blocklist", async () => {
    const s = setup([], { blocklist: ["alpha"] });
    s.u.handle(ev("pr.merged", "a"));
    await flush();
    expect(s.calls).toHaveLength(0);
  });
});
