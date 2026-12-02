/**
 * The stage turns stream events into a FrameView. Owned by the lead (this
 * file); the implementation lives next to it.
 *
 * Everything under web/src/stage and web/src/source/demo.ts is free of DOM
 * types, so it runs under vitest in Node.
 */
import type { StreamEvent } from "../../../src/events.ts";
import type { FrameView, LinkStatus } from "../view.ts";

export interface StageOptions {
  /** Show only this project. Default: the project of the first session event. */
  project?: string;
  /** Shared hall (rule 26): stage every project together. `project` is then ignored. */
  shared?: boolean;
  /**
   * Divides the waiting times that depend on real time (agent expiry), for
   * replays that run faster than life. Default 1.
   */
  pace?: number;
  /** Seed for every random choice the stage makes. Default 1. */
  seed?: number;
  /** What an earlier stage remembered, so a page reload does not reset the hall. */
  memory?: StageMemory;
  /** Rule 43: the "What am I watching?" card. Default true; `explain=0` in the URL (and the clips) turn it off. */
  explain?: boolean;
}

/**
 * The few numbers worth keeping across a page reload. Plain JSON, no text
 * from any event. The stage ignores a memory of another project or one with
 * values out of range.
 */
export interface StageMemory {
  version: 1;
  project: string;
  /** Exactly the four HUD counters, in HUD order. */
  counters: number[];
  trophies: number;
  /** Order notes on the board that came from orders (without the goals). */
  notes: number;
  /**
   * Rule 33: bug demons still alive, by project id, with their HP (1..100). They stand again
   * at the next snapshot. Without this a reload would heal and dismiss every demon. `age` is how many seconds
   * the CI has been red (rule 33, "the demon grows"; optional).
   */
  bosses?: { project: string; hp: number; age?: number }[];
  /** Rule 35: deeds (tool.started) per agent key, so ranks survive a reload. At most 60 entries. */
  deeds?: [string, number][];
}

export interface Stage {
  /** Feed one validated event. Events of other projects are counted but not staged. */
  apply(event: StreamEvent): void;
  /** Connection state from the source. "paused" and "offline" clear the hall. */
  setLink(status: LinkStatus): void;
  /** Advance the simulation. Called with a fixed step (1/30 s). */
  step(dtSeconds: number): void;
  view(): FrameView;
  /** Null until the project is known. */
  memory(): StageMemory | null;
}

export type CreateStage = (options?: StageOptions) => Stage;

/**
 * The director owns one stage per project and decides which hall is on
 * screen (docs/m2-renderer.md, rule 24). It is as DOM-free and deterministic
 * as the stage: it looks only at events and stepped time.
 */
export interface DirectorOptions {
  /** Pin this project: one hall, no switching, exactly the old behaviour. */
  project?: string;
  /**
   * "shared" (default): one hall for every project (rule 26), one stage, no curtain.
   * "tour": one hall per project, the director follows the activity (rule 24).
   * Ignored when `project` is set.
   */
  mode?: "shared" | "tour";
  /** As in StageOptions; also divides the director's own waiting times. */
  pace?: number;
  /** Each hall gets its own seed derived from this one and its project id. */
  seed?: number;
  /** What earlier halls remembered; each stage takes the entry of its project. */
  memories?: StageMemory[];
  /** Rule 43: the explainer card (default true). */
  explain?: boolean;
}

export interface Director {
  /** Feed one validated event. Every stage sees every event. */
  apply(event: StreamEvent): void;
  setLink(status: LinkStatus): void;
  /** Steps every stage, so a hall that comes on screen is already up to date. */
  step(dtSeconds: number): void;
  /** The hall on screen, with `curtain` set while halls change. */
  view(): FrameView;
  /** Project id of the hall on screen; null until a project is known. */
  current(): string | null;
  /** One entry per hall that has something to remember. */
  memories(): StageMemory[];
}

export type CreateDirector = (options?: DirectorOptions) => Director;

/** Where events come from: the WebSocket of `ccstream run|replay`, or the built-in demo. */
export interface EventSource {
  start(emit: (event: StreamEvent) => void, link: (status: LinkStatus) => void): void;
  /** Sources driven by simulated time (the demo) produce their events here. */
  advance?(dtSeconds: number): void;
  stop(): void;
}
