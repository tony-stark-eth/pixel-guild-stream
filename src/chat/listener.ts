/**
 * Reads the broadcaster's chat through Twitch EventSub over WebSocket.
 * Only this file opens the socket, only through the injected factory. Chat text
 * is handed to `onMessage` and never stored or logged here.
 *
 * Message fields relied on (Twitch EventSub, WebSocket transport):
 *   envelope:  metadata.message_id, metadata.message_type, payload
 *   session_welcome:   payload.session.id, payload.session.keepalive_timeout_seconds
 *   session_reconnect: payload.session.reconnect_url
 *   notification:      metadata.subscription_type ("channel.chat.message"),
 *                      payload.event.chatter_user_id, payload.event.chatter_user_login,
 *                      payload.event.message.text, payload.event.color (name colour, may be empty)
 *   revocation:        payload.subscription.status
 * Subscription request: POST /helix/eventsub/subscriptions, answer 202.
 */
import { Backoff, isTransient } from "./backoff.ts";
import type { TwitchApi } from "./twitch.ts";

export const EVENTSUB_URL = "wss://eventsub.wss.twitch.tv/ws";
export const SUBSCRIPTIONS_URL = "https://api.twitch.tv/helix/eventsub/subscriptions";
const DEFAULT_KEEPALIVE_S = 10;
const GRACE_MS = 10_000;
const BACKOFF_START_MS = 2_000;
const BACKOFF_MAX_MS = 60_000;
const SEEN_IDS = 64;

/** The part of the standard WebSocket API this file uses. */
export interface SocketLike {
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  close(): void;
}

export interface ChatMessage {
  text: string;
  userId: string;
  login: string;
  /** The viewer's Twitch name colour (`#RRGGBB`), when they set one. */
  color?: string;
}

export interface ListenerOptions {
  api: TwitchApi;
  onMessage: (message: ChatMessage) => void;
  createSocket?: (url: string) => SocketLike;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  warn?: (line: string) => void;
  now?: () => number;
  url?: string;
}

export interface Listener {
  start(): void;
  stop(): void;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

export function createListener(opts: ListenerOptions): Listener {
  const warn = opts.warn ?? (() => {});
  const mk = opts.createSocket ?? ((url: string) => new WebSocket(url) as unknown as SocketLike);
  const setT =
    opts.setTimer ??
    ((fn: () => void, ms: number) => {
      const t = setTimeout(fn, ms);
      t.unref();
      return t;
    });
  const clearT = opts.clearTimer ?? ((h: unknown) => clearTimeout(h as NodeJS.Timeout));
  const baseUrl = opts.url ?? EVENTSUB_URL;
  const apiBackoff = new Backoff("listener", opts.now ?? Date.now, warn);

  let running = false;
  let current: SocketLike | null = null;
  /** Socket opened for a session_reconnect, not yet welcomed. */
  let pending: SocketLike | null = null;
  const retired = new Set<SocketLike>();
  let watchdog: unknown = null;
  let retry: unknown = null;
  let backoff = BACKOFF_START_MS;
  let keepaliveMs = (DEFAULT_KEEPALIVE_S * 1000) + GRACE_MS;
  /** Bumps on every fresh connect so late subscription answers can be told apart. */
  let generation = 0;
  const seen: string[] = [];

  const armWatchdog = (): void => {
    if (watchdog !== null) clearT(watchdog);
    watchdog = setT(() => {
      watchdog = null;
      warn("chat: listener timed out, reconnecting");
      dropAndReconnect();
    }, keepaliveMs);
  };

  const retire = (s: SocketLike | null): void => {
    if (!s) return;
    retired.add(s);
    try {
      s.close();
    } catch {
      // already closed
    }
  };

  const clearTimers = (): void => {
    if (watchdog !== null) clearT(watchdog);
    if (retry !== null) clearT(retry);
    watchdog = null;
    retry = null;
  };

  function dropAndReconnect(waitMs?: number): void {
    retire(current);
    retire(pending);
    current = null;
    pending = null;
    if (watchdog !== null) clearT(watchdog);
    watchdog = null;
    if (!running || retry !== null) return;
    const wait = waitMs ?? backoff;
    if (waitMs === undefined) backoff = Math.min(BACKOFF_MAX_MS, backoff * 2);
    retry = setT(() => {
      retry = null;
      connect(baseUrl, false);
    }, wait);
  }

  function stopForGood(): void {
    running = false;
    clearTimers();
    retire(current);
    retire(pending);
    current = null;
    pending = null;
  }

  async function subscribe(sessionId: string, gen: number): Promise<void> {
    const c = opts.api.credentials;
    const r = await opts.api.postJson(SUBSCRIPTIONS_URL, {
      type: "channel.chat.message",
      version: "1",
      condition: { broadcaster_user_id: c.broadcasterId, user_id: c.chatUserId },
      transport: { method: "websocket", session_id: sessionId },
    });
    if (!running || gen !== generation) return;
    if (r.status >= 200 && r.status < 300) {
      apiBackoff.success();
      return;
    }
    if (isTransient(r.status)) {
      dropAndReconnect(apiBackoff.failure(r.status, r.resetAt));
      return;
    }
    if (r.status === 401 || r.status === 403) {
      warn(`chat: cannot read chat (status ${r.status}, scope user:read:chat?); commands off, sending continues`);
      stopForGood();
      return;
    }
    warn(`chat: chat subscription failed (status ${r.status}), retrying`);
    dropAndReconnect();
  }

  function handle(sock: SocketLike, raw: unknown): void {
    if (!running || retired.has(sock)) return;
    if (sock !== current && sock !== pending) return;
    let msg: unknown;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (!isObj(msg) || !isObj(msg["metadata"])) return;
    const payload = isObj(msg["payload"]) ? msg["payload"] : {};
    const type = msg["metadata"]["message_type"];
    if (sock === current) armWatchdog();

    if (type === "session_welcome") {
      const session = isObj(payload["session"]) ? payload["session"] : {};
      const id = str(session["id"]);
      if (!id) return;
      const ka = session["keepalive_timeout_seconds"];
      keepaliveMs = (typeof ka === "number" && ka > 0 ? ka : DEFAULT_KEEPALIVE_S) * 1000 + GRACE_MS;
      backoff = BACKOFF_START_MS;
      const wasPending = sock === pending;
      if (wasPending) {
        // The subscription moved with the session; close the old socket now.
        const old = current;
        current = sock;
        pending = null;
        retire(old);
        armWatchdog();
        return;
      }
      armWatchdog();
      void subscribe(id, generation);
      return;
    }
    if (type === "session_keepalive") return;
    if (type === "session_reconnect") {
      const session = isObj(payload["session"]) ? payload["session"] : {};
      const url = str(session["reconnect_url"]);
      if (!url || sock !== current) return;
      if (pending) retire(pending);
      connect(url, true);
      return;
    }
    if (type === "revocation") {
      const sub = isObj(payload["subscription"]) ? payload["subscription"] : {};
      const status = str(sub["status"]);
      warn(`chat: chat subscription revoked${status && /^[a-z_]{1,40}$/.test(status) ? ` (${status})` : ""}; commands off`);
      stopForGood();
      return;
    }
    if (type === "notification") {
      const meta = msg["metadata"];
      if (meta["subscription_type"] !== "channel.chat.message") return;
      const mid = str(meta["message_id"]);
      if (mid) {
        if (seen.includes(mid)) return;
        seen.push(mid);
        if (seen.length > SEEN_IDS) seen.shift();
      }
      const ev = isObj(payload["event"]) ? payload["event"] : {};
      const message = isObj(ev["message"]) ? ev["message"] : {};
      const text = typeof message["text"] === "string" ? message["text"] : null;
      const userId = str(ev["chatter_user_id"]);
      if (text === null || !userId) return;
      try {
        const color = str(ev["color"]);
        opts.onMessage({ text, userId, login: str(ev["chatter_user_login"]) ?? "", ...(color ? { color } : {}) });
      } catch {
        // a broken handler must not kill the socket
      }
    }
  }

  function connect(url: string, isReconnect: boolean): void {
    if (!running) return;
    let sock: SocketLike;
    try {
      sock = mk(url);
    } catch {
      warn("chat: listener could not open the socket");
      dropAndReconnect();
      return;
    }
    if (isReconnect) pending = sock;
    else {
      generation++;
      current = sock;
    }
    sock.onmessage = (ev) => handle(sock, ev.data);
    sock.onerror = () => {};
    sock.onclose = () => {
      if (!running || retired.has(sock)) return;
      if (sock === pending) pending = null;
      else if (sock !== current) return;
      dropAndReconnect();
    };
  }

  return {
    start() {
      if (running) return;
      running = true;
      backoff = BACKOFF_START_MS;
      connect(baseUrl, false);
    },
    stop: stopForGood,
  };
}
