/**
 * Every English text the stage produces. Besides these, the scene may show
 * only event fields (file, title, branch, number, count) and the project
 * label and goals from the snapshot.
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

export const strings = {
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
  paused: "The stream is paused",
  /** Aufschrift am Karren / an der Truhe. */
  cartCommits: (count: number): string => `${count} ${count === 1 ? "commit" : "commits"}`,
  prLabel: (number: number): string => `PR #${number}`,
  /** Result cards (rules 20, 21). The recap reuses `counters` for its labels. */
  card: { merged: "Quest complete", failed: "Trial failed", recap: "The story so far" },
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
