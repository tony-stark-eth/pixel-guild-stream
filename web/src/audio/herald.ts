/**
 * The herald (rule 39): at the big moments a voice speaks one fixed sentence (lines.ts).
 * `createHerald` is the pure part: from the FrameView and a clock it says which sentence is due,
 * with the minimum gap, the priority and the seed-picked variant. `createVoicePlayer` loads and
 * plays the mp3 files; a missing file is ignored without a sound.
 */
import { strings } from "../stage/strings.ts";
import type { FrameView } from "../view.ts";
import { HERALD_IDS, fileOf } from "./lines.ts";
import type { HeraldId } from "./lines.ts";

/** Seconds between two announcements, except for the priority ones. */
export const MIN_GAP = 20;
/** These always speak: they cut in on the gap and on a line that is still playing. */
export const PRIORITY: ReadonlySet<HeraldId> = new Set<HeraldId>(["ritual.broken", "demon.slain"]);
/** Which one speaks when several are due in the same frame: the first. */
const ORDER: readonly HeraldId[] = ["ritual.broken", "demon.slain", "raid.complete", "ritual.green", "pr.merged", "ritual.start", "doors.close", "doors.open"];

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

// ── player ──────────────────────────────────────────────────────────────────

export interface VoicePlayer {
  /** True while a line is still playing at `now` (on the context's clock). */
  busy(now: number): boolean;
  /** Plays the announcement at `when`. A priority one cuts the line before it. Nothing happens if its file is not loaded. */
  play(a: Announcement, when: number): void;
}

export interface VoiceOptions {
  /** Where the mp3 files are: a directory URL ending in a slash. */
  base: string;
  fetchFn?: typeof fetch;
  /** Called when a line starts: at what time, for how many seconds. The audio chain ducks the music and the sounds here. */
  onStart?: (when: number, seconds: number) => void;
}

/** Loads all lines in the background (about 16 small files); a missing or broken file is just not there. */
export function createVoicePlayer(ctx: BaseAudioContext, out: AudioNode, o: VoiceOptions): VoicePlayer {
  const buffers = new Map<string, AudioBuffer>();
  const doFetch = o.fetchFn ?? (typeof fetch === "function" ? fetch : undefined);
  if (doFetch) {
    for (const id of HERALD_IDS) {
      for (const n of [0, 1]) {
        const file = fileOf(id, n);
        void (async () => {
          try {
            const res = await doFetch(o.base + file);
            if (!res.ok) return;
            buffers.set(file, await ctx.decodeAudioData(await res.arrayBuffer()));
          } catch {
            // no file, no voice: silently
          }
        })();
      }
    }
  }
  let until = -1;
  let current: { src: AudioBufferSourceNode; gain: GainNode } | null = null;

  return {
    busy: (now) => now < until,
    play(a, when) {
      const buffer = buffers.get(a.file);
      if (!buffer) return;
      if (current && a.priority) {
        // cut the line before it off quickly
        const { src, gain } = current;
        gain.gain.cancelScheduledValues(when);
        gain.gain.setTargetAtTime(0, when, 0.03);
        try {
          src.stop(when + 0.2);
        } catch {
          // already ended
        }
      }
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const gain = ctx.createGain();
      src.connect(gain).connect(out);
      src.start(when);
      current = { src, gain };
      until = when + buffer.duration;
      o.onStart?.(when, buffer.duration);
    },
  };
}
