/**
 * The tavern tune as notes (rule 36). No DOM, no audio API: this file decides
 * what is played, music.ts makes the sound.
 *
 * An endless stream of original 8-bar phrases in 4/4 for a lute, a recorder and
 * a frame drum with a tambourine. Every phrase is drawn fresh from a seeded rng
 * (folk modes at 80..100 BPM), so nothing repeats audibly for hours; the boss
 * fight has its own stream in a tense mode.
 */
import { createRng } from "../stage/rng.ts";
import type { Rng } from "../stage/rng.ts";

export type Variant = "normal" | "break" | "boss";
export type Part = "bass" | "lute" | "flute" | "frame" | "rim" | "jingle";
export type ModeName = "dorian" | "mixolydian" | "phrygian";

export interface NoteEvent {
  /** Beats from the start of the phrase. */
  beat: number;
  part: Part;
  /** MIDI note; the drums ignore it. */
  midi: number;
  /** Beats the note sounds before it is damped. */
  len: number;
  /** 0..1 */
  vel: number;
}

export interface Phrase {
  /** Same notes, same id. */
  id: string;
  mode: ModeName;
  bpm: number;
  /** Always BARS * 4. */
  beats: number;
  events: NoteEvent[];
}

export interface BarNote {
  /** Seconds from the start of the bar. */
  t: number;
  part: Part;
  midi: number;
  dur: number;
  vel: number;
}

export interface BarPlan {
  /** Seconds the bar lasts. */
  length: number;
  notes: BarNote[];
  /** Position in the stream: which phrase (counted per stream) and which bar of it. */
  phrase: number;
  bar: number;
  variant: Variant;
}

export const BARS = 8;
export const BEATS_PER_BAR = 4;

const MODES: Record<ModeName, { root: number; scale: readonly number[] }> = {
  dorian: { root: 50, scale: [0, 2, 3, 5, 7, 9, 10] }, // D
  mixolydian: { root: 55, scale: [0, 2, 4, 5, 7, 9, 10] }, // G
  phrygian: { root: 50, scale: [0, 1, 3, 5, 7, 8, 10] }, // D, the tense one
};

/** Four chords of two bars each, as scale degrees of the chord roots. The last one always lands on the root. */
const PROGRESSIONS: Record<ModeName, readonly (readonly number[])[]> = {
  dorian: [
    [0, 6, 0, 6],
    [0, 3, 0, 6],
    [0, 2, 6, 0],
    [0, 4, 3, 0],
    [2, 6, 3, 0],
  ],
  mixolydian: [
    [0, 6, 3, 0],
    [0, 6, 0, 3],
    [0, 3, 6, 0],
    [0, 1, 6, 0],
  ],
  phrygian: [
    [0, 1, 0, 1],
    [0, 1, 6, 0],
    [0, 3, 1, 0],
    [0, 6, 1, 0],
  ],
};

/** The lute's eighths over a bar: a chord tone (0 root, 1 third, 2 fifth, 3 octave) or -1 for none. */
const ARPEGGIOS: readonly (readonly number[])[] = [
  [0, 1, 2, 1, 3, 1, 2, 1],
  [0, -1, 1, 2, 3, -1, 2, 1],
  [0, 2, 1, 2, 0, 2, 1, 2],
  [0, 1, -1, 2, 1, -1, 3, 2],
  [0, -1, 2, 1, -1, 2, 3, -1],
];

/** The recorder's rhythm over a bar in beats; a negative number is a rest. Each sums to 4. */
const RHYTHMS: readonly (readonly number[])[] = [
  [1, 0.5, 0.5, 1, 1],
  [1.5, 0.5, 1, 1],
  [2, 1, 1],
  [0.5, 0.5, 1, 2],
  [1, 1, 2],
  [0.75, 0.25, 1, 2],
  [-1, 0.5, 0.5, 1, 1],
  [1, 1, 1, 0.5, 0.5],
  [0.5, 0.5, 0.5, 0.5, 2],
  [-0.5, 0.5, 1, 2],
];

function degreeToMidi(mode: ModeName, degree: number): number {
  const m = MODES[mode];
  const octave = Math.floor(degree / 7);
  const step = ((degree % 7) + 7) % 7;
  return m.root + octave * 12 + (m.scale[step] as number);
}

export function inMode(mode: ModeName, midi: number): boolean {
  const m = MODES[mode];
  const pc = (((midi - m.root) % 12) + 12) % 12;
  return m.scale.includes(pc);
}

function hash(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return h.toString(16).padStart(8, "0");
}

/** Drum pattern of one bar; the boss gets a driving eighth-note pulse. */
function drumBar(rng: Rng, bar: number, last: boolean, boss: boolean, jingles: boolean, out: NoteEvent[]): void {
  const at = bar * BEATS_PER_BAR;
  const hit = (part: Part, beat: number, vel: number): void => {
    out.push({ beat: at + beat, part, midi: 0, len: 0.25, vel });
  };
  if (boss) {
    hit("frame", 0, 0.95);
    hit("frame", 1.5, 0.7);
    hit("frame", 2, 0.9);
    if (!last || rng.chance(0.5)) hit("frame", 3.5, 0.65);
    hit("rim", 1, 0.7);
    hit("rim", 3, 0.7);
    for (let i = 0; i < 8; i++) hit("jingle", i * 0.5 + 0.25, i % 2 ? 0.5 : 0.3);
    return;
  }
  hit("frame", 0, 0.85);
  if (last) return;
  hit("frame", 2, 0.7);
  hit("rim", 1, 0.45);
  hit("rim", 3, 0.5);
  if (rng.chance(0.35)) hit("rim", 3.5, 0.25);
  if (jingles) for (const b of [0.5, 1.5, 2.5, 3.5]) hit("jingle", b, b === 1.5 || b === 3.5 ? 0.5 : 0.35);
}

export function makePhrase(rng: Rng, kind: "folk" | "boss"): Phrase {
  const boss = kind === "boss";
  const mode: ModeName = boss ? "phrygian" : rng.pick(["dorian", "mixolydian"] as const);
  const bpm = boss ? Math.round(rng.range(104, 116)) : Math.round(rng.range(80, 100));
  const chords = rng.pick(PROGRESSIONS[mode]);
  const arpA = rng.pick(ARPEGGIOS);
  const arpB = rng.pick(ARPEGGIOS);
  const rhythmA = rng.pick(RHYTHMS);
  const rhythmB = rng.pick(RHYTHMS);
  const jingles = boss || rng.chance(0.6);
  const events: NoteEvent[] = [];
  const human = (): number => rng.range(-0.012, 0.012);
  let melody = 10 + rng.int(4);

  for (let bar = 0; bar < BARS; bar++) {
    const last = bar === BARS - 1;
    const root = chords[Math.floor(bar / 2)] as number;
    const chord = [root, root + 2, root + 4, root + 7];
    const at = bar * BEATS_PER_BAR;

    // Bass: the root on the one, the fifth on the three.
    events.push({ beat: at, part: "bass", midi: degreeToMidi(mode, root - 7), len: last ? 3.5 : 2.5, vel: rng.range(0.75, 0.9) });
    if (!last) events.push({ beat: at + 2, part: "bass", midi: degreeToMidi(mode, root - 3), len: 1.5, vel: rng.range(0.5, 0.65) });

    // Lute: an eighth-note arpeggio, the last bar only rings.
    const arp = bar < 4 ? arpA : arpB;
    for (let i = 0; i < 8; i++) {
      const tone = arp[i] as number;
      if (tone < 0 || (last && i > 0)) continue;
      const accent = i === 0 ? 0.2 : i % 2 === 0 ? 0.08 : 0;
      let degree = (chord[tone] as number) + 7;
      while (degree > 11) degree -= 7;
      events.push({ beat: at + i * 0.5 + human(), part: "lute", midi: degreeToMidi(mode, degree), len: 1.6, vel: rng.range(0.4, 0.52) + accent });
    }

    // Recorder: stepwise, a chord tone on the strong places, the phrase ends on the root.
    const rhythm = bar < 4 ? (bar % 2 ? rhythmB : rhythmA) : bar % 2 ? rhythmA : rhythmB;
    let beat = 0;
    if (last) {
      melody = [root, root + 7, root + 2].reduce((best, d) => (Math.abs(d + 7 - melody) < Math.abs(best + 7 - melody) ? d : best), root) + 7;
      events.push({ beat: at, part: "flute", midi: degreeToMidi(mode, melody), len: 3.6, vel: 0.7 });
    } else {
      for (const r of rhythm) {
        const len = Math.abs(r);
        if (r > 0) {
          melody += rng.pick([-2, -1, -1, 0, 1, 1, 2]);
          melody = Math.max(9, Math.min(15, melody));
          if (beat === 0 || beat === 2) {
            const tones = chord.flatMap((d) => [d + 7, d + 14]).filter((d) => d >= 9 && d <= 15);
            melody = tones.reduce((best, d) => (Math.abs(d - melody) < Math.abs(best - melody) ? d : best), tones[0] as number);
          }
          events.push({ beat: at + beat, part: "flute", midi: degreeToMidi(mode, melody), len: Math.max(0.4, len * 0.92), vel: rng.range(0.55, 0.72) });
        }
        beat += len;
      }
    }
    drumBar(rng, bar, last, boss, jingles, events);
  }

  for (const e of events) e.beat = Math.max(0, e.beat);
  events.sort((a, b) => a.beat - b.beat);
  return { id: hash(JSON.stringify(events) + mode + bpm), mode, bpm, beats: BARS * BEATS_PER_BAR, events };
}

/** The phrases of one stream, drawn one after the other. Never twice in a row. */
export function createPhraseStream(seed: number, kind: "folk" | "boss"): { next(): Phrase } {
  const rng = createRng(seed ^ (kind === "boss" ? 0x5bd1e995 : 0x2f6e2b1));
  let previous = "";
  return {
    next: () => {
      let p = makePhrase(rng, kind);
      while (p.id === previous) p = makePhrase(rng, kind);
      previous = p.id;
      return p;
    },
  };
}

/**
 * Break variant: half the density. Only what falls on the beat, the recorder
 * on the strong beats, a single drum stroke per bar, no tambourine.
 */
export function thinForBreak(events: readonly NoteEvent[]): NoteEvent[] {
  return events.filter((e) => {
    const inBar = e.beat % BEATS_PER_BAR;
    switch (e.part) {
      case "bass":
        return true;
      case "lute":
        return Number.isInteger(e.beat);
      case "flute":
        return inBar % 2 === 0;
      case "frame":
        return inBar === 0;
      default:
        return false;
    }
  });
}

export interface Planner {
  /** The next bar of the music for `variant`, in order; time is the caller's business. */
  nextBar(variant: Variant): BarPlan;
}

/**
 * Walks through the phrases bar by bar so that a change of variant takes
 * effect at the next bar line. The folk stream keeps its place while the boss
 * theme plays and goes on where it stopped; the boss theme starts at its head.
 */
export function createPlanner(seed = 1): Planner {
  const folk = createPhraseStream(seed, "folk");
  const dark = createPhraseStream(seed, "boss");
  let folkPhrase = folk.next();
  let darkPhrase = dark.next();
  let folkBar = 0;
  let darkBar = 0;
  let folkCount = 0;
  let darkCount = 0;
  let wasBoss = false;

  return {
    nextBar(variant) {
      const boss = variant === "boss";
      if (boss && !wasBoss) {
        darkPhrase = dark.next();
        darkCount++;
        darkBar = 0;
      }
      wasBoss = boss;
      let phrase = boss ? darkPhrase : folkPhrase;
      let bar = boss ? darkBar : folkBar;
      const count = boss ? darkCount : folkCount;
      const events = variant === "break" ? thinForBreak(phrase.events) : phrase.events;
      const from = bar * BEATS_PER_BAR;
      const spb = 60 / phrase.bpm;
      const notes: BarNote[] = events
        .filter((e) => e.beat >= from && e.beat < from + BEATS_PER_BAR)
        .map((e) => ({ t: (e.beat - from) * spb, part: e.part, midi: e.midi, dur: e.len * spb, vel: e.vel }));
      const plan: BarPlan = { length: BEATS_PER_BAR * spb, notes, phrase: count, bar, variant };

      bar++;
      if (bar >= BARS) {
        bar = 0;
        phrase = boss ? dark.next() : folk.next();
        if (boss) {
          darkPhrase = phrase;
          darkCount++;
        } else {
          folkPhrase = phrase;
          folkCount++;
        }
      }
      if (boss) darkBar = bar;
      else folkBar = bar;
      return plan;
    },
  };
}
