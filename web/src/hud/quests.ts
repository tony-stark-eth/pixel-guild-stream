/**
 * Rule 40: the titles on the quest board. Text layer, logical coordinates times scale; the compositor
 * applies the camera transform, so the titles follow the wall. Titles come from the GitHub API of a
 * public repository (cut to 28 characters upstream); nothing else is written here.
 */
import { questFade, questTitleSpot } from "../hall/quests.ts";
import type { Ctx, QuestView } from "../view.ts";
import { FONT_PIXEL } from "./fonts.ts";
import { fitText } from "./hud.ts";

export function drawQuestTitles(ctx: Ctx, quests: readonly QuestView[], scale: number): void {
  if (quests.length === 0) return;
  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.font = `700 ${Math.round(6.8 * scale)}px ${FONT_PIXEL}`;
  quests.forEach((q, i) => {
    const spot = questTitleSpot(i);
    const fade = questFade(q);
    ctx.globalAlpha = 1 - fade;
    const sag = Math.round(fade * 5);
    ctx.fillStyle = q.struck !== undefined || q.closed !== undefined ? "#7a6a48" : "#150c06";
    ctx.fillText(fitText(ctx, q.title, spot.w * scale), spot.x * scale, (spot.y + sag) * scale);
  });
  ctx.restore();
}
