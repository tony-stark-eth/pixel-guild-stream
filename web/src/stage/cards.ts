/**
 * Result cards (rules 20 and 21): at most one at a time, a short queue for
 * the rest. A card title is built only from a merged PR's number and title,
 * or from the number of a PR whose CI failed. No other event text goes here.
 */
import type { CardView } from "../view.ts";
import { strings } from "./strings.ts";

const MERGED_SECONDS = 8;
const FAILED_SECONDS = 6;
const LOOT_SECONDS = 6;
const RECAP_SECONDS = 10;
const RECAP_AFTER = 45;
const RECAP_EVERY = 90;
const RECAP_FADE = 0.6;
const QUEUE_MAX = 3;
const TITLE_MAX = 60;

type Stat = CardView["stats"][number];

interface Card {
  kind: CardView["kind"];
  seconds: number;
  heading: string;
  title?: string;
  stats: Stat[];
  lines?: string[];
  age: number;
  team?: number;
}

/** Shared hall (rule 26): which project a result is about. */
export interface Who {
  team: number;
  label: string;
}

export interface MergedInfo {
  number: number;
  title?: string | undefined;
  additions?: number | undefined;
  deletions?: number | undefined;
  files?: number | undefined;
}

export interface Cards {
  merged(info: MergedInfo, who?: Who): void;
  ciFailed(pr?: number, who?: Who): void;
  /** Rule 33: the bug demon is slain; `gold` is a number, `label` the project label (shared hall). */
  loot(gold: number, who?: Who): void;
  /** `idleSecs` is how long the hall has been at rest (0 while it works). */
  step(dt: number, idle: boolean, idleSecs: number, counters: readonly { label: string; value: number }[]): void;
  clear(): void;
  view(): CardView | null;
}

function cut(text: string): string {
  const chars = [...text];
  return chars.length > TITLE_MAX ? `${chars.slice(0, TITLE_MAX - 1).join("")}…` : text;
}

export function createCards(pace: number): Cards {
  let card: Card | null = null;
  let queue: Card[] = [];
  let nextRecap = RECAP_AFTER / pace;

  function push(c: Card): void {
    if (!card) {
      card = c;
      return;
    }
    if (queue.length >= QUEUE_MAX) return;
    queue.push(c);
    // A result pre-empts a standing recap: it ends within its fade-out.
    if (card.kind === "recap") card.seconds = Math.min(card.seconds, card.age + RECAP_FADE);
  }

  return {
    merged(info, who) {
      const stats: Stat[] = [];
      if (info.additions !== undefined) stats.push({ label: strings.stat.added, value: `+${info.additions}` });
      if (info.deletions !== undefined) stats.push({ label: strings.stat.removed, value: `-${info.deletions}` });
      if (info.files !== undefined) stats.push({ label: strings.stat.files, value: String(info.files) });
      const head = `#${info.number}`;
      push({
        kind: "merged",
        seconds: MERGED_SECONDS,
        heading: who ? `${strings.card.merged} · ${who.label}` : strings.card.merged,
        title: cut(info.title ? `${head} ${info.title}` : head),
        stats,
        age: 0,
        ...(who ? { team: who.team } : {}),
      });
    },
    ciFailed(pr, who) {
      push({
        kind: "failed",
        seconds: FAILED_SECONDS,
        heading: who ? `${strings.card.failed} · ${who.label}` : strings.card.failed,
        ...(pr !== undefined ? { title: cut(strings.prLabel(pr)) } : {}),
        stats: [],
        age: 0,
        ...(who ? { team: who.team } : {}),
      });
    },
    loot(gold, who) {
      push({
        kind: "loot",
        seconds: LOOT_SECONDS,
        heading: strings.card.loot,
        stats: [{ label: strings.loot.gold, value: `+${gold}` }],
        ...(who ? { lines: [cut(who.label)] } : {}),
        age: 0,
        ...(who ? { team: who.team } : {}),
      });
    },
    step(dt, idle, idleSecs, counters) {
      if (card) {
        card.age += dt;
        if (card.age >= card.seconds) card = queue.shift() ?? null;
      }
      if (!idle) {
        nextRecap = RECAP_AFTER / pace;
        return;
      }
      if (!card && queue.length === 0 && idleSecs >= nextRecap && counters.some((c) => c.value > 0)) {
        card = {
          kind: "recap",
          seconds: RECAP_SECONDS,
          heading: strings.card.recap,
          stats: counters.map((c) => ({ label: c.label, value: String(c.value) })),
          age: 0,
        };
        nextRecap = idleSecs + RECAP_EVERY;
      }
    },
    clear() {
      card = null;
      queue = [];
      nextRecap = RECAP_AFTER / pace;
    },
    view() {
      if (!card) return null;
      return {
        kind: card.kind,
        age: Math.min(card.age, card.seconds),
        seconds: card.seconds,
        heading: card.heading,
        ...(card.title !== undefined ? { title: card.title } : {}),
        stats: card.stats.map((s) => ({ ...s })),
        ...(card.lines !== undefined ? { lines: [...card.lines] } : {}),
        ...(card.team !== undefined ? { team: card.team } : {}),
      };
    },
  };
}
