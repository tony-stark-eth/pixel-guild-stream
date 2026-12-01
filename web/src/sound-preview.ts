/**
 * Sound sheet: a button for every sound, switches for the beds, the music with its variants.
 *
 * It also renders to WAV files for measuring (see docs/ton.md):
 *   ?render=sounds            every one-shot, 5 s apart, in the order of the buttons
 *   ?render=beds              fire 0-20 s, idle 20-30 s, paused 30-40 s, cauldron alone 40-55 s
 *   ?render=music&seconds=180 the music alone (&variant=normal|break|boss)
 *   ?render=mix&seconds=60&at=140   the demo session as the scene plays it
 *   ?render=probe             40 s of that mix for listening: the last 12 s a demon arrives (alarm) and the boss theme plays
 * with &seed=<n>, &music=<0..1>, &sfx=<0..1>. The file is offered as a
 * download; document.title becomes "done".
 */
import { createAudio } from "./audio/index.ts";
import type { SceneAudio } from "./audio/index.ts";
import { EVENT_SOUNDS, WORK_SOUNDS } from "./audio/cues.ts";
import type { Ambience, SoundId } from "./audio/cues.ts";
import type { Variant } from "./audio/tune.ts";
import { toWav } from "./audio/wav.ts";
import { demoSource } from "./source/demo.ts";
import { createStage } from "./stage/index.ts";
import type { BossView } from "./view.ts";

const params = new URLSearchParams(location.search);
const num = (name: string, fallback: number): number => {
  const n = Number(params.get(name) ?? NaN);
  return Number.isFinite(n) ? n : fallback;
};

const SOUNDS: readonly SoundId[] = [...WORK_SOUNDS, ...EVENT_SOUNDS];
const SPACING = 5;
const RATE = 44100;
const STEP = 1 / 30;
const seed = num("seed", 1);

function cueFor(sound: SoundId): { sound: SoundId; pan: number; panTo?: number; gain: number; pitch: number } {
  if (sound === "courier") return { sound, pan: -0.5, panTo: 0.5, gain: 1, pitch: 1 };
  if (sound === "cart") return { sound, pan: 0.6, panTo: 1, gain: 1, pitch: 1 };
  if (sound === "order") return { sound, pan: -0.7, panTo: -0.4, gain: 1, pitch: 1 };
  return { sound, pan: 0, gain: 1, pitch: 1 };
}

async function render(name: string): Promise<void> {
  const defaults: Record<string, number> = { sounds: SOUNDS.length * SPACING + 1, beds: 55, music: 180, mix: 60, probe: 40 };
  const seconds = num("seconds", defaults[name] ?? 30);
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * RATE), RATE);
  const audio = createAudio({ context: ctx, seed, music: num("music", 1), sfx: num("sfx", 1) });
  const off: Ambience = { fire: 0, bubbling: 0 };

  if (name === "sounds") {
    audio.ambience(off, 0);
    SOUNDS.forEach((sound, i) => audio.play(cueFor(sound), 0.5 + i * SPACING));
  } else if (name === "beds") {
    audio.ambience({ ...off, fire: 1 }, 0);
    audio.ambience({ ...off, fire: 0.7 }, 20);
    audio.ambience({ ...off, fire: 0.12 }, 30);
    audio.ambience({ ...off, bubbling: 1 }, 40);
  } else if (name === "music") {
    const variant = (params.get("variant") ?? "normal") as Variant;
    for (let t = 0; t < seconds; t += 0.5) audio.music(variant, t);
  } else {
    const stage = createStage({ seed });
    const source = demoSource(seed);
    source.start(
      (e) => stage.apply(e),
      (s) => stage.setLink(s),
    );
    const tick = (): void => {
      source.advance?.(STEP);
      stage.step(STEP);
    };
    for (let t = 0; t < num("at", 140); t += STEP) tick();
    const demonAt = seconds - 12;
    for (let f = 0; f < seconds * 30; f++) {
      tick();
      const t = f * STEP;
      let view = stage.view();
      if (name === "probe" && t >= demonAt) {
        const age = t - demonAt;
        const demon: BossView = { id: "demo", label: "demo", x: 400, y: 300, facing: -1, state: age < 3.5 ? "arrive" : "fight", age, shake: 0, sinceHit: 9, hp: 1, phase: (age * 1.5) % 1 };
        view = { ...view, bosses: [demon], effects: age < 1.5 ? [...view.effects, { kind: "alarm", age }] : view.effects };
      }
      audio.update(view, t);
    }
  }

  const buffer = await ctx.startRendering();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(toWav(buffer));
  a.download = `${name}.wav`;
  document.body.appendChild(a);
  a.click();
  document.title = "done";
}

function sheet(): void {
  let audio: SceneAudio | null = null;
  const levels: Ambience = { fire: 0, bubbling: 0 };
  let variant: Variant | null = null;
  const get = (): SceneAudio => {
    if (!audio) {
      audio = createAudio({ seed });
      audio.resume();
    }
    return audio;
  };

  const root = document.getElementById("sheet") as HTMLElement;
  const section = (title: string): HTMLElement => {
    const h = document.createElement("h2");
    h.textContent = title;
    const box = document.createElement("div");
    box.className = "row";
    root.append(h, box);
    return box;
  };
  const button = (box: HTMLElement, label: string, onClick: (b: HTMLButtonElement) => void): void => {
    const b = document.createElement("button");
    b.textContent = label;
    b.addEventListener("click", () => onClick(b));
    box.append(b);
  };

  const work = section("Work");
  for (const sound of WORK_SOUNDS) button(work, sound, () => get().play(cueFor(sound)));
  const events = section("Events");
  for (const sound of EVENT_SOUNDS) button(events, sound, () => get().play(cueFor(sound)));

  const beds = section("Beds");
  const toggle = (key: keyof Ambience, label: string): void => {
    button(beds, label, (b) => {
      levels[key] = levels[key] > 0 ? 0 : 1;
      b.classList.toggle("on", levels[key] > 0);
    });
  };
  toggle("fire", "fire");
  toggle("bubbling", "cauldron");

  const music = section("Music");
  const variants: { label: string; value: Variant | null }[] = [
    { label: "play: normal", value: "normal" },
    { label: "break (calm)", value: "break" },
    { label: "boss", value: "boss" },
    { label: "stop", value: null },
  ];
  const marks: HTMLButtonElement[] = [];
  for (const v of variants) {
    button(music, v.label, (b) => {
      variant = v.value;
      for (const m of marks) m.classList.toggle("on", m === b && v.value !== null);
      get().music(variant);
    });
    marks.push(music.lastElementChild as HTMLButtonElement);
  }
  button(music, "victory sting", () => get().sting());
  // The beds and the music are scheduled ahead, so keep asking for them.
  setInterval(() => {
    if (!audio) return;
    audio.ambience(levels);
    audio.music(variant);
  }, 250);

  const mix = section("Volume");
  for (const key of ["master", "sfx", "music"] as const) {
    const label = document.createElement("label");
    label.textContent = key;
    const input = document.createElement("input");
    input.type = "range";
    input.min = "0";
    input.max = "1";
    input.step = "0.05";
    input.value = "1";
    input.addEventListener("input", () => get().setVolume({ [key]: Number(input.value) }));
    label.append(input);
    mix.append(label);
  }
}

const job = params.get("render");
if (job) void render(job);
else sheet();
