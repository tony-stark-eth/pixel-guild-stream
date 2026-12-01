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
  /**
   * Divides the waiting times that depend on real time (agent expiry), for
   * replays that run faster than life. Default 1.
   */
  pace?: number;
  /** Seed for every random choice the stage makes. Default 1. */
  seed?: number;
  /** What an earlier stage remembered, so a page reload does not reset the hall. */
  memory?: StageMemory;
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

/** Where events come from: the WebSocket of `ccstream run|replay`, or the built-in demo. */
export interface EventSource {
  start(emit: (event: StreamEvent) => void, link: (status: LinkStatus) => void): void;
  /** Sources driven by simulated time (the demo) produce their events here. */
  advance?(dtSeconds: number): void;
  stop(): void;
}
