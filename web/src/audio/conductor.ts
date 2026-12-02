/**
 * What the music does, derived from the FrameView (rule 36): which variant,
 * how loud, whether a victory sting is due, and how a cue ducks the bed.
 * No DOM, no audio API.
 */
import type { FrameView } from "../view.ts";
import type { Variant } from "./tune.ts";

export interface MusicDirective {
  /** null: silence. */
  variant: Variant | null;
  /** Target level of the bed, 0..1. */
  level: number;
  /** Seconds in which the level should be reached. */
  fade: number;
  /** True once, in the frame in which the boss starts to die. */
  sting: boolean;
  /** Rule 37: 0..1, rising while a CI ritual runs (a heartbeat under the bed). Absent means none. */
  tension?: number;
}

/** Seconds of the fade-in at the start and after every silence. */
export const FADE_IN = 4;
/** Seconds of the fade-out after the walk-out of a "closing" pause. */
export const FADE_OUT = 8;
const FADE_ROOM = 1.2;
const FADE_AWAY = 0.6;
/** Level while the hall is idle. */
const IDLE_LEVEL = 0.75;

export interface Conductor {
  step(view: FrameView): MusicDirective;
}

export function createConductor(): Conductor {
  let playing = false;
  let closingAt: number | null = null;
  const stung = new Set<string>();

  const step = (view: FrameView): MusicDirective => {
    const pause = view.hall.pause;
    const fadeIn = (): number => (playing ? FADE_ROOM : FADE_IN);
    const go = (variant: Variant, level: number, fade: number, sting = false, tension = 0): MusicDirective => {
      playing = true;
      return { variant, level, fade, sting, ...(tension > 0 ? { tension } : {}) };
    };

    if (pause !== "closing") closingAt = null;

    if (pause === "away" || view.hud.status === "offline") {
      playing = false;
      return { variant: null, level: 0, fade: FADE_AWAY, sting: false };
    }
    if (pause === "closing") {
      // The walk-out is over when the pause says "closing": from then on the music fades out.
      closingAt ??= view.t;
      if (view.t - closingAt > FADE_OUT + 0.5) {
        playing = false;
        return { variant: null, level: 0, fade: FADE_OUT, sting: false };
      }
      return go("break", 0, FADE_OUT);
    }
    // "break", and the link or gate pause before "closing" begins (the guild still walks out): calm.
    if (pause === "break" || view.hud.status === "paused") return go("break", 1, FADE_ROOM);

    const bosses = view.bosses ?? [];
    let sting = false;
    for (const b of bosses) {
      if (b.state === "die" && !stung.has(b.id)) {
        stung.add(b.id);
        sting = true;
      }
    }
    for (const id of stung) if (!bosses.some((b) => b.id === id)) stung.delete(id);
    // Rule 37: tension rises with the finished jobs (or, while their number is unknown, slowly with time).
    const rit = view.ritual;
    const tension =
      rit && rit.state === "run" ? Math.min(1, 0.3 + 0.7 * (rit.total > 0 ? rit.done / rit.total : Math.min(1, rit.elapsed / 240) * 0.5)) : 0;
    if (bosses.some((b) => b.state !== "die")) return go("boss", 1, fadeIn(), false, tension);

    return go("normal", view.hall.idle ? IDLE_LEVEL : 1, fadeIn(), sting, tension);
  };

  return { step };
}

// ── ducking ─────────────────────────────────────────────────────────────────

/** The bed gives way to every cue: about -6 dB for 1.5 s. */
/** Work sounds, 3 or more a second in a busy hall, only dip it by about -2 dB. */
export const DUCK = { depth: 0.5, workDepth: 0.8, attack: 0.015, hold: 1, release: 0.12 } as const;

export type GainOp = { kind: "cancel"; t: number } | { kind: "target"; t: number; value: number; tc: number };

/**
 * The gain automation for a cue at time `t`: clear what a former cue scheduled
 * from here on, go down fast, come back after `hold`. A second cue inside the
 * hold thus extends the duck instead of cutting it short.
 */
export function duckOps(t: number, depth: number = DUCK.depth, hold: number = DUCK.hold): GainOp[] {
  return [
    { kind: "cancel", t },
    { kind: "target", t, value: depth, tc: DUCK.attack },
    { kind: "target", t: t + hold, value: 1, tc: DUCK.release },
  ];
}

/**
 * Rule 39: while the herald speaks, music and sounds give way for the whole line: down within a
 * moment, held for `seconds` plus a short tail, then back up slowly so the voice is not cut off by a swell.
 */
export const VOICE_DUCK = { depth: 0.4, attack: 0.06, tail: 0.25, release: 0.5 } as const;

export function voiceDuckOps(t: number, seconds: number): GainOp[] {
  return [
    { kind: "cancel", t },
    { kind: "target", t, value: VOICE_DUCK.depth, tc: VOICE_DUCK.attack },
    { kind: "target", t: t + seconds + VOICE_DUCK.tail, value: 1, tc: VOICE_DUCK.release },
  ];
}

/** The gain the voice duck gives at `at` for a line that began at `start` and lasts `seconds` (exponential approach). */
export function voiceDuckGainAt(start: number, seconds: number, at: number): number {
  if (at < start) return 1;
  const hold = seconds + VOICE_DUCK.tail;
  const down = VOICE_DUCK.depth + (1 - VOICE_DUCK.depth) * Math.exp(-Math.min(at - start, hold) / VOICE_DUCK.attack);
  if (at - start <= hold) return down;
  return 1 + (down - 1) * Math.exp(-(at - start - hold) / VOICE_DUCK.release);
}

/** The gain a series of duck triggers gives at `at` (exponential approach, like the ops above). */
export function duckGainAt(triggers: readonly (number | { t: number; depth: number })[], at: number): number {
  let level = 1;
  let last: { t: number; depth: number } | null = null;
  const list = triggers.map((x) => (typeof x === "number" ? { t: x, depth: DUCK.depth } : x));
  for (const trig of list.filter((x) => x.t <= at).sort((x, y) => x.t - y.t)) {
    // A new trigger starts from where the gain was.
    if (last !== null) level = gainBetween(level, last, trig.t);
    last = trig;
  }
  return last === null ? 1 : gainBetween(level, last, at);
}

function gainBetween(start: number, trigger: { t: number; depth: number }, at: number): number {
  const dt = at - trigger.t;
  const down = trigger.depth + (start - trigger.depth) * Math.exp(-Math.min(dt, DUCK.hold) / DUCK.attack);
  if (dt <= DUCK.hold) return down;
  return 1 + (down - 1) * Math.exp(-(dt - DUCK.hold) / DUCK.release);
}
