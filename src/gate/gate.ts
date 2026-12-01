import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { PauseReason } from "../events.ts";
import type { StreamEvent } from "../events.ts";
import type { EventGate } from "../ports.ts";

export const GateState = z.strictObject({
  paused: z.boolean(),
  reason: PauseReason.nullable(),
  /** Epoch milliseconds of the last change. */
  since: z.number().int().nonnegative(),
});
export type GateState = z.infer<typeof GateState>;

const FILE = "gate.json";

/** Reads `<stateDir>/gate.json`. Missing, unreadable or invalid means paused (startup). */
export function readGateState(stateDir: string, now: number = Date.now()): GateState {
  return tryRead(stateDir) ?? { paused: true, reason: "startup", since: now };
}

function tryRead(stateDir: string): GateState | null {
  try {
    const parsed = GateState.safeParse(JSON.parse(readFileSync(join(stateDir, FILE), "utf8")));
    if (parsed.success) return parsed.data;
  } catch {
    // fall through
  }
  return null;
}

/** Atomic write: temp file in the same directory, then rename. */
export function writeGateState(stateDir: string, state: GateState): void {
  mkdirSync(stateDir, { recursive: true });
  const tmp = join(stateDir, `${FILE}.${process.pid}.tmp`);
  writeFileSync(tmp, JSON.stringify(state) + "\n", { mode: 0o600 });
  renameSync(tmp, join(stateDir, FILE));
}

const key = (s: GateState) => `${s.paused}|${s.reason}|${s.since}`;

export interface GateOptions {
  stateDir: string;
  delaySeconds: number;
  now?: () => number;
}

export class Gate implements EventGate {
  readonly #stateDir: string;
  readonly #delayMs: number;
  readonly #now: () => number;
  readonly #listeners: ((event: StreamEvent) => void)[] = [];
  #queue: { at: number; event: StreamEvent }[] = [];
  #state: GateState;
  /** Signature of the file content we last wrote or adopted. */
  #known = "";
  #timer: NodeJS.Timeout | null = null;
  #lastFileCheck = 0;

  constructor(opts: GateOptions) {
    this.#stateDir = opts.stateDir;
    this.#delayMs = opts.delaySeconds * 1000;
    this.#now = opts.now ?? Date.now;
    this.#state = { paused: true, reason: "startup", since: this.#now() };
  }

  get paused(): boolean {
    return this.#state.paused;
  }

  onRelease(listener: (event: StreamEvent) => void): void {
    this.#listeners.push(listener);
  }

  push(event: StreamEvent): void {
    if (this.#state.paused) return;
    this.#queue.push({ at: this.#now() + this.#delayMs, event });
  }

  pause(reason: PauseReason): void {
    const now = this.#now();
    this.#queue = [];
    this.#state = { paused: true, reason, since: now };
    this.#persist();
    this.#release({ type: "gate.paused", ts: now, reason });
  }

  resume(): void {
    const now = this.#now();
    this.#state = { paused: false, reason: null, since: now };
    this.#persist();
    this.#release({ type: "gate.resumed", ts: now });
  }

  async start(): Promise<void> {
    const now = this.#now();
    // A resume never survives a restart: always begin paused.
    this.#state = { paused: true, reason: "startup", since: now };
    this.#known = key(this.#state);
    this.#persist();
    this.#lastFileCheck = now;
    this.#timer = setInterval(() => this.#tick(), 100);
    this.#timer.unref();
  }

  async stop(): Promise<void> {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
  }

  #persist(): void {
    try {
      writeGateState(this.#stateDir, this.#state);
      this.#known = key(this.#state);
    } catch {
      // Memory stays paused; an unwritable file must not release anything.
    }
  }

  #release(event: StreamEvent): void {
    for (const l of this.#listeners) {
      try {
        l(event);
      } catch {
        // a broken listener must not stop the others
      }
    }
  }

  #tick(): void {
    const now = this.#now();
    if (now - this.#lastFileCheck >= 1000) {
      this.#lastFileCheck = now;
      this.#syncFromFile(now);
    }
    while (!this.#state.paused && this.#queue.length > 0 && this.#queue[0]!.at <= now) {
      this.#release(this.#queue.shift()!.event);
    }
  }

  /** Another process may have written the file. Pausing wins any disagreement. */
  #syncFromFile(now: number): void {
    const file = tryRead(this.#stateDir);
    if (!file) {
      // Missing or broken file: treat as paused, never as a resume.
      if (!this.#state.paused) this.pause("startup");
      return;
    }
    if (key(file) === this.#known) return;
    this.#known = key(file);
    if (file.paused) {
      if (!this.#state.paused) {
        this.#queue = [];
        this.#state = file;
        this.#release({ type: "gate.paused", ts: now, reason: file.reason ?? "manual" });
      } else {
        this.#state = file;
      }
    } else if (this.#state.paused) {
      this.#state = file;
      this.#release({ type: "gate.resumed", ts: now });
    }
  }
}
