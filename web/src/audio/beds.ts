/**
 * Buffers that are computed once per audio context: the looping beds (fire,
 * room, cauldron), the noise the one-shot voices cut their bursts from, and
 * the impulse response of the hall. Everything is seeded, nothing is loaded.
 */
import { createRng } from "../stage/rng.ts";
import type { Rng } from "../stage/rng.ts";

type Ctx = BaseAudioContext;

function channel(buffer: AudioBuffer, i: number): Float32Array {
  return buffer.getChannelData(i);
}

/** Two seconds of white noise, mono. */
export function noiseBuffer(ctx: Ctx, seed: number): AudioBuffer {
  const rng = createRng(seed);
  const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 2), ctx.sampleRate);
  const d = channel(buffer, 0);
  for (let i = 0; i < d.length; i++) d[i] = rng.next() * 2 - 1;
  return buffer;
}

/** Fades the tail into the head so that the loop has no seam. */
function closeLoop(d: Float32Array, fade: number): void {
  const n = d.length - fade;
  for (let i = 0; i < fade; i++) {
    const w = i / fade;
    // The tail beyond n is what would have come before the start.
    d[i] = (d[i] as number) * w + (d[n + i] as number) * (1 - w);
  }
}

/**
 * Brown noise, stereo: the low breath of the fire and the room. The returned
 * loop is `seconds` long.
 */
export function rumbleBuffer(ctx: Ctx, seed: number, seconds = 6): AudioBuffer {
  const rng = createRng(seed);
  const sr = ctx.sampleRate;
  const fade = Math.floor(sr * 0.5);
  const length = Math.floor(sr * seconds);
  const buffer = ctx.createBuffer(2, length, sr);
  for (let c = 0; c < 2; c++) {
    const raw = new Float32Array(length + fade);
    let v = 0;
    let peak = 0;
    for (let i = 0; i < raw.length; i++) {
      v = (v + (rng.next() * 2 - 1) * 0.02) * 0.998;
      raw[i] = v;
      peak = Math.max(peak, Math.abs(v));
    }
    closeLoop(raw, fade);
    const d = channel(buffer, c);
    for (let i = 0; i < length; i++) d[i] = (raw[i] as number) / peak;
  }
  return buffer;
}

function addBurst(d: Float32Array, at: number, samples: number, amp: number, rng: Rng): void {
  // A crackle: a click of noise that dies within milliseconds, slightly rounded at the start.
  let last = 0;
  for (let i = 0; i < samples && at + i < d.length; i++) {
    const env = Math.exp((-5 * i) / samples) * Math.min(1, i / 3);
    const x = rng.next() * 2 - 1;
    // Differencing takes the low end out: a tick, not a thump.
    d[at + i] = (d[at + i] as number) + (x - 0.85 * last) * env * amp;
    last = x;
  }
}

/** Crackles of the fire as a loop, stereo, each crackle somewhere in the stereo image. */
export function crackleBuffer(ctx: Ctx, seed: number, seconds = 11): AudioBuffer {
  const rng = createRng(seed);
  const sr = ctx.sampleRate;
  const length = Math.floor(sr * seconds);
  const buffer = ctx.createBuffer(2, length, sr);
  const left = channel(buffer, 0);
  const right = channel(buffer, 1);
  let t = 0.05;
  while (t < seconds - 0.05) {
    // Mostly small ticks, now and then a pop, sometimes a little run of them.
    const big = rng.chance(0.07);
    const amp = big ? rng.range(0.28, 0.42) : Math.pow(rng.next(), 2.2) * 0.3 + 0.05;
    const samples = Math.floor(sr * (big ? rng.range(0.008, 0.02) : rng.range(0.002, 0.008)));
    const at = Math.floor(t * sr);
    const pan = rng.range(0.25, 0.75);
    addBurst(left, at, samples, amp * Math.cos((pan * Math.PI) / 2), rng);
    addBurst(right, at, samples, amp * Math.sin((pan * Math.PI) / 2), rng);
    t += rng.chance(0.25) ? rng.range(0.01, 0.05) : -Math.log(1 - rng.next()) / 6;
  }
  return buffer;
}

/** The cauldron: small rising blips, as a loop. */
export function bubbleBuffer(ctx: Ctx, seed: number, seconds = 7): AudioBuffer {
  const rng = createRng(seed);
  const sr = ctx.sampleRate;
  const length = Math.floor(sr * seconds);
  const buffer = ctx.createBuffer(2, length, sr);
  const left = channel(buffer, 0);
  const right = channel(buffer, 1);
  let t = 0.05;
  while (t < seconds - 0.2) {
    const dur = rng.range(0.04, 0.11);
    const f0 = rng.range(240, 520);
    const f1 = f0 * rng.range(1.5, 2.1);
    const amp = rng.range(0.25, 0.9);
    const pan = rng.range(0.3, 0.7);
    const n = Math.floor(dur * sr);
    const at = Math.floor(t * sr);
    let phase = 0;
    for (let i = 0; i < n && at + i < length; i++) {
      const p = i / n;
      phase += (2 * Math.PI * (f0 + (f1 - f0) * p * p)) / sr;
      const env = Math.sin(Math.PI * p) ** 2;
      const s = Math.sin(phase) * env * amp;
      left[at + i] = (left[at + i] as number) + s * Math.cos((pan * Math.PI) / 2);
      right[at + i] = (right[at + i] as number) + s * Math.sin((pan * Math.PI) / 2);
    }
    t += -Math.log(1 - rng.next()) / 7 + 0.02;
  }
  return buffer;
}

/**
 * Impulse response of a stone hall: decaying noise that gets darker as it
 * fades, a short gap before it starts.
 */
export function hallImpulse(ctx: Ctx, seed: number, seconds = 1.9): AudioBuffer {
  const rng = createRng(seed);
  const sr = ctx.sampleRate;
  const length = Math.floor(sr * seconds);
  const pre = Math.floor(sr * 0.018);
  const buffer = ctx.createBuffer(2, length, sr);
  for (let c = 0; c < 2; c++) {
    const d = channel(buffer, c);
    let low = 0;
    let energy = 0;
    for (let i = pre; i < length; i++) {
      const p = (i - pre) / (length - pre);
      // T60 of roughly 1.6 s.
      const env = Math.exp(-6.9 * p * (seconds / 1.6));
      // One-pole lowpass that closes over time.
      const k = 0.55 - 0.45 * p;
      low += k * (rng.next() * 2 - 1 - low);
      d[i] = low * env;
      energy += (d[i] as number) ** 2;
    }
    // Same loudness whatever the sample rate.
    const norm = 1 / Math.sqrt(energy);
    for (let i = pre; i < length; i++) d[i] = (d[i] as number) * norm;
  }
  return buffer;
}
