/**
 * House residents (rule 22): the cat, the broom spirit and the owl. They are
 * not actors: no label, no slot, no counter, no ticker line.
 */
import { CRITTERS, STATIONS, WALK_SPEED } from "../layout.ts";
import type { Point } from "../layout.ts";
import type { CritterPose, CritterView } from "../view.ts";
import type { Rng } from "./rng.ts";

const FADE_SECONDS = 0.4;
const CAT_WAKE = 20;
const WISP_AFTER = 30;
/** Rule 28: while every session is out of mana the spirit comes sooner and sweeps faster. */
const WISP_AFTER_EXHAUSTED = 8;
const WISP_FASTER = 1.5;
/** The cat sleeps on the desk while the guild rests without mana. */
const DESK_NAP: Point = { x: 214, y: 232 };
const CAT_SPEED = WALK_SPEED * 0.4;
const WISP_SPEED = WALK_SPEED * 0.3;
const REST_MIN = 4;
const REST_MAX = 10;
const CYCLE: Record<CritterPose, number> = { walk: 0.6, sweep: 0.8, sleep: 3, sit: 2, look: 2.5 };
/** Rule 29: stroll length of the cat and sweep delay of the spirit during a break. */
const BREAK_VISITS = 2;
const BREAK_REST_MAX = 4;
const BREAK_WISP_AFTER = 2;
const OWL_FROM = 0.5;
const OWL_FULL = 0.7;

type CatState = "nap" | "walk" | "rest" | "home" | "desk";

interface Mover {
  x: number;
  y: number;
  facing: -1 | 1;
  pose: CritterPose;
  poseT: number;
  alpha: number;
}

interface Cat extends Mover {
  state: CatState;
  target: Point;
  spot: number;
  hold: number;
}

interface Wisp extends Mover {
  route: Point[];
  next: number;
}

export interface Critters {
  /** `paused`: rule 29, the residents are livelier while the guild is on a break. */
  step(dt: number, idle: boolean, idleSecs: number, exhausted?: boolean, paused?: boolean): void;
  /** A tool started somewhere: the broom spirit leaves. */
  toolStarted(): void;
  clear(): void;
  /** Creates the cat if it is missing (first frame, after a pause). */
  ensure(): void;
  view(night: number, paused?: boolean): CritterView[];
}

function walkTo(m: Mover, target: Point, speed: number, dt: number): boolean {
  const dx = target.x - m.x;
  const dy = target.y - m.y;
  const dist = Math.hypot(dx, dy);
  const step = speed * dt;
  if (dist <= step) {
    m.x = target.x;
    m.y = target.y;
    return true;
  }
  m.x += (dx / dist) * step;
  m.y += (dy / dist) * step;
  if (Math.abs(dx) > 0.001) m.facing = dx > 0 ? 1 : -1;
  return false;
}

function setPose(m: Mover, pose: CritterPose): void {
  if (m.pose !== pose) {
    m.pose = pose;
    m.poseT = 0;
  }
}

export function createCritters(rng: Rng, pace: number, poof: (x: number, y: number) => void): Critters {
  let cat: Cat | null = null;
  let wisp: Wisp | null = null;
  /** After a tool started the spirit stays away until the hall has worked once. */
  let wispSuppressed = false;
  let first = true;
  let owlT = 0;
  /** Spots the cat has visited during the current break; then it naps on the desk. */
  let breakVisits = 0;
  let breakT = 0;

  function spawnCat(): void {
    const p = CRITTERS.catNap;
    cat = { x: p.x, y: p.y, facing: -1, pose: "sleep", poseT: 0, alpha: first ? 1 : 0, state: "nap", target: p, spot: -1, hold: 0 };
    first = false;
  }

  function pickSpot(c: Cat): void {
    const n = CRITTERS.catSpots.length;
    let i = rng.int(c.spot >= 0 ? n - 1 : n);
    if (c.spot >= 0 && i >= c.spot) i++;
    c.spot = i;
    c.target = CRITTERS.catSpots[i] as Point;
    c.state = "walk";
  }

  function stepCat(c: Cat, dt: number, idle: boolean, idleSecs: number, exhausted: boolean, paused: boolean): void {
    if (paused && breakVisits >= BREAK_VISITS) exhausted = true; // after a stroll it naps on the desk
    if (exhausted) {
      if (c.state !== "desk") {
        c.state = "desk";
        c.target = DESK_NAP;
        c.spot = -1;
      }
      if (walkTo(c, c.target, CAT_SPEED, dt)) setPose(c, "sleep");
      else setPose(c, "walk");
      return;
    }
    if (c.state === "desk") {
      c.state = "home";
      c.target = CRITTERS.catNap;
    }
    if (!idle && (c.state === "walk" || c.state === "rest")) {
      c.state = "home";
      c.target = CRITTERS.catNap;
    }
    switch (c.state) {
      case "nap":
        setPose(c, "sleep");
        if (paused || (idle && idleSecs >= CAT_WAKE / pace)) pickSpot(c);
        break;
      case "walk":
        setPose(c, "walk");
        if (walkTo(c, c.target, CAT_SPEED, dt)) {
          if (paused) breakVisits++;
          c.state = "rest";
          c.hold = paused ? rng.range(REST_MIN / 2, BREAK_REST_MAX) : rng.range(REST_MIN, REST_MAX);
          setPose(c, rng.chance(0.5) ? "sit" : "look");
        }
        break;
      case "rest":
        c.hold -= dt;
        if (c.hold <= 0) pickSpot(c);
        break;
      case "home":
        setPose(c, "walk");
        if (walkTo(c, c.target, CAT_SPEED, dt)) {
          c.state = "nap";
          c.spot = -1;
          setPose(c, "sleep");
        }
        break;
    }
  }

  function stepWisp(w: Wisp, dt: number, exhausted: boolean): void {
    const target = w.route[w.next] as Point;
    if (walkTo(w, target, exhausted ? WISP_SPEED * WISP_FASTER : WISP_SPEED, dt)) w.next = (w.next + 1) % w.route.length;
  }

  function spawnWisp(): void {
    const door = STATIONS.door.slots[0] as Point;
    const route: Point[] = [];
    for (const lane of CRITTERS.wispLanes) {
      route.push({ x: lane.x0, y: lane.y }, { x: lane.x1, y: lane.y });
    }
    wisp = { x: door.x, y: door.y, facing: 1, pose: "sweep", poseT: 0, alpha: 0, route, next: 0 };
    poof(door.x, door.y);
  }

  return {
    step(dt, idle, idleSecs, exhausted = false, paused = false) {
      if (!paused) {
        breakVisits = 0;
        breakT = 0;
      } else breakT += dt;
      if (paused) {
        idle = true;
        wispSuppressed = false;
      }
      if (!cat) spawnCat();
      owlT += dt;
      if (!idle) wispSuppressed = false;
      for (const m of [cat, wisp]) {
        if (!m) continue;
        m.poseT += dt;
        if (m.alpha < 1) m.alpha = Math.min(1, m.alpha + dt / FADE_SECONDS);
      }
      if (cat) stepCat(cat, dt, idle, idleSecs, exhausted, paused);
      if (wisp && !idle) {
        poof(wisp.x, wisp.y);
        wisp = null;
      }
      if (!wisp && idle && !wispSuppressed && (paused ? breakT >= BREAK_WISP_AFTER : idleSecs >= (exhausted ? WISP_AFTER_EXHAUSTED : WISP_AFTER) / pace)) spawnWisp();
      if (wisp) stepWisp(wisp, dt, exhausted);
    },
    toolStarted() {
      wispSuppressed = true;
      if (wisp) {
        poof(wisp.x, wisp.y);
        wisp = null;
      }
    },
    clear() {
      breakVisits = 0;
      breakT = 0;
      cat = null;
      wisp = null;
      wispSuppressed = false;
    },
    ensure() {
      if (!cat) spawnCat();
    },
    view(night, paused = false) {
      const out: CritterView[] = [];
      const one = (id: string, kind: CritterView["kind"], m: Mover): void => {
        out.push({
          id,
          kind,
          x: m.x,
          y: m.y,
          facing: m.facing,
          pose: m.pose,
          phase: (m.poseT / CYCLE[m.pose]) % 1,
          alpha: m.alpha,
        });
      };
      if (cat) one("cat", "cat", cat);
      if (wisp) one("wisp", "wisp", wisp);
      const owl = paused ? 1 : Math.min(1, Math.max(0, (night - OWL_FROM) / (OWL_FULL - OWL_FROM)));
      if (owl > 0) {
        out.push({
          id: "owl",
          kind: "owl",
          x: CRITTERS.owl.x,
          y: CRITTERS.owl.y,
          facing: -1,
          pose: "look",
          phase: (owlT / CYCLE.look) % 1,
          alpha: owl,
        });
      }
      return out;
    },
  };
}
