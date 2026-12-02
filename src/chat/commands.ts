/**
 * Chat commands, pure: no I/O, no state. Only a message whose trimmed text
 * starts with `!` is looked at; everything else yields null and is forgotten.
 * Every reply text is fixed here. A reply never echoes viewer text.
 */

export const COMMAND_NAMES = ["help", "about", "project", "pr", "commit", "cheer", "attack", "feedback", "bet", "coins", "top"] as const;
export type CommandName = (typeof COMMAND_NAMES)[number];

export interface ChatUser {
  id: string;
  login: string;
}

export interface ParsedCommand {
  name: CommandName;
  /** `feedback`: sanitised, at most 300 characters. `bet`: `green` or `red`. Possibly empty. */
  arg: string;
  user: ChatUser;
}

export const FEEDBACK_MAX = 300;

/** Format characters, the combining grapheme joiner and the Unicode tag block (all invisible). */
const INVISIBLE = /[\p{Cf}\u034f\u{E0000}-\u{E007F}]/gu;

export const REPLIES = {
  help: "📯 Commands: !about · !project · !pr · !commit · !cheer · !attack · !feedback <your idea> · !bet green|red · !coins · !top",
  about:
    "🏰 A live view of AI coding agents at work. The wizard is the lead (Claude), the helpers are its sub-agents. Tools become props: books = reading, hammer = writing code, sword = tests. Nothing private is shown. Voice: ElevenLabs. Code: github.com/tony-stark-eth/pixel-guild-stream",
  greet:
    "👋 Welcome to the guild hall! AI agents (Claude Code) build real software here, live. Each figure is one agent. Try !about · !project · !pr · !commit · !cheer · !attack · !feedback <your idea> · !bet · !coins · !top",
  quiet: "🛠 The hall is quiet right now.",
  noPr: "📜 No quest announced yet.",
  resting: "⏸ The guild is resting.",
  noted: "🙏 Noted, thank you.",
  noTrial: "No trial running right now. Wait for the next push!",
} as const;

export function commitReply(joke: string): string {
  return `🎲 ${joke}`;
}

export function projectReply(label: string, repo: string): string {
  return `🛠 Now in the hall: ${label} · https://github.com/${repo}`;
}

/** Control and format characters out, whitespace collapsed, cut to 300 characters. */
export function cleanFeedback(text: string): string {
  const flat = text
    .replace(INVISIBLE, "")
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return Array.from(flat).slice(0, FEEDBACK_MAX).join("").trim();
}

export function parseCommand(text: string, user: ChatUser): ParsedCommand | null {
  // Invisible format characters (Twitch pads repeated messages with them) do not count.
  const t = text.replace(INVISIBLE, "").trim();
  if (!t.startsWith("!")) return null;
  const space = t.search(/\s/);
  const word = (space === -1 ? t : t.slice(0, space)).slice(1).toLowerCase();
  const name = COMMAND_NAMES.find((n) => n === word);
  if (!name) return null;
  const rest = space === -1 ? "" : t.slice(space);
  let arg = "";
  if (name === "feedback") arg = cleanFeedback(rest);
  else if (name === "bet") {
    const side = rest.trim().split(/\s+/)[0]?.toLowerCase();
    if (side === "green" || side === "red") arg = side;
  }
  return { name, arg, user };
}
