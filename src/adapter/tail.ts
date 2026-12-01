/**
 * Follows the allowed transcript files of the configured projects.
 *
 * - Lists only `<transcriptsDir>/<slug>/` and `<uuid>/subagents/` of exact
 *   project slugs; every open goes through `openTranscript`.
 * - Reads from a remembered byte offset in chunks, never a whole file, and
 *   buffers a partial last line until its newline arrives.
 * - A line over 8 MB is skipped and reported as `parse-error`.
 * - `sessions.isAllowed` is asked on every poll. While a session is hidden its
 *   files are not opened; the offset jumps to the end so nothing written in the
 *   meantime surfaces later.
 */
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import type { RawFact } from "../raw.ts";
import type { FactSource, ResolvedProject, SessionGate } from "../ports.ts";
import { classifyTranscriptPath, openTranscript, type TranscriptRef } from "./paths.ts";
import { MAX_LINE_CHARS, createParseContext, parseLine, type ParseContext } from "./parse.ts";

export interface TranscriptTailerOptions {
  transcriptsDir: string;
  projects: ResolvedProject[];
  sessions: SessionGate;
  knownVersions: string[];
  fromStart?: boolean;
  pollMs?: number;
  /**
   * When set, a shown session whose lead transcript changed within
   * `endedSeconds` is announced with a `present` fact (once per showing), so
   * quiet sessions appear after a restart or a `show`. No content is read.
   */
  presence?: { idleSeconds: number; endedSeconds: number; now?: () => number };
}

const CHUNK_BYTES = 1024 * 1024;
const MAX_LINE_BYTES = MAX_LINE_CHARS; // bytes >= chars, so this is a safe bound
const META_MAX_BYTES = 64 * 1024;
const META_RETRIES = 5;

interface FileState {
  project: ResolvedProject;
  rel: string;
  ref: TranscriptRef;
  offset: number;
  parts: Buffer[];
  partLen: number;
  overflow: boolean;
  ctx: ParseContext;
  /** Meta files: true once emitted (or deliberately skipped). */
  done: boolean;
  failures: number;
  warnedVersions: Set<string>;
  /** Lead files: true once a `present` check ran for this showing. */
  presented: boolean;
}

export class TranscriptTailer implements FactSource {
  private readonly opts: TranscriptTailerOptions;
  private readonly files = new Map<string, FileState>();
  private readonly doneAgents = new Set<string>();
  private emit: (fact: RawFact) => void = () => {};
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private polling: Promise<void> | null = null;
  private initial = true;

  constructor(opts: TranscriptTailerOptions) {
    this.opts = opts;
  }

  async start(emit: (fact: RawFact) => void): Promise<void> {
    this.emit = emit;
    this.running = true;
    this.initial = true;
    await this.pollOnce();
    this.initial = false;
    this.schedule();
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    await this.polling;
    this.emit = () => {};
  }

  /** One scan of all projects. Public so tests can drive it deterministically. */
  pollOnce(): Promise<void> {
    if (this.polling) return this.polling;
    const run = this.poll().finally(() => {
      this.polling = null;
    });
    this.polling = run;
    return run;
  }

  private schedule(): void {
    if (!this.running) return;
    this.timer = setTimeout(() => {
      void this.pollOnce().finally(() => this.schedule());
    }, this.opts.pollMs ?? 1000);
    this.timer.unref?.();
  }

  private async poll(): Promise<void> {
    for (const project of this.opts.projects) {
      if (!this.running) return;
      const dir = path.join(this.opts.transcriptsDir, project.slug);
      for (const rel of await this.listTranscripts(dir)) {
        if (!this.running) return;
        try {
          await this.handleFile(dir, project, rel);
        } catch {
          // File vanished or is unreadable: try again on the next poll.
        }
      }
    }
  }

  /** Names only: no file outside the transcript patterns is ever opened. */
  private async listTranscripts(dir: string): Promise<string[]> {
    const out: string[] = [];
    let names: string[];
    try {
      names = await readdir(dir);
    } catch {
      return out;
    }
    names.sort();
    for (const name of names) {
      if (classifyTranscriptPath(name)) {
        out.push(name);
        continue;
      }
      // A session directory: only its subagents/ folder is of interest.
      if (!classifyTranscriptPath(`${name}.jsonl`)) continue;
      let subs: string[];
      try {
        subs = await readdir(path.join(dir, name, "subagents"));
      } catch {
        continue;
      }
      for (const sub of subs) {
        const rel = `${name}/subagents/${sub}`;
        if (classifyTranscriptPath(rel)) out.push(rel);
      }
    }
    // Per session, meta files before jsonl files, so a subagent is known first.
    const rank = (rel: string): number => (classifyTranscriptPath(rel)?.kind === "subagent-meta" ? 0 : 1);
    const sid = (rel: string): string => classifyTranscriptPath(rel)?.sessionId ?? "";
    return out.sort((a, b) => sid(a).localeCompare(sid(b)) || rank(a) - rank(b) || a.localeCompare(b));
  }

  private async handleFile(dir: string, project: ResolvedProject, rel: string): Promise<void> {
    const ref = classifyTranscriptPath(rel);
    if (!ref) return;
    const key = `${project.slug}/${rel}`;
    const full = path.join(dir, ...rel.split("/"));
    const st = await stat(full);
    let state = this.files.get(key);

    if (!state) {
      const liveOnly = this.initial && !this.opts.fromStart;
      state = {
        project,
        rel,
        ref,
        offset: liveOnly ? st.size : 0,
        parts: [],
        partLen: 0,
        overflow: false,
        ctx: createParseContext({
          projectPath: project.path,
          sessionId: ref.sessionId,
          agentId: ref.agentId,
          knownVersions: this.opts.knownVersions,
        }),
        done: liveOnly,
        failures: 0,
        warnedVersions: new Set(),
        presented: !liveOnly,
      };
      this.files.set(key, state);
    }

    const allowed = this.opts.sessions.isAllowed(project, ref.sessionId);
    if (!allowed) {
      // Silent while hidden; skip what was written meanwhile.
      state.offset = st.size;
      state.parts = [];
      state.partLen = 0;
      state.overflow = false;
      state.ctx.lastCwd = null;
      state.presented = false;
      return;
    }

    if (!state.presented && ref.kind === "main") {
      state.presented = true;
      this.announce(project, ref, st.mtimeMs);
    }

    if (ref.kind === "subagent-meta") {
      if (!state.done) await this.readMeta(dir, state, st.mtimeMs, st.size);
      return;
    }
    await this.readGrowth(dir, state, st.size);
  }

  private announce(project: ResolvedProject, ref: TranscriptRef, mtimeMs: number): void {
    const cfg = this.opts.presence;
    if (!cfg || this.opts.fromStart) return;
    const now = (cfg.now ?? Date.now)();
    const age = now - mtimeMs;
    if (age >= cfg.endedSeconds * 1000) return;
    this.emit({
      kind: "present",
      sessionId: ref.sessionId,
      agentId: null,
      projectPath: project.path,
      ts: Math.floor(mtimeMs),
      idle: age >= cfg.idleSeconds * 1000,
    });
  }

  private async readGrowth(dir: string, state: FileState, size: number): Promise<void> {
    if (size < state.offset) {
      // Truncated or replaced: start over.
      state.offset = 0;
      state.parts = [];
      state.partLen = 0;
      state.overflow = false;
      state.ctx.lastCwd = null;
    }
    if (size === state.offset) return;
    const fh = await openTranscript(dir, state.rel);
    try {
      const buf = Buffer.allocUnsafe(CHUNK_BYTES);
      while (this.running && state.offset < size) {
        const want = Math.min(CHUNK_BYTES, size - state.offset);
        const { bytesRead } = await fh.read(buf, 0, want, state.offset);
        if (bytesRead === 0) break;
        state.offset += bytesRead;
        // The allowed set can change while a big file is being read.
        if (!this.opts.sessions.isAllowed(state.project, state.ref.sessionId)) {
          state.offset = size;
          state.parts = [];
          state.partLen = 0;
          state.overflow = false;
          state.ctx.lastCwd = null;
          return;
        }
        this.consume(state, buf.subarray(0, bytesRead));
      }
    } finally {
      await fh.close();
    }
  }

  /** Splits a chunk into lines (bytes, so UTF-8 is never cut) and parses them. */
  private consume(state: FileState, chunk: Buffer): void {
    let start = 0;
    while (start < chunk.length) {
      const nl = chunk.indexOf(0x0a, start);
      const end = nl === -1 ? chunk.length : nl;
      const piece = chunk.subarray(start, end);
      if (!state.overflow) {
        if (state.partLen + piece.length > MAX_LINE_BYTES) {
          state.overflow = true;
          state.parts = [];
          state.partLen = 0;
        } else if (piece.length > 0) {
          // Copy: the read buffer is reused for the next chunk.
          state.parts.push(Buffer.from(piece));
          state.partLen += piece.length;
        }
      }
      if (nl === -1) return;
      this.finishLine(state);
      start = nl + 1;
    }
  }

  private finishLine(state: FileState): void {
    const overflow = state.overflow;
    const line = overflow ? "" : Buffer.concat(state.parts, state.partLen).toString("utf8");
    state.parts = [];
    state.partLen = 0;
    state.overflow = false;
    if (overflow) {
      this.emitFacts(state, [
        { kind: "anomaly", reason: "parse-error", projectPath: state.project.path, ts: Date.now() },
      ]);
      return;
    }
    if (line.trim() === "") return;
    this.emitFacts(state, parseLine(line, state.ctx));
  }

  private emitFacts(state: FileState, facts: RawFact[]): void {
    for (const fact of facts) {
      if (fact.kind === "agent-done") {
        const key = `${state.project.slug}/${fact.sessionId}/${fact.agentId}`;
        if (this.doneAgents.has(key)) continue;
        this.doneAgents.add(key);
      } else if (fact.kind === "anomaly" && fact.reason === "unknown-version") {
        // One report per version and file is enough; the gate stays paused.
        const v = `${state.rel}`;
        if (state.warnedVersions.has(v)) continue;
        state.warnedVersions.add(v);
      }
      if (!this.opts.sessions.isAllowed(state.project, state.ref.sessionId)) return;
      this.emit(fact);
    }
  }

  private async readMeta(dir: string, state: FileState, mtimeMs: number, size: number): Promise<void> {
    const fail = (): void => {
      state.failures += 1;
      if (state.failures >= META_RETRIES) {
        state.done = true;
        this.emit({ kind: "anomaly", reason: "parse-error", projectPath: state.project.path, ts: Math.floor(mtimeMs) });
      }
    };
    if (size === 0) return fail();
    if (size > META_MAX_BYTES) {
      state.done = true;
      this.emit({ kind: "anomaly", reason: "parse-error", projectPath: state.project.path, ts: Math.floor(mtimeMs) });
      return;
    }
    const fh = await openTranscript(dir, state.rel);
    let text: string;
    try {
      const buf = Buffer.alloc(size);
      const { bytesRead } = await fh.read(buf, 0, size, 0);
      text = buf.subarray(0, bytesRead).toString("utf8");
    } finally {
      await fh.close();
    }
    let meta: unknown;
    try {
      meta = JSON.parse(text);
    } catch {
      return fail();
    }
    if (typeof meta !== "object" || meta === null || Array.isArray(meta) || !state.ref.agentId) {
      state.done = true;
      this.emit({ kind: "anomaly", reason: "parse-error", projectPath: state.project.path, ts: Math.floor(mtimeMs) });
      return;
    }
    const m = meta as Record<string, unknown>;
    const s = (v: unknown): string | null => (typeof v === "string" ? v : null);
    state.done = true;
    this.emit({
      kind: "agent-meta",
      sessionId: state.ref.sessionId,
      agentId: state.ref.agentId,
      projectPath: state.project.path,
      ts: Math.floor(mtimeMs),
      agentType: s(m["agentType"]),
      model: s(m["model"]),
      spawnDepth: typeof m["spawnDepth"] === "number" ? m["spawnDepth"] : null,
      toolUseId: s(m["toolUseId"]),
      parentAgentId: s(m["parentAgentId"]),
    });
  }
}
