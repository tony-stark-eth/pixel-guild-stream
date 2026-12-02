/**
 * Anonymous stream statistic. Counters per local hour, appended as one JSON
 * line to `<state_dir>/stats.ndjson` (0600) at the end of the hour and on a
 * clean stop. A row holds numbers only: no names, ids or text. Unique chatters
 * are counted with a Set of user ids that lives in memory and is cleared every
 * hour. Chat messages are counted, never read or stored.
 */
import fs from "node:fs";
import path from "node:path";
import { Backoff, isTransient } from "./backoff.ts";
import type { TwitchApi } from "./twitch.ts";

export const STATS_FILE = "stats.ndjson";
export const STREAMS_URL = "https://api.twitch.tv/helix/streams";
export const CHATTERS_URL = "https://api.twitch.tv/helix/chat/chatters";
export const FOLLOWERS_URL = "https://api.twitch.tv/helix/channels/followers";

export interface StatsRow {
  /** Local hour, `YYYY-MM-DDTHH`. */
  hour: string;
  messages: number;
  commands: Record<string, number>;
  greetings: number;
  lurkerGreetings: number;
  uniqueChatters: number;
  viewersMax: number | null;
  viewersAvg: number | null;
  chattersMax: number | null;
  followers: number | null;
}

const pad = (n: number): string => String(n).padStart(2, "0");
export function hourKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}`;
}

/** Epoch ms of the start of the next local hour. */
function nextHour(ms: number): number {
  const d = new Date(ms);
  d.setMinutes(0, 0, 0);
  d.setHours(d.getHours() + 1);
  return d.getTime();
}

export interface StatsOptions {
  /** Directory that holds `stats.ndjson`. */
  dir: string;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  warn?: (line: string) => void;
}

export class Stats {
  readonly #file: string;
  readonly #now: () => number;
  readonly #setTimer: (fn: () => void, ms: number) => unknown;
  readonly #clearTimer: (h: unknown) => void;
  readonly #warn: (line: string) => void;
  #hour: string;
  #messages = 0;
  #commands = new Map<string, number>();
  #greetings = 0;
  #lurker = 0;
  #chatters = new Set<string>();
  #viewerSum = 0;
  #viewerN = 0;
  #viewersMax: number | null = null;
  #chattersMax: number | null = null;
  #followers: number | null = null;
  #lastChattersAt = -Infinity;
  #timer: unknown = null;
  #stopped = false;
  #warned = false;

  constructor(o: StatsOptions) {
    this.#file = path.join(o.dir, STATS_FILE);
    this.#now = o.now ?? Date.now;
    this.#setTimer =
      o.setTimer ??
      ((fn, ms) => {
        const t = setTimeout(fn, ms);
        t.unref();
        return t;
      });
    this.#clearTimer = o.clearTimer ?? ((h) => clearTimeout(h as NodeJS.Timeout));
    this.#warn = o.warn ?? (() => {});
    this.#hour = hourKey(this.#now());
  }

  start(): void {
    this.#arm();
  }

  #arm(): void {
    if (this.#stopped) return;
    const now = this.#now();
    this.#timer = this.#setTimer(() => {
      this.#timer = null;
      this.roll();
      this.#arm();
    }, Math.max(1000, nextHour(now) - now + 1000));
  }

  /** Writes the finished hour and starts a new one when the local hour changed. */
  roll(): void {
    const key = hourKey(this.#now());
    if (key === this.#hour) return;
    this.#write();
    this.#hour = key;
    this.#messages = 0;
    this.#commands = new Map();
    this.#greetings = 0;
    this.#lurker = 0;
    this.#chatters = new Set();
    this.#viewerSum = 0;
    this.#viewerN = 0;
    this.#viewersMax = null;
    this.#chattersMax = null;
    // followers stays: it is a level, not a count, until the next reading
  }

  /** Every chat message, command or not. Only the id is used, for the hour's unique count. */
  message(userId: string): void {
    this.roll();
    this.#messages++;
    if (userId !== "") this.#chatters.add(userId);
  }

  /** A viewer asked for this command (fixed command name, no argument). */
  command(name: string): void {
    this.roll();
    this.#commands.set(name, (this.#commands.get(name) ?? 0) + 1);
  }

  greeting(lurker: boolean): void {
    this.roll();
    if (lurker) this.#lurker++;
    else this.#greetings++;
  }

  viewers(n: number): void {
    this.roll();
    this.#viewerSum += n;
    this.#viewerN++;
    this.#viewersMax = Math.max(this.#viewersMax ?? 0, n);
  }

  chatters(n: number): void {
    this.roll();
    this.#chattersMax = Math.max(this.#chattersMax ?? 0, n);
    this.#lastChattersAt = this.#now();
  }

  followers(n: number): void {
    this.#followers = n;
  }

  /** True when a chatters total came in within `ms`. */
  hasChatters(ms: number): boolean {
    return this.#now() - this.#lastChattersAt < ms;
  }

  row(): StatsRow {
    return {
      hour: this.#hour,
      messages: this.#messages,
      commands: Object.fromEntries([...this.#commands].sort(([a], [b]) => (a < b ? -1 : 1))),
      greetings: this.#greetings,
      lurkerGreetings: this.#lurker,
      uniqueChatters: this.#chatters.size,
      viewersMax: this.#viewersMax,
      viewersAvg: this.#viewerN === 0 ? null : Math.round((this.#viewerSum / this.#viewerN) * 10) / 10,
      chattersMax: this.#chattersMax,
      followers: this.#followers,
    };
  }

  #write(): void {
    const r = this.row();
    if (r.messages === 0 && this.#viewerN === 0 && this.#commands.size === 0 && r.greetings + r.lurkerGreetings === 0) return;
    try {
      fs.mkdirSync(path.dirname(this.#file), { recursive: true });
      fs.appendFileSync(this.#file, JSON.stringify(r) + "\n", { mode: 0o600 });
      fs.chmodSync(this.#file, 0o600);
    } catch {
      if (!this.#warned) {
        this.#warned = true;
        this.#warn("chat: stats file could not be written");
      }
    }
  }

  /** Clean stop: writes the running hour. A restart in the same hour adds a second row for it. */
  stop(): void {
    if (this.#stopped) return;
    this.#stopped = true;
    if (this.#timer !== null) this.#clearTimer(this.#timer);
    this.#timer = null;
    this.#write();
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export interface ViewerPollOptions {
  api: TwitchApi;
  stats: Stats;
  intervalMs?: number;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  warn?: (line: string) => void;
}

/**
 * Polls viewer count (every interval), the chatters total (only when the
 * chatters poller did not deliver one) and the follower total (once per hour).
 * Only counts are read from the answers. A failure leaves the value as it was.
 */
export function createViewerPoller(o: ViewerPollOptions): { start(): void; stop(): void } {
  const interval = o.intervalMs ?? 5 * 60_000;
  const now = o.now ?? Date.now;
  const setT =
    o.setTimer ??
    ((fn: () => void, ms: number) => {
      const t = setTimeout(fn, ms);
      t.unref();
      return t;
    });
  const clearT = o.clearTimer ?? ((h: unknown) => clearTimeout(h as NodeJS.Timeout));
  const backoff = new Backoff("stats", now, o.warn ?? (() => {}));
  const id = o.api.credentials.broadcasterId;
  let running = false;
  let timer: unknown = null;
  let waitMs = 0;
  let chattersOff = false;
  let followersOff = false;
  let followersHour = "";

  /** The `total`/count from an answer, null for any failure. */
  async function get(url: string, pick: (b: Record<string, unknown>) => unknown): Promise<number | "denied" | null> {
    const r = await o.api.getJson(url);
    if (r.status === 401 || r.status === 403) return "denied";
    if (isTransient(r.status)) {
      waitMs = Math.max(waitMs, backoff.failure(r.status, r.resetAt));
      return null;
    }
    if (r.status < 200 || r.status >= 300 || !isObj(r.body)) return null;
    backoff.success();
    const v = pick(r.body);
    return typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.trunc(v) : null;
  }

  async function tick(): Promise<void> {
    timer = null;
    if (!running) return;
    waitMs = 0;
    const streams = await get(`${STREAMS_URL}?${new URLSearchParams({ user_id: id })}`, (b) => {
      const d = b["data"];
      if (!Array.isArray(d) || d.length === 0) return 0; // offline
      return isObj(d[0]) ? d[0]["viewer_count"] : null;
    });
    if (typeof streams === "number") o.stats.viewers(streams);
    if (!running) return;
    if (!chattersOff && !o.stats.hasChatters(interval * 2)) {
      const q = new URLSearchParams({ broadcaster_id: id, moderator_id: o.api.credentials.chatUserId, first: "1" });
      const n = await get(`${CHATTERS_URL}?${q}`, (b) => b["total"]);
      if (n === "denied") chattersOff = true;
      else if (n !== null) o.stats.chatters(n);
    }
    if (!running) return;
    const hour = hourKey(now());
    if (!followersOff && hour !== followersHour) {
      const n = await get(`${FOLLOWERS_URL}?${new URLSearchParams({ broadcaster_id: id })}`, (b) => b["total"]);
      if (n === "denied") followersOff = true;
      else if (n !== null) {
        followersHour = hour;
        o.stats.followers(n);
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

/** Rows of the last `hours` hours, same-hour rows merged (restarts). Unreadable lines are skipped. */
export function readStats(dir: string, hours: number, now = Date.now()): StatsRow[] {
  let text: string;
  try {
    text = fs.readFileSync(path.join(dir, STATS_FILE), "utf8");
  } catch {
    return [];
  }
  const from = hourKey(now - hours * 3600_000 + 3600_000);
  const byHour = new Map<string, StatsRow & { n: number }>();
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    let r: StatsRow;
    try {
      r = JSON.parse(line) as StatsRow;
    } catch {
      continue;
    }
    if (typeof r.hour !== "string" || r.hour < from) continue;
    const m = byHour.get(r.hour);
    if (!m) {
      byHour.set(r.hour, { ...r, commands: { ...r.commands }, n: 1 });
      continue;
    }
    m.messages += r.messages;
    for (const [k, v] of Object.entries(r.commands)) m.commands[k] = (m.commands[k] ?? 0) + v;
    m.greetings += r.greetings;
    m.lurkerGreetings += r.lurkerGreetings;
    m.uniqueChatters += r.uniqueChatters; // may count a person twice across a restart
    const mx = (a: number | null, b: number | null): number | null => (a === null ? b : b === null ? a : Math.max(a, b));
    m.viewersMax = mx(m.viewersMax, r.viewersMax);
    m.chattersMax = mx(m.chattersMax, r.chattersMax);
    m.viewersAvg = m.viewersAvg === null ? r.viewersAvg : r.viewersAvg === null ? m.viewersAvg : Math.round(((m.viewersAvg + r.viewersAvg) / 2) * 10) / 10;
    m.followers = r.followers ?? m.followers;
  }
  return [...byHour.values()].sort((a, b) => (a.hour < b.hour ? -1 : 1)).map(({ n: _n, ...r }) => r);
}

/** A compact table plus totals. */
export function formatStats(rows: readonly StatsRow[]): string {
  if (rows.length === 0) return "no stats yet";
  const cell = (v: number | null): string => (v === null ? "-" : String(v));
  const cmds = (r: StatsRow): number => Object.values(r.commands).reduce((a, b) => a + b, 0);
  const head = ["hour", "msgs", "cmds", "uniq", "greet", "lurk", "viewMax", "viewAvg", "chatMax", "follow"];
  const body = rows.map((r) => [r.hour, r.messages, cmds(r), r.uniqueChatters, r.greetings, r.lurkerGreetings, cell(r.viewersMax), cell(r.viewersAvg), cell(r.chattersMax), cell(r.followers)].map(String));
  const w = head.map((h, i) => Math.max(h.length, ...body.map((b) => b[i]!.length)));
  const fmt = (c: string[]): string => c.map((x, i) => (i === 0 ? x.padEnd(w[i]!) : x.padStart(w[i]!))).join("  ");
  const totals: Record<string, number> = {};
  for (const r of rows) for (const [k, v] of Object.entries(r.commands)) totals[k] = (totals[k] ?? 0) + v;
  const sum = (f: (r: StatsRow) => number): number => rows.reduce((a, r) => a + f(r), 0);
  const maxV = Math.max(-1, ...rows.map((r) => r.viewersMax ?? -1));
  const lines = [fmt(head), ...body.map(fmt)];
  lines.push(
    `total: ${sum((r) => r.messages)} messages, ${sum(cmds)} commands, max viewers ${maxV < 0 ? "-" : maxV}`,
  );
  const per = Object.entries(totals).sort(([a], [b]) => (a < b ? -1 : 1));
  if (per.length > 0) lines.push(`commands: ${per.map(([k, v]) => `${k} ${v}`).join(", ")}`);
  return lines.join("\n");
}
