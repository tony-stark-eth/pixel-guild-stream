/**
 * The contract between the stage (what happens) and the painters (how it
 * looks). Owned by the lead; change it only on purpose.
 *
 * A FrameView is a plain value. Painters must be pure: the same FrameView
 * gives the same picture. No Date.now(), no unseeded Math.random() in a
 * painter; use `FrameView.t` and the `phase` / `age` fields.
 *
 * All coordinates are logical pixels on the 640×360 canvas (see layout.ts).
 * A figure's (x, y) is the point between its feet.
 */
import type { AgentKind, ModelFamily, ToolKind } from "../../src/events.ts";

export type StationId =
  | "door" // left arch: agents arrive and leave here
  | "library" // read, search
  | "board" // quest board: orders and goals
  | "desk" // guild master's desk: delegate, message, reports
  | "table" // long table: idle agents sit here; "other" tools
  | "forge" // write
  | "kitchen" // run, build, container (alchemy kitchen)
  | "yard" // test (training dummy)
  | "tower" // web (raven window, crystal ball)
  | "gate"; // git, commits, PRs (cart and chest)

/** What a figure holds. Follows the current work, not the model. */
export type ItemId =
  | "book" // read
  | "lens" // search
  | "hammer" // write
  | "sword" // test
  | "flask" // run
  | "wrench" // build
  | "crate" // container
  | "spyglass" // web
  | "parcel" // git
  | "scroll" // delegate, message, a fresh assignment
  | "quill"; // other

export type Pose =
  | "stand"
  | "walk"
  | "work" // uses the item at a station
  | "sit" // idle at the table
  | "think" // hand on chin; the bubble is drawn by the overlay painter
  | "carry" // walks while holding the item up (scroll, parcel)
  | "cheer" // CI green, PR merged
  | "meditate" // lead during context compaction
  | "sleep"; // rule 27: idle session or long rest; head down, slow breathing

export interface FigureLook {
  /** Tunic colour. */
  model: ModelFamily;
  /** Hat. "lead" is the guild master, a figure of its own. */
  kind: AgentKind;
  /** 0..7, derived from the agent number: skin, hair, small hat variation. */
  variant: number;
}

export type Bubble =
  | { kind: "think" }
  /** A tracked file name from the public repository. Never free text. */
  | { kind: "file"; text: string }
  /** Rule 27: a dream while asleep, a fixed phrase from strings.ts, drawn as a cloud with "z". */
  | { kind: "dream"; text: string }
  /** Rule 28: an empty, cracked mana flask over the exhausted lead. No text. */
  | { kind: "mana" }
  /** One of the fixed phrases in web/src/stage/strings.ts (rule 25). Never text from an event. */
  | { kind: "say"; text: string }
  | { kind: "ok" }
  | { kind: "fail" };

export interface ActorView {
  /** Stable key, `${session}/${agent}`. Not shown. */
  id: string;
  /** Name tag: a guild name from the fixed lists (rule 25), e.g. "Scout Mira"; for the lead "Guildmaster". */
  label: string;
  lead: boolean;
  look: FigureLook;
  x: number;
  y: number;
  facing: -1 | 1;
  pose: Pose;
  /** 0..1, loops while the pose lasts. Drives the animation frame. */
  phase: number;
  item: ItemId | null;
  bubble: Bubble | null;
  /** 0..1, fades figures in and out at the door. */
  alpha: number;
  /** Shared hall (rule 26): index of the figure's project in `hud.roster`. Painted as scarf and tag colour. */
  team?: number;
  /**
   * Rule 30: 0..1, opacity of the name tag. Absent means 1. Tags fade after about
   * 8 s without action and return while the figure acts, walks or has a bubble.
   * Lead tags never fade.
   */
  tagAlpha?: number;
}

/** One-shot happenings. `age` is seconds since the effect began. */
export type EffectView =
  /** CI green: banners unroll, confetti. Lasts 4 s. */
  | { kind: "fanfare"; age: number }
  /** CI red: the alarm bell swings, a red tint pulses. Lasts 4 s. */
  | { kind: "alarm"; age: number }
  /** PR merged: the chest at the gate opens, a result card rises. Lasts 6 s. */
  | { kind: "chest"; age: number; label: string }
  /** Commits pushed or PR opened: the cart rolls out through the gate. Lasts 5 s. */
  | { kind: "cart"; age: number; label: string }
  /** A human gave an order: a sealed scroll flies from the door to the board. Lasts 2 s. */
  | { kind: "order"; age: number }
  /** A message: a paper bird flies an arc from sender to recipient. Lasts 1.5 s. */
  | { kind: "courier"; age: number; fromX: number; fromY: number; toX: number; toY: number }
  /** A puff where a figure appeared or left. Lasts 0.6 s. */
  | { kind: "poof"; age: number; x: number; y: number }
  /** Rule 32: the doors at the left arch swing open and warm light falls in. Lasts 2.5 s. */
  | { kind: "doors"; age: number };

export const EFFECT_SECONDS: Record<EffectView["kind"], number> = {
  fanfare: 4,
  alarm: 4,
  chest: 6,
  cart: 5,
  order: 2,
  courier: 1.5,
  poof: 0.6,
  doors: 2.5,
};

export interface StationView {
  /** Figures working at the station right now (drawn ones). */
  active: number;
  /** Agents that belong here but are not drawn. Shown as "+N" on the sign. */
  overflow: number;
}

export interface HallView {
  /** Theme from the config, e.g. "forge". Unknown themes fall back to "forge". */
  theme: string;
  stations: Record<StationId, StationView>;
  /** PRs merged since the renderer started. The wall shows up to 12 trophies. */
  trophies: number;
  /** Order notes pinned to the board, 0..6. */
  notes: number;
  /** Session idle: torches low, the fire glows. */
  idle: boolean;
  /**
   * 0..1. 0 is the lit working hall; 1 is deep night: moon and stars in the
   * windows, torches down to embers, the fire as the main light. Rises slowly
   * while the hall is idle and falls back within seconds when work resumes.
   */
  night: number;
  /**
   * Rule 29: the guild is on a break ("break" = gate paused, "away" = offline). Absent while live.
   * Rule 32: "closing" = `gate.paused` with reason "closing" (end of the day): "Closed for today" sign, chronicle card.
   */
  pause?: "break" | "away" | "closing";
  /**
   * Rule 32: 0..1, how far the candles are snuffed after a "closing" pause began.
   * 0 (or absent) is the break lighting of rule 29; 1 is nearly dark.
   */
  dim?: number;
}

/**
 * House residents: they live in the hall and make it feel inhabited when no
 * agent works. They stand for nothing in a session: no name tag, no item, no
 * counter, no ticker line.
 */
export type CritterKind =
  | "cat" // always there; naps by the fire while the hall is busy
  | "wisp" // a small broom spirit; sweeps the floor while the hall is idle
  | "owl"; // sits in the tower window at night

export type CritterPose = "walk" | "sit" | "sleep" | "sweep" | "look";

export interface CritterView {
  /** Stable key. Not shown. */
  id: string;
  kind: CritterKind;
  /** Point between the feet, like a figure. */
  x: number;
  y: number;
  facing: -1 | 1;
  pose: CritterPose;
  /** 0..1, loops while the pose lasts. */
  phase: number;
  /** 0..1, fades in and out. */
  alpha: number;
}

/**
 * A large card on the text layer. At most one at a time.
 *
 * `heading` and the stat labels are fixed words from stage/strings.ts.
 * `title` is a pull request title from the public repository (already
 * sanitised by the event core); nothing else may go there.
 */
export interface CardView {
  kind:
    | "merged" // PR merged: the big moment. 8 s.
    | "failed" // CI red. 6 s.
    | "recap" // idle hall: what happened so far. 10 s.
    | "chronicle"; // rule 32: chronicle of the day while the guild is away. Stays for the whole pause.
  /** Seconds since the card appeared. */
  age: number;
  /** How long it stays in total, including 0.4 s in and 0.6 s out. */
  seconds: number;
  heading: string;
  /** e.g. "#42 Add the card scanner". At most 60 characters. */
  title?: string;
  /** At most 4, e.g. { label: "added", value: "+120" }. */
  stats: { label: string; value: string }[];
  /** Rule 32: up to 2 short fixed-label lines instead of `title`, e.g. "Busiest hall: kern". */
  lines?: string[];
  /** Shared hall (rule 26): the project the card is about. */
  team?: number;
}

export type LinkStatus = "live" | "demo" | "paused" | "offline";

export interface TickerLine {
  /** "HH:MM" */
  time: string;
  text: string;
  tone: "plain" | "good" | "bad";
  /** Shared hall (rule 26): the project the line is about, painted as a coloured dot. */
  team?: number;
}

/** Number of team colours the painters know. A seventh project reuses colour 0. */
export const TEAM_COLOURS = 6;

/** One project in the shared hall (rule 26). */
export interface RosterEntry {
  /** 0..TEAM_COLOURS-1, the colour index used by `ActorView.team`. */
  team: number;
  /** Project label from the config file. */
  label: string;
  /** Rule 30: short name (`ProjectInfo.short`, at most 12 characters). The strip uses `short ?? label`. */
  short?: string;
  /** Activity light: 0 quiet, 1 some, 2 busy, 3 very busy. */
  level: 0 | 1 | 2 | 3;
  /** Agents of this project now in the hall, leads included. */
  agents: number;
}

export interface HudView {
  /** Project label and goals: text from the config file. */
  title: string;
  goals: { text: string; due?: string }[];
  status: LinkStatus;
  /** Stream delay in seconds, when the snapshot told us. */
  delaySeconds?: number;
  /** Newest first, at most 3. */
  ticker: TickerLine[];
  /** Exactly 4 entries. */
  counters: { label: string; value: number }[];
  /** Agents that are present but not drawn. */
  crowd: number;
  /** Shared hall (rule 26): every project, in team order. Absent in a single-project hall. */
  roster?: RosterEntry[];
}

export interface FrameView {
  /** Seconds since the stage started. Drives ambient animation (fire, torches). */
  t: number;
  hall: HallView;
  /** Unsorted. The compositor sorts by y. */
  actors: ActorView[];
  /** Unsorted. Drawn with the figures, sorted by y. */
  critters: CritterView[];
  effects: EffectView[];
  card: CardView | null;
  hud: HudView;
  /**
   * 0..1, how far the curtain is closed while the director changes halls.
   * Covers the hall and its labels, not the HUD. Absent means open.
   */
  curtain?: number;
}

/** Which item belongs to which kind of work. */
export const ITEM_FOR_TOOL: Record<ToolKind, ItemId> = {
  read: "book",
  search: "lens",
  write: "hammer",
  test: "sword",
  run: "flask",
  build: "wrench",
  container: "crate",
  web: "spyglass",
  git: "parcel",
  delegate: "scroll",
  message: "scroll",
  other: "quill",
};

export const STATION_FOR_TOOL: Record<ToolKind, StationId> = {
  read: "library",
  search: "library",
  write: "forge",
  test: "yard",
  run: "kitchen",
  build: "kitchen",
  container: "kitchen",
  web: "tower",
  git: "gate",
  delegate: "desk",
  message: "desk",
  other: "table",
};

/**
 * Painter entry points. Each art module exports exactly these names; the
 * compositor (web/src/main.ts) calls them in this order on every frame:
 *
 *   world layer (640×360, scaled up without smoothing):
 *     drawHallBack(ctx, hall, t)            web/src/hall/hall.ts
 *     drawFigure(ctx, actor)  for each, by y web/src/art/figures.ts
 *     drawCritter(ctx, critter)  same y sort web/src/art/critters.ts
 *     drawHallFront(ctx, hall, t)           web/src/hall/hall.ts
 *     drawEffects(ctx, effects, hall, t)    web/src/hall/effects.ts
 *   overlay layer (output resolution, crisp text; coordinates × scale):
 *     drawOverlays(ctx, actors, hall, scale) web/src/hud/overlays.ts  (name tags, bubbles, station signs)
 *     drawCard(ctx, card, t, scale)          web/src/hud/cards.ts     (large result card; before the HUD)
 *     drawHud(ctx, hud, t, scale)            web/src/hud/hud.ts       (title, ticker, counters, pause curtain)
 */
export type Ctx = CanvasRenderingContext2D;
export type DrawFigure = (ctx: Ctx, actor: ActorView) => void;
export type DrawHall = (ctx: Ctx, hall: HallView, t: number) => void;
export type DrawEffects = (ctx: Ctx, effects: readonly EffectView[], hall: HallView, t: number) => void;
export type DrawOverlays = (ctx: Ctx, actors: readonly ActorView[], hall: HallView, scale: number) => void;
export type DrawCritter = (ctx: Ctx, critter: CritterView) => void;
export type DrawCard = (ctx: Ctx, card: CardView, t: number, scale: number) => void;
export type DrawHud = (ctx: Ctx, hud: HudView, t: number, scale: number) => void;
