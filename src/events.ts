/**
 * The public contract: everything the renderer (and therefore the stream) can
 * ever see. Owned by the lead; change it only on purpose.
 *
 * Rules that keep this file safe:
 * - Every object is strict. An unknown key fails validation.
 * - No field carries free text that originated in a session. Strings are either
 *   closed enums, opaque refs minted by us, labels checked against public data
 *   (tracked file names, GitHub titles), or text Kevin wrote in the config.
 * - Events are validated on the way out of the redactor. A failing event is
 *   dropped and pauses the gate.
 */
import { z } from "zod";

/** Epoch milliseconds of the underlying fact. */
export const Ts = z.number().int().nonnegative();

/** Project id from the config, e.g. "poe2". */
export const ProjectId = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/);

/** Opaque per-run session alias. Never the real session UUID. */
export const SessionRef = z.string().regex(/^s[0-9]{1,5}$/);

/** "lead" for the main loop, otherwise "<family>-<n>", e.g. "sonnet-3". */
export const AgentRef = z.string().regex(/^(lead|(fable|opus|sonnet|haiku|agent)-[0-9]{1,4})$/);

/** Opaque per-run id that pairs tool.started with tool.finished. */
export const CallRef = z.string().regex(/^c[0-9]{1,9}$/);

export const ModelFamily = z.enum(["fable", "opus", "sonnet", "haiku", "other"]);
export type ModelFamily = z.infer<typeof ModelFamily>;

export const AgentKind = z.enum(["lead", "general", "explore", "plan", "fetch", "fork", "custom"]);
export type AgentKind = z.infer<typeof AgentKind>;

/**
 * What a figure is doing. Bash is split by a fixed command classifier so that
 * figures do not all stand at one station.
 */
export const ToolKind = z.enum([
  "read",
  "search",
  "write",
  "run",
  "test",
  "build",
  "git",
  "container",
  "web",
  "delegate",
  "message",
  "other",
]);
export type ToolKind = z.infer<typeof ToolKind>;

/** Repo-relative path of a file that is tracked in the public repository. */
export const FileLabel = z
  .string()
  .max(120)
  .regex(/^[A-Za-z0-9._@+-]+(\/[A-Za-z0-9._@+-]+)*$/);

/** Branch name as reported by the GitHub API of a public repository. */
export const BranchLabel = z
  .string()
  .max(80)
  .regex(/^[A-Za-z0-9._/-]+$/);

/** PR title as reported by the GitHub API of a public repository. */
export const TitleLabel = z.string().min(1).max(140);

export const PauseReason = z.enum([
  "startup",
  "manual",
  /** End of the day (`ccstream closing`, rule 32): doors close, chronicle card and chat line. */
  "closing",
  "panic",
  "unknown-entry-type",
  "unknown-version",
  "parse-error",
  "scanner-hit",
  "invalid-event",
]);
export type PauseReason = z.infer<typeof PauseReason>;

const inSession = { ts: Ts, project: ProjectId, session: SessionRef };
const byAgent = { ...inSession, agent: AgentRef };

export const SessionStarted = z.strictObject({ type: z.literal("session.started"), ...inSession });
export const SessionIdle = z.strictObject({ type: z.literal("session.idle"), ...inSession });
/**
 * Rule 28: the session hit its usage limit (an assistant entry with
 * `error: "rate_limit"`). No time, no text: the reset time is not known
 * reliably. The next normal event of the session ends the state.
 */
export const SessionExhausted = z.strictObject({ type: z.literal("session.exhausted"), ...inSession });
export const SessionActive = z.strictObject({ type: z.literal("session.active"), ...inSession });
export const SessionEnded = z.strictObject({ type: z.literal("session.ended"), ...inSession });

/** A human gave a new order. Batched and without text. */
export const OrderReceived = z.strictObject({ type: z.literal("order.received"), ...inSession });

export const AgentSpawned = z.strictObject({
  type: z.literal("agent.spawned"),
  ...byAgent,
  model: ModelFamily,
  kind: AgentKind,
  depth: z.number().int().min(0).max(9),
  parent: AgentRef.optional(),
});

export const AgentFinished = z.strictObject({
  type: z.literal("agent.finished"),
  ...byAgent,
  /** null when the transcript does not say. */
  ok: z.boolean().nullable(),
});

export const ToolStarted = z.strictObject({
  type: z.literal("tool.started"),
  ...byAgent,
  call: CallRef,
  tool: ToolKind,
  /** Only at detail level "labels", only for tracked files. */
  file: FileLabel.optional(),
});

export const ToolFinished = z.strictObject({
  type: z.literal("tool.finished"),
  ...byAgent,
  call: CallRef,
  ok: z.boolean().nullable(),
});

export const Thinking = z.strictObject({
  type: z.literal("thinking"),
  ...byAgent,
  ms: z.number().int().nonnegative().max(3_600_000).optional(),
});

export const MessageSent = z.strictObject({
  type: z.literal("message.sent"),
  ...inSession,
  from: AgentRef,
  /** null when the recipient cannot be mapped to a known agent. */
  to: AgentRef.nullable(),
});

export const ContextCompacted = z.strictObject({ type: z.literal("context.compacted"), ...inSession });

const fromGithub = { ts: Ts, project: ProjectId };

export const CommitPushed = z.strictObject({
  type: z.literal("commit.pushed"),
  ...fromGithub,
  count: z.number().int().min(1).max(999),
  branch: BranchLabel.optional(),
  /** Rule 42: the first commit of a night (23:00 to 05:00 local time of the host), at most once per night. Absent otherwise. */
  night: z.literal(true).optional(),
});

export const PrOpened = z.strictObject({
  type: z.literal("pr.opened"),
  ...fromGithub,
  number: z.number().int().positive(),
  title: TitleLabel.optional(),
});

export const PrMerged = z.strictObject({
  type: z.literal("pr.merged"),
  ...fromGithub,
  number: z.number().int().positive(),
  title: TitleLabel.optional(),
  additions: z.number().int().nonnegative().optional(),
  deletions: z.number().int().nonnegative().optional(),
  files: z.number().int().nonnegative().optional(),
});

/** A PR was closed without a merge (rule 40): its quest leaves the board quietly. Never on the first poll. */
export const PrClosed = z.strictObject({ type: z.literal("pr.closed"), ts: Ts, project: ProjectId, number: z.number().int().positive() });

/**
 * A workflow run of the project began (rule 37, the ritual). Only for runs first
 * seen after the baseline, never on the first poll. `total` is the job count when known.
 */
export const CiStarted = z.strictObject({
  type: z.literal("ci.started"),
  ...fromGithub,
  /** The GitHub run id: pairs started, progress, finished and cancelled of one workflow run. Optional; without it the stage pairs by project. */
  run: z.number().int().positive().optional(),
  total: z.number().int().min(1).max(50).optional(),
  branch: BranchLabel.optional(),
  pr: z.number().int().positive().optional(),
});

/** A run that began (`ci.started`) ended cancelled or skipped: the ritual fades quietly. No boss, no cheer. */
export const CiCancelled = z.strictObject({ type: z.literal("ci.cancelled"), ...fromGithub, run: z.number().int().positive().optional() });

/** `done` of `total` jobs of a running workflow have finished. Sent only when `done` changes. */
export const CiProgress = z.strictObject({
  type: z.literal("ci.progress"),
  ...fromGithub,
  run: z.number().int().positive().optional(),
  done: z.number().int().min(0).max(50),
  total: z.number().int().min(1).max(50),
});

/** How many viewers bet on each side of the project's next CI run. Counts only, never names. */
export const BetTally = z.strictObject({
  type: z.literal("bet.tally"),
  ...fromGithub,
  green: z.number().int().min(0).max(100000),
  red: z.number().int().min(0).max(100000),
});

export const CiFinished = z.strictObject({
  type: z.literal("ci.finished"),
  ...fromGithub,
  run: z.number().int().positive().optional(),
  ok: z.boolean(),
  branch: BranchLabel.optional(),
  pr: z.number().int().positive().optional(),
});

/**
 * A viewer asked the guild to cheer (chat command). Carries no name and no
 * text: nothing a viewer types may reach the screen.
 */
export const ViewerCheered = z.strictObject({ type: z.literal("viewer.cheered"), ts: Ts });

/**
 * A viewer attacked (chat command `!attack`, rule 33): hits the boss, or the
 * training dummy when there is none. Like `viewer.cheered`, no name, no text.
 */
export const ViewerAttacked = z.strictObject({
  type: z.literal("viewer.attacked"),
  ts: Ts,
  /** Rule 41: the apprentice that struck (a place, never a name). Absent when the viewer has none. */
  slot: z.number().int().min(0).max(7).optional(),
});

/** Rule 41: a viewer apprentice's place (0..7) and the colour it wears (Twitch colour or a rolled one). */
export const Apprentice = z.strictObject({ slot: z.number().int().min(0).max(7), color: z.string().regex(/^#[0-9a-f]{6}$/) });
export type Apprentice = z.infer<typeof Apprentice>;

/**
 * Rule 41: who is standing at the edge of the hall: everybody who wrote in chat during the last
 * 10 minutes, at most 8. Places and colours only: no names, no text, no ids, no hashes.
 */
export const ViewersPresent = z.strictObject({ type: z.literal("viewers.present"), ts: Ts, apprentices: z.array(Apprentice).max(8) });

/** Rule 41: an apprentice put a bet in (`!bet`): a coin flies to the scale. Place and side only. */
export const ViewerBet = z.strictObject({ type: z.literal("viewer.bet"), ts: Ts, slot: z.number().int().min(0).max(7), side: z.enum(["green", "red"]) });

/** Rule 40: a commit count changed for an open PR of a public project. */
export const QuestCommits = z.strictObject({ type: z.literal("quest.commits"), ts: Ts, project: ProjectId, number: z.number().int().positive(), commits: z.number().int().min(0).max(999) });

/** Rule 40: one open PR on the quest board. The title comes from the GitHub API of a public repository, cut to 28 characters. */
export const Quest = z.strictObject({
  project: ProjectId,
  number: z.number().int().positive(),
  title: z.string().min(1).max(28),
  commits: z.number().int().min(0).max(999),
  ci: z.enum(["green", "red", "running", "none"]),
});
export type Quest = z.infer<typeof Quest>;

export const GatePaused = z.strictObject({ type: z.literal("gate.paused"), ts: Ts, reason: PauseReason });
export const GateResumed = z.strictObject({ type: z.literal("gate.resumed"), ts: Ts });

/** Text in here comes from the config file, written by Kevin. */
export const ProjectInfo = z.strictObject({
  id: ProjectId,
  label: z.string().min(1).max(40),
  /** Short name for tight places such as the roster strip (rule 30); falls back to `label`. */
  short: z.string().min(1).max(12).optional(),
  theme: z.string().regex(/^[a-z][a-z0-9-]{0,23}$/),
  goals: z
    .array(z.strictObject({ text: z.string().min(1).max(80), due: z.iso.date().optional() }))
    .max(5),
});
export type ProjectInfo = z.infer<typeof ProjectInfo>;

export const AgentState = z.strictObject({
  agent: AgentRef,
  model: ModelFamily,
  kind: AgentKind,
  depth: z.number().int().min(0).max(9),
  parent: AgentRef.optional(),
  /** The tool the agent is using right now, if any. */
  tool: ToolKind.optional(),
});
export type AgentState = z.infer<typeof AgentState>;

export const SessionState = z.strictObject({
  session: SessionRef,
  project: ProjectId,
  state: z.enum(["active", "idle"]),
  agents: z.array(AgentState).max(500),
});
export type SessionState = z.infer<typeof SessionState>;

/** Full picture for a renderer that just connected or after a resume. */
export const Snapshot = z.strictObject({
  type: z.literal("snapshot"),
  ts: Ts,
  paused: z.boolean(),
  projects: z.array(ProjectInfo).max(20),
  sessions: z.array(SessionState).max(50),
  /** Seconds the gate holds every event back. Absent when unknown. */
  delay: z.number().int().min(0).max(600).optional(),
  /** Daily raid (rule 38): merges counted since the window began, the goal and the label from the config. Absent when off. */
  /** Rule 40: up to 4 open PRs of public projects. Absent when there are none or the poller is off. */
  quests: z.array(Quest).max(4).optional(),
  /** Rule 41: the viewer apprentices standing at the edge of the hall right now. Absent when none. */
  apprentices: z.array(Apprentice).max(8).optional(),
  raid: z.strictObject({ done: z.number().int().min(0).max(9999), goal: z.number().int().min(1).max(99), label: z.string().min(1).max(24) }).optional(),
});
export type Snapshot = z.infer<typeof Snapshot>;

export const StreamEvent = z.discriminatedUnion("type", [
  SessionExhausted,
  Snapshot,
  SessionStarted,
  SessionIdle,
  SessionActive,
  SessionEnded,
  OrderReceived,
  AgentSpawned,
  AgentFinished,
  ToolStarted,
  ToolFinished,
  Thinking,
  MessageSent,
  ContextCompacted,
  CommitPushed,
  PrOpened,
  PrMerged,
  PrClosed,
  CiStarted,
  CiProgress,
  CiCancelled,
  BetTally,
  CiFinished,
  GatePaused,
  GateResumed,
  ViewerCheered,
  ViewerAttacked,
  ViewersPresent,
  ViewerBet,
  QuestCommits,
]);
export type StreamEvent = z.infer<typeof StreamEvent>;
export type StreamEventType = StreamEvent["type"];
