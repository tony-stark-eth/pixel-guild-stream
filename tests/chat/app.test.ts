import type { StreamEvent } from "../../src/events.ts";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createApp, policyHash } from "../../src/app.ts";
import type { App } from "../../src/app.ts";
import { loadConfig } from "../../src/config/load.ts";
import { StreamConfig } from "../../src/config/schema.ts";
import { proj, tmp, writeConfig } from "../config/helpers.ts";

const ENV = "TWITCH_CLIENT_ID=cid\nTWITCH_CHAT_USER_ID=42\nTWITCH_CHAT_ACCESS_TOKEN=acc\nTWITCH_CHAT_REFRESH_TOKEN=ref\n";
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let app: App | null = null;
afterEach(async () => {
  await app?.stop();
  app = null;
});

function build(opts: { env?: string | null; chat?: Record<string, unknown> | null; withChatFlag?: boolean; repo?: string | null }) {
  const d = tmp();
  const p = path.join(d, "demo");
  fs.mkdirSync(p);
  fs.mkdirSync(path.join(d, "transcripts"));
  const envRel = typeof opts.chat?.["env_file"] === "string" ? opts.chat["env_file"] : ".env.chat";
  if (opts.env !== null) {
    fs.mkdirSync(path.dirname(path.join(d, envRel)), { recursive: true });
    fs.writeFileSync(path.join(d, envRel), opts.env ?? ENV, { mode: 0o600 });
  }
  const cfg: Record<string, unknown> = {
    projects: [proj("demo", p, opts.repo === null ? {} : { repo: opts.repo ?? "o/r", label: "Demo" })],
    transcripts_dir: path.join(d, "transcripts"),
    state_dir: path.join(d, "state"),
    ...(opts.chat === null ? {} : { chat: { stats: { enabled: false }, ...(opts.chat ?? { enabled: true }) } }),
  };
  const loaded = loadConfig(writeConfig(d, cfg));
  const calls: { url: string; body: string }[] = [];
  const timers: { fn: () => void; id: number }[] = [];
  const warns: string[] = [];
  const chatters = { get: (): string[] => [] };
  const sockets: { onmessage: ((e: { data: unknown }) => void) | null; onclose: unknown; onopen: unknown; onerror: unknown; close(): void }[] = [];
  let id = 0;
  app = createApp(loaded, {
    github: false,
    delaySeconds: 0,
    chat: opts.withChatFlag ?? true,
    chatDeps: {
      fetch: (async (url: string, init: RequestInit) => {
        calls.push({ url, body: String(init.body) });
        if (url.includes("/chat/chatters")) {
          return new Response(JSON.stringify({ data: chatters.get().map((u) => ({ user_id: u })), pagination: {} }), { status: 200 });
        }
        return new Response(null, { status: 200 });
      }) as unknown as typeof fetch,
      setTimer: (fn) => {
        timers.push({ fn, id: ++id });
        return id;
      },
      clearTimer: (h) => {
        const i = timers.findIndex((t) => t.id === h);
        if (i >= 0) timers.splice(i, 1);
      },
      warn: (l) => warns.push(l),
      createSocket: () => {
        const sock = { onmessage: null, onclose: null, onopen: null, onerror: null, close() {} };
        sockets.push(sock);
        return sock;
      },
    },
  });
  return { app, calls, timers, warns, d, sockets, chatters };
}
const pr = (n: number) => ({ type: "pr.opened" as const, ts: Date.now(), project: "demo", number: n, title: `T${n}` });

describe("chat config", () => {
  it("is off by default and validates its fields", () => {
    const base = { projects: [{ id: "a", path: "/x", label: "A", theme: "forge" }] };
    expect(StreamConfig.parse(base).chat).toEqual({
      enabled: false,
      events: ["pr.opened", "pr.merged", "ci.finished", "session.exhausted"],
      min_gap_seconds: 30,
      commands: { enabled: false, greet: true, greet_lurkers: true, allow: ["help", "about", "project", "pr", "commit", "cheer", "attack", "feedback", "bet", "coins", "top"] },
      coins: { enabled: true, window_seconds: 120, stake: 10 },
      title: {
        enabled: false,
        template: "AI agents build software, live as a pixel guild | Now: {project} | Claude Code",
        min_minutes: 15,
      },
      stats: { enabled: true, viewer_poll_minutes: 5 },
    });
    expect(StreamConfig.parse({ ...base, chat: { title: { enabled: true } } }).chat.title.min_minutes).toBe(15);
    expect(StreamConfig.safeParse({ ...base, chat: { title: { min_minutes: 4 } } }).success).toBe(false);
    expect(StreamConfig.safeParse({ ...base, chat: { title: { min_minutes: 241 } } }).success).toBe(false);
    expect(StreamConfig.safeParse({ ...base, chat: { min_gap_seconds: 5 } }).success).toBe(false);
    expect(StreamConfig.safeParse({ ...base, chat: { events: ["commit.pushed"] } }).success).toBe(false);
    expect(StreamConfig.safeParse({ ...base, chat: { token: "x" } }).success).toBe(false);
  });
});

describe("policyHash", () => {
  const cfg = (over: Record<string, unknown> = {}) =>
    StreamConfig.parse({
      projects: [
        { id: "b", path: "/b", label: "B", theme: "forge", sessions: "all" },
        { id: "a", path: "/a", label: "A", theme: "forge", repo: "o/r" },
      ],
      never: ["/x", "/y"],
      ...over,
    });
  it("is stable for the same policy and changes with privacy fields only", () => {
    const base = policyHash(cfg());
    expect(policyHash(cfg({ never: ["/y", "/x"], projects: [...cfg().projects].reverse() }))).toBe(base);
    expect(policyHash(cfg({ blocklist: ["abc"] }))).not.toBe(base);
    expect(policyHash(cfg({ never: ["/x"] }))).not.toBe(base);
    expect(policyHash(cfg({ delay_seconds: 5 }))).toBe(base);
  });
});

describe("title in the app", () => {
  it("PATCHes the channel once the gate released enough activity, only for the configured label", async () => {
    const b = build({ chat: { enabled: true, title: { enabled: true } } });
    await b.app.start();
    b.app.gate.resume();
    b.app.gate.push({ type: "pr.merged", ts: Date.now(), project: "demo", number: 1, title: "secret words" });
    await wait(400);
    const patch = b.calls.find((c) => c.url.startsWith("https://api.twitch.tv/helix/channels"));
    expect(patch?.url).toBe("https://api.twitch.tv/helix/channels?broadcaster_id=42");
    expect(JSON.parse(patch!.body)).toEqual({ title: "AI agents build software, live as a pixel guild | Now: Demo | Claude Code" });
  });
  it("does nothing while the gate is paused", async () => {
    const b = build({ chat: { enabled: true, title: { enabled: true } } });
    await b.app.start();
    b.app.gate.push({ type: "pr.merged", ts: Date.now(), project: "demo", number: 1 });
    await wait(300);
    expect(b.calls.some((c) => c.url.includes("/helix/channels"))).toBe(false);
  });
});

describe("herald in the app", () => {
  it("posts released events to Helix and only after the gate resumed", async () => {
    const b = build({});
    await b.app.start();
    b.app.gate.push(pr(1)); // still paused: dropped by the gate
    await wait(300);
    expect(b.calls).toHaveLength(0);
    b.app.gate.resume();
    b.app.gate.push(pr(2));
    await wait(400);
    expect(b.calls).toHaveLength(1);
    expect(b.calls[0]!.url).toBe("https://api.twitch.tv/helix/chat/messages");
    expect(JSON.parse(b.calls[0]!.body)).toEqual({
      broadcaster_id: "42",
      sender_id: "42",
      message: "📜 New quest posted · Demo PR #2: T2 · https://github.com/o/r/pull/2",
    });
  });
  it("drops waiting messages when the gate pauses", async () => {
    const b = build({});
    await b.app.start();
    b.app.gate.resume();
    b.app.gate.push(pr(1));
    b.app.gate.push(pr(2));
    await wait(400);
    expect(b.calls).toHaveLength(1);
    expect(b.timers).toHaveLength(1);
    b.app.gate.pause("manual");
    expect(b.timers).toHaveLength(0);
    await wait(200);
    expect(b.calls).toHaveLength(1);
  });
  it("runs without chat and warns once when the credentials file is missing", async () => {
    const b = build({ env: null });
    await b.app.start();
    expect(b.warns).toHaveLength(1);
    expect(b.warns[0]).toContain("missing");
    b.app.gate.resume();
    b.app.gate.push(pr(1));
    await wait(300);
    expect(b.calls).toHaveLength(0);
  });
  it("warns about a missing key without printing values", async () => {
    const b = build({ env: "TWITCH_CLIENT_ID=cid-visible\n" });
    expect(b.warns).toHaveLength(1);
    expect(b.warns[0]).toContain("TWITCH_CHAT_ACCESS_TOKEN");
    expect(b.warns[0]).not.toContain("cid-visible");
  });
  it("stays silent when chat is disabled or the app was not started by `run`", async () => {
    for (const o of [{ chat: { enabled: false } }, { chat: null }, { withChatFlag: false }]) {
      const b = build(o);
      await b.app.start();
      b.app.gate.resume();
      b.app.gate.push(pr(1));
      await wait(300);
      expect(b.calls).toHaveLength(0);
      expect(b.warns).toHaveLength(0);
      await b.app.stop();
    }
  });
  it("sends nothing for a project without repo", async () => {
    const b = build({ repo: null });
    await b.app.start();
    b.app.gate.resume();
    b.app.gate.push(pr(1));
    await wait(300);
    expect(b.calls).toHaveLength(0);
  });
  it("resolves a relative env_file against the config directory", () => {
    const b = build({ chat: { enabled: true, env_file: "sub/chat.env" } });
    expect(b.warns).toHaveLength(0);
    const missing = build({ env: null, chat: { enabled: true, env_file: "sub/chat.env" } });
    expect(missing.warns).toHaveLength(1);
  });
});

const meta = (type: string) => ({ message_id: `m${Math.random()}`, message_type: type, subscription_type: "channel.chat.message" });
const say = (b: ReturnType<typeof build>, text: string, user = "u1") =>
  b.sockets[0]!.onmessage!({
    data: JSON.stringify({
      metadata: meta("notification"),
      payload: { event: { chatter_user_id: user, chatter_user_login: user, message: { text } } },
    }),
  });

describe("chat commands in the app", () => {
  const cmds = { enabled: true, commands: { enabled: true, greet: false } };
  const sent = (b: ReturnType<typeof build>) =>
    b.calls.filter((c) => c.url.endsWith("/chat/messages")).map((c) => JSON.parse(c.body).message as string);

  it("viewer apprentices: a chatter gets a place and a colour, the attack carries the place, the snapshot lists places and colours only", async () => {
    const b = build({ chat: cmds });
    const events: StreamEvent[] = [];
    b.app.onEvent((e) => events.push(e));
    await b.app.start();
    b.sockets[0]!.onmessage!({ data: JSON.stringify({ metadata: meta("session_welcome"), payload: { session: { id: "s1", keepalive_timeout_seconds: 10 } } }) });
    await wait(50);
    b.app.gate.resume();
    const msg = (text: string, user: string, color: string) =>
      b.sockets[0]!.onmessage!({ data: JSON.stringify({ metadata: meta("notification"), payload: { event: { chatter_user_id: user, chatter_user_login: user, color, message: { text } } } }) });
    msg("hello", "viewer-77", "#FF0000");
    msg("!attack", "viewer-77", "#FF0000");
    await wait(50);
    const present = events.filter((e) => e.type === "viewers.present");
    expect(present.at(-1)).toMatchObject({ apprentices: [{ slot: 0, color: "#ff0000" }] });
    expect(events.find((e) => e.type === "viewer.attacked")).toMatchObject({ slot: 0 });
    const snap = b.app.snapshot();
    expect(snap.apprentices).toEqual([{ slot: 0, color: "#ff0000" }]);
    expect(JSON.stringify([events, snap])).not.toContain("viewer-77");
    await b.app.stop();
  });

  it("counts messages and commands anonymously and writes the stats file on stop", async () => {
    const b = build({ chat: { ...cmds, stats: { enabled: true } } });
    await b.app.start();
    b.sockets[0]!.onmessage!({ data: JSON.stringify({ metadata: meta("session_welcome"), payload: { session: { id: "s1", keepalive_timeout_seconds: 10 } } }) });
    await wait(50);
    say(b, "hello SECRETWORD", "uid-777");
    say(b, "!help", "uid-888");
    await b.app.stop();
    const raw = fs.readFileSync(path.join(b.d, "state", "stats.ndjson"), "utf8");
    const row = JSON.parse(raw.trim().split("\n")[0]!);
    expect(row).toMatchObject({ messages: 2, uniqueChatters: 2, commands: { help: 1 } });
    expect(raw).not.toMatch(/SECRETWORD|uid-/);
    expect(b.calls.some((c) => c.url.includes("/helix/streams"))).toBe(true);
  });

  it("answers !help, emits viewer.cheered only when running, stores feedback privately", async () => {
    const b = build({ chat: cmds });
    const events: string[] = [];
    b.app.onEvent((e) => events.push(e.type));
    await b.app.start();
    expect(b.sockets).toHaveLength(1);
    b.sockets[0]!.onmessage!({ data: JSON.stringify({ metadata: meta("session_welcome"), payload: { session: { id: "s1", keepalive_timeout_seconds: 10 } } }) });
    await wait(50);
    expect(b.calls[0]!.url).toBe("https://api.twitch.tv/helix/eventsub/subscriptions");

    say(b, "!cheer", "a"); // paused: nothing
    expect(events).not.toContain("viewer.cheered");
    b.app.gate.resume();
    say(b, "just talking", "b");
    say(b, "!cheer", "c");
    say(b, "!help", "d");
    say(b, "!feedback please add a SECRETIDEA", "e");
    await wait(100);
    expect(events.filter((t) => t === "viewer.cheered")).toHaveLength(1);
    expect(sent(b)[0]).toBe("📯 Commands: !about · !project · !pr · !commit · !cheer · !attack · !feedback <your idea> · !bet green|red · !coins · !top");
    const file = path.join(b.d, "state", "feedback.ndjson");
    const line = JSON.parse(fs.readFileSync(file, "utf8").trim());
    expect(line.text).toBe("please add a SECRETIDEA");
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect(JSON.stringify(b.calls)).not.toContain("SECRETIDEA");
    expect(JSON.stringify(b.warns)).not.toContain("SECRETIDEA");
    expect(JSON.stringify(events)).not.toContain("SECRETIDEA");
  });
  it("greets a new chatter once through the real path, never the broadcaster", async () => {
    const b = build({ chat: { enabled: true, commands: { enabled: true, greet_lurkers: false } } });
    await b.app.start();
    b.sockets[0]!.onmessage!({ data: JSON.stringify({ metadata: meta("session_welcome"), payload: { session: { id: "s1" } } }) });
    b.app.gate.resume();
    say(b, "hello", "42"); // the chat user (and broadcaster in the fixture)
    say(b, "hello", "viewer1");
    say(b, "hello again", "viewer1");
    await wait(100);
    const out = sent(b);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatch(/^👋 Welcome to the guild hall!/);
    expect(out[0]).not.toContain("viewer1");
  });
  it("polls the chatter list: first list silent, later newcomers greeted", async () => {
    const b = build({ chat: { enabled: true, commands: { enabled: true } } });
    let list = ["old1", "42"];
    b.chatters.get = () => list;
    await b.app.start();
    await wait(50);
    b.app.gate.resume();
    expect(sent(b)).toEqual([]);
    expect(b.calls.some((c) => c.url.startsWith("https://api.twitch.tv/helix/chat/chatters?broadcaster_id=42&moderator_id=42"))).toBe(true);
    list = ["old1", "42", "new1"];
    b.timers.at(-1)!.fn();
    await wait(100);
    expect(sent(b)).toHaveLength(1);
    expect(sent(b)[0]).toMatch(/^👋 Welcome/);
  });
  it("does not open a socket when commands are off or the app is not `run`", async () => {
    for (const o of [{ chat: { enabled: true } }, { chat: cmds, withChatFlag: false }]) {
      const b = build(o);
      await b.app.start();
      expect(b.sockets).toHaveLength(0);
      await b.app.stop();
    }
  });
  it("does not open a socket when the credentials are missing", async () => {
    const b = build({ env: null, chat: cmds });
    await b.app.start();
    expect(b.sockets).toHaveLength(0);
  });
});
