import { describe, expect, it } from "vitest";
import { DUCK, VOICE_DUCK, createConductor, duckGainAt, duckOps, voiceDuckGainAt, voiceDuckOps } from "../../web/src/audio/conductor.ts";
import { MIN_GAP, PRIORITY, createHerald } from "../../web/src/audio/herald.ts";
import type { Announcement } from "../../web/src/audio/herald.ts";
import { HERALD_IDS, LINES, VOICE_ID, fileOf } from "../../web/src/audio/lines.ts";
import type { BossView, CardView, FrameView, RitualView } from "../../web/src/view.ts";

function frame(over: { ritual?: RitualView; bosses?: BossView[]; card?: CardView | null; pause?: "break" | "away" | "closing"; status?: FrameView["hud"]["status"] } = {}): FrameView {
  return {
    t: 0,
    hall: { theme: "forge", stations: {} as FrameView["hall"]["stations"], trophies: 0, notes: 0, idle: false, night: 0, ...(over.pause ? { pause: over.pause } : {}) },
    actors: [],
    critters: [],
    effects: [],
    card: over.card ?? null,
    hud: { title: "Demo", goals: [], status: over.status ?? "live", ticker: [], counters: [], crowd: 0 },
    ...(over.bosses ? { bosses: over.bosses } : {}),
    ...(over.ritual ? { ritual: over.ritual } : {}),
  };
}
const ritual = (state: RitualView["state"]): RitualView => ({ x: 350, y: 271, state, age: 0, elapsed: 0, done: 0, total: 3, green: 0, red: 0, queued: 0 });
const boss = (state: BossView["state"]): BossView => ({ id: "demo", label: "Demo", x: 300, y: 300, facing: 1, state, age: 0, shake: 0, sinceHit: 99, hp: 1, phase: 0 });
const card = (heading: string, kind: CardView["kind"] = "merged"): CardView => ({ kind, age: 0, seconds: 8, heading, stats: [] });
const ids = (a: Announcement | null): string | null => (a ? a.id : null);

describe("rule 39: the herald's lines", () => {
  it("has two short fixed lines for each occasion and a file name per variant", () => {
    expect(HERALD_IDS).toHaveLength(9);
    for (const id of HERALD_IDS) {
      expect(LINES[id]).toHaveLength(2);
      for (const text of LINES[id]) {
        expect(text.split(/\s+/).length).toBeLessThanOrEqual(8);
        expect(text).toMatch(/^[A-Za-z .,!?']+$/); // plain words: no digits, paths or names
      }
      expect(fileOf(id, 0)).toBe(`${id}-1.mp3`);
      expect(fileOf(id, 1)).toBe(`${id}-2.mp3`);
    }
    expect(LINES["ritual.start"][0]).toBe("The circle is drawn. Will the spell hold?");
    expect(LINES["ritual.broken"][0]).toBe("The circle breaks!");
    expect(LINES["pr.merged"][0]).toBe("Quest complete!");
    expect(VOICE_ID).toBe("pqHfZKP75CvOlQylNhV4");
  });
});

describe("herald: event to sentence", () => {
  it("the first frame is only a baseline", () => {
    const h = createHerald(1);
    expect(h.next(frame({ ritual: ritual("run") }), 0, false)).toBeNull();
  });

  it("maps the ritual, the demon, the cards and the doors to their occasions", () => {
    const cases: [string, FrameView, FrameView, string][] = [
      ["ritual.start", frame(), frame({ ritual: ritual("run") }), "ritual.start"],
      ["ritual.green", frame({ ritual: ritual("run") }), frame({ ritual: ritual("win") }), "ritual.green"],
      ["ritual.broken", frame({ ritual: ritual("run") }), frame({ ritual: ritual("lose") }), "ritual.broken"],
      ["demon.slain", frame({ bosses: [boss("fight")] }), frame({ bosses: [boss("die")] }), "demon.slain"],
      ["pr.merged", frame(), frame({ card: card("Quest complete") }), "pr.merged"],
      ["pr.merged shared", frame(), frame({ card: card("Quest complete · PoE2") }), "pr.merged"],
      ["raid.complete", frame(), frame({ card: card("Daily raid complete") }), "raid.complete"],
      ["doors.close", frame(), frame({ pause: "closing" }), "doors.close"],
      ["doors.open", frame({ status: "paused" }), frame(), "doors.open"],
      ["doors.open after closing", frame({ pause: "closing", status: "paused" }), frame(), "doors.open"],
    ];
    for (const [name, a, b, want] of cases) {
      const h = createHerald(1);
      h.next(a, 0, false);
      expect(ids(h.next(b, 100, false)), name).toBe(want);
    }
  });

  it("says nothing for a cancelled ritual, other cards, a reconnect, or an unchanged frame", () => {
    const quiet: [FrameView, FrameView][] = [
      [frame({ ritual: ritual("run") }), frame({ ritual: ritual("cancel") })],
      [frame(), frame({ card: card("Trial failed", "failed") })],
      [frame(), frame({ card: card("Bug demon slain", "loot") })],
      [frame({ status: "offline" }), frame()],
      [frame({ ritual: ritual("run") }), frame({ ritual: ritual("run") })],
      [frame({ bosses: [boss("die")] }), frame({ bosses: [boss("die")] })],
      [frame({ card: card("Quest complete") }), frame({ card: card("Quest complete") })],
    ];
    for (const [a, b] of quiet) {
      const h = createHerald(1);
      h.next(a, 0, false);
      expect(h.next(b, 100, false)).toBeNull();
    }
  });

  it("a green result that slays the demon speaks the demon line (priority), once", () => {
    const h = createHerald(1);
    h.next(frame({ ritual: ritual("run"), bosses: [boss("fight")] }), 0, false);
    const a = h.next(frame({ ritual: ritual("win"), bosses: [boss("die")], card: card("Bug demon slain", "loot") }), 50, false);
    expect(a).toMatchObject({ id: "demon.slain", priority: true });
    expect(h.next(frame({ ritual: ritual("win"), bosses: [boss("die")], card: card("Bug demon slain", "loot") }), 51, false)).toBeNull();
  });

  it("alternates the two variants per occasion and is the same for the same seed", () => {
    const run = (seed: number): number[] => {
      const h = createHerald(seed);
      const out: number[] = [];
      let t = 0;
      for (let i = 0; i < 4; i++) {
        h.next(frame(), t, false);
        t += 100;
        const a = h.next(frame({ card: card("Quest complete") }), t, false);
        out.push(a?.variant ?? -1);
        h.next(frame(), (t += 100), false);
      }
      return out;
    };
    const a = run(1);
    expect(a.every((v) => v === 0 || v === 1)).toBe(true);
    expect(a[0]).not.toBe(a[1]);
    expect(a[0]).toBe(a[2]);
    expect(run(1)).toEqual(a);
    expect(run(2)).not.toEqual(a);
  });
});

describe("herald: gap, overlap and priority", () => {
  const quest = frame({ card: card("Quest complete") });

  it("keeps a minimum gap, and drops (does not queue) what falls inside it", () => {
    const h = createHerald(1);
    h.next(frame(), 0, false);
    expect(ids(h.next(quest, 10, false))).toBe("pr.merged");
    h.next(frame(), 11, false);
    expect(h.next(frame({ ritual: ritual("run") }), 12, false)).toBeNull(); // inside the gap
    h.next(frame(), 13, false);
    expect(ids(h.next(frame({ ritual: ritual("run") }), 10 + MIN_GAP, false))).toBe("ritual.start");
  });

  it("one line at a time: a normal line waits while another plays", () => {
    const h = createHerald(1);
    h.next(frame(), 0, false);
    expect(h.next(quest, 100, true)).toBeNull();
  });

  it("the circle breaking and the demon's death cut in on the gap and on a playing line", () => {
    expect(PRIORITY.has("ritual.broken")).toBe(true);
    expect(PRIORITY.has("demon.slain")).toBe(true);
    expect(PRIORITY.has("pr.merged")).toBe(false);
    const h = createHerald(1);
    h.next(frame({ ritual: ritual("run") }), 0, false);
    expect(ids(h.next(frame({ card: card("Quest complete"), ritual: ritual("run") }), 1, false))).toBe("pr.merged");
    const a = h.next(frame({ ritual: ritual("lose") }), 2, true);
    expect(a).toMatchObject({ id: "ritual.broken", priority: true });
  });

  it("reset makes the next frame a baseline", () => {
    const h = createHerald(1);
    h.next(frame(), 0, false);
    h.reset();
    expect(h.next(frame({ ritual: ritual("run") }), 100, false)).toBeNull();
  });
});

describe("herald: ducking (conductor, pure)", () => {
  it("holds the duck for the whole line plus a tail, then releases slowly", () => {
    const ops = voiceDuckOps(10, 3);
    expect(ops[0]).toEqual({ kind: "cancel", t: 10 });
    expect(ops[1]).toEqual({ kind: "target", t: 10, value: VOICE_DUCK.depth, tc: VOICE_DUCK.attack });
    expect(ops[2]).toEqual({ kind: "target", t: 10 + 3 + VOICE_DUCK.tail, value: 1, tc: VOICE_DUCK.release });
    expect(voiceDuckGainAt(10, 3, 9)).toBe(1);
    expect(voiceDuckGainAt(10, 3, 10.5)).toBeCloseTo(VOICE_DUCK.depth, 1);
    expect(voiceDuckGainAt(10, 3, 12.9)).toBeCloseTo(VOICE_DUCK.depth, 2); // still down at the end of the line
    expect(voiceDuckGainAt(10, 3, 20)).toBeGreaterThan(0.99);
    // deeper than the cue duck of rule 36, so speech stays clear
    expect(VOICE_DUCK.depth).toBeLessThan(DUCK.depth);
  });

  it("the cue duck can be held longer and is unchanged otherwise", () => {
    expect(duckOps(5)).toEqual([
      { kind: "cancel", t: 5 },
      { kind: "target", t: 5, value: DUCK.depth, tc: DUCK.attack },
      { kind: "target", t: 5 + DUCK.hold, value: 1, tc: DUCK.release },
    ]);
    expect(duckOps(5, 0.3, 4)[2]).toEqual({ kind: "target", t: 9, value: 1, tc: DUCK.release });
    expect(duckGainAt([5], 5.5)).toBeCloseTo(DUCK.depth, 1);
  });

  it("the music conductor does not depend on the herald", () => {
    const c = createConductor();
    expect(c.step(frame()).variant).toBe("normal");
  });
});
