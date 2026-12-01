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
  const alive: string[] = [];

  const ts = (): number => EPOCH + Math.round(cur * 1000);
  const send = (e: StreamEvent): void => {
    if (emitFn) emitFn(e);
  };
  const at = (delay: number, fn: () => void): void => {
    const item: Item = { at: cur + delay, seq: seq++, fn };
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
      project: PROJECT,
      session: SESSION,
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
        project: PROJECT,
        session: SESSION,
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
      project: PROJECT,
      session: SESSION,
      agent,
      ms: 800 + rng.int(3200),
    });
  }

  /** The same kind of call two to five times in a row, like a real agent. */
  function repeatCalls(agent: string, tool: ToolKind, n: number, next: () => void): void {
    toolCall(agent, tool, () => {
      if (agent !== "lead" && alive.length > 1 && rng.chance(0.08)) {
        const peers = alive.filter((p) => p !== agent);
        const to = rng.chance(0.4) ? "lead" : rng.chance(0.1) ? null : rng.pick(peers);
        send({ type: "message.sent", ts: ts(), project: PROJECT, session: SESSION, from: agent, to });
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
    alive.push(agent);
    send({
      type: "agent.spawned",
      ts: ts(),
      project: PROJECT,
      session: SESSION,
      agent,
      model,
      kind: rng.pick(KINDS),
      depth: 1,
      parent: "lead",
    });
    const life = short ? 4 + rng.next() * 11 : 60 + rng.next() * 180;
    at(0.3 + rng.next() * 1.2, () => {
      work(agent, cur + life, () => {
        const r = rng.next();
        send({
          type: "agent.finished",
          ts: ts(),
          project: PROJECT,
          session: SESSION,
          agent,
          ok: r < 0.9 ? true : r < 0.95 ? false : null,
        });
        const i = alive.indexOf(agent);
        if (i >= 0) alive.splice(i, 1);
      });
    });
  }

  /** The lead keeps four to eight agents busy. */
  function staffing(): void {
    const target = 4 + rng.int(5);
    if (alive.length < target) {
      toolCall("lead", "delegate", () => undefined);
      at(0.3, () => spawnAgent(false));
    }
    at(8 + rng.next() * 17, staffing);
  }

  function leadWork(): void {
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
      send({ type: "order.received", ts: ts(), project: PROJECT, session: SESSION });
      orders();
    });
  }

  function compactions(): void {
    at(180 + rng.next() * 300, () => {
      send({ type: "context.compacted", ts: ts(), project: PROJECT, session: SESSION });
      compactions();
    });
  }

  function github(): void {
    at(90 + rng.next() * 120, () => {
      const number = ++prN;
      send({
        type: "commit.pushed",
        ts: ts(),
        project: PROJECT,
        count: 1 + rng.int(5),
        branch: "feature/demo-tree",
      });
      at(15, () => {
        send({ type: "pr.opened", ts: ts(), project: PROJECT, number, title: rng.pick(TITLES) });
        at(30, () => {
          const ok = rng.chance(0.85);
          send({ type: "ci.finished", ts: ts(), project: PROJECT, ok, branch: "feature/demo-tree", pr: number });
          if (ok) {
            at(25, () => {
              send({ type: "pr.merged", ts: ts(), project: PROJECT, number, title: rng.pick(TITLES) });
            });
          }
        });
      });
      at(120 + rng.next() * 60, github);
    });
  }

  return {
    start(emit, link) {
      emitFn = emit;
      link("demo");
      clock = 0;
      cur = 0;
      send({
        type: "snapshot",
        ts: ts(),
        paused: false,
        projects: [
          {
            id: PROJECT,
            label: "Demo Guild",
            theme: "forge",
            goals: [{ text: "Ship the planner", due: "2026-03-01" }, { text: "Polish the guild hall" }],
          },
        ],
        sessions: [
          {
            session: SESSION,
            project: PROJECT,
            state: "active",
            agents: [{ agent: "lead", model: "fable", kind: "lead", depth: 0 }],
          },
        ],
      });
      send({ type: "session.started", ts: ts(), project: PROJECT, session: SESSION });
      at(1.5, leadWork);
      at(2, () => {
        for (let i = 0; i < 3; i++) at(i * 0.8, () => spawnAgent(false));
      });
      at(12, staffing);
      at(330, burst);
      orders();
      compactions();
      github();
    },
    advance(dt) {
      if (!emitFn) return;
      const target = clock + dt;
      while (queue.length > 0 && (queue[0] as Item).at <= target) {
        const item = queue.shift() as Item;
        cur = item.at;
        item.fn();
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
