/**
 * The stage: validated stream events in, FrameView out. Pure logic, no DOM.
 * The rules are numbered like section 4 of docs/m2-renderer.md.
 */
import type { AgentKind, ModelFamily, StreamEvent, ToolKind } from "../../../src/events.ts";
import { CYCLE_SECONDS } from "../art/sprites.ts";
import { FLOOR_BOTTOM, FLOOR_TOP, REST, STATIONS, W, WALK_SPEED } from "../layout.ts";
import type { Point } from "../layout.ts";
import type {
  ActorView,
  Bubble,
  EffectView,
  FrameView,
  ItemId,
  LinkStatus,
  Pose,
  StationId,
  StationView,
  TickerLine,
} from "../view.ts";
import { EFFECT_SECONDS, ITEM_FOR_TOOL, STATION_FOR_TOOL } from "../view.ts";
import type { CreateStage, Stage, StageMemory, StageOptions } from "./api.ts";
import { createCards } from "./cards.ts";
import { createCritters } from "./critters.ts";
import { createRng } from "./rng.ts";
import { CLASS_BY_KIND, CLASS_UNKNOWN, NAMES, SAY, clock, hash, strings } from "./strings.ts";

const MIN_DWELL = 3;
const FILE_BUBBLE = 2.5;
const SAY_SECONDS = 2.5;
const SAY_GAP = 6;
const SAY_MAX = 3;
/** Bubble rank: think < say < file < ok/fail. */
const RANK_THINK = 1;
const RANK_SAY = 2;
const RANK_FILE = 3;
const RANK_RESULT = 4;
const FAIL_BUBBLE = 1;
const THINK_MIN = 1.5;
const THINK_MAX = 4;
const THINK_DEFAULT = 2;
const IDLE_WAIT = 2;
const CARRY_SECONDS = 0.6;
const HANDOVER_WINDOW = 2;
const HANDOVER_MAX = 3;
const MAX_DRAWN = 16;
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
  session: string;
  agent: string;
  label: string;
  /** Fixed first name from the list in strings.ts (rule 25). */
  name: string;
  lastSay: number;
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

interface Fx {
  start: number;
  v: EffectView;
}

/** A memory is only trusted when every number is in range. */
function validMemory(m: StageMemory | undefined): m is StageMemory {
  if (!m || typeof m !== "object" || m.version !== 1 || typeof m.project !== "string") return false;
  const whole = (n: unknown, max = Infinity): boolean => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= max;
  return Array.isArray(m.counters) && m.counters.length === 4 && m.counters.every((n) => whole(n)) && whole(m.trophies) && whole(m.notes, NOTES_MAX);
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
  const rng = createRng(seed);
  const door = slotAt("door", 0);

  let t = 0;
  let lastTs = 0;
  let project: string | null = options.project ?? null;
  let link: LinkStatus = "live";
  let gate = false;
  let delaySeconds: number | undefined;

  let title = "";
  let goals: { text: string; due?: string }[] = [];
  let theme = "forge";

  const actors = new Map<string, Actor>();
  const claims = new Map<string, string>();
  const sessionIdle = new Map<string, boolean>();
  let effects: Fx[] = [];
  let spawnTimes: number[] = [];
  let ticker: TickerLine[] = [];
  let lastFileLine = -Infinity;
  let trophies = 0;
  let notes = 0;
  let crowd = 0;
  const counts = { deeds: 0, agents: 0, commits: 0, prs: 0 };
  let pendingMemory: StageMemory | null = validMemory(options.memory) ? options.memory : null;

  /** Takes the remembered numbers once, as soon as the project is known. */
  function seedMemory(): void {
    if (!pendingMemory || project === null) return;
    const m = pendingMemory;
    pendingMemory = null;
    if (m.project !== project) return;
    [counts.deeds, counts.agents, counts.commits, counts.prs] = m.counters as [number, number, number, number];
    trophies = m.trophies;
    notes = m.notes;
  }
  seedMemory();

  let night = 0;
  let lastViewerCheer = -Infinity;
  /** Seconds the hall has been at rest (rule 15 `hall.idle`); 0 while it works. */
  let idleSecs = 0;
  const cards = createCards(pace);
  const critters = createCritters(rng, pace, (x, y) => addEffect({ kind: "poof", age: 0, x, y }));
  critters.ensure();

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

  function blocked(): boolean {
    const s = status();
    return s === "paused" || s === "offline";
  }

  function hallIdle(): boolean {
    if (sessionIdle.size === 0) return false;
    for (const idle of sessionIdle.values()) if (!idle) return false;
    return true;
  }

  function pushTicker(ts: number, text: string, tone: TickerLine["tone"] = "plain"): void {
    ticker.unshift({ time: clock(ts), text, tone });
    if (ticker.length > TICKER_MAX) ticker.length = TICKER_MAX;
  }

  function addEffect(v: EffectView): void {
    effects.push({ start: t, v });
  }

  function clearHall(): void {
    actors.clear();
    claims.clear();
    sessionIdle.clear();
    effects = [];
    spawnTimes = [];
    cards.clear();
    critters.clear();
    idleSecs = 0;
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

  function homeLeg(): Leg {
    const p = slotAt("desk", 0);
    return makeLeg({ kind: "idle", station: "desk", x: p.x, y: p.y, hold: Infinity });
  }

  /** Rule 7: a free REST point, else stay where the agent is. */
  function restLeg(a: Actor): Leg {
    for (let i = 0; i < REST.length; i++) {
      const k = `rest:${i}`;
      if (!claims.has(k)) {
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
    opts: { model?: ModelFamily; kind?: AgentKind; silent?: boolean } = {},
  ): Actor {
    const lead = agent === "lead";
    const model = opts.model ?? modelOfRef(agent);
    const a: Actor = {
      key: `${session}/${agent}`,
      session,
      agent,
      label: "",
      name: "",
      lastSay: -Infinity,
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
    a.label = labelOf(a);
    actors.set(a.key, a);
    if (!sessionIdle.has(session)) sessionIdle.set(session, false);
    counts.agents++;
    if (!opts.silent) {
      addEffect({ kind: "poof", age: 0, x: door.x, y: door.y });
      if (!lead) {
        pushTicker(lastTs, strings.joined(rankName(a)));
        say(a, pick(SAY.greeting));
      }
    }
    return a;
  }

  function labelOf(a: Actor): string {
    if (a.lead) return strings.lead;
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
  function say(a: Actor, text: string): boolean {
    if (t - a.lastSay < SAY_GAP) return false;
    if (a.bubble && a.bubble.until > t && a.bubble.rank > RANK_SAY) return false;
    let active = 0;
    for (const o of actors.values()) if (o.bubble && o.bubble.b.kind === "say" && o.bubble.until > t) active++;
    if (active >= SAY_MAX && !(a.bubble && a.bubble.b.kind === "say" && a.bubble.until > t)) return false;
    a.lastSay = t;
    a.bubble = { b: { kind: "say", text }, until: t + SAY_SECONDS, rank: RANK_SAY };
    return true;
  }

  function sayForTool(a: Actor, tool: ToolKind): void {
    say(a, a.lead && tool === "delegate" ? pick(SAY.leadDelegates) : pick(SAY.tool[tool]));
  }

  function getActor(session: string, agent: string): Actor {
    return actors.get(`${session}/${agent}`) ?? createActor(session, agent);
  }

  function removeActor(a: Actor, withPoof: boolean): void {
    release(a);
    actors.delete(a.key);
    if (withPoof) addEffect({ kind: "poof", age: 0, x: door.x, y: door.y });
  }

  function leaveSilently(a: Actor): void {
    a.leaving = true;
    a.pending = null;
    setLegs(a, () => [exitLeg()]);
  }

  function finishAgent(a: Actor, ok: boolean | null): void {
    const p = slotAt("desk", 1);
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
    // Rule 10: silent departure.
    if (!a.leaving) {
      if (a.lead) {
        if (t - a.lastEvent > EXPIRE_OPEN / pace) leaveSilently(a);
      } else if (!a.resident) {
        const limit = (a.open.size > 0 ? EXPIRE_OPEN : EXPIRE_IDLE) / pace;
        if (t - a.lastEvent > limit) makeResident(a);
      }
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
    if (a.lead) a.legs = [homeLeg()];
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
    candidates.forEach((a, i) => {
      a.drawn = i < MAX_DRAWN;
    });
    crowd = Math.max(0, candidates.length - MAX_DRAWN);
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
    if (blocked()) return;
    const idle = hallIdle();
    idleSecs = idle ? idleSecs + dt : 0;
    if (idle) {
      if (idleSecs >= NIGHT_START / pace) night = Math.min(1, night + (dt * pace) / NIGHT_RISE);
    } else {
      night = Math.max(0, night - dt / NIGHT_FALL);
    }
    cards.step(dt, idle, idleSecs, counters());
    critters.step(dt, idle, idleSecs);
  }

  function step(dt: number): void {
    t += dt;
    for (const a of actors.values()) {
      updateActor(a, dt);
      const { pose } = resolvePose(a);
      if (pose !== a.lastPose) {
        a.lastPose = pose;
        a.phaseT = 0;
      }
      a.phaseT += dt;
    }
    sendResidentsHome();
    stepLife(dt);
    effects = effects.filter((f) => t - f.start < EFFECT_SECONDS[f.v.kind]);
    recomputeDrawn();
  }

  // ---------------------------------------------------------------- events

  function cheerAll(): void {
    for (const a of actors.values()) if (!a.leaving) a.cheerUntil = t + CHEER_SECONDS;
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
      leg = homeLeg();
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
    if (project === null && e.projects[0]) project = e.projects[0].id;
    seedMemory();
    const info = e.projects.find((p) => p.id === project);
    if (info) {
      title = info.label;
      theme = info.theme;
      goals = info.goals.map((g) => (g.due ? { text: g.text, due: g.due } : { text: g.text }));
    }
    if (e.paused) {
      gate = true;
      clearHall();
      return;
    }
    gate = false;
    if (blocked()) return;

    const seen = new Set<string>();
    const idle = new Map<string, boolean>();
    for (const s of e.sessions) {
      if (s.project !== project) continue;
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
          const a = createActor(s.session, ag.agent, { model: ag.model, kind: ag.kind, silent: true });
          placeStatic(a, ag.tool);
        }
      }
    }
    for (const a of [...actors.values()]) if (!seen.has(a.key)) removeActor(a, false);
    sessionIdle.clear();
    for (const [k, v] of idle) sessionIdle.set(k, v);
  }

  function apply(e: StreamEvent): void {
    lastTs = e.ts;
    if (e.type === "gate.paused") {
      gate = true;
      clearHall();
      pushTicker(e.ts, strings.paused, "bad");
      return;
    }
    if (e.type === "gate.resumed") return; // wait for the snapshot
    if (e.type === "viewer.cheered") {
      viewerCheer();
      return;
    }
    if (e.type === "snapshot") {
      applySnapshot(e);
      return;
    }
    if (project === null) {
      project = e.project;
      seedMemory();
    } else if (e.project !== project) return;
    if (blocked()) return;

    switch (e.type) {
      case "session.started": {
        sessionIdle.set(e.session, false);
        if (!actors.has(`${e.session}/lead`)) createActor(e.session, "lead");
        break;
      }
      case "session.idle":
        sessionIdle.set(e.session, true);
        break;
      case "session.active":
        sessionIdle.set(e.session, false);
        break;
      case "session.ended": {
        for (const a of actors.values()) if (a.session === e.session && !a.leaving) leaveSilently(a);
        sessionIdle.delete(e.session);
        break;
      }
      case "order.received": {
        addEffect({ kind: "order", age: 0 });
        notes = Math.min(NOTES_MAX, notes + 1);
        pushTicker(e.ts, strings.order);
        const board = slotAt("board", 0);
        for (const lead of leadsOf(e.session)) {
          errand(lead, [
            makeLeg({ kind: "errand", station: "board", x: board.x, y: board.y, hold: BOARD_SECONDS }),
            homeLeg(),
          ]);
        }
        break;
      }
      case "agent.spawned": {
        const existing = actors.get(`${e.session}/${e.agent}`);
        const a = existing ?? createActor(e.session, e.agent, { model: e.model, kind: e.kind });
        if (existing) {
          existing.model = e.model;
          existing.kind = e.kind;
          existing.label = labelOf(existing);
        } else if (e.parent && !a.lead) {
          spawnTimes = spawnTimes.filter((x) => t - x <= HANDOVER_WINDOW);
          if (spawnTimes.length < HANDOVER_MAX) {
            const p = slotAt("desk", 1);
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
        pushTicker(e.ts, e.ok === false ? strings.finishedFail(rankName(a)) : strings.finishedOk(rankName(a)), e.ok === false ? "bad" : "plain");
        finishAgent(a, e.ok);
        break;
      }
      case "tool.started": {
        const a = getActor(e.session, e.agent);
        touch(a);
        if (a.leaving) break;
        a.open.add(e.call);
        critters.toolStarted();
        startTool(a, { tool: e.tool, file: e.file ?? null });
        if (e.file && t - lastFileLine >= FILE_LINE_GAP) {
          lastFileLine = t;
          pushTicker(e.ts, strings.working(rankName(a), e.file));
        }
        break;
      }
      case "tool.finished": {
        counts.deeds++;
        const a = actors.get(`${e.session}/${e.agent}`);
        if (!a) break;
        touch(a);
        if (!a.open.delete(e.call)) a.open.delete(SNAPSHOT_CALL);
        if (e.ok === false && !a.leaving) setBubble(a, { kind: "fail" }, FAIL_BUBBLE, RANK_RESULT);
        break;
      }
      case "thinking": {
        const a = getActor(e.session, e.agent);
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
        pushTicker(e.ts, strings.compacted);
        const p = slotAt("desk", 0);
        for (const lead of leadsOf(e.session)) {
          errand(lead, [
            makeLeg({ kind: "errand", station: "desk", x: p.x, y: p.y, hold: MEDITATE_SECONDS, pose: "meditate" }),
          ]);
        }
        break;
      }
      case "commit.pushed":
        counts.commits += e.count;
        addEffect({ kind: "cart", age: 0, label: strings.cartCommits(e.count) });
        pushTicker(e.ts, strings.pushed(e.count, e.branch));
        break;
      case "pr.opened":
        addEffect({ kind: "cart", age: 0, label: strings.prLabel(e.number) });
        pushTicker(e.ts, strings.prOpened(e.number, e.title));
        break;
      case "pr.merged":
        counts.prs++;
        trophies++;
        addEffect({ kind: "chest", age: 0, label: strings.prLabel(e.number) });
        cards.merged({ number: e.number, title: e.title, additions: e.additions, deletions: e.deletions, files: e.files });
        pushTicker(e.ts, strings.prMerged(e.number, e.title), "good");
        cheerAll();
        break;
      case "ci.finished":
        if (e.ok) {
          addEffect({ kind: "fanfare", age: 0 });
          cheerAll();
        } else {
          addEffect({ kind: "alarm", age: 0 });
          cards.ciFailed(e.pr);
        }
        pushTicker(e.ts, e.ok ? strings.ciOk : strings.ciFail, e.ok ? "good" : "bad");
        break;
    }
  }

  function setLink(next: LinkStatus): void {
    link = next;
    if (next === "paused" || next === "offline") clearHall();
  }

  // ------------------------------------------------------------------ view

  function view(): FrameView {
    recomputeDrawn();
    if (!blocked()) critters.ensure();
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
      const bubble = a.bubble && a.bubble.until > t ? ({ ...a.bubble.b } as Bubble) : null;
      out.push({
        id: a.key,
        label: a.label,
        lead: a.lead,
        look: { model: a.model, kind: a.kind, variant: a.variant },
        x: a.x,
        y: a.y,
        facing: a.facing,
        pose,
        phase: (a.phaseT / poseSeconds(pose)) % 1,
        item,
        bubble,
        alpha: a.alpha,
      });
    }
    return {
      t,
      // The board shows the goals from the config plus the orders that came in.
      hall: { theme, stations, trophies, notes: Math.min(NOTES_MAX, goals.length + notes), idle: hallIdle(), night },
      actors: out,
      critters: blocked() ? [] : critters.view(night),
      card: cards.view(),
      effects: effects.map((f) => ({ ...f.v, age: t - f.start }) as EffectView),
      hud: {
        title,
        goals: goals.map((g) => ({ ...g })),
        status: status(),
        ...(delaySeconds !== undefined ? { delaySeconds } : {}),
        ticker: ticker.map((l) => ({ ...l })),
        counters: counters(),
        crowd,
      },
    };
  }

  function memory(): StageMemory | null {
    if (project === null) return null;
    return {
      version: 1,
      project,
      counters: [counts.deeds, counts.agents, counts.commits, counts.prs],
      trophies,
      notes,
    };
  }

  return { apply, setLink, step, view, memory };
};
