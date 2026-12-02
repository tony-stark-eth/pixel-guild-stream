/**
 * Guild coins: viewers bet in chat on whether a project's next CI run is green
 * or red. Pure bookkeeping, no chat I/O: methods return fixed texts, the
 * caller says them. Balances are keyed by Twitch user id and persisted in
 * `<state dir>/coins.json` (atomic write, mode 0600). Bets are held in memory
 * and applied only when the CI result comes in, so a restart or an expiry
 * costs nobody anything. No viewer text is used: only parsed tokens and
 * logins that match the Twitch login form and pass the blocklist scan.
 */
import fs from "node:fs";
import path from "node:path";
import { scan } from "../redact/scanner.ts";

export const START_COINS = 100;
export const MIN_WIN = 5;
export const MAX_USERS = 5000;
export const PENDING_MS = 30 * 60 * 1000;
export const LOGIN_FORM = /^[a-z0-9_]{3,25}$/;

export type Side = "green" | "red";

export interface CoinsFs {
  read(file: string): string | null;
  /** Atomic: temp file in the same directory, mode 0600, rename. */
  write(file: string, text: string): void;
}

export const nodeCoinsFs: CoinsFs = {
  read(file) {
    try {
      return fs.readFileSync(file, "utf8");
    } catch {
      return null;
    }
  },
  write(file, text) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, text, { mode: 0o600 });
    fs.renameSync(tmp, file);
  },
};

export interface CoinsOptions {
  stateDir: string;
  /** Seconds the window takes bets. */
  windowSeconds: number;
  stake: number;
  blocklist: readonly string[];
  io?: CoinsFs;
  now?: () => number;
  warn?: (line: string) => void;
}

interface Account {
  login: string;
  coins: number;
  /** Last activity (ms); decides which users are dropped at the cap. */
  seen: number;
}

interface Window {
  project: string;
  label: string;
  opened: number;
  bets: Map<string, Side>;
}

export interface Resolution {
  /** The line for the chat, or null when nobody bet. */
  message: string | null;
}

export class Coins {
  readonly #file: string;
  readonly #io: CoinsFs;
  readonly #now: () => number;
  readonly #warn: (line: string) => void;
  readonly #o: CoinsOptions;
  /** Insertion order = activity order, oldest first (ids are numeric, so JSON order cannot be trusted). */
  readonly #accounts = new Map<string, Account>();
  readonly #windows = new Map<string, Window>();
  #warned = false;

  constructor(o: CoinsOptions) {
    this.#o = o;
    this.#file = path.join(o.stateDir, "coins.json");
    this.#io = o.io ?? nodeCoinsFs;
    this.#now = o.now ?? Date.now;
    this.#warn = o.warn ?? (() => {});
    this.#load();
  }

  #load(): void {
    const text = this.#io.read(this.#file);
    if (text === null) return;
    try {
      const data = JSON.parse(text) as { version?: unknown; balances?: Record<string, Partial<Account>> };
      if (data.version !== 1 || typeof data.balances !== "object" || data.balances === null) throw new Error("shape");
      const rows: [string, Account][] = [];
      for (const [id, b] of Object.entries(data.balances)) {
        if (typeof b?.coins !== "number" || !Number.isFinite(b.coins)) continue;
        rows.push([id, { login: typeof b.login === "string" ? b.login : "", coins: Math.max(0, Math.floor(b.coins)), seen: typeof b.seen === "number" ? b.seen : 0 }]);
      }
      rows.sort((a, b) => a[1].seen - b[1].seen);
      for (const [id, a] of rows) this.#accounts.set(id, a);
    } catch {
      this.#warn("coins: file unreadable, starting empty");
    }
  }

  /** Writes the balances. Errors are warned about once and never thrown. */
  save(): void {
    while (this.#accounts.size > MAX_USERS) this.#accounts.delete(this.#accounts.keys().next().value!);
    const balances: Record<string, Account> = {};
    for (const [id, a] of this.#accounts) balances[id] = { login: a.login, coins: a.coins, seen: a.seen };
    try {
      this.#io.write(this.#file, JSON.stringify({ version: 1, balances }));
    } catch {
      if (!this.#warned) {
        this.#warned = true;
        this.#warn("coins: file could not be written");
      }
    }
  }

  #account(id: string, login: string): Account {
    let a = this.#accounts.get(id);
    if (a) this.#accounts.delete(id);
    else a = { login, coins: START_COINS, seen: 0 };
    a.login = login;
    a.seen = this.#now();
    this.#accounts.set(id, a); // moves to the end: most recently active
    return a;
  }

  /** The login for display, or null when it is not a plain Twitch login or hits the blocklist. */
  safeLogin(login: string): string | null {
    return LOGIN_FORM.test(login) && !scan(login, this.#o.blocklist) ? login : null;
  }

  balance(id: string, login: string): number {
    return this.#account(id, login).coins;
  }

  /** Top n by coins (ties: more recently active first). */
  top(n: number): { login: string; coins: number }[] {
    return [...this.#accounts.values()]
      .map((a, i) => ({ login: a.login, coins: a.coins, i }))
      .sort((a, b) => b.coins - a.coins || b.i - a.i)
      .slice(0, n);
  }

  #sweep(): void {
    const now = this.#now();
    for (const [p, w] of this.#windows) if (now - w.opened >= PENDING_MS) this.#windows.delete(p);
  }

  /** The newest window that still takes bets. */
  #bettable(): Window | null {
    this.#sweep();
    const now = this.#now();
    let best: Window | null = null;
    for (const w of this.#windows.values()) {
      if (now - w.opened < this.#o.windowSeconds * 1000 && (best === null || w.opened >= best.opened)) best = w;
    }
    return best;
  }

  get windowOpen(): boolean {
    return this.#bettable() !== null;
  }

  /**
   * A project got new work. Returns the announcement, or null when the project
   * already has a window (open or waiting for its CI result).
   */
  openWindow(project: string, label: string): string | null {
    this.#sweep();
    if (this.#windows.has(project)) return null;
    this.#windows.set(project, { project, label, opened: this.#now(), bets: new Map() });
    const ws = this.#o.windowSeconds;
    const span = ws % 60 === 0 ? `${ws / 60} min` : `${ws} s`;
    return `🎲 ${label} sent new work to the trial. Will CI be green or red? !bet green or !bet red (${span})`;
  }

  /**
   * `ok`: the bet was taken (or changed); `first`: it is this viewer's first
   * bet in that window; `none`: no window takes bets; `poor`: not enough coins.
   */
  bet(id: string, login: string, side: Side): "none" | "poor" | { first: boolean; green: number; red: number; project: string } {
    const w = this.#bettable();
    if (!w) return "none";
    const first = !w.bets.has(id);
    if (first && this.#free(id, login) < this.#o.stake) return "poor";
    w.bets.set(id, side);
    this.#account(id, login);
    let green = 0;
    for (const s of w.bets.values()) if (s === "green") green++;
    return { first, green, red: w.bets.size - green, project: w.project };
  }

  /** Balance minus the stakes held in open windows. */
  #free(id: string, login: string): number {
    let held = 0;
    for (const w of this.#windows.values()) if (w.bets.has(id)) held += this.#o.stake;
    return this.#account(id, login).coins - held;
  }

  /** A CI result for the project: pays out its window, if any. */
  resolve(project: string, ok: boolean): Resolution {
    this.#sweep();
    const w = this.#windows.get(project);
    if (!w) return { message: null };
    this.#windows.delete(project);
    if (w.bets.size === 0) return { message: null };
    const win: Side = ok ? "green" : "red";
    const winners: string[] = [];
    const losers: string[] = [];
    for (const [id, s] of w.bets) (s === win ? winners : losers).push(id);
    const stake = this.#o.stake;
    const share = losers.length === 0 ? MIN_WIN : Math.max(MIN_WIN, Math.floor((losers.length * stake) / Math.max(1, winners.length)));
    for (const id of losers) {
      const a = this.#accounts.get(id);
      if (a) a.coins = Math.max(0, a.coins - stake);
    }
    for (const id of winners) {
      const a = this.#accounts.get(id);
      if (a) a.coins += share;
    }
    this.save();
    if (winners.length === 0) return { message: `🪙 The trial is ${win}! No winners this time.` };
    const total = share * winners.length;
    const names = winners
      .map((id) => this.#accounts.get(id))
      .filter((a): a is Account => a !== undefined)
      .sort((a, b) => b.coins - a.coins)
      .map((a) => this.safeLogin(a.login))
      .filter((l): l is string => l !== null)
      .slice(0, 3)
      .map((l) => `@${l}`);
    const head = `🪙 The trial is ${win}! ${winners.length} winner${winners.length === 1 ? "" : "s"} share ${total} coins.`;
    return { message: names.length > 0 ? `${head} ${names.join(" ")}` : head };
  }
}
