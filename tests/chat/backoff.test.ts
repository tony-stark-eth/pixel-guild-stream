import { describe, expect, it } from "vitest";
import { Backoff, isTransient } from "../../src/chat/backoff.ts";

describe("backoff", () => {
  it("doubles 30 s up to 15 min, warns once in and once out, success resets", () => {
    const t = { now: 1_000_000 };
    const warns: string[] = [];
    const b = new Backoff("x", () => t.now, (l) => warns.push(l));
    const waits = [0, 1, 2, 3, 4, 5, 6, 7].map(() => b.failure(500));
    expect(waits).toEqual([30_000, 60_000, 120_000, 240_000, 480_000, 900_000, 900_000, 900_000]);
    expect(warns).toEqual(["chat: x backing off for 30 s (status 500)"]);
    expect(b.until).toBe(t.now + 900_000);
    b.success();
    b.success();
    expect(warns).toHaveLength(2);
    expect(warns[1]).toBe("chat: x recovered");
    expect(b.until).toBe(0);
    expect(b.failure(0)).toBe(30_000);
  });
  it("a 429 waits at least until the reset time", () => {
    const b = new Backoff("x", () => 1_000_000, () => {});
    expect(b.failure(429, 1_000_000 + 200_000)).toBe(200_000);
    expect(b.failure(429, 1_000_000 + 10_000)).toBe(60_000);
  });
  it("knows transient statuses", () => {
    expect([0, 429, 500, 503].every(isTransient)).toBe(true);
    expect([200, 204, 400, 401, 403, 404].some(isTransient)).toBe(false);
  });
});
