/**
 * Rule 33: the bug demon, in three original variants Kevin can choose from.
 *
 *   imp    "Fehlerteufel": a hunched imp, curved horns, bat-wing stubs, pointed tail,
 *          a wide toothy grin and a torn scroll; the team colour is a diamond rune on its chest. The default.
 *   bug    a wide beetle: distinct head, big mandibles, six jointed legs, a split shell
 *          with a glowing crack in the team colour, antennae.
 *   golem  a chunky stone-and-slime golem of broken code: one big angry eye, glitch
 *          blocks floating around it, the team colour as its glow.
 *
 * Each is drawn procedurally on a small grid (feet at the origin, facing right, mirrored
 * by the painter) at `BOSS_SCALE` canvas pixels per grid pixel, about 2.5 × a figure.
 * One-pixel ink outline, at most 8 colours, lit from the top left like the figures.
 * Poses: stand (breathing, blinking), walk (waddle, stomp), roar, stagger, die.
 *
 * Pure in the BossView: the same view gives the same picture.
 */
import { BOSS_SCALE as S } from "../layout.ts";
import { X } from "../hall/colors.ts";
import { glow, hash } from "../hall/hall.ts";
import { teamHex } from "../team.ts";
import { BOSS_DIE_SECONDS } from "../view.ts";
import type { BossVariant, BossView, Ctx } from "../view.ts";
import { C } from "./palette.ts";

/** Seconds the white hit flash lasts. */
export const BOSS_FLASH = 0.15;

export const BOSS_VARIANTS: readonly BossVariant[] = ["imp", "bug", "golem"];
let defaultVariant: BossVariant = "imp";
/** Which variant a demon without its own `variant` uses (main.ts: `?boss=imp|bug|golem`). */
export function setDefaultBossVariant(v: BossVariant): void {
  defaultVariant = v;
}

type R = readonly [x: number, y: number, w: number, h: number, color: string];

interface Palette {
  base: string;
  light: string;
  dark: string;
  /** Legs, wings: a step darker than the base. */
  deep: string;
  accent: string;
  eye: string;
  bone: string;
}

interface Built {
  r: R[];
  /** Where the eye glows (grid coordinates) and the half width of the ground shadow. */
  eye: readonly [number, number];
  shadow: number;
}

interface Pose {
  walking: boolean;
  roar: boolean;
  hurt: boolean;
  /** 0/1 alternating step while walking. */
  step: number;
  /** 0/1 breathing. */
  breathe: number;
  /** 0/1 two-frame idle. */
  beat: number;
  blink: boolean;
  t: number;
}

const BODY = {
  imp: { base: "#6a1f30", light: "#93394a", dark: "#431325", deep: "#2e1220", bone: "#fbf6ea", accent: "#ffb040" },
  bug: { base: "#3a2a4a", light: "#5f4874", dark: "#241830", deep: "#1f1528", bone: "#e6d8a8", accent: "#ff7a3a" },
  golem: { base: "#4a4858", light: "#6c687c", dark: "#2d2b38", deep: "#232130", bone: "#dcd8e6", accent: "#58c8e8" },
} as const;

function paletteOf(v: BossVariant, team: number | undefined, hp: number): Palette {
  const b = BODY[v];
  return { base: b.base, light: b.light, dark: b.dark, deep: b.deep, bone: b.bone, accent: team === undefined ? b.accent : teamHex(team), eye: hp < 0.3 ? "#ff6a4a" : C.glow };
}

/** A filled ellipse, row by row, lit from the top left and shaded at the bottom right. */
function ell(out: R[], cx: number, cy: number, rx: number, ry: number, p: Palette, base = p.base): void {
  for (let y = -ry; y <= ry; y++) {
    const half = Math.round(rx * Math.sqrt(Math.max(0, 1 - (y * y) / (ry * ry + 0.01))));
    const yy = cy + y;
    out.push([cx - half, yy, half * 2 + 1, 1, base]);
    if (y < ry * 0.5) out.push([cx - half, yy, Math.min(y < -ry * 0.6 ? half * 2 + 1 : 2, half * 2 + 1), 1, p.light]);
    if (y > -ry * 0.2) out.push([cx + half - 1, yy, 2, 1, p.dark]);
  }
}

// ── B: the beetle ───────────────────────────────────────────────────────────

function bug(p: Palette, k: Pose, sinceHit: number): Built {
  const out: R[] = [];
  const dy = k.walking ? -k.step : -k.breathe;
  // six jointed legs: three near, three far (darker, shifted); tripod gait while walking
  for (const far of [true, false]) {
    for (let i = 0; i < 3; i++) {
      const lx = -13 + i * 12 + (far ? 5 : 0);
      const lift = k.walking && (i + k.step + (far ? 1 : 0)) % 2 === 0 ? -3 : 0;
      const c = far ? p.dark : p.light;
      out.push([lx - 2, -12 + lift + dy, 5, 2, c], [lx - 4, -10 + lift + dy, 2, 10 - dy, c]);
      out.push([lx - 6, lift - 1, 4, 1, c]);
      if (!far) out.push([lx - 3, -13 + lift + dy, 2, 1, p.bone]);
    }
  }
  // wide, low dome, split down the back by a glowing crack
  ell(out, -3, -17 + dy, 18, 11, p);
  out.push([-18, -9 + dy, 31, 2, p.dark]);
  for (let i = 0; i < 10; i++) {
    const x = -3 + (i % 3 === 1 ? 1 : i % 3 === 2 ? -1 : 0);
    const y = -28 + dy + i * 2;
    out.push([x - 1, y, 1, 2, p.dark], [x, y, k.roar ? 2 : 1, 2, p.accent]);
  }
  out.push([-14, -23 + dy, 3, 2, p.light], [6, -22 + dy, 3, 2, p.light]);
  // neck gap and the head: distinct, with one big eye and heavy mandibles
  out.push([11, -21 + dy, 1, 9, p.deep]);
  ell(out, 19, -15 + dy, 8, 7, p);
  if (k.blink) out.push([17, -17 + dy, 5, 1, C.ink]);
  else out.push([17, -19 + dy, 5, 4, p.eye], [20, -18 + dy, 2, 2, C.ink], [17, -19 + dy, 2, 1, X.white]);
  const open = k.roar ? 5 : k.beat === 0 ? 1 : 2;
  out.push([25, -15 + dy - open, 5, 2, p.bone], [29, -15 + dy - open, 2, 6, p.bone]);
  out.push([25, -10 + dy + open, 5, 2, p.bone], [29, -15 + dy + open, 2, 6, p.bone]);
  // antennae sway; glowing tips
  const sw = Math.round(Math.sin(k.t * 5) * 1.2);
  for (let i = 0; i < 7; i++) {
    out.push([15 + i, -22 + dy - i * 2, 2, 2, i % 2 ? p.dark : p.light]);
    out.push([19 + Math.floor(i * 0.7) + (i > 4 ? sw : 0), -22 + dy - i * 2, 2, 2, i % 2 ? p.light : p.dark]);
  }
  out.push([21 + sw, -36 + dy, 3, 3, p.accent], [24 + sw, -33 + dy, 3, 3, p.accent]);
  void sinceHit;
  return { r: out, eye: [19, -17 + dy], shadow: 24 };
}

// ── A: the imp ──────────────────────────────────────────────────────────────

function imp(p: Palette, k: Pose): Built {
  const out: R[] = [];
  const dy = k.walking ? -k.step : -k.breathe;
  // tail: a curved line ending in a spade that sways
  const sway = Math.round(Math.sin(k.t * 3) * 1.5);
  const tail: ReadonlyArray<readonly [number, number]> = [[-7, -8], [-9, -9], [-11, -11], [-13, -13], [-14, -16], [-14 + sway, -19]];
  for (const [x, y] of tail) out.push([x, y + dy, 2, 2, p.deep]);
  out.push([-17 + sway, -24 + dy, 6, 3, p.accent], [-16 + sway, -26 + dy, 4, 2, p.accent], [-15 + sway, -28 + dy, 2, 2, p.accent]);
  // wing stubs, flapping with the breath
  const wing = k.breathe;
  for (let r = 0; r < 8; r++) out.push([-14 + r, -35 + dy + r - wing, 8 - Math.floor(r * 0.7), 1, p.deep]);
  out.push([-8, -36 + dy - wing, 1, 12, p.dark], [-12, -34 + dy - wing, 1, 5, p.dark], [-14, -32 + dy - wing, 1, 2, p.dark]);
  // legs: bent, one lifts while walking
  for (const far of [true, false]) {
    const lx = far ? 3 : -3;
    const lift = k.walking && (k.step + (far ? 1 : 0)) % 2 === 0 ? -3 : 0;
    const c = far ? p.deep : p.base;
    out.push([lx - 1, -11 + lift + dy, 5, 4, c], [lx - 2, -8 + lift, 3, 6, c], [lx - 4, -2 + lift, 6, 2, c]);
  }
  // hunched torso, back hump, belly
  ell(out, 1, -18 + dy, 7, 9, p);
  ell(out, -3, -23 + dy, 6, 6, p);
  out.push([3, -14 + dy, 4, 6, p.light]);
  // the team colour as a rune on the chest
  // (a diamond with a dot, not a letter)
  out.push([4, -22 + dy, 1, 1, p.accent], [3, -21 + dy, 3, 1, p.accent], [2, -20 + dy, 5, 1, p.accent], [3, -19 + dy, 3, 1, p.accent], [4, -18 + dy, 1, 1, p.accent]);
  out.push([4, -20 + dy, 1, 1, p.eye]);
  // head, thrust forward, two curved horns
  ell(out, 9, -28 + dy, 6, 5, p);
  const horn = p.bone;
  for (const [x, y, w] of [[6, -33, 2], [5, -35, 2], [5, -37, 2], [6, -39, 1]] as const) out.push([x, y + dy, w, 2, horn]);
  for (const [x, y, w] of [[11, -33, 2], [12, -35, 2], [13, -37, 2], [15, -38, 2]] as const) out.push([x, y + dy, w, 2, horn]);
  // glowing eyes under a heavy brow
  if (k.blink) out.push([7, -29 + dy, 3, 1, C.ink], [11, -29 + dy, 3, 1, C.ink]);
  else out.push([7, -30 + dy, 3, 2, p.eye], [11, -30 + dy, 3, 2, p.eye]);
  out.push([6, -32 + dy, 4, 1, C.ink], [11, -32 + dy, 4, 1, C.ink]);
  // a wide grin with teeth; wide open when it roars
  const gape = k.roar ? 3 : 0;
  out.push([6, -26 + dy, 10, 2 + gape, C.ink]);
  for (let x = 6; x < 16; x += 2) out.push([x, -26 + dy, 1, 1, p.bone]);
  for (let x = 7; x < 15; x += 2) out.push([x, -25 + dy + gape, 1, 1, p.bone]);
  // arms: the near one holds a torn scroll, both rise when it roars or is hit
  const up = k.roar || k.hurt ? -7 : 0;
  out.push([-1, -20 + dy + up, 4, 3, p.deep]);
  out.push([6, -20 + dy + up, 7, 3, p.base], [6, -20 + dy + up, 7, 1, p.light]);
  const sx = 12;
  const sy = -25 + dy + up;
  out.push([sx, sy, 7, 9, "#ead9a8"], [sx, sy, 7, 1, "#f6e3b0"]);
  for (let i = 0; i < 4; i++) out.push([sx + 1, sy + 2 + i * 2, 4 - (i % 2), 1, "#8a6f3f"]);
  for (let i = 0; i < 7; i += 2) out.push([sx + i, sy + 8, 1, 1, C.ink]); // the torn lower edge
  out.push([sx - 1, sy + 4, 2, 3, p.base]); // the hand
  return { r: out, eye: [10, -29 + dy], shadow: 15 };
}

// ── C: the golem ────────────────────────────────────────────────────────────

function golem(p: Palette, k: Pose): Built {
  const out: R[] = [];
  const dy = k.walking ? -k.step * 2 : -k.breathe;
  // stumpy legs; the stride is a stomp
  for (const far of [true, false]) {
    const lx = far ? 3 : -9;
    const lift = k.walking && (k.step + (far ? 1 : 0)) % 2 === 0 ? -2 : 0;
    out.push([lx, -10 + lift, 7, 10, far ? p.deep : p.dark], [lx, -10 + lift, 7, 1, p.light], [lx - 1, -2 + lift, 9, 2, far ? p.deep : p.dark]);
  }
  // arms: big fists; both lift for a roar and a hit
  const up = k.roar || k.hurt ? -8 : 0;
  out.push([-17, -24 + dy + up, 5, 11, p.deep], [-18, -14 + dy + up, 7, 7, p.deep]);
  out.push([11, -24 + dy + up, 5, 11, p.base], [11, -24 + dy + up, 1, 11, p.light], [10, -14 + dy + up, 8, 8, p.base], [10, -14 + dy + up, 8, 1, p.light], [17, -13 + dy + up, 1, 7, p.dark]);
  // torso: a chipped block of stone with the glowing slime in its cracks
  out.push([-12, -24 + dy, 24, 15, p.base], [-10, -27 + dy, 20, 3, p.base], [-10, -10 + dy, 20, 2, p.dark]);
  out.push([-10, -27 + dy, 20, 1, p.light], [-12, -24 + dy, 2, 15, p.light], [10, -22 + dy, 2, 13, p.dark]);
  out.push([-4, -23 + dy, 1, 4, p.accent], [-3, -20 + dy, 3, 1, p.accent], [0, -19 + dy, 1, 4, p.accent], [3, -23 + dy, 1, 3, p.accent], [4, -21 + dy, 2, 1, p.accent]);
  for (const x of [-8, -2, 6]) out.push([x, -9 + dy, 2, 2 + (hash(x) > 0.5 ? 2 : 1), p.accent]); // slime drips
  // head: a sunken block with one huge, angry eye
  out.push([-5, -36 + dy, 14, 10, p.base], [-5, -36 + dy, 14, 1, p.light], [-5, -36 + dy, 1, 10, p.light], [8, -34 + dy, 1, 8, p.dark]);
  if (k.blink) out.push([-2, -31 + dy, 8, 2, C.ink]);
  else {
    out.push([-2, -34 + dy, 8, 6, X.white], [-1, -35 + dy, 6, 8, X.white], [0, -33 + dy, 4, 5, p.accent], [1, -32 + dy, 2, 3, C.ink]);
    out.push([-4, -37 + dy, 5, 2, C.ink], [-5, -36 + dy, 3, 1, C.ink], [1, -36 + dy, 5, 1, C.ink]); // the brow, slanting in
  }
  if (k.roar) out.push([-3, -27 + dy, 10, 2, C.ink]);
  // glitch blocks drifting round it, flickering in and out
  for (let n = 0; n < 6; n++) {
    if (Math.floor(k.t * 7 + n * 2) % 4 === 0) continue;
    const a = k.t * 1.4 + n * 1.05;
    const gx = Math.round(Math.cos(a) * 18);
    const gy = -22 + Math.round(Math.sin(a * 1.3) * 14);
    const sz = 2 + (n % 2);
    out.push([gx, gy + dy, sz, sz, n % 3 === 0 ? X.white : n % 3 === 1 ? p.accent : p.light]);
  }
  return { r: out, eye: [3, -31 + dy], shadow: 19 };
}

// ── painter ─────────────────────────────────────────────────────────────────

function fillRects(ctx: Ctx, list: readonly R[], facing: -1 | 1, ox: number, oy: number, grow: number, color?: string, keep?: (i: number) => boolean): void {
  list.forEach(([x, y, w, h, c], i) => {
    if (keep && !keep(i)) return;
    ctx.fillStyle = color ?? c;
    const rx = facing === 1 ? x : -x - w;
    ctx.fillRect(ox + rx * S - grow, oy + y * S - grow, w * S + grow * 2, h * S + grow * 2);
  });
}

export function drawBoss(ctx: Ctx, boss: BossView, t: number): void {
  const k = boss.grow ?? 1;
  const aura = boss.aura ?? 0;
  if (aura > 0 && boss.state !== "die") {
    // rule 33, "the demon grows": a dark red aura that deepens with the red hours
    glow(ctx, boss.x, boss.y - 18 * k, 46 * k, "#8a1030", 0.22 * aura);
    glow(ctx, boss.x, boss.y - 18 * k, 30 * k, "#c01830", 0.12 * aura);
  }
  if (k === 1) {
    paintBoss(ctx, boss, t);
    return;
  }
  // bigger about the feet, drawn with hard pixels
  ctx.save();
  ctx.translate(boss.x, boss.y);
  ctx.scale(k, k);
  ctx.translate(-boss.x, -boss.y);
  paintBoss(ctx, boss, t);
  ctx.restore();
}

function paintBoss(ctx: Ctx, boss: BossView, t: number): void {
  const dying = boss.state === "die";
  const q = dying ? Math.min(1, Math.max(0, boss.age / BOSS_DIE_SECONDS)) : 0;
  const shake = dying ? 1 - q * 0.5 : boss.shake;
  const waddle = boss.walking === true || boss.state === "arrive" ? (Math.floor(boss.phase * 2) % 2 === 0 ? -S : S) : 0;
  const roarShake = boss.roaring === true ? Math.round(Math.sin(t * 70) * S) : 0;
  const dx = Math.round(Math.sin((dying ? boss.age : boss.sinceHit) * 60) * 3 * shake) + waddle + roarShake;
  const x = Math.round(boss.x) + dx;
  const y = Math.round(boss.y);
  const variant = boss.variant ?? defaultVariant;
  const p = paletteOf(variant, boss.team, boss.hp);
  const walking = boss.state === "arrive" || boss.walking === true;
  const pose: Pose = {
    walking,
    roar: boss.roaring === true,
    hurt: boss.sinceHit < 0.4,
    step: Math.floor(boss.phase * 2) % 2,
    breathe: Math.sin(boss.phase * Math.PI * 2) > 0 ? 1 : 0,
    beat: Math.floor(boss.phase * 2) % 2,
    blink: (t + (boss.id.length % 5) * 0.7) % 3.4 < 0.16,
    t,
  };
  const built = variant === "imp" ? imp(p, pose) : variant === "golem" ? golem(p, pose) : bug(p, pose, boss.sinceHit);
  // a blow rocks the upper body back (the demon faces +x here, so back is -x)
  const list: R[] = pose.hurt && !dying ? built.r.map(([rx, ry, w, h, c]) => [ry < -10 ? rx - 2 : rx, ry, w, h, c] as R) : built.r;

  ctx.save();
  // ground shadow
  const sh = built.shadow;
  ctx.fillStyle = "rgba(0, 0, 0, 0.32)";
  ctx.fillRect(x - (sh - 3) * S, y - 2 * S, (sh - 3) * 2 * S, S);
  ctx.fillRect(x - sh * S, y - S, sh * 2 * S, 2 * S);
  ctx.fillRect(x - (sh - 3) * S, y + S, (sh - 3) * 2 * S, S);

  if (dying) {
    // after the first half it breaks up: pieces drop away, smoke and sparks rise
    const gone = Math.max(0, (q - 0.45) / 0.55);
    const sink = Math.round(gone * 6) * S;
    const keep = (i: number): boolean => hash(i * 3.3 + 1.7) >= gone;
    ctx.globalAlpha = 1 - gone * 0.6;
    fillRects(ctx, list, boss.facing, x, y + sink, S, C.ink, keep);
    const flash = Math.floor(boss.age * 10) % 2 === 0;
    fillRects(ctx, list, boss.facing, x, y + sink, 0, undefined, keep);
    if (flash && gone < 0.3) {
      ctx.globalAlpha = 0.7;
      fillRects(ctx, list, boss.facing, x, y + sink, 0, X.white, keep);
    }
    ctx.globalAlpha = 1;
    for (let k = 0; k < 14; k++) {
      const life = Math.min(1, gone * 1.2 + hash(k) * 0.1 - hash(k + 9) * 0.2);
      if (life <= 0 || life >= 1) continue;
      const sx = x + (hash(k * 2.1) - 0.5) * 34 * S;
      const sy = y - 14 * S - life * 40 * S;
      ctx.globalAlpha = 1 - life;
      ctx.fillStyle = k % 3 === 0 ? C.glow : k % 3 === 1 ? p.accent : X.white;
      const sz = (life < 0.5 ? 3 : 2) * S;
      ctx.fillRect(Math.round(sx), Math.round(sy), sz, sz);
    }
    ctx.restore();
    return;
  }

  fillRects(ctx, list, boss.facing, x, y, S, C.ink);
  fillRects(ctx, list, boss.facing, x, y, 0);
  if (boss.sinceHit < BOSS_FLASH) {
    ctx.globalAlpha = 0.8 * (1 - boss.sinceHit / BOSS_FLASH);
    fillRects(ctx, list, boss.facing, x, y, 0, X.white);
    ctx.globalAlpha = 1;
  }
  // the eyes glow a little in the dark hall
  glow(ctx, x + boss.facing * built.eye[0] * S, y + built.eye[1] * S, 24, p.eye, 0.12);
  ctx.restore();
}
