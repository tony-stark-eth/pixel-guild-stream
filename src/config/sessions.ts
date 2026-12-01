import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { ResolvedProject, SessionGate } from "../ports.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: string): boolean => UUID.test(s);

export interface ShownState {
  shown: string[];
  hidden: string[];
}

/** Atomic JSON write: temp file in the same directory, then rename. */
export function writeJsonAtomic(file: string, data: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", { mode: 0o600 });
  fs.renameSync(tmp, file);
}

export class SessionRegistry implements SessionGate {
  private readonly file: string;
  private state: ShownState = { shown: [], hidden: [] };
  private mtimeMs = -1;

  constructor(stateDir: string) {
    this.file = path.join(stateDir, "shown.json");
  }

  private refresh(): void {
    let st: fs.Stats;
    try {
      st = fs.statSync(this.file);
    } catch {
      this.state = { shown: [], hidden: [] };
      this.mtimeMs = -1;
      return;
    }
    if (st.mtimeMs === this.mtimeMs) return;
    try {
      const j = JSON.parse(fs.readFileSync(this.file, "utf8")) as Partial<ShownState>;
      const ok = (a: unknown): string[] => (Array.isArray(a) ? a.filter((x): x is string => typeof x === "string" && isUuid(x)) : []);
      this.state = { shown: ok(j.shown), hidden: ok(j.hidden) };
    } catch {
      // Unreadable file: fail closed.
      this.state = { shown: [], hidden: [] };
    }
    this.mtimeMs = st.mtimeMs;
  }

  private save(): void {
    writeJsonAtomic(this.file, this.state);
    this.mtimeMs = -1; // force re-read next time, picks up the new mtime
  }

  isAllowed(project: ResolvedProject, sessionId: string): boolean {
    this.refresh();
    const id = sessionId.toLowerCase();
    if (!isUuid(id)) return false;
    if (this.state.hidden.includes(id)) return false;
    const policy = project.sessions;
    if (policy === "all") return true;
    if (policy === "tagged") return this.state.shown.includes(id);
    return policy.some((x) => x.toLowerCase() === id);
  }

  show(id: string): void {
    const u = this.check(id);
    this.state.shown = [...new Set([...this.state.shown, u])];
    this.state.hidden = this.state.hidden.filter((x) => x !== u);
    this.save();
  }

  hide(id: string): void {
    const u = this.check(id);
    this.state.hidden = [...new Set([...this.state.hidden, u])];
    this.state.shown = this.state.shown.filter((x) => x !== u);
    this.save();
  }

  list(): ShownState {
    this.refresh();
    return { shown: [...this.state.shown], hidden: [...this.state.hidden] };
  }

  private check(id: string): string {
    if (!isUuid(id)) throw new Error(`not a session id (UUID expected): ${id}`);
    this.refresh();
    return id.toLowerCase();
  }
}
