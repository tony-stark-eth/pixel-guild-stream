/**
 * Warm restart keeps the hall: a clean stop with the gate open also leaves the
 * redactor's snapshot (already redacted, the same object a new WS client gets)
 * in `warm-snapshot.json`. A warm start seeds its first snapshot from it; any
 * other start deletes it. It is read back through the Snapshot schema and cut
 * down to the projects of the current config.
 */
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { AgentRef, ProjectId, SessionRef, Snapshot } from "../events.ts";
import type { AliasTables } from "../redact/redactor.ts";
import type { ProjectInfo } from "../events.ts";

const FILE = "warm-snapshot.json";

export function writeWarmSnapshot(stateDir: string, snapshot: Snapshot): void {
  mkdirSync(stateDir, { recursive: true });
  const tmp = join(stateDir, `${FILE}.${process.pid}.tmp`);
  writeFileSync(tmp, JSON.stringify(snapshot) + "\n", { mode: 0o600 });
  renameSync(tmp, join(stateDir, FILE));
}

/** Reads and deletes the file. Returns null when it is missing, invalid, or `warm` is false. */
export function consumeWarmSnapshot(stateDir: string, warm: boolean, projects: readonly ProjectInfo[]): Snapshot | null {
  const file = join(stateDir, FILE);
  let parsed: Snapshot | null = null;
  try {
    const r = Snapshot.safeParse(JSON.parse(readFileSync(file, "utf8")));
    if (r.success) parsed = r.data;
  } catch {
    // missing or broken: no seed
  }
  try {
    rmSync(file, { force: true });
  } catch {
    // ignore
  }
  if (!warm || !parsed) return null;
  const known = new Set(projects.map((p) => p.id));
  // Projects and their labels come from the current config, never from the file.
  const sessions = parsed.sessions.filter((s) => known.has(s.project));
  if (sessions.length === 0) return null;
  return { ...parsed, projects: [...projects], sessions };
}

const ALIAS_FILE = "warm-aliases.json";

const Aliases = z.strictObject({
  sessionCounter: z.number().int().min(0).max(1_000_000),
  sessions: z
    .array(
      z.strictObject({
        id: z.string().min(1).max(200),
        alias: SessionRef,
        project: ProjectId,
        familyCounts: z.record(z.string().max(20), z.number().int().min(0).max(9999)),
        agents: z.record(z.string().min(1).max(200), AgentRef),
      }),
    )
    .max(200),
});

/**
 * The alias tables hold real session and agent ids. They stay in the state
 * directory (mode 0600) and are never sent anywhere.
 */
export function writeWarmAliases(stateDir: string, tables: AliasTables): void {
  mkdirSync(stateDir, { recursive: true });
  const tmp = join(stateDir, `${ALIAS_FILE}.${process.pid}.tmp`);
  writeFileSync(tmp, JSON.stringify(tables) + "\n", { mode: 0o600 });
  renameSync(tmp, join(stateDir, ALIAS_FILE));
}

/** Reads and deletes the file. Null when missing, invalid, or `warm` is false. Only projects in `known` are kept. */
export function consumeWarmAliases(stateDir: string, warm: boolean, known: ReadonlySet<string>): AliasTables | null {
  const file = join(stateDir, ALIAS_FILE);
  let parsed: AliasTables | null = null;
  try {
    const r = Aliases.safeParse(JSON.parse(readFileSync(file, "utf8")));
    if (r.success) parsed = r.data;
  } catch {
    // missing or broken: start fresh
  }
  try {
    rmSync(file, { force: true });
  } catch {
    // ignore
  }
  if (!warm || !parsed) return null;
  return { ...parsed, sessions: parsed.sessions.filter((s) => known.has(s.project)) };
}
