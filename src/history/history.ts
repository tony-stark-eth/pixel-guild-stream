/**
 * Event history: a sink behind the gate (screen time, like the WebSocket
 * output) that appends exactly what the renderer gets, one JSON object per
 * line, to `<state_dir>/history/YYYY-MM-DD.ndjson` (local date). Events are
 * already validated and redacted upstream; this file re-checks each one against
 * the `StreamEvent` schema and drops anything that does not parse, so nothing
 * but renderer-valid objects is ever stored. Each line also carries `shown`, the screen time (see `parseHistoryLine`). Dir mode 0700, files 0600. Lines
 * are buffered for a second and flushed on a timer and on a clean stop.
 */
import fs from "node:fs";
import path from "node:path";
import { StreamEvent } from "../events.ts";

export const HISTORY_DIR = "history";
const DAY_FILE = /^(\d{4}-\d{2}-\d{2})\.ndjson$/;
const FLUSH_MS = 1000;

const pad = (n: number): string => String(n).padStart(2, "0");
/** Local date `YYYY-MM-DD`. */
export function localDay(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export interface HistoryOptions {
  /** The state directory; files go to `<dir>/history`. */
  dir: string;
  keepDays: number;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  warn?: (line: string) => void;
}

export class History {
  readonly #dir: string;
  readonly #keep: number;
  readonly #now: () => number;
  readonly #setTimer: (fn: () => void, ms: number) => unknown;
  readonly #clearTimer: (h: unknown) => void;
  readonly #warn: (line: string) => void;
  #buf: { day: string; line: string }[] = [];
  #timer: unknown = null;
  #pruned = "";
  #warned = false;
  /** Objects refused because they were not valid events. */
  rejected = 0;

  constructor(o: HistoryOptions) {
    this.#dir = path.join(o.dir, HISTORY_DIR);
    this.#keep = o.keepDays;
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
  }

  /** Register with `app.onEvent`; also call it for each snapshot sent to a new client. */
  handle = (event: unknown): void => {
    const parsed = StreamEvent.safeParse(event);
    if (!parsed.success) {
      this.rejected++;
      return;
    }
    // `shown` is the screen time: when the gate gave the event to the sinks (not `ts`, which is when it happened)
    const shown = this.#now();
    this.#buf.push({ day: localDay(shown), line: JSON.stringify({ ...parsed.data, shown }) });
    if (this.#timer === null) {
      this.#timer = this.#setTimer(() => {
        this.#timer = null;
        this.flush();
      }, FLUSH_MS);
    }
  };

  /** Writes what is buffered and removes day files older than `keepDays`. */
  flush(): void {
    const buf = this.#buf;
    this.#buf = [];
    try {
      if (buf.length > 0) {
        fs.mkdirSync(this.#dir, { recursive: true, mode: 0o700 });
        const byDay = new Map<string, string[]>();
        for (const b of buf) byDay.set(b.day, [...(byDay.get(b.day) ?? []), b.line]);
        for (const [day, lines] of byDay) {
          const file = path.join(this.#dir, `${day}.ndjson`);
          fs.appendFileSync(file, lines.join("\n") + "\n", { mode: 0o600 });
          fs.chmodSync(file, 0o600);
        }
      }
      this.#prune();
    } catch {
      if (!this.#warned) {
        this.#warned = true;
        this.#warn("history: file could not be written");
      }
    }
  }

  /** Once per local day. Compares dates by name, deletes only files that match the day-file pattern. */
  #prune(): void {
    const today = localDay(this.#now());
    if (this.#pruned === today) return;
    this.#pruned = today;
    const cut = new Date(this.#now());
    cut.setDate(cut.getDate() - this.#keep);
    const oldest = localDay(cut.getTime());
    let names: string[];
    try {
      names = fs.readdirSync(this.#dir);
    } catch {
      return;
    }
    for (const n of names) {
      const m = DAY_FILE.exec(n);
      if (m && m[1]! < oldest) fs.unlinkSync(path.join(this.#dir, n));
    }
  }

  /** Clean stop: flush. */
  stop(): void {
    if (this.#timer !== null) this.#clearTimer(this.#timer);
    this.#timer = null;
    this.flush();
  }
}

/**
 * One line of a day file: the event exactly as the renderer got it, and `shown`, the epoch milliseconds
 * at which the gate gave it to the sinks (screen time; absent in lines from before it was recorded).
 * Returns null for a line that is not a valid event.
 */
export function parseHistoryLine(line: string): { event: StreamEvent; shown?: number } | null {
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const { shown, ...rest } = raw as Record<string, unknown>;
  const parsed = StreamEvent.safeParse(rest);
  if (!parsed.success) return null;
  return typeof shown === "number" && Number.isFinite(shown) ? { event: parsed.data, shown } : { event: parsed.data };
}

/** Counts per event type for one day (`YYYY-MM-DD`), sorted by count then name. Unreadable lines are skipped. */
export function countHistory(stateDir: string, day: string): { total: number; types: [string, number][] } {
  let text: string;
  try {
    text = fs.readFileSync(path.join(stateDir, HISTORY_DIR, `${day}.ndjson`), "utf8");
  } catch {
    return { total: 0, types: [] };
  }
  const counts = new Map<string, number>();
  let total = 0;
  for (const line of text.split("\n")) {
    if (line === "") continue;
    try {
      const t = (JSON.parse(line) as { type?: unknown }).type;
      if (typeof t !== "string") continue;
      counts.set(t, (counts.get(t) ?? 0) + 1);
      total++;
    } catch {
      // skip
    }
  }
  const types = [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return { total, types };
}

export function formatHistory(day: string, h: { total: number; types: [string, number][] }): string {
  if (h.total === 0) return `${day}: no history`;
  const w = Math.max(...h.types.map(([t]) => t.length));
  return [`${day}: ${h.total} events`, ...h.types.map(([t, n]) => `${t.padEnd(w)}  ${n}`)].join("\n");
}
