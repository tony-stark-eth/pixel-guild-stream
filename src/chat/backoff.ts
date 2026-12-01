/**
 * Shared backoff for the Twitch parts (herald, listener, chatters, title).
 * Waits 30 s, 60 s, 120 s ... at most 15 min after a network error, a 5xx or a
 * 429 (a 429 waits at least until `Ratelimit-Reset`). One warning on entering
 * the backoff, one when it ends. Warnings carry numbers only, never text from
 * an answer.
 */
export const BACKOFF_START_MS = 30_000;
export const BACKOFF_MAX_MS = 15 * 60_000;

/** Network error (0), server error or rate limit: worth waiting for. */
export const isTransient = (status: number): boolean => status === 0 || status === 429 || status >= 500;

export class Backoff {
  readonly #name: string;
  readonly #now: () => number;
  readonly #warn: (line: string) => void;
  #step = 0;
  #active = false;
  #until = 0;

  constructor(name: string, now: () => number, warn: (line: string) => void) {
    this.#name = name;
    this.#now = now;
    this.#warn = warn;
  }

  get active(): boolean {
    return this.#active;
  }

  /** Epoch ms before which nothing should be asked; 0 when not backing off. */
  get until(): number {
    return this.#active ? this.#until : 0;
  }

  /** Records a transient failure and returns how many ms to wait. `resetAt` is epoch ms from `Ratelimit-Reset`. */
  failure(status: number, resetAt?: number): number {
    let wait = Math.min(BACKOFF_MAX_MS, BACKOFF_START_MS * 2 ** this.#step);
    this.#step = Math.min(this.#step + 1, 10);
    const now = this.#now();
    if (status === 429 && resetAt !== undefined && Number.isFinite(resetAt)) wait = Math.max(wait, resetAt - now);
    this.#until = now + wait;
    if (!this.#active) {
      this.#active = true;
      this.#warn(`chat: ${this.#name} backing off for ${Math.ceil(wait / 1000)} s (status ${status})`);
    }
    return wait;
  }

  /** A good answer: resets the steps and, if it was backing off, says so once. */
  success(): void {
    this.#step = 0;
    this.#until = 0;
    if (!this.#active) return;
    this.#active = false;
    this.#warn(`chat: ${this.#name} recovered`);
  }
}
