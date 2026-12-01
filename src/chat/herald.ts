/**
 * The chat herald: an event sink that turns a few GitHub events into one short
 * Twitch chat line each. It sits behind the gate, so it only ever sees
 * released events (delay and pause apply). A message may contain only fixed
 * words, the project label from the config, the PR number, the PR title from
 * the event, the numbers and the URL built from the config `repo`.
 */
import { scan } from "../redact/scanner.ts";
import type { ChatEventName } from "../config/schema.ts";
import type { StreamEvent } from "../events.ts";
import { Backoff, isTransient } from "./backoff.ts";
import type { SendResult } from "./twitch.ts";

export const MAX_MESSAGE = 300;
export const MAX_QUEUE = 5;
export const DEDUPE_MS = 10 * 60 * 1000;

export interface HeraldProject {
  id: string;
  label: string;
  repo: string | null;
}

export interface HeraldOptions {
  projects: readonly HeraldProject[];
  events: readonly ChatEventName[];
  minGapSeconds: number;
  blocklist: readonly string[];
  send: (message: string) => Promise<SendResult>;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  warn?: (line: string) => void;
}

/** Cuts the title so the whole line fits; whitespace is collapsed. */
function fit(prefix: string, title: string | undefined, suffix: string): string {
  const t = title?.replace(/\s+/g, " ").trim();
  if (!t) return prefix + suffix;
  const room = MAX_MESSAGE - prefix.length - suffix.length - 2; // ": "
  if (room < 4) return prefix + suffix;
  const cut = t.length > room ? `${t.slice(0, room - 1).trimEnd()}…` : t;
  return `${prefix}: ${cut}${suffix}`;
}

/** The chat line for an event, or null when this event type or project gets none. */
export function buildMessage(event: StreamEvent, project: HeraldProject): string | null {
  // Rule 28 needs no repository: it only names the project label.
  if (event.type === "session.exhausted") {
    return `🔮 ${project.label} ran out of mana. The guild rests until it recharges.`;
  }
  if (project.repo === null) return null;
  const base = `https://github.com/${project.repo}`;
  switch (event.type) {
    case "pr.opened": {
      const head = `📜 New quest posted · ${project.label} PR #${event.number}`;
      return fit(head, event.title, ` · ${base}/pull/${event.number}`);
    }
    case "pr.merged": {
      const head = `🏆 Quest complete · ${project.label} PR #${event.number}`;
      const nums: string[] = [];
      if (event.additions !== undefined) nums.push(`+${event.additions}`);
      if (event.deletions !== undefined) nums.push(`−${event.deletions}`);
      const stats = nums.length > 0 ? ` (${nums.join(" ")})` : "";
      return fit(head, event.title, `${stats} · ${base}/pull/${event.number}`);
    }
    case "ci.finished": {
      const head = `${event.ok ? "✅ Trial passed" : "❌ Trial failed"} · ${project.label}`;
      if (event.pr === undefined) return head;
      return `${head} PR #${event.pr} · ${base}/pull/${event.pr}`;
    }
    default:
      return null;
  }
}

export class Herald {
  readonly #projects: Map<string, HeraldProject>;
  readonly #events: Set<string>;
  readonly #gapMs: number;
  readonly #blocklist: readonly string[];
  readonly #sendFn: (message: string) => Promise<SendResult>;
  readonly #now: () => number;
  readonly #setTimer: (fn: () => void, ms: number) => unknown;
  readonly #clearTimer: (handle: unknown) => void;
  readonly #warn: (line: string) => void;
  #queue: string[] = [];
  /** Message text to the time it was last sent. */
  #sent = new Map<string, number>();
  #lastSend: number | null = null;
  #timer: unknown = null;
  #inflight = false;
  #backoff: Backoff;
  /** Bumps on every drop, so a send in flight during a pause is not put back. */
  #dropped = 0;
  #stopped = false;
  #current: HeraldProject | null = null;
  #lastPr: string | null = null;
  /** Messages the scanner refused. */
  blocked = 0;
  sent = 0;
  failed = 0;

  constructor(opts: HeraldOptions) {
    this.#projects = new Map(opts.projects.map((p) => [p.id, p]));
    this.#events = new Set(opts.events);
    this.#gapMs = opts.minGapSeconds * 1000;
    this.#blocklist = opts.blocklist;
    this.#sendFn = opts.send;
    this.#now = opts.now ?? Date.now;
    this.#setTimer =
      opts.setTimer ??
      ((fn, ms) => {
        const t = setTimeout(fn, ms);
        t.unref();
        return t;
      });
    this.#clearTimer = opts.clearTimer ?? ((h) => clearTimeout(h as NodeJS.Timeout));
    this.#warn = opts.warn ?? (() => {});
    this.#backoff = new Backoff("herald", this.#now, this.#warn);
  }

  get queued(): number {
    return this.#queue.length;
  }

  /** The project of the most recent released session or tool event. */
  get currentProject(): HeraldProject | null {
    return this.#current;
  }

  /** The last PR line that was announced (same text as in chat). */
  get lastPrLine(): string | null {
    return this.#lastPr;
  }

  /** Register with `app.onEvent`. */
  handle = (event: StreamEvent): void => {
    if (this.#stopped) return;
    if (event.type === "gate.paused") {
      this.#drop();
      return;
    }
    const rec = event as { project?: unknown; session?: unknown };
    const project = typeof rec.project === "string" ? this.#projects.get(rec.project) : undefined;
    // Session and tool events carry a session; GitHub events do not.
    if (project && typeof rec.session === "string") this.#current = project;
    if (!this.#events.has(event.type) || !project) return;
    const message = buildMessage(event, project);
    if (message === null) return;
    if (scan(message, this.#blocklist)) {
      this.blocked++;
      return;
    }
    if (event.type === "pr.opened" || event.type === "pr.merged") this.#lastPr = message;
    this.#enqueue(message, true);
  };

  /** A fixed reply to a chat command: same scan, queue and gap, no 10-minute dedupe. */
  say(message: string): void {
    if (this.#stopped) return;
    if (scan(message, this.#blocklist)) {
      this.blocked++;
      return;
    }
    this.#enqueue(message, false);
  }

  #enqueue(message: string, dedupe: boolean): void {
    if (dedupe) {
      const last = this.#sent.get(message);
      if (last !== undefined && this.#now() - last < DEDUPE_MS) return;
    }
    if (this.#queue.includes(message)) return;
    this.#queue.push(message);
    while (this.#queue.length > MAX_QUEUE) this.#queue.shift();
    this.#pump();
  }

  stop(): void {
    this.#stopped = true;
    this.#drop();
  }

  #drop(): void {
    this.#dropped++;
    this.#queue = [];
    if (this.#timer !== null) this.#clearTimer(this.#timer);
    this.#timer = null;
  }

  #pump(): void {
    if (this.#inflight || this.#timer !== null || this.#queue.length === 0) return;
    const gapWait = this.#lastSend === null ? 0 : this.#lastSend + this.#gapMs - this.#now();
    const wait = Math.max(gapWait, this.#backoff.until - this.#now());
    if (wait > 0) {
      this.#timer = this.#setTimer(() => {
        this.#timer = null;
        this.#pump();
      }, wait);
      return;
    }
    const message = this.#queue.shift()!;
    this.#inflight = true;
    this.#lastSend = this.#now();
    this.#sent.set(message, this.#lastSend);
    for (const [k, t] of this.#sent) if (this.#lastSend - t >= DEDUPE_MS) this.#sent.delete(k);
    const epoch = this.#dropped;
    const settle = (r: SendResult): void => {
      if (r.ok) {
        this.sent++;
        this.#backoff.success();
      } else if (isTransient(r.status)) {
        // Keep the line: it goes first once the wait is over.
        this.#backoff.failure(r.status, r.resetAt);
        this.#sent.delete(message);
        if (epoch !== this.#dropped || this.#stopped) return;
        this.#queue.unshift(message);
        while (this.#queue.length > MAX_QUEUE) this.#queue.pop();
      } else {
        this.failed++;
        this.#warn(`chat: message dropped (status ${r.status})`);
      }
    };
    void this.#sendFn(message)
      .then(settle, () => settle({ ok: false, status: 0 }))
      .finally(() => {
        this.#inflight = false;
        if (!this.#stopped) this.#pump();
      });
  }
}
