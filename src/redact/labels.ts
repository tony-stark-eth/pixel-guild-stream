import { posix } from "node:path";
import { FileLabel } from "../events.ts";
import type { AgentKind, ModelFamily } from "../events.ts";

/**
 * Repo-relative label for a file, or null. Purely lexical: never touches the
 * filesystem.
 */
export function fileLabel(
  projectPath: string,
  filePath: string,
  tracked: ReadonlySet<string> | null | undefined,
): string | null {
  if (tracked == null) return null;
  if (!filePath.startsWith("/") || !projectPath.startsWith("/")) return null;
  if (filePath.split("/").includes("..")) return null;
  const root = posix.normalize(projectPath).replace(/\/+$/, "");
  const full = posix.normalize(filePath);
  if (root === "" || !full.startsWith(root + "/")) return null;
  const rel = full.slice(root.length + 1);
  if (rel === "" || rel.split("/").includes("..")) return null;
  if (!tracked.has(rel)) return null;
  const parsed = FileLabel.safeParse(rel);
  return parsed.success ? parsed.data : null;
}

export function modelFamily(model: string | null | undefined): ModelFamily {
  const m = (model ?? "").toLowerCase();
  if (m.includes("fable")) return "fable";
  if (m.includes("opus")) return "opus";
  if (m.includes("sonnet")) return "sonnet";
  if (m.includes("haiku")) return "haiku";
  return "other";
}

const AGENT_KINDS: Record<string, AgentKind> = {
  "general-purpose": "general",
  Explore: "explore",
  Plan: "plan",
  "web-fetch": "fetch",
  fork: "fork",
};

export function agentKind(agentType: string | null | undefined): AgentKind {
  if (agentType == null) return "custom";
  return Object.hasOwn(AGENT_KINDS, agentType) ? (AGENT_KINDS[agentType] as AgentKind) : "custom";
}
