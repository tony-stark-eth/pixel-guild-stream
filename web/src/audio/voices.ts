/**
 * The one-shot sounds and the plucked string of the music, built from
 * oscillators and noise. Every voice starts from silence and ends in silence
 * (no clicks), and cleans up after itself.
 */
import { createRng } from "../stage/rng.ts";
import type { Rng } from "../stage/rng.ts";
import { noiseBuffer } from "./beds.ts";
import type { Voice } from "./compose.ts";
import type { Cue, SoundId } from "./cues.ts";

type Ctx = BaseAudioContext;

export interface Kit {
  ctx: Ctx;
  noise: AudioBuffer;
  pluck: PeriodicWave;
  rng: Rng;
}

export function createKit(ctx: Ctx, seed: number): Kit {
  // A plucked string: strong fundamental, harmonics falling off quickly.
  const n = 14;
  const real = new Float32Array(n);
  const imag = new Float32Array(n);
  for (let k = 1; k < n; k++) imag[k] = 1 / Math.pow(k, 1.7);
  imag[2] = (imag[2] as number) * 1.3;
  return { ctx, noise: noiseBuffer(ctx, seed + 11), pluck: ctx.createPeriodicWave(real, imag), rng: createRng(seed + 23) };
}

// ── building blocks ─────────────────────────────────────────────────────────

/** Attack to `peak`, then an exponential fall to silence. Returns the end time. */
function strike(g: AudioParam, t: number, attack: number, peak: number, decay: number): number {
  const end = t + attack + decay;
  g.setValueAtTime(0, t);
  g.linearRampToValueAtTime(peak, t + attack);
  g.exponentialRampToValueAtTime(0.0001, end);
  g.setValueAtTime(0, end + 0.001);
  return end + 0.01;
}

interface ToneSpec {
  t: number;
  freq: number;
  /** Glide target, reached after `glide` seconds. */
  freqTo?: number;
  glide?: number;
  type?: OscillatorType;
  wave?: PeriodicWave;
  attack: number;
  decay: number;
  peak: number;
}

function tone(kit: Kit, dest: AudioNode, s: ToneSpec): void {
  const osc = kit.ctx.createOscillator();
  if (s.wave) osc.setPeriodicWave(s.wave);
  else osc.type = s.type ?? "sine";
  osc.frequency.setValueAtTime(s.freq, s.t);
  if (s.freqTo !== undefined) osc.frequency.exponentialRampToValueAtTime(s.freqTo, s.t + (s.glide ?? s.attack + s.decay));
  const g = kit.ctx.createGain();
  const end = strike(g.gain, s.t, s.attack, s.peak, s.decay);
  osc.connect(g).connect(dest);
  osc.start(s.t);
  osc.stop(end);
}

interface BurstSpec {
  t: number;
  attack: number;
  decay: number;
  peak: number;
  filter: BiquadFilterType;
  freq: number;
  freqTo?: number;
  q?: number;
}

/** A piece of noise through a filter. */
function burst(kit: Kit, dest: AudioNode, s: BurstSpec): void {
  const src = kit.ctx.createBufferSource();
  src.buffer = kit.noise;
  src.loop = true;
  const f = kit.ctx.createBiquadFilter();
  f.type = s.filter;
  f.frequency.setValueAtTime(s.freq, s.t);
  if (s.freqTo !== undefined) f.frequency.exponentialRampToValueAtTime(s.freqTo, s.t + s.attack + s.decay);
  f.Q.value = s.q ?? 0.7;
  const g = kit.ctx.createGain();
  const end = strike(g.gain, s.t, s.attack, s.peak, s.decay);
  src.connect(f).connect(g).connect(dest);
  // Start somewhere else in the noise each time.
  src.start(s.t, kit.rng.range(0, 1.5));
  src.stop(end);
}

/** A struck piece of metal or glass: a handful of partials that die at different speeds. */
function partials(kit: Kit, dest: AudioNode, t: number, base: number, ratios: readonly number[], amps: readonly number[], decays: readonly number[], peak: number, attack = 0.002): void {
  ratios.forEach((r, i) => {
    tone(kit, dest, { t, freq: base * r, attack, decay: decays[i] ?? 0.1, peak: peak * (amps[i] ?? 0.2) });
  });
}

/** Where the voice sits in the stereo image; moving sounds travel to `panTo`. */
function place(kit: Kit, out: AudioNode, cue: Cue, t: number, travel: number, trim: number): AudioNode {
  const p = kit.ctx.createStereoPanner();
  p.pan.setValueAtTime(cue.pan, t);
  if (cue.panTo !== undefined) p.pan.linearRampToValueAtTime(cue.panTo, t + travel);
  const g = kit.ctx.createGain();
  g.gain.value = cue.gain * trim;
  g.connect(p).connect(out);
  return g;
}

// ── work ────────────────────────────────────────────────────────────────────

const hammer = (kit: Kit, d: AudioNode, t: number, c: Cue): void => {
  partials(kit, d, t, 1650 * c.pitch, [1, 1.52, 2.31, 3.17, 4.4], [1, 0.6, 0.45, 0.3, 0.2], [0.26, 0.19, 0.13, 0.09, 0.06], 0.3);
  burst(kit, d, { t, attack: 0.001, decay: 0.012, peak: 0.35, filter: "highpass", freq: 3000 });
  tone(kit, d, { t, freq: 140, freqTo: 90, attack: 0.002, decay: 0.07, peak: 0.3 });
};

const sword = (kit: Kit, d: AudioNode, t: number, c: Cue): void => {
  // The swing, then the blade on straw and wood.
  burst(kit, d, { t, attack: 0.06, decay: 0.05, peak: 0.12, filter: "bandpass", freq: 1200 * c.pitch, freqTo: 3200 * c.pitch, q: 1.2 });
  const hit = t + 0.09;
  burst(kit, d, { t: hit, attack: 0.002, decay: 0.08, peak: 0.5, filter: "lowpass", freq: 900 * c.pitch });
  tone(kit, d, { t: hit, freq: 170 * c.pitch, freqTo: 105, attack: 0.002, decay: 0.07, peak: 0.35 });
  tone(kit, d, { t: hit, freq: 2800 * c.pitch, attack: 0.001, decay: 0.07, peak: 0.06 });
};

const page = (kit: Kit, d: AudioNode, t: number, c: Cue): void => {
  burst(kit, d, { t, attack: 0.02, decay: 0.05, peak: 0.12, filter: "bandpass", freq: 4000 * c.pitch, q: 0.6 });
  burst(kit, d, { t: t + 0.09, attack: 0.03, decay: 0.08, peak: 0.16, filter: "bandpass", freq: 3200 * c.pitch, freqTo: 5200, q: 0.6 });
};

const quill = (kit: Kit, d: AudioNode, t: number, c: Cue): void => {
  for (let i = 0; i < 3; i++) {
    burst(kit, d, { t: t + i * 0.11, attack: 0.015, decay: 0.07, peak: 0.1 - i * 0.015, filter: "bandpass", freq: (3000 + i * 300) * c.pitch, q: 2 });
  }
};

const crystal = (kit: Kit, d: AudioNode, t: number, c: Cue): void => {
  const base = 1318.5 * c.pitch;
  for (const [r, a] of [
    [1, 1],
    [1.5, 0.6],
    [2, 0.4],
  ] as const) {
    tone(kit, d, { t, freq: base * r, attack: 0.06, decay: 1.1, peak: 0.07 * a });
    // A second string, slightly off: the shimmer.
    tone(kit, d, { t, freq: base * r + 3, attack: 0.08, decay: 0.9, peak: 0.05 * a });
  }
};

const bloop = (kit: Kit, d: AudioNode, t: number, c: Cue): void => {
  tone(kit, d, { t, freq: 260 * c.pitch, freqTo: 620 * c.pitch, glide: 0.08, attack: 0.008, decay: 0.09, peak: 0.25 });
};

const tinker = (kit: Kit, d: AudioNode, t: number, c: Cue): void => {
  partials(kit, d, t, 2450 * c.pitch, [1, 1.56], [1, 0.6], [0.07, 0.05], 0.12, 0.001);
  burst(kit, d, { t, attack: 0.001, decay: 0.008, peak: 0.12, filter: "highpass", freq: 4000 });
};

const thud = (kit: Kit, d: AudioNode, t: number, c: Cue): void => {
  tone(kit, d, { t, freq: 170 * c.pitch, freqTo: 95, attack: 0.003, decay: 0.09, peak: 0.4 });
  burst(kit, d, { t, attack: 0.002, decay: 0.04, peak: 0.2, filter: "lowpass", freq: 500 });
};

// ── events ──────────────────────────────────────────────────────────────────

const fail = (kit: Kit, d: AudioNode, t: number, c: Cue): void => {
  // Two low knocks, the second lower: "that did not work".
  tone(kit, d, { t, freq: 130 * c.pitch, freqTo: 88, attack: 0.003, decay: 0.16, peak: 0.5 });
  burst(kit, d, { t, attack: 0.002, decay: 0.05, peak: 0.3, filter: "bandpass", freq: 520, q: 6 });
  tone(kit, d, { t: t + 0.17, freq: 100 * c.pitch, freqTo: 68, attack: 0.003, decay: 0.2, peak: 0.42 });
  burst(kit, d, { t: t + 0.17, attack: 0.002, decay: 0.05, peak: 0.2, filter: "bandpass", freq: 400, q: 6 });
};

const ok = (kit: Kit, d: AudioNode, t: number, c: Cue): void => {
  tone(kit, d, { t, freq: 880 * c.pitch, wave: kit.pluck, attack: 0.004, decay: 0.45, peak: 0.12 });
  tone(kit, d, { t: t + 0.09, freq: 1174.7 * c.pitch, wave: kit.pluck, attack: 0.004, decay: 0.6, peak: 0.12 });
};

const poof = (kit: Kit, d: AudioNode, t: number, c: Cue): void => {
  burst(kit, d, { t, attack: 0.015, decay: 0.22, peak: 0.3, filter: "lowpass", freq: 750 * c.pitch, freqTo: 260 });
};

const courier = (kit: Kit, d: AudioNode, t: number, c: Cue): void => {
  // Paper wings: six soft beats.
  for (let i = 0; i < 6; i++) {
    burst(kit, d, { t: t + i * 0.16, attack: 0.02, decay: 0.05, peak: 0.16 - i * 0.015, filter: "bandpass", freq: (i % 2 ? 800 : 1100) * c.pitch, q: 1 });
  }
};

/** Rule 33: an agent's small hit: a quick swish and a dull knock on the shell. */
const hit = (kit: Kit, d: AudioNode, t: number, c: Cue): void => {
  burst(kit, d, { t, attack: 0.03, decay: 0.05, peak: 0.1, filter: "bandpass", freq: 1500 * c.pitch, freqTo: 3200 * c.pitch, q: 1.2 });
  const land = t + 0.17;
  tone(kit, d, { t: land, freq: 210 * c.pitch, freqTo: 120, attack: 0.002, decay: 0.07, peak: 0.34 });
  burst(kit, d, { t: land, attack: 0.001, decay: 0.03, peak: 0.25, filter: "bandpass", freq: 1800 * c.pitch, q: 2 });
};

/** Rule 33: a viewer's `!attack`: a rising whoosh, then a crunch on the shell and a bright ring. */
const smash = (kit: Kit, d: AudioNode, t: number, c: Cue): void => {
  burst(kit, d, { t, attack: 0.3, decay: 0.12, peak: 0.18, filter: "bandpass", freq: 700 * c.pitch, freqTo: 4200 * c.pitch, q: 1.4 });
  tone(kit, d, { t, freq: 400 * c.pitch, freqTo: 1500 * c.pitch, glide: 0.4, type: "triangle", attack: 0.1, decay: 0.34, peak: 0.07 });
  const land = t + 0.5;
  tone(kit, d, { t: land, freq: 150 * c.pitch, freqTo: 70, attack: 0.002, decay: 0.16, peak: 0.5 });
  burst(kit, d, { t: land, attack: 0.001, decay: 0.09, peak: 0.45, filter: "lowpass", freq: 1400 * c.pitch });
  partials(kit, d, land, 1400 * c.pitch, [1, 1.5, 2.2], [1, 0.5, 0.3], [0.3, 0.22, 0.15], 0.14);
};

const order = (kit: Kit, d: AudioNode, t: number): void => {
  // The scroll flutters through the hall and lands on the board: a small gong.
  for (let i = 0; i < 4; i++) {
    burst(kit, d, { t: t + i * 0.2, attack: 0.03, decay: 0.07, peak: 0.1, filter: "highpass", freq: 2200 + i * 300 });
  }
  const land = t + 1.45;
  partials(kit, d, land, 392, [1, 2, 2.76, 4.07, 5.4], [1, 0.5, 0.35, 0.2, 0.1], [1.8, 1.2, 0.8, 0.5, 0.3], 0.1, 0.004);
  tone(kit, d, { t: land, freq: 196, freqTo: 180, attack: 0.004, decay: 0.12, peak: 0.12 });
};

const cart = (kit: Kit, d: AudioNode, t: number, c: Cue): void => {
  // The load drops in, then wheels on planks until the cart is out of the gate.
  thud(kit, d, t + 0.42, c);
  const ctx = kit.ctx;
  const from = t + 0.8;
  const to = t + 3.4;
  const src = ctx.createBufferSource();
  src.buffer = kit.noise;
  src.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.value = 190;
  const bumps = ctx.createGain();
  bumps.gain.value = 0.6;
  const lfo = ctx.createOscillator();
  lfo.type = "triangle";
  lfo.frequency.setValueAtTime(6, from);
  lfo.frequency.linearRampToValueAtTime(10, to);
  const depth = ctx.createGain();
  depth.gain.value = 0.4;
  lfo.connect(depth).connect(bumps.gain);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, from);
  g.gain.linearRampToValueAtTime(0.9, from + 0.25);
  g.gain.setValueAtTime(0.9, to - 1);
  g.gain.linearRampToValueAtTime(0, to);
  src.connect(f).connect(bumps).connect(g).connect(d);
  src.start(from, 0.3);
  src.stop(to + 0.05);
  lfo.start(from);
  lfo.stop(to + 0.05);
  // The axle complains.
  for (const [at, hz] of [
    [1.0, 310],
    [1.75, 345],
    [2.45, 290],
  ] as const) {
    tone(kit, d, { t: t + at, freq: hz, freqTo: hz * 1.25, type: "sawtooth", attack: 0.03, decay: 0.12, peak: 0.035 });
  }
};

const GLITTER = [1174.7, 1318.5, 1568, 1760, 2093, 2349.3, 2637] as const;

const chest = (kit: Kit, d: AudioNode, t: number, c: Cue): void => {
  const ctx = kit.ctx;
  // The lid creaks open ...
  const f = ctx.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = 620;
  f.Q.value = 3;
  f.connect(d);
  tone(kit, f, { t, freq: 92, freqTo: 150, glide: 0.34, type: "sawtooth", attack: 0.04, decay: 0.32, peak: 0.3 });
  // ... falls back against the wall ...
  thud(kit, d, t + 0.38, c);
  // ... and the gold shows: an open fifth and a scatter of small bells.
  for (const [i, hz] of [587.3, 880, 1174.7].entries()) {
    tone(kit, d, { t: t + 0.45 + i * 0.06, freq: hz, wave: kit.pluck, attack: 0.004, decay: 1.2, peak: 0.13 });
  }
  for (let i = 0; i < 10; i++) {
    const at = t + 0.5 + i * 0.14 + kit.rng.range(0, 0.08);
    tone(kit, d, { t: at, freq: kit.rng.pick(GLITTER), attack: 0.003, decay: kit.rng.range(0.3, 0.6), peak: 0.07 * (1 - i * 0.06) });
  }
};

/** One brass note: two saws through a filter that opens with the attack. */
function brass(kit: Kit, dest: AudioNode, t: number, hz: number, dur: number, peak: number): void {
  const ctx = kit.ctx;
  const f = ctx.createBiquadFilter();
  f.type = "lowpass";
  f.Q.value = 1;
  f.frequency.setValueAtTime(500, t);
  f.frequency.linearRampToValueAtTime(2400, t + 0.05);
  f.frequency.setTargetAtTime(1500, t + 0.05, 0.2);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + 0.03);
  g.gain.setTargetAtTime(peak * 0.75, t + 0.03, 0.1);
  g.gain.setTargetAtTime(0, t + dur, 0.045);
  f.connect(g).connect(dest);
  for (const cents of [-5, 5]) {
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.value = hz;
    osc.detune.value = cents;
    osc.connect(f);
    osc.start(t);
    osc.stop(t + dur + 0.4);
  }
}

const fanfare = (kit: Kit, d: AudioNode, t: number): void => {
  // Three quick steps up and a held chord: D G B | D with G and B below.
  const step = 0.17;
  brass(kit, d, t, 293.7, 0.13, 0.11);
  brass(kit, d, t + step, 392, 0.13, 0.11);
  brass(kit, d, t + 2 * step, 493.9, 0.13, 0.11);
  const hold = t + 3 * step;
  brass(kit, d, hold, 587.3, 1.0, 0.1);
  brass(kit, d, hold, 493.9, 1.0, 0.06);
  brass(kit, d, hold, 392, 1.0, 0.06);
  tone(kit, d, { t: hold, freq: 98, freqTo: 72, attack: 0.004, decay: 0.3, peak: 0.4 });
};

const alarm = (kit: Kit, d: AudioNode, t: number): void => {
  // The bell on the beam, five strokes, each a little weaker.
  const ratios = [0.5, 1, 1.183, 1.506, 2, 2.514, 2.662, 3.011];
  const amps = [0.25, 1, 0.5, 0.35, 0.45, 0.2, 0.15, 0.15];
  const decays = [1.6, 1.3, 1.0, 0.8, 0.7, 0.45, 0.4, 0.3];
  [1, 0.9, 0.8, 0.65, 0.5].forEach((level, i) => {
    const at = t + i * 0.48;
    partials(kit, d, at, 659.3, ratios, amps, decays, 0.2 * level);
    burst(kit, d, { t: at, attack: 0.001, decay: 0.01, peak: 0.25 * level, filter: "bandpass", freq: 2500, q: 1 });
  });
};

type OneShot = (kit: Kit, dest: AudioNode, t: number, cue: Cue) => void;

/** `trim` balances the sounds against each other (measured, see docs/ton.md). */
const SOUNDS: Record<SoundId, { play: OneShot; travel: number; trim: number }> = {
  hammer: { play: hammer, travel: 0, trim: 0.36 },
  sword: { play: sword, travel: 0, trim: 0.52 },
  page: { play: page, travel: 0, trim: 1.3 },
  quill: { play: quill, travel: 0, trim: 3.2 },
  crystal: { play: crystal, travel: 0, trim: 1.0 },
  bloop: { play: bloop, travel: 0, trim: 1.0 },
  tinker: { play: tinker, travel: 0, trim: 0.9 },
  thud: { play: thud, travel: 0, trim: 0.6 },
  fail: { play: fail, travel: 0, trim: 0.3 },
  ok: { play: ok, travel: 0, trim: 1.4 },
  hit: { play: hit, travel: 0, trim: 0.9 },
  smash: { play: smash, travel: 0, trim: 0.7 },
  poof: { play: poof, travel: 0, trim: 1.8 },
  courier: { play: courier, travel: 1.2, trim: 1.8 },
  order: { play: order, travel: 1.45, trim: 1.0 },
  cart: { play: cart, travel: 3.4, trim: 0.7 },
  chest: { play: chest, travel: 0, trim: 1.0 },
  fanfare: { play: fanfare, travel: 0, trim: 1.0 },
  alarm: { play: alarm, travel: 0, trim: 0.8 },
};

/** Plays one cue at time `t` into `out`. */
export function playCue(kit: Kit, out: AudioNode, cue: Cue, t: number): void {
  const s = SOUNDS[cue.sound];
  s.play(kit, place(kit, out, cue, t, s.travel, s.trim), t, cue);
}

// ── music ───────────────────────────────────────────────────────────────────

const VOICES: Record<Voice, { gain: number; ring: number; pan: number; bright: number }> = {
  bass: { gain: 0.5, ring: 2.2, pan: -0.1, bright: 5 },
  harp: { gain: 0.3, ring: 1.5, pan: 0.25, bright: 7 },
  lead: { gain: 0.36, ring: 1.9, pan: -0.2, bright: 8 },
};

/** One plucked note of the tavern music. */
export function pluckNote(kit: Kit, out: AudioNode, t: number, midi: number, dur: number, vel: number, voice: Voice): void {
  const ctx = kit.ctx;
  const v = VOICES[voice];
  const hz = 440 * Math.pow(2, (midi - 69) / 12);
  const osc = ctx.createOscillator();
  osc.setPeriodicWave(kit.pluck);
  osc.frequency.value = hz;
  // The string is bright when plucked and mellows as it rings.
  const f = ctx.createBiquadFilter();
  f.type = "lowpass";
  f.Q.value = 0.6;
  f.frequency.setValueAtTime(Math.min(9000, hz * v.bright * (0.7 + vel * 0.6)), t);
  f.frequency.exponentialRampToValueAtTime(Math.max(300, hz * 2), t + 0.35);
  const g = ctx.createGain();
  const peak = v.gain * vel;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + 0.004);
  g.gain.setTargetAtTime(0, t + 0.004, v.ring / 3);
  // Damp the string when the note is over.
  g.gain.setTargetAtTime(0, t + dur, 0.12);
  const p = ctx.createStereoPanner();
  p.pan.value = voice === "harp" ? (midi % 2 ? v.pan : -v.pan) : v.pan;
  osc.connect(f).connect(g).connect(p).connect(out);
  osc.start(t);
  osc.stop(t + dur + 0.9);
}
