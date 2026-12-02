import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Stats, createViewerPoller, formatStats, readStats, STATS_FILE } from "../../src/chat/stats.ts";
import type { ApiResult, TwitchApi } from "../../src/chat/twitch.ts";
import { tmp } from "../config/helpers.ts";

let dir: string;
const t = { now: new Date(2026, 11, 2, 6, 10, 0).getTime() };
beforeEach(() => {
  dir = tmp();
  t.now = new Date(2026, 11, 2, 6, 10, 0).getTime();
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
const rows = () =>
  fs
    .readFileSync(path.join(dir, STATS_FILE), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as Record<string, unknown>);
const make = () => new Stats({ dir, now: () => t.now, setTimer: () => 1, clearTimer: () => {} });

describe("Stats", () => {
  it("counts, writes at hour rollover and starts the next hour empty", () => {
    const s = make();
    s.message("u1");
    s.message("u1");
    s.message("u2");
    s.command("help");
    s.command("help");
    s.command("cheer");
    s.greeting(false);
    s.greeting(true);
    s.viewers(4);
    s.viewers(8);
    s.chatters(12);
    s.followers(99);
    expect(fs.existsSync(path.join(dir, STATS_FILE))).toBe(false);
    t.now = new Date(2026, 11, 2, 7, 0, 1).getTime();
    s.message("u1");
    expect(rows()).toEqual([
      { hour: "2026-12-02T06", messages: 3, commands: { cheer: 1, help: 2 }, greetings: 1, lurkerGreetings: 1, uniqueChatters: 2, viewersMax: 8, viewersAvg: 6, chattersMax: 12, followers: 99 },
    ]);
    expect(s.row()).toMatchObject({ hour: "2026-12-02T07", messages: 1, uniqueChatters: 1, viewersMax: null, viewersAvg: null, followers: 99 });
  });
  it("writes the running hour on stop, 0600, and nothing when empty", () => {
    const e = make();
    e.stop();
    expect(fs.existsSync(path.join(dir, STATS_FILE))).toBe(false);
    const s = make();
    s.message("u9");
    s.stop();
    expect(fs.statSync(path.join(dir, STATS_FILE)).mode & 0o777).toBe(0o600);
    expect(rows()[0]).toMatchObject({ hour: "2026-12-02T06", messages: 1 });
  });
  it("never writes ids, logins or text", () => {
    const s = make();
    s.message("user-id-424242");
    s.command("feedback");
    s.stop();
    const raw = fs.readFileSync(path.join(dir, STATS_FILE), "utf8");
    expect(raw).not.toContain("424242");
    expect(raw).not.toContain("user-id");
    expect(Object.keys(rows()[0]!).sort()).toEqual(
      ["chattersMax", "commands", "followers", "greetings", "hour", "lurkerGreetings", "messages", "uniqueChatters", "viewersAvg", "viewersMax"],
    );
  });
});

describe("viewer poller", () => {
  function api(answers: Record<string, ApiResult>, urls: string[]): TwitchApi {
    return {
      credentials: { clientId: "c", chatUserId: "42", broadcasterId: "43", accessToken: "a", refreshToken: "r" },
      postJson: async () => ({ status: 500, body: null }),
      patchJson: async () => ({ status: 204, body: null }),
      getJson: async (url) => {
        urls.push(url);
        const k = Object.keys(answers).find((x) => url.includes(x));
        return k ? answers[k]! : { status: 500, body: null };
      },
    };
  }
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it("reads viewer count, chatters total and followers total only", async () => {
    const urls: string[] = [];
    const s = make();
    const p = createViewerPoller({
      api: api({ "/streams": { status: 200, body: { data: [{ viewer_count: 7, user_name: "NAME" }] } }, "/chat/chatters": { status: 200, body: { total: 5, data: [{ user_id: "1" }] } }, "/channels/followers": { status: 200, body: { total: 31, data: [{ user_id: "2" }] } } }, urls),
      stats: s,
      now: () => t.now,
      setTimer: () => 1,
      clearTimer: () => {},
    });
    p.start();
    await flush();
    await flush();
    expect(urls.some((u) => u.includes("user_id=43"))).toBe(true);
    expect(urls.some((u) => u.includes("first=1"))).toBe(true);
    expect(s.row()).toMatchObject({ viewersMax: 7, chattersMax: 5, followers: 31 });
    p.stop();
  });
  it("counts 0 viewers when offline and leaves fields null on failure", async () => {
    const s = make();
    const p = createViewerPoller({
      api: api({ "/streams": { status: 200, body: { data: [] } } }, []),
      stats: s,
      now: () => t.now,
      setTimer: () => 1,
      clearTimer: () => {},
    });
    p.start();
    await flush();
    await flush();
    expect(s.row()).toMatchObject({ viewersMax: 0, chattersMax: null, followers: null });
  });
});

describe("stats CLI", () => {
  it("merges rows of one hour, limits to the last N hours and formats a table with totals", () => {
    const line = (hour: string, extra: object = {}) =>
      JSON.stringify({ hour, messages: 10, commands: { help: 2 }, greetings: 1, lurkerGreetings: 0, uniqueChatters: 3, viewersMax: 5, viewersAvg: 4, chattersMax: 6, followers: 20, ...extra });
    fs.writeFileSync(
      path.join(dir, STATS_FILE),
      [line("2026-12-01T01"), line("2026-12-02T05"), line("2026-12-02T05", { messages: 5, viewersMax: 9 }), "garbage", line("2026-12-02T06", { viewersMax: null, viewersAvg: null })].join("\n") + "\n",
    );
    const r = readStats(dir, 3, new Date(2026, 11, 2, 6, 30).getTime());
    expect(r.map((x) => x.hour)).toEqual(["2026-12-02T05", "2026-12-02T06"]);
    expect(r[0]).toMatchObject({ messages: 15, viewersMax: 9, commands: { help: 4 } });
    const out = formatStats(r);
    expect(out.split("\n")[0]).toMatch(/^hour\s+msgs\s+cmds/);
    expect(out).toContain("total: 25 messages, 6 commands, max viewers 9");
    expect(out).toContain("commands: help 6");
    expect(formatStats([])).toBe("no stats yet");
  });
});
