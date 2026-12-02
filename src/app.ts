/**
 * Wires the modules into one pipeline:
 *
 *   TranscriptTailer ─RawFact─► Redactor ─► Gate ─► sinks
 *   GithubPoller ───scan(title, branch)──► Gate ─► sinks
 *
 * The chat herald (`chat.enabled`, only when `chat: true`) is one of the sinks,
 * so it sees released events only: delay and pause apply to it as well.
 *
 * Never log a RawFact or an error message built from one; log counts only.
 */
import { createHash } from "node:crypto";
import path from "node:path";
import { Herald } from "./chat/herald.ts";
import { Coins } from "./chat/coins.ts";
import { parseCommand } from "./chat/commands.ts";
import { FeedbackStore } from "./chat/feedback.ts";
import { createChattersPoller } from "./chat/chatters.ts";
import { createListener } from "./chat/listener.ts";
import type { SocketLike } from "./chat/listener.ts";
import { TitleUpdater } from "./chat/title.ts";
import { Stats, createViewerPoller } from "./chat/stats.ts";
import { Responder } from "./chat/responder.ts";
import { createTwitchClient, loadCredentials, nodeChatFs } from "./chat/twitch.ts";
import type { ChatFs } from "./chat/twitch.ts";
import { Gate } from "./gate/gate.ts";
import { GithubPoller } from "./github/poller.ts";
import { Redactor } from "./redact/redactor.ts";
import { scan } from "./redact/scanner.ts";
import { expandHome } from "./config/load.ts";
import { SessionRegistry } from "./config/sessions.ts";
import { TranscriptTailer } from "./adapter/tail.ts";
import type { LoadedConfig } from "./config/load.ts";
import { Apprentices } from "./chat/apprentices.ts";
import type { Apprentice, Quest } from "./events.ts";
import { Raid } from "./raid/raid.ts";
import type { RaidView } from "./raid/raid.ts";
import { consumeWarmAliases, consumeWarmSnapshot, writeWarmAliases, writeWarmSnapshot } from "./gate/warm-snapshot.ts";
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
  /** Keep the gate open across a clean restart within 120 s when the privacy policy is unchanged. Only `ccstream run` turns this on. */
  warm?: boolean;
  /** Start the Twitch chat herald when `chat.enabled` is set. Only `ccstream run` turns this on. */
  chat?: boolean;
  /** Test hooks for the herald; the defaults are the real network and file system. */
  chatDeps?: {
    fetch?: typeof fetch;
    fs?: ChatFs;
    setTimer?: (fn: () => void, ms: number) => unknown;
    clearTimer?: (handle: unknown) => void;
    warn?: (line: string) => void;
    /** Opens the EventSub socket. Default: the global WebSocket. */
    createSocket?: (url: string) => SocketLike;
  };
}

export interface App {
  start(): Promise<void>;
  /**
   * Resolves as soon as the gate knows whether this start is warm (right after `gate.start()` and the
   * warm restore). A server that opens its door before this would show the first client a pause that is
   * only the start-up (the gate begins paused): a deploy would look like a stream start.
   */
  readonly ready: Promise<void>;
  stop(): Promise<void>;
  /** Register a sink for released events (and the snapshots after a resume). */
  onEvent(sink: (event: StreamEvent) => void): void;
  snapshot(): Snapshot;
  gate: Gate;
  /** One ticker step; runs every second by itself. Public for tests. */
  tick(): void;
}

const GITHUB_TEXT_KEYS = ["title", "branch"] as const;

/** Hash of everything that decides what may be shown, in a stable order. */
export function policyHash(config: LoadedConfig["config"]): string {
  const sorted = (a: readonly string[]): string[] => [...a].sort();
  const policy = {
    never: sorted(config.never),
    never_exact: sorted(config.never_exact),
    blocklist: sorted(config.blocklist),
    projects: [...config.projects]
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((p) => ({
        id: p.id,
        path: p.path,
        repo: p.repo ?? null,
        detail: p.detail,
        sessions: Array.isArray(p.sessions) ? sorted(p.sessions) : p.sessions,
      })),
  };
  return createHash("sha256").update(JSON.stringify(policy)).digest("hex");
}

export function createApp(loaded: LoadedConfig, options: AppOptions = {}): App {
  const { config, projects } = loaded;
  const now = options.now ?? Date.now;
  const sessions = new SessionRegistry(loaded.stateDir);
  const sinks: ((event: StreamEvent) => void)[] = [];

  const gate = new Gate({
    stateDir: options.stateDir ?? loaded.stateDir,
    delaySeconds: options.delaySeconds ?? config.delay_seconds,
    now,
    ...(options.warm
      ? { warm: { policy: policyHash(config), log: options.chatDeps?.warn ?? ((l: string) => console.log(l)) } }
      : {}),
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
          warn: options.chatDeps?.warn ?? ((line: string) => console.warn(line)),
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
    presence: { idleSeconds: config.idle_seconds, endedSeconds: config.ended_seconds, now },
    ...(options.fromStart ? { fromStart: true } : {}),
    ...(options.pollMs !== undefined ? { pollMs: options.pollMs } : {}),
  });

  const delay = Math.min(600, Math.max(0, Math.trunc(options.delaySeconds ?? config.delay_seconds)));
  const gateDir = options.stateDir ?? loaded.stateDir;
  /** Warm restart: the guild as it was at stop, until the redactor has seen the sessions again. */
  let seed: Snapshot | null = null;
  let handover: NodeJS.Timeout | null = null;
  // Daily raid (rule 38): counts released merges; the renderer gets the count with every snapshot.
  let heraldRef: { say(message: string): void } | null = null;
  const raid =
    config.raid.enabled && (options.chat || options.warm)
      ? new Raid({
          stateDir: gateDir,
          goal: config.raid.goal_merges,
          starts: config.raid.starts,
          label: config.raid.label,
          now,
          onComplete: () => heraldRef?.say("🏰 Daily raid complete!"),
          warn: options.chatDeps?.warn ?? ((l: string) => console.warn(l)),
        })
      : null;
  const raidView = (): { raid: RaidView } | Record<string, never> => (raid ? { raid: raid.view() } : {});
  // Quest board (rule 40) and viewer apprentices (rule 41) ride along with every snapshot.
  const apprentices = new Apprentices({ now, ignoreIds: [] });
  const extras = (): { quests?: Quest[]; apprentices?: Apprentice[] } => {
    const out: { quests?: Quest[]; apprentices?: Apprentice[] } = {};
    const quests: Quest[] = [];
    for (const q of poller?.quests() ?? []) {
      // the title passes the same scanner as every other text from GitHub
      if (scan(q.title, config.blocklist)) {
        raise("scanner-hit");
        continue;
      }
      quests.push(q);
    }
    if (quests.length > 0) out.quests = quests;
    const present = apprentices.list();
    if (present.length > 0) out.apprentices = present;
    return out;
  };
  const snapshot = (): Snapshot => {
    if (seed && gate.paused) seed = null;
    if (seed) return { ...seed, ts: now(), paused: false, delay, ...raidView(), ...extras() };
    return { ...redactor.snapshot(now(), gate.paused), delay, ...raidView(), ...extras() };
  };
  /** Tells every client who stands at the edge of the hall now (places and colours only). */
  const announceApprentices = (): void => deliver({ type: "viewers.present", ts: now(), apprentices: apprentices.list() });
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

  if (raid) sinks.push(raid.handle);
  const chatParts = options.chat ? createChat() : null;
  const herald = chatParts?.herald ?? null;
  heraldRef = herald;
  if (herald) sinks.push(herald.handle);
  const title = chatParts?.title ?? null;
  if (title) sinks.push(title.handle);

  function createChat(): { herald: Herald; title: TitleUpdater | null; listener: { start(): void; stop(): void } | null } | null {
    const chat = config.chat;
    if (!chat.enabled) return null;
    const deps = options.chatDeps ?? {};
    const warn = deps.warn ?? ((line: string) => console.warn(line));
    const io = deps.fs ?? nodeChatFs;
    const envFile = path.resolve(loaded.configDir, expandHome(chat.env_file ?? ".env.chat"));
    const creds = loadCredentials(envFile, io);
    if (!creds.ok) {
      warn(`chat: disabled, ${creds.reason}`);
      return null;
    }
    const client = createTwitchClient({
      credentials: creds.credentials,
      envFile,
      fetch: deps.fetch ?? fetch,
      fs: io,
      warn,
    });
    const coins =
      chat.commands.enabled && chat.coins.enabled
        ? new Coins({
            stateDir: options.stateDir ?? loaded.stateDir,
            windowSeconds: chat.coins.window_seconds,
            stake: chat.coins.stake,
            blocklist: config.blocklist,
            now,
            warn,
          })
        : null;
    apprentices.ignore(creds.credentials.broadcasterId, creds.credentials.chatUserId);
    const herald = new Herald({
      coins,
      ...(raid ? { raid: () => raid.view() } : {}),
      projects: projects.map((p) => ({ id: p.id, label: p.label, repo: p.repo })),
      events: chat.events,
      minGapSeconds: chat.min_gap_seconds,
      blocklist: config.blocklist,
      send: (m) => client.send(m),
      now,
      ...(deps.setTimer ? { setTimer: deps.setTimer } : {}),
      ...(deps.clearTimer ? { clearTimer: deps.clearTimer } : {}),
      warn,
    });
    const title = chat.title.enabled
      ? new TitleUpdater({
          api: client.api,
          projects: projects.map((p) => ({ id: p.id, label: p.label })),
          template: chat.title.template,
          minMinutes: chat.title.min_minutes,
          blocklist: config.blocklist,
          isPaused: () => gate.paused,
          now,
          ...(deps.setTimer ? { setTimer: deps.setTimer } : {}),
          ...(deps.clearTimer ? { clearTimer: deps.clearTimer } : {}),
          warn,
        })
      : null;
    let listener: { start(): void; stop(): void } | null = null;
    const stats = chat.stats.enabled
      ? new Stats({ dir: options.stateDir ?? loaded.stateDir, now, ...(deps.setTimer ? { setTimer: deps.setTimer } : {}), ...(deps.clearTimer ? { clearTimer: deps.clearTimer } : {}), warn })
      : null;
    const statRunners: { start(): void; stop(): void }[] = [];
    if (stats) {
      statRunners.push(
        { start: () => stats.start(), stop: () => stats.stop() },
        createViewerPoller({
          api: client.api,
          stats,
          intervalMs: chat.stats.viewer_poll_minutes * 60_000,
          now,
          ...(deps.setTimer ? { setTimer: deps.setTimer } : {}),
          ...(deps.clearTimer ? { clearTimer: deps.clearTimer } : {}),
          warn,
        }),
      );
    }
    if (chat.commands.enabled) {
      const responder = new Responder({
        allow: chat.commands.allow,
        greet: chat.commands.greet,
        ignoreIds: [creds.credentials.broadcasterId, creds.credentials.chatUserId],
        herald,
        coins,
        // through the gate, like the CI events the bets are about
        tally: (project, green, red) => gate.push({ type: "bet.tally", ts: now(), project, green, red }),
        ...(stats ? { stats } : {}),
        isPaused: () => gate.paused,
        cheer: () => deliver({ type: "viewer.cheered", ts: now() }),
        attack: (id) => {
          const slot = apprentices.slotOf(id);
          deliver({ type: "viewer.attacked", ts: now(), ...(slot !== null ? { slot } : {}) });
        },
        viewerBet: (id, side) => {
          const slot = apprentices.slotOf(id);
          if (slot !== null) deliver({ type: "viewer.bet", ts: now(), slot, side });
        },
        feedback: new FeedbackStore(options.stateDir ?? loaded.stateDir),
        now,
        warn,
      });
      const runners: { start(): void; stop(): void }[] = [];
      const listenerOnly = createListener({
        api: client.api,
        now,
        onMessage: (m) => {
          const user = { id: m.userId, login: m.login };
          stats?.message(m.userId);
          if (apprentices.touch(m.userId, m.color)) announceApprentices();
          responder.onMessage(user, parseCommand(m.text, user));
        },
        ...(deps.createSocket ? { createSocket: deps.createSocket } : {}),
        ...(deps.setTimer ? { setTimer: deps.setTimer } : {}),
        ...(deps.clearTimer ? { clearTimer: deps.clearTimer } : {}),
        warn,
      });
      runners.push(listenerOnly);
      if (chat.commands.greet && chat.commands.greet_lurkers) {
        runners.push(
          createChattersPoller({
            api: client.api,
            onPresent: (ids, first) => {
              stats?.chatters(ids.length);
              responder.onPresent(ids, first);
            },
            now,
            ...(deps.setTimer ? { setTimer: deps.setTimer } : {}),
            ...(deps.clearTimer ? { clearTimer: deps.clearTimer } : {}),
            warn,
          }),
        );
      }
      runners.push(...statRunners);
      listener = {
        start: () => runners.forEach((r) => r.start()),
        stop: () => runners.forEach((r) => r.stop()),
      };
    } else if (statRunners.length > 0) {
      // Without commands there is no listener, but the viewer numbers are still worth keeping.
      listener = {
        start: () => statRunners.forEach((r) => r.start()),
        stop: () => statRunners.forEach((r) => r.stop()),
      };
    }
    return { herald, title, listener };
  }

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

  /** When the daily window turns over, every client gets a fresh snapshot so the bar starts again at 0. */
  let raidTimer: NodeJS.Timeout | null = null;
  let apprenticeTimer: NodeJS.Timeout | null = null;
  function scheduleRaidReset(): void {
    if (!raid) return;
    raidTimer = setTimeout(() => {
      raidTimer = null;
      if (!gate.paused) deliver(snapshot());
      scheduleRaidReset();
    }, Math.min(2 ** 31 - 1, Math.max(1000, raid.next() - now() + 1000)));
    raidTimer.unref();
  }

  const tick = (): void => pushAll(redactor.tick(now()));
  let ticker: NodeJS.Timeout | null = null;

  let markReady: () => void = () => {};
  const ready = new Promise<void>((resolve) => {
    markReady = resolve;
  });

  return {
    ready,
    gate,
    tick,
    snapshot,
    onEvent(sink) {
      sinks.push(sink);
    },
    async start() {
      await gate.start();
      if (options.warm) {
        // The gate is open right after start() only on a warm restart; any other start drops the file.
        const info = loaded.projects.map((p) => ({ id: p.id, label: p.label, ...(p.short === undefined ? {} : { short: p.short }), theme: p.theme, goals: p.goals.map((g) => (g.due === undefined ? { text: g.text } : { text: g.text, due: g.due })) }));
        const aliases = consumeWarmAliases(gateDir, !gate.paused, new Set(info.map((i) => i.id)));
        if (aliases) redactor.restoreAliases(aliases); // before the tailer starts
        seed = consumeWarmSnapshot(gateDir, !gate.paused, info);
        if (seed) {
          // After the gate delay the real sessions have been released: hand over with a fresh snapshot.
          handover = setTimeout(() => {
            handover = null;
            seed = null;
            if (!gate.paused) deliver(snapshot());
          }, delay * 1000 + 2000);
          handover.unref();
        }
      }
      if (options.resumeOnStart) gate.resume();
      markReady();
      // Tracked files first, so file labels work from the first fact on.
      if (poller) await poller.start(fromPoller);
      // Rule 40: a client that connected while the first poll was running has a snapshot without quests.
      // They only ever arrive in snapshots, so tell every client once now (the handover does the same for sessions).
      if (poller && !gate.paused && poller.quests().length > 0) deliver(snapshot());
      await tailer.start((fact) => pushAll(redactor.push(fact)));
      chatParts?.listener?.start();
      title?.start();
      ticker = setInterval(tick, 1000);
      ticker.unref();
      if (raid) scheduleRaidReset();
      apprenticeTimer = setInterval(() => {
        if (apprentices.prune()) announceApprentices();
      }, 15_000);
      apprenticeTimer.unref();
    },
    async stop() {
      if (ticker) clearInterval(ticker);
      ticker = null;
      if (handover) clearTimeout(handover);
      handover = null;
      if (raidTimer) clearTimeout(raidTimer);
      raidTimer = null;
      if (apprenticeTimer) clearInterval(apprenticeTimer);
      apprenticeTimer = null;
      if (options.warm && !gate.paused) {
        try {
          const snap = redactor.snapshot(now(), false);
          if (snap.sessions.length > 0) {
            writeWarmSnapshot(gateDir, { ...snap, delay });
            writeWarmAliases(gateDir, redactor.exportAliases());
          }
        } catch {
          // no seed next time
        }
      }
      chatParts?.listener?.stop();
      herald?.stop();
      title?.stop();
      await tailer.stop();
      poller?.stop();
      await gate.stop();
    },
  };
}
