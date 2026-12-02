/**
 * Rule 40: the quest board on the wall. `drawQuestBoard` paints the wooden board, the parchment slips,
 * the notches (one per commit, up to 8) and the seals (green, red, amber while the CI runs, a grey ring
 * when unknown) on the world layer; the titles are text and go on the text layer (`questTitleSpots`).
 * A merged quest is struck off with a gold line and a check, then the slip sags and fades.
 * Drawn after the hall's lighting (like the ritual's props) so that the seals and the slips stay bright.
 * Pure in the view and the clock.
 */
import { QUEST_BOARD } from "../layout.ts";
import { QUEST_STRIKE_SECONDS } from "../view.ts";
import type { Ctx, QuestView } from "../view.ts";
import { px } from "./hall.ts";

const ROW = 9;
const PAD = 3;
const SEAL = { green: "#38d058", red: "#f04838", running: "#ffb020", none: "#8a8070" } as const;
const SEAL_LIGHT = { green: "#a8f8b8", red: "#ffb0a0", running: "#fff0a0", none: "#c8c0b0" } as const;
const SEAL_DARK = "#241408";

/** Where the title of slip `i` is written: left x, baseline y and the width it may use (logical pixels). */
export function questTitleSpot(i: number): { x: number; y: number; w: number } {
  return { x: QUEST_BOARD.x + PAD + 15, y: QUEST_BOARD.y + PAD + 1 + i * ROW + 6.4, w: 102 };
}

/** 0..1, how far a struck slip has gone (0 while it is open). */
export function questFade(q: QuestView): number {
  // merged: struck first, then it sags; closed without a merge: it sags and fades at once, quietly
  if (q.closed !== undefined) return Math.min(1, Math.max(0, q.closed / (QUEST_STRIKE_SECONDS - 0.2)));
  return q.struck === undefined ? 0 : Math.min(1, Math.max(0, (q.struck - 0.5) / (QUEST_STRIKE_SECONDS - 0.5)));
}

export function drawQuestBoard(ctx: Ctx, quests: readonly QuestView[], t: number): void {
  if (quests.length === 0) return;
  const b = QUEST_BOARD;
  const h = PAD * 2 + Math.max(1, quests.length) * ROW;
  ctx.save();
  // two chains up to the beam
  for (const cx of [b.x + 14, b.x + b.w - 14]) {
    for (let y = b.y - 6; y < b.y; y += 2) px(ctx, cx, y, 1, 1, y % 4 === 0 ? "#6c6a74" : "#8c8a96");
  }
  // the board: dark frame, lighter planks
  px(ctx, b.x - 1, b.y - 1, b.w + 2, h + 2, "#2a1a10");
  px(ctx, b.x, b.y, b.w, h, "#5a3a22");
  for (let y = b.y + 2; y < b.y + h; y += 6) px(ctx, b.x + 1, y, b.w - 2, 1, "#4a2e1a");
  px(ctx, b.x, b.y, b.w, 1, "#7a5230");
  // slips
  quests.forEach((q, i) => {
    const y = b.y + PAD + i * ROW;
    const fade = questFade(q);
    const sag = Math.round(fade * 5);
    ctx.globalAlpha = 1 - fade;
    px(ctx, b.x + PAD, y + sag, b.w - PAD * 2, ROW - 1, "#f0e2b8");
    px(ctx, b.x + PAD, y + sag, b.w - PAD * 2, 1, "#fff4d4");
    px(ctx, b.x + PAD, y + sag + ROW - 2, b.w - PAD * 2, 1, "#b8a070");
    // the seal: a round 7 px wax seal with a dark rim and a highlight; it pulses while the CI runs
    const sx = b.x + PAD + 6;
    const sy = y + sag + 4;
    const beat = q.seal === "running" ? 0.5 + 0.5 * Math.sin(t * 7) : 1;
    ctx.globalAlpha = 1 - fade;
    px(ctx, sx - 3, sy - 2, 7, 5, SEAL_DARK);
    px(ctx, sx - 2, sy - 3, 5, 7, SEAL_DARK);
    ctx.globalAlpha = (1 - fade) * (q.seal === "running" ? 0.45 + 0.55 * beat : 1);
    px(ctx, sx - 2, sy - 2, 5, 5, SEAL[q.seal]);
    px(ctx, sx - 1, sy - 1, 2, 1, SEAL_LIGHT[q.seal]);
    if (q.seal === "none") px(ctx, sx - 1, sy - 1, 3, 3, "#f0e2b8");
    if (q.seal === "running" && beat > 0.7) px(ctx, sx - 4, sy, 1, 1, SEAL[q.seal]); // a spark off the pulsing seal
    ctx.globalAlpha = 1 - fade;
    // the notches: one per commit
    const n = Math.min(8, Math.max(0, Math.round(q.notches)));
    for (let k = 0; k < n; k++) px(ctx, b.x + b.w - PAD - 3 - k * 3 - 1, y + sag + 2, 1, 4, "#4a3420");
    if (q.struck !== undefined) {
      // struck off: a gold line through the slip and a check that pops in
      const grow = Math.min(1, q.struck / 0.35);
      px(ctx, b.x + PAD + 2, y + sag + 4, Math.round((b.w - PAD * 2 - 4) * grow), 1, "#f0c040");
      if (q.struck > 0.2) {
        const cx = b.x + b.w - PAD - 12;
        px(ctx, cx, y + sag + 4, 2, 2, "#3a9a4a");
        px(ctx, cx + 2, y + sag + 3, 1, 1, "#3a9a4a");
        px(ctx, cx + 3, y + sag + 2, 1, 1, "#3a9a4a");
        px(ctx, cx + 4, y + sag + 1, 1, 1, "#3a9a4a");
      }
    }
  });
  ctx.restore();
}
