import { describe, expect, it } from "vitest";
import { createListener, EVENTSUB_URL } from "../../src/chat/listener.ts";
import type { SocketLike, ChatMessage } from "../../src/chat/listener.ts";
import type { ApiResult, TwitchApi } from "../../src/chat/twitch.ts";

class FakeSocket implements SocketLike {
  onopen: SocketLike["onopen"] = null;
  onmessage: SocketLike["onmessage"] = null;
  onclose: SocketLike["onclose"] = null;
  onerror: SocketLike["onerror"] = null;
  closed = false;
  readonly url: string;
  constructor(url: string) {
    this.url = url;
  }
  close() {
    this.closed = true;
  }
  recv(msg: unknown) {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
  drop() {
    this.onclose?.({});
  }
}

const env = (type: string, payload: unknown = {}, extra: Record<string, unknown> = {}) => ({
  metadata: { message_id: `m${Math.random()}`, message_type: type, ...extra },
  payload,
});
const welcome = (id = "sess1", ka = 10) => env("session_welcome", { session: { id, keepalive_timeout_seconds: ka } });
const chat = (text: string, id = `x${Math.random()}`) => ({
  metadata: { message_id: id, message_type: "notification", subscription_type: "channel.chat.message" },
  payload: { event: { chatter_user_id: "77", chatter_user_login: "someone", message: { text } } },
});

function setup(subStatus = 202) {
  const sockets: FakeSocket[] = [];
  const timers: { fn: () => void; ms: number; id: number }[] = [];
  let id = 0;
  const posts: { url: string; body: any }[] = [];
  const msgs: ChatMessage[] = [];
  const warns: string[] = [];
  const state = { subStatus };
  const api: TwitchApi = {
    credentials: { clientId: "c", chatUserId: "42", broadcasterId: "43", accessToken: "a", refreshToken: "r" },
    postJson: async (url, body): Promise<ApiResult> => {
      posts.push({ url, body });
      return { status: state.subStatus, body: null };
    },
    getJson: async (): Promise<ApiResult> => ({ status: 200, body: null }),
    patchJson: async (): Promise<ApiResult> => ({ status: 204, body: null }),
  };
  const l = createListener({
    api,
    onMessage: (m) => msgs.push(m),
    createSocket: (url) => {
      const s = new FakeSocket(url);
      sockets.push(s);
      return s;
    },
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
  return { l, sockets, timers, posts, msgs, warns, flush, state };
}

describe("listener", () => {
  it("subscribes on welcome with the documented body", async () => {
    const s = setup();
    s.l.start();
    expect(s.sockets[0]!.url).toBe(EVENTSUB_URL);
    s.sockets[0]!.recv(welcome("abc"));
    await s.flush();
    expect(s.posts).toEqual([
      {
        url: "https://api.twitch.tv/helix/eventsub/subscriptions",
        body: {
          type: "channel.chat.message",
          version: "1",
          condition: { broadcaster_user_id: "43", user_id: "42" },
          transport: { method: "websocket", session_id: "abc" },
        },
      },
    ]);
  });
  it("delivers chat notifications once per message id and ignores other types", async () => {
    const s = setup();
    s.l.start();
    const sock = s.sockets[0]!;
    sock.recv(welcome());
    sock.recv(chat("!help", "id1"));
    sock.recv(chat("!help", "id1"));
    sock.recv(env("session_keepalive"));
    sock.recv({ metadata: { message_id: "z", message_type: "notification", subscription_type: "channel.follow" }, payload: {} });
    sock.recv({ nonsense: true });
    sock.onmessage?.({ data: "not json" });
    expect(s.msgs).toEqual([{ text: "!help", userId: "77", login: "someone" }]);
  });
  it("reconnects when nothing arrives for keepalive timeout + 10 s", async () => {
    const s = setup();
    s.l.start();
    s.sockets[0]!.recv(welcome("a", 30));
    const wd = s.timers.at(-1)!;
    expect(wd.ms).toBe(40_000);
    wd.fn();
    expect(s.sockets[0]!.closed).toBe(true);
    expect(s.warns).toEqual(["chat: listener timed out, reconnecting"]);
    const retry = s.timers.at(-1)!;
    expect(retry.ms).toBe(2000);
    retry.fn();
    expect(s.sockets).toHaveLength(2);
    expect(s.sockets[1]!.url).toBe(EVENTSUB_URL);
  });
  it("backs off 2 s to 60 s and resets after a welcome", async () => {
    const s = setup();
    s.l.start();
    const waits: number[] = [];
    for (let i = 0; i < 7; i++) {
      s.sockets.at(-1)!.drop();
      const t = s.timers.at(-1)!;
      waits.push(t.ms);
      t.fn();
    }
    expect(waits).toEqual([2000, 4000, 8000, 16000, 32000, 60000, 60000]);
    s.sockets.at(-1)!.recv(welcome());
    s.sockets.at(-1)!.drop();
    expect(s.timers.at(-1)!.ms).toBe(2000);
  });
  it("follows session_reconnect: new socket, no second subscription, old socket closed after welcome", async () => {
    const s = setup();
    s.l.start();
    const old = s.sockets[0]!;
    old.recv(welcome("keep"));
    await s.flush();
    old.recv(env("session_reconnect", { session: { id: "keep", reconnect_url: "wss://example.test/next" } }));
    expect(s.sockets[1]!.url).toBe("wss://example.test/next");
    expect(old.closed).toBe(false);
    old.recv(chat("!help", "still-old"));
    expect(s.msgs).toHaveLength(1);
    s.sockets[1]!.recv(welcome("keep"));
    await s.flush();
    expect(old.closed).toBe(true);
    expect(s.posts).toHaveLength(1);
    old.drop(); // closing the old one must not cause a reconnect
    expect(s.sockets).toHaveLength(2);
    s.sockets[1]!.recv(chat("!pr", "new1"));
    expect(s.msgs).toHaveLength(2);
  });
  it("stops with one warning on 401/403 and does not reconnect", async () => {
    for (const code of [401, 403]) {
      const s = setup(code);
      s.l.start();
      s.sockets[0]!.recv(welcome());
      await s.flush();
      expect(s.warns).toHaveLength(1);
      expect(s.warns[0]).toContain(String(code));
      expect(s.sockets[0]!.closed).toBe(true);
      s.sockets[0]!.drop();
      expect(s.timers).toHaveLength(0);
    }
  });
  it("retries with backoff when the subscription fails otherwise", async () => {
    const s = setup(500);
    s.l.start();
    s.sockets[0]!.recv(welcome());
    await s.flush();
    expect(s.warns).toEqual(["chat: listener backing off for 30 s (status 500)"]);
    s.timers.at(-1)!.fn();
    expect(s.sockets).toHaveLength(2);
  });
  it("waits 30 s and warns once when the subscription hits a 503, then recovers", async () => {
    const s = setup(503);
    s.l.start();
    s.sockets[0]!.recv(welcome());
    await s.flush();
    expect(s.warns).toEqual(["chat: listener backing off for 30 s (status 503)"]);
    expect(s.timers.at(-1)!.ms).toBe(30_000);
    s.state.subStatus = 202;
    s.timers.at(-1)!.fn();
    s.sockets[1]!.recv(welcome("s2"));
    await s.flush();
    expect(s.warns).toEqual(["chat: listener backing off for 30 s (status 503)", "chat: listener recovered"]);
  });
  it("stops on revocation with one warning", () => {
    const s = setup();
    s.l.start();
    s.sockets[0]!.recv(welcome());
    s.sockets[0]!.recv(env("revocation", { subscription: { status: "authorization_revoked" } }));
    expect(s.warns).toEqual(["chat: chat subscription revoked (authorization_revoked); commands off"]);
    expect(s.sockets[0]!.closed).toBe(true);
    expect(s.timers).toHaveLength(0);
  });
  it("stop() closes the socket and clears timers", () => {
    const s = setup();
    s.l.start();
    s.sockets[0]!.recv(welcome());
    s.l.stop();
    expect(s.sockets[0]!.closed).toBe(true);
    expect(s.timers).toHaveLength(0);
  });
});
