/**
 * Team colours of the shared hall (rule 26). Owned by the lead. Index is
 * `ActorView.team` / `RosterEntry.team`. Chosen to stay apart on the dark
 * hall and on the parchment HUD.
 */
import { TEAM_COLOURS } from "./view.ts";

export const TEAM_HEX: readonly string[] = ["#e05a4f", "#4fa3e0", "#63c26e", "#e6b93f", "#a678e0", "#e07ab0"];
/** Darker shade of each team colour, for outlines and shadows. */
export const TEAM_HEX_DARK: readonly string[] = ["#8f2f2a", "#2a5f8f", "#34783d", "#8f6f1f", "#5f3f8f", "#8f3f66"];

export function teamHex(team: number): string {
  return TEAM_HEX[((team % TEAM_COLOURS) + TEAM_COLOURS) % TEAM_COLOURS]!;
}
export function teamHexDark(team: number): string {
  return TEAM_HEX_DARK[((team % TEAM_COLOURS) + TEAM_COLOURS) % TEAM_COLOURS]!;
}
