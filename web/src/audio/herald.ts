/**
 * The herald (rule 39): at the big moments a voice speaks one fixed sentence (lines.ts).
 * `createHerald` is the pure part: from the FrameView and a clock it says which sentence is due,
 * with the minimum gap, the priority and the seed-picked variant. `createVoicePlayer` (voice.ts) loads and
 * plays the mp3 files; a missing file is ignored without a sound.
 */
import { strings } from "../stage/strings.ts";
import type { FrameView } from "../view.ts";
import { fileOf } from "./lines.ts";
import type { HeraldId } from "./lines.ts";

/** Seconds between two announcements, except for the priority ones. */
export const MIN_GAP = 20;
/** These always speak: they cut in on the gap and on a line that is still playing. */
export const PRIORITY: ReadonlySet<HeraldId> = new Set<HeraldId>(["ritual.broken", "demon.slain", "legendary"]);
/** Which one speaks when several are due in the same frame: the first. (A legendary find also raises the merge card; the find wins.) */
const ORDER: readonly HeraldId[] = ["ritual.broken", "demon.slain", "legendary", "raid.complete", "ritual.green", "pr.merged", "ritual.start", "doors.close", "doors.open"];

export interface Announcement {
  id: HeraldId;
  /** 0 or 1. */
  variant: 0 | 1;
  file: string;
  priority: boolean;
}

export interface Herald {
  /** Call once per frame. Returns the announcement that is due now, or null. The first frame is only a baseline. */
  next(view: FrameView, now: number, busy: boolean): Announcement | null;
  /** The next frame is a baseline again (another hall, a reconnect). */
  reset(): void;
}

interface Seen {
  ritual: "run" | "win" | "lose" | "cancel" | null;
  dead: Set<string>;
  card: string | null;
  legendary: boolean;
  pause: string | null;
  status: string;
}

const hashOf = (s: string): number => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
};

/** The occasions the frame shows, by comparison with the frame before. */
export function occasions(prev: Seen, view: FrameView): HeraldId[] {
  const out = new Set<HeraldId>();
  const r = view.ritual?.state ?? null;
  if (r === "run" && prev.ritual === null) out.add("ritual.start");
  if (r === "win" && prev.ritual !== "win") out.add("ritual.green");
  if (r === "lose" && prev.ritual !== "lose") out.add("ritual.broken");
  for (const b of view.bosses ?? []) if (b.state === "die" && !prev.dead.has(b.id)) out.add("demon.slain");
  if (view.effects.some((e) => e.kind === "legendary") && !prev.legendary) out.add("legendary");
  const c = view.card;
  const key = c ? `${c.kind}|${c.heading}|${c.title ?? ""}` : null;
  if (c && key !== prev.card) {
    if (c.heading === strings.card.raid) out.add("raid.complete");
    else if (c.kind === "merged" && c.heading.startsWith(strings.card.merged)) out.add("pr.merged");
  }
  const pause = view.hall.pause ?? null;
  if (pause === "closing" && prev.pause !== "closing") out.add("doors.close");
  // the doors open when the gate resumes after a pause (a mere reconnect from "offline" is not a stream start)
  const wasPaused = prev.status === "paused" || prev.pause !== null;
  const isLive = pause === null && view.hud.status !== "paused" && view.hud.status !== "offline";
  if (wasPaused && isLive) out.add("doors.open");
  return ORDER.filter((id) => out.has(id));
}

export function createHerald(seed: number): Herald {
  let seen: Seen | null = null;
  let lastAt = -Infinity;
  const count = new Map<HeraldId, number>();

  const snapshot = (view: FrameView): Seen => ({
    ritual: view.ritual?.state ?? null,
    dead: new Set((view.bosses ?? []).filter((b) => b.state === "die").map((b) => b.id)),
    card: view.card ? `${view.card.kind}|${view.card.heading}|${view.card.title ?? ""}` : null,
    legendary: view.effects.some((e) => e.kind === "legendary"),
    pause: view.hall.pause ?? null,
    status: view.hud.status,
  });

  return {
    next(view, now, busy) {
      const prev = seen;
      seen = snapshot(view);
      if (prev === null) return null;
      for (const id of occasions(prev, view)) {
        const priority = PRIORITY.has(id);
        if (!priority && (busy || now - lastAt < MIN_GAP)) continue;
        const n = count.get(id) ?? 0;
        count.set(id, n + 1);
        const variant = ((hashOf(id) + seed + n) % 2) as 0 | 1;
        lastAt = now;
        return { id, variant, file: fileOf(id, variant), priority };
      }
      return null;
    },
    reset() {
      seen = null;
    },
  };
}

