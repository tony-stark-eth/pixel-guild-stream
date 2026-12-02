/**
 * The stage: validated stream events in, FrameView out. Pure logic, no DOM.
 * The rules are numbered like section 4 of docs/m2-renderer.md.
 */
import type { AgentKind, ModelFamily, StreamEvent, ToolKind } from "../../../src/events.ts";
import { COMMIT_JOKES_SHORT } from "../../../src/fun/commit-jokes.ts";
import { CYCLE_SECONDS } from "../art/sprites.ts";
import { APPRENTICE_AT, BOSS_BOUNDS, BOSS_CLEAR, BOSS_HIT_DY, BOSS_ROAM, BOSS_SPOTS, CRITTERS, FLOOR_BOTTOM, FLOOR_TOP, H, LEAD_HOMES, PROPS, REST, STATIONS, W, WALK_SPEED } from "../layout.ts";
import type { Point } from "../layout.ts";
import type {
  ActorView,
  ApprenticeView,
  Bubble,
  BossView,
  CameraView,
  CardView,
  EffectView,
  FrameView,
  HallView,
  ItemId,
  LinkStatus,
  Pose,
  QuestView,
  RitualView,
  RosterEntry,
  StationId,
  StationView,
  TickerLine,
} from "../view.ts";
import { ATTACK_FLIGHT, BOSS_DIE_SECONDS, CANCEL_SECONDS, EXPLAIN_EVERY, EXPLAIN_SECONDS, GESTURE_SECONDS, LEGENDARY_LINES, LOSE_SECONDS, QUEST_STRIKE_SECONDS, RELIGHT_SECONDS, STREAK_RUNS, STREAK_SECONDS, WIN_SECONDS, CAMERA_ZOOM_MAX, EFFECT_SECONDS, ITEM_FOR_TOOL, STATION_FOR_TOOL, TEAM_COLOURS } from "../view.ts";
import type { CreateStage, Stage, StageMemory, StageOptions } from "./api.ts";
import { createCards } from "./cards.ts";
import { createCritters } from "./critters.ts";
import { createRng } from "./rng.ts";
import { CLASS_BY_KIND, CLASS_UNKNOWN, DREAMS, MANA_SAYS, NAMES, SAY, clock, hash, strings } from "./strings.ts";

const MIN_DWELL = 3;
const FILE_BUBBLE = 2.5;
const SAY_SECONDS = 2.5;
/** Commit jokes are longer to read. */
const JOKE_SECONDS = 3.5;
const SAY_GAP = 6;
const SAY_MAX = 3;
/** Bubble rank: think < say < file < ok/fail. */
const RANK_THINK = 1;
const RANK_SAY = 2;
const RANK_FILE = 3;
const RANK_RESULT = 4;
const FAIL_BUBBLE = 1;
/** Rule 27: sleep and dreams. */
const REST_SLEEP = 90;
const STRETCH_SECONDS = 0.6;
const DREAM_SECONDS = 4;
const DREAM_GAP = 25;
const DREAM_FIRST = 2;
const DREAM_MAX = 2;
const THINK_MIN = 1.5;
const THINK_MAX = 4;
const THINK_DEFAULT = 2;
const IDLE_WAIT = 2;
const CARRY_SECONDS = 0.6;
const HANDOVER_WINDOW = 2;
const HANDOVER_MAX = 3;
const MAX_DRAWN = 16;
/** Rule 30: name tags fade after this many seconds without action. */
const TAG_HIDE_AFTER = 8;
const TAG_FADE_OUT = 0.6;
const TAG_FADE_IN = 0.25;
/** Rule 31: a tip line replaces the quiet ticker; the next one comes after this many seconds. */
const TIP_EVERY = 20;
/** Rule 32: doors and chronicle. */
const DOOR_STAGGER = 0.45;
const DOOR_STAGGER_MAX = 3;
const DIM_SECONDS = 3;
const CHRONICLE_FOREVER = 1e9;
const WALKOUT_SECONDS = 5;
/** Shared hall (rule 26). */
const MAX_DRAWN_SHARED = 18;
const LEAD_LABEL_MAX = 20;
const ACTIVITY_HALF_LIFE = 45;
const ACTIVITY_WEIGHT: Partial<Record<StreamEvent["type"], number>> = {
  "tool.started": 1,
  thinking: 0.3,
  "agent.spawned": 2,
  "commit.pushed": 2,
  "order.received": 3,
  "ci.started": 2,
  "ci.finished": 3,
  "pr.opened": 4,
  "pr.merged": 8,
};
const EXPIRE_IDLE = 90;
const EXPIRE_OPEN = 900;
const RESIDENT_MAX = 8;
const RESIDENT_REST = 600;
const CHEER_SECONDS = 1.5;
const MEDITATE_SECONDS = 4;
const BOARD_SECONDS = 1.5;
const REPORT_SECONDS = 1.2;
const FADE_SECONDS = 0.4;
const NOTES_MAX = 6;
const TICKER_MAX = 3;
const FILE_LINE_GAP = 3;
const SNAPSHOT_CALL = "~snapshot";
const VIEWER_CHEER_GAP = 10;
const NIGHT_START = 20;
const NIGHT_RISE = 120;
const NIGHT_FALL = 3;
/** Rule 28. */
const EXIT_GAP = 2;
const POTION_CHEER = 1;
const MANA_SAY_FIRST = 6;
const NIGHT_START_EXHAUSTED = 5;
const NIGHT_RISE_EXHAUSTED = 40;

/** Rule 33: boss fight. */
const BOSS_HP = 100;
/** Agent hits alone never bring a demon below this (10 %); viewers may, down to BOSS_HP_MIN. */
const BOSS_FLOOR = 10;
const BOSS_HP_MIN = 2;
const BOSS_SPEED = 150;
const BOSS_LABEL_MAX = 14;
const AGENT_FX_GAP = 0.4;
const ATTACK_GAP = 0.35;
const ATTACK_FX_MAX = 8;
const NO_HIT = 99;
/** Rule 37: the ritual circle lies on the hearth rug in the centre of the hall; a run that never ends is dropped after this. */
const RITUAL_AT: Point = { x: 350, y: 271 };
const RITUAL_HOLD = 30;
/** Rule 37: where the props of the ritual stand: the scale at the front left of the circle, the circle, the sand-glass at the front right. Nobody rests here. */
const RITUAL_ZONES = [
  { x0: 214, x1: 290, y0: 276, y1: 312 },
  { x0: 300, x1: 400, y0: 250, y1: 294 },
  { x0: 398, x1: 432, y0: 274, y1: 310 },
] as const;
const RITUAL_EXPIRE = 1800;
const LEAP_SECONDS = 0.7;
const LEAP_HEIGHT = 30;
/** The demon bursts out of the cracking circle this long after the red result. */
const LEAP_DELAY = 0.85;
/** Rule 42: seconds the merge card of a legendary find waits for the chest. */
const LEGENDARY_CARD_DELAY = 4.5;
/** Rule 40: the board holds up to 4 quests, titles cut to 28 characters. Rule 41: apprentices wear off after 10 chat-quiet minutes (the core decides, we only draw). */
const QUESTS_MAX = 4;
const QUEST_TITLE_MAX = 28;
/** Rule 33, "the demon grows": seconds of red CI until each stage. */
const GROW_AT = [1800, 3600, 10800] as const;
const GROW_SCALE = 1.25;
/** One more candle goes out this often once the demon steals them; the hearth shrinks over EMBER_RAMP seconds. */
const CANDLE_STEP = 45;
const EMBER_RAMP = 1200;
const GLOOM_DIM = 0.3;
const CANDLES_IN_HALL = 5;
const BOSS_AGE_MAX = 864000;
/** Rule 34: camera direction. */
const CAM_IN = 0.8;
const CAM_HOLD = 3;
const CAM_OUT = 0.8;
const CAM_WINDOW = 30;
const CAM_MAX_IN_WINDOW = 2;
/** Rule 35: ranks by deeds. */
export const RANK_DEEDS: readonly number[] = [0, 25, 75, 200, 500];
const DEEDS_KEEP = 60;
const DEEDS_TRACK = 400;

/** Rule 35: rank 0..4 for a number of deeds. */
export function rankFor(deeds: number): 0 | 1 | 2 | 3 | 4 {
  let r = 0;
  for (let i = 1; i < RANK_DEEDS.length; i++) if (deeds >= (RANK_DEEDS[i] as number)) r = i;
  return r as 0 | 1 | 2 | 3 | 4;
}

interface Boss {
  id: string;
  team?: number;
  spot: number;
  x: number;
  y: number;
  facing: -1 | 1;
  state: "arrive" | "fight" | "die";
  stateAt: number;
  bornAt: number;
  hp: number;
  hitAt: number;
  /** Roaming: target, whether it walks, speed, next hop, roar end, remaining knock-back, next scare. */
  tx: number;
  ty: number;
  moving: boolean;
  speed: number;
  restUntil: number;
  roarUntil: number;
  knock: number;
  nextScare: number;
  /** Rule 37: when it leapt out of the ritual circle (the arc lasts LEAP_SECONDS). */
  leapAt?: number;
  /** Rule 33, "the demon grows": stage time when the CI went red (restored from the memory after a reload), and the stage last announced. */
  redAt: number;
  grown: number;
}

/** Rule 34 priorities: boss kill 3, boss arrival 2, merge and rank-up 1. */
const CAM_PRIO_KILL = 3;

interface Cam {
  at: number;
  prio: number;
  /** Where the zoom began (zoom strength 0..1 and centre), so a cut-in continues smoothly. */
  from: { x: number; y: number; e: number };
  /** Where to look; followed live while it returns a point. */
  focus: () => Point | null;
  last: Point;
}

type LegKind = "work" | "idle" | "errand" | "exit";

interface Leg {
  kind: LegKind;
  station: StationId;
  x: number;
  y: number;
  /** Claimed slot of the station, -1 for none. */
  slot: number;
  /** Work leg whose station is full: the agent waits, not drawn. */
  overflow: boolean;
  arrived: boolean;
  /** Walk holding a scroll (after a handover). */
  carry: boolean;
  /** Pose and item once arrived (errand, idle). */
  pose: Pose;
  item: ItemId | null;
  file: string | null;
  tool: ToolKind | null;
  /** Errand: seconds to stay. */
  hold: number;
  bubble: Bubble | null;
  dwellUntil: number;
  /** Standing leg that looks for a free seat at the table. */
  seek: boolean;
  /** Claimed REST point, -1 for none. */
  rest: number;
  /** After this errand the next work walk carries the scroll. */
  carryAfter: boolean;
  fadeT: number;
}

interface Target {
  tool: ToolKind;
  file: string | null;
}

interface BubbleState {
  b: Bubble;
  until: number;
  rank: number;
}

interface Actor {
  key: string;
  project: string;
  /** Index of the lead home (shared hall), -1 for none. */
  home: number;
  /** Rule 33: startled by the demon at this time, and which way it hops. */
  hopAt: number;
  hopDir: -1 | 1;
  /** Rule 30: last moment the figure acted, walked or had a bubble; and the tag opacity. */
  tagAt: number;
  tagA: number;
  /** Rule 32: the figure waits at the door, unseen, until this time. */
  enterAt: number;
  session: string;
  agent: string;
  label: string;
  /** Fixed first name from the list in strings.ts (rule 25). */
  name: string;
  lastSay: number;
  /** Rule 27: asleep since the session went idle, or after a long rest. */
  sleep: "session" | "rest" | "mana" | null;
  /** Rule 28: the lead is out of mana: empty flask over its head. */
  mana: boolean;
  manaSayAt: number;
  sleepSince: number;
  wokeAt: number;
  stretchUntil: number;
  lastDream: number;
  lead: boolean;
  model: ModelFamily;
  kind: AgentKind;
  variant: number;
  x: number;
  y: number;
  facing: -1 | 1;
  alpha: number;
  legs: Leg[];
  pending: Target | null;
  lastTool: Target | null;
  open: Set<string>;
  lastEvent: number;
  idleFor: number;
  settled: boolean;
  carryNext: boolean;
  bubble: BubbleState | null;
  thinkUntil: number;
  cheerUntil: number;
  phaseT: number;
  lastPose: Pose;
  leaving: boolean;
  /** Finished or silent: rests in the hall until needed again (rule 10). */
  resident: boolean;
  residentSince: number;
  drawn: boolean;
}

/** A project in the shared hall (rule 26). */
interface Proj {
  id: string;
  team: number;
  label: string;
  /** Rule 30: `ProjectInfo.short`, for the roster strip. */
  short?: string;
  goals: { text: string; due?: string }[];
  activity: number;
}

interface Fx {
  start: number;
  v: EffectView;
  /** Rule 33: a blow that follows the (moving) demon: bolt, flash and pop. */
  follow?: Boss;
}

/** A memory is only trusted when every number is in range. */
function validMemory(m: StageMemory | undefined): m is StageMemory {
  if (!m || typeof m !== "object" || m.version !== 1 || typeof m.project !== "string") return false;
  const whole = (n: unknown, max = Infinity): boolean => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= max;
  const bossesOk = m.bosses === undefined || (Array.isArray(m.bosses) && m.bosses.length <= 8 && m.bosses.every((b) => !!b && typeof b.project === "string" && whole(b.hp, BOSS_HP) && b.hp >= 1 && (b.age === undefined || whole(b.age, BOSS_AGE_MAX))));
  const deedsOk =
    m.deeds === undefined ||
    (Array.isArray(m.deeds) && m.deeds.length <= DEEDS_KEEP && m.deeds.every((d) => Array.isArray(d) && d.length === 2 && typeof d[0] === "string" && whole(d[1])));
  return Array.isArray(m.counters) && m.counters.length === 4 && m.counters.every((n) => whole(n)) && whole(m.trophies) && whole(m.notes, NOTES_MAX) && bossesOk && deedsOk;
}

function slotAt(station: StationId, i: number): Point {
  const s = STATIONS[station].slots;
  return s[i] ?? (s[0] as Point);
}

function centerX(station: StationId): number {
  const s = STATIONS[station];
  return (s.x0 + s.x1) / 2;
}

function modelOfRef(agent: string): ModelFamily {
  const prefix = agent.split("-")[0];
  return prefix === "fable" || prefix === "opus" || prefix === "sonnet" || prefix === "haiku" ? prefix : "other";
}

function variantOf(agent: string): number {
  const n = Number(agent.split("-")[1] ?? 0);
  return Number.isFinite(n) ? n % 8 : 0;
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function poseSeconds(pose: Pose): number {
  return CYCLE_SECONDS[pose];
}

function makeLeg(p: Partial<Leg> & Pick<Leg, "kind" | "station" | "x" | "y">): Leg {
  return {
    slot: -1,
    overflow: false,
    arrived: false,
    carry: false,
    pose: "stand",
    item: null,
    file: null,
    tool: null,
    hold: 0,
    bubble: null,
    dwellUntil: 0,
    seek: false,
    rest: -1,
    carryAfter: false,
    fadeT: 0,
    ...p,
  };
}

export const createStage: CreateStage = (options: StageOptions = {}): Stage => {
  const pace = options.pace !== undefined && options.pace > 0 ? options.pace : 1;
  const seed = options.seed ?? 1;
  const shared = options.shared === true;
  const rng = createRng(seed);
  const door = slotAt("door", 0);

  let t = 0;
  let lastTs = 0;
  let project: string | null = options.project ?? null;
  let link: LinkStatus = "live";
  let gate = false;
  let delaySeconds: number | undefined;

  let title = shared ? strings.title : "";
  let goals: { text: string; due?: string }[] = [];
  let theme = "forge";

  const actors = new Map<string, Actor>();
  const projects = new Map<string, Proj>();
  const claims = new Map<string, string>();
  const sessionIdle = new Map<string, boolean>();
  let effects: Fx[] = [];
  let spawnTimes: number[] = [];
  let ticker: TickerLine[] = [];
  let lastFileLine = -Infinity;
  let lastJoke = "";
  /** Rule 31: when the last real ticker line was pushed. */
  let lastRealLine = 0;
  /** Rule 32: the next snapshot opens the doors (first start, after a pause). */
  /** Rule 32: the doors open at the next snapshot. Only a real pause sets it (a gate pause, a resume), not a first load or a reconnect. */
  let reopen = false;
  /** Seconds since the day was closed, -1 while it is not. */
  let closeT = -1;
  /** Rule 32: the gate paused with reason "closing" (end of the day). */
  let closing = false;
  /** Rule 32: numbers for the chronicle; they survive a pause. */
  const deedsByProject = new Map<string, number>();
  const deedsByAgent = new Map<string, { label: string; lead: boolean; n: number }>();
  let trophies = 0;
  let notes = 0;
  let crowd = 0;
  const counts = { deeds: 0, agents: 0, commits: 0, prs: 0 };
  /** Rule 33: demons by project id; rule 35: deeds per agent key. */
  const bosses = new Map<string, Boss>();
  /** Rule 40: the quest board: open PRs (newest first, at most 4); a merged one is struck off and removed after QUEST_STRIKE_SECONDS. */
  let quests: { project: string; number: number; title: string; commits: number; seal: "green" | "red" | "running" | "none"; struckAt?: number; closedAt?: number }[] = [];
  /**
   * Rule 43: the explainer card. `next` is when it is due (Infinity: not armed), `shown` when the current one began
   * (-1: none), `variant` which text comes next. It is armed by the first live snapshot and by every resume, and
   * after each card for EXPLAIN_EVERY seconds; a due card waits until the hall is quiet.
   */
  const explain = { on: options.explain !== false, next: Infinity, shown: -1, variant: 0, current: 0, armed: false };
  /** Rule 42: green CI runs in a row per project (red resets; cancelled runs change nothing), and the banner that hangs after every fifth. */
  const greenRun = new Map<string, number>();
  let streak: { label: string; count: number; at: number } | null = null;
  /** Rule 41: the viewer apprentices by place. */
  const apprentices = new Map<number, { color: string; bornAt: number; gesture?: { kind: "sword" | "coin"; at: number; toX: number; toY: number } }>();
  const deedsOf = new Map<string, number>();
  let restoreBosses: { project: string; hp: number; age?: number }[] = [];
  /** Rule 33: when a long-standing demon was slain (the relight sweep runs RELIGHT_SECONDS from here); -1 for never. */
  let relightAt = -1;
  /** Blows in the air: they land (and take HP) at `at`. Cleared with the hall. */
  let later: { at: number; run: () => void }[] = [];
  /** Rule 37: workflow runs that began (oldest first; the first one started is shown, the others wait), bets per project, and the result being played. */
  const runs = new Map<string, { project: string; startedAt: number; total: number; done: number }>();
  /** Rule 37: runs are paired by run id (`project#run`); an event without one falls back to the project, as before. */
  const runKey = (project: string, run?: number): string => (run === undefined ? project : `${project}#${run}`);
  const tallies = new Map<string, { green: number; red: number }>();
  let finishing: { state: "win" | "lose" | "cancel"; at: number; elapsed: number; done: number; total: number; green: number; red: number } | null = null;
  let lastAgentFx = -Infinity;
  let lastAttack = -Infinity;
  const fx = createRng((seed ^ 0xb055) >>> 0);
  /** Rule 34. */
  let cam: Cam | null = null;
  let camStarts: number[] = [];
  let camPending: { focus: () => Point | null; from: Point; prio: number } | null = null;
  let pendingMemory: StageMemory | null = validMemory(options.memory) ? options.memory : null;
  /** True once remembered counters were taken: snapshot figures are then already counted. */
  let remembered = false;

  /** Takes the remembered numbers once, as soon as the project is known. */
  function seedMemory(): void {
    if (!pendingMemory) return;
    if (!shared && project === null) return;
    const m = pendingMemory;
    pendingMemory = null;
    if (m.project !== (shared ? "*" : project)) return;
    [counts.deeds, counts.agents, counts.commits, counts.prs] = m.counters as [number, number, number, number];
    remembered = true;
    trophies = m.trophies;
    notes = m.notes;
    restoreBosses = (m.bosses ?? []).map((b) => ({ ...b }));
    for (const [k, n] of m.deeds ?? []) deedsOf.set(k, n);
  }
  seedMemory();

  let night = 0;
  let lastViewerCheer = -Infinity;
  /** Seconds the hall has been at rest (rule 15 `hall.idle`); 0 while it works. */
  let idleSecs = 0;
  const cards = createCards(pace);
  const critters = createCritters(rng, pace, (x, y) => addEffect({ kind: "poof", age: 0, x, y }));
  critters.ensure();

  function projOf(id: string): Proj {
    let pr = projects.get(id);
    if (!pr) {
      pr = { id, team: projects.size % TEAM_COLOURS, label: "", goals: [], activity: 0 };
      projects.set(id, pr);
    }
    return pr;
  }

  /** Lead tag in the shared hall: the project label, cut to 20 characters. */
  function leadTag(a: Actor): string {
    const pr = projects.get(a.project);
    const label = pr?.short ?? pr?.label ?? ""; // rule 30
    if (label === "") return strings.lead;
    const chars = [...label];
    return chars.length > LEAD_LABEL_MAX ? `${chars.slice(0, LEAD_LABEL_MAX - 1).join("")}…` : label;
  }

  /** Goals of every project, by date; undated ones last. */
  function sharedGoals(): { text: string; due?: string }[] {
    const all: { text: string; due?: string }[] = [];
    for (const pr of projects.values()) all.push(...pr.goals);
    const key = (g: { due?: string }): string => g.due ?? "9999-99-99";
    return all.map((g, i) => ({ g, i })).sort((p, q) => (key(p.g) < key(q.g) ? -1 : key(p.g) > key(q.g) ? 1 : p.i - q.i)).map((x) => x.g);
  }

  function activityLevel(a: number): 0 | 1 | 2 | 3 {
    return a < 1 ? 0 : a < 5 ? 1 : a < 15 ? 2 : 3;
  }

  function counters(): { label: string; value: number }[] {
    return [
      { label: strings.counters.deeds, value: counts.deeds },
      { label: strings.counters.agents, value: counts.agents },
      { label: strings.counters.commits, value: counts.commits },
      { label: strings.counters.prs, value: counts.prs },
    ];
  }

  // ---------------------------------------------------------------- status

  function status(): LinkStatus {
    if (link === "offline") return "offline";
    if (link === "paused" || gate) return "paused";
    return link;
  }

  /** Rule 32: figures leave through the door one after another, about 5 s in all. */
  const walkout: string[] = [];
  let nextWalk = 0;
  let walkGap = 0;

  function startWalkout(): void {
    reopen = true;
    ticker.length = 0;
    cards.clear();
    exitQueue = [];
    walkout.length = 0;
    const order = [...actors.values()].filter((a) => !a.leaving).sort((p, q) => (p.x !== q.x ? p.x - q.x : p.key < q.key ? -1 : 1));
    for (const a of order) walkout.push(a.key);
    walkGap = Math.min(1, WALKOUT_SECONDS / Math.max(1, order.length));
    nextWalk = t;
  }

  function isClosing(): boolean {
    return closing && blocked() && status() !== "offline";
  }

  function blocked(): boolean {
    const s = status();
    return s === "paused" || s === "offline";
  }

  function hallIdle(): boolean {
    if (sessionIdle.size === 0) return false;
    for (const [id, idle] of sessionIdle) if (!idle && !exhausted.has(id)) return false;
    return true;
  }

  function pushTicker(ts: number, text: string, tone: TickerLine["tone"] = "plain", forProject?: string, icon?: TickerLine["icon"]): void {
    const pr = shared && forProject !== undefined ? projects.get(forProject) : undefined;
    lastRealLine = t;
    ticker.unshift({ time: clock(ts), text, tone, ...(pr ? { team: pr.team } : {}), ...(icon ? { icon } : {}) });
    if (ticker.length > TICKER_MAX) ticker.length = TICKER_MAX;
  }

  function addEffect(v: EffectView, follow?: Boss): void {
    effects.push({ start: t, v, ...(follow ? { follow } : {}) });
  }

  function clearHall(opens = true): void {
    if (opens) reopen = true; // rule 32
    ticker.length = 0; // rule 29: nothing from before the break stays readable
    actors.clear();
    claims.clear();
    sessionIdle.clear();
    exhausted.clear();
    exitQueue = [];
    effects = [];
    spawnTimes = [];
    cards.clear();
    critters.clear();
    idleSecs = 0;
    runs.clear(); // rule 37
    tallies.clear();
    finishing = null;
    later = []; // rule 33: blows in the air are gone; the demons keep their HP
    cam = null; // rule 34: no zoom while the hall is paused
    camPending = null;
  }

  // ----------------------------------------------------------------- slots

  function claim(a: Actor, station: StationId, evict: boolean): number {
    const slots = STATIONS[station].slots;
    const first = station === "desk" && !a.lead ? 1 : 0;
    for (let i = first; i < slots.length; i++) {
      const k = `${station}:${i}`;
      if (!claims.has(k)) {
        claims.set(k, a.key);
        return i;
      }
    }
    if (evict && station === "table") {
      // A seated idle agent gives way to someone who has work here.
      for (const other of actors.values()) {
        const l = other.legs[0];
        if (other !== a && l && l.kind === "idle" && l.station === "table" && l.slot >= 0) {
          const i = l.slot;
          release(other);
          other.legs = [restLeg(other)];
          other.settled = true;
          claims.set(`${station}:${i}`, a.key);
          return i;
        }
      }
    }
    return -1;
  }

  function releaseLeg(a: Actor, leg: Leg): void {
    if (leg.slot >= 0) {
      const k = `${leg.station}:${leg.slot}`;
      if (claims.get(k) === a.key) claims.delete(k);
      leg.slot = -1;
    }
    if (leg.rest >= 0) {
      const k = `rest:${leg.rest}`;
      if (claims.get(k) === a.key) claims.delete(k);
      leg.rest = -1;
    }
  }

  function release(a: Actor): void {
    for (const l of a.legs) releaseLeg(a, l);
    a.legs = [];
  }

  // ------------------------------------------------------------------ legs

  function workLeg(a: Actor, p: Target): Leg {
    const station = STATION_FOR_TOOL[p.tool];
    const carry = a.carryNext;
    a.carryNext = false;
    const slot = claim(a, station, true);
    if (slot < 0) {
      return makeLeg({
        kind: "work",
        station,
        x: a.x,
        y: a.y,
        overflow: true,
        item: ITEM_FOR_TOOL[p.tool],
        file: p.file,
        tool: p.tool,
        carry,
      });
    }
    const pt = slotAt(station, slot);
    return makeLeg({
      kind: "work",
      station,
      x: pt.x,
      y: pt.y,
      slot,
      item: ITEM_FOR_TOOL[p.tool],
      file: p.file,
      tool: p.tool,
      carry,
    });
  }

  /** Where a lead stands: desk slot 0, or in the shared hall its own place (rule 26). */
  function homeFor(a: Actor): Point {
    if (!shared || a.home < 0) return slotAt("desk", 0);
    return LEAD_HOMES[a.home] ?? slotAt("desk", 0);
  }

  /** Where the agents of a lead report: the desk, or next to a lead with its own place. */
  function reportPoint(a: Actor): Point {
    const lead = shared ? actors.get(`${a.session}/lead`) : undefined;
    if (lead && lead.home >= 0) {
      const h = homeFor(lead);
      return { x: Math.min(W, h.x + 16), y: h.y };
    }
    return slotAt("desk", 1);
  }

  function homeLeg(a: Actor): Leg {
    const p = homeFor(a);
    return makeLeg({ kind: "idle", station: "desk", x: p.x, y: p.y, hold: Infinity });
  }

  /** Rule 7: a free REST point, else stay where the agent is. */
  function restLeg(a: Actor): Leg {
    const start = hash(a.key) % REST.length; // rule 30: spread, not clumped
    for (let j = 0; j < REST.length; j++) {
      const i = (start + j) % REST.length;
      const k = `rest:${i}`;
      if (!claims.has(k) && !bossClears(REST[i] as Point) && !ritualBlocks(REST[i] as Point)) {
        claims.set(k, a.key);
        const p = REST[i] as Point;
        return makeLeg({ kind: "idle", station: "table", x: p.x, y: p.y, rest: i, hold: Infinity, seek: true });
      }
    }
    return makeLeg({ kind: "idle", station: "table", x: a.x, y: a.y, hold: Infinity, seek: true });
  }

  function sitLeg(slot: number): Leg {
    const p = slotAt("table", slot);
    return makeLeg({ kind: "idle", station: "table", x: p.x, y: p.y, slot, pose: "sit", hold: Infinity });
  }

  function exitLeg(): Leg {
    return makeLeg({ kind: "exit", station: "door", x: door.x, y: door.y });
  }

  function setLegs(a: Actor, make: () => Leg[]): void {
    release(a);
    a.legs = make();
    a.settled = false;
    a.idleFor = 0;
  }

  function trySeat(a: Actor): boolean {
    const slot = claim(a, "table", false);
    if (slot < 0) return false;
    release(a);
    a.legs = [sitLeg(slot)];
    return true;
  }

  function setBubble(a: Actor, b: Bubble, seconds: number, rank: number): void {
    if (a.bubble && a.bubble.until > t && a.bubble.rank > rank) return;
    a.bubble = { b, until: t + seconds, rank };
  }

  // ---------------------------------------------------------------- actors

  function createActor(
    session: string,
    agent: string,
    project: string,
    opts: { model?: ModelFamily; kind?: AgentKind; silent?: boolean } = {},
  ): Actor {
    const lead = agent === "lead";
    const model = opts.model ?? modelOfRef(agent);
    const a: Actor = {
      key: `${session}/${agent}`,
      project,
      home: -1,
      hopAt: -Infinity,
      hopDir: 1,
      tagAt: t,
      tagA: 1,
      enterAt: 0,
      session,
      agent,
      label: "",
      name: "",
      lastSay: -Infinity,
      sleep: null,
      mana: false,
      manaSayAt: 0,
      sleepSince: 0,
      wokeAt: t,
      stretchUntil: 0,
      lastDream: -Infinity,
      lead,
      model,
      kind: opts.kind ?? (lead ? "lead" : "general"),
      variant: lead ? 0 : variantOf(agent),
      x: door.x,
      y: door.y,
      facing: 1,
      alpha: opts.silent ? 1 : 0,
      legs: [],
      pending: null,
      lastTool: null,
      open: new Set(),
      lastEvent: t,
      idleFor: 0,
      settled: false,
      carryNext: false,
      bubble: null,
      thinkUntil: 0,
      cheerUntil: 0,
      phaseT: 0,
      lastPose: "stand",
      leaving: false,
      resident: false,
      residentSince: 0,
      drawn: false,
    };
    a.name = pickName(session, agent);
    if (shared) {
      projOf(project);
      if (lead) {
        // Rule 30: the spot at the guild table follows the team index; a taken one gives way to the next free.
        const pref = projOf(project).team % LEAD_HOMES.length;
        for (let j = 0; j < LEAD_HOMES.length && a.home < 0; j++) {
          const i = (pref + j) % LEAD_HOMES.length;
          if (!claims.has(`home:${i}`)) {
            claims.set(`home:${i}`, a.key);
            a.home = i;
          }
        }
        if (a.home < 0) a.home = hash(a.key) % LEAD_HOMES.length;
      }
    }
    a.label = labelOf(a);
    actors.set(a.key, a);
    if (!sessionIdle.has(session)) sessionIdle.set(session, false);
    // After a reload the snapshot rebuilds figures the remembered counter already holds.
    if (!opts.silent || !remembered) counts.agents++;
    if (!opts.silent) {
      addEffect({ kind: "poof", age: 0, x: door.x, y: door.y });
      if (!lead) {
        pushTicker(lastTs, strings.joined(rankName(a)), "plain", project);
        say(a, pick(SAY.greeting));
      }
    }
    return a;
  }

  function labelOf(a: Actor): string {
    if (a.lead) return shared ? leadTag(a) : strings.lead;
    return `${CLASS_BY_KIND[a.kind] ?? CLASS_UNKNOWN} ${a.name}`;
  }

  function rankName(a: Actor): string {
    return strings.rank(a.label, a.model);
  }

  /** Name from the fixed list: from seed, session and agent; unused in the hall if possible. */
  function pickName(session: string, agent: string): string {
    const used = new Set<string>();
    for (const o of actors.values()) used.add(o.name);
    const start = hash(`${seed}/${session}/${agent}`) % NAMES.length;
    for (let i = 0; i < NAMES.length; i++) {
      const n = NAMES[(start + i) % NAMES.length] as string;
      if (!used.has(n)) return n;
    }
    return NAMES[start] as string;
  }

  function pick<T>(items: readonly T[]): T {
    return rng.pick(items);
  }

  /** Rule 25: a fixed sentence; one per figure every 6 s, three in the hall at most. */
  function say(a: Actor, text: string, seconds = SAY_SECONDS): boolean {
    if (t - a.lastSay < SAY_GAP) return false;
    if (a.bubble && a.bubble.until > t && a.bubble.rank > RANK_SAY) return false;
    let active = 0;
    for (const o of actors.values()) if (o.bubble && o.bubble.b.kind === "say" && o.bubble.until > t) active++;
    if (active >= SAY_MAX && !(a.bubble && a.bubble.b.kind === "say" && a.bubble.until > t)) return false;
    a.lastSay = t;
    a.bubble = { b: { kind: "say", text }, until: t + seconds, rank: RANK_SAY };
    return true;
  }

  /** Rule 25: a commit joke from whoever brings the parcel, else the project's lead. */
  function commitJoke(project: string): void {
    let bringer: Actor | undefined;
    let lead: Actor | undefined;
    for (const a of actors.values()) {
      if (a.project !== project || a.leaving) continue;
      const l = a.legs[0];
      if (!bringer && !a.lead && l && l.kind === "work" && l.station === "gate") bringer = a;
      if (!lead && a.lead) lead = a;
    }
    const who = bringer ?? lead;
    if (!who) return;
    let joke = pick(COMMIT_JOKES_SHORT);
    for (let i = 0; i < 8 && joke === lastJoke && COMMIT_JOKES_SHORT.length > 1; i++) joke = pick(COMMIT_JOKES_SHORT);
    if (say(who, joke, JOKE_SECONDS)) lastJoke = joke;
  }

  function sayForTool(a: Actor, tool: ToolKind): void {
    say(a, a.lead && tool === "delegate" ? pick(SAY.leadDelegates) : pick(SAY.tool[tool]));
  }

  function getActor(session: string, agent: string, project: string): Actor {
    return actors.get(`${session}/${agent}`) ?? createActor(session, agent, project);
  }

  function removeActor(a: Actor, withPoof: boolean): void {
    release(a);
    if (a.home >= 0 && claims.get(`home:${a.home}`) === a.key) claims.delete(`home:${a.home}`);
    actors.delete(a.key);
    if (withPoof) addEffect({ kind: "poof", age: 0, x: door.x, y: door.y });
  }

  function leaveSilently(a: Actor): void {
    a.leaving = true;
    a.pending = null;
    setLegs(a, () => [exitLeg()]);
  }

  function finishAgent(a: Actor, ok: boolean | null): void {
    const p = reportPoint(a);
    a.pending = null;
    a.open.clear();
    a.lastTool = null;
    a.resident = true;
    a.residentSince = t;
    setLegs(a, () => [
      makeLeg({
        kind: "errand",
        station: "desk",
        x: p.x,
        y: p.y,
        hold: REPORT_SECONDS,
        bubble: ok === false ? { kind: "fail" } : { kind: "ok" },
      }),
    ]);
  }

  /** Rule 10: no event for a long time. The agent rests instead of leaving. */
  function makeResident(a: Actor): void {
    a.resident = true;
    a.residentSince = t;
    a.pending = null;
    a.open.clear();
    a.lastTool = null;
    const l = a.legs[0];
    if (l && (l.kind === "work" || l.kind === "idle")) setLegs(a, () => []);
  }

  /** Any event for an agent: it is a worker again. */
  function touch(a: Actor): void {
    a.lastEvent = t;
    a.resident = false;
    wake(a);
  }

  /** Rule 27: a short stretch, then on as before. */
  function wake(a: Actor): void {
    if (a.sleep === null) return;
    a.sleep = null;
    a.wokeAt = t;
    a.stretchUntil = t + STRETCH_SECONDS;
    if (a.bubble && a.bubble.b.kind === "dream") a.bubble = null;
  }

  function fallAsleep(a: Actor, kind: "session" | "rest" | "mana"): void {
    if (a.sleep === null) a.sleepSince = t;
    a.sleep = kind;
  }

  // ------------------------------------------------------- mana (rule 28)

  const exhausted = new Set<string>();
  let exitQueue: string[] = [];
  let nextExit = 0;

  function allExhausted(): boolean {
    if (sessionIdle.size === 0) return false;
    for (const id of sessionIdle.keys()) if (!exhausted.has(id)) return false;
    return true;
  }

  function projectLabel(project: string): string {
    if (shared) {
      const pr = projOf(project);
      return pr.label || pr.id;
    }
    return title || project;
  }

  function endExhausted(session: string, ts: number, project: string): void {
    exhausted.delete(session);
    exitQueue = exitQueue.filter((k) => actors.get(k)?.session !== session);
    for (const a of actors.values()) {
      if (a.session !== session || !a.mana) continue;
      a.mana = false;
      a.sleep = null;
      a.wokeAt = t;
      a.stretchUntil = 0;
      a.cheerUntil = t + POTION_CHEER;
      addEffect({ kind: "poof", age: 0, x: a.x, y: a.y });
    }
    pushTicker(ts, strings.recharged(projectLabel(project)), "good", project);
  }

  /** At most one dream per figure every 25 s, two in the hall. */
  function maybeDream(a: Actor): void {
    if (a.mana) return;
    if (t - a.sleepSince < DREAM_FIRST || t - a.lastDream < DREAM_GAP) return;
    if (a.bubble && a.bubble.until > t && a.bubble.rank > RANK_SAY) return;
    let active = 0;
    for (const o of actors.values()) if (o.bubble && o.bubble.b.kind === "dream" && o.bubble.until > t) active++;
    if (active >= DREAM_MAX) return;
    a.lastDream = t;
    a.bubble = { b: { kind: "dream", text: pick(DREAMS) }, until: t + DREAM_SECONDS, rank: RANK_SAY };
  }

  /** The agent is told to do something new right now (rule 3). */
  function startTool(a: Actor, target: Target): void {
    a.lastTool = target;
    const station = STATION_FOR_TOOL[target.tool];
    const leg = a.legs[0];
    if (leg && (leg.kind === "errand" || leg.kind === "exit")) {
      a.pending = target;
      return;
    }
    if (leg && leg.kind === "work" && leg.arrived && !leg.overflow) {
      if (leg.station === station) {
        leg.item = ITEM_FOR_TOOL[target.tool];
        leg.dwellUntil = Math.max(leg.dwellUntil, t + MIN_DWELL);
        a.pending = null;
        if (target.file) setBubble(a, { kind: "file", text: target.file }, FILE_BUBBLE, RANK_FILE);
        else sayForTool(a, target.tool);
        return;
      }
      if (t < leg.dwellUntil) {
        a.pending = target;
        return;
      }
    }
    a.pending = null;
    setLegs(a, () => [workLeg(a, target)]);
  }

  /** An errand for a lead (order, compaction). Does not cut into another errand. */
  function errand(a: Actor, legs: Leg[]): void {
    const cur = a.legs[0];
    if (a.leaving) return;
    if (cur && cur.kind === "errand") {
      a.legs.push(...legs);
      return;
    }
    setLegs(a, () => legs);
  }

  function finishLeg(a: Actor): void {
    const done = a.legs.shift();
    if (done) {
      releaseLeg(a, done);
      if (done.carryAfter) a.carryNext = true;
    }
    while (a.legs[0] && a.legs[0].kind === "idle" && a.pending) a.legs.shift();
    if (a.legs.length === 0) {
      if (a.pending) {
        const p = a.pending;
        a.pending = null;
        a.legs = [workLeg(a, p)];
      } else {
        a.settled = false;
        a.idleFor = 0;
        a.carryNext = false;
      }
    }
  }

  // --------------------------------------------- camera, boss, ranks (33 to 35)

  const smooth = (u: number): number => {
    const c = Math.min(1, Math.max(0, u));
    return c * c * (3 - 2 * c);
  };

  /** Where the camera is at `now`: zoom strength 0..1 and the unclamped centre. */
  function camEval(c: Cam): { e: number; x: number; y: number } {
    const age = (t - c.at) * pace;
    const p = c.focus();
    if (p) c.last = p;
    if (age < CAM_IN) {
      const k = smooth(age / CAM_IN);
      return { e: c.from.e + (1 - c.from.e) * k, x: c.from.x + (c.last.x - c.from.x) * k, y: c.from.y + (c.last.y - c.from.y) * k };
    }
    if (age < CAM_IN + CAM_HOLD) return { e: 1, x: c.last.x, y: c.last.y };
    const e = 1 - smooth((age - CAM_IN - CAM_HOLD) / CAM_OUT);
    return { e, x: W / 2 + (c.last.x - W / 2) * e, y: H / 2 + (c.last.y - H / 2) * e };
  }

  function rateOk(prio: number): boolean {
    camStarts = camStarts.filter((x) => t - x < CAM_WINDOW / pace);
    return prio >= CAM_PRIO_KILL || camStarts.length < CAM_MAX_IN_WINDOW;
  }

  function startCam(focus: () => Point | null, from: Point, prio: number, begin = { x: W / 2, y: H / 2, e: 0 }): void {
    camStarts.push(t);
    cam = { at: t, focus, last: from, prio, from: begin };
  }

  /**
   * Rule 34: at most 2 zooms per 30 s; none while paused or closing. One zoom at a time, at most
   * one more waits; a boss kill (prio 3) always wins: it cuts in at once and ignores the limit.
   */
  function requestCamera(focus: () => Point | null, from: Point, prio = 1): void {
    if (blocked()) return;
    if (!cam) {
      if (rateOk(prio)) startCam(focus, from, prio);
      return;
    }
    if (prio >= CAM_PRIO_KILL && cam.prio < CAM_PRIO_KILL) {
      const now = camEval(cam);
      camPending = null;
      startCam(focus, from, prio, now);
      return;
    }
    if (!camPending || prio > camPending.prio) camPending = { focus, from, prio };
  }

  function cameraView(): CameraView | undefined {
    if (!cam) return undefined;
    const ev = camEval(cam);
    const zoom = 1 + (CAMERA_ZOOM_MAX - 1) * ev.e;
    const hw = W / zoom / 2;
    const hh = H / zoom / 2;
    return { x: Math.min(W - hw, Math.max(hw, ev.x)), y: Math.min(H - hh, Math.max(hh, ev.y)), zoom };
  }

  /** Ends a finished zoom and starts the waiting one, if the limit allows. */
  function stepCamera(): void {
    if (!cam) return;
    if (blocked()) {
      cam = null;
      camPending = null;
      return;
    }
    if ((t - cam.at) * pace < CAM_IN + CAM_HOLD + CAM_OUT) return;
    cam = null;
    const next = camPending;
    camPending = null;
    if (next && rateOk(next.prio)) startCam(next.focus, next.from, next.prio);
  }

  /**
   * Rule 37: while a ritual runs, nobody rests where its props stand (the scale, the sand-glass and the circle),
   * so they stay in the clear. Figures that are resting there step aside to the next free spot.
   */
  function ritualBlocks(p: Point): boolean {
    if (runs.size === 0 && !finishing) return false;
    return RITUAL_ZONES.some((z) => p.x >= z.x0 && p.x <= z.x1 && p.y >= z.y0 && p.y <= z.y1);
  }

  /** Rule 33: ground in front of a demon's place stays free of resting figures. */
  function bossClears(p: Point): boolean {
    if (p.y <= 268) return false;
    for (const b of bosses.values()) if (Math.abs(p.x - b.x) < BOSS_CLEAR || (b.moving && Math.abs(p.x - b.tx) < BOSS_CLEAR) || Math.abs(p.x - (BOSS_SPOTS[b.spot] as Point).x) < BOSS_CLEAR / 2) return true;
    return false;
  }

  /** Figures resting inside that ground step aside to the next free spot. */
  function clearForBoss(): void {
    for (const a of actors.values()) {
      const l = a.legs[0];
      if (a.leaving || !l || l.kind !== "idle" || l.rest < 0 || !(bossClears(REST[l.rest] as Point) || ritualBlocks(REST[l.rest] as Point))) continue;
      release(a);
      a.legs = [restLeg(a)];
      a.settled = true;
    }
  }

  function bossLabel(id: string): string {
    const text = shared ? (projects.get(id)?.short ?? (projects.get(id)?.label || id)) : title || id;
    const chars = [...text];
    return chars.length > BOSS_LABEL_MAX ? `${chars.slice(0, BOSS_LABEL_MAX - 1).join("")}…` : text;
  }

  function freeSpot(): number {
    const used = new Set<number>();
    for (const b of bosses.values()) used.add(b.spot);
    for (let i = 0; i < BOSS_SPOTS.length; i++) if (!used.has(i)) return i;
    return bosses.size % BOSS_SPOTS.length;
  }

  /** Rule 33: every red CI sends a demon through the door; `restoreHp` stands one up again after a reload. */
  function spawnBoss(id: string, restoreHp?: number, from?: Point, age = 0): void {
    const cur = bosses.get(id);
    if (cur && cur.state !== "die") return;
    bosses.delete(id);
    const spot = freeSpot();
    const at = BOSS_SPOTS[spot] as Point;
    const restored = restoreHp !== undefined;
    const b: Boss = {
      id,
      ...(shared ? { team: projOf(id).team } : {}),
      spot,
      x: restored ? at.x : door.x,
      y: restored ? at.y : at.y,
      facing: at.x > W / 2 ? -1 : 1,
      state: restored ? "fight" : "arrive",
      stateAt: t,
      bornAt: t,
      hp: restored ? restoreHp : BOSS_HP,
      hitAt: -NO_HIT,
      tx: at.x,
      ty: at.y,
      moving: false,
      speed: 0,
      restUntil: t + fx.range(1.5, 3),
      roarUntil: 0,
      knock: 0,
      nextScare: t + fx.range(6, 10),
      redAt: t - age,
      grown: growStage(age),
    };
    if (!restored && from) {
      // rule 37: it leaps out of the cracked circle
      b.x = from.x;
      b.y = from.y;
      b.facing = at.x < from.x ? -1 : 1;
      b.leapAt = t;
      requestCamera(() => (bosses.get(id) ? { x: (bosses.get(id) as Boss).x, y: (bosses.get(id) as Boss).y - 32 } : null), { x: from.x, y: from.y - 26 }, 2);
    } else if (!restored) {
      b.y = door.y + 20;
      b.facing = 1;
      requestCamera(() => (bosses.get(id) ? { x: (bosses.get(id) as Boss).x, y: (bosses.get(id) as Boss).y - 32 } : null), { x: door.x, y: door.y - 26 }, 2);
    }
    bosses.set(id, b);
    clearForBoss();
  }

  /** Rule 33: the demon wanders between free spots of the front floor, pausing to roar or breathe. */
  function roam(b: Boss, dt: number): void {
    if (b.moving) {
      const dx = b.tx - b.x;
      const dy = b.ty - b.y;
      const dist = Math.hypot(dx, dy);
      const step = b.speed * dt;
      if (Math.abs(dx) > 0.5) b.facing = dx > 0 ? 1 : -1;
      if (dist <= step) {
        b.x = b.tx;
        b.y = b.ty;
        b.moving = false;
        b.restUntil = t + fx.range(1.2, 3);
        if (fx.chance(0.5)) b.roarUntil = t + 0.9;
      } else {
        b.x += (dx / dist) * step;
        b.y += (dy / dist) * step;
      }
    } else if (t >= b.restUntil && t >= b.roarUntil) {
      const home = BOSS_SPOTS[b.spot] as Point;
      const near = (p: Point, o: Boss): boolean => o !== b && Math.abs(p.x - o.tx) < 80;
      const pool = [...BOSS_ROAM, home].filter((p) => Math.hypot(p.x - b.x, p.y - b.y) > 60 && ![...bosses.values()].some((o) => near(p, o)));
      const pickAt = pool[fx.int(pool.length)];
      if (!pickAt) {
        b.restUntil = t + 1;
      } else {
        b.tx = pickAt.x;
        b.ty = pickAt.y;
        b.moving = true;
        b.speed = Math.hypot(pickAt.x - b.x, pickAt.y - b.y) / fx.range(2, 3);
        clearForBoss();
      }
    }
    if (t >= b.nextScare) {
      b.nextScare = t + fx.range(7, 12);
      scare(b);
    }
  }

  /** The demon stomps: a puff of dust, and figures close by hop back with a "!". */
  function scare(b: Boss): void {
    addEffect({ kind: "poof", age: 0, x: b.x + b.facing * 14, y: b.y });
    let n = 0;
    for (const a of actors.values()) {
      if (n >= 4) break;
      if (!a.drawn || a.leaving || a.alpha < 1 || a.legs[0]?.arrived === false) continue;
      if (Math.abs(a.x - b.x) > 90 || Math.abs(a.y - b.y) > 70 || t - a.hopAt < 1) continue;
      a.hopAt = t;
      a.hopDir = a.x >= b.x ? 1 : -1;
      a.bubble = { b: { kind: "say", text: "!" }, until: t + 1.2, rank: RANK_SAY };
      n++;
    }
  }

  function stepBosses(dt: number): void {
    for (const b of bosses.values()) {
      const stage = b.state === "die" ? b.grown : growStage(t - b.redAt);
      if (stage > b.grown) {
        b.grown = stage;
        const line = [strings.demonGrows, strings.demonCandles, strings.demonDark][stage - 1] as (label: string) => string;
        pushTicker(lastTs, line(bossLabel(b.id)), "bad", b.id, "demon");
      }
      if (b.state === "arrive") {
        const at = BOSS_SPOTS[b.spot] as Point;
        const dx = at.x - b.x;
        const dy = at.y - b.y;
        const dist = Math.hypot(dx, dy);
        const step = BOSS_SPEED * dt;
        if (dist <= step) {
          b.x = at.x;
          b.y = at.y;
          b.state = "fight";
          b.stateAt = t;
          b.facing = at.x > W / 2 ? -1 : 1;
          b.restUntil = t + fx.range(1.8, 3);
          b.roarUntil = t + 1; // it roars at the arrival
        } else {
          b.x += (dx / dist) * step;
          b.y += (dy / dist) * step;
          if (Math.abs(dx) > 0.5) b.facing = dx > 0 ? 1 : -1;
        }
      } else if (b.state === "die" && t - b.stateAt >= BOSS_DIE_SECONDS) {
        bosses.delete(b.id);
      } else if (b.state === "fight") {
        roam(b, dt);
      }
      if (b.knock !== 0) {
        const d = b.knock * Math.min(1, dt * 12);
        b.knock -= d;
        if (Math.abs(b.knock) < 0.05) b.knock = 0;
        b.x += d;
      }
      if (b.state === "fight") {
        b.x = Math.min(BOSS_BOUNDS.x1, Math.max(BOSS_BOUNDS.x0, b.x));
        b.y = Math.min(BOSS_BOUNDS.y1, Math.max(BOSS_BOUNDS.y0, b.y));
      }
    }
    // blows follow the demon they were thrown at, flash and pop included
    for (const f of effects) {
      if (f.follow && f.v.kind === "attack" && bosses.get(f.follow.id) === f.follow) {
        f.v.toX = f.follow.x;
        f.v.toY = f.follow.y - BOSS_HIT_DY;
      }
    }
    if (later.length > 0) {
      const due = later.filter((l) => l.at <= t);
      if (due.length > 0) {
        later = later.filter((l) => l.at > t);
        for (const l of due) l.run();
      }
    }
  }

  /** Blow `amount` HP at the demon when the blow lands; agent blows stop at the floor. */
  function land(b: Boss, amount: number, floor: number, knock = 4): void {
    if (bosses.get(b.id) !== b || b.state === "die") return;
    b.knock -= b.facing * knock; // it staggers back a little
    b.hp = Math.max(floor, b.hp - Math.max(0, Math.min(amount, b.hp - floor)));
    b.hitAt = t;
  }

  /** Rule 33: an agent's tool call lands a small hit on its project's demon. */
  function agentHit(a: Actor, project: string): void {
    const b = bosses.get(project);
    if (!b || b.state === "die") return;
    const amount = Math.max(0, Math.min(1 + fx.int(4), b.hp - BOSS_FLOOR));
    if (t - lastAgentFx < AGENT_FX_GAP) {
      land(b, amount, BOSS_FLOOR);
      return;
    }
    lastAgentFx = t;
    const from = a.drawn || a.alpha > 0 ? { x: a.x, y: a.y - 16 } : { x: door.x, y: door.y - 16 };
    a.facing = b.x >= a.x ? 1 : -1;
    addEffect({ kind: "attack", age: 0, fromX: from.x, fromY: from.y, toX: b.x, toY: b.y - BOSS_HIT_DY, amount, big: false }, b);
    later.push({ at: t + ATTACK_FLIGHT.small, run: () => land(b, amount, BOSS_FLOOR) });
  }

  /** Rule 33: `!attack` hits the weakest demon, or the training dummy when none is up. */
  function viewerAttack(slot?: number): void {
    if (blocked() || t - lastAttack < ATTACK_GAP) return;
    if (effects.filter((f) => f.v.kind === "attack").length >= ATTACK_FX_MAX) return;
    lastAttack = t;
    let target: Boss | null = null;
    for (const b of bosses.values()) if (b.state !== "die" && (!target || b.hp < target.hp)) target = b;
    const window = fx.int(2) === 0;
    let from = window ? { x: CRITTERS.owl.x, y: CRITTERS.owl.y - 14 } : { x: W + 10, y: 96 + fx.int(60) };
    // rule 41: an apprentice's stroke sends the bolt from the apprentice
    const hand = slot === undefined ? null : apprenticeHand(slot);
    if (hand) {
      const aim = target ?? { x: PROPS.dummy.x, y: PROPS.dummy.y };
      apprenticeGesture(slot as number, "sword", { x: aim.x, y: aim.y });
      from = hand;
    }
    if (target) {
      const boss = target;
      const amount = Math.max(0, Math.min(7 + fx.int(7), boss.hp - BOSS_HP_MIN));
      addEffect({ kind: "attack", age: 0, fromX: from.x, fromY: from.y, toX: boss.x, toY: boss.y - BOSS_HIT_DY, amount, big: true }, boss);
      later.push({ at: t + ATTACK_FLIGHT.big, run: () => land(boss, amount, BOSS_HP_MIN, 9) });
      return;
    }
    const d = PROPS.dummy;
    addEffect({ kind: "attack", age: 0, fromX: from.x, fromY: from.y, toX: d.x, toY: d.y - 14, amount: 0, big: true });
    later.push({ at: t + ATTACK_FLIGHT.big, run: () => addEffect({ kind: "poof", age: 0, x: d.x, y: d.y }) });
  }

  /** Rule 33, "the demon grows": 0 up to 30 minutes of red CI, then 1, 2 (candles), 3 (the hearth). */
  function growStage(age: number): number {
    return age >= GROW_AT[2] ? 3 : age >= GROW_AT[1] ? 2 : age >= GROW_AT[0] ? 1 : 0;
  }

  /** Rule 33: green CI slays the demon of that project. */
  function slayBoss(project: string): boolean {
    const b = bosses.get(project);
    if (!b || b.state === "die") return false;
    if (growStage(t - b.redAt) >= 2) relightAt = t; // the dark hall is lit again with a sweep of light
    b.state = "die";
    b.stateAt = t;
    cards.loot(10 + fx.int(90), who(project));
    requestCamera(() => ({ x: b.x, y: b.y - 32 }), { x: b.x, y: b.y - 32 }, CAM_PRIO_KILL);
    return true;
  }

  /** Restores demons from the memory once the project is known (a snapshot). */
  function restoreDemons(): void {
    if (restoreBosses.length === 0) return;
    const list = restoreBosses;
    restoreBosses = [];
    for (const r of list) if (shared ? projects.has(r.project) : r.project === project) spawnBoss(r.project, r.hp, undefined, r.age ?? 0);
  }

  /** Rule 35: counts a deed of a non-lead agent; on a new rank a burst, a bubble and a zoom. */
  function countDeed(a: Actor): void {
    if (a.lead) return;
    const before = deedsOf.get(a.key) ?? 0;
    if (before === 0 && deedsOf.size >= DEEDS_TRACK) return;
    const n = before + 1;
    deedsOf.set(a.key, n);
    const rank = rankFor(n);
    if (rank <= rankFor(before) || rank === 0) return;
    addEffect({ kind: "rankup", age: 0, x: a.x, y: a.y });
    a.bubble = { b: { kind: "say", text: strings.rankUp(strings.ranks[rank] as string) }, until: t + 3, rank: RANK_RESULT };
    a.lastSay = t;
    requestCamera(() => (actors.get(a.key) ? { x: a.x, y: a.y - 22 } : null), { x: a.x, y: a.y - 22 });
  }

  // ------------------------------------------------------------- simulation

  function resolvePose(a: Actor): { pose: Pose; item: ItemId | null } {
    const leg = a.legs[0];
    let pose: Pose = "stand";
    let item: ItemId | null = null;
    if (leg && !leg.overflow) {
      if (!leg.arrived) {
        pose = leg.carry ? "carry" : "walk";
        item = leg.carry ? "scroll" : null;
      } else if (leg.kind === "work") {
        pose = "work";
        item = leg.item;
      } else if (leg.kind === "errand") {
        pose = leg.pose;
        item = leg.item;
      } else if (leg.kind === "idle") {
        pose = leg.pose;
      }
    }
    const still = !leg || leg.arrived;
    if (a.sleep !== null && still && leg?.kind !== "exit") return { pose: "sleep", item: null };
    if (a.stretchUntil > t && still && pose !== "meditate") return { pose: "stand", item };
    if (a.cheerUntil > t && still && pose !== "meditate") pose = "cheer";
    else if (pose === "stand" && a.thinkUntil > t) pose = "think";
    return { pose, item };
  }

  function move(a: Actor, leg: Leg, dt: number): boolean {
    const dx = leg.x - a.x;
    const dy = leg.y - a.y;
    const dist = Math.hypot(dx, dy);
    const step = WALK_SPEED * dt;
    if (dist <= step) {
      a.x = leg.x;
      a.y = leg.y;
      return true;
    }
    a.x += (dx / dist) * step;
    a.y += (dy / dist) * step;
    if (Math.abs(dx) > 0.001) a.facing = dx > 0 ? 1 : -1;
    a.y = Math.min(FLOOR_BOTTOM, Math.max(FLOOR_TOP, a.y));
    a.x = Math.min(W, Math.max(0, a.x));
    return false;
  }

  function arrive(a: Actor, leg: Leg): void {
    leg.arrived = true;
    leg.carry = false;
    const cx = centerX(leg.station);
    if (Math.abs(cx - a.x) > 0.5) a.facing = cx > a.x ? 1 : -1;
    if (leg.kind === "work") {
      leg.dwellUntil = t + MIN_DWELL;
      if (leg.file) setBubble(a, { kind: "file", text: leg.file }, FILE_BUBBLE, RANK_FILE);
      else if (leg.tool) sayForTool(a, leg.tool);
    } else if (leg.kind === "errand" && leg.bubble) {
      setBubble(a, leg.bubble, REPORT_SECONDS, RANK_RESULT);
    }
  }

  function updateActor(a: Actor, dt: number): void {
    if (t < a.enterAt) return; // rule 32: still behind the door
    // Rule 10: silent departure.
    if (!a.leaving) {
      if (a.lead) {
        if (t - a.lastEvent > EXPIRE_OPEN / pace) leaveSilently(a);
      } else if (!a.resident) {
        const limit = (a.open.size > 0 ? EXPIRE_OPEN : EXPIRE_IDLE) / pace;
        if (t - a.lastEvent > limit) makeResident(a);
      }
    }
    if (a.sleep === null && !a.leaving && a.open.size === 0 && t - Math.max(a.lastEvent, a.wokeAt) >= REST_SLEEP / pace) {
      fallAsleep(a, "rest");
    }
    const exiting = a.legs[0]?.kind === "exit" && a.legs[0].arrived;
    if (!exiting && a.alpha < 1) a.alpha = Math.min(1, a.alpha + dt / FADE_SECONDS);

    let leg = a.legs[0];
    // Open calls survive an errand: pick the work up again.
    if (leg && leg.kind === "idle" && a.open.size > 0 && a.lastTool && !a.leaving) {
      setLegs(a, () => [workLeg(a, a.lastTool as Target)]);
      leg = a.legs[0];
    }
    if (!leg) {
      idleStep(a, dt);
      return;
    }
    if (leg.overflow) {
      const slot = claim(a, leg.station, true);
      if (slot < 0) return;
      const pt = slotAt(leg.station, slot);
      leg.slot = slot;
      leg.x = pt.x;
      leg.y = pt.y;
      leg.overflow = false;
    }
    if (!leg.arrived) {
      if (move(a, leg, dt)) arrive(a, leg);
      return;
    }
    switch (leg.kind) {
      case "work":
        if (t >= leg.dwellUntil && (a.pending || a.open.size === 0)) finishLeg(a);
        break;
      case "errand":
        leg.hold -= dt;
        if (leg.hold <= 0) finishLeg(a);
        break;
      case "idle":
        if (leg.seek && !a.lead) trySeat(a);
        break;
      case "exit":
        leg.fadeT += dt;
        a.alpha = Math.max(0, 1 - leg.fadeT / FADE_SECONDS);
        if (leg.fadeT >= FADE_SECONDS) removeActor(a, true);
        break;
    }
  }

  function idleStep(a: Actor, dt: number): void {
    if (a.open.size > 0 && a.lastTool && !a.leaving) {
      a.legs = [workLeg(a, a.lastTool)];
      return;
    }
    a.idleFor += dt;
    if (a.settled) return;
    const wait = hallIdle() && !a.lead ? 0 : IDLE_WAIT;
    if (a.idleFor < wait) return;
    a.settled = true;
    if (a.lead) a.legs = [homeLeg(a)];
    else if (!trySeat(a)) a.legs = [restLeg(a)];
  }

  /** Rule 9: who is drawn. */
  function recomputeDrawn(): void {
    const candidates: Actor[] = [];
    for (const a of actors.values()) {
      const l = a.legs[0];
      a.drawn = false;
      if (!(l && l.overflow)) candidates.push(a);
    }
    const rank = (a: Actor): number => (a.lead ? 0 : a.open.size > 0 ? 1 : a.resident ? 3 : 2);
    candidates.sort((p, q) => {
      const d = rank(p) - rank(q);
      if (d !== 0) return d;
      if (p.lastEvent !== q.lastEvent) return q.lastEvent - p.lastEvent;
      return p.key < q.key ? -1 : p.key > q.key ? 1 : 0;
    });
    if (!shared) {
      candidates.forEach((a, i) => {
        a.drawn = i < MAX_DRAWN;
      });
      crowd = Math.max(0, candidates.length - MAX_DRAWN);
      return;
    }
    // Rule 26: every lead is drawn; the other places go round the teams.
    let drawn = 0;
    const lists = new Map<string, Actor[]>();
    for (const id of projects.keys()) lists.set(id, []);
    for (const a of candidates) {
      if (a.lead) {
        a.drawn = true;
        drawn++;
      } else {
        const list = lists.get(a.project) ?? [];
        list.push(a);
        lists.set(a.project, list);
      }
    }
    const queues = [...lists.values()].map((l) => [...l]);
    let more = true;
    while (more && drawn < MAX_DRAWN_SHARED) {
      more = false;
      for (const q of queues) {
        const a = q.shift();
        if (!a) continue;
        more = true;
        if (drawn < MAX_DRAWN_SHARED) {
          a.drawn = true;
          drawn++;
        }
      }
    }
    crowd = candidates.length - drawn;
  }

  /** Rule 10: more than 8 residents, or a rest of 10 minutes: the oldest walks to the door. */
  function sendResidentsHome(): void {
    const residents: Actor[] = [];
    for (const a of actors.values()) if (a.resident && !a.leaving && !a.lead) residents.push(a);
    residents.sort((p, q) => p.residentSince - q.residentSince);
    let count = residents.length;
    for (const a of residents) {
      if (count > RESIDENT_MAX || t - a.residentSince > RESIDENT_REST / pace) {
        leaveSilently(a);
        count--;
      } else break;
    }
  }

  /** Rules 21 to 23: cards, residents, night. Frozen while paused. */
  function stepLife(dt: number): void {
    if (blocked()) {
      // Rule 29: only the residents move; cards, counters and the night stay frozen.
      critters.step(dt, true, 0, false, true);
      return;
    }
    const idle = hallIdle();
    idleSecs = idle ? idleSecs + dt : 0;
    if (idle) {
      const out = allExhausted();
      if (idleSecs >= (out ? NIGHT_START_EXHAUSTED : NIGHT_START) / pace) {
        night = Math.min(1, night + (dt * pace) / (out ? NIGHT_RISE_EXHAUSTED : NIGHT_RISE));
      }
    } else {
      night = Math.max(0, night - dt / NIGHT_FALL);
    }
    cards.step(dt, idle, idleSecs, counters());
    critters.step(dt, idle, idleSecs, allExhausted());
  }

  /** Rule 30: the tag stays while the figure acts, walks or speaks; leads always. */
  function tagStep(a: Actor, pose: Pose, dt: number): void {
    const acting =
      a.lead || a.mana || (a.bubble !== null && a.bubble.until > t) || pose === "walk" || pose === "carry" || pose === "work" || pose === "cheer" || pose === "think" || pose === "meditate";
    if (acting || t < a.enterAt) a.tagAt = t;
    const show = t - a.tagAt < TAG_HIDE_AFTER / pace;
    a.tagA = show ? Math.min(1, a.tagA + dt / TAG_FADE_IN) : Math.max(0, a.tagA - dt / TAG_FADE_OUT);
  }

  /** Rule 40: cuts a GitHub title to the width of the board. */
  function questTitle(title: string | undefined, number: number): string {
    const chars = [...(title ?? `PR #${number}`)];
    return chars.length > QUEST_TITLE_MAX ? `${chars.slice(0, QUEST_TITLE_MAX - 1).join("").trimEnd()}…` : chars.join("");
  }

  function setQuests(list: readonly { project: string; number: number; title: string; commits: number; ci: "green" | "red" | "running" | "none" }[]): void {
    quests = list.slice(0, QUESTS_MAX).map((q) => ({ project: q.project, number: q.number, title: questTitle(q.title, q.number), commits: q.commits, seal: q.ci }));
  }

  function questOf(project: string, number: number | undefined): (typeof quests)[number] | undefined {
    return number === undefined ? undefined : quests.find((q) => q.project === project && q.number === number && q.struckAt === undefined && q.closedAt === undefined);
  }

  /** Rule 41: replaces the set of apprentices; new places appear with a puff, places that went are gone. */
  function setApprentices(list: readonly { slot: number; color: string }[]): void {
    const keep = new Set(list.map((a) => a.slot));
    for (const s of [...apprentices.keys()]) if (!keep.has(s)) apprentices.delete(s);
    for (const a of list) {
      const have = apprentices.get(a.slot);
      if (have) have.color = a.color;
      else apprentices.set(a.slot, { color: a.color, bornAt: t });
    }
  }

  function apprenticeHand(slot: number): Point | null {
    const at = APPRENTICE_AT[slot];
    return apprentices.has(slot) && at ? { x: at.x, y: at.y - 12 } : null;
  }

  function apprenticeGesture(slot: number, kind: "sword" | "coin", to: Point): void {
    const a = apprentices.get(slot);
    if (a && !blocked()) a.gesture = { kind, at: t, toX: to.x, toY: to.y };
  }

  /** Rule 43: nothing big is going on: no ritual or its result, no demon, no chest, no result card, no pause. */
  function explainClear(): boolean {
    return !blocked() && runs.size === 0 && !finishing && ![...bosses.values()].some((b) => b.state !== "die") && !effects.some((f) => f.v.kind === "legendary") && cards.view() === null;
  }

  /** Rule 43: starts the card when it is due and the hall is quiet; withdraws it when something big begins. */
  function stepExplain(): void {
    if (!explain.on) return;
    if (explain.shown >= 0) {
      if (!explainClear()) {
        explain.shown = -1;
        explain.next = t + 20; // try again soon
      } else if (t - explain.shown >= EXPLAIN_SECONDS) {
        explain.shown = -1;
        explain.next = t + EXPLAIN_EVERY - EXPLAIN_SECONDS;
      }
      return;
    }
    if (t >= explain.next && explainClear()) {
      explain.shown = t;
      explain.current = explain.variant++ % strings.explain.variants.length;
      explain.next = Infinity;
    }
  }

  /** Rule 43: due again in `after` seconds (a resume or the first snapshot of a page). */
  function armExplain(after: number): void {
    if (explain.on && explain.shown < 0) explain.next = Math.min(explain.next, t + after);
  }

  /** Rule 37: ends the played result, drops runs that never got one. */
  function stepRitual(): void {
    quests = quests.filter((q) => (q.struckAt === undefined || t - q.struckAt < QUEST_STRIKE_SECONDS) && (q.closedAt === undefined || t - q.closedAt < QUEST_STRIKE_SECONDS));
    for (const a of apprentices.values()) if (a.gesture && t - a.gesture.at >= GESTURE_SECONDS[a.gesture.kind]) delete a.gesture;
    if (finishing && t - finishing.at >= (finishing.state === "win" ? WIN_SECONDS : finishing.state === "lose" ? LOSE_SECONDS : CANCEL_SECONDS)) finishing = null;
    for (const [id, r] of runs) if (t - r.startedAt > RITUAL_EXPIRE) runs.delete(id);
  }

  /** Rule 37: the newest run's lead walks to the circle and meditates. */
  function summon(project: string): void {
    const lead = [...actors.values()].find((a) => a.project === project && a.lead && !a.leaving);
    if (!lead) return;
    errand(lead, [
      makeLeg({ kind: "errand", station: "table", x: RITUAL_AT.x, y: RITUAL_AT.y, hold: RITUAL_HOLD, pose: "meditate" }),
      homeLeg(lead),
    ]);
  }

  /** The ritual the frame shows: the result being played, else the run that started first. */
  function ritualView(): RitualView | undefined {
    if (blocked()) return undefined;
    const base = { x: RITUAL_AT.x, y: RITUAL_AT.y };
    if (finishing) {
      return { ...base, state: finishing.state, age: t - finishing.at, elapsed: finishing.elapsed, done: finishing.done, total: finishing.total, green: finishing.green, red: finishing.red, queued: runs.size };
    }
    const ids = [...runs.keys()];
    const id = ids[0]; // the first started run is shown; the others wait as marks
    if (id === undefined) return undefined;
    const r = runs.get(id) as { project: string; startedAt: number; total: number; done: number };
    const tally = tallies.get(r.project) ?? { green: 0, red: 0 };
    return { ...base, state: "run", age: t - r.startedAt, elapsed: t - r.startedAt, done: r.done, total: r.total, green: tally.green, red: tally.red, queued: ids.length - 1 };
  }

  function step(dt: number): void {
    t += dt;
    stepRitual();
    stepExplain();
    // rule 32: the dimming and the chronicle start once the last figure has left
    closeT = isClosing() && actors.size === 0 ? (closeT < 0 ? 0 : closeT + dt) : -1;
    if (walkout.length > 0 && t >= nextWalk) {
      const a = actors.get(walkout.shift() as string);
      if (a && !a.leaving) leaveSilently(a);
      nextWalk = t + walkGap;
    }
    for (const a of actors.values()) {
      updateActor(a, dt);
      const { pose } = resolvePose(a);
      if (pose !== a.lastPose) {
        a.lastPose = pose;
        a.phaseT = 0;
      }
      tagStep(a, pose, dt);
      if (pose === "sleep") maybeDream(a);
      if (a.mana && pose === "sleep" && t >= a.manaSayAt) {
        say(a, pick(MANA_SAYS));
        a.manaSayAt = t + rng.range(18, 30);
      }
      a.phaseT += dt;
    }
    sendResidentsHome();
    if (exitQueue.length > 0 && t >= nextExit) {
      const key = exitQueue.shift() as string;
      const a = actors.get(key);
      if (a && !a.leaving) {
        leaveSilently(a);
        nextExit = t + EXIT_GAP;
      }
    }
    if (shared) {
      const decay = 0.5 ** (dt / (ACTIVITY_HALF_LIFE / pace));
      for (const pr of projects.values()) pr.activity *= decay;
    }
    stepLife(dt);
    if (!blocked()) stepBosses(dt);
    stepCamera();
    effects = effects.filter((f) => t - f.start < EFFECT_SECONDS[f.v.kind]);
    recomputeDrawn();
  }

  // ---------------------------------------------------------------- events

  /** Everybody cheers; in the shared hall only the project the news is about. */
  function cheerAll(forProject?: string): void {
    for (const a of actors.values()) {
      if (shared && forProject !== undefined && a.project !== forProject) continue;
      if (!a.leaving) a.cheerUntil = t + CHEER_SECONDS;
    }
  }

  /** A viewer cheered: idle, drawn figures cheer. At most once per 10 s, never while paused. */
  function viewerCheer(): void {
    if (blocked() || t - lastViewerCheer < VIEWER_CHEER_GAP) return;
    lastViewerCheer = t;
    recomputeDrawn();
    for (const a of actors.values()) {
      if (a.drawn && !a.leaving && a.open.size === 0) a.cheerUntil = t + CHEER_SECONDS;
    }
  }

  function leadsOf(session: string): Actor[] {
    const out: Actor[] = [];
    for (const a of actors.values()) if (a.lead && a.session === session) out.push(a);
    return out;
  }

  /** Where a snapshot agent stands: immediately at its place (rule 1). */
  function placeStatic(a: Actor, tool: ToolKind | undefined): void {
    let leg: Leg;
    if (tool) {
      const target: Target = { tool, file: null };
      leg = workLeg(a, target);
      a.lastTool = target;
      a.open.add(SNAPSHOT_CALL);
      leg.dwellUntil = t;
    } else if (a.lead) {
      leg = homeLeg(a);
    } else {
      const slot = claim(a, "table", false);
      leg = slot >= 0 ? sitLeg(slot) : restLeg(a);
      if (slot < 0) leg.slot = -1;
    }
    a.legs = [leg];
    a.settled = true;
    if (!leg.overflow) {
      a.x = leg.x;
      a.y = leg.y;
      leg.arrived = true;
      const cx = centerX(leg.station);
      if (Math.abs(cx - a.x) > 0.5) a.facing = cx > a.x ? 1 : -1;
    }
  }

  function applySnapshot(e: Extract<StreamEvent, { type: "snapshot" }>): void {
    delaySeconds = e.delay;
    // rules 40 and 41: the board and the apprentices are whole lists in every snapshot
    setQuests(e.quests ?? []);
    setApprentices(e.apprentices ?? []);
    if (!shared && project === null && e.projects[0]) project = e.projects[0].id;
    seedMemory();
    if (shared) {
      for (const p of e.projects) {
        const pr = projOf(p.id);
        pr.label = p.label;
        if (p.short !== undefined) pr.short = p.short;
        else delete pr.short;
        pr.goals = p.goals.map((g) => (g.due ? { text: g.text, due: g.due } : { text: g.text }));
      }
      goals = sharedGoals();
      for (const a of actors.values()) a.label = labelOf(a);
    }
    const info = shared ? undefined : e.projects.find((p) => p.id === project);
    if (info) {
      title = info.label;
      theme = info.theme;
      goals = info.goals.map((g) => (g.due ? { text: g.text, due: g.due } : { text: g.text }));
    }
    if (e.paused) {
      gate = true;
      if (!closing) clearHall();
      return;
    }
    gate = false;
    closing = false;
    if (blocked()) return;
    if (!explain.armed) {
      explain.armed = true;
      armExplain(3); // the first live snapshot of this page: tell a new viewer what this is
    }
    restoreDemons();

    const seen = new Set<string>();
    const idle = new Map<string, boolean>();
    const opening = reopen; // rule 32
    reopen = false;
    let walkers = 0;
    for (const s of e.sessions) {
      if (!shared && s.project !== project) continue;
      idle.set(s.session, s.state === "idle");
      for (const ag of s.agents) {
        const key = `${s.session}/${ag.agent}`;
        seen.add(key);
        const existing = actors.get(key);
        if (existing) {
          existing.model = ag.model;
          existing.kind = ag.kind;
          existing.label = labelOf(existing);
        } else {
          const a = createActor(s.session, ag.agent, s.project, { model: ag.model, kind: ag.kind, silent: true });
          placeStatic(a, ag.tool);
          const leg = a.legs[0];
          if (opening && leg && !leg.overflow) {
            // Rule 32: the doors open and the guild walks in, one after another.
            a.x = door.x;
            a.y = door.y;
            a.alpha = 0;
            a.enterAt = t + Math.min(DOOR_STAGGER_MAX, walkers * DOOR_STAGGER);
            leg.arrived = false;
            walkers++;
          }
        }
      }
    }
    for (const a of [...actors.values()]) if (!seen.has(a.key)) removeActor(a, false);
    sessionIdle.clear();
    for (const [k, v] of idle) sessionIdle.set(k, v);
    if (opening && walkers > 0) {
      addEffect({ kind: "doors", age: 0 });
      pushTicker(lastTs, strings.doorsOpen, "good");
    }
  }

  function apply(e: StreamEvent): void {
    lastTs = e.ts;
    if (e.type === "gate.paused") {
      gate = true;
      closing = e.reason === "closing";
      if (closing) startWalkout();
      else clearHall();
      return;
    }
    if (e.type === "gate.resumed") {
      closing = false;
      reopen = true; // wait for the snapshot, then open the doors (rule 32)
      armExplain(8); // a stream start: after the doors
      return;
    }
    if (e.type === "viewer.cheered") {
      viewerCheer();
      return;
    }
    if (e.type === "viewer.attacked") {
      viewerAttack(e.slot);
      return;
    }
    if (e.type === "viewers.present") {
      setApprentices(e.apprentices);
      return;
    }
    if (e.type === "viewer.bet") {
      apprenticeGesture(e.slot, "coin", { x: RITUAL_AT.x - 80, y: RITUAL_AT.y - 8 });
      return;
    }
    if (e.type === "snapshot") {
      applySnapshot(e);
      return;
    }
    if (shared) {
      const pr = projOf(e.project);
      pr.activity += ACTIVITY_WEIGHT[e.type] ?? 0;
    } else if (project === null) {
      project = e.project;
      seedMemory();
    } else if (e.project !== project) return;
    if (blocked()) return;
    // Rule 27: the next event of a session wakes its sleeping figures.
    if ("session" in e && e.type !== "session.idle" && e.type !== "session.ended" && e.type !== "session.exhausted") {
      for (const a of actors.values()) if (a.session === e.session && a.sleep === "session") wake(a);
      // Rule 28: the first normal event ends the exhausted state.
      if (exhausted.has(e.session)) endExhausted(e.session, e.ts, e.project);
    }

    switch (e.type) {
      case "session.started": {
        sessionIdle.set(e.session, false);
        if (!actors.has(`${e.session}/lead`)) createActor(e.session, "lead", e.project);
        break;
      }
      case "session.exhausted": {
        if (exhausted.has(e.session)) break;
        if (!sessionIdle.has(e.session)) sessionIdle.set(e.session, false);
        exhausted.add(e.session);
        pushTicker(e.ts, strings.exhausted(projectLabel(e.project)), "bad", e.project);
        const lead = actors.get(`${e.session}/lead`) ?? createActor(e.session, "lead", e.project);
        lead.mana = true;
        lead.manaSayAt = t + MANA_SAY_FIRST;
        lead.pending = null;
        fallAsleep(lead, "mana");
        const first = exitQueue.length === 0;
        for (const a of actors.values()) if (a.session === e.session && !a.lead && !a.leaving) exitQueue.push(a.key);
        if (first) nextExit = t;
        break;
      }
      case "session.idle":
        sessionIdle.set(e.session, true);
        for (const a of actors.values()) if (a.session === e.session && !a.leaving && !a.mana) fallAsleep(a, "session");
        break;
      case "session.active":
        sessionIdle.set(e.session, false);
        break;
      case "session.ended": {
        for (const a of actors.values()) if (a.session === e.session && !a.leaving) leaveSilently(a);
        sessionIdle.delete(e.session);
        exhausted.delete(e.session);
        break;
      }
      case "order.received": {
        addEffect({ kind: "order", age: 0 });
        notes = Math.min(NOTES_MAX, notes + 1);
        pushTicker(e.ts, strings.order, "plain", e.project);
        const board = slotAt("board", 0);
        for (const lead of leadsOf(e.session)) {
          errand(lead, [
            makeLeg({ kind: "errand", station: "board", x: board.x, y: board.y, hold: BOARD_SECONDS }),
            homeLeg(lead),
          ]);
        }
        break;
      }
      case "agent.spawned": {
        const existing = actors.get(`${e.session}/${e.agent}`);
        const a = existing ?? createActor(e.session, e.agent, e.project, { model: e.model, kind: e.kind });
        if (existing) {
          existing.model = e.model;
          existing.kind = e.kind;
          existing.label = labelOf(existing);
        } else if (e.parent && !a.lead) {
          spawnTimes = spawnTimes.filter((x) => t - x <= HANDOVER_WINDOW);
          if (spawnTimes.length < HANDOVER_MAX) {
            const p = reportPoint(a);
            a.legs = [
              makeLeg({
                kind: "errand",
                station: "desk",
                x: p.x,
                y: p.y,
                hold: CARRY_SECONDS,
                pose: "carry",
                item: "scroll",
                carryAfter: true,
              }),
            ];
          }
          spawnTimes.push(t);
        }
        touch(a);
        break;
      }
      case "agent.finished": {
        const a = actors.get(`${e.session}/${e.agent}`);
        if (!a || a.leaving) break;
        touch(a);
        pushTicker(e.ts, e.ok === false ? strings.finishedFail(rankName(a)) : strings.finishedOk(rankName(a)), e.ok === false ? "bad" : "plain", e.project);
        finishAgent(a, e.ok);
        break;
      }
      case "tool.started": {
        const a = getActor(e.session, e.agent, e.project);
        touch(a);
        if (a.leaving) break;
        a.open.add(e.call);
        critters.toolStarted();
        startTool(a, { tool: e.tool, file: e.file ?? null });
        agentHit(a, e.project); // rule 33
        countDeed(a); // rule 35
        if (e.file && t - lastFileLine >= FILE_LINE_GAP) {
          lastFileLine = t;
          pushTicker(e.ts, strings.working(rankName(a), e.file), "plain", e.project);
        }
        break;
      }
      case "tool.finished": {
        counts.deeds++;
        deedsByProject.set(e.project, (deedsByProject.get(e.project) ?? 0) + 1);
        const a = actors.get(`${e.session}/${e.agent}`);
        if (!a) break;
        const stat = deedsByAgent.get(a.key);
        if (stat) {
          stat.n++;
          stat.label = a.label;
        } else if (deedsByAgent.size < 500) deedsByAgent.set(a.key, { label: a.label, lead: a.lead, n: 1 });
        touch(a);
        if (!a.open.delete(e.call)) a.open.delete(SNAPSHOT_CALL);
        if (e.ok === false && !a.leaving) setBubble(a, { kind: "fail" }, FAIL_BUBBLE, RANK_RESULT);
        break;
      }
      case "thinking": {
        const a = getActor(e.session, e.agent, e.project);
        touch(a);
        if (a.leaving) break;
        const seconds = Math.min(THINK_MAX, Math.max(THINK_MIN, (e.ms ?? THINK_DEFAULT * 1000) / 1000));
        a.thinkUntil = t + seconds;
        a.idleFor = 0;
        if (!(rng.int(3) === 0 && say(a, pick(SAY.thought)))) setBubble(a, { kind: "think" }, seconds, RANK_THINK);
        break;
      }
      case "message.sent": {
        const from = actors.get(`${e.session}/${e.from}`);
        if (!from) break;
        touch(from);
        recomputeDrawn();
        if (!from.drawn) break;
        const to = e.to ? actors.get(`${e.session}/${e.to}`) : undefined;
        if (to) touch(to);
        if (to && to.drawn) say(to, pick(SAY.message));
        const dest = to && to.drawn ? { x: to.x, y: to.y } : { x: door.x, y: door.y };
        addEffect({ kind: "courier", age: 0, fromX: from.x, fromY: from.y, toX: dest.x, toY: dest.y });
        break;
      }
      case "context.compacted": {
        pushTicker(e.ts, strings.compacted, "plain", e.project);
        for (const lead of leadsOf(e.session)) {
          const p = homeFor(lead);
          errand(lead, [
            makeLeg({ kind: "errand", station: "desk", x: p.x, y: p.y, hold: MEDITATE_SECONDS, pose: "meditate" }),
          ]);
        }
        break;
      }
      case "commit.pushed":
        counts.commits += e.count;
        if (e.night) {
          // rule 42: night shift: the owl lands, the moon rises larger
          addEffect({ kind: "nightshift", age: 0 });
          pushTicker(e.ts, strings.nightShift(bossLabel(e.project)), "plain", e.project);
        }
        addEffect({ kind: "cart", age: 0, label: strings.cartCommits(e.count) });
        pushTicker(e.ts, strings.pushed(e.count, e.branch), "plain", e.project);
        commitJoke(e.project);
        break;
      case "pr.opened":
        addEffect({ kind: "cart", age: 0, label: strings.prLabel(e.number) });
        pushTicker(e.ts, strings.prOpened(e.number, e.title), "plain", e.project);
        // rule 40: a new slip on the board, at the front; the oldest drops off when there are more than four
        quests = [{ project: e.project, number: e.number, title: questTitle(e.title, e.number), commits: 1, seal: "none" as const }, ...quests.filter((q) => !(q.project === e.project && q.number === e.number))].slice(0, QUESTS_MAX);
        break;
      case "pr.closed": {
        // rule 40: closed without a merge: the slip leaves quietly (no gold, no check, no cheer)
        const q = questOf(e.project, e.number);
        if (q) q.closedAt = t;
        break;
      }
      case "quest.commits": {
        const q = questOf(e.project, e.number);
        if (q) q.commits = e.commits;
        break;
      }
      case "pr.merged":
        {
          // rule 40: the quest is struck off the board
          const q = questOf(e.project, e.number);
          if (q) q.struckAt = t;
        }
        counts.prs++;
        trophies++;
        if ((e.additions ?? 0) + (e.deletions ?? 0) > LEGENDARY_LINES) {
          // rule 42: a legendary find: a golden chest opens in the middle of the hall (instead of the plain chest at the gate)
          addEffect({ kind: "legendary", age: 0 });
          pushTicker(e.ts, strings.legendary(bossLabel(e.project)), "good", e.project);
          requestCamera(() => null, { x: 320, y: 232 }, 2);
        } else {
          addEffect({ kind: "chest", age: 0, label: strings.prLabel(e.number) });
          requestCamera(() => null, { x: PROPS.chest.x, y: PROPS.chest.y - 14 }); // rule 34
        }
        {
          const info = { number: e.number, title: e.title, additions: e.additions, deletions: e.deletions, files: e.files };
          const who_ = who(e.project);
          // rule 42: the result card waits until the chest has had its moment
          if ((e.additions ?? 0) + (e.deletions ?? 0) > LEGENDARY_LINES) later.push({ at: t + LEGENDARY_CARD_DELAY, run: () => cards.merged(info, who_) });
          else cards.merged(info, who_);
        }
        pushTicker(e.ts, strings.prMerged(e.number, e.title), "good", e.project);
        cheerAll(e.project);
        break;
      case "ci.started": {
        const sealed = questOf(e.project, e.pr);
        if (sealed) sealed.seal = "running"; // rule 40
        // rule 37: the ritual begins; a repeated start of the same run only starts it over
        const key = runKey(e.project, e.run);
        runs.delete(key);
        runs.set(key, { project: e.project, startedAt: t, total: e.total ?? 0, done: 0 });
        clearForBoss(); // figures resting at the props of the circle step aside (rule 37)
        pushTicker(e.ts, strings.ritualBegins(bossLabel(e.project)), "plain", e.project);
        summon(e.project);
        break;
      }
      case "ci.progress": {
        // only the run it belongs to moves its runes (another workflow of the project leaves this circle alone)
        const key = runKey(e.project, e.run);
        const r = runs.get(key) ?? { project: e.project, startedAt: t, total: 0, done: 0 };
        r.total = e.total;
        r.done = Math.min(e.done, e.total);
        if (!runs.has(key)) runs.set(key, r);
        break;
      }
      case "ci.cancelled": {
        // rule 37: the run ended without a result; the circle goes out quietly (no demon, no cheer, no ticker)
        const key = runKey(e.project, e.run);
        const run = runs.get(key);
        if (!run) break;
        const ids = [...runs.keys()];
        const shown = ids[0] === key && !finishing;
        const tally = tallies.get(e.project) ?? { green: 0, red: 0 };
        runs.delete(key);
        if (![...runs.values()].some((o) => o.project === e.project)) tallies.delete(e.project);
        if (shown) finishing = { state: "cancel", at: t, elapsed: t - run.startedAt, done: run.done, total: run.total, green: tally.green, red: tally.red };
        break;
      }
      case "bet.tally":
        tallies.set(e.project, { green: e.green, red: e.red });
        break;
      case "ci.finished": {
        const sealed = questOf(e.project, e.pr);
        if (sealed) sealed.seal = e.ok ? "green" : "red"; // rule 40
        // rule 42: five green runs in a row in one project, no red between, hang a glory banner
        if (e.ok) {
          const n = (greenRun.get(e.project) ?? 0) + 1;
          greenRun.set(e.project, n);
          if (n % STREAK_RUNS === 0) {
            streak = { label: bossLabel(e.project), count: n, at: t };
            pushTicker(e.ts, strings.streak(n, bossLabel(e.project)), "good", e.project);
          }
        } else greenRun.set(e.project, 0);
        // rule 37: resolve the ritual of this run, then the demon (rule 33)
        // a result ends only the circle of its own run: a green run of another branch or workflow does not
        const key = runKey(e.project, e.run);
        const run = runs.get(key);
        let fromCircle = false;
        if (run) {
          const ids = [...runs.keys()];
          const shown = ids[0] === key && !finishing;
          const tally = tallies.get(e.project) ?? { green: 0, red: 0 };
          runs.delete(key);
          if (![...runs.values()].some((o) => o.project === e.project)) tallies.delete(e.project);
          if (shown) {
            finishing = { state: e.ok ? "win" : "lose", at: t, elapsed: t - run.startedAt, done: e.ok ? run.total : run.done, total: run.total, green: tally.green, red: tally.red };
            fromCircle = !e.ok;
          }
        }
        // rule 33: the ticker tells of the demon instead of the bare CI result
        let line: string;
        let icon: TickerLine["icon"];
        if (e.ok) {
          addEffect({ kind: "fanfare", age: 0 });
          cheerAll(e.project);
          const slain = slayBoss(e.project);
          line = slain ? strings.bossSlain(bossLabel(e.project)) : strings.ciOk;
          if (slain) icon = "swords";
        } else {
          addEffect({ kind: "alarm", age: 0 });
          cards.ciFailed(e.pr, who(e.project));
          if (fromCircle) later.push({ at: t + LEAP_DELAY, run: () => spawnBoss(e.project, undefined, RITUAL_AT) });
          else spawnBoss(e.project);
          line = strings.bossArrived(bossLabel(e.project));
          icon = "demon";
        }
        pushTicker(e.ts, line, e.ok ? "good" : "bad", e.project, icon);
        break;
      }
    }
  }

  /** Whose result a card is about (shared hall only). */
  function who(id: string): { team: number; label: string } | undefined {
    if (!shared) return undefined;
    const pr = projOf(id);
    return { team: pr.team, label: pr.label || pr.id };
  }

  function setLink(next: LinkStatus): void {
    link = next;
    if (next === "offline") clearHall(false); // a lost connection (a deploy) is no pause: nothing swings open when it comes back
    else if (next === "paused" && !closing) clearHall();
  }

  // ------------------------------------------------------------------ view

  function roster(): RosterEntry[] {
    const present = new Map<string, number>();
    for (const a of actors.values()) if (!a.leaving) present.set(a.project, (present.get(a.project) ?? 0) + 1);
    return [...projects.values()].map((pr) => ({
      team: pr.team,
      label: pr.label || pr.id,
      ...(pr.short !== undefined ? { short: pr.short } : {}),
      level: blocked() ? 0 : activityLevel(pr.activity),
      agents: present.get(pr.id) ?? 0,
    }));
  }

  /** Rule 31: real lines; in a quiet phase a fixed tip line on top, rotating every 20 s. */
  function tickerLines(): TickerLine[] {
    const quietFor = t - lastRealLine;
    const real = ticker.map((l) => ({ ...l }));
    if (real.length > 0 && quietFor < TIP_EVERY / pace) return real;
    const k = Math.max(0, Math.floor(quietFor / (TIP_EVERY / pace)) - (real.length > 0 ? 1 : 0));
    return [{ time: clock(lastTs), text: tipText(k), tone: "plain" as const }, ...real].slice(0, TICKER_MAX);
  }

  /** Rule 31: command, joke, number of the day, in turn. No text from the session. */
  function tipText(k: number): string {
    const idx = Math.floor(k / 3);
    switch (k % 3) {
      case 0:
        return strings.tips.commands[idx % strings.tips.commands.length] as string;
      case 1:
        return COMMIT_JOKES_SHORT[hash(`${seed}/tip/${idx}`) % COMMIT_JOKES_SHORT.length] as string;
      default: {
        const numbers = [
          [counts.deeds, strings.tips.deeds],
          [counts.commits, strings.tips.commits],
          [counts.prs, strings.tips.prs],
        ] as const;
        for (let j = 0; j < numbers.length; j++) {
          const [n, text] = numbers[(idx + j) % numbers.length] as (typeof numbers)[number];
          if (n > 0) return text(n);
        }
        return strings.tips.none;
      }
    }
  }

  /** Rule 32: the chronicle of the day, from the Stage's own counters. Null when nothing happened. */
  function chronicleCard(): CardView | null {
    if (counts.deeds + counts.commits + counts.prs === 0 || closeT < 0) return null;
    const lines: string[] = [];
    let best: [string, number] | null = null;
    for (const [id, n] of deedsByProject) if (!best || n > best[1]) best = [id, n];
    if (best) lines.push(strings.chronicle.busiest(projectLabel(best[0])));
    let hero: { label: string; lead: boolean; n: number } | null = null;
    for (const st of deedsByAgent.values()) {
      if (!hero || (hero.lead && !st.lead) || (hero.lead === st.lead && st.n > hero.n)) hero = st;
    }
    if (hero) lines.push(strings.chronicle.hero(hero.label));
    return {
      kind: "chronicle",
      age: closeT,
      seconds: CHRONICLE_FOREVER,
      heading: strings.card.chronicle,
      stats: [
        { label: strings.chronicle.prs, value: String(counts.prs) },
        { label: strings.chronicle.deeds, value: String(counts.deeds) },
        { label: strings.chronicle.commits, value: String(counts.commits) },
      ],
      ...(lines.length > 0 ? { lines } : {}),
    };
  }

  function view(): FrameView {
    recomputeDrawn();
    critters.ensure();
    const stations = {} as Record<StationId, StationView>;
    for (const id of Object.keys(STATIONS) as StationId[]) stations[id] = { active: 0, overflow: 0 };
    const out: ActorView[] = [];
    for (const a of actors.values()) {
      const leg = a.legs[0];
      if (leg && leg.overflow) {
        stations[leg.station].overflow++;
        continue;
      }
      if (!a.drawn) continue;
      if (leg && leg.kind === "work" && leg.arrived) stations[leg.station].active++;
      const { pose, item } = resolvePose(a);
      // rule 33: startled by the demon: a quick hop away and back
      const hu = (t - a.hopAt) / 0.5;
      const hopS = hu >= 0 && hu < 1 ? Math.sin(hu * Math.PI) : 0;
      const hopX = a.hopDir * 10 * hopS;
      const hopY = -7 * hopS;
      const bubble: Bubble | null =
        a.bubble && a.bubble.until > t ? ({ ...a.bubble.b } as Bubble) : a.mana ? { kind: "mana" } : null;
      out.push({
        id: a.key,
        label: a.label,
        lead: a.lead,
        look: { model: a.model, kind: a.kind, variant: a.variant },
        ...(shared ? { team: projOf(a.project).team } : {}),
        x: a.x + hopX,
        y: a.y + hopY,
        facing: a.facing,
        pose,
        phase: (a.phaseT / poseSeconds(pose)) % 1,
        item,
        bubble,
        alpha: a.alpha,
        tagAlpha: a.tagA,
        ...(!a.lead && rankFor(deedsOf.get(a.key) ?? 0) > 0 ? { rank: rankFor(deedsOf.get(a.key) ?? 0) as 1 | 2 | 3 | 4 } : {}),
      });
    }
    const bossViews: BossView[] = [];
    if (!blocked()) {
      for (const b of bosses.values()) {
        const since = t - b.hitAt;
        bossViews.push({
          id: b.id,
          ...(b.team !== undefined ? { team: b.team } : {}),
          label: bossLabel(b.id),
          x: b.x,
          y: b.y - (b.leapAt !== undefined && t - b.leapAt < LEAP_SECONDS ? Math.sin(((t - b.leapAt) / LEAP_SECONDS) * Math.PI) * LEAP_HEIGHT : 0),
          facing: b.facing,
          state: b.state,
          age: t - b.stateAt,
          shake: Math.max(0, 1 - since / 0.4),
          sinceHit: Math.min(NO_HIT, since),
          hp: b.state === "die" ? 0 : b.hp / BOSS_HP,
          phase: ((t - b.bornAt) / (b.state === "arrive" || b.moving ? 0.6 : 1.2)) % 1,
          ...(b.moving ? { walking: true } : {}),
          ...(b.roarUntil > t && b.state === "fight" ? { roaring: true } : {}),
          ...(growStage(t - b.redAt) >= 1 ? { grow: GROW_SCALE, aura: [0, 0.4, 0.7, 1][growStage(t - b.redAt)] as number } : {}),
        });
      }
    }
    // rule 33, "the demon grows": the oldest live demon sets the mood of the hall
    let gloom: HallView["gloom"];
    let oldest: Boss | null = null;
    if (!blocked()) for (const b of bosses.values()) if (b.state !== "die" && (!oldest || b.redAt < oldest.redAt)) oldest = b;
    if (oldest && t - oldest.redAt >= GROW_AT[1]) {
      const age = t - oldest.redAt;
      const ember = age >= GROW_AT[2] ? Math.min(1, (age - GROW_AT[2]) / EMBER_RAMP) : 0;
      gloom = { x: oldest.x, candles: Math.min(CANDLES_IN_HALL, 1 + Math.floor((age - GROW_AT[1]) / CANDLE_STEP)), hearth: ember, dim: GLOOM_DIM * ember };
    }
    const relight = !blocked() && relightAt >= 0 && t - relightAt < RELIGHT_SECONDS ? (t - relightAt) / RELIGHT_SECONDS : undefined;
    // rule 40: the quests of this hall (every project in the shared hall); a merged one shows its strike age
    const boardQuests: QuestView[] = blocked()
      ? []
      : quests
          .filter((q) => shared || q.project === project)
          .map((q) => ({ title: q.title, notches: Math.min(8, q.commits), seal: q.seal, ...(q.struckAt !== undefined ? { struck: t - q.struckAt } : {}), ...(q.closedAt !== undefined ? { closed: t - q.closedAt } : {}) }));
    // rule 41: the apprentices at the edge of the hall
    const apprenticeViews: ApprenticeView[] = blocked()
      ? []
      : [...apprentices].sort((a, b) => a[0] - b[0]).map(([slot, a]) => {
          const at = (APPRENTICE_AT[slot] ?? APPRENTICE_AT[0]) as Point;
          const g = a.gesture;
          return {
            slot,
            x: at.x,
            y: at.y,
            facing: g ? (g.toX < at.x ? -1 : 1) : slot < 4 ? 1 : -1,
            color: a.color,
            phase: ((t + slot * 0.37) % 1.4) / 1.4,
            age: t - a.bornAt,
            ...(g ? { gesture: { kind: g.kind, age: t - g.at, toX: g.toX, toY: g.toY } } : {}),
          } as ApprenticeView;
        });
    const camera = cameraView();
    const pause: HallView["pause"] = !blocked() ? undefined : status() === "offline" ? "away" : closing ? (closeT >= 0 ? "closing" : undefined) : "break";
    return {
      t,
      // The board shows the goals from the config plus the orders that came in.
      hall: {
        theme,
        stations,
        trophies,
        notes: Math.min(NOTES_MAX, goals.length + notes),
        idle: hallIdle(),
        night,
        ...(pause ? { pause } : {}),
        ...(pause === "closing" ? { dim: Math.min(1, Math.max(0, closeT) / DIM_SECONDS) } : {}),
        ...(gloom ? { gloom } : {}),
        ...(boardQuests.length > 0 ? { quests: boardQuests } : {}),
        ...(streak && !blocked() && t - streak.at < STREAK_SECONDS ? { streak: { label: streak.label, count: streak.count, age: t - streak.at } } : {}),
        ...(relight !== undefined ? { relight } : {}),
      },
      actors: out,
      critters: critters.view(night, blocked()),
      card: pause === "closing" ? chronicleCard() : cards.view(),
      ...(bossViews.length > 0 ? { bosses: bossViews } : {}),
      ...(ritualView() ? { ritual: ritualView() as RitualView } : {}),
      ...(apprenticeViews.length > 0 ? { apprentices: apprenticeViews } : {}),
      ...(camera && !blocked() ? { camera } : {}),
      effects: effects.map((f) => ({ ...f.v, age: t - f.start }) as EffectView),
      hud: {
        title,
        goals: goals.map((g) => ({ ...g })),
        status: status(),
        ...(delaySeconds !== undefined ? { delaySeconds } : {}),
        ticker: pause || isClosing() ? [{ time: clock(lastTs), text: isClosing() ? strings.closed : strings.paused, tone: "plain" }] : tickerLines(),
        counters: counters(),
        crowd,
        ...(shared ? { roster: roster() } : {}),
        ...(explain.shown >= 0 && !blocked() ? { explain: { variant: explain.current, age: t - explain.shown, seconds: EXPLAIN_SECONDS } } : {}),
      },
    };
  }

  function memory(): StageMemory | null {
    if (shared ? projects.size === 0 : project === null) return null;
    const live: { project: string; hp: number; age?: number }[] = [...bosses.values()].filter((b) => b.state !== "die").map((b) => ({ project: b.id, hp: Math.min(BOSS_HP, Math.max(1, Math.round(b.hp))), age: Math.min(BOSS_AGE_MAX, Math.max(0, Math.round(t - b.redAt))) }));
    // a demon still waiting for its snapshot after a reload must not be lost on the next save
    for (const r of restoreBosses) if (!live.some((l) => l.project === r.project)) live.push({ ...r });
    const top = [...deedsOf.entries()].sort((p, q) => q[1] - p[1] || (p[0] < q[0] ? -1 : 1)).slice(0, DEEDS_KEEP);
    return {
      version: 1,
      project: shared ? "*" : (project as string),
      counters: [counts.deeds, counts.agents, counts.commits, counts.prs],
      trophies,
      notes,
      ...(live.length > 0 ? { bosses: live } : {}),
      ...(top.length > 0 ? { deeds: top } : {}),
    };
  }

  return { apply, setLink, step, view, memory };
};
