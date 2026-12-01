import fs from "node:fs";
import path from "node:path";
import { isUuid } from "./sessions.ts";
import type { ResolvedProject } from "../ports.ts";

export interface SessionInfo {
  projectId: string;
  sessionId: string;
  mtimeMs: number;
  size: number;
}

/**
 * Lists `<slug>/<uuid>.jsonl` for each whitelisted slug. Reads only the exact
 * directory `<transcriptsDir>/<slug>`; never opens a file (stat only).
 */
export function listSessions(transcriptsDir: string, projects: ResolvedProject[]): Map<string, SessionInfo[]> {
  const out = new Map<string, SessionInfo[]>();
  for (const p of projects) {
    const dir = path.join(transcriptsDir, p.slug);
    let names: string[];
    try {
      names = fs.readdirSync(dir);
    } catch {
      out.set(p.id, []);
      continue;
    }
    const items: SessionInfo[] = [];
    for (const n of names) {
      if (!n.endsWith(".jsonl")) continue;
      const sessionId = n.slice(0, -".jsonl".length);
      if (!isUuid(sessionId)) continue;
      try {
        const st = fs.statSync(path.join(dir, n));
        if (!st.isFile()) continue;
        items.push({ projectId: p.id, sessionId, mtimeMs: st.mtimeMs, size: st.size });
      } catch {
        // vanished
      }
    }
    items.sort((a, b) => b.mtimeMs - a.mtimeMs);
    out.set(p.id, items);
  }
  return out;
}
