/**
 * What should be heard, derived from two consecutive FrameViews. No DOM, no
 * audio API: this file decides, voices.ts makes the sound.
 *
 * Like the painters, the audio only knows FrameView. It never sees an event.
 */
import { W } from "../layout.ts";
import { createRng } from "../stage/rng.ts";
import type { EffectView, FrameView, ItemId } from "../view.ts";

export type WorkSound = "hammer" | "sword" | "page" | "quill" | "crystal" | "bloop" | "tinker" | "thud";
export type EventSound = "fanfare" | "legendary" | "alarm" | "chest" | "cart" | "order" | "courier" | "poof" | "fail" | "ok" | "hit" | "smash";
export type SoundId = WorkSound | EventSound;

export const WORK_SOUNDS: readonly WorkSound[] = ["hammer", "sword", "page", "quill", "crystal", "bloop", "tinker", "thud"];
export const EVENT_SOUNDS: readonly EventSound[] = ["fanfare", "legendary", "alarm", "chest", "cart", "order", "courier", "poof", "fail", "ok", "hit", "smash"];

export interface Cue {
  sound: SoundId;
  /** Stereo position, -1 (left) .. 1 (right). */
  pan: number;
  /** Where a moving sound ends (courier, cart). */
  panTo?: number;
  /** 0..1, small random variation so repeats do not sound stamped. */
  gain: number;
  /** Pitch factor around 1. */
  pitch: number;
}

/** Target levels 0..1 of the continuous layers. */
export interface Ambience {
  fire: number;
  bubbling: number;
}

export interface Derived {
  cues: Cue[];
  ambience: Ambience;
}

interface WorkRule {
  sound: WorkSound;
  /** Phase of the work cycle at which the sound belongs (the hammer lands at 0.5). */
  at: number;
  /** Sound on every n-th cycle of one figure. */
  every: number;
  /** Seconds between two sounds of this kind, whoever makes them. */
  gap: number;
  /** Lower number wins when several want to sound in one frame. */
  rank: number;
  /** Pitch varies by this much around 1. */
  spread: number;
}

/** The work animation has four frames; the phases match the frame with the action. */
export const WORK_RULES: Record<ItemId, WorkRule | null> = {
  hammer: { sound: "hammer", at: 0.5, every: 1, gap: 0.2, rank: 0, spread: 0.08 },
  sword: { sound: "sword", at: 0.5, every: 1, gap: 0.28, rank: 1, spread: 0.06 },
  // The cauldron bubbles on its own (a bed); the single blips stay rare.
  // Half of all work happens here (shell commands): keep the blips sparse.
  flask: { sound: "bloop", at: 0.25, every: 3, gap: 2.4, rank: 7, spread: 0.25 },
  wrench: { sound: "tinker", at: 0.75, every: 1, gap: 0.5, rank: 4, spread: 0.1 },
  crate: { sound: "thud", at: 0.02, every: 2, gap: 0.8, rank: 6, spread: 0.1 },
  parcel: { sound: "thud", at: 0.5, every: 2, gap: 0.8, rank: 6, spread: 0.1 },
  book: { sound: "page", at: 0.5, every: 2, gap: 0.9, rank: 3, spread: 0.1 },
  lens: { sound: "page", at: 0.5, every: 3, gap: 0.9, rank: 3, spread: 0.1 },
  quill: { sound: "quill", at: 0.25, every: 2, gap: 1.1, rank: 3, spread: 0.08 },
  spyglass: { sound: "crystal", at: 0.5, every: 3, gap: 1.6, rank: 2, spread: 0.12 },
  scroll: null,
};

/** Seconds between two event sounds of the same kind. */
export const EVENT_GAP: Record<EventSound, number> = {
  fanfare: 3,
  legendary: 10,
  alarm: 3,
  chest: 1.5,
  cart: 1.5,
  order: 0.8,
  courier: 0.35,
  poof: 0.25,
  fail: 1.5,
  ok: 0.5,
  hit: 0.3,
  smash: 0.4,
};

/** Work sounds overall: a bucket of this size, refilled at this rate per second. */
export const WORK_BUCKET = 2;
export const WORK_PER_SECOND = 3.5;
/** Hammer and sword may overdraw the bucket by this much. */
export const DEBT = 1;

/** An effect older than this when first seen has missed its sound. */
const LATE = 1;

export function panOf(x: number): number {
  return Math.max(-1, Math.min(1, (x / W) * 2 - 1)) * 0.75;
}

interface Seen {
  kind: EffectView["kind"];
  age: number;
  where: string;
}

function whereOf(e: EffectView): string {
  if (e.kind === "courier") return `${e.fromX},${e.fromY},${e.toX},${e.toY}`;
  if (e.kind === "poof") return `${e.x},${e.y}`;
  if (e.kind === "chest" || e.kind === "cart") return e.label;
  if (e.kind === "attack") return `${e.toX},${e.toY},${e.big}`;
  if (e.kind === "rankup") return `${e.x},${e.y}`;
  return "";
}

/** Where on the screen an effect happens, as a pan pair. */
function panOfEffect(e: EffectView): { pan: number; panTo?: number } {
  switch (e.kind) {
    case "courier":
      return { pan: panOf(e.fromX), panTo: panOf(e.toX) };
    case "poof":
      return { pan: panOf(e.x) };
    case "chest":
      return { pan: panOf(582) };
    case "cart":
      return { pan: panOf(610), panTo: 1 };
    case "order":
      return { pan: panOf(24), panTo: panOf(135) };
    case "doors":
      return { pan: panOf(24) };
    case "alarm":
      return { pan: panOf(320) };
    case "fanfare":
      return { pan: 0 };
    case "legendary":
      return { pan: 0 };
    case "nightshift":
      return { pan: panOf(554) };
    case "attack":
      return { pan: panOf(e.fromX), panTo: panOf(e.toX) };
    case "rankup":
      return { pan: panOf(e.x) };
  }
}

function crossed(from: number, to: number, at: number): boolean {
  if (to === from) return false;
  if (to > from) return from < at && at <= to;
  // The phase wrapped around.
  return at > from || at <= to;
}

export interface CueDeriver {
  derive(view: FrameView): Derived;
  /** The next frame is a new baseline: nothing in it counts as an event. */
  reset(): void;
}

export function createCues(seed = 1): CueDeriver {
  const rng = createRng(seed ^ 0x51ed270b);
  let prevT: number | null = null;
  let seen: Seen[] = [];
  /** Per figure: last phase, counted cycles, whether it worked, last bubble. */
  const figures = new Map<string, { phase: number; cycles: number; item: ItemId | null; working: boolean; bubble: string | null }>();
  const lastAt = new Map<SoundId, number>();
  let bucket = WORK_BUCKET;

  const due = (sound: SoundId, t: number, gap: number): boolean => {
    const last = lastAt.get(sound);
    return last === undefined || t - last >= gap;
  };

  const derive = (view: FrameView): Derived => {
    const t = view.t;
    const first = prevT === null || t < prevT;
    if (first) {
      seen = [];
      figures.clear();
      lastAt.clear();
      bucket = WORK_BUCKET;
    }
    const dt = first ? 0 : Math.min(1, t - (prevT as number));
    prevT = t;
    bucket = Math.min(WORK_BUCKET, bucket + dt * WORK_PER_SECOND);

    const quiet = view.hud.status === "paused" || view.hud.status === "offline";
    const cues: Cue[] = [];

    // Effects carry no id. An effect is new when no effect of the last frame
    // can have aged into it.
    const before = seen;
    seen = [];
    for (const e of view.effects) {
      const where = whereOf(e);
      seen.push({ kind: e.kind, age: e.age, where });
      const i = before.findIndex((p) => p.kind === e.kind && p.where === where && Math.abs(p.age + dt - e.age) < 0.05 + dt * 0.5);
      if (i >= 0) {
        before.splice(i, 1);
        continue;
      }
      if (quiet || e.age > (first ? 0.1 : LATE)) continue;
      if (e.kind === "nightshift") continue; // rule 42: the owl lands without a sound
      // rule 33: a blow sounds as a swish and a hit; rule 35: a rank-up chimes like a result
      const key: SoundId = e.kind === "doors" ? "poof" : e.kind === "attack" ? (e.big ? "smash" : "hit") : e.kind === "rankup" ? "ok" : e.kind;
      if (!due(key, t, EVENT_GAP[key as EventSound])) continue;
      lastAt.set(key, t);
      // rule 32: the doors open with a soft, low poof
      if (e.kind === "doors") {
        cues.push({ sound: "poof", ...panOfEffect(e), gain: 0.5, pitch: 0.65 });
        continue;
      }
      cues.push({
        sound: key,
        ...panOfEffect(e),
        gain: e.kind === "attack" && !e.big ? rng.range(0.5, 0.7) : rng.range(0.85, 1),
        pitch: e.kind === "poof" || e.kind === "courier" || e.kind === "attack" ? rng.range(0.9, 1.12) : e.kind === "rankup" ? 1.25 : 1,
      });
    }

    // Figures: bubbles and the beat of their work.
    const wants: { rule: WorkRule; pan: number }[] = [];
    const alive = new Set<string>();
    for (const a of view.actors) {
      alive.add(a.id);
      const bubble = a.bubble?.kind ?? null;
      const working = a.pose === "work" && a.item !== null;
      let f = figures.get(a.id);
      if (!f) {
        // Spread the figures over the cycles so that "every second" is not in step.
        f = { phase: a.phase, cycles: rng.int(6), item: a.item, working, bubble: first ? bubble : null };
        figures.set(a.id, f);
      }
      if (!quiet && bubble !== f.bubble && (bubble === "fail" || bubble === "ok") && due(bubble, t, EVENT_GAP[bubble])) {
        lastAt.set(bubble, t);
        cues.push({ sound: bubble, pan: panOf(a.x), gain: rng.range(0.85, 1), pitch: rng.range(0.96, 1.04) });
      }
      f.bubble = bubble;

      const rule = working && a.item !== null ? WORK_RULES[a.item] : null;
      if (rule && f.working && f.item === a.item && crossed(f.phase, a.phase, rule.at)) {
        f.cycles++;
        if (f.cycles % rule.every === 0) wants.push({ rule, pan: panOf(a.x) });
      }
      f.phase = a.phase;
      f.item = a.item;
      f.working = working;
    }
    for (const id of figures.keys()) if (!alive.has(id)) figures.delete(id);

    if (!quiet) {
      wants.sort((p, q) => p.rule.rank - q.rule.rank);
      for (const w of wants) {
        // Hammer and sword carry the rhythm of the hall and must not miss their
        // beat: they may overdraw the bucket by one. The others take what is left.
        const lead = w.rule.rank <= 1;
        if (lead ? bucket <= -DEBT : bucket < 1) continue;
        if (!due(w.rule.sound, t, w.rule.gap)) continue;
        // Figures work in step for minutes; a coin keeps the same ones from always winning.
        if (!lead && !rng.chance(0.65)) continue;
        lastAt.set(w.rule.sound, t);
        bucket -= 1;
        cues.push({ sound: w.rule.sound, pan: w.pan, gain: rng.range(0.7, 1), pitch: 1 + rng.range(-w.rule.spread, w.rule.spread) });
      }
    }

    const kitchen = view.hall.stations.kitchen.active;
    const ambience: Ambience = quiet
      ? { fire: 0.12, bubbling: 0 }
      : view.hall.idle
        ? { fire: 0.7, bubbling: 0.08 }
        : { fire: 1, bubbling: kitchen > 0 ? Math.min(1, 0.35 + 0.22 * kitchen) : 0.12 };
    return { cues, ambience };
  };

  return {
    derive,
    reset: () => {
      prevT = null;
    },
  };
}
