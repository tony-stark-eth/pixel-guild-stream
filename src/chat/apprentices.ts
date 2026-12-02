/**
 * Viewer apprentices (rule 41): everybody who wrote in chat during the last 10 minutes stands as a
 * small apprentice at the edge of the hall, at most 8. This module keeps who is present, in memory
 * only; what leaves it is a place (0..7) and a colour. No names, texts, ids or hashes. A viewer keeps
 * the same place while present. When all 8 places are taken, newcomers wait without one.
 */
import type { Apprentice } from "../events.ts";

export const APPRENTICE_TTL_MS = 10 * 60 * 1000;
export const APPRENTICE_MAX = 8;
/** A rolled colour for viewers without a Twitch colour: picked by their id, stable for the run. */
export const APPRENTICE_PALETTE = ["#e05a4a", "#e0a23a", "#d8d04a", "#5fbf5a", "#3fb6a8", "#4a8ae0", "#8a6ae0", "#d06ab8"] as const;

const TWITCH_COLOR = /^#[0-9a-fA-F]{6}$/;

const hashOf = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h;
};

export interface ApprenticesOptions {
  now?: () => number;
  /** Chatters that never get an apprentice (the broadcaster, the bot account). */
  ignoreIds?: readonly string[];
}

interface Entry {
  slot: number;
  color: string;
  seen: number;
}

export class Apprentices {
  readonly #now: () => number;
  readonly #ignore: Set<string>;
  readonly #byId = new Map<string, Entry>();

  constructor(o: ApprenticesOptions = {}) {
    this.#now = o.now ?? Date.now;
    this.#ignore = new Set(o.ignoreIds ?? []);
  }

  /** Chatters that never get an apprentice (known once the credentials are). */
  ignore(...ids: string[]): void {
    for (const id of ids) this.#ignore.add(id);
  }

  #colorOf(id: string, twitch: string | undefined): string {
    if (twitch !== undefined && TWITCH_COLOR.test(twitch)) return twitch.toLowerCase();
    return APPRENTICE_PALETTE[hashOf(id) % APPRENTICE_PALETTE.length] as string;
  }

  /** A chat message: the viewer is present for another 10 minutes. Returns true when the list changed. */
  touch(userId: string, twitchColor?: string): boolean {
    if (userId === "" || this.#ignore.has(userId)) return false;
    const now = this.#now();
    let changed = this.prune();
    const color = this.#colorOf(userId, twitchColor);
    const have = this.#byId.get(userId);
    if (have) {
      have.seen = now;
      if (have.color !== color) {
        have.color = color;
        changed = true;
      }
      return changed;
    }
    const used = new Set([...this.#byId.values()].map((e) => e.slot));
    let slot = 0;
    while (slot < APPRENTICE_MAX && used.has(slot)) slot++;
    if (slot >= APPRENTICE_MAX) return changed; // full: this one waits
    this.#byId.set(userId, { slot, color, seen: now });
    return true;
  }

  /** The viewer's place, or null when there is none. */
  slotOf(userId: string): number | null {
    const e = this.#byId.get(userId);
    return e && this.#now() - e.seen < APPRENTICE_TTL_MS ? e.slot : null;
  }

  /** Drops viewers that were quiet for 10 minutes. Returns true when someone left. */
  prune(): boolean {
    const now = this.#now();
    let any = false;
    for (const [id, e] of this.#byId) {
      if (now - e.seen >= APPRENTICE_TTL_MS) {
        this.#byId.delete(id);
        any = true;
      }
    }
    return any;
  }

  /** Places and colours, by place. Nothing else leaves this module. */
  list(): Apprentice[] {
    this.prune();
    return [...this.#byId.values()].map((e) => ({ slot: e.slot, color: e.color })).sort((a, b) => a.slot - b.slot);
  }
}
