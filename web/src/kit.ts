/**
 * Sample sheet of the figure kit, for looking at the art.
 *
 *   ?row=<name>     only this row (looks, custom, models, poses, poses-lead,
 *                   work, work-lead, hold, hold-box, hold-lead, left, all)
 *   ?zoom=<n>       magnification, default 3
 *   ?still=<phase>  fixed phase 0..1 instead of animation
 *   ?frames=1       every animation frame side by side, no animation
 *   ?look=<n>       which look the row "all" shows (index into the looks row)
 *   ?bg=wall        stone instead of floor behind the figures
 */
import type { AgentKind, ModelFamily } from "../../src/events.ts";
import { drawFigure } from "./art/figures.ts";
import { C } from "./art/palette.ts";
import { CYCLE_SECONDS, ITEMS, POSES, frameCount } from "./art/sprites.ts";
import type { ActorView, FigureLook, ItemId, Pose } from "./view.ts";

interface Cell {
  label: string;
  look: FigureLook;
  pose: Pose;
  item: ItemId | null;
  facing: -1 | 1;
  /** Fixed frame (for ?frames=1). */
  frame?: number;
}

interface Row {
  name: string;
  title: string;
  cells: Cell[];
}

const params = new URLSearchParams(location.search);
const zoom = Math.max(1, Math.min(8, Number(params.get("zoom") ?? 3) || 3));
const still = params.has("still") ? Number(params.get("still")) || 0 : null;
const expand = params.get("frames") === "1";
const only = params.get("row");
const wall = params.get("bg") === "wall";

const CELL_W = 46;
const CELL_H = 72;
const FEET_Y = 62;
const LABEL_H = 12;

const look = (kind: AgentKind, model: ModelFamily = "sonnet", variant = 0): FigureLook => ({ kind, model, variant });
const cell = (label: string, l: FigureLook, pose: Pose = "stand", item: ItemId | null = null, facing: -1 | 1 = 1): Cell => ({
  label,
  look: l,
  pose,
  item,
  facing,
});

const LOOKS: Cell[] = [
  cell("lead fable", look("lead", "fable")),
  cell("lead opus", look("lead", "opus")),
  cell("general 0", look("general", "sonnet", 0)),
  cell("general 1", look("general", "sonnet", 1)),
  cell("explore", look("explore", "haiku", 2)),
  cell("plan", look("plan", "opus", 3)),
  cell("fetch", look("fetch", "haiku", 4)),
  cell("fork", look("fork", "fable", 5)),
  cell("custom 0", look("custom", "sonnet", 0)),
  cell("custom 1", look("custom", "sonnet", 1)),
  cell("custom 2", look("custom", "sonnet", 2)),
  cell("custom 3", look("custom", "sonnet", 3)),
];

const MODELS: ModelFamily[] = ["fable", "opus", "sonnet", "haiku", "other"];
const adventurer = look("general", "sonnet", 0);
const master = look("lead", "fable", 0);

function rows(): Row[] {
  const out: Row[] = [
    { name: "looks", title: "looks: guild master and one figure per agent kind", cells: LOOKS },
    {
      name: "custom",
      title: "custom: variants 0..7 (hat, skin, hair)",
      cells: Array.from({ length: 8 }, (_, v) => cell(`custom ${v}`, look("custom", "sonnet", v))),
    },
    {
      name: "general",
      title: "general: variants 0..7",
      cells: Array.from({ length: 8 }, (_, v) => cell(`general ${v}`, look("general", "sonnet", v))),
    },
    {
      name: "models",
      title: "models: tunic colour per family",
      cells: MODELS.flatMap((m, i) => [cell(`lead ${m}`, look("lead", m)), cell(m, look("general", m, i)), cell(m, look("custom", m, i + 1))]),
    },
    { name: "poses", title: "poses: adventurer", cells: POSES.map((p) => cell(p, adventurer, p)) },
    { name: "poses-lead", title: "poses: guild master", cells: POSES.map((p) => cell(p, master, p)) },
    { name: "work", title: "work: adventurer with every item", cells: ITEMS.map((i) => cell(i, adventurer, "work", i)) },
    { name: "work-lead", title: "work: guild master with every item", cells: ITEMS.map((i) => cell(i, master, "work", i)) },
    { name: "hold", title: "hold: scroll in every pose", cells: POSES.map((p) => cell(p, look("fetch", "haiku", 2), p, "scroll")) },
    { name: "hold-box", title: "hold: crate in every pose", cells: POSES.map((p) => cell(p, look("custom", "opus", 1), p, "crate")) },
    { name: "hold-lead", title: "hold: guild master with a scroll", cells: POSES.map((p) => cell(p, master, p, "scroll")) },
    {
      name: "left",
      title: "left: mirrored",
      cells: [
        cell("lead walk", master, "walk", null, -1),
        cell("walk", adventurer, "walk", null, -1),
        cell("hammer", look("custom", "sonnet", 0), "work", "hammer", -1),
        cell("sword", look("custom", "opus", 3), "work", "sword", -1),
        cell("carry", look("fetch", "haiku", 1), "carry", "scroll", -1),
        cell("lead work", master, "work", "scroll", -1),
      ],
    },
  ];
  if (only === "all") {
    const base = LOOKS[Number(params.get("look") ?? 0) || 0] ?? (LOOKS[0] as Cell);
    for (const pose of POSES) {
      out.push({
        name: "all",
        title: `all: ${base.label}, ${pose}, every item`,
        cells: [null, ...ITEMS].map((item) => cell(item ?? "none", base.look, pose, item)),
      });
    }
  }
  return out;
}

function expanded(cells: Cell[]): Cell[] {
  if (!expand) return cells;
  return cells.flatMap((c) => Array.from({ length: frameCount(c.pose, c.item) }, (_, f) => ({ ...c, label: f === 0 ? c.label : `·${f}`, frame: f })));
}

interface Board {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  cells: Cell[];
}

const boards: Board[] = [];
const sheet = document.getElementById("sheet") as HTMLElement;
const MAX_PER_LINE = Math.max(4, Math.floor((window.innerWidth - 24) / (CELL_W * zoom)));

for (const row of rows()) {
  if (only !== null && row.name !== only) continue;
  const all = expanded(row.cells);
  const title = document.createElement("h2");
  title.textContent = row.title;
  sheet.append(title);
  for (let start = 0; start < all.length; start += MAX_PER_LINE) {
    const cells = all.slice(start, start + MAX_PER_LINE);
    const canvas = document.createElement("canvas");
    canvas.width = cells.length * CELL_W * zoom;
    canvas.height = CELL_H * zoom + LABEL_H;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no 2d context");
    sheet.append(canvas);
    boards.push({ canvas, ctx, cells });
  }
}

function paint(board: Board, seconds: number): void {
  const { ctx, cells, canvas } = board;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = false;
  ctx.setTransform(zoom, 0, 0, zoom, 0, 0);
  cells.forEach((c, i) => {
    const x0 = i * CELL_W;
    ctx.fillStyle = wall ? C.stone : C.stone;
    ctx.fillRect(x0, 0, CELL_W, CELL_H);
    if (!wall) {
      ctx.fillStyle = i % 2 === 0 ? C.plank : C.plankLight;
      ctx.fillRect(x0, 32, CELL_W, CELL_H - 32);
      ctx.fillStyle = C.plankDark;
      ctx.fillRect(x0, 32, CELL_W, 1);
    }
    const n = frameCount(c.pose, c.item);
    const phase = c.frame !== undefined ? (c.frame + 0.5) / n : still !== null ? still : (seconds / CYCLE_SECONDS[c.pose]) % 1;
    const actor: ActorView = {
      id: `kit/${i}`,
      label: c.label,
      lead: c.look.kind === "lead",
      look: c.look,
      x: x0 + CELL_W / 2,
      y: FEET_Y,
      facing: c.facing,
      pose: c.pose,
      phase,
      item: c.item,
      bubble: null,
      alpha: 1,
    };
    drawFigure(ctx, actor);
  });
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#ead9a8";
  ctx.font = "11px ui-monospace, Menlo, Consolas, monospace";
  ctx.textBaseline = "bottom";
  cells.forEach((c, i) => ctx.fillText(c.label, i * CELL_W * zoom + 3, canvas.height - 1, CELL_W * zoom - 4));
}

const animated = still === null && !expand;
const started = performance.now();
function tick(): void {
  const seconds = (performance.now() - started) / 1000;
  for (const board of boards) paint(board, seconds);
  if (animated) requestAnimationFrame(tick);
  else document.title = "ready";
}
tick();
