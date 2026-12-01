/**
 * The sound of the guild hall. Like a painter it only knows FrameView:
 * `update(view)` is called once per frame and works out what to play from the
 * difference to the frame before (see cues.ts).
 *
 *   beds (fire, room, cauldron) ─┐
 *   work sounds ─────────────────┼─ sfx ──┐
 *   event sounds ────────────────┘        ├─ master ─ compressor ─ soft clip ─ out
 *   music ───────────────────── music ────┘
 *   work, events and music also feed a small hall reverb.
 *
 * Everything is synthesised; no audio file is loaded.
 */
import { bubbleBuffer, crackleBuffer, hallImpulse, rumbleBuffer } from "./beds.ts";
import { createComposer } from "./compose.ts";
import type { Composer } from "./compose.ts";
import { WORK_SOUNDS, createCues } from "./cues.ts";
import type { Ambience, Cue } from "./cues.ts";
import { createKit, pluckNote, playCue } from "./voices.ts";
import type { FrameView } from "../view.ts";

export interface AudioOptions {
  seed?: number;
  /** 0..1, default 1. 0 switches the music off. */
  music?: number;
  /** 0..1, default 1: beds, work and event sounds. */
  sfx?: number;
  /** For offline rendering. Default: a new AudioContext. */
  context?: BaseAudioContext;
}

export interface Volume {
  master?: number;
  music?: number;
  sfx?: number;
}

export interface SceneAudio {
  /**
   * Call once per frame. `when` is only for offline rendering: the time on the
   * context's clock this frame belongs to.
   */
  update(view: FrameView, when?: number): void;
  /** Call when another hall comes on screen: the next frame is only a baseline, so nothing already there makes a sound. */
  rebase(): void;
  /** Browsers start an AudioContext suspended until the first gesture. */
  resume(): void;
  setVolume(volume: Volume): void;
  /** For recording and measuring: the context and the final node. */
  readonly context: BaseAudioContext;
  readonly output: AudioNode;
  /** Plays one sound now, for the sound sheet. */
  play(cue: Cue, when?: number): void;
  /** Sets the levels of the beds and the music directly, for the sound sheet. */
  ambience(levels: Ambience, when?: number): void;
}

const WORK = new Set<string>(WORK_SOUNDS);

/** Bus levels. Measured with docs/ton.md; change them there too. */
export const MIX = {
  master: 2.9,
  fire: 0.16,
  rumble: 0.045,
  bubbling: 0.035,
  work: 0.42,
  events: 0.45,
  music: 0.07,
  reverb: 0.55,
  sendWork: 0.18,
  sendEvents: 0.25,
  sendMusic: 0.32,
} as const;

/** Linear up to 0.6, then bending towards 0.89 (-1 dBFS): nothing leaves louder than that. */
function softClipCurve(): Float32Array<ArrayBuffer> {
  const n = 4097;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const a = Math.abs(x);
    const y = a <= 0.6 ? a : 0.6 + 0.35 * Math.tanh((a - 0.6) / 0.35);
    curve[i] = Math.sign(x) * y;
  }
  return curve;
}

export function createAudio(options: AudioOptions = {}): SceneAudio {
  const seed = options.seed ?? 1;
  const ctx: BaseAudioContext = options.context ?? new AudioContext({ latencyHint: "playback" });
  const live = options.context === undefined;
  const kit = createKit(ctx, seed);
  const cues = createCues(seed);
  const composer: Composer = createComposer(seed);

  const gain = (value: number): GainNode => {
    const g = ctx.createGain();
    g.gain.value = value;
    return g;
  };

  // Output chain.
  const master = gain(MIX.master);
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.knee.value = 6;
  comp.ratio.value = 6;
  comp.attack.value = 0.004;
  comp.release.value = 0.2;
  const clip = ctx.createWaveShaper();
  clip.curve = softClipCurve();
  clip.oversample = "4x";
  master.connect(comp).connect(clip).connect(ctx.destination);

  // Buses.
  const sfx = gain(options.sfx ?? 1);
  const musicVolume = gain(options.music ?? 1);
  sfx.connect(master);
  musicVolume.connect(master);

  const reverb = ctx.createConvolver();
  reverb.buffer = hallImpulse(ctx, seed + 5);
  reverb.connect(gain(MIX.reverb)).connect(master);
  const sfxWet = gain(1);
  sfxWet.connect(reverb);
  sfx.gain.value = options.sfx ?? 1;

  const workBus = gain(MIX.work);
  const eventBus = gain(MIX.events);
  workBus.connect(sfx);
  eventBus.connect(sfx);
  workBus.connect(gain(MIX.sendWork)).connect(sfxWet);
  eventBus.connect(gain(MIX.sendEvents)).connect(sfxWet);
  sfxWet.gain.value = options.sfx ?? 1;

  /** Follows the scene: 1 while the hall is open, 0 while the stream is paused. */
  const musicScene = gain(0);
  const musicBus = gain(MIX.music);
  musicBus.connect(musicScene).connect(musicVolume);
  musicVolume.connect(gain(MIX.sendMusic)).connect(reverb);

  // Beds.
  const fireLevel = gain(0);
  const bubbleLevel = gain(0);
  fireLevel.connect(sfx);
  bubbleLevel.connect(sfx);

  let started = false;
  const startBeds = (t: number): void => {
    started = true;
    const loop = (buffer: AudioBuffer): AudioBufferSourceNode => {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      return src;
    };

    // Crackle: the ticks, a little to the right of the middle where the forge is.
    const crackle = loop(crackleBuffer(ctx, seed + 1));
    const crackleTone = ctx.createBiquadFilter();
    crackleTone.type = "highpass";
    crackleTone.frequency.value = 900;
    const cracklePan = ctx.createStereoPanner();
    cracklePan.pan.value = 0.12;
    crackle.connect(crackleTone).connect(gain(MIX.fire)).connect(cracklePan).connect(fireLevel);
    crackle.start(t);

    // Rumble: the breath of the fire below, and a soft hiss that comes and goes.
    const rumble = loop(rumbleBuffer(ctx, seed + 2));
    const low = ctx.createBiquadFilter();
    low.type = "lowpass";
    low.frequency.value = 240;
    // Nothing below 45 Hz: it costs headroom and nobody hears it.
    const sub = ctx.createBiquadFilter();
    sub.type = "highpass";
    sub.frequency.value = 45;
    rumble.connect(sub).connect(low).connect(gain(MIX.rumble)).connect(fireLevel);
    const mid = ctx.createBiquadFilter();
    mid.type = "bandpass";
    mid.frequency.value = 650;
    mid.Q.value = 0.5;
    const hiss = gain(MIX.rumble * 0.8);
    const sway = ctx.createOscillator();
    sway.frequency.value = 0.13;
    sway.connect(gain(MIX.rumble * 0.4)).connect(hiss.gain);
    rumble.connect(mid).connect(hiss).connect(fireLevel);
    rumble.start(t);
    sway.start(t);

    // Cauldron, right of the middle.
    const bubbles = loop(bubbleBuffer(ctx, seed + 3));
    const bubblePan = ctx.createStereoPanner();
    bubblePan.pan.value = 0.28;
    bubbles.connect(gain(MIX.bubbling)).connect(bubblePan).connect(bubbleLevel);
    bubbles.start(t);
  };

  const setAmbience = (a: Ambience, now: number): void => {
    fireLevel.gain.setTargetAtTime(a.fire, now, 0.6);
    bubbleLevel.gain.setTargetAtTime(a.bubbling, now, 0.8);
    musicScene.gain.setTargetAtTime(a.music, now, a.music === 0 ? 0.4 : 1.2);
  };

  /** The music is scheduled one phrase ahead. */
  let musicUntil = -1;
  const scheduleMusic = (now: number, playing: boolean): void => {
    if (musicUntil < 0) musicUntil = now + 3;
    if (!playing) {
      // After a pause the music comes back gently, not mid-phrase.
      musicUntil = Math.max(musicUntil, now + 4);
      return;
    }
    if (musicUntil < now) musicUntil = now + 1;
    while (musicUntil < now + 2) {
      const phrase = composer.next();
      for (const n of phrase.notes) pluckNote(kit, musicBus, musicUntil + n.t, n.midi, n.dur, n.vel, n.voice);
      musicUntil += phrase.length + phrase.rest;
    }
  };

  const running = (): boolean => !live || ctx.state === "running";

  const update = (view: FrameView, when?: number): void => {
    // Keep the bookkeeping going even while the context is still suspended,
    // so that nothing piles up and bursts out on resume.
    const derived = cues.derive(view);
    if (!running()) return;
    const now = when ?? ctx.currentTime;
    if (!started) startBeds(now);
    setAmbience(derived.ambience, now);
    for (const cue of derived.cues) playCue(kit, WORK.has(cue.sound) ? workBus : eventBus, cue, now + 0.03);
    if ((options.music ?? 1) > 0) scheduleMusic(now, derived.ambience.music > 0);
  };

  return {
    update,
    rebase: () => cues.reset(),
    resume: () => {
      if (live && ctx.state === "suspended") void (ctx as AudioContext).resume();
    },
    setVolume: (v) => {
      const now = ctx.currentTime;
      if (v.master !== undefined) master.gain.setTargetAtTime(v.master * MIX.master, now, 0.05);
      if (v.music !== undefined) musicVolume.gain.setTargetAtTime(v.music, now, 0.05);
      if (v.sfx !== undefined) {
        sfx.gain.setTargetAtTime(v.sfx, now, 0.05);
        sfxWet.gain.setTargetAtTime(v.sfx, now, 0.05);
      }
    },
    context: ctx,
    output: clip,
    play: (cue, when) => {
      const now = when ?? ctx.currentTime + 0.03;
      playCue(kit, WORK.has(cue.sound) ? workBus : eventBus, cue, now);
    },
    ambience: (levels, when) => {
      const now = when ?? ctx.currentTime;
      if (!started) startBeds(now);
      setAmbience(levels, now);
      if (levels.music > 0) scheduleMusic(now, true);
    },
  };
}
