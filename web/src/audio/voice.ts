/**
 * The herald's player (rule 39): loads the mp3 lines and plays them on the audio context.
 * Kept apart from herald.ts so the pure planner type-checks without the DOM lib.
 */
import type { Announcement } from "./herald.ts";
import { HERALD_IDS, fileOf } from "./lines.ts";

export interface VoicePlayer {
  /** True while a line is still playing at `now` (on the context's clock). */
  busy(now: number): boolean;
  /** Plays the announcement at `when`. A priority one cuts the line before it. Nothing happens if its file is not loaded. */
  play(a: Announcement, when: number): void;
  /** Settles when every line has loaded or failed (offline rendering waits for it). */
  readonly ready: Promise<void>;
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
  const loads: Promise<void>[] = [];
  if (doFetch) {
    for (const id of HERALD_IDS) {
      for (const n of [0, 1]) {
        const file = fileOf(id, n);
        loads.push(
          (async () => {
            try {
              const res = await doFetch(o.base + file);
              if (!res.ok) return;
              buffers.set(file, await ctx.decodeAudioData(await res.arrayBuffer()));
            } catch {
              // no file, no voice: silently
            }
          })(),
        );
      }
    }
  }
  let until = -1;
  let current: { src: AudioBufferSourceNode; gain: GainNode } | null = null;

  return {
    ready: Promise.all(loads).then(() => undefined),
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
