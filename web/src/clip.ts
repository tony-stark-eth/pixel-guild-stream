/**
 * The clip page (S5): replays a plan of `ccstream clip` on the real stage and paints a vertical
 * frame (1080×1920) per call. Driven from Node over the DevTools protocol (src/clip/render.ts):
 *
 *   await ccclip.load(spec)   -> number of frames
 *   await ccclip.audio()      -> the whole sound track as a base64 WAV (a second, silent replay)
 *   await ccclip.frame()      -> the next frame as a PNG data URL, in order
 *
 * Layout: a title band with a fixed hook on top, the hall as a square in the middle (the clip
 * camera, timeline.ts), the outcome below. Every word is a fixed line or a label from the config.
 */
import { drawBoss } from "./art/boss.ts";
import { drawCritter } from "./art/critters.ts";
import { drawFigure } from "./art/figures.ts";
import { drawApprentice } from "./art/apprentice.ts";
import { createAudio } from "./audio/index.ts";
import { toWav } from "./audio/wav.ts";
import { drawEffectLabels, drawEffects } from "./hall/effects.ts";
import { drawHallBack, drawHallFront } from "./hall/hall.ts";
import { drawRitualBack, drawRitualFront } from "./hall/ritual.ts";
import { drawQuestBoard } from "./hall/quests.ts";
import { drawBossBars, drawDamagePops } from "./hud/boss.ts";
import { drawCard } from "./hud/cards.ts";
import { FONT_PIXEL, FONT_SERIF, fontsReady } from "./hud/fonts.ts";
import { noLigatures } from "./hud/ligatures.ts";
import { drawOverlays } from "./hud/overlays.ts";
import { drawQuestTitles } from "./hud/quests.ts";
import { H, W } from "./layout.ts";
import { createDirector } from "./stage/director.ts";
import type { Ctx, FrameView } from "./view.ts";
import { FPS, clipFrames, clipTexts, focusView, clipTimeOf, createClipCamera, createReplay, ritualStatus } from "./clip/timeline.ts";
import type { ClipEvents, ClipKindName, ClipTexts, Crop } from "./clip/timeline.ts";

interface ClipSpec extends ClipEvents {
  kind: ClipKindName;
  label?: string;
  ok?: boolean;
  outcome?: number;
  seed: number;
  /** Herald lines by file name, base64 mp3. */
  voice: Record<string, string>;
}

const OUT_W = 1080;
const OUT_H = 1920;
const TOP = 420;
const PANEL = 1080;
const BOTTOM_Y = TOP + PANEL;
/** Device pixels per logical pixel for the painters of the text layer; the panel transform scales from there. */
const S = 3;
const RATE = 48000;

const BG = "#0c0910";
const GOLD = "#e8c25a";
const CREAM = "#f3e6c4";
const MUTED = "#a99a86";
const GOOD = "#8fe39a";
const BAD = "#ff7a66";

function ctx2d(c: HTMLCanvasElement): Ctx {
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("no 2d context");
  return noLigatures(ctx); // no "fi" ligature: the pixel font draws it wrong
}

function paintWorld(ctx: Ctx, view: FrameView): void {
  ctx.clearRect(0, 0, W, H);
  drawHallBack(ctx, view.hall, view.t);
  if (view.ritual) drawRitualBack(ctx, view.ritual, view.t);
  const bodies: { y: number; draw: () => void }[] = [
    ...view.actors.map((a) => ({ y: a.y, draw: () => drawFigure(ctx, a) })),
    ...view.critters.map((c) => ({ y: c.y, draw: () => drawCritter(ctx, c) })),
    ...(view.bosses ?? []).map((b) => ({ y: b.y, draw: () => drawBoss(ctx, b, view.t) })),
    ...(view.apprentices ?? []).map((a) => ({ y: a.y, draw: () => drawApprentice(ctx, a, view.t) })),
  ];
  for (const b of bodies.sort((p, q) => p.y - q.y)) b.draw();
  drawHallFront(ctx, view.hall, view.t);
  if (view.ritual) drawRitualFront(ctx, view.ritual, view.t);
  if (view.hall.quests) drawQuestBoard(ctx, view.hall.quests, view.t);
  drawEffects(ctx, view.effects, view.hall, view.t);
}

/** Centred text that shrinks until it fits `maxW`; with `wrap`, at most two lines. */
function fitCentered(ctx: Ctx, text: string, y: number, font: (px: number) => string, px: number, maxW: number, wrap = false): void {
  let size = px;
  ctx.font = font(size);
  if (wrap && ctx.measureText(text).width > maxW) {
    const words = text.split(" ");
    let best: [string, string] = [text, ""];
    let bestW = Infinity;
    for (let i = 1; i < words.length; i++) {
      const a = words.slice(0, i).join(" ");
      const b = words.slice(i).join(" ");
      const w = Math.max(ctx.measureText(a).width, ctx.measureText(b).width);
      if (w < bestW) {
        bestW = w;
        best = [a, b];
      }
    }
    while (size > 24 && bestW * (size / px) > maxW) size -= 2;
    ctx.font = font(size);
    const lh = size * 1.08;
    outlined(ctx, best[0], OUT_W / 2, y - lh / 2);
    outlined(ctx, best[1], OUT_W / 2, y + lh / 2);
    return;
  }
  while (size > 18 && ctx.measureText(text).width > maxW) {
    size -= 2;
    ctx.font = font(size);
  }
  outlined(ctx, text, OUT_W / 2, y);
}

function outlined(ctx: Ctx, text: string, x: number, y: number): void {
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineWidth = 10;
  ctx.strokeStyle = "rgba(0,0,0,0.85)";
  ctx.strokeText(text, x, y);
  ctx.restore();
  ctx.fillText(text, x, y);
}

const serif = (px: number): string => `700 ${px}px ${FONT_SERIF}`;
const pixel = (px: number): string => `700 ${px}px ${FONT_PIXEL}`;
const pixelThin = (px: number): string => `400 ${px}px ${FONT_PIXEL}`;

function band(ctx: Ctx, y0: number, y1: number, edgeAtBottom: boolean): void {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, edgeAtBottom ? "#07050a" : "#1a1222");
  g.addColorStop(1, edgeAtBottom ? "#1a1222" : "#07050a");
  ctx.fillStyle = g;
  ctx.fillRect(0, y0, OUT_W, y1 - y0);
  const ey = edgeAtBottom ? y1 - 6 : y0;
  ctx.fillStyle = "#3a2a18";
  ctx.fillRect(0, ey, OUT_W, 6);
  ctx.fillStyle = GOLD;
  ctx.fillRect(0, edgeAtBottom ? ey : ey + 4, OUT_W, 2);
  // small studs along the edge
  for (let x = 36; x < OUT_W; x += 72) ctx.fillRect(x - 3, edgeAtBottom ? ey - 4 : ey + 6, 6, 4);
}

interface Painter {
  paint(view: FrameView, crop: Crop, t: number, seconds: number, speed: number): void;
  readonly canvas: HTMLCanvasElement;
}

function createPainter(texts: ClipTexts, outcomeAt: number | null): Painter {
  const out = document.createElement("canvas");
  out.width = OUT_W;
  out.height = OUT_H;
  document.body.append(out);
  const octx = ctx2d(out);
  const world = document.createElement("canvas");
  world.width = W;
  world.height = H;
  const wctx = ctx2d(world);
  wctx.imageSmoothingEnabled = false;

  return {
    canvas: out,
    paint(view, crop, t, seconds, speed) {
      paintWorld(wctx, view);
      octx.setTransform(1, 0, 0, 1, 0, 0);
      octx.fillStyle = BG;
      octx.fillRect(0, 0, OUT_W, OUT_H);

      // The hall: a square crop, nearest neighbour.
      const side = crop.side;
      const sx = crop.x - side / 2;
      const sy = crop.y - side / 2;
      octx.imageSmoothingEnabled = false;
      octx.drawImage(world, sx, sy, side, side, 0, TOP, PANEL, PANEL);

      // The world's text layer, painted at scale S and mapped onto the crop.
      const k = PANEL / side;
      octx.save();
      octx.beginPath();
      octx.rect(0, TOP, OUT_W, PANEL);
      octx.clip();
      octx.setTransform(k / S, 0, 0, k / S, -sx * k, TOP - sy * k);
      drawOverlays(octx, view.actors, view.hall, S);
      drawEffectLabels(octx, view.effects, S);
      if (view.bosses) drawBossBars(octx, view.bosses, S);
      if (view.hall.quests) drawQuestTitles(octx, view.hall.quests, S);
      drawDamagePops(octx, view.effects, S);
      octx.restore();

      // A result card hangs in the top of the panel, as wide as the panel allows.
      if (view.card) {
        const cardW = 300 * S;
        const kc = (PANEL - 100) / cardW;
        octx.save();
        octx.setTransform(kc, 0, 0, kc, 50 - ((W - 300) / 2) * S * kc, TOP + 30 - 42 * S * kc);
        drawCard(octx, view.card, view.t, S);
        octx.restore();
      }
      if (speed > 1) {
        octx.save();
        octx.font = pixel(30);
        octx.textAlign = "right";
        octx.textBaseline = "top";
        const label = `▶▶ ×${speed}`;
        const w = octx.measureText(label).width + 28;
        octx.fillStyle = "rgba(0,0,0,0.55)";
        octx.fillRect(OUT_W - 24 - w, TOP + 20, w, 46);
        octx.fillStyle = GOLD;
        octx.fillText(label, OUT_W - 38, TOP + 29);
        octx.restore();
      }

      // Title band.
      band(octx, 0, TOP, true);
      octx.textAlign = "center";
      octx.textBaseline = "middle";
      octx.fillStyle = GOLD;
      fitCentered(octx, texts.kicker.toUpperCase(), 118, pixel, 44, 960);
      octx.fillStyle = CREAM;
      fitCentered(octx, texts.hook, 260, serif, 104, 980, true);

      // Bottom band: the state of the ritual, then the outcome.
      band(octx, BOTTOM_Y, OUT_H, false);
      const shown = outcomeAt !== null && t >= outcomeAt + 0.3;
      if (shown && texts.result) {
        const u = Math.min(1, (t - outcomeAt - 0.3) / 0.35);
        const pop = 1 + 0.18 * Math.sin(Math.PI * u) * (1 - u);
        octx.save();
        octx.translate(OUT_W / 2, BOTTOM_Y + 140);
        octx.scale(pop, pop);
        octx.translate(-OUT_W / 2, -(BOTTOM_Y + 140));
        octx.globalAlpha = u;
        octx.fillStyle = texts.result.tone === "good" ? GOOD : BAD;
        fitCentered(octx, texts.result.title, BOTTOM_Y + 140, serif, 100, 1000);
        octx.restore();
        octx.fillStyle = CREAM;
        fitCentered(octx, texts.result.sub, BOTTOM_Y + 250, pixelThin, 42, 980);
      } else {
        const status = ritualStatus(view);
        if (status) {
          octx.fillStyle = CREAM;
          fitCentered(octx, status, BOTTOM_Y + 130, pixel, 64, 980);
          octx.fillStyle = MUTED;
          fitCentered(octx, "each rune is one CI check", BOTTOM_Y + 215, pixelThin, 36, 980);
        }
      }
      octx.fillStyle = MUTED;
      fitCentered(octx, "AI agents build software · live as a pixel guild", OUT_H - 92, pixelThin, 32, 1000);
      // progress
      octx.fillStyle = "#2a1f2e";
      octx.fillRect(0, OUT_H - 12, OUT_W, 12);
      octx.fillStyle = GOLD;
      octx.fillRect(0, OUT_H - 12, Math.round(OUT_W * Math.min(1, t / seconds)), 12);
    },
  };
}

function bytesOf(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

function setup(): void {
  let spec: ClipSpec | null = null;
  let replay: ReturnType<typeof createReplay> | null = null;
  let painter: Painter | null = null;
  let camera: ReturnType<typeof createClipCamera> | null = null;
  let frame = 0;
  let seconds = 0;
  let outcomeAt: number | null = null;
  let speeds: number[] = [];

  const fresh = (s: ClipSpec): ReturnType<typeof createReplay> => {
    const r = createReplay(s, createDirector({ seed: s.seed, explain: false }));
    r.preroll();
    return r;
  };

  (window as unknown as { ccclip: unknown }).ccclip = {
    async load(s: ClipSpec): Promise<number> {
      await fontsReady();
      spec = s;
      replay = fresh(s);
      seconds = replay.frames / FPS;
      outcomeAt = s.outcome !== undefined ? clipTimeOf(s.segments, s.outcome) : null;
      camera = createClipCamera({ kind: s.kind, outcomeAt, focusX: s.kind === "raid" ? 560 : 320 });
      painter = createPainter(clipTexts(s.kind, s.ok, s.label), outcomeAt);
      speeds = clipFrames(s.segments).map((f) => f.speed);
      frame = 0;
      return replay.frames;
    },
    async audio(): Promise<string> {
      if (!spec) throw new Error("load first");
      const ctx = new OfflineAudioContext(2, Math.ceil(seconds * RATE), RATE);
      const voice = spec.voice;
      const voiceFetch = (async (input: RequestInfo | URL): Promise<Response> => {
        const name = String(input).split("/").pop() ?? "";
        const b64 = voice[name];
        return b64 ? new Response(bytesOf(b64)) : new Response(null, { status: 404 });
      }) as typeof fetch;
      const audio = createAudio({ context: ctx, seed: spec.seed, voice: true, voiceBase: "voice/", voiceFetch });
      await audio.ready;
      const r = fresh(spec);
      for (let i = 0; ; i++) {
        const next = r.next();
        if (!next) break;
        const view = focusView(next, spec.kind);
        // In a time-lapse the work sounds would rattle: they step back while it lasts.
        const fast = (speeds[i] ?? 1) > 1;
        if (fast !== ((speeds[i - 1] ?? 1) > 1)) audio.setVolume({ sfx: fast ? 0.3 : 1 }, i / FPS);
        audio.update(view, i / FPS);
      }
      const buffer = await ctx.startRendering();
      return blobToBase64(toWav(buffer));
    },
    outcomeSeconds: (): number | null => outcomeAt,
    async frame(): Promise<string | null> {
      if (!replay || !painter || !camera) throw new Error("load first");
      const next = replay.next();
      if (!next || !spec) return null;
      const view = focusView(next, spec.kind);
      const t = frame / FPS;
      const crop = camera.step(view, 1 / FPS, t);
      painter.paint(view, crop, t, seconds, speeds[frame] ?? 1);
      frame++;
      return painter.canvas.toDataURL("image/png");
    },
  };
  document.title = "clip-ready";
}

setup();
