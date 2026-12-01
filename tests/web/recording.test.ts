import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { StreamEvent } from "../../src/events.ts";
import { createStage } from "../../web/src/stage/index.ts";
import { expectInvariants } from "./invariants.ts";

const FILE = new URL("../../recordings/poe2-probe.ndjson", import.meta.url);

describe("recording replay", () => {
  it.skipIf(!existsSync(FILE))("replays 3000 events of the local recording within the invariants", () => {
    const events: StreamEvent[] = [];
    for (const line of readFileSync(FILE, "utf8").split("\n")) {
      if (!line.trim()) continue;
      try {
        const r = StreamEvent.safeParse(JSON.parse(line));
        if (r.success) events.push(r.data);
      } catch {
        // skip unparsable lines
      }
    }
    events.sort((a, b) => a.ts - b.ts);
    const stage = createStage({ pace: 20 });
    stage.setLink("live");
    let frame = 0;
    let prev = events[0]?.ts ?? 0;
    for (const e of events.slice(0, 3000)) {
      const gap = Math.min(5, Math.max(0, (e.ts - prev) / 1000));
      prev = e.ts;
      for (let n = Math.round(gap * 30); n > 0; n--) {
        stage.step(1 / 30);
        if (++frame % 10 === 0) expectInvariants(stage.view());
      }
      stage.apply(e);
    }
    expect(stage.view().hud.counters).toHaveLength(4);
  }, 30_000);
});
