/**
 * Sets the Twitch stream title to the most active project. An event sink behind
 * the gate (like the herald), so only released events count. The title is the
 * configured template with `{project}` replaced by the project label from the
 * config; no other text ever goes into it.
 *
 * Weights and half-life are those of rule 24 in docs/m2-renderer.md.
 * Twitch call: PATCH /helix/channels?broadcaster_id=<id> with {"title"}, answer 204.
 * Fields relied on: HTTP status only.
 */
import { scan } from "../redact/scanner.ts";
import type { StreamEvent } from "../events.ts";
import { Backoff, isTransient } from "./backoff.ts";
import type { TwitchApi } from "./twitch.ts";

export const CHANNELS_URL = "https://api.twitch.tv/helix/channels";
export const MAX_TITLE = 140;
export const HALF_LIFE_MS = 45_000;
/** A project must have this much activity before it may take the title. */
export const MIN_ACTIVITY = 3;
const CHECK_MS = 30_000;

const WEIGHTS: Readonly<Record<string, number>> = {
  "tool.started": 1,
  thinking: 0.3,
  "agent.spawned": 2,
  "commit.pushed": 2,
  "order.received": 3,
  "ci.finished": 3,
  "pr.opened": 4,
  "pr.merged": 8,
};

export interface TitleProject {
  id: string;
  label: string;
}

export interface TitleOptions {
  api: Pick<TwitchApi, "credentials" | "patchJson">;
  projects: readonly TitleProject[];
  template: string;
  minMinutes: number;
  blocklist?: readonly string[];
  isPaused: () => boolean;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  warn?: (line: string) => void;
}

/** The template with the label, cut to 140 characters. Only the label is shortened (with "…"). */
export function buildTitle(template: string, label: string): string {
  const parts = template.split("{project}");
  const n = parts.length - 1;
  const full = parts.join(label);
  if (full.length <= MAX_TITLE) return full;
  const room = label.length - Math.ceil((full.length - MAX_TITLE) / Math.max(1, n));
  if (n > 0 && room >= 2) return parts.join(`${label.slice(0, room - 1).trimEnd()}…`).slice(0, MAX_TITLE);
  return full.slice(0, MAX_TITLE);
}

export class TitleUpdater {
  readonly #o: TitleOptions;
  readonly #now: () => number;
  readonly #warn: (line: string) => void;
  readonly #backoff: Backoff;
  readonly #labels: Map<string, string>;
  readonly #score = new Map<string, { value: number; at: number }>();
  #current: string | null = null;
  #lastSet = 0;
  #timer: unknown = null;
  #inflight = false;
  #retryAt = 0;
  #off = false;
  #stopped = true;

  constructor(opts: TitleOptions) {
    this.#o = opts;
    this.#now = opts.now ?? Date.now;
    this.#warn = opts.warn ?? (() => {});
    this.#backoff = new Backoff("title", this.#now, this.#warn);
    this.#labels = new Map(opts.projects.map((p) => [p.id, p.label]));
  }

  /** The project whose label is in the title now, or null. */
  get currentProject(): string | null {
    return this.#current;
  }

  /** Register with `app.onEvent`. */
  handle = (event: StreamEvent): void => {
    const w = WEIGHTS[event.type];
    const project = (event as { project?: unknown }).project;
    if (!w || typeof project !== "string" || !this.#labels.has(project)) return;
    this.#add(project, w);
    this.#evaluate();
  };

  start(): void {
    if (!this.#stopped) return;
    this.#stopped = false;
    this.#arm();
  }

  stop(): void {
    this.#stopped = true;
    if (this.#timer !== null) (this.#o.clearTimer ?? ((h) => clearTimeout(h as NodeJS.Timeout)))(this.#timer);
    this.#timer = null;
  }

  #arm(): void {
    const set =
      this.#o.setTimer ??
      ((fn, ms) => {
        const t = setTimeout(fn, ms);
        t.unref();
        return t;
      });
    this.#timer = set(() => {
      this.#timer = null;
      if (this.#stopped) return;
      this.#evaluate();
      this.#arm();
    }, CHECK_MS);
  }

  #value(id: string, now: number): number {
    const s = this.#score.get(id);
    return s ? s.value * 0.5 ** (Math.max(0, now - s.at) / HALF_LIFE_MS) : 0;
  }

  #add(id: string, w: number): void {
    const now = this.#now();
    this.#score.set(id, { value: this.#value(id, now) + w, at: now });
  }

  #leader(now: number): { id: string; value: number } | null {
    let best: { id: string; value: number } | null = null;
    for (const id of this.#labels.keys()) {
      const value = this.#value(id, now);
      if (value > 0 && (best === null || value > best.value)) best = { id, value };
    }
    return best;
  }

  #evaluate(): void {
    if (this.#stopped || this.#off || this.#inflight || this.#o.isPaused()) return;
    const now = this.#now();
    if (now < this.#retryAt) return;
    const lead = this.#leader(now);
    if (!lead || lead.id === this.#current) return;
    if (this.#current === null) {
      if (lead.value < MIN_ACTIVITY) return;
    } else if (now - this.#lastSet < this.#o.minMinutes * 60_000) return;
    const title = buildTitle(this.#o.template, this.#labels.get(lead.id)!);
    if (this.#o.blocklist && scan(title, this.#o.blocklist)) return;
    void this.#set(lead.id, title);
  }

  async #set(id: string, title: string): Promise<void> {
    this.#inflight = true;
    try {
      const q = new URLSearchParams({ broadcaster_id: this.#o.api.credentials.broadcasterId });
      const r = await this.#o.api.patchJson(`${CHANNELS_URL}?${q.toString()}`, { title });
      if (this.#stopped) return;
      if (r.status >= 200 && r.status < 300) {
        this.#backoff.success();
        this.#retryAt = 0;
        this.#current = id;
        this.#lastSet = this.#now();
      } else if (isTransient(r.status)) {
        this.#retryAt = this.#now() + this.#backoff.failure(r.status, r.resetAt);
      } else {
        this.#warn(`chat: cannot set the stream title (status ${r.status}, scope channel:manage:broadcast?); title off`);
        this.#off = true;
      }
    } catch {
      this.#retryAt = this.#now() + this.#backoff.failure(0);
    } finally {
      this.#inflight = false;
    }
  }
}
