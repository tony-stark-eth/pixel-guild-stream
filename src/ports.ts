/**
 * Interfaces between the modules of the event core. Owned by the lead.
 *
 *   TranscriptTailer ─RawFact─► Redactor ─StreamEvent─► Gate ─► StreamServer / tail
 *   GithubPoller ───────────────StreamEvent────────────►
 *
 * Each module is built against these interfaces and tested on its own.
 * `src/app.ts` wires the real implementations together.
 */
import type { PauseReason, Snapshot, StreamEvent } from "./events.ts";
import type { RawFact } from "./raw.ts";
import type { DetailLevel, SessionPolicy } from "./config/schema.ts";

/** A project after `~` expansion, realpath and the never-list check. */
export interface ResolvedProject {
  id: string;
  /** Absolute real path of the project directory. */
  path: string;
  /** Directory name under the transcripts dir that belongs to `path`. */
  slug: string;
  repo: string | null;
  label: string;
  short?: string;
  theme: string;
  detail: DetailLevel;
  sessions: SessionPolicy;
  goals: { text: string; due?: string }[];
}

/** Decides per session whether it may appear. Backed by `state_dir/shown.json`. */
export interface SessionGate {
  isAllowed(project: ResolvedProject, sessionId: string): boolean;
}

/** src/adapter: follows the allowed transcript files and emits facts. */
export interface FactSource {
  start(emit: (fact: RawFact) => void): Promise<void>;
  stop(): Promise<void>;
}

/** src/github: tracked file names of a public repo; null while unknown. */
export interface TrackedFiles {
  get(projectId: string): ReadonlySet<string> | null;
}

/** src/redact: the only place where RawFacts become StreamEvents. */
export interface FactRedactor {
  /** Events for one fact, already validated against the StreamEvent schema. */
  push(fact: RawFact): StreamEvent[];
  /** Time-driven events (idle, ended, batched orders). Call about once a second. */
  tick(now: number): StreamEvent[];
  snapshot(now: number, paused: boolean): Snapshot;
}

/** Called by any module that sees something it must not let through. */
export type RaiseAnomaly = (reason: PauseReason) => void;

/** src/gate: delay buffer plus the persisted pause switch. */
export interface EventGate {
  readonly paused: boolean;
  /** Queue an event. Dropped while paused. */
  push(event: StreamEvent): void;
  /** Stop releasing, empty the buffer, persist the state. */
  pause(reason: PauseReason): void;
  resume(): void;
  /** Register the consumer of released events. */
  onRelease(listener: (event: StreamEvent) => void): void;
  start(): Promise<void>;
  stop(): Promise<void>;
}

/** src/server: loopback WebSocket for the renderer. */
export interface EventSink {
  send(event: StreamEvent): void;
}
