/**
 * The only files the adapter may open. Everything else under a project slug
 * (`memory/`, `tool-results/`, `workflows/`, `custom-title.json`, ...) can hold
 * prompts, credentials or tax data and is never opened.
 */
import { constants } from "node:fs";
import { open, type FileHandle } from "node:fs/promises";
import path from "node:path";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const MAIN = new RegExp(`^(${UUID})\\.jsonl$`, "i");
const SUB = new RegExp(`^(${UUID})/subagents/agent-(a(?:[0-9a-f]{16}|[A-Za-z0-9-]+-[0-9a-f]{16}))\\.(jsonl|meta\\.json)$`, "i");

/** Subagent id: `a` + 16 hex, or `a<name>-<16 hex>`. */
export const AGENT_ID = /^a(?:[0-9a-f]{16}|[A-Za-z0-9-]+-[0-9a-f]{16})$/i;

export type TranscriptKind = "main" | "subagent" | "subagent-meta";

export interface TranscriptRef {
  kind: TranscriptKind;
  sessionId: string;
  /** Null for the lead's own transcript. */
  agentId: string | null;
}

/** Classifies a path relative to a project directory; null = not allowed. */
export function classifyTranscriptPath(relPath: string): TranscriptRef | null {
  if (typeof relPath !== "string" || relPath.includes("\\") || relPath.includes("\0")) return null;
  const main = MAIN.exec(relPath);
  if (main?.[1]) return { kind: "main", sessionId: main[1], agentId: null };
  const sub = SUB.exec(relPath);
  if (sub?.[1] && sub[2] && sub[3]) {
    return {
      kind: sub[3] === "jsonl" ? "subagent" : "subagent-meta",
      sessionId: sub[1],
      agentId: sub[2],
    };
  }
  return null;
}

/** True only for `<uuid>.jsonl`, `<uuid>/subagents/agent-<id>.jsonl` and `.meta.json`. */
export function isTranscriptFile(relPath: string): boolean {
  return classifyTranscriptPath(relPath) !== null;
}

/**
 * The single gate for opening a file. `relPath` is relative to `projectDir`
 * (`<transcriptsDir>/<slug>`). Throws for any path that is not a transcript.
 */
export async function openTranscript(projectDir: string, relPath: string): Promise<FileHandle> {
  if (!isTranscriptFile(relPath)) {
    throw new Error("refusing to open a file that is not a transcript");
  }
  return open(path.join(projectDir, ...relPath.split("/")), constants.O_RDONLY | constants.O_NOFOLLOW);
}
