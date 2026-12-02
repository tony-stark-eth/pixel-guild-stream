/**
 * Text that belongs to the world, drawn on the text layer: station signs,
 * name tags and speech bubbles. Pure in its arguments.
 */
import { drawAnimeLead } from "../art/anime.ts";
import { C } from "../art/palette.ts";
import { figureStyle } from "../art/style.ts";
import { PAUSE_SIGN, STATIONS, STREAK_BANNER, TOP_BAND, W } from "../layout.ts";
import { STREAK_SECONDS } from "../view.ts";
import type { ActorView, Ctx, DrawOverlays, StationId } from "../view.ts";
import { X } from "../hall/colors.ts";
import { FONT_PIXEL } from "./fonts.ts";
import { strings } from "../stage/strings.ts";
import { teamHex, teamHexDark } from "../team.ts";
import { box, fitText } from "./hud.ts";
import { layoutTags } from "./tags.ts";
import type { TagPlacement } from "./tags.ts";

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const hits = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const fpx = (px720: number, s: number): number => Math.round((px720 * s) / 2);

// ── break sign (rule 29) ────────────────────────────────────────────────────

function drawPauseText(ctx: Ctx, s: number, kind: "break" | "away" | "closing"): void {
  const { x, y, w } = PAUSE_SIGN;
  const text = strings.pauseSign[kind];
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const cx = (x + w / 2) * s;
  ctx.font = `700 ${fpx(13, s)}px ${FONT_PIXEL}`;
  ctx.fillStyle = C.ink;
  ctx.fillText(text.title, cx + 1, (y + 8) * s + 2);
  ctx.fillStyle = C.parchmentLight;
  ctx.fillText(text.title, cx, (y + 8) * s + 1);
  ctx.font = `400 ${fpx(10, s)}px ${FONT_PIXEL}`;
  ctx.fillStyle = C.parchment;
  ctx.fillText(text.sub, cx, (y + 17) * s + 1);
}

// ── station signs ───────────────────────────────────────────────────────────

function drawSign(ctx: Ctx, s: number, id: StationId, overflow: number): void {
  const st = STATIONS[id];
  if (!st.sign) return;
  ctx.font = `700 ${fpx(13, s)}px ${FONT_PIXEL}`;
  const tw = Math.ceil(ctx.measureText(st.sign).width / s);
  const extra = overflow > 0 ? `+${overflow}` : "";
  const ew = extra ? Math.ceil(ctx.measureText(extra).width / s) + 5 : 0;
  const w = tw + 12 + ew;
  const h = 12;
  const x = Math.round(st.signX - w / 2);
  const y = st.signY;
  // chains
  for (const cx of [x + 4, x + w - 5]) {
    for (let k = 0; k < 4; k++) box(ctx, s, cx + (k % 2) * 0.5, y - 8 + k * 2, 1, 1.5, k % 2 ? C.steelDark : C.iron);
    box(ctx, s, cx - 0.5, y - 9, 2, 1, C.iron);
  }
  box(ctx, s, x + 1.5, y + 1.5, w, h, "rgba(10,6,14,0.45)");
  box(ctx, s, x, y, w, h, C.woodDark);
  box(ctx, s, x, y, w, 1, C.woodLight);
  box(ctx, s, x, y + h - 1, w, 1, C.woodDeep);
  box(ctx, s, x, y, 1, h, C.wood);
  box(ctx, s, x + w - 1, y, 1, h, C.woodDeep);
  box(ctx, s, x + 2, y + 2, w - 4, 0.5, C.goldDark);
  box(ctx, s, x + 2, y + h - 2.5, w - 4, 0.5, C.goldDark);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = C.ink;
  ctx.fillText(st.sign, (x + 6) * s + 1, (y + h / 2) * s + 2);
  ctx.fillStyle = C.parchmentLight;
  ctx.fillText(st.sign, (x + 6) * s, (y + h / 2) * s + 1);
  if (extra) {
    const ex = x + 6 + tw + 3;
    box(ctx, s, ex, y + 2.5, ew - 1, h - 5, C.red);
    box(ctx, s, ex, y + 2.5, ew - 1, 0.5, "#d0544c");
    ctx.fillStyle = X.white;
    ctx.fillText(extra, (ex + 2) * s, (y + h / 2) * s + 1);
  }
}

// ── bubbles ─────────────────────────────────────────────────────────────────

function bubbleFrame(ctx: Ctx, s: number, r: Rect, fill: string, edge: string, tailX: number): void {
  box(ctx, s, r.x + 1, r.y + 1.5, r.w, r.h, "rgba(10,6,14,0.4)");
  box(ctx, s, r.x + 1, r.y, r.w - 2, r.h, edge);
  box(ctx, s, r.x, r.y + 1, r.w, r.h - 2, edge);
  box(ctx, s, r.x + 1, r.y + 1, r.w - 2, r.h - 2, fill);
  // tail
  box(ctx, s, tailX - 1.5, r.y + r.h - 1, 3, 1, fill);
  box(ctx, s, tailX - 2, r.y + r.h, 4, 1, edge);
  box(ctx, s, tailX - 1, r.y + r.h, 2, 1, fill);
  box(ctx, s, tailX - 1, r.y + r.h + 1, 2, 1, edge);
}

function drawBubble(ctx: Ctx, s: number, a: ActorView, bottom: number, placed: Rect[]): void {
  const b = a.bubble;
  if (!b) return;
  let w = 15;
  const h = 11;
  let text = "";
  if (b.kind === "file" || b.kind === "say" || b.kind === "dream") {
    const name = b.kind === "file" ? (b.text.split("/").pop() ?? b.text) : b.text;
    ctx.font = `${b.kind === "dream" ? "italic " : ""}400 ${fpx(13, s)}px ${FONT_PIXEL}`;
    text = fitText(ctx, name, 110 * s);
    w = Math.ceil(ctx.measureText(text).width / s) + (b.kind === "dream" ? 13 : 9);
  }
  const r: Rect = { x: Math.round(Math.min(W - w - 2, Math.max(2, a.x - w / 2))), y: bottom - h - 3, w, h };
  for (let tries = 0; tries < 3 && placed.some((p) => hits(p, r)); tries++) r.y -= h + 2;
  placed.push(r);
  const tailX = Math.min(r.x + r.w - 4, Math.max(r.x + 4, a.x));
  const cx = r.x + r.w / 2;
  const cy = r.y + h / 2;
  switch (b.kind) {
    case "think": {
      bubbleFrame(ctx, s, r, X.white, C.textSoft, tailX);
      const step = Math.floor(a.phase * 4) % 4;
      for (let k = 0; k < 3; k++) box(ctx, s, cx - 5 + k * 4, cy - 1 - (step === k ? 1 : 0), 2, 2, step === k ? C.purple : C.textFaint);
      break;
    }
    case "file":
    case "say":
      bubbleFrame(ctx, s, r, C.parchmentLight, C.parchmentDark, tailX);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = C.text;
      ctx.fillText(text, cx * s, cy * s + 1);
      break;
    case "dream": {
      // a cloud: rounded body, puffs along the top, two small rings instead of a tail
      const edge = C.purple;
      const fill = "#f3eeff";
      box(ctx, s, r.x + 1, r.y + 1.5, r.w, r.h, "rgba(10,6,14,0.35)");
      box(ctx, s, r.x + 2, r.y, r.w - 4, r.h, edge);
      box(ctx, s, r.x, r.y + 2, r.w, r.h - 4, edge);
      box(ctx, s, r.x + 1, r.y + 1, r.w - 2, r.h - 2, edge);
      for (let px = r.x + 4; px + 4 < r.x + r.w - 2; px += 7) {
        box(ctx, s, px, r.y - 1.5, 4, 2, edge);
        box(ctx, s, px + 1, r.y - 0.5, 2, 2, fill);
      }
      box(ctx, s, r.x + 2, r.y + 1, r.w - 4, r.h - 2, fill);
      box(ctx, s, r.x + 1, r.y + 2, r.w - 2, r.h - 4, fill);
      box(ctx, s, tailX - 1.5, r.y + r.h, 3, 2, edge);
      box(ctx, s, tailX - 0.5, r.y + r.h + 0.5, 1, 1, fill);
      box(ctx, s, tailX - 0.5, r.y + r.h + 2.5, 2, 2, edge);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#4a3d73";
      ctx.fillText(text, cx * s, cy * s + 1);
      break;
    }
    case "mana": {
      // an empty, cracked mana flask with a gentle wobble; no frame, no text
      const wob = Math.round(Math.sin(a.phase * Math.PI * 2 * 2) * 1) * 0.5;
      const fx = Math.round(cx - 3.5 + wob);
      const fy = r.y;
      const glass = "#d9ecff";
      const edge = "#6f8fb8";
      box(ctx, s, fx + 1, fy + 1.5, 7, 11, "rgba(10,6,14,0.35)");
      box(ctx, s, fx + 2, fy, 3, 1.5, C.wood);
      box(ctx, s, fx + 2, fy + 1.5, 3, 3, edge);
      box(ctx, s, fx + 2.5, fy + 1.5, 2, 3, glass);
      box(ctx, s, fx + 1, fy + 4.5, 5, 1.5, edge);
      box(ctx, s, fx, fy + 6, 7, 5, edge);
      box(ctx, s, fx + 1, fy + 5.5, 5, 6, edge);
      box(ctx, s, fx + 1, fy + 6, 5, 4.5, glass);
      box(ctx, s, fx + 1.5, fy + 6.5, 1, 2, "#ffffff");
      // the crack, and one last violet drop
      box(ctx, s, fx + 4, fy + 6, 0.5, 2, C.textSoft);
      box(ctx, s, fx + 3.5, fy + 8, 0.5, 1.5, C.textSoft);
      box(ctx, s, fx + 3, fy + 9.5, 0.5, 1, C.textSoft);
      box(ctx, s, fx + 2, fy + 9.5, 1.5, 1, C.purple);
      break;
    }
    case "ok":
      bubbleFrame(ctx, s, r, C.green, C.greenDark, tailX);
      box(ctx, s, cx - 4, cy, 2, 2, X.white);
      box(ctx, s, cx - 2, cy + 1.5, 2, 2, X.white);
      box(ctx, s, cx, cy, 2, 2, X.white);
      box(ctx, s, cx + 1.5, cy - 1.5, 2, 2, X.white);
      box(ctx, s, cx + 3, cy - 3, 2, 2, X.white);
      break;
    case "fail":
      bubbleFrame(ctx, s, r, C.red, C.redDark, tailX);
      for (let k = -2; k <= 2; k++) {
        box(ctx, s, cx + k * 1.5 - 1, cy + k * 1.5 - 1, 2, 2, X.white);
        box(ctx, s, cx + k * 1.5 - 1, cy - k * 1.5 - 1, 2, 2, X.white);
      }
      break;
  }
}

// ── name tags ───────────────────────────────────────────────────────────────

function tagRect(ctx: Ctx, s: number, a: ActorView): Rect {
  ctx.font = `${a.lead ? 700 : 400} ${fpx(13, s)}px ${FONT_PIXEL}`;
  // shared hall: a team-coloured rim (lead) or pennant (agent) needs a little more room
  const w = Math.ceil(ctx.measureText(a.label).width / s) + (a.lead ? 9 : 6) + (a.team !== undefined ? (a.lead ? 2 : 3) : 0);
  const h = a.lead ? 10 : 9;
  const lift = a.lead ? (figureStyle() === "anime" ? 60 : 54) : a.pose === "sit" ? 36 : 43;
  return { x: Math.round(Math.min(W - w - 1, Math.max(1, a.x - w / 2))), y: Math.round(a.y - lift - h), w, h };
}

function drawTag(ctx: Ctx, s: number, a: ActorView, r: Rect): void {
  ctx.font = `${a.lead ? 700 : 400} ${fpx(13, s)}px ${FONT_PIXEL}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const team = a.team;
  let textX = r.x + r.w / 2;
  if (a.lead) {
    box(ctx, s, r.x + 1, r.y + 1, r.w, r.h, "rgba(10,6,14,0.5)");
    let x = r.x;
    let y = r.y;
    let w = r.w;
    let h = r.h;
    box(ctx, s, x, y, w, h, C.goldDark);
    if (team !== undefined) {
      // the plate itself is in the team colour; the dark text stays readable on all six
      box(ctx, s, x + 0.5, y + 0.5, w - 1, h - 1, teamHex(team));
      box(ctx, s, x + 0.5, y + 0.5, w - 1, 1, "rgba(255,255,255,0.32)");
      box(ctx, s, x + 0.5, y + h - 1.5, w - 1, 1, teamHexDark(team));
      box(ctx, s, x + 1.5, y + h / 2 - 1, 1.5, 2, teamHexDark(team));
      box(ctx, s, x + w - 3, y + h / 2 - 1, 1.5, 2, teamHexDark(team));
    } else {
      box(ctx, s, x + 0.5, y + 0.5, w - 1, h - 1, C.gold);
      box(ctx, s, x + 0.5, y + 0.5, w - 1, 1, C.glow);
      box(ctx, s, x + 1.5, y + h / 2 - 1, 1.5, 2, C.goldDark);
      box(ctx, s, x + w - 3, y + h / 2 - 1, 1.5, 2, C.goldDark);
    }
    ctx.fillStyle = C.text;
    textX = x + w / 2;
  } else {
    box(ctx, s, r.x, r.y, r.w, r.h, "rgba(22,18,28,0.82)");
    if (team !== undefined) {
      // team pennant on the left edge, thin rim in the team colour
      box(ctx, s, r.x, r.y, r.w, 0.5, teamHexDark(team));
      box(ctx, s, r.x, r.y + r.h - 0.5, r.w, 0.5, teamHex(team));
      box(ctx, s, r.x, r.y, 2, r.h, teamHex(team));
      box(ctx, s, r.x + 2, r.y, 0.5, r.h, teamHexDark(team));
      textX = r.x + 1.5 + (r.w - 1.5) / 2;
    } else {
      box(ctx, s, r.x, r.y + r.h - 0.5, r.w, 0.5, "rgba(240,192,64,0.55)");
    }
    ctx.fillStyle = C.parchmentLight;
  }
  ctx.fillText(a.label, textX * s, (r.y + r.h / 2) * s + 1);
}

function drawLeader(ctx: Ctx, s: number, a: ActorView, p: TagPlacement): void {
  const cx = Math.min(p.box.x + p.box.w - 2, Math.max(p.box.x + 2, a.x));
  const from = p.box.y + p.box.h;
  const to = p.home.y + p.home.h;
  ctx.globalAlpha = a.alpha * 0.7;
  box(ctx, s, cx, from, 0.5, Math.max(0, to - from), a.team !== undefined ? teamHex(a.team) : "rgba(240,230,200,0.8)");
  ctx.globalAlpha = a.alpha;
}

/** Rule 42: the number of green runs and the project label on the glory banner. */
function drawStreakText(ctx: Ctx, s: number, streak: NonNullable<Parameters<DrawOverlays>[2]["streak"]>): void {
  const b = STREAK_BANNER;
  const rise = Math.min(1, streak.age / 0.8);
  if (rise < 0.7) return;
  ctx.save();
  ctx.globalAlpha = Math.min(1, Math.max(0, (STREAK_SECONDS - streak.age) / 1.2));
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `700 ${Math.round(15 * s)}px ${FONT_PIXEL}`;
  ctx.fillStyle = "#1a0a10";
  ctx.fillText(String(streak.count), b.x * s + 1, (b.y + 22) * s + 1);
  ctx.fillStyle = "#ffe9a0";
  ctx.fillText(String(streak.count), b.x * s, (b.y + 22) * s);
  ctx.font = `700 ${Math.round(5.6 * s)}px ${FONT_PIXEL}`;
  const label = fitText(ctx, streak.label, (b.w - 4) * s);
  ctx.fillStyle = "#f6dfb0";
  ctx.fillText(label, b.x * s, (b.y + 38) * s);
  ctx.restore();
}

export const drawOverlays: DrawOverlays = (ctx, actors, hall, scale) => {
  const s = scale;
  ctx.save();
  for (const id of Object.keys(STATIONS) as StationId[]) drawSign(ctx, s, id, hall.stations[id]?.overflow ?? 0);
  if (hall.pause) drawPauseText(ctx, s, hall.pause);
  if (hall.streak) drawStreakText(ctx, s, hall.streak);

  // the anime trial: the guild masters are painted here, at the output resolution, back to front
  if (figureStyle() === "anime") for (const a of [...actors].filter((x) => x.lead).sort((p, q) => p.y - q.y)) drawAnimeLead(ctx, a, s);

  // back to front, left to right; leads first; a tag that would cover another moves up
  // rule 30: a faded tag takes no room; a figure with a bubble always keeps its tag
  const tagOf = (a: ActorView): number => (a.bubble !== null ? 1 : (a.tagAlpha ?? 1));
  const order = [...actors].filter((a) => a.alpha > 0.05).sort((a, b) => a.y - b.y || a.x - b.x);
  const placements = layoutTags(
    order.filter((a) => tagOf(a) > 0.03).map((a) => ({ id: a.id, lead: a.lead, box: tagRect(ctx, s, a), keep: a.lead || a.bubble !== null })),
    TOP_BAND + 2,
  );
  const placed: Rect[] = [...placements.values()].map((p) => p.box);
  const tags = new Map<string, Rect>();
  for (const [id, p] of placements) tags.set(id, p.box);
  // thin lines from raised tags down to their figures
  for (const a of order) {
    const p = placements.get(a.id);
    if (p && p.level > 0) drawLeader(ctx, s, a, p);
  }
  for (const a of order) {
    const r = tags.get(a.id);
    if (!r) continue;
    ctx.globalAlpha = a.alpha * (a.lead ? 1 : tagOf(a));
    drawTag(ctx, s, a, r);
  }
  for (const a of order) {
    const r = tags.get(a.id);
    if (!r || !a.bubble) continue;
    ctx.globalAlpha = a.alpha;
    drawBubble(ctx, s, a, r.y, placed);
  }
  ctx.restore();
};
