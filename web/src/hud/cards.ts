/**
 * The large result card on the text layer (rules 20 and 21): the moment a
 * viewer clips. `merged` is golden and festive, `failed` dark red with a
 * cracked seal, `recap` calm like a notice on a board.
 *
 * It hangs top centre, below the title line, and may cover figures but never
 * the title plate, the ticker or the counters: the compositor draws the HUD
 * after it. Pure in (card, t). Every word on it comes from CardView.
 */
import { C } from "../art/palette.ts";
import { TOP_BAND, W } from "../layout.ts";
import type { CardView, Ctx, DrawCard } from "../view.ts";
import { X } from "../hall/colors.ts";
import { teamHex, teamHexDark } from "../team.ts";
import { FONT_PIXEL, FONT_SERIF } from "./fonts.ts";
import { box, dot, fitText } from "./hud.ts";

export const CARD = { w: 300, h: 108, y: 42 } as const;
const IN_SECONDS = 0.4;
const OUT_SECONDS = 0.6;

const fpx = (px720: number, s: number): number => Math.round((px720 * s) / 2);

function noise(n: number): number {
  const v = Math.sin(n * 78.233 + 12.9898) * 43758.5453;
  return v - Math.floor(v);
}

/** Overshoots a little past 1 and settles: the card drops and bounces once. */
function backOut(u: number): number {
  const c = 1.9;
  const v = u - 1;
  return 1 + (c + 1) * v * v * v + c * v * v;
}

interface Tone {
  paper: string;
  paperLight: string;
  paperEdge: string;
  frame: string;
  frameLight: string;
  frameDark: string;
  ribbon: string;
  ribbonLight: string;
  ribbonDark: string;
  ribbonText: string;
  title: string;
  soft: string;
}

const TONES: Record<CardView["kind"], Tone> = {
  // rule 32: a calm night paper with a deep violet ribbon
  chronicle: {
    paper: C.parchment,
    paperLight: C.parchmentLight,
    paperEdge: C.parchmentEdge,
    frame: X.cardGold,
    frameLight: X.cardGoldLight,
    frameDark: X.cardGoldDark,
    ribbon: C.purple,
    ribbonLight: X.sealDemoLight,
    ribbonDark: C.ink,
    ribbonText: X.cardGoldLight,
    title: C.text,
    soft: C.textSoft,
  },
  merged: {
    paper: C.parchmentLight,
    paperLight: X.white,
    paperEdge: C.parchmentEdge,
    frame: X.cardGold,
    frameLight: X.cardGoldLight,
    frameDark: X.cardGoldDark,
    ribbon: C.red,
    ribbonLight: X.carpetLight,
    ribbonDark: C.redDark,
    ribbonText: X.cardGoldLight,
    title: C.text,
    soft: C.textSoft,
  },
  failed: {
    paper: X.cardFailPaper,
    paperLight: C.parchment,
    paperEdge: X.cardFailEdge,
    frame: X.cardRed,
    frameLight: X.cardRedLight,
    frameDark: X.cardRedDark,
    ribbon: C.woodDeep,
    ribbonLight: C.woodDark,
    ribbonDark: C.ink,
    ribbonText: X.cardFailPaper,
    title: X.cardRedDark,
    soft: C.textSoft,
  },
  // rule 33: the demon's loot, a green ribbon on gold paper
  loot: {
    paper: C.parchmentLight,
    paperLight: X.white,
    paperEdge: C.parchmentEdge,
    frame: X.cardGold,
    frameLight: X.cardGoldLight,
    frameDark: X.cardGoldDark,
    ribbon: C.green,
    ribbonLight: X.good,
    ribbonDark: C.greenDark,
    ribbonText: X.cardGoldLight,
    title: C.text,
    soft: C.textSoft,
  },
  recap: {
    paper: C.parchment,
    paperLight: C.parchmentLight,
    paperEdge: C.parchmentEdge,
    frame: C.parchmentDark,
    frameLight: C.parchmentEdge,
    frameDark: C.textFaint,
    ribbon: C.blue,
    ribbonLight: X.sealDemoLight,
    ribbonDark: C.blueDark,
    ribbonText: X.white,
    title: C.text,
    soft: C.textSoft,
  },
};

function sheet(ctx: Ctx, s: number, x: number, y: number, w: number, h: number, tone: Tone, seed: number): void {
  // shadow, frame, paper
  box(ctx, s, x + 3, y + 4, w, h, "rgba(10,6,14,0.5)");
  box(ctx, s, x, y, w, h, tone.frameDark);
  box(ctx, s, x + 1, y + 1, w - 2, h - 2, tone.frame);
  box(ctx, s, x + 1, y + 1, w - 2, 1, tone.frameLight);
  box(ctx, s, x + 1, y + 1, 1, h - 2, tone.frameLight);
  box(ctx, s, x + 3, y + 3, w - 6, h - 6, tone.frameDark);
  box(ctx, s, x + 4, y + 4, w - 8, h - 8, tone.paper);
  box(ctx, s, x + 4, y + 4, w - 8, 1, tone.paperLight);
  // fibres in the paper
  for (let i = 0; i < 70; i++) {
    const fx = x + 8 + Math.floor(noise(seed * 7 + i * 3) * (w - 20));
    const fy = y + 7 + Math.floor(noise(seed * 11 + i * 5) * (h - 14));
    box(ctx, s, fx, fy, 1 + Math.floor(noise(i + seed) * 3), 0.5, i % 3 ? tone.paperEdge : tone.paperLight);
  }
  // a fine inked line inside the frame, with corner knots
  const ix = x + 8;
  const iy = y + 8;
  const iw = w - 16;
  const ih = h - 16;
  box(ctx, s, ix, iy, iw, 0.5, tone.paperEdge);
  box(ctx, s, ix, iy + ih - 0.5, iw, 0.5, tone.paperEdge);
  box(ctx, s, ix, iy, 0.5, ih, tone.paperEdge);
  box(ctx, s, ix + iw - 0.5, iy, 0.5, ih, tone.paperEdge);
  for (const [cx, cy] of [
    [ix, iy],
    [ix + iw - 3, iy],
    [ix, iy + ih - 3],
    [ix + iw - 3, iy + ih - 3],
  ] as const) {
    box(ctx, s, cx, cy, 3, 3, tone.frameDark);
    box(ctx, s, cx + 1, cy + 1, 1, 1, tone.frameLight);
  }
}

/** A ribbon across the card, wider than the sheet, with folded swallow tails. */
function ribbon(ctx: Ctx, s: number, x: number, y: number, w: number, h: number, tone: Tone): void {
  const over = 9;
  // tails behind the band, each with a swallow notch at its end
  for (const side of [-1, 1] as const) {
    for (let r = 0; r < h; r++) {
      const d = Math.max(0, 5 - Math.abs(r - (h - 1) / 2));
      const tx = side < 0 ? x - 4 - over + d : x + w + 4;
      box(ctx, s, tx, y + 4 + r, over - d, 1, r === 0 ? tone.ribbon : tone.ribbonDark);
    }
    // the fold between band and tail
    const fx = side < 0 ? x - 4 : x + w;
    box(ctx, s, fx, y + h, 4, 3, tone.ribbonDark);
    box(ctx, s, side < 0 ? fx : fx + 3, y + h + 2, 1, 1, C.ink);
  }
  box(ctx, s, x - 4, y, w + 8, h, tone.ribbon);
  box(ctx, s, x - 4, y, w + 8, 1, tone.ribbonLight);
  box(ctx, s, x - 4, y + h - 1, w + 8, 1, tone.ribbonDark);
  // stitched gold lines
  for (let k = x - 2; k < x + w + 4; k += 4) {
    box(ctx, s, k, y + 2.5, 2, 0.5, tone.ribbonText);
    box(ctx, s, k, y + h - 3, 2, 0.5, tone.ribbonText);
  }
}

function star(ctx: Ctx, s: number, cx: number, cy: number, r: number, color: string): void {
  box(ctx, s, cx - r, cy - 0.5, r * 2 + 1, 1, color);
  box(ctx, s, cx - 0.5, cy - r, 1, r * 2 + 1, color);
  if (r >= 2) box(ctx, s, cx - 1, cy - 1, 2.5, 2.5, color);
}

/** Wax seal with two ribbon tails; `cracked` splits it and drops a shard. */
function seal(ctx: Ctx, s: number, cx: number, cy: number, base: string, light: string, dark: string, tail: string, tailDark: string, cracked: boolean, t: number): void {
  // two tails with forked ends
  const tailOf = (tx: number, len: number, color: string, edge: string): void => {
    box(ctx, s, tx, cy + 6, 7, len - 4, color);
    box(ctx, s, tx, cy + 6, 1, len - 4, edge);
    for (let i = 0; i < 4; i++) {
      const pw = 3.5 - i * 0.8;
      box(ctx, s, tx, cy + 6 + len - 4 + i, pw, 1, color);
      box(ctx, s, tx + 7 - pw, cy + 6 + len - 4 + i, pw, 1, color);
    }
  };
  tailOf(cx - 9, 20, tailDark, tailDark);
  tailOf(cx + 2, 23, tail, tailDark);
  dot(ctx, s, cx + 1, cy + 2, 14, "rgba(10,6,14,0.45)");
  dot(ctx, s, cx, cy, 14, dark);
  dot(ctx, s, cx, cy, 13, base);
  // wavy rim: blobs of wax
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    dot(ctx, s, cx + Math.round(Math.cos(a) * 12), cy + Math.round(Math.sin(a) * 12), 3, base);
  }
  dot(ctx, s, cx, cy, 10, light);
  dot(ctx, s, cx, cy, 9, base);
  box(ctx, s, cx - 8, cy - 9, 5, 1, light);
  box(ctx, s, cx - 10, cy - 7, 1, 4, light);
  if (!cracked) {
    // an embossed star that catches the light
    star(ctx, s, cx, cy, 5, dark);
    star(ctx, s, cx, cy, 4, light);
    box(ctx, s, cx - 1, cy - 1, 2.5, 2.5, Math.floor(t * 2) % 2 === 0 ? X.white : light);
  } else {
    // a jagged crack from top to bottom, the halves pushed apart
    const zig = [-1, 1, -2, 0, 2, -1, 1, 3, 0, -2, 1, -1, 2, 0];
    for (let i = 0; i < zig.length; i++) {
      const y = cy - 14 + i * 2;
      box(ctx, s, cx + (zig[i] as number) - 1, y, 2.5, 2, C.ink);
      box(ctx, s, cx + (zig[i] as number) + 1.5, y, 0.5, 2, light);
    }
    // an X where the emblem was
    for (let i = -3; i <= 3; i++) {
      box(ctx, s, cx - 5 + i, cy + i, 1.5, 1.5, dark);
      box(ctx, s, cx - 5 + i, cy - i, 1.5, 1.5, dark);
    }
    // the shard that broke off
    box(ctx, s, cx + 13, cy + 15, 5, 3, base);
    box(ctx, s, cx + 14, cy + 14, 3, 1, light);
    box(ctx, s, cx + 12, cy + 18, 2, 1, dark);
  }
}

function wrap(ctx: Ctx, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter((w) => w.length > 0);
  const lines: string[] = [];
  let line = "";
  for (let i = 0; i < words.length; i++) {
    const word = words[i] as string;
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= maxWidth || line === "") {
      line = next;
      continue;
    }
    if (lines.length === maxLines - 1) {
      // last line: everything that is left, cut with an ellipsis
      line = fitText(ctx, [line, ...words.slice(i)].join(" "), maxWidth);
      lines.push(line);
      return lines;
    }
    lines.push(line);
    line = word;
  }
  if (line) lines.push(fitText(ctx, line, maxWidth));
  return lines;
}

function statColor(kind: CardView["kind"], value: string): string {
  if (kind === "loot") return X.cardGoldDark;
  if (kind !== "merged") return C.text;
  if (value.startsWith("+")) return X.good;
  if (value.startsWith("-") || value.startsWith("−")) return X.bad;
  return C.text;
}

/** Small plates with a big value and a small label, centred as a row. */
function plaques(ctx: Ctx, s: number, cx: number, y: number, card: CardView, tone: Tone): void {
  const stats = card.stats.slice(0, 4);
  if (stats.length === 0) return;
  const pw = stats.length >= 4 ? 58 : 66;
  const gap = 6;
  const total = stats.length * pw + (stats.length - 1) * gap;
  let x = cx - total / 2;
  const h = 26;
  stats.forEach((st) => {
    box(ctx, s, x + 1, y + 1.5, pw, h, "rgba(10,6,14,0.28)");
    box(ctx, s, x, y, pw, h, tone.frameDark);
    box(ctx, s, x + 1, y + 1, pw - 2, h - 2, tone.paperLight);
    box(ctx, s, x + 1, y + h - 2, pw - 2, 1, tone.paperEdge);
    box(ctx, s, x + 2, y + 2, 1, 1, tone.frame);
    box(ctx, s, x + pw - 3, y + 2, 1, 1, tone.frame);
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.font = `700 ${fpx(24, s)}px ${FONT_PIXEL}`;
    ctx.fillStyle = statColor(card.kind, st.value);
    ctx.fillText(fitText(ctx, st.value, (pw - 6) * s), (x + pw / 2) * s, (y + 13.5) * s);
    ctx.font = `400 ${fpx(13, s)}px ${FONT_PIXEL}`;
    ctx.fillStyle = tone.soft;
    ctx.fillText(fitText(ctx, st.label, (pw - 6) * s), (x + pw / 2) * s, (y + 22) * s);
    x += pw + gap;
  });
}

export const drawCard: DrawCard = (ctx, card, t, scale) => {
  const s = scale;
  const age = Math.max(0, card.age);
  const left = card.seconds - age;
  if (left <= 0) return;
  const tone = TONES[card.kind];
  const w = CARD.w;
  // a card without numbers or without a title needs less paper
  const hasText = Boolean(card.title) || (card.lines?.length ?? 0) > 0;
  const h = card.stats.length === 0 ? CARD.h - 22 : hasText ? CARD.h : CARD.h - 24;
  const x = (W - w) / 2;

  // in: drops from above and settles; out: rises and fades
  let y: number = CARD.y;
  let alpha = 1;
  if (age < IN_SECONDS) {
    const u = backOut(age / IN_SECONDS);
    y = -h - 8 + (CARD.y + h + 8) * u;
    alpha = Math.min(1, age / (IN_SECONDS * 0.5));
  } else if (left < OUT_SECONDS) {
    const u = 1 - left / OUT_SECONDS;
    y = CARD.y - u * u * 26;
    alpha = 1 - u;
  }
  // a failed trial rattles when it lands
  let dx = 0;
  if (card.kind === "failed" && age >= IN_SECONDS && age < IN_SECONDS + 0.5) {
    const k = 1 - (age - IN_SECONDS) / 0.5;
    dx = Math.round(Math.sin(age * 60) * 2 * k);
  }
  y = Math.round(y);

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  const ox = x + dx;

  if (card.kind === "recap" || card.kind === "chronicle") {
    // a notice: no cords, two brass pins
  } else {
    // cords from the beam
    for (const cx of [ox + 34, ox + w - 35]) {
      box(ctx, s, cx, TOP_BAND - 6, 1.5, Math.max(0, y - TOP_BAND + 8), C.goldDark);
      box(ctx, s, cx, TOP_BAND - 6, 0.5, Math.max(0, y - TOP_BAND + 8), C.gold);
    }
  }

  sheet(ctx, s, ox, y, w, h, tone, card.kind === "merged" ? 3 : card.kind === "failed" ? 5 : card.kind === "loot" ? 9 : 7);

  if (card.kind === "recap" || card.kind === "chronicle") {
    for (const px of [ox + 14, ox + w - 15]) {
      dot(ctx, s, px + 0.5, y + 6.5, 3, "rgba(10,6,14,0.4)");
      dot(ctx, s, px, y + 6, 3, C.goldDark);
      dot(ctx, s, px, y + 6, 2, C.gold);
      box(ctx, s, px - 1, y + 5, 1, 1, X.white);
    }
  }

  // heading on a ribbon
  const rw = card.kind === "recap" ? 150 : card.kind === "chronicle" ? 190 : 176;
  const rx = ox + (w - rw) / 2;
  const ry = y + 11;
  ribbon(ctx, s, rx, ry, rw, 17, tone);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.font = `700 ${fpx(22, s)}px ${FONT_PIXEL}`;
  ctx.fillStyle = "rgba(10,6,14,0.45)";
  ctx.fillText(fitText(ctx, card.heading, (rw - 8) * s), (ox + w / 2) * s, (ry + 12.5) * s + 1);
  ctx.fillStyle = tone.ribbonText;
  const heading = fitText(ctx, card.heading, (rw - 8) * s);
  ctx.fillText(heading, (ox + w / 2) * s, (ry + 12.5) * s);

  // shared hall (rule 26): the project's colour as a stripe and an underline
  if (card.team !== undefined) {
    box(ctx, s, ox - 1, y, 5, h, teamHexDark(card.team));
    box(ctx, s, ox, y + 1, 3, h - 2, teamHex(card.team));
    const uw = Math.ceil(ctx.measureText(heading).width / s);
    box(ctx, s, ox + w / 2 - uw / 2, ry + 14, uw, 1, teamHex(card.team));
  }

  // title: the pull request, in the serif face, up to two lines
  const hasStats = card.stats.length > 0;
  let cursor = ry + 17 + 6;
  if (card.lines && card.lines.length > 0) {
    // rule 32: fixed-label lines, one per row
    ctx.font = `700 ${fpx(24, s)}px ${FONT_SERIF}`;
    ctx.fillStyle = tone.title;
    let ty = cursor + 9;
    for (const line of card.lines.slice(0, 2)) {
      ctx.fillText(fitText(ctx, line, (w - 40) * s), (ox + w / 2) * s, ty * s);
      ty += 12;
    }
    cursor = ty;
  } else if (card.title) {
    ctx.font = `700 ${fpx(27, s)}px ${FONT_SERIF}`;
    ctx.fillStyle = tone.title;
    const maxLines = hasStats ? 2 : 3;
    const lines = wrap(ctx, card.title, (w - (card.kind === "recap" ? 40 : 84)) * s, maxLines);
    const lineH = 13.5;
    const room = (hasStats ? y + h - 38 : y + h - 10) - cursor;
    let ty = cursor + Math.max(0, (room - lines.length * lineH) / 2) + 10.5;
    for (const line of lines) {
      ctx.fillText(line, (ox + w / 2) * s, ty * s);
      ty += lineH;
    }
    cursor = ty;
  }

  // numbers
  if (hasStats) {
    const py = y + h - 37;
    if (hasText) {
      box(ctx, s, ox + w / 2 - 70, py - 4.5, 140, 0.5, tone.paperEdge);
      box(ctx, s, ox + w / 2 - 2, py - 6, 4, 3.5, tone.frameDark);
    }
    plaques(ctx, s, ox + w / 2, hasText ? py : y + 44, card, tone);
  }

  // the seal on the lower right corner; a recap has none
  if (card.kind === "merged" || card.kind === "loot") {
    seal(ctx, s, ox + w - 22, y + h - 20, X.cardGold, X.cardGoldLight, X.cardGoldDark, C.red, C.redDark, false, t);
    seal(ctx, s, ox + 22, y + h - 20, C.red, X.sealLiveLight, C.redDark, X.cardGold, X.cardGoldDark, false, t + 0.5);
    // sparkles around the card
    for (let k = 0; k < 9; k++) {
      const life = (t * (0.55 + noise(k * 3.1) * 0.5) + noise(k * 7.7)) % 1;
      const cyc = Math.floor(t * (0.55 + noise(k * 3.1) * 0.5) + noise(k * 7.7));
      const edge = noise(k * 5.3 + cyc * 2.9);
      const along = noise(k * 9.1 + cyc * 4.3);
      let sx: number;
      let sy: number;
      if (edge < 0.3) {
        sx = ox - 8 + along * 14;
        sy = y + along * h * (0.2 + noise(k + cyc) * 0.8);
      } else if (edge < 0.6) {
        sx = ox + w - 6 + along * 14;
        sy = y + along * h * (0.2 + noise(k + cyc) * 0.8);
      } else {
        sx = ox + along * w;
        sy = y + h - 4 + noise(k + cyc * 1.7) * 10;
      }
      const size = life < 0.25 ? 1 : life < 0.6 ? 3 : life < 0.8 ? 2 : 1;
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha)) * Math.sin(life * Math.PI);
      star(ctx, s, Math.round(sx), Math.round(sy), size, k % 3 === 0 ? X.white : X.cardGoldLight);
    }
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  } else if (card.kind === "failed") {
    seal(ctx, s, ox + w - 22, y + h - 18, X.cardRed, X.cardRedLight, X.cardRedDark, C.woodDark, C.woodDeep, true, t);
    // a tear in the upper left corner
    for (let i = 0; i < 7; i++) {
      box(ctx, s, ox + 16 + i * 2, y + 4 + i * 1.5 + (i % 2), 1.5, 2, tone.paperEdge);
      box(ctx, s, ox + 16 + i * 2, y + 5 + i * 1.5 + (i % 2), 0.5, 1, C.ink);
    }
  } else {
    // a quill resting in the corner
    const qx = ox + w - 23;
    const qy = y + h - 9;
    for (let i = 0; i < 12; i++) box(ctx, s, qx + i, qy - i * 0.7, 1.5, 1, i < 3 ? C.ink : X.white);
    for (let i = 4; i < 12; i++) box(ctx, s, qx + i + 1, qy - i * 0.7 - 1.5, 2, 1.5, C.parchmentLight);
    box(ctx, s, qx - 2, qy + 1, 3, 1, C.ink);
  }
  ctx.restore();
};
