/**
 * Polls the list of people present in chat (Helix "Get Chatters") so silent
 * viewers can be greeted too. Only user ids are used; logins and names in the
 * answer are ignored and never logged. Needs the scope moderator:read:chatters.
 *
 * Fields relied on: data[].user_id, pagination.cursor.
 */
import { Backoff, isTransient } from "./backoff.ts";
import type { TwitchApi } from "./twitch.ts";

export const CHATTERS_URL = "https://api.twitch.tv/helix/chat/chatters";
export const POLL_MS = 60_000;
export const MAX_PAGES = 5;

export interface ChattersOptions {
  api: TwitchApi;
  /** `first` is true for the first successful list after the start. */
  onPresent: (ids: string[], first: boolean) => void;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  warn?: (line: string) => void;
  intervalMs?: number;
  now?: () => number;
}

export interface ChattersPoller {
  start(): void;
  stop(): void;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function createChattersPoller(opts: ChattersOptions): ChattersPoller {
  const setT =
    opts.setTimer ??
    ((fn: () => void, ms: number) => {
      const t = setTimeout(fn, ms);
      t.unref();
      return t;
    });
  const clearT = opts.clearTimer ?? ((h: unknown) => clearTimeout(h as NodeJS.Timeout));
  const interval = opts.intervalMs ?? POLL_MS;
  let running = false;
  let timer: unknown = null;
  let first = true;
  const backoff = new Backoff("chatters", opts.now ?? Date.now, opts.warn ?? (() => {}));
  let waitMs = 0;

  /** The ids of all pages, or "forbidden", or null for any other failure. */
  async function fetchAll(): Promise<string[] | "forbidden" | null> {
    const c = opts.api.credentials;
    const ids: string[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < MAX_PAGES; page++) {
      const q = new URLSearchParams({ broadcaster_id: c.broadcasterId, moderator_id: c.chatUserId, first: "1000" });
      if (cursor) q.set("after", cursor);
      const r = await opts.api.getJson(`${CHATTERS_URL}?${q.toString()}`);
      if (r.status === 403) return "forbidden";
      if (isTransient(r.status)) {
        waitMs = backoff.failure(r.status, r.resetAt);
        return null;
      }
      if (r.status < 200 || r.status >= 300 || !isObj(r.body)) return null;
      const data = r.body["data"];
      if (Array.isArray(data)) {
        for (const row of data) if (isObj(row) && typeof row["user_id"] === "string" && row["user_id"] !== "") ids.push(row["user_id"]);
      }
      const p = r.body["pagination"];
      const next: unknown = isObj(p) ? p["cursor"] : undefined;
      if (typeof next !== "string" || next === "") return ids;
      cursor = next;
    }
    return ids;
  }

  async function tick(): Promise<void> {
    timer = null;
    if (!running) return;
    waitMs = 0;
    const ids = await fetchAll();
    if (!running) return;
    if (ids === "forbidden") {
      opts.warn?.("chat: cannot list chatters (scope moderator:read:chatters?)");
      running = false;
      return;
    }
    if (ids !== null) {
      backoff.success();
      const wasFirst = first;
      first = false;
      try {
        opts.onPresent(ids, wasFirst);
      } catch {
        // a broken handler must not stop the polling
      }
    }
    if (running) timer = setT(() => void tick(), Math.max(interval, waitMs));
  }

  return {
    start() {
      if (running) return;
      running = true;
      void tick();
    },
    stop() {
      running = false;
      if (timer !== null) clearT(timer);
      timer = null;
    },
  };
}
