import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { loadConfig } from "../config/load.ts";
import type { LoadedConfig } from "../config/load.ts";
import { SessionRegistry, writeJsonAtomic } from "../config/sessions.ts";
import { listSessions } from "../config/discover.ts";
import { CLIP_SCRIPT } from "../clips/clipper.ts";
import { formatStats, readStats } from "../chat/stats.ts";
import { buildCompose } from "./compose.ts";

export interface GateFile {
  paused: boolean;
  reason: string;
  since: number;
}

export function relativeTime(ms: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export function sessionsTable(loaded: LoadedConfig, now = Date.now()): string {
  const reg = new SessionRegistry(loaded.stateDir);
  const found = listSessions(loaded.transcriptsDir, loaded.projects);
  const rows = [["PROJECT", "SESSION", "LAST CHANGE", "STATE"]];
  for (const p of loaded.projects) {
    for (const s of found.get(p.id) ?? []) {
      const state = reg.list().hidden.includes(s.sessionId) ? "hidden" : reg.isAllowed(p, s.sessionId) ? "shown" : "not shown";
      rows.push([p.id, s.sessionId.slice(0, 8), relativeTime(s.mtimeMs, now), state]);
    }
  }
  const w = rows[0]!.map((_, i) => Math.max(...rows.map((r) => r[i]!.length)));
  return rows.map((r) => r.map((c, i) => c.padEnd(w[i]!)).join("  ").trimEnd()).join("\n");
}

/** Resolves a full id or unique prefix against the sessions discovered on disk. */
export function resolveSessionId(loaded: LoadedConfig, idOrPrefix: string): string {
  const q = idOrPrefix.toLowerCase();
  if (!/^[0-9a-f-]{4,36}$/.test(q)) throw new Error(`not a session id or prefix: ${idOrPrefix}`);
  const ids = new Set<string>();
  for (const list of listSessions(loaded.transcriptsDir, loaded.projects).values()) {
    for (const s of list) if (s.sessionId.toLowerCase().startsWith(q)) ids.add(s.sessionId.toLowerCase());
  }
  if (ids.size === 0) {
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(q)) return q;
    throw new Error(`no whitelisted session matches ${idOrPrefix}`);
  }
  if (ids.size > 1) throw new Error(`prefix ${idOrPrefix} is ambiguous (${ids.size} sessions)`);
  return [...ids][0]!;
}

export function showSession(loaded: LoadedConfig, idOrPrefix: string): string {
  const id = resolveSessionId(loaded, idOrPrefix);
  new SessionRegistry(loaded.stateDir).show(id);
  return id;
}

export function hideSession(loaded: LoadedConfig, idOrPrefix: string): string {
  const id = resolveSessionId(loaded, idOrPrefix);
  new SessionRegistry(loaded.stateDir).hide(id);
  return id;
}

const gatePath = (stateDir: string): string => path.join(stateDir, "gate.json");

export function readGate(stateDir: string): GateFile {
  try {
    const j = JSON.parse(fs.readFileSync(gatePath(stateDir), "utf8")) as Partial<GateFile>;
    // The running gate writes reason null when it opens itself (e.g. a warm restart).
    const reason = (j as { reason?: unknown }).reason;
    if (typeof j.paused === "boolean" && (typeof reason === "string" || reason === null) && typeof j.since === "number") {
      return { paused: j.paused, reason: reason ?? (j.paused ? "startup" : "resumed"), since: j.since };
    }
  } catch {
    // fall through
  }
  return { paused: true, reason: "startup", since: 0 };
}

export function writeGate(stateDir: string, paused: boolean, reason: string, now = Date.now()): GateFile {
  const g = { paused, reason, since: now };
  writeJsonAtomic(gatePath(stateDir), g);
  return g;
}

export function statusText(stateDir: string): string {
  const g = readGate(stateDir);
  const since = g.since ? new Date(g.since).toISOString() : "unknown";
  return `${g.paused ? "paused" : "running"} (reason: ${g.reason}, since: ${since})`;
}

/** Manual cut for `ccstream clip [kind]`: runs the script in the foreground and returns the path it printed. */
export function clipNow(loaded: LoadedConfig, kind: string): string {
  const { before_s, after_s } = loaded.config.clips;
  return execFileSync(CLIP_SCRIPT, [kind, String(before_s), String(after_s)], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
}

export function statsText(stateDir: string, hours: number): string {
  return formatStats(readStats(stateDir, hours));
}

export const pause = (stateDir: string): GateFile => writeGate(stateDir, true, "manual");
export const resume = (stateDir: string): GateFile => writeGate(stateDir, false, "manual");
export const closing = (stateDir: string): GateFile => writeGate(stateDir, true, "closing");
export const panic = (stateDir: string): GateFile => writeGate(stateDir, true, "panic");

export function composeText(loaded: LoadedConfig, configFile: string): string {
  return buildCompose(loaded, { configFile, uid: process.getuid?.() ?? 1000, gid: process.getgid?.() ?? 1000 });
}

export function checkText(configFile: string): string {
  const l = loadConfig(configFile);
  const lines = l.projects.map((p) => `${p.id}  ${p.path}  slug=${p.slug}`);
  return [`config ok: ${path.resolve(configFile)}`, ...lines, `transcripts: ${l.transcriptsDir}`, `state: ${l.stateDir}`].join("\n");
}
