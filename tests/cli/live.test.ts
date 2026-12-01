import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { formatEvent, readRecording } from "../../src/cli/live.ts";
import { tmp } from "../config/helpers.ts";

describe("recordings", () => {
  const ok = JSON.stringify({ type: "session.started", ts: 1000, project: "demo", session: "s1" });
  it("formats a line", () => {
    expect(formatEvent(JSON.parse(ok))).toBe("00:00:01 demo s1 - session.started");
  });
  it("reads valid lines and aborts on the first invalid one", () => {
    const d = tmp();
    const good = path.join(d, "a.ndjson");
    fs.writeFileSync(good, ok + "\n" + ok + "\n");
    expect(readRecording(good)).toHaveLength(2);
    const bad = path.join(d, "b.ndjson");
    fs.writeFileSync(bad, ok + "\n" + JSON.stringify({ type: "session.started", ts: 1, project: "demo", session: "real-uuid" }) + "\n");
    expect(() => readRecording(bad)).toThrow(/line 2/);
  });
});
