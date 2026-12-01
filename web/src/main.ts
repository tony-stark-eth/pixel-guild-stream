/**
 * The scene: event source → stage → painters, at a fixed simulation step.
 *
 * URL parameters:
 *   source=ws|demo   default ws
 *   ws=<url>         default ws://127.0.0.1:4780
 *   project=<id>     pin one project: one hall, no switching. Without it all
 *                    projects share one hall (rule 26)
 *   mode=tour        one hall per project: the director follows the activity
 *                    (rule 24) and draws a curtain while halls change
 *   pace=<n>         replays faster than life: divides the waiting times
 *   seed=<n>         demo and stage randomness
 *   scale=<n>        output scale; default: the largest that fits the window
 *   at=<seconds>     demo only: compute up to this time, paint once, set
 *                    document.title = "ready" (for screenshots)
 *   run              with at: keep running from there
 *   sound=off        no audio at all
 *   music=<0..1>     music volume, 0 switches it off
 *   sfx=<0..1>       volume of fire, work and event sounds
 *   remember=1       keep the counters across reloads (localStorage
 *                    "ccstream.memory", {version: 2, halls}) even with at= or source=demo; they
 *                    are on by default otherwise
 */
import { drawCritter } from "./art/critters.ts";
import { drawFigure } from "./art/figures.ts";
import { drawCard } from "./hud/cards.ts";
import { createAudio } from "./audio/index.ts";
import type { SceneAudio } from "./audio/index.ts";
import { drawEffectLabels, drawEffects } from "./hall/effects.ts";
import { drawHallBack, drawHallFront } from "./hall/hall.ts";
import { fontsReady } from "./hud/fonts.ts";
import { drawHud } from "./hud/hud.ts";
import { drawOverlays } from "./hud/overlays.ts";
import { H, W } from "./layout.ts";
import { demoSource } from "./source/demo.ts";
import { wsSource } from "./source/ws.ts";
import type { EventSource, StageMemory } from "./stage/api.ts";
import { createDirector } from "./stage/director.ts";
import type { Ctx, FrameView } from "./view.ts";

const STEP = 1 / 30;
const params = new URLSearchParams(location.search);
const MEMORY_KEY = "ccstream.memory";

function num(name: string): number | undefined {
  const raw = params.get(name);
  if (raw === null) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

function ctx2d(canvas: HTMLCanvasElement): Ctx {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no 2d context");
  return ctx;
}

/** `{version: 2, halls}`; an old v1 object is one hall. The stage checks every value. */
function readMemories(): StageMemory[] {
  try {
    const raw = localStorage.getItem(MEMORY_KEY);
    if (!raw) return [];
    const data = JSON.parse(raw) as { version?: unknown; halls?: unknown };
    if (data.version === 2 && Array.isArray(data.halls)) return data.halls as StageMemory[];
    if (data.version === 1) return [data as unknown as StageMemory];
  } catch {
    // unreadable: start fresh
  }
  return [];
}

async function main(): Promise<void> {
  const fit = Math.floor(Math.min(window.innerWidth / W, window.innerHeight / H));
  const scale = Math.max(1, Math.round(num("scale") ?? fit));

  const world = document.getElementById("world") as HTMLCanvasElement;
  const text = document.getElementById("text") as HTMLCanvasElement;
  world.width = W;
  world.height = H;
  world.style.width = `${W * scale}px`;
  world.style.height = `${H * scale}px`;
  text.width = W * scale;
  text.height = H * scale;
  const wctx = ctx2d(world);
  const tctx = ctx2d(text);
  wctx.imageSmoothingEnabled = false;

  const seed = num("seed") ?? 1;
  const project = params.get("project");
  const pace = num("pace");
  // Screenshots and the demo start clean unless remember=1 says otherwise.
  const remember = params.get("remember") === "1" || (!params.has("at") && params.get("source") !== "demo");
  const memories = remember ? readMemories() : [];
  const tour = params.get("mode") === "tour";
  const stage = createDirector({ seed, ...(tour ? { mode: "tour" as const } : {}), ...(memories.length > 0 ? { memories } : {}), ...(project ? { project } : {}), ...(pace !== undefined && pace > 0 ? { pace } : {}) });
  const demo = params.get("source") === "demo";
  const source: EventSource = demo ? demoSource(seed) : wsSource(params.get("ws") ?? "ws://127.0.0.1:4780");

  // Sound follows the painted frames, so the part computed ahead with at= stays silent.
  const music = num("music");
  const sfx = num("sfx");
  const audio: SceneAudio | null =
    params.get("sound") === "off" ? null : createAudio({ seed, ...(music !== undefined ? { music } : {}), ...(sfx !== undefined ? { sfx } : {}) });
  if (audio) {
    // A browser keeps audio suspended until the first gesture; OBS does not.
    const wake = (): void => audio.resume();
    window.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", wake);
    // For recording tools: the context and the final node.
    (window as unknown as { ccstreamAudio?: SceneAudio }).ccstreamAudio = audio;
  }

  if (remember) {
    const save = (): void => {
      try {
        const halls = stage.memories();
        if (halls.length > 0) localStorage.setItem(MEMORY_KEY, JSON.stringify({ version: 2, halls }));
      } catch {
        // storage blocked or full: the hall simply starts fresh next time
      }
    };
    window.setInterval(save, 5000);
    window.addEventListener("pagehide", save);
  }

  await fontsReady();
  source.start(
    (event) => stage.apply(event),
    (status) => stage.setLink(status),
  );

  const tick = (): void => {
    source.advance?.(STEP);
    stage.step(STEP);
  };

  const paint = (view: FrameView): void => {
    wctx.clearRect(0, 0, W, H);
    drawHallBack(wctx, view.hall, view.t);
    // Figures and house residents share one depth order. Must sit between back and front.
    const bodies: { y: number; draw: () => void }[] = [
      ...view.actors.map((a) => ({ y: a.y, draw: () => drawFigure(wctx, a) })),
      ...view.critters.map((c) => ({ y: c.y, draw: () => drawCritter(wctx, c) })),
    ];
    for (const b of bodies.sort((p, q) => p.y - q.y)) b.draw();
    drawHallFront(wctx, view.hall, view.t);
    // Runs every frame: it also draws the resting bell and cart.
    drawEffects(wctx, view.effects, view.hall, view.t);

    tctx.clearRect(0, 0, text.width, text.height);
    drawOverlays(tctx, view.actors, view.hall, scale);
    drawEffectLabels(tctx, view.effects, scale);
    if (view.card) drawCard(tctx, view.card, view.t, scale);
    // The curtain covers the hall and its labels; the HUD stays visible.
    if (view.curtain !== undefined && view.curtain > 0) {
      tctx.fillStyle = `rgba(0, 0, 0, ${view.curtain})`;
      tctx.fillRect(0, 0, text.width, text.height);
    }
    drawHud(tctx, view.hud, view.t, scale);
  };

  const at = num("at");
  if (demo && at !== undefined) {
    for (let t = 0; t < at; t += STEP) tick();
    paint(stage.view());
    document.title = "ready";
    if (!params.has("run")) return;
  }

  let shown = stage.current();
  let last = performance.now();
  let owed = 0;
  const frame = (now: number): void => {
    // A hidden tab stops the clock; never try to catch up more than a moment.
    owed = Math.min(owed + (now - last) / 1000, 0.25);
    last = now;
    while (owed >= STEP) {
      tick();
      owed -= STEP;
    }
    const view = stage.view();
    // A new hall is a new baseline: nothing that is already there makes a sound.
    if (stage.current() !== shown) {
      shown = stage.current();
      audio?.rebase();
    }
    paint(view);
    audio?.update(view);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

void main();
