/**
 * Preview of hall, effects and HUD with fixed FrameViews.
 *
 *   hall.html?case=busy|idle|paused|offline|fanfare|alarm|chest|cart|order|courier|crowd|empty
 *            &t=<seconds>      freeze the ambient clock (omit: runs live)
 *            &age=<seconds>    age of the effect of the case
 *            &scale=<n>        output scale, default 2
 *            &view=x,y,w,h     zoom into a logical region (for detail shots)
 *            &figures=off      hide the figures
 *
 * Sets document.title to "ready" after the first painted frame.
 */
import { SKIN, TUNIC } from "./art/palette.ts";
import { DEFAULT_SCALE, H, STATIONS, W } from "./layout.ts";
import type { ActorView, Ctx, DrawFigure, EffectView, FrameView, HallView, HudView, ItemId, Pose, StationId } from "./view.ts";
import { drawEffectLabels, drawEffects } from "./hall/effects.ts";
import { drawHallBack, drawHallFront } from "./hall/hall.ts";
import { fontsReady } from "./hud/fonts.ts";
import { drawHud } from "./hud/hud.ts";
import { drawOverlays } from "./hud/overlays.ts";

const params = new URLSearchParams(location.search);
const num = (key: string, fallback: number): number => {
  const v = Number(params.get(key));
  return params.has(key) && Number.isFinite(v) ? v : fallback;
};

/** Stand-in until web/src/art/figures.ts exists; the integration drops it. */
const drawFigurePlaceholder: DrawFigure = (ctx, a) => {
  const [base, dark] = TUNIC[a.look.model];
  const tall = a.lead ? 36 : 30;
  const sit = a.pose === "sit" ? 5 : 0;
  ctx.save();
  ctx.globalAlpha = a.alpha;
  ctx.fillStyle = "rgba(18,13,22,0.35)";
  ctx.fillRect(a.x - 7, a.y - 1, 14, 3);
  ctx.fillStyle = "#33241b";
  ctx.fillRect(a.x - 5, a.y - 7 + sit, 4, 7 - sit);
  ctx.fillRect(a.x + 1, a.y - 7 + sit, 4, 7 - sit);
  ctx.fillStyle = base;
  ctx.fillRect(a.x - 6, a.y - tall + 9 + sit, 12, tall - 16);
  ctx.fillStyle = dark;
  ctx.fillRect(a.x - 6, a.y - 11 + sit, 12, 2);
  ctx.fillStyle = SKIN[a.look.variant % SKIN.length] as string;
  ctx.fillRect(a.x - 5, a.y - tall + sit, 10, 9);
  ctx.fillStyle = "#2a1c14";
  ctx.fillRect(a.x - 2 + a.facing, a.y - tall + 4 + sit, 1, 2);
  ctx.fillRect(a.x + 2 + a.facing, a.y - tall + 4 + sit, 1, 2);
  if (a.lead) {
    ctx.fillStyle = base;
    ctx.fillRect(a.x - 6, a.y - tall - 3, 12, 3);
    ctx.fillRect(a.x - 3, a.y - tall - 8, 6, 5);
  }
  if (a.item) {
    ctx.fillStyle = "#f0c040";
    ctx.fillRect(a.x + a.facing * 7 - 1, a.y - 20 + sit - Math.round(Math.sin(a.phase * Math.PI * 2) * 2), 3, 6);
  }
  ctx.restore();
};

async function loadFigures(): Promise<DrawFigure> {
  if (params.get("figures") === "placeholder") return drawFigurePlaceholder;
  const found = import.meta.glob("./art/figures.ts");
  const load = found["./art/figures.ts"];
  if (!load) return drawFigurePlaceholder;
  try {
    const mod = (await load()) as { drawFigure?: DrawFigure };
    return mod.drawFigure ?? drawFigurePlaceholder;
  } catch {
    return drawFigurePlaceholder;
  }
}

// ── fixed views ─────────────────────────────────────────────────────────────

const STATION_IDS = Object.keys(STATIONS) as StationId[];

function emptyHall(): HallView {
  const stations = {} as HallView["stations"];
  for (const id of STATION_IDS) stations[id] = { active: 0, overflow: 0 };
  return { theme: "forge", stations, trophies: 3, notes: 2, idle: false, night: 0 };
}

let serial = 0;
function actor(station: StationId, slot: number, model: ActorView["look"]["model"], pose: Pose, item: ItemId | null, extra: Partial<ActorView> = {}): ActorView {
  const p = STATIONS[station].slots[slot] ?? { x: 320, y: 262 };
  serial++;
  const lead = extra.lead ?? false;
  return {
    id: `s1/a${serial}`,
    label: lead ? "Fable" : `${model}-${serial}`,
    lead,
    look: { model, kind: lead ? "lead" : (["general", "explore", "custom", "fetch", "plan", "fork"] as const)[serial % 6] ?? "general", variant: serial % 8 },
    x: p.x,
    y: p.y,
    facing: 1,
    pose,
    phase: 0,
    item,
    bubble: null,
    alpha: 1,
    ...extra,
  };
}

const HUD: HudView = {
  title: "PoE2 Build Planner",
  goals: [{ text: "Passive tree import", due: "2026-12-11" }],
  status: "demo",
  ticker: [
    { time: "19:04", text: "CI green on main", tone: "good" },
    { time: "19:03", text: "PR #128 merged: Import passive tree data", tone: "plain" },
    { time: "19:01", text: "sonnet-4 joined the guild", tone: "plain" },
  ],
  counters: [
    { label: "Deeds", value: 312 },
    { label: "Agents", value: 9 },
    { label: "Commits", value: 14 },
    { label: "PRs", value: 3 },
  ],
  crowd: 0,
};

function busy(): FrameView {
  serial = 0;
  const hall = emptyHall();
  const actors: ActorView[] = [
    actor("desk", 0, "fable", "stand", "scroll", { lead: true, bubble: { kind: "think" } }),
    actor("library", 0, "sonnet", "work", "book"),
    actor("library", 2, "haiku", "work", "lens", { facing: -1 }),
    actor("forge", 0, "sonnet", "work", "hammer", { bubble: { kind: "file", text: "src/import/passive-tree.ts" } }),
    actor("forge", 2, "sonnet", "work", "hammer", { facing: -1 }),
    actor("kitchen", 0, "sonnet", "work", "flask"),
    actor("kitchen", 1, "haiku", "work", "flask", { facing: -1, bubble: { kind: "fail" } }),
    actor("kitchen", 2, "sonnet", "work", "wrench"),
    actor("yard", 0, "sonnet", "work", "sword"),
    actor("tower", 0, "haiku", "work", "spyglass"),
    actor("gate", 0, "sonnet", "work", "parcel", { bubble: { kind: "ok" } }),
    actor("table", 1, "opus", "sit", null),
    actor("table", 2, "sonnet", "sit", null),
    actor("desk", 1, "sonnet", "carry", "scroll", { facing: -1 }),
    { ...actor("door", 0, "sonnet", "walk", null), alpha: 0.6 },
  ];
  hall.stations.library.active = 2;
  hall.stations.forge.active = 2;
  hall.stations.kitchen.active = 3;
  hall.stations.kitchen.overflow = 5;
  hall.stations.yard.active = 1;
  hall.stations.tower.active = 1;
  hall.stations.gate.active = 1;
  hall.trophies = 5;
  hall.notes = 4;
  return { t: 0, hall, actors, critters: [], effects: [], card: null, hud: { ...HUD, crowd: 12 } };
}

function idle(): FrameView {
  serial = 0;
  const hall = emptyHall();
  hall.idle = true;
  hall.notes = 1;
  return {
    t: 0,
    hall,
    actors: [actor("desk", 0, "fable", "stand", null, { lead: true }), actor("table", 0, "sonnet", "sit", null), actor("table", 3, "haiku", "sit", null, { facing: -1 })],
    critters: [],
    effects: [],
    card: null,
    hud: { ...HUD, status: "live", ticker: HUD.ticker.slice(1) },
  };
}

function withEffect(effect: EffectView, patch: Partial<HudView> = {}): FrameView {
  const view = busy();
  view.hud = { ...view.hud, crowd: 0, ...patch };
  view.hall.stations.kitchen.overflow = 0;
  view.effects = [effect];
  if (effect.kind === "fanfare" || effect.kind === "chest") for (const a of view.actors) (a.pose = "cheer"), (a.bubble = null);
  return view;
}

function build(name: string, age: number): FrameView {
  switch (name) {
    case "empty": {
      const hall = emptyHall();
      hall.trophies = 12;
      hall.notes = 6;
      return { t: 0, hall, actors: [], critters: [], effects: [], card: null, hud: { ...HUD, ticker: [] } };
    }
    case "idle":
      return idle();
    case "paused":
      return { ...busy(), actors: [], hud: { ...HUD, status: "paused" } };
    case "offline":
      return { ...busy(), actors: [], hud: { ...HUD, status: "offline", ticker: [] } };
    case "fanfare":
      return withEffect({ kind: "fanfare", age });
    case "alarm":
      return withEffect({ kind: "alarm", age }, { ticker: [{ time: "19:06", text: "CI failed on feature/import", tone: "bad" }, ...HUD.ticker.slice(0, 2)] });
    case "chest":
      return withEffect({ kind: "chest", age, label: "PR #128" });
    case "cart":
      return withEffect({ kind: "cart", age, label: "3 commits" });
    case "order":
      return withEffect({ kind: "order", age });
    case "courier": {
      const view = withEffect({ kind: "courier", age, fromX: 178, fromY: 246, toX: 424, toY: 242 });
      view.effects.push({ kind: "poof", age: Math.min(age, 0.59) * 0.5, x: 24, y: 240 });
      return view;
    }
    case "crowd": {
      const view = busy();
      const extra: ActorView[] = [];
      for (const id of ["library", "forge", "kitchen", "yard", "tower", "gate", "table"] as const) {
        STATIONS[id].slots.forEach((_, i) => extra.push(actor(id, i, i % 2 ? "haiku" : "sonnet", id === "table" ? "sit" : "work", id === "table" ? null : "flask")));
      }
      view.actors = [view.actors[0] as ActorView, ...extra].slice(0, 16);
      for (const id of STATION_IDS) view.hall.stations[id].overflow = id === "kitchen" ? 23 : id === "library" ? 4 : 0;
      view.hud = { ...view.hud, crowd: 41 };
      return view;
    }
    default:
      return busy();
  }
}

// ── compositor, as main.ts will do it ───────────────────────────────────────

function ctx2d(canvas: HTMLCanvasElement): Ctx {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no 2d context");
  return ctx;
}

async function main(): Promise<void> {
  const scale = Math.max(1, Math.round(num("scale", DEFAULT_SCALE)));
  const region = (params.get("view") ?? "").split(",").map(Number);
  const zoomed = region.length === 4 && region.every(Number.isFinite);
  const out = zoomed ? Math.max(scale, Math.round((W * DEFAULT_SCALE) / (region[2] as number))) : scale;

  const world = document.getElementById("world") as HTMLCanvasElement;
  const text = document.getElementById("text") as HTMLCanvasElement;
  world.width = W;
  world.height = H;
  world.style.width = `${W * out}px`;
  world.style.height = `${H * out}px`;
  text.width = W * out;
  text.height = H * out;
  if (zoomed) {
    const stage = document.getElementById("stage") as HTMLElement;
    stage.style.transform = `translate(${-(region[0] as number) * out}px, ${-(region[1] as number) * out}px)`;
  }
  const wctx = ctx2d(world);
  const tctx = ctx2d(text);
  wctx.imageSmoothingEnabled = false;

  const [drawFigure] = await Promise.all([loadFigures(), fontsReady()]);
  const name = params.get("case") ?? "busy";
  const showFigures = params.get("figures") !== "off";
  const frozen = params.has("t");
  const start = performance.now();

  const paint = (): void => {
    const now = frozen ? num("t", 0) : (performance.now() - start) / 1000;
    const age = params.has("age") ? num("age", 1) : frozen ? 1 : now % 6;
    const view = build(name, age);
    view.t = now;
    for (const a of view.actors) a.phase = (now * 1.2 + a.x * 0.013) % 1;

    wctx.clearRect(0, 0, W, H);
    drawHallBack(wctx, view.hall, view.t);
    if (showFigures) for (const a of [...view.actors].sort((p, q) => p.y - q.y)) drawFigure(wctx, a);
    drawHallFront(wctx, view.hall, view.t);
    drawEffects(wctx, view.effects, view.hall, view.t);

    tctx.clearRect(0, 0, text.width, text.height);
    drawOverlays(tctx, showFigures ? view.actors : [], view.hall, out);
    drawEffectLabels(tctx, view.effects, out);
    drawHud(tctx, view.hud, view.t, out);
    document.title = "ready";
    if (!frozen) requestAnimationFrame(paint);
  };
  paint();
}

void main();
