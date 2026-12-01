import { mkdtempSync, rmSync, readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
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
