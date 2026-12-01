import { describe, expect, it } from "vitest";
import { createTwitchClient, loadCredentials, parseEnv, writeTokens } from "../../src/chat/twitch.ts";
import type { ChatFs } from "../../src/chat/twitch.ts";

const ENV = [
  "# made-up values",
  "TWITCH_CLIENT_ID=cid-123",
  "TWITCH_CHAT_USER_ID=555",
  'TWITCH_CHAT_ACCESS_TOKEN="acc-old"',
  "TWITCH_CHAT_REFRESH_TOKEN=ref-old",
  "OTHER=keep",
  "",
].join("\n");

function memFs(initial: Record<string, string> = { "/d/.env.chat": ENV }) {
  const files = new Map(Object.entries(initial));
  const modes = new Map<string, number>();
  const log: string[] = [];
  const io: ChatFs = {
    read: (f) => {
      const v = files.get(f);
      if (v === undefined) throw new Error("ENOENT");
      return v;
    },
    write: (f, t, m) => {
      files.set(f, t);
      modes.set(f, m);
      log.push(`write ${f}`);
    },
    rename: (a, b) => {
      files.set(b, files.get(a)!);
      modes.set(b, modes.get(a)!);
      files.delete(a);
      log.push(`rename ${a} ${b}`);
    },
    remove: (f) => void files.delete(f),
  };
  return { io, files, modes, log };
}

type Call = { url: string; init: RequestInit };
function fakeFetch(answers: ((c: Call) => Response | "throw")[]) {
  const calls: Call[] = [];
  const f = (async (url: string, init: RequestInit) => {
    const c = { url, init };
    calls.push(c);
    const a = answers.shift();
    if (!a) throw new Error("unexpected call");
    const r = a(c);
    if (r === "throw") throw new Error("boom acc-old");
    return r;
  }) as unknown as typeof fetch;
  return { f, calls };
}
const res = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status });

const creds = () => {
  const r = loadCredentials("/d/.env.chat", memFs().io);
  if (!r.ok) throw new Error("no creds");
  return r.credentials;
};

describe("credentials", () => {
  it("parses KEY=VALUE with comments and quotes", () => {
    const m = parseEnv(ENV);
    expect(m.get("TWITCH_CHAT_ACCESS_TOKEN")).toBe("acc-old");
    expect(m.get("OTHER")).toBe("keep");
  });
  it("defaults the broadcaster to the chat user", () => {
    expect(creds().broadcasterId).toBe("555");
    const m = memFs({ "/d/.env.chat": ENV + "TWITCH_BROADCASTER_ID=777\n" });
    const r = loadCredentials("/d/.env.chat", m.io);
    expect(r.ok && r.credentials.broadcasterId).toBe("777");
  });
  it("reports a missing file or key without values", () => {
    const none = loadCredentials("/d/x", memFs().io);
    expect(none).toEqual({ ok: false, reason: expect.stringContaining("missing") });
    const m = memFs({ "/d/.env.chat": "TWITCH_CLIENT_ID=secretvalue\n" });
    const r = loadCredentials("/d/.env.chat", m.io);
    expect(r.ok).toBe(false);
    const reason = !r.ok ? r.reason : "";
    expect(reason).toContain("TWITCH_CHAT_USER_ID");
    expect(reason).not.toContain("secretvalue");
  });
});

describe("writeTokens", () => {
  it("replaces the two tokens atomically with mode 0600 and keeps other lines", () => {
    const m = memFs();
    writeTokens("/d/.env.chat", "acc-new", "ref-new", m.io);
    const text = m.files.get("/d/.env.chat")!;
    expect(text).toContain("TWITCH_CHAT_ACCESS_TOKEN=acc-new");
    expect(text).toContain("TWITCH_CHAT_REFRESH_TOKEN=ref-new");
    expect(text).toContain("OTHER=keep");
    expect(text).toContain("# made-up values");
    expect(text).not.toContain("old");
    expect(m.log[0]).toMatch(/^write \/d\/\.\.env\.chat\.\d+\.tmp$/);
    expect(m.log[1]).toMatch(/^rename \/d\/\.\.env\.chat\.\d+\.tmp \/d\/\.env\.chat$/);
    expect(m.modes.get("/d/.env.chat")).toBe(0o600);
    expect([...m.files.keys()]).toEqual(["/d/.env.chat"]);
  });
});

describe("client", () => {
  it("posts to Helix with the right headers and body", async () => {
    const m = memFs();
    const { f, calls } = fakeFetch([() => res(200, { data: [] })]);
    const c = createTwitchClient({ credentials: creds(), envFile: "/d/.env.chat", fetch: f, fs: m.io });
    expect(await c.send("hello")).toEqual({ ok: true, status: 200 });
    expect(calls[0]!.url).toBe("https://api.twitch.tv/helix/chat/messages");
    const h = calls[0]!.init.headers as Record<string, string>;
    expect(h["Authorization"]).toBe("Bearer acc-old");
    expect(h["Client-Id"]).toBe("cid-123");
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({ broadcaster_id: "555", sender_id: "555", message: "hello" });
  });
  it("refreshes once on 401, writes the tokens before retrying, then uses them", async () => {
    const m = memFs();
    let fileAtRetry = "";
    const { f, calls } = fakeFetch([
      () => res(401),
      () => res(200, { access_token: "acc-new", refresh_token: "ref-new" }),
      () => {
        fileAtRetry = m.files.get("/d/.env.chat")!;
        return res(200);
      },
      () => res(200),
    ]);
    const c = createTwitchClient({ credentials: creds(), envFile: "/d/.env.chat", fetch: f, fs: m.io });
    expect(await c.send("hello")).toEqual({ ok: true, status: 200 });
    expect(calls[1]!.url).toBe("https://id.twitch.tv/oauth2/token");
    expect(Object.fromEntries(new URLSearchParams(calls[1]!.init.body as string))).toEqual({
      client_id: "cid-123",
      grant_type: "refresh_token",
      refresh_token: "ref-old",
    });
    expect((calls[2]!.init.headers as Record<string, string>)["Authorization"]).toBe("Bearer acc-new");
    expect(fileAtRetry).toContain("ref-new");
    await c.send("again");
    expect((calls[3]!.init.headers as Record<string, string>)["Authorization"]).toBe("Bearer acc-new");
  });
  it("does not loop: a second 401 after refresh is a failure", async () => {
    const m = memFs();
    const { f, calls } = fakeFetch([() => res(401), () => res(200, { access_token: "a2", refresh_token: "r2" }), () => res(401)]);
    const c = createTwitchClient({ credentials: creds(), envFile: "/d/.env.chat", fetch: f, fs: m.io });
    expect(await c.send("x")).toEqual({ ok: false, status: 401 });
    expect(calls).toHaveLength(3);
  });
  it("fails quietly when the refresh fails, with a status-only warning", async () => {
    const m = memFs();
    const warns: string[] = [];
    const { f } = fakeFetch([() => res(401), () => res(400, { message: "Invalid refresh token ref-old" })]);
    const c = createTwitchClient({ credentials: creds(), envFile: "/d/.env.chat", fetch: f, fs: m.io, warn: (l) => warns.push(l) });
    expect(await c.send("x")).toEqual({ ok: false, status: 401 });
    expect(warns).toEqual(["chat: token refresh failed (status 400)"]);
    expect(m.files.get("/d/.env.chat")).toBe(ENV);
  });
  it("does not use new tokens when they cannot be written", async () => {
    const m = memFs();
    m.io.rename = () => {
      throw new Error("EACCES");
    };
    const warns: string[] = [];
    const { f, calls } = fakeFetch([() => res(401), () => res(200, { access_token: "a2", refresh_token: "r2" })]);
    const c = createTwitchClient({ credentials: creds(), envFile: "/d/.env.chat", fetch: f, fs: m.io, warn: (l) => warns.push(l) });
    expect((await c.send("x")).ok).toBe(false);
    expect(calls).toHaveLength(2);
    expect([...m.files.keys()]).toEqual(["/d/.env.chat"]);
  });
  it("turns a network error into status 0 without leaking tokens", async () => {
    const m = memFs();
    const { f } = fakeFetch([() => "throw"]);
    const c = createTwitchClient({ credentials: creds(), envFile: "/d/.env.chat", fetch: f, fs: m.io });
    const r = await c.send("x");
    expect(r).toEqual({ ok: false, status: 0 });
    expect(JSON.stringify(r)).not.toContain("acc-old");
  });
  it("reports non-2xx as failure", async () => {
    const m = memFs();
    const { f } = fakeFetch([() => res(429)]);
    const c = createTwitchClient({ credentials: creds(), envFile: "/d/.env.chat", fetch: f, fs: m.io });
    expect(await c.send("x")).toEqual({ ok: false, status: 429 });
  });
  it("getJson sends a GET with auth headers, refreshes once on 401 and parses the body", async () => {
    const m = memFs();
    const { f, calls } = fakeFetch([
      () => res(401),
      () => res(200, { access_token: "acc-new", refresh_token: "ref-new" }),
      () => res(200, { data: [{ user_id: "1" }] }),
    ]);
    const c = createTwitchClient({ credentials: creds(), envFile: "/d/.env.chat", fetch: f, fs: m.io });
    const r = await c.api.getJson("https://api.twitch.tv/helix/chat/chatters?x=1");
    expect(r).toEqual({ status: 200, body: { data: [{ user_id: "1" }] } });
    expect(calls[0]!.init.method).toBe("GET");
    expect(calls[0]!.init.body).toBeUndefined();
    expect((calls[0]!.init.headers as Record<string, string>)["Authorization"]).toBe("Bearer acc-old");
    expect((calls[2]!.init.headers as Record<string, string>)["Authorization"]).toBe("Bearer acc-new");
    expect(m.files.get("/d/.env.chat")).toContain("ref-new");
  });
  it("patchJson sends a PATCH with a JSON body, refreshes once on 401, accepts 204 without a body", async () => {
    const m = memFs();
    const { f, calls } = fakeFetch([
      () => res(401),
      () => res(200, { access_token: "acc-new", refresh_token: "ref-new" }),
      () => new Response(null, { status: 204 }),
    ]);
    const c = createTwitchClient({ credentials: creds(), envFile: "/d/.env.chat", fetch: f, fs: m.io });
    const r = await c.api.patchJson("https://api.twitch.tv/helix/channels?broadcaster_id=555", { title: "T" });
    expect(r).toEqual({ status: 204, body: null });
    expect(calls[0]!.init.method).toBe("PATCH");
    expect(calls[0]!.init.body).toBe('{"title":"T"}');
    expect((calls[0]!.init.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
    expect((calls[2]!.init.headers as Record<string, string>)["Authorization"]).toBe("Bearer acc-new");
  });
  it("passes Ratelimit-Reset on as epoch ms and keeps tokens out of the result", async () => {
    const m = memFs();
    const { f } = fakeFetch([() => new Response(null, { status: 429, headers: { "Ratelimit-Reset": "1700000000" } }), () => "throw" as never]);
    const c = createTwitchClient({ credentials: creds(), envFile: "/d/.env.chat", fetch: f, fs: m.io });
    expect(await c.send("x")).toEqual({ ok: false, status: 429, resetAt: 1_700_000_000_000 });
    expect(JSON.stringify(await c.api.patchJson("https://api.twitch.tv/helix/channels", {}))).not.toContain("acc-old");
  });
});
