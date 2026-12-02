/**
 * An invented but plausible session, driven by simulated time. Same seed, same
 * events. No Math.random(), no Date.now(): events appear only in `advance(dt)`.
 */
import type { AgentKind, StreamEvent, ToolKind } from "../../../src/events.ts";
import type { EventSource } from "../stage/api.ts";
import { createRng } from "../stage/rng.ts";

const EPOCH = Date.UTC(2026, 0, 1, 9, 0);
const PROJECT = "demo";
const SESSION = "s1";

/** A project of the demo: its own lead and agents. Only the first one has bursts and compactions. */
interface Ctx {
  project: string;
  session: string;
  /** Agents the lead keeps busy: min + 0..span-1. */
  min: number;
  span: number;
  /** Quiet from `quietAt` to `wakeAt`: no new work, the session goes idle in between (rule 27). */
  quietAt?: number;
  wakeAt?: number;
  /** Instead of going idle, the session runs into the usage limit here (rule 28). */
  exhaustAt?: number;
}
const MAIN: Ctx = { project: PROJECT, session: SESSION, min: 4, span: 5 };
const SIDES: readonly Ctx[] = [
  { project: "tcg-scanner", session: "s2", min: 1, span: 3, quietAt: 150, wakeAt: 320, exhaustAt: 200 },
  { project: "poe2", session: "s3", min: 1, span: 2, quietAt: 40, wakeAt: 330 },
];

const TOOL_MIX: readonly (readonly [ToolKind, number])[] = [
  ["run", 52],
  ["search", 14],
  ["read", 12],
  ["git", 6],
  ["container", 5],
  ["write", 5],
  ["test", 3],
  ["web", 2],
  ["other", 1],
];

const FILES = [
  "src/planner/tree.ts",
  "src/planner/graph.ts",
  "src/planner/passives.ts",
  "src/ui/panel.tsx",
  "src/ui/theme.css",
  "docs/design.md",
  "README.md",
  "package.json",
  "tests/planner/tree.test.ts",
];

const TITLES = [
  "Add passive tree search",
  "Fix ascendancy layout",
  "Speed up graph import",
  "Polish the build summary",
  "Cache the item database",
];

const KINDS: readonly AgentKind[] = ["general", "explore", "fetch", "custom"];

interface Item {
  ctx: Ctx;
  at: number;
  seq: number;
  fn: () => void;
}

export function demoSource(seed: number): EventSource {
  const rng = createRng(seed);
  let emitFn: ((e: StreamEvent) => void) | null = null;
  let clock = 0;
  let cur = 0;
  let seq = 0;
  const queue: Item[] = [];
  let callN = 0;
  let agentN = 0;
  let prN = 100;
  let ctx: Ctx = MAIN;
  const aliveBySession = new Map<string, string[]>();
  const al = (): string[] => {
    let list = aliveBySession.get(ctx.session);
    if (!list) {
      list = [];
      aliveBySession.set(ctx.session, list);
    }
    return list;
  };

  const ts = (): number => EPOCH + Math.round(cur * 1000);
  const send = (e: StreamEvent): void => {
    if (emitFn) emitFn(e);
  };
  const at = (delay: number, fn: () => void): void => {
    const item: Item = { ctx, at: cur + delay, seq: seq++, fn };
    let i = queue.length;
    while (i > 0) {
      const q = queue[i - 1] as Item;
      if (q.at < item.at || (q.at === item.at && q.seq < item.seq)) break;
      i--;
    }
    queue.splice(i, 0, item);
  };

  function pickTool(): ToolKind {
    let r = rng.next() * 100;
    for (const [tool, w] of TOOL_MIX) {
      r -= w;
      if (r < 0) return tool;
    }
    return "run";
  }

  function toolCall(agent: string, forced: ToolKind | null, done: () => void): void {
    const tool = forced ?? pickTool();
    const call = `c${++callN}`;
    const wantsFile = tool === "read" || tool === "write" ? rng.chance(0.6) : rng.chance(0.08);
    const duration = 0.3 + rng.next() * rng.next() * 7.7;
    const started: Extract<StreamEvent, { type: "tool.started" }> = {
      type: "tool.started",
      ts: ts(),
      project: ctx.project,
      session: ctx.session,
      agent,
      call,
      tool,
    };
    if (wantsFile) started.file = rng.pick(FILES);
    send(started);
    at(duration, () => {
      send({
        type: "tool.finished",
        ts: ts(),
        project: ctx.project,
        session: ctx.session,
        agent,
        call,
        ok: rng.chance(0.9),
      });
      done();
    });
  }

  function think(agent: string): void {
    send({
      type: "thinking",
      ts: ts(),
      project: ctx.project,
      session: ctx.session,
      agent,
      ms: 800 + rng.int(3200),
    });
  }

  /** The same kind of call two to five times in a row, like a real agent. */
  function repeatCalls(agent: string, tool: ToolKind, n: number, next: () => void): void {
    toolCall(agent, tool, () => {
      if (agent !== "lead" && al().length > 1 && rng.chance(0.08)) {
        const peers = al().filter((p) => p !== agent);
        const to = rng.chance(0.4) ? "lead" : rng.chance(0.1) ? null : rng.pick(peers);
        send({ type: "message.sent", ts: ts(), project: ctx.project, session: ctx.session, from: agent, to });
      }
      if (n > 1) at(0.1 + rng.next() * 0.8, () => repeatCalls(agent, tool, n - 1, next));
      else next();
    });
  }

  function work(agent: string, deadline: number, done: () => void): void {
    if (cur >= deadline) {
      done();
      return;
    }
    if (rng.chance(0.25)) think(agent);
    repeatCalls(agent, pickTool(), 2 + rng.int(4), () => at(0.2 + rng.next() * 1.8, () => work(agent, deadline, done)));
  }

  function spawnAgent(short: boolean): void {
    agentN = (agentN % 9999) + 1;
    const model = rng.chance(0.65) ? "sonnet" : "haiku";
    const agent = `${model}-${agentN}`;
    al().push(agent);
    send({
      type: "agent.spawned",
      ts: ts(),
      project: ctx.project,
      session: ctx.session,
      agent,
      model,
      kind: rng.pick(KINDS),
      depth: 1,
      parent: "lead",
    });
    const life = short ? 4 + rng.next() * 11 : ctx.quietAt !== undefined ? 15 + rng.next() * 10 : 60 + rng.next() * 180;
    at(0.3 + rng.next() * 1.2, () => {
      work(agent, cur + life, () => {
        const r = rng.next();
        send({
          type: "agent.finished",
          ts: ts(),
          project: ctx.project,
          session: ctx.session,
          agent,
          ok: r < 0.9 ? true : r < 0.95 ? false : null,
        });
        const i = al().indexOf(agent);
        if (i >= 0) al().splice(i, 1);
      });
    });
  }

  /** The lead keeps four to eight agents busy. */
  /** True (and the caller must stop) while this project sleeps; it is called again at wake-up. */
  function sleeping(again: () => void): boolean {
    const { quietAt, wakeAt } = ctx;
    if (quietAt === undefined || wakeAt === undefined || cur < quietAt || cur >= wakeAt) return false;
    at(wakeAt - cur + 0.2, again);
    return true;
  }

  function staffing(): void {
    if (sleeping(staffing)) return;
    const target = ctx.min + rng.int(ctx.span);
    if (al().length < target) {
      toolCall("lead", "delegate", () => undefined);
      at(0.3, () => spawnAgent(false));
    }
    at(8 + rng.next() * 17, staffing);
  }

  function leadWork(): void {
    if (sleeping(leadWork)) return;
    if (rng.chance(0.5)) think("lead");
    const tool = rng.pick<ToolKind>(["read", "read", "search", "write", "run", "run"]);
    repeatCalls("lead", tool, 2 + rng.int(3), () => at(4 + rng.next() * 16, leadWork));
  }

  function burst(): void {
    toolCall("lead", "delegate", () => undefined);
    for (let i = 0; i < 30; i++) at((i * 2) / 29, () => spawnAgent(true));
    at(450 + rng.next() * 60, burst);
  }

  function orders(): void {
    at(60 + rng.next() * 120, () => {
      send({ type: "order.received", ts: ts(), project: ctx.project, session: ctx.session });
      orders();
    });
  }

  function compactions(): void {
    at(180 + rng.next() * 300, () => {
      send({ type: "context.compacted", ts: ts(), project: ctx.project, session: ctx.session });
      compactions();
    });
  }

  /** Rule 42: the three rare events at fixed times (no randomness). */
  function rare(): void {
    // a legendary find: a merged PR of 1520 changed lines
    at(120, () => send({ type: "pr.merged", ts: ts(), project: PROJECT, number: 150, title: "Rewrite the planner core", additions: 1180, deletions: 340, files: 41 }));
    // a streak: five green runs in a row for one project
    for (const after of [330, 334, 338, 342, 346]) at(after, () => send({ type: "ci.finished", ts: ts(), project: "poe2", ok: true }));
    // night shift: the first commit of a night
    at(380, () => send({ type: "commit.pushed", ts: ts(), project: PROJECT, count: 2, branch: "main", night: true }));
  }

  /** Rule 41: viewers come and go and strike or bet, on a fixed schedule (no randomness). */
  function viewers(): void {
    const COLORS = ["#e05a4a", "#4a8ae0", "#5fbf5a", "#e0a23a", "#8a6ae0", "#3fb6a8", "#d06ab8", "#d8d04a"];
    const present = (n: number): void =>
      send({ type: "viewers.present", ts: ts(), apprentices: COLORS.slice(0, n).map((color, slot) => ({ slot, color })) });
    // rule 40: the red quest of the other project is closed without a merge
    at(300, () => send({ type: "pr.closed", ts: ts(), project: "tcg-scanner", number: 12 }));
    for (const [after, n] of [[20, 4], [60, 5], [120, 6], [200, 7], [420, 5], [520, 8]] as const) at(after, () => present(n));
    for (const [after, slot] of [[70, 1], [95, 3], [140, 0], [215, 2], [230, 4], [260, 1]] as const) at(after, () => send({ type: "viewer.attacked", ts: ts(), slot }));
    for (const [after, slot, side] of [[185, 2, "green"], [195, 0, "red"], [205, 3, "green"], [440, 1, "green"]] as const) at(after, () => send({ type: "viewer.bet", ts: ts(), slot, side }));
  }

  function github(): void {
    at(90 + rng.next() * 120, () => {
      const number = ++prN;
      send({
        type: "commit.pushed",
        ts: ts(),
        project: ctx.project,
        count: 1 + rng.int(5),
        branch: "feature/demo-tree",
      });
      at(15, () => {
        send({ type: "pr.opened", ts: ts(), project: ctx.project, number, title: rng.pick(TITLES) });
        // rule 37: the ritual while CI runs: jobs finish one by one, bets come in (fixed times, no randomness)
        const project = ctx.project;
        at(1, () => send({ type: "ci.started", ts: ts(), project, run: number, total: 4, branch: "feature/demo-tree", pr: number }));
        for (const [after, commits] of [[6, 2], [19, 3]] as const) at(after, () => send({ type: "quest.commits", ts: ts(), project, number, commits }));
        for (const [after, done] of [[8, 1], [15, 2], [23, 3]] as const) {
          at(after, () => send({ type: "ci.progress", ts: ts(), project, run: number, done, total: 4 }));
        }
        for (const [after, green, red] of [[3, 2, 0], [6, 3, 1], [11, 5, 1], [17, 7, 2], [22, 8, 3]] as const) {
          at(after, () => send({ type: "bet.tally", ts: ts(), project, green, red }));
        }
        at(30, () => {
          const ok = rng.chance(0.85);
          send({ type: "ci.finished", ts: ts(), project: ctx.project, run: number, ok, branch: "feature/demo-tree", pr: number });
          if (ok) {
            at(25, () => {
              send({ type: "pr.merged", ts: ts(), project: ctx.project, number, title: rng.pick(TITLES) });
            });
          }
        });
      });
      at(120 + rng.next() * 60, github);
    });
  }

  const withCtx = (c: Ctx, fn: () => void): void => {
    const saved = ctx;
    ctx = c;
    fn();
    ctx = saved;
  };

  return {
    start(emit, link) {
      emitFn = emit;
      link("demo");
      clock = 0;
      cur = 0;
      const all = [MAIN, ...SIDES];
      send({
        type: "snapshot",
        ts: ts(),
        paused: false,
        raid: { done: 0, goal: 3, label: "Daily raid" },
        // rule 40: the quest board and rule 41: the first apprentices are there from the start
        quests: [
          { project: PROJECT, number: 98, title: "Add passive tree search", commits: 3, ci: "green" as const },
          { project: PROJECT, number: 99, title: "Fix ascendancy layout order", commits: 5, ci: "running" as const },
          { project: "tcg-scanner", number: 12, title: "Speed up graph import", commits: 2, ci: "red" as const },
        ],
        apprentices: [
          { slot: 0, color: "#e05a4a" },
          { slot: 1, color: "#4a8ae0" },
          { slot: 2, color: "#5fbf5a" },
        ],
        projects: [
          {
            id: PROJECT,
            label: "Demo Guild",
            theme: "forge",
            goals: [{ text: "Ship the planner", due: "2026-03-01" }, { text: "Polish the guild hall" }],
          },
          { id: "tcg-scanner", label: "TCG Scanner", short: "TCG", theme: "forge", goals: [{ text: "Scan 100 cards", due: "2026-02-14" }] },
          { id: "poe2", label: "PoE2 Build Planner", short: "PoE2", theme: "forge", goals: [{ text: "Ready for 1.0", due: "2026-12-11" }] },
        ],
        sessions: all.map((c) => ({
          session: c.session,
          project: c.project,
          state: "active" as const,
          agents: [{ agent: "lead", model: "fable" as const, kind: "lead" as const, depth: 0 }],
        })),
      });
      for (const c of all) send({ type: "session.started", ts: ts(), project: c.project, session: c.session });
      at(1.5, leadWork);
      at(2, () => {
        for (let i = 0; i < 3; i++) at(i * 0.8, () => spawnAgent(false));
      });
      at(12, staffing);
      at(330, burst);
      orders();
      compactions();
      github();
      viewers();
      rare();
      for (const c of SIDES) {
        withCtx(c, () => {
          if (c.quietAt !== undefined && c.wakeAt !== undefined) {
            if (c.exhaustAt !== undefined) {
              at(c.exhaustAt, () => send({ type: "session.exhausted", ts: ts(), project: ctx.project, session: ctx.session }));
            } else {
              at(c.quietAt + 35, () => send({ type: "session.idle", ts: ts(), project: ctx.project, session: ctx.session }));
            }
            at(c.wakeAt, () => send({ type: "session.active", ts: ts(), project: ctx.project, session: ctx.session }));
          }
          at(3 + rng.next() * 3, leadWork);
          at(6 + rng.next() * 6, staffing);
          if (c.quietAt === undefined) orders();
          github();
        });
      }
    },
    advance(dt) {
      if (!emitFn) return;
      const target = clock + dt;
      while (queue.length > 0 && (queue[0] as Item).at <= target) {
        const item = queue.shift() as Item;
        cur = item.at;
        ctx = item.ctx;
        item.fn();
        ctx = MAIN;
      }
      clock = target;
      cur = target;
    },
    stop() {
      emitFn = null;
      queue.length = 0;
    },
  };
}
