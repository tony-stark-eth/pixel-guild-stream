/**
 * Wires the modules into one pipeline:
 *
 *   TranscriptTailer ─RawFact─► Redactor ─► Gate ─► sinks
 *   GithubPoller ───scan(title, branch)──► Gate ─► sinks
 *
 * Never log a RawFact or an error message built from one; log counts only.
 */
import { Gate } from "./gate/gate.ts";
import { GithubPoller } from "./github/poller.ts";
import { Redactor } from "./redact/redactor.ts";
import { scan } from "./redact/scanner.ts";
import { SessionRegistry } from "./config/sessions.ts";
import { TranscriptTailer } from "./adapter/tail.ts";
import type { LoadedConfig } from "./config/load.ts";
import type { PauseReason, Snapshot, StreamEvent } from "./events.ts";
import type { TrackedFiles } from "./ports.ts";

export interface AppOptions {
  /** Read existing transcripts from their start instead of only new lines. */
  fromStart?: boolean;
  /** Overrides `delay_seconds`. */
  delaySeconds?: number;
  /** Where the GATE keeps `gate.json`. The shown-sessions list always comes from the config's state dir. */
  stateDir?: string;
  fetch?: typeof fetch;
  now?: () => number;
  /** false disables the GitHub poller. Default true. */
  github?: boolean;
  /** Resume the gate right after it started (private diagnostic gates only). */
  resumeOnStart?: boolean;
  /** Transcript poll interval in ms. */
  pollMs?: number;
  /** Overrides `ended_seconds`. */
  endedSeconds?: number;
}

export interface App {
  start(): Promise<void>;
  stop(): Promise<void>;
  /** Register a sink for released events (and the snapshots after a resume). */
  onEvent(sink: (event: StreamEvent) => void): void;
  snapshot(): Snapshot;
  gate: Gate;
  /** One ticker step; runs every second by itself. Public for tests. */
  tick(): void;
}

const GITHUB_TEXT_KEYS = ["title", "branch"] as const;

export function createApp(loaded: LoadedConfig, options: AppOptions = {}): App {
  const { config, projects } = loaded;
  const now = options.now ?? Date.now;
  const sessions = new SessionRegistry(loaded.stateDir);
  const sinks: ((event: StreamEvent) => void)[] = [];

  const gate = new Gate({
    stateDir: options.stateDir ?? loaded.stateDir,
    delaySeconds: options.delaySeconds ?? config.delay_seconds,
    now,
  });
  // Pausing twice only overwrites the first reason; keep the first.
  const raise = (reason: PauseReason): void => {
    if (!gate.paused) gate.pause(reason);
  };

  const poller =
    options.github === false
      ? null
      : new GithubPoller({
          projects: projects.map((p) => ({ id: p.id, repo: p.repo })),
          pollSeconds: config.github.poll_seconds,
          ...(process.env["GITHUB_TOKEN"] ? { token: process.env["GITHUB_TOKEN"] } : {}),
          ...(options.fetch ? { fetch: options.fetch } : {}),
          now,
          raise,
        });
  const tracked: TrackedFiles = poller ?? { get: () => null };

  const redactor = new Redactor({
    projects,
    tracked,
    blocklist: config.blocklist,
    idleSeconds: config.idle_seconds,
    endedSeconds: options.endedSeconds ?? config.ended_seconds,
    agentQuietSeconds: config.agent_quiet_seconds,
    raise,
  });

  const tailer = new TranscriptTailer({
    transcriptsDir: loaded.transcriptsDir,
    projects,
    sessions,
    knownVersions: config.known_versions,
    ...(options.fromStart ? { fromStart: true } : {}),
    ...(options.pollMs !== undefined ? { pollMs: options.pollMs } : {}),
  });

  const delay = Math.min(600, Math.max(0, Math.trunc(options.delaySeconds ?? config.delay_seconds)));
  const snapshot = (): Snapshot => ({ ...redactor.snapshot(now(), gate.paused), delay });
  const deliver = (event: StreamEvent): void => {
    for (const s of sinks) {
      try {
        s(event);
      } catch {
        // a broken sink must not stop the others
      }
    }
  };
  gate.onRelease((event) => {
    deliver(event);
    if (event.type === "gate.resumed") deliver(snapshot());
  });

  const pushAll = (events: StreamEvent[]): void => {
    for (const e of events) gate.push(e);
  };

  const fromPoller = (event: StreamEvent): void => {
    const rec = event as Record<string, unknown>;
    for (const k of GITHUB_TEXT_KEYS) {
      const v = rec[k];
      if (typeof v === "string" && scan(v, config.blocklist)) {
        raise("scanner-hit");
        return;
      }
    }
    gate.push(event);
  };

  const tick = (): void => pushAll(redactor.tick(now()));
  let ticker: NodeJS.Timeout | null = null;

  return {
    gate,
    tick,
    snapshot,
    onEvent(sink) {
      sinks.push(sink);
    },
    async start() {
      await gate.start();
      if (options.resumeOnStart) gate.resume();
      // Tracked files first, so file labels work from the first fact on.
      if (poller) await poller.start(fromPoller);
      await tailer.start((fact) => pushAll(redactor.push(fact)));
      ticker = setInterval(tick, 1000);
      ticker.unref();
    },
    async stop() {
      if (ticker) clearInterval(ticker);
      ticker = null;
      await tailer.stop();
      poller?.stop();
      await gate.stop();
    },
  };
}
