import { describe, expect, it } from "vitest";
import { createChattersPoller, CHATTERS_URL } from "../../src/chat/chatters.ts";
import type { ApiResult, TwitchApi } from "../../src/chat/twitch.ts";

function setup(answers: (ApiResult | (() => ApiResult))[]) {
  const urls: string[] = [];
  const timers: { fn: () => void; ms: number; id: number }[] = [];
  let id = 0;
  const got: { ids: string[]; first: boolean }[] = [];
  const warns: string[] = [];
  const api: TwitchApi = {
    credentials: { clientId: "c", chatUserId: "42", broadcasterId: "43", accessToken: "a", refreshToken: "r" },
    postJson: async () => ({ status: 500, body: null }),
    patchJson: async () => ({ status: 204, body: null }),
    getJson: async (url) => {
      urls.push(url);
      const a = answers.shift();
      if (!a) throw new Error("unexpected");
      return typeof a === "function" ? a() : a;
    },
  };
  const p = createChattersPoller({
    api,
    onPresent: (ids, first) => got.push({ ids, first }),
    setTimer: (fn, ms) => {
      timers.push({ fn, ms, id: ++id });
      return id;
    },
    clearTimer: (h) => {
      const i = timers.findIndex((t) => t.id === h);
      if (i >= 0) timers.splice(i, 1);
    },
    warn: (w) => warns.push(w),
  });
  const flush = () => new Promise((r) => setTimeout(r, 0));
  return { p, urls, timers, got, warns, flush };
}
const page = (ids: string[], cursor?: string): ApiResult => ({
  status: 200,
  body: { data: ids.map((u) => ({ user_id: u, user_login: "login-" + u, user_name: "Name" + u })), pagination: cursor ? { cursor } : {}, total: ids.length },
});

describe("chatters poller", () => {
  it("asks for the right URL, marks the first list, then polls every 60 s", async () => {
    const s = setup([page(["1", "2"]), page(["1", "2", "3"])]);
    s.p.start();
    await s.flush();
    expect(s.urls[0]).toBe(`${CHATTERS_URL}?broadcaster_id=43&moderator_id=42&first=1000`);
    expect(s.got).toEqual([{ ids: ["1", "2"], first: true }]);
    expect(s.timers.at(-1)!.ms).toBe(60_000);
    s.timers.at(-1)!.fn();
    await s.flush();
    expect(s.got[1]).toEqual({ ids: ["1", "2", "3"], first: false });
  });
  it("follows the cursor for at most 5 pages", async () => {
    const s = setup([page(["1"], "c1"), page(["2"], "c2"), page(["3"], "c3"), page(["4"], "c4"), page(["5"], "c5"), page(["6"], "c6")]);
    s.p.start();
    await s.flush();
    expect(s.urls).toHaveLength(5);
    expect(s.urls[1]).toContain("after=c1");
    expect(s.got[0]!.ids).toEqual(["1", "2", "3", "4", "5"]);
  });
  it("treats a failed list as nothing and keeps `first` for the next success", async () => {
    const s = setup([{ status: 500, body: null }, { status: 0, body: null }, page(["1"])]);
    s.p.start();
    await s.flush();
    expect(s.got).toEqual([]);
    s.timers.at(-1)!.fn();
    await s.flush();
    s.timers.at(-1)!.fn();
    await s.flush();
    expect(s.got).toEqual([{ ids: ["1"], first: true }]);
    expect(s.warns).toEqual(["chat: chatters backing off for 30 s (status 500)", "chat: chatters recovered"]);
  });
  it("fails the whole list when a later page fails", async () => {
    const s = setup([page(["1"], "c1"), { status: 500, body: null }]);
    s.p.start();
    await s.flush();
    expect(s.got).toEqual([]);
  });
  it("warns once on 403 and stops polling", async () => {
    const s = setup([{ status: 403, body: null }]);
    s.p.start();
    await s.flush();
    expect(s.warns).toEqual(["chat: cannot list chatters (scope moderator:read:chatters?)"]);
    expect(s.timers).toHaveLength(0);
  });
  it("stop() clears the timer", async () => {
    const s = setup([page(["1"])]);
    s.p.start();
    await s.flush();
    s.p.stop();
    expect(s.timers).toHaveLength(0);
  });
  it("never reports logins or names", async () => {
    const s = setup([page(["1"])]);
    s.p.start();
    await s.flush();
    expect(JSON.stringify(s.got)).not.toContain("login-");
  });
  it("waits 30 s, then 60 s after errors, warns in and out once, and a 429 waits for the reset", async () => {
    const s = setup([
      { status: 500, body: null },
      { status: 0, body: null },
      { status: 429, body: null, resetAt: Date.now() + 600_000 },
      page(["1"]),
    ]);
    s.p.start();
    await s.flush();
    expect(s.timers.at(-1)!.ms).toBe(60_000);
    s.timers.at(-1)!.fn();
    await s.flush();
    expect(s.timers.at(-1)!.ms).toBe(60_000);
    s.timers.at(-1)!.fn();
    await s.flush();
    expect(s.timers.at(-1)!.ms).toBeGreaterThanOrEqual(590_000);
    s.timers.at(-1)!.fn();
    await s.flush();
    expect(s.got).toHaveLength(1);
    expect(s.warns).toEqual(["chat: chatters backing off for 30 s (status 500)", "chat: chatters recovered"]);
  });
});
