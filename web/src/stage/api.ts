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
}

export interface Stage {
  /** Feed one validated event. Events of other projects are counted but not staged. */
  apply(event: StreamEvent): void;
  /** Connection state from the source. "paused" and "offline" clear the hall. */
  setLink(status: LinkStatus): void;
  /** Advance the simulation. Called with a fixed step (1/30 s). */
  step(dtSeconds: number): void;
  view(): FrameView;
}

export type CreateStage = (options?: StageOptions) => Stage;

/** Where events come from: the WebSocket of `ccstream run|replay`, or the built-in demo. */
export interface EventSource {
  start(emit: (event: StreamEvent) => void, link: (status: LinkStatus) => void): void;
  /** Sources driven by simulated time (the demo) produce their events here. */
  advance?(dtSeconds: number): void;
  stop(): void;
}
