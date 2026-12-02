/**
 * The HUD on the text layer (output resolution): title plate, status seal,
 * ticker, counters, the crowd tag and the pause curtain.
 *
 * Shapes are drawn in logical pixels times `scale`, so they sit on the same
 * grid as the hall; only the type is finer. Pure in (hud, t).
 */
import { C } from "../art/palette.ts";
import { FLOOR_BOTTOM, H, TOP_BAND, W } from "../layout.ts";
import type { Ctx, DrawHud, HudView, LinkStatus } from "../view.ts";
import { X } from "../hall/colors.ts";
import { strings } from "../stage/strings.ts";
import { FONT_PIXEL, FONT_SERIF } from "./fonts.ts";
import { ROSTER, layoutRoster } from "./roster.ts";
import { STATUS_TEXT, statusText } from "./status-text.ts";
import { teamHex, teamHexDark } from "../team.ts";

/** Fixed words of the HUD. Everything else on screen comes from HudView. */
export const HUD_TEXT = {
  goal: "Goal",
  due: "due",
  status: STATUS_TEXT,
  crowd: (n: number): string => `+${n} in the courtyard`,
  restingTitle: "The guild is resting",
  restingPaused: "The stream is paused. Back soon.",
  restingOffline: "Waiting for word from the guild hall.",
  quiet: "All quiet in the hall.",
} as const;

function noise(n: number): number {
  const s = Math.sin(n * 91.7 + 13.3) * 43758.5453;
  return s - Math.floor(s);
}

/** Rectangle in logical pixels. */
export function box(ctx: Ctx, s: number, x: number, y: number, w: number, h: number, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x * s), Math.round(y * s), Math.round(w * s), Math.round(h * s));
}

/** Pixel disc in logical pixels. */
export function dot(ctx: Ctx, s: number, cx: number, cy: number, r: number, color: string): void {
  ctx.fillStyle = color;
  for (let dy = -r; dy <= r; dy++) {
    const half = Math.floor(Math.sqrt(r * r - dy * dy) + 0.5);
    ctx.fillRect(Math.round((cx - half) * s), Math.round((cy + dy) * s), Math.round((half * 2 + 1) * s), s);
  }
}

/** A parchment panel: shadow, rolled ends, inked border, gold studs. */
export function parchment(ctx: Ctx, s: number, x: number, y: number, w: number, h: number, seed = 1): void {
  box(ctx, s, x + 2, y + 2, w, h, "rgba(10,6,14,0.5)");
  box(ctx, s, x, y, w, h, C.parchment);
  // fibres
  for (let i = 0; i < Math.floor((w * h) / 90); i++) {
    const fx = x + 5 + Math.floor(noise(seed * 7 + i * 3) * (w - 12));
    const fy = y + 2 + Math.floor(noise(seed * 11 + i * 5) * (h - 4));
    box(ctx, s, fx, fy, 1 + Math.floor(noise(i + seed) * 2), 0.5, i % 3 ? C.parchmentEdge : C.parchmentLight);
  }
  box(ctx, s, x, y, w, 1, C.parchmentLight);
  box(ctx, s, x, y + h - 1, w, 1, C.parchmentDark);
  // rolled ends
  box(ctx, s, x, y, 4, h, C.parchmentEdge);
  box(ctx, s, x, y, 1, h, C.parchmentDark);
  box(ctx, s, x + 3, y, 0.5, h, C.parchmentDark);
  box(ctx, s, x + 1, y, 1, h, C.parchmentLight);
  box(ctx, s, x + w - 4, y, 4, h, C.parchmentEdge);
  box(ctx, s, x + w - 1, y, 1, h, C.parchmentDark);
  box(ctx, s, x + w - 4, y, 0.5, h, C.parchmentDark);
  box(ctx, s, x + w - 3, y, 1, h, C.parchmentLight);
  // inked border
  const bx = x + 6;
  const by = y + 2;
  const bw = w - 12;
  const bh = h - 4;
  box(ctx, s, bx, by, bw, 0.5, C.parchmentDark);
  box(ctx, s, bx, by + bh - 0.5, bw, 0.5, C.parchmentDark);
  box(ctx, s, bx, by, 0.5, bh, C.parchmentDark);
  box(ctx, s, bx + bw - 0.5, by, 0.5, bh, C.parchmentDark);
  // studs
  for (const [sx, sy] of [
    [bx - 0.5, by - 0.5],
    [bx + bw - 1.5, by - 0.5],
    [bx - 0.5, by + bh - 1.5],
    [bx + bw - 1.5, by + bh - 1.5],
  ] as const) {
    box(ctx, s, sx, sy, 2, 2, C.goldDark);
    box(ctx, s, sx, sy, 1, 1, C.gold);
  }
}

export function fitText(ctx: Ctx, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

const fpx = (px720: number, s: number): number => Math.round((px720 * s) / 2);

// ── title plate ─────────────────────────────────────────────────────────────

function hourglass(ctx: Ctx, s: number, x: number, y: number, t: number): void {
  box(ctx, s, x, y, 6, 1, C.textSoft);
  box(ctx, s, x, y + 7, 6, 1, C.textSoft);
  box(ctx, s, x + 1, y + 1, 4, 2, C.gold);
  box(ctx, s, x + 2, y + 3, 2, 1, C.gold);
  box(ctx, s, x + 2, y + 4, 2, 1, C.textFaint);
  box(ctx, s, x + 1, y + 5, 4, 2, C.gold);
  box(ctx, s, x + 1, y + 1, 4, 0.5, C.parchmentLight);
  // a grain falls
  box(ctx, s, x + 2.5, y + 3 + (Math.floor(t * 4) % 3) * 0.5, 0.5, 0.5, C.text);
}

/** Returns the right edge of the plate. `maxW` keeps room for the roster. */
function drawTitle(ctx: Ctx, hud: HudView, t: number, s: number, maxW = 330): number {
  const goal = hud.goals[0];
  ctx.font = `700 ${fpx(24, s)}px ${FONT_SERIF}`;
  const titleW = ctx.measureText(hud.title).width / s;
  let goalText = "";
  let goalW = 0;
  if (goal) {
    goalText = `${HUD_TEXT.goal}: ${goal.text}${goal.due ? `  ·  ${HUD_TEXT.due} ${goal.due}` : ""}`;
    ctx.font = `400 ${fpx(15, s)}px ${FONT_SERIF}`;
    goalW = ctx.measureText(goalText).width / s + 10;
  }
  const w = Math.min(maxW, Math.max(150, Math.ceil(Math.max(titleW, goalW)) + 24));
  const h = goal ? 31 : 21;
  const x = 8;
  const y = 4;
  parchment(ctx, s, x, y, w, h, 3);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = C.text;
  ctx.font = `700 ${fpx(24, s)}px ${FONT_SERIF}`;
  ctx.fillText(fitText(ctx, hud.title, (w - 22) * s), (x + 11) * s, (y + 14.5) * s);
  if (goal) {
    box(ctx, s, x + 11, y + 17.5, w - 22, 0.5, C.parchmentDark);
    hourglass(ctx, s, x + 11, y + 20, t);
    ctx.fillStyle = C.textSoft;
    ctx.font = `400 ${fpx(15, s)}px ${FONT_SERIF}`;
    ctx.fillText(fitText(ctx, goalText, (w - 32) * s), (x + 20) * s, (y + 26.5) * s);
  }
  return x + w;
}

// ── daily raid bar (rule 38) ────────────────────────────────────────────────

/** A slim plate under the goal box: "<label> 2/5 merges" and a progress bar. */
function drawRaid(ctx: Ctx, raid: NonNullable<HudView["raid"]>, s: number, y: number, t: number): void {
  const x = 8;
  const done = raid.done >= raid.goal;
  const text = `${raid.label} ${raid.done}/${raid.goal} ${strings.raid.merges}`;
  ctx.font = `700 ${fpx(16, s)}px ${FONT_PIXEL}`;
  const tw = Math.ceil(ctx.measureText(text).width / s);
  // wide enough for the text, the check mark of a finished raid and a little air; at least as wide as before
  const w = Math.max(168, tw + 14 + (done ? 14 : 0));
  const h = 19;
  parchment(ctx, s, x, y, w, h, 2);
  if (done) {
    // a finished raid: a gold frame, a shining plate behind the text and a check mark seal
    box(ctx, s, x + 1, y + 1, w - 2, 0.8, C.gold);
    box(ctx, s, x + 1, y + h - 1.8, w - 2, 0.8, C.gold);
    box(ctx, s, x + 3, y + 2.6, w - 6, 9.4, "rgba(255, 224, 120, 0.5)");
  }
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.font = `700 ${fpx(16, s)}px ${FONT_PIXEL}`;
  const tx = (x + 7) * s;
  const ty = (y + 10.6) * s;
  // a thin light edge under dark ink keeps the text readable on the parchment and in the compressed stream
  ctx.fillStyle = "rgba(255, 244, 210, 0.9)";
  ctx.fillText(fitText(ctx, text, (w - 14 - (done ? 14 : 0)) * s), tx + 1, ty + 1);
  ctx.fillStyle = done ? "#5a3600" : "#2a1c10";
  ctx.fillText(fitText(ctx, text, (w - 14 - (done ? 14 : 0)) * s), tx, ty);
  if (done) {
    // the check mark seal at the right end
    const cx = x + w - 9;
    const cy = y + 6.8;
    box(ctx, s, cx - 4.5, cy - 4.5, 9, 9, "#1a1030");
    box(ctx, s, cx - 3.7, cy - 3.7, 7.4, 7.4, "#3fbf5a");
    box(ctx, s, cx - 2.6, cy + 0.2, 1.6, 1.6, "#ffffff");
    box(ctx, s, cx - 1.2, cy + 1.2, 1.6, 1.6, "#ffffff");
    box(ctx, s, cx + 0.2, cy - 0.4, 1.6, 1.6, "#ffffff");
    box(ctx, s, cx + 1.4, cy - 1.8, 1.6, 1.6, "#ffffff");
    box(ctx, s, cx + 2.4, cy - 3, 0.8, 0.8, "#ffffff");
  }
  const bx = x + 7;
  const bw = w - 14;
  box(ctx, s, bx - 0.5, y + 12.5, bw + 1, 4.6, "#1a1030");
  box(ctx, s, bx, y + 13, bw, 3.6, C.parchmentDark);
  const fill = Math.round(bw * Math.min(1, raid.done / Math.max(1, raid.goal)));
  box(ctx, s, bx, y + 13, fill, 3.6, done ? C.gold : C.red);
  box(ctx, s, bx, y + 13, fill, 1, done ? "#fff2b0" : "#e0705a");
  if (done) box(ctx, s, bx + ((Math.floor(t * 6) * 9) % bw), y + 13, 3, 3.6, "#fffbe0"); // a glint runs along the full bar
}

// ── "What am I watching?" card (rule 43) ───────────────────────────────────

type ExplainIcon = "agent" | "hammer" | "ritual" | "book" | "flask" | "bird" | "star" | "bolt" | "coin" | "question";

/** A small pixel icon in a 12 by 12 cell, drawn with boxes (logical pixels). */
function explainIcon(ctx: Ctx, s: number, icon: ExplainIcon, x: number, y: number): void {
  const b = (dx: number, dy: number, w: number, h: number, c: string): void => box(ctx, s, x + dx, y + dy, w, h, c);
  const ink = "#1a1030";
  switch (icon) {
    case "agent": // a wizard's hat over a face
      b(5, 0, 2, 2, ink); b(4, 1, 4, 3, "#4a3aa8"); b(3, 3, 6, 2, "#4a3aa8"); b(1, 5, 10, 2, "#2a1c78"); b(1, 5, 10, 1, "#f0c040");
      b(3, 7, 6, 4, "#f0c8a8"); b(4, 8, 1, 2, ink); b(7, 8, 1, 2, ink); b(3, 7, 6, 1, ink);
      break;
    case "hammer":
      b(1, 1, 6, 4, "#8a8a98"); b(1, 1, 6, 1, "#c8c8d8"); b(7, 2, 1, 2, "#6a6a78"); b(4, 5, 2, 7, "#8a5a2c"); b(4, 5, 1, 7, "#b07a3c");
      break;
    case "ritual": // a rune circle with a spark
      b(2, 5, 8, 1, "#c09a40"); b(1, 6, 10, 2, "#f0c040"); b(2, 8, 8, 1, "#c09a40"); b(5, 2, 2, 8, "#ffe9a0"); b(3, 4, 6, 1, "#ffe9a0");
      break;
    case "book":
      b(1, 2, 10, 8, ink); b(2, 3, 4, 6, "#c0392b"); b(6, 3, 4, 6, "#a02a20"); b(5, 3, 2, 6, "#f0c040"); b(3, 4, 2, 1, "#f4e0b0"); b(7, 4, 2, 1, "#f4e0b0");
      break;
    case "flask":
      b(5, 0, 2, 4, "#c8e8f0"); b(3, 4, 6, 1, "#c8e8f0"); b(2, 5, 8, 6, "#3fbf5a"); b(2, 5, 8, 1, "#a8f8b8"); b(3, 7, 2, 2, "#e0ffe8");
      break;
    case "bird": // a raven
      b(3, 3, 7, 5, ink); b(8, 2, 3, 3, ink); b(11, 3, 1, 1, "#f0c040"); b(9, 3, 1, 1, "#ffffff"); b(1, 6, 3, 2, ink); b(4, 8, 1, 3, "#f0c040"); b(7, 8, 1, 3, "#f0c040");
      break;
    case "star":
      b(5, 0, 2, 12, "#ffd84a"); b(0, 5, 12, 2, "#ffd84a"); b(3, 3, 6, 6, "#ffd84a"); b(5, 4, 2, 4, "#fff4b8");
      break;
    case "bolt":
      b(6, 0, 4, 2, "#9ad8ff"); b(5, 2, 4, 2, "#9ad8ff"); b(3, 4, 6, 2, "#ffffff"); b(4, 6, 4, 2, "#9ad8ff"); b(3, 8, 3, 2, "#9ad8ff"); b(2, 10, 2, 2, "#9ad8ff");
      break;
    case "coin":
      b(2, 1, 8, 10, ink); b(1, 3, 10, 6, ink); b(3, 2, 6, 8, "#f0c040"); b(2, 4, 8, 4, "#f0c040"); b(4, 3, 2, 3, "#fff2b0"); b(5, 5, 2, 3, "#c98a10");
      break;
    case "question":
      b(3, 0, 6, 2, "#6a3fe0"); b(8, 2, 2, 3, "#6a3fe0"); b(5, 5, 4, 2, "#6a3fe0"); b(5, 7, 2, 2, "#6a3fe0"); b(5, 10, 2, 2, "#6a3fe0");
      break;
  }
}

/**
 * The explainer card: a title and three lines with an icon each, in the HUD's parchment, fixed texts
 * (strings.explain). It sits at the top centre of the hall, clear of the quest board, the raid bar and the ticker.
 */
function drawExplain(ctx: Ctx, ex: NonNullable<HudView["explain"]>, s: number): void {
  const v = strings.explain.variants[ex.variant % strings.explain.variants.length];
  if (!v) return;
  const fade = Math.min(1, ex.age / 0.5, (ex.seconds - ex.age) / 0.5);
  if (fade <= 0) return;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, fade));
  ctx.font = `700 ${fpx(16, s)}px ${FONT_PIXEL}`;
  const widest = Math.max(...v.lines.map((l) => ctx.measureText(l.text).width / s));
  const w = Math.min(340, Math.max(250, Math.ceil(widest) + 46));
  const lineH = 15;
  const h = 18 + v.lines.length * lineH + 6;
  const x = Math.round(330 - w / 2);
  const y = 52 + Math.round((1 - Math.min(1, ex.age / 0.5)) * -6); // slides down a little as it appears
  parchment(ctx, s, x, y, w, h, 5);
  box(ctx, s, x + 3, y + 3, w - 6, 0.8, "#c98a10");
  box(ctx, s, x + 3, y + h - 3.8, w - 6, 0.8, "#c98a10");
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  // title: the question mark seal, the title in dark gold
  explainIcon(ctx, s, "question", x + 8, y + 5);
  ctx.font = `700 ${fpx(16, s)}px ${FONT_PIXEL}`;
  ctx.fillStyle = "rgba(255, 244, 210, 0.9)";
  ctx.fillText(v.title, (x + 24) * s + 1, (y + 14) * s + 1);
  ctx.fillStyle = "#5a3600";
  ctx.fillText(v.title, (x + 24) * s, (y + 14) * s);
  box(ctx, s, x + 8, y + 17.5, w - 16, 0.6, C.parchmentDark);
  v.lines.forEach((l, i) => {
    const ly = y + 20 + i * lineH;
    explainIcon(ctx, s, l.icon as ExplainIcon, x + 9, ly + 1);
    ctx.fillStyle = "rgba(255, 244, 210, 0.9)";
    ctx.fillText(fitText(ctx, l.text, (w - 36) * s), (x + 26) * s + 1, (ly + 10) * s + 1);
    ctx.fillStyle = "#2a1c10";
    ctx.fillText(fitText(ctx, l.text, (w - 36) * s), (x + 26) * s, (ly + 10) * s);
  });
  ctx.restore();
}

// ── status seal ─────────────────────────────────────────────────────────────

/** Returns the left edge of the status tail. */
function drawStatus(ctx: Ctx, status: LinkStatus, delaySeconds: number | undefined, t: number, s: number): number {
  const text = statusText(status, delaySeconds);
  ctx.font = `700 ${fpx(14, s)}px ${FONT_PIXEL}`;
  const tw = Math.ceil(ctx.measureText(text).width / s);
  const sealX = W - 20;
  const sealY = 16;
  const w = tw + 26;
  const x = sealX - w + 4;
  const y = 9;
  const h = 14;
  // ribbon with a notch on the left
  box(ctx, s, x + 2, y + 2, w, h, "rgba(10,6,14,0.5)");
  box(ctx, s, x, y, w, h, C.parchment);
  box(ctx, s, x, y, w, 1, C.parchmentLight);
  box(ctx, s, x, y + h - 1, w, 1, C.parchmentDark);
  for (let i = 0; i < 5; i++) {
    box(ctx, s, x - 5 + i, y + i, 5 - i, 1, C.parchmentEdge);
    box(ctx, s, x - 5 + i, y + h - 1 - i, 5 - i, 1, C.parchmentEdge);
  }
  box(ctx, s, x - 5, y + 5, 5, 4, C.parchmentEdge);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = C.text;
  ctx.fillText(text, (x + 6) * s, (y + h / 2) * s + 1);
  // wax seal
  const [base, light] =
    status === "live" ? [X.sealLive, X.sealLiveLight] : status === "demo" ? [X.sealDemo, X.sealDemoLight] : [X.sealOff, X.sealOffLight];
  dot(ctx, s, sealX + 1, sealY + 1, 11, "rgba(10,6,14,0.5)");
  dot(ctx, s, sealX, sealY, 11, base);
  // drips of wax
  box(ctx, s, sealX - 9, sealY + 6, 3, 4, base);
  box(ctx, s, sealX + 6, sealY + 7, 3, 3, base);
  dot(ctx, s, sealX, sealY, 8, light);
  dot(ctx, s, sealX, sealY, 7, base);
  const on = status === "live" || status === "demo" ? Math.floor(t * 1.4) % 2 === 0 : false;
  dot(ctx, s, sealX, sealY, 3, on ? X.white : light);
  box(ctx, s, sealX - 6, sealY - 7, 3, 1, light);
  box(ctx, s, sealX - 8, sealY - 5, 1, 3, light);
  return x - 5;
}

/** Shared hall (rule 26): one swatch per project with its label, activity light and head count. */
function drawRoster(ctx: Ctx, hud: HudView, s: number, left: number, right: number): void {
  const roster = hud.roster;
  if (!roster || roster.length === 0) return;
  const x0 = left + 6;
  const avail = right - 8 - x0 - ROSTER.pad * 2;
  if (avail < 20) return;
  ctx.font = `400 ${fpx(13, s)}px ${FONT_PIXEL}`;
  const layout = layoutRoster(
    roster,
    avail,
    (text) => ctx.measureText(text).width / s,
    (text, w) => fitText(ctx, text, w * s),
  );
  if (layout.items.length === 0) return;
  const y = 9;
  const h = 14;
  const w = layout.width + ROSTER.pad * 2;
  box(ctx, s, x0 + 2, y + 2, w, h, "rgba(10,6,14,0.5)");
  box(ctx, s, x0, y, w, h, C.parchment);
  box(ctx, s, x0, y, w, 1, C.parchmentLight);
  box(ctx, s, x0, y + h - 1, w, 1, C.parchmentDark);
  box(ctx, s, x0, y, 1, h, C.parchmentDark);
  box(ctx, s, x0 + w - 1, y, 1, h, C.parchmentDark);
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  for (const item of layout.items) {
    let x = x0 + ROSTER.pad + item.x;
    const colour = teamHex(item.entry.team);
    box(ctx, s, x, y + 4, ROSTER.swatch, ROSTER.swatch, teamHexDark(item.entry.team));
    box(ctx, s, x + 1, y + 5, ROSTER.swatch - 2, ROSTER.swatch - 2, colour);
    x += ROSTER.swatch + ROSTER.gap;
    if (item.label !== "") {
      ctx.font = `400 ${fpx(13, s)}px ${FONT_PIXEL}`;
      ctx.fillStyle = C.text;
      ctx.fillText(item.label, x * s, (y + h / 2) * s + 1);
      x += item.labelW + ROSTER.gap;
    }
    for (let i = 0; i < 3; i++) {
      const lit = i < item.entry.level;
      box(ctx, s, x + i * 4, y + 6, 3, 3, lit ? colour : C.parchmentEdge);
      if (lit) box(ctx, s, x + i * 4, y + 8, 3, 1, teamHexDark(item.entry.team));
    }
    x += ROSTER.pips + ROSTER.gap;
    ctx.font = `700 ${fpx(13, s)}px ${FONT_PIXEL}`;
    ctx.fillStyle = C.textSoft;
    ctx.fillText(String(item.entry.agents), x * s, (y + h / 2) * s + 1);
  }
}

// ── ticker ──────────────────────────────────────────────────────────────────

/** Rule 33: a 7 x 6 pixel icon in the tone slot: a demon head (horns, eyes) or crossed swords. */
function tickerIcon(ctx: Ctx, s: number, icon: "demon" | "swords", x: number, y: number): void {
  if (icon === "demon") {
    box(ctx, s, x, y, 1, 2, C.textSoft);
    box(ctx, s, x + 6, y, 1, 2, C.textSoft);
    box(ctx, s, x + 1, y + 1, 5, 5, X.bad);
    box(ctx, s, x + 1, y + 1, 5, 1, C.redDark);
    box(ctx, s, x + 2, y + 3, 1, 1, C.gold);
    box(ctx, s, x + 4, y + 3, 1, 1, C.gold);
    box(ctx, s, x + 2, y + 5, 3, 1, C.ink);
    return;
  }
  for (let k = 0; k < 6; k++) {
    box(ctx, s, x + k, y + 5 - k, 1, 1, C.steelDark);
    box(ctx, s, x + 6 - k, y + 5 - k, 1, 1, C.steel);
  }
  box(ctx, s, x, y + 4, 2, 1, C.goldDark);
  box(ctx, s, x + 5, y + 4, 2, 1, C.goldDark);
  box(ctx, s, x + 3, y + 2, 1, 1, X.white);
}

function drawTicker(ctx: Ctx, hud: HudView, s: number): void {
  const x = 8;
  const y = FLOOR_BOTTOM + 6;
  const w = 414;
  const h = H - FLOOR_BOTTOM - 10;
  parchment(ctx, s, x, y, w, h, 5);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const lines = hud.ticker.slice(0, 3);
  if (lines.length === 0) {
    ctx.font = `400 ${fpx(15, s)}px ${FONT_PIXEL}`;
    ctx.fillStyle = C.textFaint;
    ctx.fillText(HUD_TEXT.quiet, (x + 12) * s, (y + 15) * s);
    return;
  }
  lines.forEach((line, i) => {
    const base = (y + 13 + i * 12) * s;
    ctx.globalAlpha = i === 0 ? 1 : i === 1 ? 0.9 : 0.76;
    ctx.font = `400 ${fpx(15, s)}px ${FONT_PIXEL}`;
    ctx.fillStyle = C.textFaint;
    ctx.fillText(line.time, (x + 12) * s, base);
    let tx = x + 12 + Math.ceil(ctx.measureText("00:00").width / s) + 5;
    // tone mark
    const mark = line.tone === "good" ? X.good : line.tone === "bad" ? X.bad : C.textFaint;
    if (line.team !== undefined) {
      // shared hall: a dot in the project colour between the time and the mark
      box(ctx, s, tx, y + 7.5 + i * 12, 5, 5, teamHexDark(line.team));
      box(ctx, s, tx + 1, y + 8.5 + i * 12, 3, 3, teamHex(line.team));
      tx += 8;
    }
    if (line.icon) tickerIcon(ctx, s, line.icon, tx - 1, y + 6.5 + i * 12);
    else {
      box(ctx, s, tx, y + 8 + i * 12, 3, 3, mark);
      box(ctx, s, tx + 1, y + 7 + i * 12, 1, 5, mark);
      box(ctx, s, tx - 1, y + 9 + i * 12, 5, 1, mark);
    }
    ctx.font = `${i === 0 ? 700 : 400} ${fpx(15, s)}px ${FONT_PIXEL}`;
    ctx.fillStyle = line.tone === "good" ? X.good : line.tone === "bad" ? X.bad : C.text;
    ctx.fillText(fitText(ctx, line.text, (x + w - 12 - (tx + 8)) * s), (tx + 8) * s, base);
  });
  ctx.globalAlpha = 1;
}

// ── counters ────────────────────────────────────────────────────────────────

function counterIcon(ctx: Ctx, s: number, i: number, x: number, y: number): void {
  switch (i) {
    case 0: // hammer: deeds
      box(ctx, s, x, y, 7, 3, C.steelDark);
      box(ctx, s, x, y, 7, 1, C.steel);
      box(ctx, s, x + 3, y + 3, 1.5, 6, C.wood);
      break;
    case 1: // hat: agents
      box(ctx, s, x + 2, y, 3, 3, C.blue);
      box(ctx, s, x + 1, y + 3, 5, 3, C.blue);
      box(ctx, s, x - 1, y + 6, 9, 1.5, C.blueDark);
      box(ctx, s, x + 1, y + 4.5, 5, 1, C.gold);
      break;
    case 2: // parcel: commits
      box(ctx, s, x, y + 1, 8, 7, C.woodLight);
      box(ctx, s, x, y + 1, 8, 1, C.parchmentEdge);
      box(ctx, s, x + 3.5, y + 1, 1, 7, C.red);
      box(ctx, s, x, y + 4, 8, 1, C.red);
      break;
    default: // cup: PRs
      box(ctx, s, x + 1, y, 6, 4, C.goldDark);
      box(ctx, s, x + 1, y, 6, 1, C.gold);
      box(ctx, s, x, y + 1, 1, 2, C.goldDark);
      box(ctx, s, x + 7, y + 1, 1, 2, C.goldDark);
      box(ctx, s, x + 3, y + 4, 2, 3, C.goldDark);
      box(ctx, s, x + 1.5, y + 7, 5, 1.5, C.goldDark);
      break;
  }
}

function drawCounters(ctx: Ctx, hud: HudView, s: number): void {
  const x = 430;
  const y = FLOOR_BOTTOM + 6;
  const w = W - 8 - x;
  const h = H - FLOOR_BOTTOM - 10;
  parchment(ctx, s, x, y, w, h, 9);
  const cells = hud.counters.slice(0, 4);
  const inner = w - 16;
  const cw = inner / 4;
  cells.forEach((c, i) => {
    const cx = x + 8 + cw * i + cw / 2;
    if (i > 0) box(ctx, s, x + 8 + cw * i, y + 7, 0.5, h - 14, C.parchmentDark);
    ctx.font = `700 ${fpx(22, s)}px ${FONT_PIXEL}`;
    const value = String(c.value);
    const vw = ctx.measureText(value).width / s;
    const iconW = 9;
    const total = iconW + 3 + vw;
    counterIcon(ctx, s, i, cx - total / 2, y + 9);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = C.text;
    ctx.fillText(value, (cx - total / 2 + iconW + 3) * s, (y + 19.5) * s);
    ctx.textAlign = "center";
    ctx.font = `400 ${fpx(13, s)}px ${FONT_PIXEL}`;
    ctx.fillStyle = C.textSoft;
    ctx.fillText(fitText(ctx, c.label, (cw - 4) * s), cx * s, (y + 31) * s);
  });
}

// ── crowd tag ───────────────────────────────────────────────────────────────

function drawCrowd(ctx: Ctx, crowd: number, s: number): void {
  if (crowd <= 0) return;
  const text = HUD_TEXT.crowd(crowd);
  ctx.font = `700 ${fpx(13, s)}px ${FONT_PIXEL}`;
  const tw = Math.ceil(ctx.measureText(text).width / s);
  const x = 6;
  const y = 110;
  const w = tw + 10;
  box(ctx, s, x + 1, y + 1, w, 11, "rgba(10,6,14,0.5)");
  box(ctx, s, x, y, w, 11, C.woodDark);
  box(ctx, s, x, y, w, 1, C.wood);
  box(ctx, s, x, y + 10, w, 1, C.woodDeep);
  box(ctx, s, x + 1, y + 1, 1, 1, C.gold);
  box(ctx, s, x + w - 2, y + 1, 1, 1, C.gold);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = C.parchmentLight;
  ctx.fillText(text, (x + 5) * s, (y + 5.5) * s + 1);
}

// ── pause curtain ───────────────────────────────────────────────────────────

function drawCurtain(ctx: Ctx, status: LinkStatus, t: number, s: number): void {
  const top = TOP_BAND;
  const bottom = FLOOR_BOTTOM;
  const fold = 20;
  for (let x = 0, i = 0; x < W; x += fold, i++) {
    box(ctx, s, x, top, fold, bottom - top, X.curtain);
    box(ctx, s, x, top, 5, bottom - top, X.curtainLight);
    box(ctx, s, x + 1, top, 1, bottom - top, "#b23c38");
    box(ctx, s, x + fold - 6, top, 6, bottom - top, X.curtainDark);
    box(ctx, s, x + fold - 2, top, 2, bottom - top, "#3d1018");
    // hem waves a little with the fold
    const lift = i % 2 ? 2 : 0;
    box(ctx, s, x, bottom - 6 - lift, fold, 2, C.goldDark);
    box(ctx, s, x, bottom - 6 - lift, fold, 1, C.gold);
    for (let k = 1; k < fold; k += 3) box(ctx, s, x + k, bottom - 4 - lift, 1, 3, C.gold);
    box(ctx, s, x, bottom - 1 - lift, fold, 1 + lift, "#2a0c12");
  }
  // shade towards the floor
  ctx.fillStyle = "rgba(10,6,14,0.22)";
  ctx.fillRect(0, (bottom - 70) * s, W * s, 70 * s);
  ctx.fillStyle = "rgba(10,6,14,0.2)";
  ctx.fillRect(0, (bottom - 34) * s, W * s, 34 * s);
  // valance with scallops and tassels
  box(ctx, s, 0, top, W, 12, X.valance);
  box(ctx, s, 0, top + 9, W, 3, X.curtainDark);
  box(ctx, s, 0, top, W, 2, C.goldDark);
  box(ctx, s, 0, top, W, 1, C.gold);
  for (let x = 0; x < W; x += 40) {
    for (let k = 0; k < 8; k++) {
      box(ctx, s, x + k * 2.5, top + 12 + k, 40 - k * 5, 1, k < 6 ? X.valance : X.curtainDark);
      box(ctx, s, x + k * 2.5, top + 12 + k, 2.5, 1.5, C.gold);
      box(ctx, s, x + 40 - (k + 1) * 2.5, top + 12 + k, 2.5, 1.5, C.gold);
    }
    box(ctx, s, x + 14, top + 3, 12, 0.5, X.curtainLight);
    box(ctx, s, x - 1, top + 12, 2, 6, C.gold);
    box(ctx, s, x - 1.5, top + 18, 3, 4, C.goldDark);
  }
  // plaque
  const w = 300;
  const h = 78;
  const x = (W - w) / 2;
  const y = 116;
  // cords
  box(ctx, s, x + 30, top + 12, 1, y - top - 12, C.gold);
  box(ctx, s, x + w - 31, top + 12, 1, y - top - 12, C.gold);
  parchment(ctx, s, x, y, w, h, 13);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = C.text;
  ctx.font = `700 ${fpx(40, s)}px ${FONT_SERIF}`;
  ctx.fillText(HUD_TEXT.restingTitle, (W / 2) * s, (y + 34) * s);
  box(ctx, s, W / 2 - 60, y + 42, 120, 0.5, C.parchmentDark);
  box(ctx, s, W / 2 - 2, y + 40.5, 4, 3.5, C.goldDark);
  ctx.fillStyle = C.textSoft;
  ctx.font = `400 ${fpx(17, s)}px ${FONT_PIXEL}`;
  ctx.fillText(status === "offline" ? HUD_TEXT.restingOffline : HUD_TEXT.restingPaused, (W / 2) * s, (y + 58) * s);
  // three dots keep time so the picture is not frozen
  const beat = Math.floor(t * 2) % 4;
  for (let k = 0; k < 3; k++) box(ctx, s, W / 2 - 8 + k * 7, y + 65, 2, 2, k < beat ? C.goldDark : C.parchmentEdge);
}

export const drawHud: DrawHud = (ctx, hud, t, scale) => {
  ctx.save();
  const resting = hud.status === "paused" || hud.status === "offline";
  // Rule 29: no curtain; the hall shows the break scene instead.
  if (!resting) drawCrowd(ctx, hud.crowd, scale);
  const shared = hud.roster !== undefined && hud.roster.length > 0;
  const titleRight = drawTitle(ctx, hud, t, scale, shared ? 250 : 330);
  if (hud.raid) drawRaid(ctx, hud.raid, scale, 4 + (hud.goals[0] ? 31 : 21) + 3, t);
  if (hud.explain && !resting) drawExplain(ctx, hud.explain, scale);
  const statusLeft = drawStatus(ctx, hud.status, hud.delaySeconds, t, scale);
  if (shared) drawRoster(ctx, hud, scale, titleRight, statusLeft);
  drawTicker(ctx, hud, scale);
  drawCounters(ctx, hud, scale);
  ctx.restore();
};
