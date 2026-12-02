/**
 * The sound of the tavern music (rule 36): a lute (Karplus-Strong string), a
 * soft recorder and a frame drum with a tambourine, scheduled bar by bar from
 * the planner in tune.ts. Everything is synthesised; nothing is loaded.
 *
 *   lute, bass ── body ──┐
 *   recorder ── breath ──┼─ mix ─ duck ─ level ─ out
 *   drums ───────────────┘
 *   victory sting ───────────────────────────── out
 */
import { createRng } from "../stage/rng.ts";
import { noiseBuffer } from "./beds.ts";
import { duckOps } from "./conductor.ts";
import type { MusicDirective } from "./conductor.ts";
import { createPlanner } from "./tune.ts";
import type { BarNote, Planner } from "./tune.ts";

type Ctx = BaseAudioContext;

export interface MusicBed {
  /** Call every frame; schedules the bars a little ahead and follows the directive. */
  tick(now: number, directive: MusicDirective): void;
  /** A cue sounds at `t`: the bed gives way to `depth` (a gain) for about 1.5 s. */
  duck(t: number, depth: number, hold?: number): void;
  /** The short victory figure at `t`. */
  sting(t: number): void;
}

/** Seconds of music scheduled ahead of the clock. */
const AHEAD = 1.6;
const hz = (midi: number): number => 440 * Math.pow(2, (midi - 69) / 12);

/**
 * A plucked string as a buffer: a noise burst circulating in a delay line with
 * a two-point average (Karplus-Strong). The period is a whole number of
 * samples plus the half sample the average adds; `rate` corrects the pitch.
 */
function string(ctx: Ctx, midi: number, seconds: number): { buffer: AudioBuffer; rate: number } {
  const sr = ctx.sampleRate;
  const want = hz(midi);
  const n = Math.max(2, Math.round(sr / want - 0.5));
  const rng = createRng(0x6c757465 + midi);
  const line = new Float32Array(n);
  // Warm start: lowpassed noise, so that the pluck is round, not a click.
  let lp = 0;
  for (let i = 0; i < n; i++) {
    lp += 0.55 * (rng.next() * 2 - 1 - lp);
    line[i] = lp;
  }
  const buffer = ctx.createBuffer(1, Math.floor(sr * seconds), sr);
  const out = buffer.getChannelData(0);
  const loss = want < 150 ? 0.9985 : 0.997;
  let at = 0;
  for (let i = 0; i < out.length; i++) {
    const next = (at + 1) % n;
    const v = line[at] as number;
    out[i] = v;
    line[at] = 0.5 * (v + (line[next] as number)) * loss;
    at = next;
  }
  return { buffer, rate: want / (sr / (n + 0.5)) };
}

export function createMusicBed(ctx: Ctx, out: AudioNode, seed: number): MusicBed {
  const planner: Planner = createPlanner(seed);
  const rng = createRng(seed ^ 0x7a11);
  const noise = noiseBuffer(ctx, seed + 41);
  const strings = new Map<number, { buffer: AudioBuffer; rate: number }>();
  const flute = (() => {
    const real = new Float32Array(6);
    const imag = Float32Array.of(0, 1, 0.14, 0.06, 0.02, 0.01);
    return ctx.createPeriodicWave(real, imag);
  })();

  const gain = (value: number, to?: AudioNode): GainNode => {
    const g = ctx.createGain();
    g.gain.value = value;
    if (to) g.connect(to);
    return g;
  };
  const filter = (type: BiquadFilterType, f: number, q = 0.7, g = 0): BiquadFilterNode => {
    const b = ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    b.gain.value = g;
    return b;
  };

  const level = gain(0, out);
  const ducker = gain(1, level);
  const mix = gain(1, ducker);
  // Lute body: a little warmth around 220 Hz, the top rolled off.
  const luteBus = gain(0.9);
  luteBus.connect(filter("peaking", 220, 0.8, 3)).connect(filter("lowpass", 4200)).connect(mix);
  const bassBus = gain(0.8);
  bassBus.connect(filter("lowpass", 700)).connect(mix);
  const fluteBus = gain(0.55);
  fluteBus.connect(filter("lowpass", 3200)).connect(mix);
  const drumBus = gain(0.8, mix);
  const stingBus = gain(1.2, out);
  // Rule 37: the heartbeat of a running ritual sits under the bed (it is ducked with it).
  const tensionBus = gain(0.9, mix);

  // ── voices ────────────────────────────────────────────────────────────────

  const pluck = (to: AudioNode, t: number, midi: number, dur: number, vel: number, pan: number): void => {
    let s = strings.get(midi);
    if (!s) {
      s = string(ctx, midi, 2.6);
      strings.set(midi, s);
    }
    const src = ctx.createBufferSource();
    src.buffer = s.buffer;
    src.playbackRate.value = s.rate;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vel * 1.4, t);
    // Damp the string when the note is over.
    g.gain.setTargetAtTime(0, t + Math.min(dur, 2), 0.14);
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    src.connect(g).connect(p).connect(to);
    src.start(t);
    src.stop(t + Math.min(dur, 2) + 1);
  };

  const recorder = (t: number, midi: number, dur: number, vel: number, to: AudioNode = fluteBus): void => {
    const f = hz(midi);
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(flute);
    osc.frequency.value = f;
    // Vibrato that sets in after the attack.
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 5.1;
    const depth = ctx.createGain();
    depth.gain.setValueAtTime(0, t);
    depth.gain.linearRampToValueAtTime(7, t + Math.min(0.4, dur));
    lfo.connect(depth).connect(osc.detune);
    const g = ctx.createGain();
    const peak = vel * 0.5;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.07);
    g.gain.setValueAtTime(peak * 0.88, t + Math.max(0.08, dur - 0.1));
    g.gain.setTargetAtTime(0, t + dur, 0.06);
    const p = ctx.createStereoPanner();
    p.pan.value = 0.22;
    osc.connect(g).connect(p).connect(to);
    // Breath: a little noise around the third harmonic.
    const air = ctx.createBufferSource();
    air.buffer = noise;
    air.loop = true;
    const band = filter("bandpass", Math.min(7000, f * 3), 2);
    const breath = ctx.createGain();
    breath.gain.setValueAtTime(0, t);
    breath.gain.linearRampToValueAtTime(peak * 0.16, t + 0.05);
    breath.gain.setTargetAtTime(0, t + dur, 0.05);
    air.connect(band).connect(breath).connect(p);
    const end = t + dur + 0.5;
    osc.start(t);
    lfo.start(t);
    air.start(t, rng.range(0, 1.5));
    osc.stop(end);
    lfo.stop(end);
    air.stop(end);
  };

  const burst = (t: number, type: BiquadFilterType, f: number, q: number, peak: number, decay: number, pan: number, to: AudioNode = drumBus): void => {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const b = filter(type, f, q);
    const g = ctx.createGain();
    g.gain.setValueAtTime(peak, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + decay);
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    src.connect(b).connect(g).connect(p).connect(to);
    src.start(t, rng.range(0, 1.5));
    src.stop(t + decay + 0.02);
  };

  const sine = (t: number, from: number, to: number, peak: number, decay: number, dest: AudioNode = drumBus): void => {
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + decay * 0.6);
    const g = ctx.createGain();
    g.gain.setValueAtTime(peak, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + decay);
    osc.connect(g).connect(dest);
    osc.start(t);
    osc.stop(t + decay + 0.02);
  };

  const frame = (t: number, vel: number): void => {
    sine(t, 130, 68, 0.9 * vel, 0.3);
    burst(t, "lowpass", 600, 0.7, 0.35 * vel, 0.05, -0.1);
  };
  const rim = (t: number, vel: number): void => {
    burst(t, "bandpass", 2100, 1.2, 0.45 * vel, 0.06, -0.15);
    sine(t, 300, 220, 0.18 * vel, 0.07);
  };
  const jingle = (t: number, vel: number): void => {
    burst(t, "highpass", 7000, 0.7, 0.22 * vel, 0.09, 0.3);
    burst(t + 0.028, "highpass", 8500, 0.7, 0.14 * vel, 0.07, 0.3);
  };

  const play = (t: number, n: BarNote): void => {
    switch (n.part) {
      case "bass":
        pluck(bassBus, t, n.midi, n.dur, n.vel, -0.1);
        break;
      case "lute":
        pluck(luteBus, t, n.midi, n.dur, n.vel, n.midi % 2 ? 0.25 : -0.2);
        break;
      case "flute":
        recorder(t, n.midi, n.dur, n.vel);
        break;
      case "frame":
        frame(t, n.vel);
        break;
      case "rim":
        rim(t, n.vel);
        break;
      case "jingle":
        jingle(t, n.vel);
        break;
    }
  };

  // ── scheduling ────────────────────────────────────────────────────────────

  let until = -1;
  let beatAt = -1;
  let appliedLevel = -1;
  let appliedFade = -1;

  const tick = (now: number, d: MusicDirective): void => {
    if (d.level !== appliedLevel || d.fade !== appliedFade) {
      appliedLevel = d.level;
      appliedFade = d.fade;
      // A fade of `fade` seconds: three time constants get to 95 %.
      level.gain.setTargetAtTime(d.level, now, d.fade / 3);
    }
    if (d.variant === null) {
      until = -1;
      beatAt = -1;
      return;
    }
    // Rule 37: a double thump whose gap shrinks and whose weight grows with the tension.
    const tension = d.tension ?? 0;
    if (tension <= 0) beatAt = -1;
    else {
      if (beatAt < 0) beatAt = now + 0.1;
      if (beatAt < now) beatAt = now + 0.05;
      while (beatAt < now + AHEAD) {
        const w = 0.18 + 0.4 * tension;
        sine(beatAt, 95, 48, w, 0.22, tensionBus);
        sine(beatAt + 0.17, 85, 44, w * 0.7, 0.2, tensionBus);
        beatAt += 1.15 - 0.6 * tension;
      }
    }
    if (until < 0) until = now + 0.15;
    if (until < now) until = now + 0.05;
    while (until < now + AHEAD) {
      const bar = planner.nextBar(d.variant);
      for (const n of bar.notes) play(until + n.t, n);
      until += bar.length;
    }
  };

  const duck = (t: number, depth: number, hold?: number): void => {
    for (const op of duckOps(t, depth, hold)) {
      if (op.kind === "cancel") ducker.gain.cancelScheduledValues(op.t);
      else ducker.gain.setTargetAtTime(op.value, op.t, op.tc);
    }
  };

  const sting = (t: number): void => {
    // D major, up and out: a victory, then a chord and the drum.
    const figure = [62, 66, 69, 74];
    figure.forEach((m, i) => {
      pluck(stingBus, t + i * 0.13, m, 1.2, 0.7, i % 2 ? 0.25 : -0.2);
    });
    pluck(stingBus, t + 0.55, 50, 1.6, 0.8, -0.1);
    for (const m of [62, 66, 69]) pluck(stingBus, t + 0.55, m, 1.6, 0.55, 0.1);
    recorder(t + 0.52, 78, 1.4, 0.8, stingBus);
    sine(t, 130, 68, 0.9, 0.3, stingBus);
    sine(t + 0.55, 130, 68, 0.9, 0.3, stingBus);
    burst(t + 0.55, "highpass", 7000, 0.7, 0.3, 0.2, 0.3, stingBus);
  };

  return { tick, duck, sting };
}
