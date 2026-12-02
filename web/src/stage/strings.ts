/**
 * Every English text the stage produces. Besides these, the scene may show
 * only event fields (file, title, branch, number, count) and the project
 * label and goals from the snapshot.
 * Exception: the commit jokes of `src/fun/commit-jokes.ts` (`COMMIT_JOKES_SHORT`) may
 * appear in speech bubbles (rule 25).
 */
/** Rule 25: class by agent kind; unknown kinds are Helpers. */
export const CLASS_BY_KIND: Record<string, string> = {
  explore: "Scout",
  fetch: "Courier",
  general: "Artisan",
  custom: "Adept",
};
export const CLASS_UNKNOWN = "Helper";

/** Short fantasy names, at most 7 characters, all different. */
export const NAMES: readonly string[] = [
  "Mira", "Tobin", "Elsa", "Garrick", "Lyra", "Fenn", "Odo", "Wren", "Brin", "Kest",
  "Ysolde", "Hobb", "Pip", "Tam", "Nell", "Orla", "Dunn", "Cato", "Ivo", "Sable",
  "Jory", "Maeve", "Rook", "Thane", "Una", "Veld", "Willa", "Zora", "Alder", "Bram",
  "Cass", "Dara", "Edda", "Finch", "Gwen", "Hale", "Isla", "Joss", "Kiri", "Lorn",
  "Mott", "Nyx", "Perrin", "Quill", "Rhea", "Sorrel", "Tess", "Ulric", "Vesna", "Wick",
];

/** Speech bubbles, at most 22 characters each. Picked with the stage random numbers. */
export const SAY = {
  tool: {
    read: ["Reading the scrolls", "Into the archives", "Studying the tomes"],
    search: ["Seeking answers", "Hunting for clues", "Where is it...?"],
    write: ["Forging code", "Hammering it out", "Shaping the iron"],
    test: ["To the trials!", "Testing my mettle", "Face the dummy!"],
    run: ["Brewing a batch", "Stirring the pot", "Mixing it up"],
    build: ["Building it up", "Assembling parts", "Raising the walls"],
    container: ["Packing the crates", "Loading the cargo", "Stacking crates"],
    web: ["Asking the ravens", "Gazing afar", "Watching the skies"],
    git: ["Parcel for the gate", "Sending it on", "Off to the gate"],
    delegate: ["Handing out orders", "Sharing the work", "Who takes this?"],
    message: ["Sending word", "A word for you", "Passing a note"],
    other: ["Quill and ink", "Taking notes", "Writing it down"],
  },
  thought: ["Hmm...", "What if...", "Aha!", "Let me see...", "Perhaps..."],
  greeting: ["Reporting in!", "At your service!", "Here I am!", "Ready for duty!"],
  leadDelegates: ["I need a hand!", "Who is free?", "To work, everyone!"],
  message: ["A message!", "Word arrives!", "Mail for me!"],
} as const;

/** Rule 27: what sleeping figures dream of. At most 22 characters each, at least 20 of them. */
export const DREAMS: readonly string[] = [
  "green CI forever",
  "conflict-free merges",
  "infinite context",
  "zero flaky tests",
  "a dragon made of YAML",
  "tabs = spaces. Peace.",
  "bugs fixing themselves",
  "coffee that never ends",
  "semicolons everywhere",
  "a PR approved at once",
  "docs that are true",
  "a cat on the keyboard",
  "0 TODOs left",
  "the build is fast",
  "rubber duck wisdom",
  "a quiet pager",
  "a perfect refactor",
  "unlimited tokens",
  "tests pass first try",
  "a legacy code dragon",
  "snacks in the pantry",
  "a clean git history",
  "calm Friday deploys",
  "regex that just works",
  "a friendly linter",
];

/** Rule 28: what the exhausted lead mumbles. At most 22 characters each. */
export const MANA_SAYS: readonly string[] = ["Out of mana...", "Need a potion", "Five more minutes", "Zzz... recharging", "The flask is dry"];

export const strings = {
  exhausted: (label: string): string => `${label} ran out of mana`,
  recharged: (label: string): string => `${label} is back with full mana`,
  counters: { deeds: "Deeds", agents: "Agents", commits: "Commits", prs: "PRs" },
  /** HUD title of the shared hall (rule 26). */
  title: "Adventurers' Guild",
  /** Name tag of a lead without a project label (rule 25). */
  lead: "Guildmaster",
  joined: (name: string): string => `${name} joined the guild`,
  finishedOk: (name: string): string => `${name} finished the task`,
  finishedFail: (name: string): string => `${name} gave up the task`,
  /** Ticker: name with the model as rank, e.g. "Scout Mira (Sonnet)". */
  rank: (label: string, model: string): string =>
    model === "other" ? label : `${label} (${model.charAt(0).toUpperCase()}${model.slice(1)})`,
  working: (name: string, file: string): string => `${name} works on ${file}`,
  order: "A new order arrived",
  compacted: "The guild master is meditating",
  pushed: (count: number, branch?: string): string =>
    `${count} ${count === 1 ? "commit" : "commits"} pushed${branch ? ` to ${branch}` : ""}`,
  prOpened: (number: number, title?: string): string => `PR #${number} opened${title ? `: ${title}` : ""}`,
  prMerged: (number: number, title?: string): string => `PR #${number} merged${title ? `: ${title}` : ""}`,
  ciOk: "CI passed",
  ciFail: "CI failed",
  paused: "The guild is on a short break",
  /** Rule 32: ticker line while closed for the day. */
  closed: "The guild closes its doors for today",
  /** Rule 29: the sign on the quest board while the hall is paused or offline. */
  pauseSign: {
    break: { title: "Short break", sub: "The guild returns soon" },
    away: { title: "Be right back", sub: "The guild returns soon" },
    closing: { title: "Closed for today", sub: "See you tomorrow" },
  },
  /** Aufschrift am Karren / an der Truhe. */
  cartCommits: (count: number): string => `${count} ${count === 1 ? "commit" : "commits"}`,
  prLabel: (number: number): string => `PR #${number}`,
  /** Result cards (rules 20, 21). The recap reuses `counters` for its labels. */
  card: { merged: "Quest complete", failed: "Trial failed", recap: "The story so far", chronicle: "Chronicle of the day", loot: "Bug demon slain", raid: "Daily raid complete" },
  /** Rule 33: ticker lines for the demon (the label comes from the config) and the pop over a viewer's blow. */
  /** Rule 43: the explainer card: a title and three lines with an icon each, in three variants that take turns. Fixed texts. */
  explain: {
    variants: [
      {
        title: "What am I watching?",
        lines: [
          { icon: "agent", text: "Every figure is a real AI coding agent" },
          { icon: "hammer", text: "They are building real software right now" },
          { icon: "ritual", text: "Pushes become rituals. !bet green or !bet red" },
        ],
      },
      {
        title: "Where the work happens",
        lines: [
          { icon: "book", text: "Library: reading code. Forge: writing code" },
          { icon: "flask", text: "Alchemy: running commands. Training: tests" },
          { icon: "bird", text: "Ravens: web lookups. Quests: orders" },
        ],
      },
      {
        title: "Join the guild",
        lines: [
          { icon: "star", text: "!cheer makes the guild cheer" },
          { icon: "bolt", text: "!attack strikes the bug demon" },
          { icon: "coin", text: "!bet green or !bet red on the next CI run" },
        ],
      },
    ],
  },
  /** Rule 42: rare events (fixed templates; the label comes from the config). */
  legendary: (label: string): string => `A legendary find · ${label}`,
  streak: (count: number, label: string): string => `${count} green runs in a row · ${label}`,
  nightShift: (label: string): string => `Night shift · ${label}`,
  /** Rule 37: the ritual (the label comes from the config). */
  ritualBegins: (label: string): string => `Ritual begins · ${label}`,
  /** Rule 33, "the demon grows": ticker lines at 30 min, 60 min and 180 min of red CI (label from the config). */
  demonGrows: (label: string): string => `The demon grows stronger · ${label}`,
  demonCandles: (label: string): string => `The demon steals the candles · ${label}`,
  demonDark: (label: string): string => `The hearth is dying · ${label}`,
  demonRelit: (label: string): string => `The hall is bright again · ${label}`,
  bossArrived: (label: string): string => `Bug demon in ${label}'s hall! !attack to help`,
  bossSlain: (label: string): string => `Bug demon slain in ${label}'s hall`,
  attackPop: "!attack",
  /** Rule 33: loot card plaque label. */
  loot: { gold: "gold" },
  /** Rule 35: ranks by deeds, and the fixed bubble. */
  ranks: ["Novice", "Journeyman", "Adept", "Veteran", "Master"],
  rankUp: (rank: string): string => `Rank up: ${rank}`,
  /** Rule 32: the doors, and the chronicle while the guild is away. */
  doorsOpen: "The doors swing open",
  /** Rule 38: the daily raid. */
  raid: {
    merges: "merges",
    cardTitle: (goal: number): string => `${goal} of ${goal} merges`,
    won: "Daily raid: complete",
    missed: (done: number, goal: number): string => `Daily raid: ${done} of ${goal}`,
  },
  chronicle: {
    prs: "PRs merged",
    deeds: "Deeds",
    commits: "Commits",
    busiest: (label: string): string => `Busiest hall: ${label}`,
    hero: (name: string): string => `Hero of the day: ${name}`,
  },
  /** Rule 31: ticker lines for quiet phases. Fixed English, no session text. */
  tips: {
    commands: ["!help", "!about", "!project", "!pr", "!commit", "!cheer", "!attack", "!feedback"].map((c) => `Chat tip: try ${c}`),
    deeds: (n: number): string => `Number of the day: ${n} ${n === 1 ? "deed" : "deeds"} done`,
    commits: (n: number): string => `Number of the day: ${n} ${n === 1 ? "commit" : "commits"} pushed`,
    prs: (n: number): string => `Number of the day: ${n} ${n === 1 ? "PR" : "PRs"} merged`,
    none: "The guild awaits its first deed",
  },
  stat: { added: "added", removed: "removed", files: "files" },
} as const;

/** Deterministic 32-bit hash (FNV-1a) for names. */
export function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

/** "HH:MM" in UTC from epoch milliseconds. Deterministic, no locale APIs. */
export function clock(ts: number): string {
  const minutes = Math.floor(ts / 60000);
  const hh = Math.floor(minutes / 60) % 24;
  const mm = minutes % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}
