/**
 * The sound of the guild hall. Like a painter it only knows FrameView:
 * `update(view)` is called once per frame and works out what to play from the
 * difference to the frame before (see cues.ts).
 *
 *   beds (fire, room, cauldron) ─┐
 *   work sounds ─────────────────┼─ sfx ──┐
 *   event sounds ────────────────┘        ├─ master ─ compressor ─ soft clip ─ out
 *   music (music.ts) ─────────── music ────┘
 *   work, events and music also feed a small hall reverb.
 *
 * Everything is synthesised; the only files loaded are the herald's lines (rule 39, herald.ts), and without them it is silent.
 */
import { bubbleBuffer, crackleBuffer, hallImpulse, rumbleBuffer } from "./beds.ts";
import { DUCK, createConductor, voiceDuckOps } from "./conductor.ts";
import type { MusicDirective } from "./conductor.ts";
import { createHerald } from "./herald.ts";
import { createVoicePlayer } from "./voice.ts";
import { createMusicBed } from "./music.ts";
import type { Variant } from "./tune.ts";
import { WORK_SOUNDS, createCues } from "./cues.ts";
import type { Ambience, Cue } from "./cues.ts";
import { createKit, playCue } from "./voices.ts";
import type { FrameView } from "../view.ts";

export interface AudioOptions {
  seed?: number;
  /** 0..1, default 1. 0 switches the music off. */
  music?: number;
  /** 0..1, default 1: beds, work and event sounds. */
  sfx?: number;
  /** For offline rendering. Default: a new AudioContext. */
  context?: BaseAudioContext;
  /** Rule 39: the herald's voice. Default: on for a live context, off for a given one. `voice=0` in the URL turns it off. */
  voice?: boolean;
  /** Where the herald's mp3 files are, a directory URL ending in a slash. Default: `voice/` next to the page. */
  voiceBase?: string;
  /** How the herald's files are fetched (offline rendering hands them over from memory). Default: `fetch`. */
  voiceFetch?: typeof fetch;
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
  /** `when` is only for offline rendering: the time on the context's clock. */
  setVolume(volume: Volume, when?: number): void;
  /** For recording and measuring: the context and the final node. */
  readonly context: BaseAudioContext;
  readonly output: AudioNode;
  /** Plays one sound now, for the sound sheet. */
  play(cue: Cue, when?: number): void;
  /** Settles when the herald's lines are loaded (or failed); at once without a voice. */
  readonly ready: Promise<void>;
  /** Sets the levels of the beds directly, for the sound sheet. */
  ambience(levels: Ambience, when?: number): void;
  /** Sets the music directly, for the sound sheet: a variant, or null for silence. Keep calling it, the bars are scheduled ahead. */
  music(variant: Variant | null, when?: number): void;
  /** Plays the victory sting now, for the sound sheet. */
  sting(when?: number): void;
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
  music: 0.0193,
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
  const conductor = createConductor();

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
  // Rule 39: the herald ducks the sounds through this stage, the music through its own bed.
  const sfxDuck = gain(1);
  sfx.connect(sfxDuck).connect(master);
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

  const musicBus = gain(MIX.music);
  musicBus.connect(musicVolume);
  musicVolume.connect(gain(MIX.sendMusic)).connect(reverb);
  const bed = createMusicBed(ctx, musicBus, seed);

  // Rule 39: the herald. Its voice goes straight to the master (compressor and soft clip still apply).
  const useVoice = options.voice ?? live;
  const herald = createHerald(seed);
  const voiceBus = gain(1);
  voiceBus.connect(master);
  const voice = useVoice
    ? createVoicePlayer(ctx, voiceBus, {
        base: options.voiceBase ?? (typeof location !== "undefined" ? new URL("voice/", location.href).href : "voice/"),
        ...(options.voiceFetch ? { fetchFn: options.voiceFetch } : {}),
        onStart: (when, seconds) => {
          bed.duck(when, 0.4, seconds + 0.25);
          for (const op of voiceDuckOps(when, seconds)) {
            if (op.kind === "cancel") sfxDuck.gain.cancelScheduledValues(op.t);
            else sfxDuck.gain.setTargetAtTime(op.value, op.t, op.tc);
          }
        },
      })
    : null;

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
  };

  /**
   * A cue sounds: the music gives way, deeply for an event, a little for a work
   * sound. A work sound never cuts an event's duck short.
   */
  let deepUntil = -1;
  const duck = (t: number, sound: string): void => {
    if (!WORK.has(sound)) {
      deepUntil = t + DUCK.hold;
      bed.duck(t, DUCK.depth);
    } else if (t >= deepUntil) bed.duck(t, DUCK.workDepth);
  };
  const conduct = (d: MusicDirective, now: number): void => {
    bed.tick(now, d);
    if (d.sting) bed.sting(now + 0.05);
  };

  const running = (): boolean => !live || ctx.state === "running";

  const update = (view: FrameView, when?: number): void => {
    // Keep the bookkeeping going even while the context is still suspended,
    // so that nothing piles up and bursts out on resume.
    const derived = cues.derive(view);
    if (!running()) {
      herald.reset(); // the first running frame is the herald's baseline: nothing from before the resume is announced
      return;
    }
    const now = when ?? ctx.currentTime;
    if (!started) startBeds(now);
    setAmbience(derived.ambience, now);
    const directive = (options.music ?? 1) > 0 ? conductor.step(view) : null;
    // The victory sting takes the place of the fanfare of the green CI that slew the demon.
    const heard = directive?.sting ? derived.cues.filter((c) => c.sound !== "fanfare") : derived.cues;
    for (const cue of heard) playCue(kit, WORK.has(cue.sound) ? workBus : eventBus, cue, now + 0.03);
    // Events first: the deep duck wins over a work sound in the same frame.
    for (const cue of [...heard].sort((a, b) => Number(WORK.has(a.sound)) - Number(WORK.has(b.sound)))) duck(now + 0.03, cue.sound);
    if (directive) conduct(directive, now);
    if (voice) {
      const a = herald.next(view, now, voice.busy(now));
      if (a) voice.play(a, now + 0.05);
    }
  };

  return {
    update,
    rebase: () => {
      cues.reset();
      herald.reset();
    },
    resume: () => {
      if (live && ctx.state === "suspended") void (ctx as AudioContext).resume();
    },
    setVolume: (v, when) => {
      const now = when ?? ctx.currentTime;
      if (v.master !== undefined) master.gain.setTargetAtTime(v.master * MIX.master, now, 0.05);
      if (v.music !== undefined) musicVolume.gain.setTargetAtTime(v.music, now, 0.05);
      if (v.sfx !== undefined) {
        sfx.gain.setTargetAtTime(v.sfx, now, 0.05);
        sfxWet.gain.setTargetAtTime(v.sfx, now, 0.05);
      }
    },
    context: ctx,
    output: clip,
    ready: voice ? voice.ready : Promise.resolve(),
    play: (cue, when) => {
      const now = when ?? ctx.currentTime + 0.03;
      playCue(kit, WORK.has(cue.sound) ? workBus : eventBus, cue, now);
      duck(now, cue.sound);
    },
    ambience: (levels, when) => {
      const now = when ?? ctx.currentTime;
      if (!started) startBeds(now);
      setAmbience(levels, now);
    },
    music: (variant, when) => {
      const now = when ?? ctx.currentTime;
      conduct({ variant, level: variant === null ? 0 : 1, fade: variant === null ? 0.6 : 4, sting: false }, now);
    },
    sting: (when) => bed.sting(when ?? ctx.currentTime + 0.05),
  };
}
