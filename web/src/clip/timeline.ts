/**
 * Short clips (S5), the DOM-free part of the clip page: the replay clock, the camera and the
 * fixed texts. A plan (src/clip/plan.ts) is replayed on the real stage with a fixed step, frame by
 * frame, never in real time, so the same plan always gives the same pictures.
 */
import type { StreamEvent } from "../../../src/events.ts";
import type { Director } from "../stage/api.ts";
import type { FrameView } from "../view.ts";
import { FLOOR_BOTTOM, W } from "../layout.ts";

export const FPS = 30;
const STEP = 1 / FPS;
const STEP_MS = 1000 / FPS;

export interface ClipSegment {
  from: number;
  to: number;
  speed: number;
}

export interface ClipEvents {
  /** Where the pre-roll starts (screen time, epoch ms). */
  from: number;
  segments: ClipSegment[];
  events: { at: number; event: StreamEvent }[];
}

/** What one output frame is: the screen time it shows and how fast the replay runs there. */
export interface ClipFrame {
  at: number;
  speed: number;
}

/** Simulation steps per output frame of a segment: its speed as a whole number. */
const stepsOf = (s: ClipSegment): number => Math.max(1, Math.round(s.speed));
/** Output frames of a segment. */
const framesOf = (s: ClipSegment): number => Math.max(1, Math.round((s.to - s.from) / STEP_MS / stepsOf(s)));

/** Every output frame; a segment's last frame lands exactly on its end, so a fast segment never drifts. */
export function clipFrames(segments: readonly ClipSegment[]): ClipFrame[] {
  const out: ClipFrame[] = [];
  for (const s of segments) {
    const n = framesOf(s);
    for (let i = 1; i <= n; i++) out.push({ at: s.from + ((s.to - s.from) * i) / n, speed: stepsOf(s) });
  }
  return out;
}

/**
 * Drives a director through a plan: `preroll()` computes everything up to the clip start without a
 * picture, then each `next()` advances to the next output frame and returns its view.
 */
export function createReplay(plan: ClipEvents, director: Director): { preroll(): void; next(): FrameView | null; frames: number } {
  const frames = clipFrames(plan.segments);
  let sim = plan.from;
  let idx = 0;
  let frame = 0;
  const tick = (): void => {
    while (idx < plan.events.length && plan.events[idx]!.at <= sim) director.apply(plan.events[idx++]!.event);
    director.step(STEP);
    sim += STEP_MS;
  };
  director.setLink("live");
  return {
    frames: frames.length,
    preroll() {
      const start = plan.segments[0]?.from ?? plan.from;
      while (sim < start - STEP_MS / 2) tick();
    },
    next() {
      const f = frames[frame++];
      if (!f) return null;
      while (sim < f.at - STEP_MS / 2) tick();
      return director.view();
    },
  };
}

/** Output time (seconds into the clip) of a screen time, or null when it is outside the clip. */
export function clipTimeOf(segments: readonly ClipSegment[], at: number): number | null {
  let frames = 0;
  for (const s of segments) {
    const n = framesOf(s);
    if (at >= s.from && at <= s.to) return (frames + ((at - s.from) / (s.to - s.from)) * n) / FPS;
    frames += n;
  }
  return null;
}

export interface Crop {
  /** Centre and side of the square of the hall in view, logical pixels. */
  x: number;
  y: number;
  side: number;
}

/** The panel shows a square of the hall: from the top beam to just below the floor (the live HUD lies under it). */
const HALL_W = W;
const HALL_H = FLOOR_BOTTOM + 4;
const BASE_SIDE = HALL_H;

export function clampCrop(c: Crop): Crop {
  const side = Math.min(BASE_SIDE, Math.max(120, c.side));
  const h = side / 2;
  return { side, x: Math.min(HALL_W - h, Math.max(h, c.x)), y: Math.min(HALL_H - h, Math.max(h, c.y)) };
}

/** Rule 37: the rune circle (stage RITUAL_AT); its ring is 92 px wide. */
export const RITUAL_CENTRE = { x: 350, y: 271 } as const;
/** Ritual clips: the ring fills about 60 % of the panel, scale and sand-glass beside it. */
export const CIRCLE_SIDE = 156;
/** Ritual clips: the short pull back at the outcome (pillar of light, cheering, a leaping demon). */
export const OUTCOME_SIDE = 260;
const OUTCOME_HOLD = 4.5;

export interface ClipCameraOptions {
  kind: ClipKindName;
  /** Seconds into the clip of the outcome, if any. */
  outcomeAt: number | null;
  /** Raid and moment clips: where the camera rests. */
  focusX?: number;
}

/**
 * The clip camera: a square on the hall, eased with a fixed rate per frame, so it is pure.
 * Ritual and demon clips stay on the rune circle the whole time (also before it lights up and in
 * the time-lapse) and pull back only around the outcome; a slain demon is followed there by the
 * stage's camera (rule 34). Raid and moment clips rest on the whole height and follow the stage.
 */
export function createClipCamera(o: ClipCameraOptions): { step(view: FrameView, dt: number, t: number): Crop } {
  const ritual = o.kind === "ritual" || o.kind === "demon";
  let cur: Crop = { x: 0, y: 0, side: BASE_SIDE };
  let first = true;
  const targetOf = (view: FrameView, t: number): Crop => {
    if (ritual) {
      const atOutcome = o.outcomeAt !== null && t >= o.outcomeAt - 0.1 && t < o.outcomeAt + OUTCOME_HOLD;
      if (!atOutcome) return { x: RITUAL_CENTRE.x, y: RITUAL_CENTRE.y - 36, side: CIRCLE_SIDE };
      if (o.kind === "demon" && view.camera) return { x: view.camera.x, y: view.camera.y, side: BASE_SIDE / Math.max(1, view.camera.zoom) };
      return { x: RITUAL_CENTRE.x, y: RITUAL_CENTRE.y - 90, side: OUTCOME_SIDE };
    }
    if (view.camera) return { x: view.camera.x, y: view.camera.y, side: BASE_SIDE / Math.max(1, view.camera.zoom) };
    return { x: o.focusX ?? HALL_W / 2, y: HALL_H / 2, side: BASE_SIDE };
  };
  return {
    step(view, dt, t) {
      const target = clampCrop(targetOf(view, t));
      if (first) {
        first = false;
        cur = target;
        return cur;
      }
      const k = 1 - Math.exp(-dt * 3.5);
      cur = clampCrop({ x: cur.x + (target.x - cur.x) * k, y: cur.y + (target.y - cur.y) * k, side: cur.side + (target.side - cur.side) * k });
      return cur;
    },
  };
}

export type ClipKindName = "ritual" | "demon" | "raid" | "moment";

export interface ClipTexts {
  kicker: string;
  hook: string;
  /** What the bottom band says once the outcome is on screen. */
  result?: { title: string; sub: string; tone: "good" | "bad" };
}

/** Fixed lines only. `label` is the project label from the config. */
export function clipTexts(kind: ClipKindName, ok: boolean | undefined, label: string | undefined): ClipTexts {
  const name = label ?? "The guild";
  switch (kind) {
    case "ritual":
      return {
        kicker: `${name} · CI ritual`,
        hook: "Will the spell hold?",
        result: ok ? { title: "The spell holds!", sub: "CI green: every check passed", tone: "good" } : { title: "The circle breaks!", sub: "CI red: a bug demon breaks free", tone: "bad" },
      };
    case "demon":
      return { kicker: `${name} · bug demon`, hook: "Can they banish the demon?", result: { title: "Demon slain!", sub: "CI green again: the bug is fixed", tone: "good" } };
    case "raid":
      return { kicker: "Daily raid", hook: "One more merge to win the day?", result: { title: "Daily raid complete!", sub: "Today's merge goal is reached", tone: "good" } };
    default:
      return { kicker: "Claude Code guild hall", hook: "AI agents at work, live" };
  }
}

/**
 * What belongs in the clip: a ritual or demon clip keeps only the cards of the CI (failed, loot), so
 * neither a merge card nor its herald line steals the moment. Painter and sound both see this view.
 */
export function focusView(view: FrameView, kind: ClipKindName): FrameView {
  if (!view.card || kind === "raid" || kind === "moment") return view;
  return view.card.kind === "failed" || view.card.kind === "loot" ? view : { ...view, card: null };
}

/** The status line under the hall while a ritual runs: a rune per CI job. */
export function ritualStatus(view: FrameView): string | null {
  const r = view.ritual;
  if (!r || r.state !== "run") return null;
  return r.total > 0 ? `Trials ${r.done} / ${r.total}` : "Trials begin";
}
