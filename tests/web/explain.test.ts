import { describe, expect, it } from "vitest";
import type { StreamEvent } from "../../src/events.ts";
import { STATIONS } from "../../web/src/layout.ts";
import { createDirector } from "../../web/src/stage/director.ts";
import type { Stage } from "../../web/src/stage/api.ts";
import { createStage } from "../../web/src/stage/index.ts";
import { strings } from "../../web/src/stage/strings.ts";
import { EXPLAIN_EVERY, EXPLAIN_SECONDS, STATION_FOR_TOOL } from "../../web/src/view.ts";

const P = "demo";
const T0 = Date.UTC(2026, 0, 1, 9, 5);
const DT = 1 / 30;
const snap = (paused = false): StreamEvent => ({ type: "snapshot", ts: T0, paused, projects: [{ id: P, label: "Demo", theme: "forge", goals: [] }], sessions: [] }) as StreamEvent;
const mk = (explain?: boolean): Stage => {
  const st = createStage({ project: P, ...(explain === undefined ? {} : { explain }) });
  st.setLink("live");
  st.apply(snap());
  return st;
};
const run = (st: { step(dt: number): void }, s: number): void => {
  for (let i = 0; i < Math.round(s * 30); i++) st.step(DT);
};
const shown = (st: Stage): number | null => st.view().hud.explain?.variant ?? null;

describe("rule 43: the explainer card", () => {
  it("shows once soon after the first live snapshot, for 12 s, and not again before the next turn", () => {
    const st = mk();
    expect(shown(st)).toBeNull();
    run(st, 4);
    expect(shown(st)).toBe(0);
    expect(st.view().hud.explain).toMatchObject({ seconds: EXPLAIN_SECONDS });
    run(st, EXPLAIN_SECONDS);
    expect(shown(st)).toBeNull();
    run(st, EXPLAIN_EVERY - EXPLAIN_SECONDS - 20);
    expect(shown(st)).toBeNull();
    run(st, 25);
    expect(shown(st)).toBe(1); // the next variant, about 4 minutes after the last began
  });

  it("the three variants take turns and start over", () => {
    const st = mk();
    const seen: number[] = [];
    let last: number | null = null;
    for (let i = 0; i < 1100 * 30; i++) {
      st.step(DT);
      const v = shown(st);
      if (v !== null && v !== last) seen.push(v);
      last = v;
    }
    expect(seen.slice(0, 4)).toEqual([0, 1, 2, 0]);
  });

  it("shows again after a pause ends (a stream start), but not after a plain reconnect", () => {
    const st = mk();
    run(st, EXPLAIN_SECONDS + 5);
    expect(shown(st)).toBeNull();
    st.setLink("offline");
    st.setLink("live");
    st.apply(snap());
    run(st, 10);
    expect(shown(st)).toBeNull(); // a deploy is no start
    st.apply({ type: "gate.paused", ts: T0, reason: "manual" });
    st.apply({ type: "gate.resumed", ts: T0 });
    st.apply(snap());
    run(st, 10);
    expect(shown(st)).not.toBeNull();
  });

  it("is never up during a ritual or its result, a demon, a legendary chest or a result card; it waits and comes later", () => {
    const st = mk();
    st.apply({ type: "ci.started", ts: T0, project: P, total: 2 } as StreamEvent);
    run(st, 20);
    expect(shown(st)).toBeNull(); // due, but the circle is lit
    st.apply({ type: "ci.finished", ts: T0, project: P, ok: false } as StreamEvent);
    run(st, 3);
    expect(shown(st)).toBeNull(); // the circle cracks, the demon comes
    run(st, 14);
    expect(shown(st)).toBeNull(); // the demon stands
    st.apply({ type: "ci.finished", ts: T0, project: P, ok: true } as StreamEvent); // slain
    run(st, 8);
    expect(shown(st)).not.toBeNull(); // quiet at last
    // a merge card or a legendary find during the card withdraws it
    st.apply({ type: "pr.merged", ts: T0, project: P, number: 1, additions: 900, deletions: 300 } as StreamEvent);
    run(st, 0.1);
    expect(shown(st)).toBeNull();
    run(st, 10);
    expect(shown(st)).toBeNull(); // chest and card are up
  });

  it("is withdrawn at once when a ritual starts while it shows, and is hidden while the hall is paused", () => {
    const st = mk();
    run(st, 5);
    expect(shown(st)).not.toBeNull();
    st.apply({ type: "ci.started", ts: T0, project: P } as StreamEvent);
    run(st, 0.1);
    expect(shown(st)).toBeNull();
    const p = mk();
    run(p, 5);
    p.setLink("paused");
    expect(shown(p)).toBeNull();
  });

  it("explain=false turns it off, also through the director (the clips use that)", () => {
    const st = mk(false);
    run(st, 600);
    expect(shown(st)).toBeNull();
    for (const explain of [undefined, false] as const) {
      const d = createDirector({ project: P, ...(explain === undefined ? {} : { explain }) });
      d.setLink("live");
      d.apply(snap());
      run(d, 5);
      expect(d.view().hud.explain === undefined).toBe(explain === false);
    }
  });
});

describe("rule 43: the texts", () => {
  it("are three variants of a title and three lines with an icon, fixed and short", () => {
    expect(strings.explain.variants).toHaveLength(3);
    for (const v of strings.explain.variants) {
      expect(v.lines).toHaveLength(3);
      expect(v.title.length).toBeLessThanOrEqual(30);
      for (const l of v.lines) {
        expect(l.icon).toMatch(/^[a-z]+$/);
        expect(l.text.length).toBeLessThanOrEqual(46);
      }
    }
    const all = strings.explain.variants.flatMap((v) => v.lines.map((l) => l.text)).join("\n");
    expect(all).toContain("Every figure is a real AI coding agent");
    expect(all).toContain("!bet green or !bet red");
    expect(all).toContain("!cheer");
    expect(all).toContain("!attack");
  });

  it("the legend matches the real stations: the signs and the tools that use them", () => {
    const signs = Object.fromEntries(Object.entries(STATIONS).map(([k, v]) => [k, v.sign]));
    expect(signs["library"]).toBe("LIBRARY");
    expect(signs["forge"]).toBe("FORGE");
    expect(signs["kitchen"]).toBe("ALCHEMY");
    expect(signs["yard"]).toBe("TRAINING");
    expect(signs["tower"]).toBe("RAVENS");
    expect(signs["board"]).toBe("QUESTS");
    expect(STATION_FOR_TOOL.read).toBe("library"); // reading code
    expect(STATION_FOR_TOOL.write).toBe("forge"); // writing code
    expect(STATION_FOR_TOOL.run).toBe("kitchen"); // running commands
    expect(STATION_FOR_TOOL.test).toBe("yard"); // tests
    expect(STATION_FOR_TOOL.web).toBe("tower"); // web lookups
    const legend = strings.explain.variants[1]!.lines.map((l) => l.text).join(" ");
    for (const w of ["Library: reading", "Forge: writing", "Alchemy: running commands", "Training: tests", "Ravens: web", "Quests: orders"]) expect(legend).toContain(w);
  });
});
