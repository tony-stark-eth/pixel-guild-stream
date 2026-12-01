/** Words of the status plate. No DOM: shared by the HUD and its tests. */
import type { LinkStatus } from "../view.ts";

export const STATUS_TEXT = {
  live: "LIVE · delayed",
  demo: "DEMO",
  paused: "PAUSED",
  offline: "OFFLINE",
} satisfies Record<LinkStatus, string>;

/** "LIVE · 30s delay" when the delay is known, else the plain text. */
export function statusText(status: LinkStatus, delaySeconds?: number): string {
  if (status === "live" && delaySeconds !== undefined) return `LIVE · ${delaySeconds}s delay`;
  return STATUS_TEXT[status];
}
