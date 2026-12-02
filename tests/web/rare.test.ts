import { describe, expect, it } from "vitest";
import { StreamEvent } from "../../src/events.ts";
import { EVENT_GAP, EVENT_SOUNDS, createCues } from "../../web/src/audio/cues.ts";
import { createHerald } from "../../web/src/audio/herald.ts";
import { LINES } from "../../web/src/audio/lines.ts";
import { demoSource } from "../../web/src/source/demo.ts";
import type { Stage } from "../../web/src/stage/api.ts";
import { createStage } from "../../web/src/stage/index.ts";
import type { EffectView, FrameView } from "../../web/src/view.ts";
import { EFFECT_SECONDS, LEGENDARY_LINES, STREAK_RUNS, STREAK_SECONDS } from "../../web/src/view.ts";

const P = "demo";
const T0 = Date.UTC(2026, 0, 1, 9, 5);
const DT = 1 / 30;
const mk = (): Stage => {
  const st = createStage({ project: P });
  st.setLink("live");
  st.apply({ type: "session.started", ts: T0, project: P, session: "s1" });
  return st;
};
const run = (st: Stage, s: number): void => {
  for (let i = 0; i < Math.round(s * 30); i++) st.step(DT);
};
const merged = (extra: object): StreamEvent => ({ type: "pr.merged", ts: T0, project: P, number: 1, ...extra }) as StreamEvent;
const ci = (ok: boolean): StreamEvent => ({ type: "ci.finished", ts: T0, project: P, ok });
const kinds = (st: Stage): string[] => st.view().effects.map((e) => e.kind);

describe("rule 42: a legendary find", () => {
  it("a merged PR over 1000 changed lines opens a golden chest in the middle of the hall, instead of the plain chest", () => {
    const st = mk();
    st.apply(merged({ additions: 900, deletions: 101 }));
    expect(kinds(st)).toContain("legendary");
    expect(kinds(st)).not.toContain("chest");
    expect(st.view().hud.ticker.map((l) => l.text)).toContain("A legendary find · demo");
    expect(st.view().card).toBeNull(); // the merge card waits for the chest
    run(st, 4.6);
    expect(st.view().card?.kind).toBe("merged"); // and comes after it, with the cheer
    run(st, EFFECT_SECONDS.legendary + 0.2);
    expect(kinds(st)).not.toContain("legendary");
  });

  it("exactly 1000 lines, fewer, or no numbers at all are an ordinary merge", () => {
    for (const extra of [{ additions: 600, deletions: 400 }, { additions: 10, deletions: 2 }, {}, { additions: 1001 - 1 }]) {
      const st = mk();
      st.apply(merged(extra));
      expect(kinds(st), JSON.stringify(extra)).toContain("chest");
      expect(kinds(st)).not.toContain("legendary");
    }
    expect(LEGENDARY_LINES).toBe(1000);
  });
});

describe("rule 42: a streak of green runs", () => {
  it("five greens in a row hang a glory banner for 20 s and write one ticker line", () => {
    const st = mk();
    for (let i = 0; i < STREAK_RUNS - 1; i++) st.apply(ci(true));
    expect(st.view().hall.streak).toBeUndefined();
    st.apply(ci(true));
    run(st, 1);
    expect(st.view().hall.streak).toMatchObject({ count: 5, label: "demo" });
    expect(st.view().hud.ticker.map((l) => l.text).filter((t) => t.includes("green runs in a row"))).toEqual(["5 green runs in a row · demo"]);
    run(st, STREAK_SECONDS);
    expect(st.view().hall.streak).toBeUndefined();
  });

  it("a red run in between starts the count again; cancelled runs and other projects change nothing", () => {
    const st = mk();
    for (let i = 0; i < 4; i++) st.apply(ci(true));
    st.apply(ci(false));
    st.apply(ci(true));
    expect(st.view().hall.streak).toBeUndefined();
    for (let i = 0; i < 3; i++) st.apply(ci(true));
    st.apply({ type: "ci.cancelled", ts: T0, project: P });
    expect(st.view().hall.streak).toBeUndefined();
    st.apply(ci(true));
    expect(st.view().hall.streak?.count).toBe(5);
  });

  it("the tenth run hangs a banner again, and the banner is hidden while the hall is paused", () => {
    const st = mk();
    for (let i = 0; i < 5; i++) st.apply(ci(true));
    run(st, STREAK_SECONDS + 1);
    for (let i = 0; i < 5; i++) st.apply(ci(true));
    expect(st.view().hall.streak?.count).toBe(10);
    st.setLink("paused");
    expect(st.view().hall.streak).toBeUndefined();
  });
});

describe("rule 42: night shift", () => {
  it("a commit marked as the first of a night brings the owl and the larger moon, once; plain commits do not", () => {
    const st = mk();
    st.apply({ type: "commit.pushed", ts: T0, project: P, count: 1 });
    expect(kinds(st)).not.toContain("nightshift");
    st.apply({ type: "commit.pushed", ts: T0, project: P, count: 2, night: true });
    expect(kinds(st)).toContain("nightshift");
    expect(kinds(st)).toContain("cart"); // the commit still rolls out as usual
    expect(st.view().hud.ticker.map((l) => l.text)).toContain("Night shift · demo");
    run(st, EFFECT_SECONDS.nightshift + 0.2);
    expect(kinds(st)).not.toContain("nightshift");
  });
});

describe("rule 42: sound and herald", () => {
  const frame = (t: number, effects: EffectView[]): FrameView => ({
    t,
    hall: { theme: "forge", stations: { kitchen: { active: 0, overflow: 0 } } as unknown as FrameView["hall"]["stations"], trophies: 0, notes: 0, idle: false, night: 0 },
    actors: [],
    critters: [],
    effects,
    card: null,
    hud: { title: "Demo", goals: [], status: "live", ticker: [], counters: [], crowd: 0 },
  });

  it("the legendary find has its own fanfare, rate-limited; the owl lands without a sound", () => {
    expect(EVENT_SOUNDS).toContain("legendary");
    const cues = createCues(1);
    cues.derive(frame(0, []));
    const first = cues.derive(frame(0.03, [{ kind: "legendary", age: 0.03 }])).cues;
    expect(first.map((c) => c.sound)).toEqual(["legendary"]);
    expect(EVENT_GAP.legendary).toBeGreaterThan(5);
    const owl = createCues(1);
    owl.derive(frame(0, []));
    expect(owl.derive(frame(0.03, [{ kind: "nightshift", age: 0.03 }])).cues).toEqual([]);
  });

  it("the herald announces a legendary find (priority, two lines), and not a night shift or a streak", () => {
    expect(LINES.legendary).toEqual(["A legendary treasure is found!", "Behold! A legendary treasure!"]);
    const h = createHerald(1);
    h.next(frame(0, []), 0, false);
    const a = h.next(frame(10, [{ kind: "legendary", age: 0 }]), 10, true); // even while another line is playing
    expect(a).toMatchObject({ id: "legendary", priority: true });
    expect(h.next(frame(11, [{ kind: "legendary", age: 1 }]), 11, false)).toBeNull();
    const q = createHerald(1);
    q.next(frame(0, []), 0, false);
    expect(q.next(frame(100, [{ kind: "nightshift", age: 0 }]), 100, false)).toBeNull();
  });
});

describe("rule 42 in the contract and the demo", () => {
  it("commit.pushed carries night only as true", () => {
    expect(StreamEvent.safeParse({ type: "commit.pushed", ts: 1, project: "demo", count: 1, night: true }).success).toBe(true);
    expect(StreamEvent.safeParse({ type: "commit.pushed", ts: 1, project: "demo", count: 1, night: false }).success).toBe(false);
    expect(StreamEvent.safeParse({ type: "commit.pushed", ts: 1, project: "demo", count: 1 }).success).toBe(true);
  });

  it("the demo shows all three at fixed times", () => {
    const out: StreamEvent[] = [];
    const src = demoSource(16);
    src.start((e) => out.push(e), () => undefined);
    for (let i = 0; i < 400 * 30; i++) src.advance?.(1 / 30);
    const t0 = out[0]!.ts;
    const at = (e: StreamEvent): number => Math.round((e.ts - t0) / 1000);
    const big = out.find((e) => e.type === "pr.merged" && (e.additions ?? 0) + (e.deletions ?? 0) > LEGENDARY_LINES);
    expect(big && at(big)).toBe(120);
    const night = out.find((e) => e.type === "commit.pushed" && e.night);
    expect(night && at(night)).toBe(380);
    expect(out.filter((e) => e.type === "ci.finished" && e.ok && e.project === "poe2").length).toBeGreaterThanOrEqual(5);
    for (const e of out) expect(() => StreamEvent.parse(e)).not.toThrow();
  });
});
