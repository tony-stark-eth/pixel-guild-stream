/**
 * The director (rule 24): one stage per project, one of them on screen. All
 * stages see every event and run all the time, so a hall that comes on screen
 * is already up to date. Pure logic, no DOM; time only from `step(dt)`.
 */
import type { StreamEvent } from "../../../src/events.ts";
import { EFFECT_SECONDS } from "../view.ts";
import type { FrameView, LinkStatus } from "../view.ts";
import type { CreateDirector, Director, DirectorOptions, Stage, StageMemory } from "./api.ts";
import { createStage } from "./index.ts";
import { strings } from "./strings.ts";

const HALF_LIFE = 45;
const MIN_DWELL = 60;
const EMPTY_DWELL = 20;
const TOUR_DWELL = 300;
const CURTAIN_SECONDS = 0.5;
const SWITCH_MIN = 3;

const WEIGHT: Partial<Record<StreamEvent["type"], number>> = {
  "tool.started": 1,
  thinking: 0.3,
  "agent.spawned": 2,
  "commit.pushed": 2,
  "order.received": 3,
  "ci.started": 5, // rule 37: the hall with a ritual is worth watching
  "ci.finished": 3,
  "pr.opened": 4,
  "pr.merged": 8,
};

/** FNV-1a, so every hall gets its own seed without any randomness. */
function seedFor(seed: number, project: string): number {
  let h = 0x811c9dc5 ^ (seed >>> 0);
  for (let i = 0; i < project.length; i++) h = Math.imul(h ^ project.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

function memoryShape(m: unknown): m is StageMemory {
  return !!m && typeof m === "object" && (m as StageMemory).version === 1 && typeof (m as StageMemory).project === "string";
}

type Phase = "open" | "closing" | "opening";

/** Rule 26: one hall for every project, one stage, no curtain. */
function createSharedDirector(options: DirectorOptions): Director {
  const memory = (options.memories ?? []).find((m) => memoryShape(m) && m.project === "*");
  const stage = createStage({
    shared: true,
    ...(options.seed !== undefined ? { seed: options.seed } : {}),
    ...(options.pace !== undefined ? { pace: options.pace } : {}),
    ...(memory ? { memory } : {}),
    ...(options.explain === false ? { explain: false } : {}),
  });
  return {
    apply: (e) => stage.apply(e),
    setLink: (status) => stage.setLink(status),
    step: (dt) => stage.step(dt),
    view: () => stage.view(),
    current: () => (stage.memory() ? "*" : null),
    memories: () => {
      const m = stage.memory();
      return m ? [m] : [];
    },
  };
}

const createDirectorInner: CreateDirector = (options: DirectorOptions = {}): Director => {
  if (options.project === undefined && (options.mode ?? "shared") === "shared") return createSharedDirector(options);
  const pace = options.pace !== undefined && options.pace > 0 ? options.pace : 1;
  const seed = options.seed ?? 1;
  const pinned = options.project ?? null;

  const stages = new Map<string, Stage>();
  const activity = new Map<string, number>();
  /** Tie-break order: the snapshot's order first, then first appearance. */
  let order: string[] = [];
  /** Memories no stage has taken yet. */
  const spare = new Map<string, StageMemory>();
  for (const m of options.memories ?? []) if (memoryShape(m)) spare.set(m.project, m);

  /** Shown while no project is known; it only learns about links and gates. */
  const explainOpt = options.explain === false ? { explain: false } : {};
  const blank = createStage({ seed, pace, ...explainOpt });
  let link: LinkStatus = "live";
  let lastGate: StreamEvent | null = null;

  let current: string | null = null;
  /** The current hall was only a guess (a first event without weight). */
  let provisional = false;
  let dwell = 0;
  let phase: Phase = "open";
  let phaseT = 0;
  let target: string | null = null;

  function stageFor(project: string): Stage {
    let st = stages.get(project);
    if (!st) {
      const memory = spare.get(project);
      spare.delete(project);
      st = createStage({ project, seed: seedFor(seed, project), pace, ...(memory ? { memory } : {}), ...explainOpt });
      if (link !== "live") st.setLink(link);
      if (lastGate) st.apply(lastGate);
      stages.set(project, st);
      if (!order.includes(project)) order.push(project);
    }
    return st;
  }

  if (pinned !== null) {
    stageFor(pinned);
    current = pinned;
  }

  const hall = (): Stage => (current !== null ? (stages.get(current) as Stage) : blank);

  function setCurrent(project: string): void {
    if (current === project) return;
    current = project;
    dwell = 0;
  }

  function apply(e: StreamEvent): void {
    if (e.type === "gate.paused") {
      lastGate = e;
      blank.apply(e);
      for (const st of stages.values()) st.apply(e);
      return;
    }
    if (e.type === "gate.resumed" || e.type === "viewer.cheered" || e.type === "viewer.attacked" || e.type === "viewers.present" || e.type === "viewer.bet") {
      blank.apply(e);
      for (const st of stages.values()) st.apply(e);
      return;
    }
    if (e.type === "snapshot") {
      lastGate = null;
      const ids = e.projects.map((p) => p.id).filter((id) => pinned === null || id === pinned);
      if (pinned === null) {
        order = [...ids, ...order.filter((id) => !ids.includes(id))];
        for (const id of ids) stageFor(id);
        const first = ids[0];
        if (first !== undefined && (current === null || provisional)) {
          setCurrent(first);
          provisional = false;
        }
      }
      for (const st of stages.values()) st.apply(e);
      return;
    }
    if (pinned !== null && e.project !== pinned) return;
    stageFor(e.project).apply(e);
    const w = WEIGHT[e.type] ?? 0;
    if (w > 0) activity.set(e.project, (activity.get(e.project) ?? 0) + w);
    if (pinned !== null) return;
    if (current === null) {
      setCurrent(e.project);
      provisional = w === 0;
    } else if (provisional && w > 0) {
      setCurrent(e.project);
      provisional = false;
    }
  }

  function setLink(status: LinkStatus): void {
    link = status;
    blank.setLink(status);
    for (const st of stages.values()) st.setLink(status);
  }

  /** Best other project with activity of at least `min`; ties go by order. */
  function bestOther(min: number): string | null {
    let best: string | null = null;
    let value = -1;
    for (const id of order) {
      if (id === current) continue;
      const a = activity.get(id) ?? 0;
      if (a >= min && a > value) {
        best = id;
        value = a;
      }
    }
    return best;
  }

  function choose(): string | null {
    if (current === null) return null;
    const mine = activity.get(current) ?? 0;
    const busy = bestOther(2 * mine + SWITCH_MIN);
    if (busy !== null && dwell >= MIN_DWELL / pace) return busy;
    if (mine < 1 && dwell >= EMPTY_DWELL / pace) {
      const other = bestOther(SWITCH_MIN);
      if (other !== null) return other;
    }
    if (dwell >= TOUR_DWELL / pace) return bestOther(SWITCH_MIN);
    return null;
  }

  function step(dt: number): void {
    blank.step(dt);
    for (const st of stages.values()) st.step(dt);
    const decay = 0.5 ** (dt / (HALF_LIFE / pace));
    for (const [id, a] of activity) activity.set(id, a * decay);

    if (phase === "open") {
      dwell += dt;
      if (pinned !== null || current === null) return;
      const v = hall().view();
      if (v.card !== null || (v.hud.status !== "live" && v.hud.status !== "demo")) return;
      const next = choose();
      if (next !== null) {
        target = next;
        phase = "closing";
        phaseT = 0;
      }
      return;
    }
    phaseT += dt;
    const half = CURTAIN_SECONDS / pace;
    if (phase === "closing" && phaseT >= half) {
      if (target !== null) setCurrent(target);
      target = null;
      phase = "opening";
      phaseT -= half;
    }
    if (phase === "opening" && phaseT >= half) {
      phase = "open";
      phaseT = 0;
    }
  }

  function view(): FrameView {
    const v = hall().view();
    if (phase === "open") return v;
    const half = CURTAIN_SECONDS / pace;
    const p = Math.min(1, Math.max(0, phaseT / half));
    return { ...v, curtain: phase === "closing" ? p : 1 - p };
  }

  function memories(): StageMemory[] {
    const out: StageMemory[] = [];
    for (const st of stages.values()) {
      const m = st.memory();
      if (m) out.push(m);
    }
    for (const m of spare.values()) out.push(m);
    return out;
  }

  return { apply, setLink, step, view, current: () => current, memories };
};

const RAID_CARD_SECONDS = 7;

/**
 * Rule 38: the daily raid. The count comes from the snapshot (core keeps it across reloads and restarts);
 * every `pr.merged` since adds one. Reaching the goal raises a card and one fanfare. It sits above the
 * halls, because the raid belongs to the whole stream, not to one project.
 */
function withRaid(inner: Director): Director {
  let raid: { label: string; goal: number; done: number } | null = null;
  let clock = 0;
  let doneAt = -1;
  return {
    ...inner,
    apply(e) {
      if (e.type === "snapshot") {
        raid = e.raid ? { ...e.raid } : null;
        doneAt = -1;
      } else if (e.type === "pr.merged" && raid) {
        raid.done++;
        if (raid.done === raid.goal) doneAt = clock;
      }
      inner.apply(e);
    },
    step(dt) {
      clock += dt;
      inner.step(dt);
    },
    view() {
      const v = inner.view();
      if (!raid) return v;
      const hud = { ...v.hud, raid: { label: raid.label, done: Math.min(raid.done, raid.goal), goal: raid.goal } };
      let card = v.card;
      let effects = v.effects;
      const age = clock - doneAt;
      if (doneAt >= 0 && age < RAID_CARD_SECONDS && !v.hall.pause) {
        card = { kind: "merged", age, seconds: RAID_CARD_SECONDS, heading: strings.card.raid, title: strings.raid.cardTitle(raid.goal), stats: [] };
        if (age < EFFECT_SECONDS.fanfare) effects = [...effects, { kind: "fanfare", age }];
      } else if (card?.kind === "chronicle") {
        // rule 32: the closing chronicle says how the raid went
        const line = raid.done >= raid.goal ? strings.raid.won : strings.raid.missed(raid.done, raid.goal);
        card = { ...card, lines: [line, ...(card.lines ?? [])].slice(0, 2) };
      }
      return { ...v, hud, card, effects };
    },
  };
}

export const createDirector: CreateDirector = (options: DirectorOptions = {}): Director => withRaid(createDirectorInner(options));
