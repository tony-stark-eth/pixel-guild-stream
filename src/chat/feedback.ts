/**
 * `<state dir>/feedback.ndjson`: one JSON line per viewer idea, `{ts, user, text}`.
 * Private file (mode 0600), capped at 2000 lines. The text is never logged.
 */
import fs from "node:fs";
import path from "node:path";

export const FEEDBACK_MAX_LINES = 2000;

export interface FeedbackFs {
  /** Number of lines in the file; 0 when it does not exist. */
  countLines(file: string): number;
  append(file: string, text: string): void;
}

export const nodeFeedbackFs: FeedbackFs = {
  countLines(file) {
    try {
      const text = fs.readFileSync(file, "utf8");
      return text === "" ? 0 : text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
    } catch {
      return 0;
    }
  },
  append(file, text) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, text, { mode: 0o600 });
  },
};

export class FeedbackStore {
  readonly #file: string;
  readonly #io: FeedbackFs;
  #count: number | null = null;

  constructor(stateDir: string, io: FeedbackFs = nodeFeedbackFs) {
    this.#file = path.join(stateDir, "feedback.ndjson");
    this.#io = io;
  }

  /** True when the line was written. Throws on I/O errors (the caller must not log the text). */
  add(ts: number, user: string, text: string): boolean {
    this.#count ??= this.#io.countLines(this.#file);
    if (this.#count >= FEEDBACK_MAX_LINES) return false;
    this.#io.append(this.#file, JSON.stringify({ ts, user, text }) + "\n");
    this.#count++;
    return true;
  }
}
