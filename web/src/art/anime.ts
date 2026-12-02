/**
 * Trial of an "anime fantasy" look (`?style=anime`): the guild master as a chibi. A big head (about 40 %
 * of the height without the hat), large shining eyes with a highlight, a clear dark outline, hair in
 * strands of three tones, soft cel shading (two tones per surface plus a highlight) and a saturated palette.
 *
 * It is painted on the text layer, at the output resolution (logical coordinates times `scale`, like the
 * HP bars), so the figure is not limited to the pixel grid of the hall. Pure in the ActorView: the same
 * view gives the same picture. Idle, walk, work, think, cheer, meditate, sit and sleep have their own frames.
 */
import type { ActorView, Ctx } from "../view.ts";

const INK = "#1a1030";
const SKIN = "#ffe2cc";
const SKIN_SHADE = "#f4b9a0";
const BLUSH = "rgba(255, 110, 140, 0.55)";
const HAIR = ["#f4f6ff", "#c4cdf4", "#8f9bd8"] as const; // base, mid, shadow
const ROBE = "#6a3fe0";
const ROBE_SHADE = "#4624a8";
const ROBE_LIGHT = "#9c7cff";
const HAT = "#3b2ba8";
const HAT_SHADE = "#281b7a";
const HAT_LIGHT = "#6f5ae8";
const GOLD = "#ffc93c";
const GOLD_SHADE = "#c98a10";
const IRIS_TOP = "#3a1c9c";
const IRIS_BOTTOM = "#8a6aff";
const WOOD = "#8a5a2c";
const WOOD_SHADE = "#5a3416";

type Path = (c: Ctx) => void;

/**
 * Cel shading: the shape in its shade tone, the lit tone on top of it moved up and to the left (so a crescent of shade
 * stays at the lower right), then the dark outline. Without a shade the shape is one tone.
 */
function cel(c: Ctx, path: Path, fill: string, shade?: string, _light?: string, line = 0.8): void {
  c.beginPath();
  path(c);
  c.fillStyle = shade ?? fill;
  c.fill();
  if (shade) {
    c.save();
    c.beginPath();
    path(c);
    c.clip();
    c.translate(-0.9, -0.9);
    c.beginPath();
    path(c);
    c.fillStyle = fill;
    c.fill();
    c.restore();
  }
  c.beginPath();
  path(c);
  c.lineWidth = line;
  c.strokeStyle = INK;
  c.lineJoin = "round";
  c.stroke();
}

const ellipse = (x: number, y: number, rx: number, ry: number, rot = 0): Path => (c) => c.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);

/** A strand of hair: a pointed lock from a root to a tip with a bend, as a closed path. */
const lock = (x0: number, y0: number, x1: number, y1: number, bend: number, w: number): Path => (c) => {
  const mx = (x0 + x1) / 2 + bend;
  const my = (y0 + y1) / 2;
  c.moveTo(x0 - w, y0);
  c.quadraticCurveTo(mx - w, my, x1, y1);
  c.quadraticCurveTo(mx + w, my, x0 + w, y0);
  c.closePath();
};

export function drawAnimeLead(ctx: Ctx, a: ActorView, scale: number): void {
  const alpha = Math.max(0, Math.min(1, a.alpha));
  if (alpha === 0) return;
  const pose = a.pose;
  const ph = Number.isFinite(a.phase) ? a.phase - Math.floor(a.phase) : 0;
  const cyc = ph * Math.PI * 2;
  const walking = pose === "walk" || pose === "carry";
  const asleep = pose === "sleep";
  const meditating = pose === "meditate";
  const cheering = pose === "cheer";
  const sitting = pose === "sit";
  const step = walking ? Math.sin(cyc * 2) : 0;
  const hop = walking ? Math.abs(Math.sin(cyc * 2)) * 1.1 : cheering ? Math.abs(Math.sin(cyc * 2)) * 3.2 : meditating ? 2.4 + Math.sin(cyc) * 0.6 : 0;
  const breathe = Math.sin(cyc) * 0.35;
  const sway = Math.sin(cyc + 1.2) * 0.7 + step * 0.5;
  const blink = asleep || meditating || ((ph * 2.3) % 1) > 0.93;
  const sink = sitting ? 5 : asleep ? 4 : 0;
  const lift = hop;

  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(Math.round(a.x * scale), Math.round(a.y * scale));
  ctx.scale(scale * a.facing, scale);

  // ground shadow (a soft ellipse)
  ctx.fillStyle = "rgba(10, 4, 24, 0.32)";
  ctx.beginPath();
  ctx.ellipse(0, 0.4, 8.5 - lift * 0.6, 2.2, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.translate(0, -lift + sink);
  const top = -breathe; // the upper body breathes

  // back hair: long locks behind the shoulders
  cel(ctx, lock(-6.5, -27 + top, -9.5 + sway, -10 + top, -1, 2.8), HAIR[1], undefined, undefined, 0.7);
  cel(ctx, lock(6.5, -27 + top, 9.8 + sway, -11 + top, 1, 2.8), HAIR[2], undefined, undefined, 0.7);

  // staff, held at the far side: a wooden pole with a glowing orb; raised and brighter while working
  const working = pose === "work";
  const staffTilt = walking ? step * 0.12 : working ? -0.12 : 0.04;
  ctx.save();
  ctx.translate(9.5, -18 + top);
  ctx.rotate(staffTilt);
  cel(ctx, (c) => c.rect(-0.7, -16, 1.4, 20), WOOD, WOOD_SHADE);
  const pulse = 0.75 + 0.25 * Math.sin(cyc * (working ? 4 : 2));
  ctx.beginPath();
  ctx.arc(0, -17.5, 4.2 * pulse, 0, Math.PI * 2);
  const g = ctx.createRadialGradient(0, -17.5, 0.5, 0, -17.5, 4.2);
  g.addColorStop(0, "rgba(255, 255, 255, 0.95)");
  g.addColorStop(0.45, "rgba(180, 235, 255, 0.55)");
  g.addColorStop(1, "rgba(120, 180, 255, 0)");
  ctx.fillStyle = g;
  ctx.globalCompositeOperation = "lighter";
  ctx.fill();
  ctx.globalCompositeOperation = "source-over";
  cel(ctx, ellipse(0, -17.5, 1.7, 1.7), "#bff0ff", "#6ab8f0", undefined, 0.6);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(-0.8, -18.6, 0.8, 0.8);
  ctx.restore();

  // boots
  if (!sitting && !asleep) {
    cel(ctx, ellipse(-2.6 + step * 1.6, -1.2 - Math.max(0, step) * 1.1, 2.4, 1.5), "#3a2878", "#241852");
    cel(ctx, ellipse(2.6 - step * 1.6, -1.2 - Math.max(0, -step) * 1.1, 2.4, 1.5), "#3a2878", "#241852");
  }

  // robe: a bell from the shoulders to the hem, a lighter left side, a darker lower right, gold hem and belt
  const robe: Path = (c) => {
    c.moveTo(-5.4, -21 + top);
    c.quadraticCurveTo(-7.8 + sway * 0.3, -11, -8.4 + sway * 0.4, -2.6);
    c.quadraticCurveTo(0, -0.6, 8.4 + sway * 0.4, -2.6);
    c.quadraticCurveTo(7.8 + sway * 0.3, -11, 5.4, -21 + top);
    c.quadraticCurveTo(0, -23.2 + top, -5.4, -21 + top);
    c.closePath();
  };
  cel(ctx, robe, ROBE, ROBE_SHADE);
  ctx.save();
  ctx.beginPath();
  robe(ctx);
  ctx.clip();
  ctx.fillStyle = ROBE_LIGHT;
  ctx.globalAlpha *= 0.55;
  ctx.fillRect(-6.4, -21 + top, 1.7, 17); // a light fold on the left
  ctx.globalAlpha /= 0.55;
  ctx.fillStyle = ROBE_SHADE;
  ctx.fillRect(2.6, -17, 1.3, 15); // a dark fold on the right
  ctx.fillStyle = GOLD;
  ctx.fillRect(-9, -4.4, 18, 1.5); // the gold hem
  ctx.fillStyle = GOLD_SHADE;
  ctx.fillRect(-9, -3.2, 18, 0.5);
  ctx.restore();
  cel(ctx, (c) => c.rect(-5.4, -14.6 + top, 10.8, 1.6), GOLD, GOLD_SHADE, undefined, 0.6); // belt
  cel(ctx, ellipse(0, -13.8 + top, 1.3, 1.3), "#ff6a9a", "#c8346a", undefined, 0.5); // a gem
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(-0.6, -14.5 + top, 0.7, 0.7);

  // arms: wide sleeves; the near hand holds the staff (cheering: both up; thinking: a hand at the chin)
  const armUp = cheering;
  const sleeve = (x: number, y: number, rot: number): void => cel(ctx, ellipse(x, y, 2.4, 3.4, rot), ROBE, ROBE_SHADE, undefined, 0.7);
  if (armUp) {
    sleeve(-6.4, -22 + top, -0.5);
    sleeve(6.4, -22 + top, 0.5);
    cel(ctx, ellipse(-8.2, -26.4 + top, 1.5, 1.5), SKIN, SKIN_SHADE, undefined, 0.6);
    cel(ctx, ellipse(8.2, -26.4 + top, 1.5, 1.5), SKIN, SKIN_SHADE, undefined, 0.6);
  } else if (pose === "think") {
    sleeve(-6.2, -17.5 + top, 0.1);
    sleeve(5.4, -20 + top, 0.9);
    cel(ctx, ellipse(2.4, -23.4 + top, 1.5, 1.5), SKIN, SKIN_SHADE, undefined, 0.6);
  } else if (meditating) {
    sleeve(-5.2, -17 + top, 0.3);
    sleeve(5.2, -17 + top, -0.3);
    cel(ctx, ellipse(0, -17.5 + top, 1.7, 1.5), SKIN, SKIN_SHADE, undefined, 0.6);
  } else {
    sleeve(-6, -17 + top, 0.2);
    sleeve(6.2, -18.5 + top, -0.2);
    cel(ctx, ellipse(9.2, -17.5 + top, 1.5, 1.5), SKIN, SKIN_SHADE, undefined, 0.6); // the hand on the staff
  }

  // head: big (about 40 % of the height), a soft cel shade at the lower right
  const hx = 0;
  const hy = -27.2 + top + (asleep ? 1.4 : 0);
  const tilt = asleep ? 0.18 : pose === "think" ? -0.08 : 0;
  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate(tilt);
  const face: Path = (c) => {
    c.moveTo(-8.6, -1.2);
    c.bezierCurveTo(-8.8, -7.6, 8.8, -7.6, 8.6, -1.2);
    c.bezierCurveTo(8.6, 5, 4.4, 8.4, 0, 8.4);
    c.bezierCurveTo(-4.4, 8.4, -8.6, 5, -8.6, -1.2);
    c.closePath();
  };
  cel(ctx, face, SKIN, SKIN_SHADE);
  // blush
  ctx.fillStyle = BLUSH;
  ctx.beginPath();
  ctx.ellipse(-5.2, 3.6, 1.8, 1.0, 0, 0, Math.PI * 2);
  ctx.ellipse(5.2, 3.6, 1.8, 1.0, 0, 0, Math.PI * 2);
  ctx.fill();
  // eyes: large, shining, with a clear upper lash line
  for (const sx of [-1, 1]) {
    const ex = sx * 3.9;
    const ey = 1.4;
    if (blink) {
      ctx.beginPath();
      ctx.moveTo(ex - 2.3, ey);
      ctx.quadraticCurveTo(ex, ey + 1.4, ex + 2.3, ey);
      ctx.lineWidth = 0.8;
      ctx.strokeStyle = INK;
      ctx.lineCap = "round";
      ctx.stroke();
      continue;
    }
    // white
    cel(ctx, ellipse(ex, ey, 2.5, 3.1), "#ffffff", undefined, undefined, 0.5);
    // iris: a vertical gradient, dark at the top, light at the bottom
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(ex, ey, 2.5, 3.1, 0, 0, Math.PI * 2);
    ctx.clip();
    const ig = ctx.createLinearGradient(0, ey - 3, 0, ey + 3.2);
    ig.addColorStop(0, IRIS_TOP);
    ig.addColorStop(0.55, "#6a4ae8");
    ig.addColorStop(1, IRIS_BOTTOM);
    ctx.fillStyle = ig;
    ctx.beginPath();
    ctx.ellipse(ex + 0.1, ey + 0.2, 2.1, 2.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#140a30";
    ctx.beginPath();
    ctx.ellipse(ex + 0.1, ey + 0.1, 1.0, 1.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // the light points
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.ellipse(ex - 0.8, ey - 1.1, 0.9, 1.0, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(ex + 0.9, ey + 1.5, 0.45, 0, Math.PI * 2);
    ctx.fill();
    // upper lash, thick and dark, with a small flick at the outer corner
    ctx.beginPath();
    ctx.moveTo(ex - sx * 2.7, ey + 0.3);
    ctx.quadraticCurveTo(ex, ey - 4.2, ex + sx * 2.9, ey - 0.4);
    ctx.lineWidth = 0.95;
    ctx.strokeStyle = INK;
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(ex + sx * 2.9, ey - 0.4);
    ctx.lineTo(ex + sx * 3.5, ey - 1.1);
    ctx.stroke();
  }
  // a tiny nose and mouth (an open little smile while cheering)
  ctx.fillStyle = "#d8907a";
  ctx.fillRect(-0.3, 4.2, 0.7, 0.5);
  if (cheering) {
    cel(ctx, (c) => {
      c.moveTo(-1.5, 5.4);
      c.quadraticCurveTo(0, 8, 1.5, 5.4);
      c.closePath();
    }, "#a02848", undefined, undefined, 0.5);
  } else {
    ctx.beginPath();
    ctx.moveTo(-1.1, 5.4);
    ctx.quadraticCurveTo(0, 6.3, 1.1, 5.4);
    ctx.lineWidth = 0.5;
    ctx.strokeStyle = "#8a3a4a";
    ctx.stroke();
  }
  // bangs: strands of three tones over the forehead, with the "angel ring" highlight across the crown
  cel(ctx, lock(-6.5, -3.6, -8.2, 3.2, -0.6, 2.2), HAIR[2], undefined, undefined, 0.6);
  cel(ctx, lock(6.5, -3.6, 8.2, 3.4, 0.6, 2.2), HAIR[2], undefined, undefined, 0.6);
  const cap: Path = (c) => {
    c.moveTo(-9.4, -0.4);
    c.bezierCurveTo(-10.4, -11, 10.4, -11, 9.4, -0.4);
    c.lineTo(8.4, -2.4);
    c.quadraticCurveTo(5.6, -3.4, 3.8, -1.2);
    c.quadraticCurveTo(2.2, -3.8, 0, -2.4);
    c.quadraticCurveTo(-2.2, -3.8, -3.8, -1.2);
    c.quadraticCurveTo(-5.6, -3.4, -8.4, -2.4);
    c.closePath();
  };
  cel(ctx, cap, HAIR[0], HAIR[1]);
  cel(ctx, lock(-3, -3.6, -4.4, 1.4, -0.4, 1.5), HAIR[0], undefined, undefined, 0.5);
  cel(ctx, lock(3.2, -3.6, 4.5, 1.8, 0.4, 1.5), HAIR[1], undefined, undefined, 0.5);
  cel(ctx, lock(0, -3.2, 0.3, 1.8, 0.2, 1.4), HAIR[0], undefined, undefined, 0.5);
  ctx.fillStyle = "rgba(255, 255, 255, 0.85)"; // the ring of light on the hair
  ctx.beginPath();
  ctx.ellipse(-1.6, -6.6, 4.4, 0.9, -0.12, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(120, 130, 220, 0.5)";
  ctx.beginPath();
  ctx.ellipse(4.2, -4.6, 2.4, 0.7, 0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // the hat: a deep indigo cone with a bent tip, a gold band and a star
  ctx.save();
  ctx.translate(hx, hy - 6.6);
  ctx.rotate(tilt * 0.8 + (walking ? step * 0.03 : 0));
  const hat: Path = (c) => {
    c.moveTo(-9.6, 2);
    c.quadraticCurveTo(-5.6, -4, -2.6, -9.6);
    c.quadraticCurveTo(0.6, -15.6 + Math.sin(cyc) * 0.4, 6.6, -14.4);
    c.quadraticCurveTo(3, -10.6, 3.8, -6);
    c.quadraticCurveTo(6.4, -1.4, 9.6, 2);
    c.quadraticCurveTo(0, 4.6, -9.6, 2);
    c.closePath();
  };
  cel(ctx, hat, HAT, HAT_SHADE);
  ctx.save();
  ctx.beginPath();
  hat(ctx);
  ctx.clip();
  ctx.fillStyle = HAT_LIGHT;
  ctx.globalAlpha *= 0.7;
  ctx.beginPath();
  ctx.moveTo(-8, 1);
  ctx.quadraticCurveTo(-4.4, -4, -1.6, -9);
  ctx.lineTo(-0.2, -8);
  ctx.quadraticCurveTo(-3, -3.4, -5.6, 1.4);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  cel(ctx, (c) => { c.moveTo(-9.2, 0.4); c.quadraticCurveTo(0, 3.2, 9.2, 0.4); c.lineTo(9.2, 1.9); c.quadraticCurveTo(0, 4.7, -9.2, 1.9); c.closePath(); }, GOLD, GOLD_SHADE, undefined, 0.6);
  // a four-pointed star
  ctx.fillStyle = "#fff4b8";
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.4;
  ctx.beginPath();
  ctx.moveTo(0, -6.4);
  ctx.lineTo(0.7, -4.4);
  ctx.lineTo(2.5, -3.6);
  ctx.lineTo(0.7, -2.8);
  ctx.lineTo(0, -0.8);
  ctx.lineTo(-0.7, -2.8);
  ctx.lineTo(-2.5, -3.6);
  ctx.lineTo(-0.7, -4.4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // a few sparkles around a working or cheering master
  if (working || cheering) {
    ctx.fillStyle = "#fff4b8";
    for (let i = 0; i < 4; i++) {
      const p = (ph * 1.5 + i * 0.25) % 1;
      const sx = Math.sin(i * 2.3 + 1) * 11;
      const sy = -46 + p * 30 - lift;
      const r = 0.9 * (1 - p);
      ctx.beginPath();
      ctx.moveTo(sx, sy - r * 2);
      ctx.lineTo(sx + r * 0.6, sy - r * 0.6);
      ctx.lineTo(sx + r * 2, sy);
      ctx.lineTo(sx + r * 0.6, sy + r * 0.6);
      ctx.lineTo(sx, sy + r * 2);
      ctx.lineTo(sx - r * 0.6, sy + r * 0.6);
      ctx.lineTo(sx - r * 2, sy);
      ctx.lineTo(sx - r * 0.6, sy - r * 0.6);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}
