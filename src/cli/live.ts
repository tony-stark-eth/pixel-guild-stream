/** Commands that run the pipeline: run, tail, record, replay. */
import { History } from "../history/history.ts";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApp } from "../app.ts";
import type { App } from "../app.ts";
import { StreamEvent } from "../events.ts";
import type { Snapshot } from "../events.ts";
import { Gate } from "../gate/gate.ts";
import { StreamServer } from "../server/server.ts";
import type { LoadedConfig } from "../config/load.ts";

export interface LiveOptions {
  fromStart: boolean;
  json: boolean;
  delay?: number;
  speed: number;
  /** replay: recording gaps longer than this many seconds are cut to it. */
  maxGap?: number;
  file?: string;
}

const hms = (ts: number): string => new Date(ts).toISOString().slice(11, 19);

/** One human-readable line: `HH:MM:SS project session agent type detail`. */
export function formatEvent(e: StreamEvent): string {
  const r = e as Record<string, unknown>;
  const f = (k: string): string => (typeof r[k] === "string" ? (r[k] as string) : "-");
  const detail: string[] = [];
  for (const k of ["tool", "file", "call", "ok", "ms", "model", "kind", "depth", "to", "number", "title", "count", "branch", "reason"]) {
    if (r[k] !== undefined && r[k] !== null) detail.push(`${k}=${String(r[k])}`);
  }
  const ts = typeof r["ts"] === "number" ? r["ts"] : Date.now();
  const agent = typeof r["agent"] === "string" ? r["agent"] : f("from");
  return [hms(ts), f("project"), f("session"), agent, e.type, detail.join(" ")].join(" ").trimEnd();
}

function waitForSignal(): Promise<void> {
  return new Promise((resolve) => {
    // The pipeline's own timers are unref'd, so hold the event loop open here.
    const keepAlive = setInterval(() => {}, 60_000);
    const done = (): void => {
      clearInterval(keepAlive);
      resolve();
    };
    process.once("SIGINT", done);
    process.once("SIGTERM", done);
    // tmux kill-session sends SIGHUP; without a handler node dies without a clean stop.
    process.once("SIGHUP", done);
  });
}

function countsLine(counts: Map<string, number>): string {
  const parts = [...counts.entries()].sort().map(([k, v]) => `${k}=${v}`);
  return `status: ${parts.length ? parts.join(" ") : "no events"}`;
}

export async function runRun(loaded: LoadedConfig, opts: LiveOptions): Promise<number> {
  const app = createApp(loaded, {
    fromStart: opts.fromStart,
    chat: true,
    warm: true,
    ...(opts.delay !== undefined ? { delaySeconds: opts.delay } : {}),
  });
  const hc = loaded.config.history;
  const history = hc.enabled ? new History({ dir: loaded.stateDir, keepDays: hc.keep_days, warn: (l) => console.warn(l) }) : null;
  if (history) app.onEvent(history.handle);
  // Every snapshot a client gets on connect is part of the history too (resume snapshots arrive as events).
  const server = new StreamServer({
    host: loaded.config.listen.host,
    port: loaded.config.listen.port,
    snapshot: () => {
      const s = app.snapshot();
      history?.handle(s);
      return s;
    },
  });
  const counts = new Map<string, number>();
  app.onEvent((e) => {
    counts.set(e.type, (counts.get(e.type) ?? 0) + 1);
    server.send(e);
  });
  // The door opens once the gate knows whether this is a warm restart: otherwise the first client would
  // see a paused snapshot (the gate starts paused) and take a deploy for the start of the stream.
  const started = app.start();
  await Promise.race([app.ready, started]);
  await server.start();
  await started;
  console.log(`listening on ws://${loaded.config.listen.host}:${server.port}, gate ${app.gate.paused ? "paused (run: ccstream resume)" : "running"}`);
  const timer = setInterval(() => {
    console.log(countsLine(counts));
    counts.clear();
  }, 60_000);
  await waitForSignal();
  clearInterval(timer);
  await app.stop();
  await server.stop();
  history?.stop();
  return 0;
}

/** tail / record: a private gate in a temporary state dir, resumed at once. */
export async function runTail(loaded: LoadedConfig, opts: LiveOptions, out: (line: string) => void): Promise<number> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ccstream-tail-"));
  const app: App = createApp(loaded, {
    fromStart: opts.fromStart,
    delaySeconds: opts.delay ?? 0,
    stateDir: dir,
    resumeOnStart: true,
  });
  app.onEvent((e) => {
    if (e.type === "snapshot" || e.type === "gate.resumed") return;
    if (opts.json) {
      out(JSON.stringify(e));
      return;
    }
    if (e.type === "gate.paused") {
      out(`PAUSED ${e.reason}`);
      // Diagnostic only: carry on after the notice.
      queueMicrotask(() => app.gate.resume());
      return;
    }
    out(formatEvent(e));
  });
  if (opts.json) {
    // In JSON mode a pause is still resumed, without a text line.
    app.onEvent((e) => {
      if (e.type === "gate.paused") queueMicrotask(() => app.gate.resume());
    });
  }
  await app.start();
  await waitForSignal();
  await app.stop();
  fs.rmSync(dir, { recursive: true, force: true });
  return 0;
}

export async function runRecord(loaded: LoadedConfig, opts: LiveOptions): Promise<number> {
  if (!opts.file) throw new Error("record needs a file");
  const fd = fs.openSync(opts.file, "a", 0o600);
  try {
    return await runTail(loaded, { ...opts, json: true }, (line) => fs.writeSync(fd, line + "\n"));
  } finally {
    fs.closeSync(fd);
  }
}

/** Reads and validates every line before anything is sent. */
export function readRecording(file: string): StreamEvent[] {
  const events: StreamEvent[] = [];
  const lines = fs.readFileSync(file, "utf8").split("\n");
  lines.forEach((line, i) => {
    if (line.trim() === "") return;
    let json: unknown;
    try {
      json = JSON.parse(line);
    } catch {
      throw new Error(`line ${i + 1} is not JSON`);
    }
    const parsed = StreamEvent.safeParse(json);
    if (!parsed.success) throw new Error(`line ${i + 1} is not a valid event`);
    events.push(parsed.data);
  });
  return events;
}

/**
 * When each event of a recording is due, in ms after the start. Events are
 * ordered by their timestamp first (a recording made with --from-start lists
 * file after file). Gaps longer than `maxGapSeconds` are cut to that length.
 */
export function replaySchedule(events: readonly StreamEvent[], speed: number, maxGapSeconds?: number): { at: number; event: StreamEvent }[] {
  const sorted = events.map((event, i) => ({ event, i })).sort((a, b) => a.event.ts - b.event.ts || a.i - b.i);
  const cap = maxGapSeconds === undefined ? Infinity : maxGapSeconds * 1000;
  const out: { at: number; event: StreamEvent }[] = [];
  let clock = 0;
  let last: number | undefined;
  for (const { event } of sorted) {
    if (last !== undefined) clock += Math.min(event.ts - last, cap);
    last = event.ts;
    out.push({ at: clock / speed, event });
  }
  return out;
}

export async function runReplay(loaded: LoadedConfig, opts: LiveOptions): Promise<number> {
  if (!opts.file) throw new Error("replay needs a file");
  if (!(opts.speed > 0)) throw new Error("--speed must be a positive number");
  const events = readRecording(opts.file).filter((e) => e.type !== "snapshot" && !e.type.startsWith("gate."));
  const delay = Math.min(600, Math.max(0, Math.trunc(opts.delay ?? loaded.config.delay_seconds)));
  const gate = new Gate({ stateDir: loaded.stateDir, delaySeconds: delay });
  const snapshot = (): Snapshot => ({
    type: "snapshot",
    ts: Date.now(),
    paused: gate.paused,
    projects: loaded.projects.map((p) => ({ id: p.id, label: p.label, ...(p.short === undefined ? {} : { short: p.short }), theme: p.theme, goals: p.goals.map((g) => (g.due === undefined ? { text: g.text } : { text: g.text, due: g.due })) })),
    sessions: [],
    delay,
  });
  const server = new StreamServer({ host: loaded.config.listen.host, port: loaded.config.listen.port, snapshot });
  gate.onRelease((e) => server.send(e));
  const timers: NodeJS.Timeout[] = [];
  let scheduled = false;
  const schedule = (): void => {
    if (scheduled) return;
    scheduled = true;
    for (const { at, event } of replaySchedule(events, opts.speed, opts.maxGap)) {
      timers.push(setTimeout(() => gate.push(event), at));
    }
  };
  gate.onRelease((e) => {
    if (e.type !== "gate.resumed") return;
    // Like the live pipeline: a snapshot follows every resume.
    server.send(snapshot());
    schedule();
  });
  await server.start();
  await gate.start();
  console.log(`replaying ${events.length} events on ws://${loaded.config.listen.host}:${server.port}; gate paused (run: ccstream resume)`);
  await waitForSignal();
  for (const t of timers) clearTimeout(t);
  await gate.stop();
  await server.stop();
  return 0;
}
