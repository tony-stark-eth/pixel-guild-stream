import { mkdtempSync, rmSync, readFileSync, readdirSync, writeFileSync, existsSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Gate, readGateState, writeGateState } from "../../src/gate/gate.ts";
import type { StreamEvent } from "../../src/events.ts";

const ev = (n: number): StreamEvent => ({ type: "session.started", ts: n, project: "p", session: "s1" });

let dir: string;
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
  dir = mkdtempSync(join(tmpdir(), "gate-"));
});
afterEach(() => {
  vi.useRealTimers();
  rmSync(dir, { recursive: true, force: true });
});

async function make(delay = 30) {
  const gate = new Gate({ stateDir: dir, delaySeconds: delay });
  const out: StreamEvent[] = [];
  gate.onRelease((e) => out.push(e));
  await gate.start();
  return { gate, out };
}

describe("Gate", () => {
  it("starts paused with reason startup and persists it", async () => {
    const { gate } = await make();
    expect(gate.paused).toBe(true);
    expect(readGateState(dir)).toMatchObject({ paused: true, reason: "startup" });
    await gate.stop();
  });

  it("drops events while paused", async () => {
    const { gate, out } = await make();
    gate.push(ev(1));
    gate.resume();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(out.map((e) => e.type)).toEqual(["gate.resumed"]);
    await gate.stop();
  });

  it("releases events in order after the delay", async () => {
    const { gate, out } = await make();
    gate.resume();
    gate.push(ev(1));
    await vi.advanceTimersByTimeAsync(10_000);
    gate.push(ev(2));
    await vi.advanceTimersByTimeAsync(19_000);
    expect(out.filter((e) => e.type === "session.started")).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(out.filter((e) => e.type === "session.started").map((e) => (e as { ts: number }).ts)).toEqual([1]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(out.filter((e) => e.type === "session.started")).toHaveLength(2);
    await gate.stop();
  });

  it("pause empties the queue and emits gate.paused immediately", async () => {
    const { gate, out } = await make();
    gate.resume();
    gate.push(ev(1));
    gate.pause("panic");
    expect(out.at(-1)).toMatchObject({ type: "gate.paused", reason: "panic" });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(out.some((e) => e.type === "session.started")).toBe(false);
    expect(readGateState(dir)).toMatchObject({ paused: true, reason: "panic" });
    await gate.stop();
  });

  it("never survives a resume across a restart", async () => {
    const a = await make();
    a.gate.resume();
    await a.gate.stop();
    const b = await make();
    expect(b.gate.paused).toBe(true);
    expect(JSON.parse(readFileSync(join(dir, "gate.json"), "utf8")).reason).toBe("startup");
    await b.gate.stop();
  });

  it("treats a corrupt file as paused", async () => {
    writeFileSync(join(dir, "gate.json"), "{nope");
    const { gate } = await make();
    expect(gate.paused).toBe(true);
    await gate.stop();
  });

  it("picks up a pause written by another process", async () => {
    const { gate, out } = await make();
    gate.resume();
    gate.push(ev(1));
    vi.setSystemTime(1_000_500);
    writeGateState(dir, { paused: true, reason: "manual", since: Date.now() });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(gate.paused).toBe(true);
    expect(out.at(-1)).toMatchObject({ type: "gate.paused", reason: "manual" });
    expect(out.some((e) => e.type === "session.started")).toBe(false);
    await gate.stop();
  });

  it("passes the closing reason from another process into gate.paused", async () => {
    const { gate, out } = await make();
    gate.resume();
    vi.setSystemTime(1_000_500);
    writeGateState(dir, { paused: true, reason: "closing", since: Date.now() });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(out.at(-1)).toMatchObject({ type: "gate.paused", reason: "closing" });
    await gate.stop();
  });

  it("picks up a resume written by another process", async () => {
    const { gate, out } = await make();
    writeGateState(dir, { paused: false, reason: null, since: Date.now() + 5 });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(gate.paused).toBe(false);
    expect(out.at(-1)).toMatchObject({ type: "gate.resumed" });
    await gate.stop();
  });

  it("a deleted file pauses a running gate", async () => {
    const { gate } = await make();
    gate.resume();
    rmSync(join(dir, "gate.json"));
    await vi.advanceTimersByTimeAsync(2_000);
    expect(gate.paused).toBe(true);
    await gate.stop();
  });

  it("writes atomically (no temp file left)", async () => {
    writeGateState(dir, { paused: false, reason: null, since: 1 });
    expect(existsSync(join(dir, "gate.json"))).toBe(true);
    expect(JSON.parse(readFileSync(join(dir, "gate.json"), "utf8")).paused).toBe(false);
    expect(readdirSync(dir)).toEqual(["gate.json"]);
  });
});

describe("Gate warm restart", () => {
  const warmGate = (policy = "h1") => {
    const gate = new Gate({ stateDir: dir, delaySeconds: 0, warm: { policy, log: (l) => logs.push(l) } });
    const out: StreamEvent[] = [];
    gate.onRelease((e) => out.push(e));
    return { gate, out };
  };
  let logs: string[];
  beforeEach(() => {
    logs = [];
  });
  const cycle = async (policy = "h1") => {
    const a = warmGate(policy);
    await a.gate.start();
    a.gate.resume();
    await a.gate.stop();
    logs.length = 0;
  };
  const file = () => join(dir, "warm.json");

  it("stays open after a fresh clean stop with the same policy, and consumes the file", async () => {
    await cycle();
    expect(existsSync(file())).toBe(true);
    expect(JSON.parse(readFileSync(file(), "utf8"))).toEqual({ stoppedAt: 1_000_000, policy: "h1" });
    vi.setSystemTime(1_060_000);
    const b = warmGate();
    await b.gate.start();
    expect(b.gate.paused).toBe(false);
    expect(b.out.map((e) => e.type)).toEqual(["gate.resumed"]);
    expect(readGateState(dir)).toMatchObject({ paused: false });
    expect(logs).toEqual(["gate: warm restart, stays open"]);
    expect(existsSync(file())).toBe(false);
    await b.gate.stop();
  });
  it("starts paused when the file is older than 120 s, and still consumes it", async () => {
    await cycle();
    vi.setSystemTime(1_121_000);
    const b = warmGate();
    await b.gate.start();
    expect(b.gate.paused).toBe(true);
    expect(logs).toEqual(["gate: starts paused (too old)"]);
    expect(existsSync(file())).toBe(false);
    await b.gate.stop();
  });
  it("starts paused when the policy changed", async () => {
    await cycle("h1");
    const b = warmGate("h2");
    await b.gate.start();
    expect(b.gate.paused).toBe(true);
    expect(logs).toEqual(["gate: starts paused (policy changed)"]);
    expect(existsSync(file())).toBe(false);
    await b.gate.stop();
  });
  it("writes no file when the gate was paused at stop", async () => {
    const a = warmGate();
    await a.gate.start();
    await a.gate.stop();
    expect(existsSync(file())).toBe(false);
    logs.length = 0;
    const c = warmGate();
    await c.gate.start();
    c.gate.resume();
    c.gate.pause("manual");
    await c.gate.stop();
    expect(existsSync(file())).toBe(false);
    const d = warmGate();
    await d.gate.start();
    expect(d.gate.paused).toBe(true);
    expect(logs.at(-1)).toBe("gate: starts paused (no warm file)");
    await d.gate.stop();
  });
  it("treats an invalid file as no warm file", async () => {
    writeFileSync(file(), "not json");
    const b = warmGate();
    await b.gate.start();
    expect(b.gate.paused).toBe(true);
    expect(logs).toEqual(["gate: starts paused (no warm file)"]);
    expect(existsSync(file())).toBe(false);
    await b.gate.stop();
  });
  it("writes the file with mode 0600", async () => {
    await cycle();
    expect(statSync(file()).mode & 0o777).toBe(0o600);
  });
});
