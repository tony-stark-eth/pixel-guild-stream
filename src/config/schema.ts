/**
 * Shape of `stream.config.yaml`. Default deny: only what is listed here is ever
 * opened. See docs/konzept.md section 5.1.
 */
import { z } from "zod";
import { ProjectId } from "../events.ts";

export const DetailLevel = z.enum(["abstract", "labels"]);
export type DetailLevel = z.infer<typeof DetailLevel>;

/**
 * - "tagged": a session appears only after `ccstream show <id>` (the default).
 * - "all": every session of the project appears.
 * - list: exactly these session ids.
 */
export const SessionPolicy = z.union([z.literal("tagged"), z.literal("all"), z.array(z.uuid()).max(100)]);
export type SessionPolicy = z.infer<typeof SessionPolicy>;

export const ProjectConfig = z.strictObject({
  id: ProjectId,
  /** Absolute or `~`-relative path of the project directory. */
  path: z.string().min(1),
  /** `owner/name` of the public GitHub repository. Omit to disable GitHub events and file labels. */
  repo: z
    .string()
    .regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/)
    .optional(),
  label: z.string().min(1).max(40),
  /** Short name for the roster strip, at most 12 characters. Defaults to `label`. */
  short: z.string().min(1).max(12).optional(),
  theme: z.string().regex(/^[a-z][a-z0-9-]{0,23}$/),
  detail: DetailLevel.default("abstract"),
  sessions: SessionPolicy.default("tagged"),
  goals: z
    .array(z.strictObject({ text: z.string().min(1).max(80), due: z.iso.date().optional() }))
    .max(5)
    .default([]),
});
export type ProjectConfig = z.infer<typeof ProjectConfig>;

export const ChatEventName = z.enum(["pr.opened", "pr.merged", "ci.finished", "session.exhausted"]);
export type ChatEventName = z.infer<typeof ChatEventName>;

export const ChatCommandName = z.enum(["help", "about", "project", "pr", "commit", "cheer", "attack", "feedback", "bet", "coins", "top"]);
const ALL_COMMANDS = ["help", "about", "project", "pr", "commit", "cheer", "attack", "feedback", "bet", "coins", "top"] as const;

export const DEFAULT_TITLE_TEMPLATE = "AI agents build software, live as a pixel guild | Now: {project} | Claude Code";

/** Stream title that follows the most active project. Needs the token scope `channel:manage:broadcast`. */
export const TitleConfig = z.strictObject({
  enabled: z.boolean().default(false),
  /** `{project}` becomes the project label. At most 140 characters after that. */
  template: z.string().min(1).max(200).default(DEFAULT_TITLE_TEMPLATE),
  /** Minutes between two title changes. */
  min_minutes: z.number().int().min(5).max(240).default(15),
});
export type TitleConfig = z.infer<typeof TitleConfig>;
const TITLE_DEFAULT: TitleConfig = {
  enabled: false,
  template: DEFAULT_TITLE_TEMPLATE,
  min_minutes: 15,
};

/** Anonymous hourly statistic in `state/stats.ndjson`: numbers only, no names, ids or text. */
export const StatsConfig = z.strictObject({
  enabled: z.boolean().default(true),
  /** Minutes between two viewer-count readings. */
  viewer_poll_minutes: z.number().int().min(1).max(60).default(5),
});
export type StatsConfig = z.infer<typeof StatsConfig>;
const STATS_DEFAULT: StatsConfig = { enabled: true, viewer_poll_minutes: 5 };

/** Twitch chat herald. Secrets live in `env_file`, never in this file. */
export const ChatConfig = z.strictObject({
  enabled: z.boolean().default(false),
  events: z.array(ChatEventName).min(1).default(["pr.opened", "pr.merged", "ci.finished", "session.exhausted"]),
  /** Minimum seconds between two chat messages. */
  min_gap_seconds: z.number().int().min(10).max(600).default(30),
  /** KEY=VALUE file with the Twitch credentials. Relative paths are relative to the config file. */
  env_file: z.string().min(1).optional(),
  /** Read chat and answer fixed commands. Needs the token scope `user:read:chat`. */
  commands: z
    .strictObject({
      enabled: z.boolean().default(false),
      /** Greet each new chatter once per run with a fixed text. */
      greet: z.boolean().default(true),
      /** Also greet silent viewers found by the chatter list (scope moderator:read:chatters). Needs `greet`. */
      greet_lurkers: z.boolean().default(true),
      allow: z.array(ChatCommandName).min(1).default([...ALL_COMMANDS]),
    })
    .default({ enabled: false, greet: true, greet_lurkers: true, allow: [...ALL_COMMANDS] }),
  /** Guild coins: bets on the next CI run. Needs `commands.enabled` and projects with a `repo`. */
  coins: z
    .strictObject({
      enabled: z.boolean().default(true),
      window_seconds: z.number().int().min(30).max(600).default(120),
      stake: z.number().int().min(1).max(100).default(10),
    })
    .default({ enabled: true, window_seconds: 120, stake: 10 }),
  /** Stream title by most active project. Needs `enabled` here as well (same credentials). */
  title: TitleConfig.default(TITLE_DEFAULT),
  stats: StatsConfig.default(STATS_DEFAULT),
});
export type ChatConfig = z.infer<typeof ChatConfig>;

/** Daily raid (rule 38): merged PRs per day, counted since `starts` (local time). */
export const RaidConfig = z.strictObject({
  enabled: z.boolean().default(false),
  goal_merges: z.number().int().min(1).max(99).default(5),
  /** Local time of day when the count starts again, `HH:MM`. */
  starts: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/).default("08:00"),
  /** The name on the HUD bar: "<label> 2/5 merges". Written by Kevin, shown as is. */
  label: z.string().min(1).max(24).default("Daily raid"),
});
export type RaidConfig = z.infer<typeof RaidConfig>;
const RAID_DEFAULT: RaidConfig = { enabled: false, goal_merges: 5, starts: "08:00", label: "Daily raid" };

/** Event history behind the gate: `<state_dir>/history/YYYY-MM-DD.ndjson`. */
export const HistoryConfig = z.strictObject({
  enabled: z.boolean().default(true),
  /** Day files older than this many days are deleted. */
  keep_days: z.number().int().min(1).max(365).default(7),
});
export type HistoryConfig = z.infer<typeof HistoryConfig>;
const HISTORY_DEFAULT: HistoryConfig = { enabled: true, keep_days: 7 };

export const StreamConfig = z.strictObject({
  projects: z.array(ProjectConfig).min(1).max(20),
  /** Path prefixes (after realpath) that are never streamed. Beats `projects`. */
  never: z.array(z.string().min(1)).default([]),
  /** Exactly these directories, but not their children. */
  never_exact: z.array(z.string().min(1)).default([]),
  /** Where Claude Code keeps transcripts. */
  transcripts_dir: z.string().default("~/.claude/projects"),
  /** Directory for gate state and the shown-sessions list. Survives restarts. */
  state_dir: z.string().default("./state"),
  /** Seconds an event waits before it is released. */
  delay_seconds: z.number().int().min(0).max(600).default(30),
  /** Seconds without activity until a session counts as idle. */
  idle_seconds: z.number().int().min(10).max(3600).default(120),
  /** Seconds without activity until a session counts as ended. */
  ended_seconds: z.number().int().min(60).max(86400).default(1800),
  /** Seconds without activity until an agent counts as finished. */
  agent_quiet_seconds: z.number().int().min(60).max(86400).default(600),
  /** WebSocket endpoint for the renderer. Loopback only. */
  listen: z
    .strictObject({
      host: z.enum(["127.0.0.1", "0.0.0.0"]).default("127.0.0.1"),
      port: z.number().int().min(1024).max(65535).default(4780),
    })
    .default({ host: "127.0.0.1", port: 4780 }),
  /** Claude Code versions whose transcript format we accept, as `major.minor`. */
  known_versions: z.array(z.string().regex(/^[0-9]+\.[0-9]+$/)).default([]),
  /** Extra strings that must never appear in an event (names, street, ...). */
  blocklist: z.array(z.string().min(3)).default([]),
  github: z
    .strictObject({
      poll_seconds: z.number().int().min(30).max(3600).default(60),
    })
    .default({ poll_seconds: 60 }),
  history: HistoryConfig.default(HISTORY_DEFAULT),
  raid: RaidConfig.default(RAID_DEFAULT),
  chat: ChatConfig.default({
    enabled: false,
    events: ["pr.opened", "pr.merged", "ci.finished", "session.exhausted"],
    min_gap_seconds: 30,
    commands: { enabled: false, greet: true, greet_lurkers: true, allow: [...ALL_COMMANDS] },
    coins: { enabled: true, window_seconds: 120, stake: 10 },
    title: TITLE_DEFAULT,
    stats: STATS_DEFAULT,
  }),
});
export type StreamConfig = z.infer<typeof StreamConfig>;
