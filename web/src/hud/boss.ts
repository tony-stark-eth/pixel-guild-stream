/**
 * Rule 33: the demon's HP bar with the project's short label, and the damage
 * pops ("-N") of `attack` effects. Text layer, logical coordinates × scale;
 * the compositor applies the camera transform around it, so both follow the
 * world. Only the label from the config and numbers are drawn.
 */
import { C } from "../art/palette.ts";
import { X } from "../hall/colors.ts";
import { teamHex } from "../team.ts";
import type { BossView, Ctx, EffectView } from "../view.ts";
import { ATTACK_FLIGHT } from "../view.ts";
import { strings } from "../stage/strings.ts";
import { FONT_PIXEL } from "./fonts.ts";
import { box, fitText } from "./hud.ts";

const fpx = (px720: number, s: number): number => Math.round((px720 * s) / 2);

export const BOSS_BAR = { w: 80, h: 9, dy: 94 } as const;

export function drawBossBars(ctx: Ctx, bosses: readonly BossView[], scale: number): void {
  const s = scale;
  for (const b of bosses) {
    if (b.state === "die") continue;
    const x = Math.round(b.x - BOSS_BAR.w / 2);
    const y = Math.round(b.y - BOSS_BAR.dy * (b.grow ?? 1));
    ctx.save();
    ctx.globalAlpha = b.state === "arrive" ? 0.7 : 1;
    // label over the bar
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.font = `700 ${fpx(13, s)}px ${FONT_PIXEL}`;
    const label = fitText(ctx, b.label, (BOSS_BAR.w + 20) * s);
    ctx.fillStyle = C.ink;
    ctx.fillText(label, b.x * s + 1, (y - 2) * s + 1);
    ctx.fillStyle = X.white;
    ctx.fillText(label, b.x * s, (y - 2) * s);
    // bar: ink frame, dark trough, red fill, a light edge on top
    box(ctx, s, x - 1, y - 1, BOSS_BAR.w + 2, BOSS_BAR.h + 2, C.ink);
    box(ctx, s, x, y, BOSS_BAR.w, BOSS_BAR.h, C.redDark);
    const fill = Math.max(b.hp > 0 ? 1 : 0, Math.round(BOSS_BAR.w * Math.min(1, Math.max(0, b.hp))));
    box(ctx, s, x, y, fill, BOSS_BAR.h, b.hp < 0.3 ? "#ff6a4a" : C.red);
    box(ctx, s, x, y, fill, 1, X.carpetLight);
    // the number: exact HP out of 100, centred in the bar
    ctx.font = `700 ${fpx(12, s)}px ${FONT_PIXEL}`;
    ctx.textBaseline = "middle";
    const hp = `${Math.round(Math.min(1, Math.max(0, b.hp)) * 100)}/100`;
    ctx.fillStyle = C.ink;
    ctx.fillText(hp, b.x * s + 1, (y + BOSS_BAR.h / 2) * s + 2);
    ctx.fillStyle = X.white;
    ctx.fillText(hp, b.x * s, (y + BOSS_BAR.h / 2) * s + 1);
    if (b.team !== undefined) box(ctx, s, x - 1, y + BOSS_BAR.h + 1, BOSS_BAR.w + 2, 2, teamHex(b.team));
    ctx.restore();
  }
}

/** "-N" over the target of every blow that has landed; big blows in gold and larger. */
export function drawDamagePops(ctx: Ctx, effects: readonly EffectView[], scale: number): void {
  const s = scale;
  for (const e of effects) {
    if (e.kind !== "attack" || (e.amount <= 0 && !e.big)) continue;
    const flight = e.big ? ATTACK_FLIGHT.big : ATTACK_FLIGHT.small;
    const age = e.age - flight;
    if (age < 0 || age > 0.9) continue;
    const rise = Math.min(1, age / 0.9);
    const x = e.toX;
    const y = e.toY - 8 - rise * (e.big ? 20 : 12);
    const alpha = rise < 0.6 ? 1 : 1 - (rise - 0.6) / 0.4;
    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `700 ${fpx(e.big ? 24 : 16, s)}px ${FONT_PIXEL}`;
    const text = e.amount > 0 ? `-${e.amount}` : "";
    if (text) {
      ctx.fillStyle = C.ink;
      ctx.fillText(text, x * s + 1, y * s + 2);
      ctx.fillText(text, x * s - 1, y * s + 2);
      ctx.fillStyle = e.big ? C.gold : X.white;
      ctx.fillText(text, x * s, y * s);
    }
    if (e.big) {
      // the viewer's command, a fixed string: it hangs above the target and fades
      const cmd = strings.attackPop;
      const cy = e.toY - 34 - Math.min(1, age / 0.4) * 8;
      ctx.font = `700 ${fpx(15, s)}px ${FONT_PIXEL}`;
      ctx.fillStyle = C.ink;
      ctx.fillText(cmd, x * s + 1, cy * s + 2);
      ctx.fillStyle = C.crystal;
      ctx.fillText(cmd, x * s, cy * s);
    }
    ctx.restore();
  }
}
