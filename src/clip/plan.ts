/**
 * Short clips (S5): plans a vertical clip from the event history. Pure: text in, plan out.
 *
 * The history (`state/history/YYYY-MM-DD.ndjson`) holds exactly what the renderer got, in the order
 * it got it, but no screen time. Session and GitHub events went through the gate (screen time is
 * their `ts` plus the delay), snapshots and viewer events were sent at once (screen time is `ts`).
 * `readHistory` estimates the screen time that way and keeps it monotonic in file order, so the
 * replay plays the events in the order and at roughly the pace the stream showed them.
 *
 * A plan replays from the last snapshot before the clip (the pre-roll, computed but not painted)
 * and then plays one or more segments; a long ritual is shortened by a fast segment between its
 * start and its end. Only projects of the current config are kept (the stream's own rule), and only
 * a project with a public repo can be the subject of a clip. No text from any event is added:
 * hooks and outcomes are fixed lines, the label comes from the config.
 */
import type { StreamEvent } from "../events.ts";
import { parseHistoryLine } from "../history/history.ts";

export type ClipKind = "ritual" | "demon" | "raid" | "moment";

/** One history line with its estimated screen time (epoch ms, never decreasing). */
export interface HistoryLine {
  event: StreamEvent;
  at: number;
}

/** Events that were sent at once, not held back by the gate. */
const DIRECT = new Set<string>(["snapshot", "viewer.cheered", "viewer.attacked", "viewer.bet", "viewers.present", "gate.paused", "gate.resumed"]);
const DEFAULT_DELAY_MS = 30_000;
/** Rule 37 (web/src/view.ts WIN_SECONDS, LOSE_SECONDS, CANCEL_SECONDS): how long a result plays on the circle. */
const WIN_MS = 2400;
const LOSE_MS = 1500;
const CANCEL_MS = 1200;

export function readHistory(text: string): HistoryLine[] {
  const out: HistoryLine[] = [];
  let delay = DEFAULT_DELAY_MS;
  let last = 0;
  for (const raw of text.split("\n")) {
    if (raw.trim() === "") continue;
    const line = parseHistoryLine(raw);
    if (!line) continue;
    const { event } = line;
    if (event.type === "snapshot" && event.delay !== undefined) delay = event.delay * 1000;
    // Lines since PR #31 carry the screen time; older ones get the estimate.
    const screen = line.shown ?? event.ts + (DIRECT.has(event.type) ? 0 : delay);
    last = Math.max(last, screen);
    out.push({ event, at: last });
  }
  return out;
}

export interface Candidate {
  kind: Exclude<ClipKind, "moment">;
  /** Screen time of the outcome (the `ci.finished`, or the merge that completed the raid). */
  at: number;
  project?: string;
  /** Ritual and demon: screen time of the `ci.started` of that run. */
  start?: number;
  /** Ritual: green or red. */
  ok?: boolean;
}

/**
 * Rituals with an outcome on screen (rule 37: the run is the newest one when it ends), demons slain
 * by a green run (rule 33) and the completion of the daily raid (rule 38), in screen order.
 */
export function findCandidates(lines: readonly HistoryLine[]): Candidate[] {
  const out: Candidate[] = [];
  // As the stage (rule 37): runs by `project#run` (by project in lines without a run id), the first
  // started one is the circle, and while a result plays no other result is shown.
  const runs = new Map<string, { at: number; branch: string | undefined }>();
  const keyOf = (project: string, run: number | undefined): string => (run === undefined ? project : `${project}#${run}`);
  let playingUntil = -Infinity;
  const demons = new Set<string>();
  let raid: { done: number; goal: number } | null = null;
  for (const { event: e, at } of lines) {
    switch (e.type) {
      case "snapshot":
        raid = e.raid ? { done: e.raid.done, goal: e.raid.goal } : null;
        break;
      case "ci.started": {
        const key = keyOf(e.project, e.run);
        runs.delete(key);
        runs.set(key, { at, branch: e.branch });
        break;
      }
      case "ci.cancelled": {
        const key = keyOf(e.project, e.run);
        if (runs.has(key) && [...runs.keys()][0] === key && at >= playingUntil) playingUntil = at + CANCEL_MS;
        runs.delete(key);
        break;
      }
      case "ci.finished": {
        const key = keyOf(e.project, e.run);
        const run = runs.get(key);
        // Without a run id the stage pairs by project: a result of another branch would end the circle with the wrong count.
        const same = run !== undefined && (e.run !== undefined || run.branch === undefined || e.branch === undefined || run.branch === e.branch);
        const shown = same && [...runs.keys()][0] === key && at >= playingUntil;
        runs.delete(key);
        const slain = e.ok && demons.has(e.project);
        if (e.ok) demons.delete(e.project);
        else demons.add(e.project);
        if (shown) {
          playingUntil = at + (e.ok ? WIN_MS : LOSE_MS);
          out.push({ kind: slain ? "demon" : "ritual", at, project: e.project, start: run.at, ok: e.ok });
        }
        break;
      }
      case "pr.merged":
        if (raid) {
          raid.done++;
          if (raid.done === raid.goal) out.push({ kind: "raid", at, project: e.project });
        }
        break;
    }
  }
  return out;
}

export interface Segment {
  /** Screen time span, epoch ms. */
  from: number;
  to: number;
  /** Simulated seconds per clip second. */
  speed: number;
}

export interface ClipPlan {
  kind: ClipKind;
  /** Subject project, when there is one. */
  project?: string;
  /** Project label from the config (via the snapshot). */
  label?: string;
  /** Outcome of a ritual or demon clip; raid clips are always a success. */
  ok?: boolean;
  /** Screen time of the outcome, epoch ms. */
  outcome?: number;
  /** The pre-roll starts here (the snapshot before the clip, or the first event). */
  from: number;
  segments: Segment[];
  /** Events from `from` to the end of the last segment, with screen time. Snapshots after the first are dropped. */
  events: { at: number; event: StreamEvent }[];
  /** Length of the clip in seconds. */
  seconds: number;
}

export interface PlanOptions {
  at: number;
  /** Seconds before and after `at`. Defaults depend on the kind of clip. */
  before?: number;
  after?: number;
  /** Project ids of the current config. Events of other projects are dropped. */
  allowed: ReadonlySet<string>;
  /** Projects with a public repo: only these can be the subject of a clip. */
  publicRepos: ReadonlySet<string>;
}

/** How close `--at` must be to a candidate to pick it. */
const SNAP_MS = 15_000;
/** Ritual: how much of its start is shown, and how long the fast part may last. */
const PROLOGUE_BEFORE_MS = 3_000;
const PROLOGUE_AFTER_MS = 7_000;
const FAST_SECONDS = 6;
const DEFAULTS: Record<ClipKind, { before: number; after: number }> = {
  ritual: { before: 12, after: 12 },
  demon: { before: 12, after: 12 },
  raid: { before: 15, after: 10 },
  moment: { before: 20, after: 40 },
};
export const MAX_SECONDS = 90;

type Projected = StreamEvent & { project?: string };

/** Keeps events of allowed projects only; snapshots lose the rest of their projects, sessions and quests. */
export function allowEvent(e: StreamEvent, allowed: ReadonlySet<string>): StreamEvent | null {
  if (e.type === "snapshot") {
    return {
      ...e,
      projects: e.projects.filter((p) => allowed.has(p.id)),
      sessions: e.sessions.filter((s) => allowed.has(s.project)),
      ...(e.quests ? { quests: e.quests.filter((q) => allowed.has(q.project)) } : {}),
    };
  }
  const project = (e as Projected).project;
  if (project !== undefined && !allowed.has(project)) return null;
  return e;
}

/**
 * History from before run ids (PR #31): the stage pairs those CI events by project, so the jobs of
 * another workflow of the project would move the runes of the circle (0/2 jumps to 6/8). The job
 * count tells the workflows apart: a progress without a run id counts only when its `total` is the
 * total of the run on the circle (from `ci.started`, else from its first progress). Events with a
 * run id always pass; the stage pairs them itself.
 */
export class LegacyRuns {
  readonly #totals = new Map<string, number | null>();

  keep(e: StreamEvent): boolean {
    switch (e.type) {
      case "ci.started":
        if (e.run === undefined) this.#totals.set(e.project, e.total ?? null);
        return true;
      case "ci.finished":
      case "ci.cancelled":
        if (e.run === undefined) this.#totals.delete(e.project);
        return true;
      case "ci.progress": {
        if (e.run !== undefined || !this.#totals.has(e.project)) return true;
        const total = this.#totals.get(e.project);
        if (total === null || total === undefined) {
          this.#totals.set(e.project, e.total);
          return true;
        }
        return e.total === total;
      }
      default:
        return true;
    }
  }
}

export function planClip(lines: readonly HistoryLine[], o: PlanOptions): ClipPlan {
  if (lines.length === 0) throw new Error("the history is empty");
  const near = findCandidates(lines)
    .filter((c) => Math.abs(c.at - o.at) <= SNAP_MS && (c.project === undefined || o.publicRepos.has(c.project)))
    .sort((a, b) => Math.abs(a.at - o.at) - Math.abs(b.at - o.at))[0];
  const kind: ClipKind = near?.kind ?? "moment";
  const before = (o.before ?? DEFAULTS[kind].before) * 1000;
  const after = (o.after ?? DEFAULTS[kind].after) * 1000;
  const at = near?.at ?? o.at;

  const segments: Segment[] = [];
  const start = near?.start;
  if (start !== undefined && start < at - before) {
    const prologueEnd = Math.min(start + PROLOGUE_AFTER_MS, at - before);
    segments.push({ from: start - PROLOGUE_BEFORE_MS, to: prologueEnd, speed: 1 });
    const gap = at - before - prologueEnd;
    if (gap > 0) {
      const speed = Math.max(2, Math.ceil(gap / 1000 / FAST_SECONDS));
      segments.push({ from: prologueEnd, to: at - before, speed });
    }
    segments.push({ from: at - before, to: at + after, speed: 1 });
  } else {
    segments.push({ from: Math.min(at - before, start === undefined ? Infinity : start - PROLOGUE_BEFORE_MS), to: at + after, speed: 1 });
  }
  const seconds = segments.reduce((s, g) => s + (g.to - g.from) / 1000 / g.speed, 0);
  if (seconds > MAX_SECONDS) throw new Error(`the clip would last ${Math.round(seconds)} s, at most ${MAX_SECONDS} s`);
  const clipStart = segments[0]!.from;
  const clipEnd = segments.at(-1)!.to;

  // Pre-roll from the last snapshot at or before the clip start.
  let first = 0;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i]!.at > clipStart) break;
    if (lines[i]!.event.type === "snapshot") first = i;
  }
  const events: ClipPlan["events"] = [];
  let label: string | undefined;
  const legacy = new LegacyRuns();
  for (let i = first; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.at > clipEnd) break;
    // A snapshot in the clip (a reload of the page, a restart) would make the hall jump: the replay keeps its own count.
    if (line.event.type === "snapshot" && i !== first && line.at > clipStart) continue;
    const e = allowEvent(line.event, o.allowed);
    if (!e || !legacy.keep(e)) continue;
    if (e.type === "snapshot" && near?.project) label = e.projects.find((p) => p.id === near.project)?.label ?? label;
    events.push({ at: line.at, event: e });
  }
  return {
    kind,
    ...(near?.project !== undefined ? { project: near.project } : {}),
    ...(label !== undefined ? { label } : {}),
    ...(near?.ok !== undefined ? { ok: near.ok } : {}),
    ...(near ? { outcome: near.at } : {}),
    from: Math.min(lines[first]!.at, clipStart),
    segments,
    events,
    seconds,
  };
}

/** One line per candidate for `ccstream clip --list`. */
export function formatCandidates(day: string, list: readonly Candidate[], labels: ReadonlyMap<string, string>): string {
  if (list.length === 0) return `${day}: no clip candidates`;
  const iso = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
  const what = (c: Candidate): string => {
    const name = c.project ? (labels.get(c.project) ?? c.project) : "";
    if (c.kind === "raid") return `daily raid complete (${name})`;
    if (c.kind === "demon") return `demon slain (${name})`;
    const mins = c.start !== undefined ? ` after ${Math.round((c.at - c.start) / 1000)} s` : "";
    return `ritual ${c.ok ? "green" : "red"}${mins} (${name})`;
  };
  return [`${day}: ${list.length} candidates (time = on screen)`, ...list.map((c) => `${iso(c.at)}  ${what(c)}`)].join("\n");
}
