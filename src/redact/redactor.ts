import { AgentRef, CallRef, SessionRef, Snapshot, StreamEvent } from "../events.ts";
import type { AgentKind, AgentState, ModelFamily, SessionState, ToolKind } from "../events.ts";
import type { FactRedactor, RaiseAnomaly, ResolvedProject, TrackedFiles } from "../ports.ts";
import type { RawFact } from "../raw.ts";
import { classifyTool } from "./classify.ts";
import { agentKind, fileLabel, modelFamily } from "./labels.ts";
import { scan } from "./scanner.ts";

export interface RedactorOptions {
  projects: ResolvedProject[];
  tracked: TrackedFiles;
  blocklist: string[];
  idleSeconds: number;
  /** Seconds without facts before a session ends. Default 1800. */
  endedSeconds?: number;
  /**
   * Seconds without activity before an agent counts as finished. Team agents
   * never report an end, so this is their only one. Default 600. An agent with
   * a tool call still open gets three times as long. Activity revives it.
   */
  agentQuietSeconds?: number;
  raise: RaiseAnomaly;
}

const ORDER_WINDOW_MS = 5 * 60 * 1000;
const MAX_OPEN_CALLS = 5000;
/** Keys whose values are closed vocabularies; they need no scan. */
const CLOSED_KEYS = new Set(["type", "model", "kind", "tool", "state"]);

interface AgentEntry {
  ref: string;
  model: ModelFamily;
  kind: AgentKind;
  depth: number;
  parent: string | undefined;
  tool: ToolKind | undefined;
  currentCall: string | undefined;
  finished: boolean;
  /** Timestamp of the agent's last fact. */
  lastSeen: number;
}

interface SessionEntry {
  alias: string;
  project: ResolvedProject;
  /** Keyed by real agent id; null is the lead. */
  agents: Map<string | null, AgentEntry>;
  familyCounts: Map<string, number>;
  agentCount: number;
  /** Agent refs restored from a warm restart, by real agent id. */
  restoredAgents?: Record<string, string>;
  lastSeen: number;
  active: boolean;
  orderPending: boolean;
  lastOrderEmit: number | null;
  ended: boolean;
  /** Rule 28: session.exhausted was sent and no normal event followed yet. */
  exhausted: boolean;
}

interface CallEntry {
  call: string;
  session: string;
  agent: string | null;
}

function trimSlash(p: string): string {
  return p.length > 1 ? p.replace(/\/+$/, "") : p;
}

function isOwnRef(value: string): boolean {
  return SessionRef.safeParse(value).success || AgentRef.safeParse(value).success || CallRef.safeParse(value).success;
}

/**
 * Alias tables kept across a warm restart so the same session and agent get the
 * same refs again. Holds real session and agent ids: local state only, never sent.
 */
export interface AliasTables {
  sessionCounter: number;
  sessions: {
    id: string;
    alias: string;
    project: string;
    familyCounts: Record<string, number>;
    agents: Record<string, string>;
  }[];
}

export class Redactor implements FactRedactor {
  readonly #opts: RedactorOptions;
  readonly #projectsByPath = new Map<string, ResolvedProject>();
  readonly #sessions = new Map<string, SessionEntry>();
  readonly #calls = new Map<string, CallEntry>();
  #sessionCounter = 0;
  /** Restored aliases by real session id, used once when that session shows up again. */
  readonly #hints = new Map<string, AliasTables["sessions"][number]>();
  #callCounter = 0;

  constructor(opts: RedactorOptions) {
    this.#opts = opts;
    for (const p of opts.projects) this.#projectsByPath.set(trimSlash(p.path), p);
  }

  /** Alias tables of the open sessions, for `warm-aliases.json`. */
  exportAliases(): AliasTables {
    const sessions: AliasTables["sessions"] = [];
    for (const [id, s] of this.#sessions) {
      if (s.ended) continue;
      const agents: Record<string, string> = {};
      for (const [aid, a] of s.agents) if (aid !== null) agents[aid] = a.ref;
      sessions.push({ id, alias: s.alias, project: s.project.id, familyCounts: Object.fromEntries(s.familyCounts), agents });
    }
    return { sessionCounter: this.#sessionCounter, sessions };
  }

  /** Call before the first fact. Later sessions with a known id reuse their alias and agent refs. */
  restoreAliases(t: AliasTables): void {
    this.#sessionCounter = Math.max(this.#sessionCounter, t.sessionCounter);
    for (const s of t.sessions) this.#hints.set(s.id, s);
  }

  push(fact: RawFact): StreamEvent[] {
    if (fact.kind === "anomaly") {
      this.#opts.raise(fact.reason);
      return [];
    }
    const project = this.#projectsByPath.get(trimSlash(fact.projectPath));
    if (project === undefined) return [];

    const out: unknown[] = [];
    if (fact.kind === "present") {
      const known = this.#sessions.get(fact.sessionId);
      if (known !== undefined && !known.ended) return [];
      const s = this.#session(fact.sessionId, project, fact.ts, out);
      if (fact.idle) {
        s.active = false;
        out.push({ type: "session.idle", ts: fact.ts, project: project.id, session: s.alias });
      }
      return this.#finish(out);
    }
    if (fact.kind === "exhausted") {
      const s = this.#session(fact.sessionId, project, fact.ts, out);
      s.lastSeen = Math.max(s.lastSeen, fact.ts);
      if (!s.exhausted) {
        s.exhausted = true;
        out.push({ type: "session.exhausted", ts: fact.ts, project: project.id, session: s.alias });
      }
      return this.#finish(out);
    }
    const s = this.#session(fact.sessionId, project, fact.ts, out);
    s.exhausted = false;
    if (!s.active) {
      s.active = true;
      out.push({ type: "session.active", ts: fact.ts, project: project.id, session: s.alias });
    }
    s.lastSeen = Math.max(s.lastSeen, fact.ts);
    const base = { ts: fact.ts, project: project.id, session: s.alias };

    switch (fact.kind) {
      case "seen":
        break;
      case "human-turn":
        s.orderPending = true;
        break;
      case "assistant": {
        const a = this.#agent(s, fact.agentId, fact.model, out, fact.ts);
        if (fact.model !== null) {
          const family = modelFamily(fact.model);
          if (family !== a.model) {
            // A known agent with a new model: agent.spawned doubles as the update.
            // This is also how the lead's model becomes known at all.
            a.model = family;
            out.push(this.#spawned(s, a, fact.ts));
          }
        }
        if (fact.thinkingMs !== null) {
          out.push({
            type: "thinking",
            ...base,
            agent: a.ref,
            ms: Math.min(3_600_000, Math.max(0, Math.round(fact.thinkingMs))),
          });
        }
        break;
      }
      case "tool-use": {
        const a = this.#agent(s, fact.agentId, null, out, fact.ts);
        const tool = classifyTool(fact.name, fact.command);
        const call = `c${++this.#callCounter}`;
        this.#calls.set(fact.toolUseId, { call, session: s.alias, agent: fact.agentId });
        if (this.#calls.size > MAX_OPEN_CALLS) {
          const oldest = this.#calls.keys().next();
          if (!oldest.done) this.#calls.delete(oldest.value);
        }
        a.tool = tool;
        a.currentCall = call;
        const ev: Record<string, unknown> = { type: "tool.started", ...base, agent: a.ref, call, tool };
        if (project.detail === "labels" && fact.filePath !== undefined && (tool === "read" || tool === "write")) {
          const label = fileLabel(project.path, fact.filePath, this.#opts.tracked.get(project.id));
          if (label !== null) ev["file"] = label;
        }
        out.push(ev);
        if (fact.name === "SendMessage") {
          out.push({ type: "message.sent", ...base, from: a.ref, to: this.#resolveTo(s, fact.messageTo) });
        }
        break;
      }
      case "tool-result": {
        const c = this.#calls.get(fact.toolUseId);
        if (c === undefined || c.session !== s.alias) break;
        this.#calls.delete(fact.toolUseId);
        const a = this.#agent(s, c.agent, null, out, fact.ts);
        if (a.currentCall === c.call) {
          a.tool = undefined;
          a.currentCall = undefined;
        }
        out.push({
          type: "tool.finished",
          ...base,
          agent: a.ref,
          call: c.call,
          ok: fact.isError === null ? null : !fact.isError,
        });
        break;
      }
      case "agent-meta": {
        const a = this.#agent(s, fact.agentId, fact.model, out, fact.ts, false);
        a.model = modelFamily(fact.model);
        a.kind = agentKind(fact.agentType);
        const parent = (fact.parentAgentId === null ? undefined : s.agents.get(fact.parentAgentId)) ?? (s.agents.get(null) as AgentEntry);
        a.parent = parent.ref;
        a.depth = Math.min(9, Math.max(0, fact.spawnDepth ?? parent.depth + 1));
        out.push(this.#spawned(s, a, fact.ts));
        break;
      }
      case "agent-done": {
        const a = s.agents.get(fact.agentId);
        if (a === undefined || a.finished) break;
        a.finished = true;
        a.tool = undefined;
        a.currentCall = undefined;
        out.push({ type: "agent.finished", ...base, agent: a.ref, ok: fact.ok });
        break;
      }
      case "compacted":
        out.push({ type: "context.compacted", ...base });
        break;
    }
    return this.#finish(out);
  }

  tick(now: number): StreamEvent[] {
    const out: unknown[] = [];
    const endedMs = (this.#opts.endedSeconds ?? 1800) * 1000;
    const quietMs = (this.#opts.agentQuietSeconds ?? 600) * 1000;
    for (const s of this.#sessions.values()) {
      if (s.ended) continue;
      const base = { project: s.project.id, session: s.alias };
      if (now - s.lastSeen >= endedMs) {
        s.ended = true;
        s.active = false;
        s.orderPending = false;
        out.push({ type: "session.ended", ts: Math.max(0, now), ...base });
        continue;
      }
      for (const [id, a] of s.agents) {
        if (id === null || a.finished) continue;
        if (now - a.lastSeen < (a.currentCall === undefined ? quietMs : quietMs * 3)) continue;
        a.finished = true;
        a.tool = undefined;
        a.currentCall = undefined;
        out.push({ type: "agent.finished", ts: Math.max(0, now), ...base, agent: a.ref, ok: null });
      }
      if (s.active && now - s.lastSeen >= this.#opts.idleSeconds * 1000) {
        s.active = false;
        out.push({ type: "session.idle", ts: Math.max(0, now), ...base });
      }
      if (s.orderPending && (s.lastOrderEmit === null || now - s.lastOrderEmit >= ORDER_WINDOW_MS)) {
        s.orderPending = false;
        s.lastOrderEmit = now;
        out.push({
          type: "order.received",
          ts: Math.max(0, Math.floor(now / ORDER_WINDOW_MS) * ORDER_WINDOW_MS),
          ...base,
        });
      }
    }
    return this.#finish(out);
  }

  snapshot(now: number, paused: boolean): Snapshot {
    const sessions: SessionState[] = [];
    for (const s of this.#sessions.values()) {
      if (s.ended) continue;
      const agents: AgentState[] = [];
      for (const a of s.agents.values()) {
        if (a.finished) continue;
        const st: Record<string, unknown> = { agent: a.ref, model: a.model, kind: a.kind, depth: a.depth };
        if (a.parent !== undefined) st["parent"] = a.parent;
        if (a.tool !== undefined) st["tool"] = a.tool;
        agents.push(st as AgentState);
      }
      sessions.push({
        session: s.alias,
        project: s.project.id,
        state: s.active ? "active" : "idle",
        agents: agents.slice(0, 500),
      });
    }
    const projects = this.#opts.projects.map((p) => ({
      id: p.id,
      label: p.label,
      ...(p.short === undefined ? {} : { short: p.short }),
      theme: p.theme,
      goals: p.goals.map((g) => (g.due === undefined ? { text: g.text } : { text: g.text, due: g.due })),
    }));
    const candidate = { type: "snapshot", ts: Math.max(0, Math.trunc(now)), paused, projects, sessions: sessions.slice(0, 50) };
    const parsed = Snapshot.safeParse(candidate);
    if (parsed.success && !this.#hasHit(parsed.data.sessions)) return parsed.data;
    this.#opts.raise(parsed.success ? "scanner-hit" : "invalid-event");
    return { type: "snapshot", ts: Math.max(0, Math.trunc(now)), paused, projects: [], sessions: [] };
  }

  #session(realId: string, project: ResolvedProject, ts: number, out: unknown[]): SessionEntry {
    let s = this.#sessions.get(realId);
    if (s !== undefined && s.ended) {
      s.ended = false;
      s.exhausted = false;
      s.active = true;
      s.lastSeen = ts;
      s.orderPending = false;
      s.agents = new Map();
      s.agents.set(null, this.#lead());
      out.push({ type: "session.started", ts, project: project.id, session: s.alias });
    }
    if (s === undefined) {
      const hint = this.#hints.get(realId);
      this.#hints.delete(realId);
      const usable = hint !== undefined && hint.project === project.id;
      s = {
        alias: usable ? hint.alias : `s${++this.#sessionCounter}`,
        project,
        agents: new Map(),
        familyCounts: new Map(usable ? Object.entries(hint.familyCounts) : []),
        ...(usable ? { restoredAgents: hint.agents } : {}),
        agentCount: 0,
        lastSeen: ts,
        active: true,
        orderPending: false,
        lastOrderEmit: null,
        ended: false,
        exhausted: false,
      };
      this.#sessions.set(realId, s);
      s.agents.set(null, this.#lead());
      out.push({ type: "session.started", ts, project: project.id, session: s.alias });
    }
    return s;
  }

  #lead(): AgentEntry {
    return { ref: "lead", model: "other", kind: "lead", depth: 0, parent: undefined, tool: undefined, currentCall: undefined, finished: false, lastSeen: 0 };
  }

  #spawned(s: SessionEntry, a: AgentEntry, ts: number): unknown {
    return {
      type: "agent.spawned",
      ts,
      project: s.project.id,
      session: s.alias,
      agent: a.ref,
      model: a.model,
      kind: a.kind,
      depth: a.depth,
      parent: a.parent,
    };
  }

  /** Lazily creates (and announces) non-lead agents; revives finished ones. */
  #agent(s: SessionEntry, id: string | null, model: string | null, out: unknown[], ts: number, announce = true): AgentEntry {
    let a = s.agents.get(id);
    if (a !== undefined && a.finished) {
      a.finished = false;
      if (announce) out.push(this.#spawned(s, a, ts));
    }
    if (a === undefined) {
      const family = modelFamily(model);
      const label = family === "other" ? "agent" : family;
      const restored = id === null ? undefined : s.restoredAgents?.[id];
      let ref = restored;
      if (ref === undefined) {
        const n = (s.familyCounts.get(label) ?? 0) + 1;
        s.familyCounts.set(label, n);
        ref = `${label}-${n}`;
      }
      s.agentCount += 1;
      a = { ref, model: family, kind: "custom", depth: 1, parent: "lead", tool: undefined, currentCall: undefined, finished: false, lastSeen: ts };
      s.agents.set(id, a);
      if (announce && id !== null) out.push(this.#spawned(s, a, ts));
    }
    a.lastSeen = Math.max(a.lastSeen, ts);
    return a;
  }

  #resolveTo(s: SessionEntry, to: string | undefined): string | null {
    if (to === undefined) return null;
    if (to === "lead") return "lead";
    return s.agents.get(to)?.ref ?? null;
  }

  #hasHit(value: unknown, key = ""): boolean {
    if (typeof value === "string") {
      if (CLOSED_KEYS.has(key) || isOwnRef(value)) return false;
      return scan(value, this.#opts.blocklist);
    }
    if (Array.isArray(value)) return value.some((v) => this.#hasHit(v, key));
    if (value !== null && typeof value === "object") {
      return Object.entries(value).some(([k, v]) => this.#hasHit(v, k));
    }
    return false;
  }

  #finish(candidates: unknown[]): StreamEvent[] {
    const result: StreamEvent[] = [];
    for (const c of candidates) {
      const parsed = StreamEvent.safeParse(c);
      if (!parsed.success) {
        this.#opts.raise("invalid-event");
        continue;
      }
      if (this.#hasHit(parsed.data)) {
        this.#opts.raise("scanner-hit");
        continue;
      }
      result.push(parsed.data);
    }
    return result;
  }
}
