/**
 * Daily raid (rule 38): the guild's goal of merged PRs per day. A sink behind the
 * gate (screen time) that counts `pr.merged` since `starts` (local time) and
 * resets when the next window begins. The count lives in `<state_dir>/raid.json`
 * (0600), so a reload or a warm restart keeps it; the renderer gets it with every
 * snapshot. Numbers and the label from the config only.
 */
import fs from "node:fs";
import path from "node:path";
import type { StreamEvent } from "../events.ts";

export interface RaidIo {
  read(file: string): string | null;
  write(file: string, text: string): void;
}

export const nodeRaidIo: RaidIo = {
  read(file) {
    try {
      return fs.readFileSync(file, "utf8");
    } catch {
      return null;
    }
  },
  write(file, text) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, text, { mode: 0o600 });
    fs.renameSync(tmp, file);
  },
};

const pad = (n: number): string => String(n).padStart(2, "0");

/** Epoch ms of the start of the window `now` lies in: the latest `starts` (local `HH:MM`) not after `now`. */
export function windowStart(now: number, starts: string): number {
  const [h, m] = starts.split(":").map(Number) as [number, number];
  const d = new Date(now);
  d.setHours(h, m, 0, 0);
  if (d.getTime() > now) d.setDate(d.getDate() - 1);
  return d.getTime();
}

/** Epoch ms when the next window begins. */
export function nextWindow(now: number, starts: string): number {
  const d = new Date(windowStart(now, starts));
  d.setDate(d.getDate() + 1);
  return d.getTime();
}

const keyOf = (ms: number): string => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export interface RaidOptions {
  stateDir: string;
  goal: number;
  starts: string;
  label: string;
  now?: () => number;
  io?: RaidIo;
  /** Called once per window, when the goal is reached. */
  onComplete?: () => void;
  warn?: (line: string) => void;
}

export interface RaidView {
  done: number;
  goal: number;
  label: string;
}

export class Raid {
  readonly #o: RaidOptions;
  readonly #file: string;
  readonly #io: RaidIo;
  readonly #now: () => number;
  #window = "";
  #done = 0;
  #completed = false;
  #warned = false;

  constructor(o: RaidOptions) {
    this.#o = o;
    this.#file = path.join(o.stateDir, "raid.json");
    this.#io = o.io ?? nodeRaidIo;
    this.#now = o.now ?? Date.now;
    this.#window = keyOf(windowStart(this.#now(), o.starts));
    this.#load();
  }

  #load(): void {
    const text = this.#io.read(this.#file);
    if (text === null) return;
    try {
      const j = JSON.parse(text) as { window?: unknown; done?: unknown; completed?: unknown };
      if (j.window === this.#window && typeof j.done === "number" && Number.isInteger(j.done) && j.done >= 0 && j.done <= 9999) {
        this.#done = j.done;
        this.#completed = j.completed === true || j.done >= this.#o.goal;
      }
    } catch {
      this.#o.warn?.("raid: file unreadable, starting at 0");
    }
  }

  #save(): void {
    try {
      this.#io.write(this.#file, JSON.stringify({ window: this.#window, done: this.#done, completed: this.#completed }));
    } catch {
      if (!this.#warned) {
        this.#warned = true;
        this.#o.warn?.("raid: file could not be written");
      }
    }
  }

  /** Starts a new window when the old one is over. Returns true when the count was reset. */
  roll(): boolean {
    const key = keyOf(windowStart(this.#now(), this.#o.starts));
    if (key === this.#window) return false;
    this.#window = key;
    this.#done = 0;
    this.#completed = false;
    this.#save();
    return true;
  }

  /** Register with `app.onEvent`. */
  handle = (event: StreamEvent): void => {
    if (event.type !== "pr.merged") return;
    this.roll();
    this.#done++;
    const reached = !this.#completed && this.#done >= this.#o.goal;
    if (reached) this.#completed = true;
    this.#save();
    if (reached) {
      try {
        this.#o.onComplete?.();
      } catch {
        // a broken callback must not stop the count
      }
    }
  };

  view(): RaidView {
    this.roll();
    return { done: this.#done, goal: this.#o.goal, label: this.#o.label };
  }

  /** Epoch ms of the next reset. */
  next(): number {
    return nextWindow(this.#now(), this.#o.starts);
  }
}
