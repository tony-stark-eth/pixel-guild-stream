/**
 * Internal contract between the transcript adapter and the redactor.
 *
 * RawFacts may hold sensitive material (absolute paths, shell commands, real
 * session ids). They live in memory only: never log them, never serialize
 * them, never send them over the socket. Only the redactor consumes them.
 *
 * The adapter builds these from an allowlist of (entry type, field) pairs and
 * drops the parsed line immediately afterwards.
 */

/** Where a fact came from. `agentId` is null for the main loop of a session. */
export interface Origin {
  /** Real session UUID. Internal only. */
  sessionId: string;
  /** Subagent id from the file name `agent-<id>.jsonl`, null for the lead. */
  agentId: string | null;
  /** Absolute project path this transcript belongs to (from the whitelist). */
  projectPath: string;
  /** Epoch ms from the entry's timestamp. */
  ts: number;
}

export type RawFact =
  /** First allowed line of a transcript file, and whenever `cwd` changes. */
  | (Origin & { kind: "seen"; cwd: string; version: string | null })
  /** A turn that a human started (not a tool result, hook or scheduled task). */
  | (Origin & { kind: "human-turn" })
  /** An assistant message; `thinkingMs` when it carried a thinking block. */
  | (Origin & { kind: "assistant"; model: string | null; thinkingMs: number | null })
  | (Origin & {
      kind: "tool-use";
      toolUseId: string;
      /** Tool name as written by the harness, e.g. "Bash", "Read", "mcp__x__y". */
      name: string;
      /** Read/Edit/Write/NotebookEdit: the `file_path` input, as given. */
      filePath?: string;
      /** Bash: the command line. Classified by the redactor, never shown. */
      command?: string;
      /** Agent: requested `subagent_type` and `model`. */
      subagentType?: string;
      subagentModel?: string;
      /** SendMessage: the `to` input, used only to look up a known agent. */
      messageTo?: string;
    })
  | (Origin & { kind: "tool-result"; toolUseId: string; isError: boolean | null })
  /** From `subagents/agent-<id>.meta.json`. `ts` is the file's mtime. */
  | (Origin & {
      kind: "agent-meta";
      agentId: string;
      agentType: string | null;
      model: string | null;
      spawnDepth: number | null;
      toolUseId: string | null;
      parentAgentId: string | null;
    })
  /** A subagent reported back. `ok` is null when the status is not explicit. */
  | (Origin & { kind: "agent-done"; agentId: string; ok: boolean | null })
  | (Origin & { kind: "compacted" })
  /** Rule 28: an assistant entry with `error: "rate_limit"`. */
  | (Origin & { kind: "exhausted" })
  /**
   * A shown session whose lead transcript changed recently, announced without
   * replaying content. `ts` is the file's mtime; `idle` when it is older than
   * the idle threshold.
   */
  | (Origin & { kind: "present"; idle: boolean })
  /** Something the adapter refuses to interpret. Pauses the gate. */
  | {
      kind: "anomaly";
      reason: "unknown-entry-type" | "unknown-version" | "parse-error";
      projectPath: string;
      ts: number;
    };

export type RawFactKind = RawFact["kind"];
