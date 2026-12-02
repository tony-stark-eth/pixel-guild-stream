/**
 * `ccstream clip --at <ISO> [--before <s>] [--after <s>] [--out <file>]` renders a vertical short
 * clip from the history; `ccstream clip --list [date]` lists rituals with an outcome, slain demons
 * and the completed daily raid. Times are screen times, as `--list` prints them.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { LoadedConfig } from "../config/load.ts";
import { HISTORY_DIR, localDay } from "../history/history.ts";
import { findCandidates, formatCandidates, planClip, readHistory } from "../clip/plan.ts";
import { renderClip } from "../clip/render.ts";

export interface ClipArgs {
  at?: string;
  before?: string;
  after?: string;
  out?: string;
  list?: boolean;
  day?: string;
}

function historyOf(l: LoadedConfig, day: string): ReturnType<typeof readHistory> {
  const file = path.join(l.stateDir, HISTORY_DIR, `${day}.ndjson`);
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    throw new Error(`no history for ${day}`);
  }
  return readHistory(text);
}

function seconds(v: string | undefined, name: string): number | undefined {
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 600) throw new Error(`${name} must be a number of seconds (0..600)`);
  return n;
}

export async function runClip(l: LoadedConfig, a: ClipArgs, log: (line: string) => void): Promise<number> {
  const labels = new Map(l.projects.map((p) => [p.id, p.label]));
  if (a.list) {
    const day = a.day ?? localDay(Date.now());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("clip --list needs a date like 2026-12-02");
    const publicRepos = new Set(l.projects.filter((p) => p.repo !== null).map((p) => p.id));
    const list = findCandidates(historyOf(l, day)).filter((c) => c.project === undefined || publicRepos.has(c.project));
    log(formatCandidates(day, list, labels));
    return 0;
  }
  if (a.at === undefined) throw new Error("clip needs --at <ISO time> or --list");
  const at = Date.parse(a.at);
  if (!Number.isFinite(at)) throw new Error(`--at is not a time: ${a.at}`);
  const plan = planClip(historyOf(l, localDay(at)), {
    at,
    ...(seconds(a.before, "--before") !== undefined ? { before: seconds(a.before, "--before") as number } : {}),
    ...(seconds(a.after, "--after") !== undefined ? { after: seconds(a.after, "--after") as number } : {}),
    allowed: new Set(l.projects.map((p) => p.id)),
    publicRepos: new Set(l.projects.filter((p) => p.repo !== null).map((p) => p.id)),
  });
  const stamp = new Date(plan.outcome ?? at);
  const pad = (n: number): string => String(n).padStart(2, "0");
  const name = `${localDay(stamp.getTime())}_${pad(stamp.getHours())}${pad(stamp.getMinutes())}${pad(stamp.getSeconds())}-${plan.kind}${plan.project ? `-${plan.project}` : ""}.mp4`;
  const out = a.out ?? path.join(l.configDir, "recordings", "clips", name);
  const tmp = fs.mkdtempSync(path.join(os.homedir(), ".cache", "claude-tmp", "cc-session-visualize-stream", "clip-"));
  log(`${plan.kind}${plan.project ? ` (${labels.get(plan.project) ?? plan.project})` : ""}: ${plan.segments.map((s) => `${new Date(s.from).toISOString().slice(11, 19)}–${new Date(s.to).toISOString().slice(11, 19)}${s.speed > 1 ? ` ×${s.speed}` : ""}`).join(", ")}`);
  try {
    const r = await renderClip(plan, { out, tmp, log });
    log(`clip: ${r.file} (${r.seconds.toFixed(1)} s, ${(r.bytes / 1e6).toFixed(1)} MB)\nstill: ${r.still}`);
    return 0;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
