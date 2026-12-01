/**
 * Pure line parser: one transcript line in, RawFacts out.
 *
 * Allowlist only. Fields read per entry type:
 *   all       type, timestamp, cwd, version
 *   assistant error (only the value "rate_limit"), isApiErrorMessage,
 *             message.model, message.content[].type, thinkingDurationMs,
 *             tool_use: id, name, input.{file_path|notebook_path|command|
 *             subagent_type|model|to} (per tool name, see below)
 *   user      origin.kind, turnOrigin, isMeta, message.content[].type,
 *             tool_result: tool_use_id, is_error;
 *             toolUseResult.{agentId,status} (object form only);
 *             task-notification text: only the <task-id> and <status> tags
 *   system    subtype
 * Everything else (text, thinking text, tool results, prompts, titles,
 * descriptions) is never copied out. The parsed object is dropped on return.
 */
import type { RawFact } from "../raw.ts";
import { AGENT_ID } from "./paths.ts";

/** Lines longer than this are not parsed at all. */
export const MAX_LINE_CHARS = 8 * 1024 * 1024;

export interface ParseContext {
  projectPath: string;
  /** Session id from the file name. */
  sessionId: string;
  /** From the file name `agent-<id>.jsonl`; null for the lead. */
  agentId: string | null;
  /** "major.minor" strings. Empty accepts every version. */
  knownVersions: readonly string[];
  /** Fallback timestamp for entries without a valid one. */
  now?: number;
  /** Mutable per-file state: last cwd a `seen` fact was emitted for. */
  lastCwd: string | null;
  /** Mutable per-file state: true while the last cwd seen was outside the project. */
  outside?: boolean;
}

export function createParseContext(
  init: Omit<ParseContext, "lastCwd"> & { lastCwd?: string | null },
): ParseContext {
  return { ...init, lastCwd: init.lastCwd ?? null };
}

/** Entry types that carry nothing the adapter needs. Seen in real transcripts. */
export const KNOWN_IGNORED_TYPES: ReadonlySet<string> = new Set([
  "agent-name",
  "ai-title",
  "api-request",
  "api-request-blob",
  "api-request-shape",
  "artifact-autoreact-ledger",
  "artifact-comment-monitor",
  "atis-latch",
  "attachment",
  "bridge-session",
  "cost-state",
  "custom-title",
  "data-flow-incomplete",
  "data-flow-records",
  "derived-from",
  "file-history-delta",
  "file-history-snapshot",
  "fork-context-ref",
  "frame-link",
  "last-prompt",
  "launched",
  "mode",
  "permission-mode",
  "pr-link",
  "progress",
  "queue-operation",
  "result",
  "session-owner",
  "started",
  "summary",
  "tools-used",
]);

const HANDLED_TYPES: ReadonlySet<string> = new Set(["assistant", "user", "system"]);

const FILE_TOOLS: ReadonlySet<string> = new Set(["Read", "Edit", "Write", "NotebookEdit"]);


type Rec = Record<string, unknown>;

function isRec(v: unknown): v is Rec {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function str(v: unknown): string | undefined {
  return typeof v === "string" ? v : undefined;
}

function isWithin(cwd: string, projectPath: string): boolean {
  const base = projectPath.length > 1 ? projectPath.replace(/\/+$/, "") : projectPath;
  return cwd === base || cwd.startsWith(base === "/" ? "/" : base + "/");
}

function majorMinor(version: string): string {
  return version.split(".").slice(0, 2).join(".");
}

function statusToOk(status: string | undefined): boolean | null {
  if (status === "completed") return true;
  if (status === "failed" || status === "error" || status === "killed" || status === "cancelled") {
    return false;
  }
  return null;
}

export function parseLine(line: string, ctx: ParseContext): RawFact[] {
  const fallbackTs = ctx.now ?? Date.now();
  const anomaly = (
    reason: "unknown-entry-type" | "unknown-version" | "parse-error",
    ts = fallbackTs,
  ): RawFact[] => [{ kind: "anomaly", reason, projectPath: ctx.projectPath, ts }];

  if (line.length > MAX_LINE_CHARS) return anomaly("parse-error");
  let entry: unknown;
  try {
    entry = JSON.parse(line);
  } catch {
    return anomaly("parse-error");
  }
  if (!isRec(entry)) return anomaly("parse-error");

  const rawTs = str(entry["timestamp"]);
  const parsedTs = rawTs === undefined ? Number.NaN : Date.parse(rawTs);
  const ts = Number.isFinite(parsedTs) ? parsedTs : fallbackTs;

  const type = entry["type"];
  if (typeof type !== "string" || !(HANDLED_TYPES.has(type) || KNOWN_IGNORED_TYPES.has(type))) {
    return anomaly("unknown-entry-type", ts);
  }

  const version = str(entry["version"]);
  if (
    version !== undefined &&
    ctx.knownVersions.length > 0 &&
    !ctx.knownVersions.includes(majorMinor(version))
  ) {
    return anomaly("unknown-version", ts);
  }

  const cwd = str(entry["cwd"]);
  if (cwd !== undefined) {
    ctx.outside = !isWithin(cwd, ctx.projectPath);
    if (ctx.outside) return [];
  } else if (ctx.outside) {
    return [];
  }

  const base = { sessionId: ctx.sessionId, agentId: ctx.agentId, projectPath: ctx.projectPath, ts };
  const facts: RawFact[] = [];

  if (cwd !== undefined && cwd !== ctx.lastCwd) {
    ctx.lastCwd = cwd;
    facts.push({ ...base, kind: "seen", cwd, version: version ?? null });
  }

  if (type === "assistant") parseAssistant(entry, base, facts);
  else if (type === "user") parseUser(entry, ctx, base, facts);
  else if (type === "system" && entry["subtype"] === "compact_boundary") {
    facts.push({ ...base, kind: "compacted" });
  }
  return facts;
}

type Base = {
  sessionId: string;
  agentId: string | null;
  projectPath: string;
  ts: number;
};

function parseAssistant(entry: Rec, base: Base, out: RawFact[]): void {
  // Rule 28: usage limit. Only the fixed marker is read, nothing of the error text.
  if (entry["isApiErrorMessage"] === true && entry["error"] === "rate_limit") {
    out.push({ ...base, kind: "exhausted" });
    return;
  }
  const message = isRec(entry["message"]) ? entry["message"] : {};
  const thinkingMs = entry["thinkingDurationMs"];
  out.push({
    ...base,
    kind: "assistant",
    model: str(message["model"]) ?? null,
    thinkingMs: typeof thinkingMs === "number" && Number.isFinite(thinkingMs) ? thinkingMs : null,
  });
  const content = message["content"];
  if (!Array.isArray(content)) return;
  for (const block of content) {
    if (!isRec(block) || block["type"] !== "tool_use") continue;
    const toolUseId = str(block["id"]);
    const name = str(block["name"]);
    if (toolUseId === undefined || name === undefined) continue;
    const input = isRec(block["input"]) ? block["input"] : {};
    const fact: RawFact & { kind: "tool-use" } = { ...base, kind: "tool-use", toolUseId, name };
    if (FILE_TOOLS.has(name)) {
      const p = str(input["file_path"]) ?? (name === "NotebookEdit" ? str(input["notebook_path"]) : undefined);
      if (p !== undefined) fact.filePath = p;
    } else if (name === "Bash") {
      const c = str(input["command"]);
      if (c !== undefined) fact.command = c;
    } else if (name === "Agent") {
      const t = str(input["subagent_type"]);
      const m = str(input["model"]);
      if (t !== undefined) fact.subagentType = t;
      if (m !== undefined) fact.subagentModel = m;
    } else if (name === "SendMessage") {
      const to = str(input["to"]);
      if (to !== undefined) fact.messageTo = to;
    }
    out.push(fact);
  }
}

function parseUser(entry: Rec, ctx: ParseContext, base: Base, out: RawFact[]): void {
  const origin = isRec(entry["origin"]) ? entry["origin"] : undefined;
  const originKind = origin ? str(origin["kind"]) : undefined;

  // A person started this turn: explicit marker only, never inferred.
  const human = originKind === "human" || entry["turnOrigin"] === "human";
  if (human && entry["isMeta"] !== true && ctx.agentId === null) {
    out.push({ ...base, kind: "human-turn" });
  }

  const message = isRec(entry["message"]) ? entry["message"] : {};
  const content = message["content"];

  if (Array.isArray(content)) {
    for (const block of content) {
      if (!isRec(block) || block["type"] !== "tool_result") continue;
      const toolUseId = str(block["tool_use_id"]);
      if (toolUseId === undefined) continue;
      const isError = block["is_error"];
      out.push({
        ...base,
        kind: "tool-result",
        toolUseId,
        isError: typeof isError === "boolean" ? isError : null,
      });
    }
  }

  // Synchronous Agent call finished: the tool result carries agentId + status.
  const tur = entry["toolUseResult"];
  if (isRec(tur)) {
    const agentId = str(tur["agentId"]);
    const status = str(tur["status"]);
    const ok = statusToOk(status);
    if (agentId !== undefined && ok !== null) {
      out.push({ ...base, agentId, kind: "agent-done", ok });
    }
  }

  // Background agent finished: a task-notification turn naming the agent.
  if (originKind === "task-notification" && typeof content === "string") {
    const head = content.slice(0, 8192);
    const taskId = /<task-id>([^<]{1,64})<\/task-id>/.exec(head)?.[1];
    if (taskId !== undefined && AGENT_ID.test(taskId)) {
      const status = /<status>([^<]{1,32})<\/status>/.exec(head)?.[1];
      out.push({ ...base, agentId: taskId, kind: "agent-done", ok: statusToOk(status) });
    }
  }
}
