/**
 * Decides what a parsed chat command does: cooldowns, the paused state, the
 * fixed replies. Replies go out through the herald's throttled send path.
 */
import { COMMIT_JOKES } from "../fun/commit-jokes.ts";
import { REPLIES, commitReply, projectReply } from "./commands.ts";
import type { ChatUser, CommandName, ParsedCommand } from "./commands.ts";
import type { FeedbackStore } from "./feedback.ts";
import type { Side } from "./coins.ts";

export const COMMAND_COOLDOWN_MS = 30_000;
export const USER_COOLDOWN_MS = 20_000;
export const CHEER_COOLDOWN_MS = 10_000;
export const ATTACK_COOLDOWN_MS = 10_000;
export const ATTACK_GLOBAL_MS = 1_000;
export const NOTED_COOLDOWN_MS = 60_000;
export const GREET_COOLDOWN_MS = 120_000;
export const COINS_USER_MS = 30_000;
export const COINS_GLOBAL_MS = 3_000;
export const TOP_GLOBAL_MS = 60_000;
export const BET_REPLY_MS = 15_000;
export const BET_HINT_MS = 60_000;
export const MAX_SEEN = 5000;
export const RECENT_JOKES = 10;

/** What the responder needs from the herald. */
export interface ReplyPort {
  say(message: string): void;
  /** The project of the most recent released session or tool event, if any. */
  readonly currentProject: { label: string; repo: string | null } | null;
  /** The last PR line the herald announced. */
  readonly lastPrLine: string | null;
}

/** What the responder needs from the guild coins. */
export interface CoinsView {
  bet(id: string, login: string, side: Side): "none" | "poor" | { first: boolean; green: number; red: number; project: string };
  balance(id: string, login: string): number;
  top(n: number): { login: string; coins: number }[];
  safeLogin(login: string): string | null;
}

/** What the responder tells the statistic: fixed command names and counts only. */
export interface ResponderStats {
  command(name: string): void;
  greeting(lurker: boolean): void;
}

export interface ResponderOptions {
  stats?: ResponderStats;
  /** Guild coins; without them `!bet`, `!coins` and `!top` do nothing. */
  coins?: CoinsView | null;
  /** A bet landed: counts per side for the project (rule 37). Never names. */
  tally?: (project: string, green: number, red: number) => void;
  allow: readonly CommandName[];
  herald: ReplyPort;
  isPaused: () => boolean;
  /** Emits `viewer.cheered` to the sinks. */
  cheer: () => void;
  /** Emits `viewer.attacked` to the sinks; gets the id of the viewer, which stays inside the app (rule 41). */
  attack: (userId: string) => void;
  /** A bet landed: the viewer's id and side, for the apprentice's coin throw (rule 41). Never leaves the app. */
  viewerBet?: (userId: string, side: "green" | "red") => void;
  feedback: FeedbackStore;
  /** Greet each new chatter once per run. Default false. */
  greet?: boolean;
  /** Chatters that are never greeted (the broadcaster, the bot account). */
  ignoreIds?: readonly string[];
  /** Source of randomness in [0, 1), for tests. */
  random?: () => number;
  /** The `!commit` pool, for tests. */
  jokes?: readonly string[];
  now?: () => number;
  /** Status-only warnings, never viewer text. */
  warn?: (line: string) => void;
}

export class Responder {
  readonly #o: ResponderOptions;
  readonly #allow: Set<CommandName>;
  readonly #now: () => number;
  readonly #byCommand = new Map<CommandName, number>();
  readonly #byUser = new Map<string, number>();
  #lastCheer = -Infinity;
  #lastAttack = -Infinity;
  #lastNoted = -Infinity;
  #lastCoins = -Infinity;
  #lastTop = -Infinity;
  #lastBetReply = -Infinity;
  #lastHint = -Infinity;
  readonly #coinsByUser = new Map<string, number>();
  #warned = false;
  /** Chatter ids already greeted (or counted as greeted), oldest first. */
  readonly #seen = new Set<string>();
  #lastGreet = -Infinity;
  #recentJokes: string[] = [];

  constructor(o: ResponderOptions) {
    this.#o = o;
    this.#allow = new Set(o.allow);
    this.#now = o.now ?? Date.now;
  }

  /**
   * Every chat message goes through here, command or not. The viewer's text
   * and login are not kept: only the id is remembered, in memory.
   */
  onMessage(user: ChatUser, cmd: ParsedCommand | null): void {
    if (cmd) this.handle(cmd);
    if (!this.#o.greet || this.#seen.has(user.id) || this.#o.ignoreIds?.includes(user.id)) return;
    // Someone who asks for help or the explanation already gets one.
    if (cmd && (cmd.name === "help" || cmd.name === "about")) return this.#markSeen(user.id);
    if (this.#o.isPaused()) return; // stays unwelcomed
    this.#welcome(user.id);
  }

  /** One greeting per 120 s; anyone else in that window counts as greeted. */
  #welcome(id: string, lurker = false): void {
    const now = this.#now();
    if (now - this.#lastGreet >= GREET_COOLDOWN_MS) {
      this.#lastGreet = now;
      this.#o.herald.say(REPLIES.greet);
      this.#o.stats?.greeting(lurker);
    }
    this.#markSeen(id);
  }

  /**
   * The chatter list from Twitch (silent viewers included). The first list after
   * the start is only remembered. Later, unknown ids are greeted like first
   * messages: not while paused (they stay unwelcomed), never the ignored ids.
   */
  onPresent(ids: readonly string[], first: boolean): void {
    if (!this.#o.greet) return;
    for (const id of ids) {
      if (this.#seen.has(id) || this.#o.ignoreIds?.includes(id)) continue;
      if (first) this.#markSeen(id);
      else if (this.#o.isPaused()) return;
      else this.#welcome(id, true);
    }
  }

  /** A random joke that is not among the last 10 (unless the pool is that small). */
  #pickJoke(): string {
    const pool = this.#o.jokes ?? COMMIT_JOKES;
    let fresh = pool.filter((j) => !this.#recentJokes.includes(j));
    if (fresh.length === 0) fresh = pool.filter((j) => j !== this.#recentJokes.at(-1));
    if (fresh.length === 0) fresh = [...pool];
    const r = (this.#o.random ?? Math.random)();
    const joke = fresh[Math.min(fresh.length - 1, Math.max(0, Math.floor(r * fresh.length)))]!;
    this.#recentJokes.push(joke);
    if (this.#recentJokes.length > RECENT_JOKES) this.#recentJokes.shift();
    return joke;
  }

  #markSeen(id: string): void {
    this.#seen.add(id);
    if (this.#seen.size > MAX_SEEN) this.#seen.delete(this.#seen.values().next().value!);
  }

  handle(cmd: ParsedCommand): void {
    if (!this.#allow.has(cmd.name)) return;
    this.#o.stats?.command(cmd.name); // asked, whether or not a cooldown then drops it
    const now = this.#now();
    if (cmd.name === "bet" || cmd.name === "coins" || cmd.name === "top") return this.#coin(cmd, now);
    const lastUser = this.#byUser.get(cmd.user.id);
    const userCooldown = cmd.name === "attack" ? ATTACK_COOLDOWN_MS : USER_COOLDOWN_MS;
    if (lastUser !== undefined && now - lastUser < userCooldown) return;
    const paused = this.#o.isPaused();

    if (cmd.name === "cheer") {
      if (paused || now - this.#lastCheer < CHEER_COOLDOWN_MS) return;
      this.#lastCheer = now;
      this.#markUser(cmd.user.id, now);
      this.#o.cheer();
      return;
    }

    if (cmd.name === "attack") {
      // Silent: no reply. At most one per second overall, extras are dropped.
      if (paused || now - this.#lastAttack < ATTACK_GLOBAL_MS) return;
      this.#lastAttack = now;
      this.#markUser(cmd.user.id, now);
      this.#o.attack(cmd.user.id);
      return;
    }

    if (cmd.name === "feedback") {
      if (cmd.arg === "") return;
      this.#markUser(cmd.user.id, now);
      try {
        this.#o.feedback.add(now, cmd.user.login || cmd.user.id, cmd.arg);
      } catch {
        if (!this.#warned) {
          this.#warned = true;
          (this.#o.warn ?? (() => {}))("chat: feedback file could not be written");
        }
        return;
      }
      if (!paused && now - this.#lastNoted >= NOTED_COOLDOWN_MS) {
        this.#lastNoted = now;
        this.#o.herald.say(REPLIES.noted);
      }
      return;
    }

    const last = this.#byCommand.get(cmd.name);
    if (last !== undefined && now - last < COMMAND_COOLDOWN_MS) return;
    this.#byCommand.set(cmd.name, now);
    this.#markUser(cmd.user.id, now);

    if (cmd.name === "help" || cmd.name === "about") {
      this.#o.herald.say(REPLIES[cmd.name]);
    } else if (paused) {
      this.#o.herald.say(REPLIES.resting);
    } else if (cmd.name === "commit") {
      this.#o.herald.say(commitReply(this.#pickJoke()));
    } else if (cmd.name === "project") {
      const p = this.#o.herald.currentProject;
      this.#o.herald.say(p && p.repo ? projectReply(p.label, p.repo) : REPLIES.quiet);
    } else {
      this.#o.herald.say(this.#o.herald.lastPrLine ?? REPLIES.noPr);
    }
  }

  /** `!bet`, `!coins`, `!top`: their own limits, replies are fixed text, numbers and validated logins. */
  #coin(cmd: ParsedCommand, now: number): void {
    const coins = this.#o.coins;
    if (!coins || this.#o.isPaused()) return;
    const say = (m: string): void => this.#o.herald.say(m);
    if (cmd.name === "bet") {
      if (cmd.arg !== "green" && cmd.arg !== "red") return;
      const r = coins.bet(cmd.user.id, cmd.user.login, cmd.arg);
      if (r === "poor") return;
      if (r === "none") {
        if (now - this.#lastHint < BET_HINT_MS) return;
        this.#lastHint = now;
        say(REPLIES.noTrial);
        return;
      }
      this.#o.tally?.(r.project, r.green, r.red);
      this.#o.viewerBet?.(cmd.user.id, cmd.arg);
      if (!r.first || now - this.#lastBetReply < BET_REPLY_MS) return;
      this.#lastBetReply = now;
      say(`Bets are in: ${r.green} for green, ${r.red} for red.`);
    } else if (cmd.name === "coins") {
      const last = this.#coinsByUser.get(cmd.user.id);
      if ((last !== undefined && now - last < COINS_USER_MS) || now - this.#lastCoins < COINS_GLOBAL_MS) return;
      this.#lastCoins = now;
      this.#coinsByUser.set(cmd.user.id, now);
      if (this.#coinsByUser.size > 500) {
        for (const [k, t] of this.#coinsByUser) if (now - t >= COINS_USER_MS) this.#coinsByUser.delete(k);
      }
      const n = coins.balance(cmd.user.id, cmd.user.login);
      const login = coins.safeLogin(cmd.user.login);
      say(login === null ? `You have ${n} coins` : `@${login} has ${n} coins`);
    } else {
      if (now - this.#lastTop < TOP_GLOBAL_MS) return;
      this.#lastTop = now;
      const rows = coins.top(3);
      if (rows.length === 0) return;
      say(`🏅 Top of the guild: ${rows.map((r) => `${coins.safeLogin(r.login) ?? "a guild member"} ${r.coins}`).join(" · ")}`);
    }
  }

  #markUser(id: string, now: number): void {
    this.#byUser.set(id, now);
    if (this.#byUser.size > 500) {
      for (const [k, t] of this.#byUser) if (now - t >= USER_COOLDOWN_MS) this.#byUser.delete(k);
    }
  }
}
