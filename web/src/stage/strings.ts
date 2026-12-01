/**
 * Every English text the stage produces. Besides these, the scene may show
 * only event fields (file, title, branch, number, count) and the project
 * label and goals from the snapshot.
 */
export const strings = {
  counters: { deeds: "Deeds", agents: "Agents", commits: "Commits", prs: "PRs" },
  /** Name tag of a lead whose model is not known yet. */
  lead: "Lead",
  joined: (name: string): string => `${name} joined the guild`,
  finishedOk: (name: string): string => `${name} finished the task`,
  finishedFail: (name: string): string => `${name} gave up the task`,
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

/** "HH:MM" in UTC from epoch milliseconds. Deterministic, no locale APIs. */
export function clock(ts: number): string {
  const minutes = Math.floor(ts / 60000);
  const hh = Math.floor(minutes / 60) % 24;
  const mm = minutes % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}
