/**
 * Triggers vertical clips of the moments worth sharing. It is a sink behind the
 * gate, so it only sees what reaches the screen. A trigger runs `stream/clip.sh`
 * (detached, no shell); the script waits, cuts the ring buffer and writes the MP4.
 * Nothing from events goes into the command line: only the fixed kind and the
 * configured seconds.
 */
import { execFile } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { StreamEvent } from "../events.ts";

export const CLIP_KINDS = ["boss", "pr", "closing"] as const;
export type ClipKind = (typeof CLIP_KINDS)[number];
export const CLIP_COOLDOWN_MS = 120_000;

export const CLIP_SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../stream/clip.sh");

export type SpawnClip = (script: string, args: string[]) => void;

/** Detached, no shell, output ignored; a failing script must never hurt the pipeline. */
export const spawnClip: SpawnClip = (script, args) => {
  const child = execFile(script, args, { windowsHide: true, timeout: 5 * 60_000 }, () => {});
  child.unref();
};

export interface ClipperOptions {
  kinds: readonly ClipKind[];
  beforeS: number;
  afterS: number;
  now?: () => number;
  spawn?: SpawnClip;
  script?: string;
}

export class Clipper {
  readonly #o: ClipperOptions;
  readonly #kinds: Set<ClipKind>;
  readonly #now: () => number;
  readonly #spawn: SpawnClip;
  /** Projects whose last released CI was red: the scene shows a boss (rule 33). */
  readonly #boss = new Set<string>();
  #last = -Infinity;

  constructor(o: ClipperOptions) {
    this.#o = o;
    this.#kinds = new Set(o.kinds);
    this.#now = o.now ?? Date.now;
    this.#spawn = o.spawn ?? spawnClip;
  }

  /** Register with `app.onEvent`. */
  handle = (event: StreamEvent): void => {
    let kind: ClipKind | null = null;
    if (event.type === "pr.merged") kind = "pr";
    else if (event.type === "gate.paused" && event.reason === "closing") kind = "closing";
    else if (event.type === "ci.finished") {
      const wasRed = this.#boss.has(event.project);
      if (event.ok) {
        this.#boss.delete(event.project);
        if (wasRed) kind = "boss";
      } else {
        this.#boss.add(event.project);
      }
    }
    if (kind !== null) this.trigger(kind);
  };

  /** Starts a clip unless the kind is off or the last clip was under 120 s ago. Returns whether it started. */
  trigger(kind: ClipKind): boolean {
    if (!this.#kinds.has(kind)) return false;
    const now = this.#now();
    if (now - this.#last < CLIP_COOLDOWN_MS) return false;
    this.#last = now;
    try {
      this.#spawn(this.#o.script ?? CLIP_SCRIPT, [kind, String(this.#o.beforeS), String(this.#o.afterS)]);
    } catch {
      // a missing script is not worth more than a missed clip
    }
    return true;
  }
}
