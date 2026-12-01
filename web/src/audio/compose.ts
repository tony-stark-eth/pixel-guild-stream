/**
 * The tavern music: an endless, seeded stream of short phrases for a plucked
 * instrument, in D dorian, with long breaths in between. No DOM, no audio API.
 *
 * It is meant to be listened to for hours without being noticed much: slow,
 * sparse, never the same phrase twice, and silent a good part of the time.
 */
import { createRng } from "../stage/rng.ts";

export type Voice = "bass" | "harp" | "lead";

export interface Note {
  /** Seconds from the start of the phrase. */
  t: number;
  midi: number;
  /** Seconds the string rings before it is damped. */
  dur: number;
  /** 0..1 */
  vel: number;
  voice: Voice;
}

export interface Phrase {
  notes: Note[];
  /** Length of the music in the phrase. */
  length: number;
  /** Silence after it. */
  rest: number;
}

/** D dorian as semitones above D. */
export const SCALE = [0, 2, 3, 5, 7, 9, 10] as const;
const D3 = 50;

/** Triads as scale degrees (0 = D). */
const CHORDS: Record<string, readonly [number, number, number]> = {
  i: [0, 2, 4],
  III: [2, 4, 6],
  IV: [3, 5, 0],
  v: [4, 6, 1],
  VII: [6, 1, 3],
};

const PROGRESSIONS: readonly (readonly string[])[] = [
  ["i", "VII", "i", "i"],
  ["i", "IV", "i", "VII"],
  ["i", "III", "VII", "i"],
  ["i", "v", "IV", "i"],
  ["III", "VII", "i", "i"],
  ["i", "IV", "VII", "i"],
];

/** Which eighths of a 3/4 bar the arpeggio may touch, as chord-tone indices or -1 for silence. */
const PATTERNS: readonly (readonly number[])[] = [
  [0, 1, 2, 1, 2, 1],
  [0, 2, 1, 2, 0, 2],
  [0, -1, 1, 2, -1, 1],
  [0, 1, -1, 2, 1, -1],
  [0, -1, 2, -1, 1, -1],
];

/** MIDI note of a scale degree; degrees beyond 6 climb into the next octave. */
export function degreeToMidi(degree: number, base = D3): number {
  const octave = Math.floor(degree / 7);
  const step = ((degree % 7) + 7) % 7;
  return base + octave * 12 + (SCALE[step] as number);
}

export function inScale(midi: number): boolean {
  const pc = (((midi - D3) % 12) + 12) % 12;
  return (SCALE as readonly number[]).includes(pc);
}

export interface Composer {
  next(): Phrase;
}

export function createComposer(seed = 1): Composer {
  const rng = createRng(seed ^ 0x2f6e2b1);
  /** A "piece" is a few phrases at one tempo, then a long breath. */
  let left = 0;
  let beat = 0.83;
  let density = 0.6;
  let withLead = true;
  let leadDegree = 11;

  const next = (): Phrase => {
    if (left <= 0) {
      left = 3 + rng.int(3);
      beat = 60 / rng.range(64, 78);
      density = rng.range(0.45, 0.8);
      withLead = rng.chance(0.6);
      leadDegree = 10 + rng.int(5);
    }
    left--;

    const eighth = beat / 2;
    const bars = rng.pick(PROGRESSIONS);
    const pattern = rng.pick(PATTERNS);
    const notes: Note[] = [];
    const human = (): number => rng.range(-0.012, 0.012);
    let t = 0;

    bars.forEach((name, bar) => {
      const chord = CHORDS[name] as readonly [number, number, number];
      const last = bar === bars.length - 1;
      // The last bar slows down a little.
      const step = last ? eighth * 1.07 : eighth;

      // Bass: the root on the one, sometimes the fifth on the three.
      notes.push({ t: Math.max(0, t + human()), midi: degreeToMidi(chord[0], D3 - 12), dur: step * 5, vel: rng.range(0.7, 0.85), voice: "bass" });
      if (!last && rng.chance(0.35)) {
        notes.push({ t: t + step * 4 + human(), midi: degreeToMidi(chord[2], D3 - 12), dur: step * 2, vel: rng.range(0.45, 0.6), voice: "bass" });
      }

      // Arpeggio in the middle register. The final bar just lets the chord ring.
      for (let i = 0; i < 6; i++) {
        const tone = pattern[i] as number;
        if (tone < 0 || (i > 0 && !rng.chance(density))) continue;
        if (last && i > 2) break;
        const degree = (chord[tone] as number) + 7;
        const accent = i === 0 ? 0.2 : i === 4 ? 0.08 : 0;
        notes.push({ t: t + i * step + human(), midi: degreeToMidi(degree), dur: step * 3, vel: rng.range(0.4, 0.55) + accent, voice: "harp" });
      }

      // A few melody notes on top, moving by step, landing on a chord tone.
      if (withLead) {
        const spots = last ? [0] : rng.chance(0.5) ? [0, 2, 4] : [0, 3];
        for (const i of spots) {
          if (!last && !rng.chance(0.75)) continue;
          leadDegree += rng.pick([-2, -1, -1, 0, 1, 1, 2]);
          leadDegree = Math.max(9, Math.min(17, leadDegree));
          if (last || i === 0) {
            // On the one the melody lands on a tone of the chord; the phrase ends on one too.
            const tones = chord.flatMap((c) => [c + 7, c + 14]);
            leadDegree = tones.reduce((best, c) => (Math.abs(c - leadDegree) < Math.abs(best - leadDegree) ? c : best), tones[0] as number);
          }
          notes.push({ t: t + i * step + human() + 0.01, midi: degreeToMidi(leadDegree), dur: last ? step * 6 : step * 2.5, vel: rng.range(0.5, 0.68), voice: "lead" });
        }
      }
      t += step * 6;
    });

    for (const n of notes) n.t = Math.max(0, n.t);
    notes.sort((a, b) => a.t - b.t);
    // Let the last chord ring out, then breathe. After a piece, breathe long.
    const rest = left <= 0 ? rng.range(9, 16) : rng.range(2.5, 6);
    return { notes, length: t, rest };
  };

  return { next };
}
