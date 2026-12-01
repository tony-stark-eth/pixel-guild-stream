import { describe, expect, it } from "vitest";
import { DUCK, FADE_IN, FADE_OUT, createConductor, duckGainAt, duckOps } from "../../web/src/audio/conductor.ts";
import { BARS, BEATS_PER_BAR, createPhraseStream, createPlanner, inMode, thinForBreak } from "../../web/src/audio/tune.ts";
import type { BossView, FrameView } from "../../web/src/view.ts";

type Over = { t?: number; status?: FrameView["hud"]["status"]; pause?: "break" | "away" | "closing"; idle?: boolean; bosses?: BossView[] };

function frame(over: Over = {}): FrameView {
  return {
    t: over.t ?? 0,
    hall: { theme: "forge", stations: {}, trophies: 0, notes: 0, idle: over.idle ?? false, night: 0, ...(over.pause ? { pause: over.pause } : {}) },
    actors: [],
    critters: [],
    effects: [],
    card: null,
    hud: { title: "Demo", goals: [], status: over.status ?? "live", ticker: [], counters: [], crowd: 0 },
    ...(over.bosses ? { bosses: over.bosses } : {}),
  } as unknown as FrameView;
}

const boss = (state: BossView["state"], id = "p"): BossView => ({ id, label: "p", x: 0, y: 0, facing: 1, state, age: 0, shake: 0, sinceHit: 9, hp: 1, phase: 0 });

describe("tune: phrases", () => {
  const ids = (seed: number, n: number, kind: "folk" | "boss" = "folk"): string[] => {
    const s = createPhraseStream(seed, kind);
    return Array.from({ length: n }, () => s.next().id);
  };

  it("is the same for the same seed and another for another", () => {
    expect(ids(7, 12)).toEqual(ids(7, 12));
    expect(ids(8, 12)).not.toEqual(ids(7, 12));
  });

  it("does not repeat a phrase within ten minutes", () => {
    for (const seed of [1, 2, 3, 4]) {
      const s = createPhraseStream(seed, "folk");
      let seconds = 0;
      const seen = new Set<string>();
      while (seconds < 600) {
        const p = s.next();
        expect(seen.has(p.id)).toBe(false);
        seen.add(p.id);
        seconds += (p.beats * 60) / p.bpm;
      }
      expect(seen.size).toBeGreaterThanOrEqual(4);
    }
  });

  it("is 8 bars of folk mode at 80..100 BPM, every note in the mode", () => {
    const s = createPhraseStream(3, "folk");
    for (let i = 0; i < 60; i++) {
      const p = s.next();
      expect(["dorian", "mixolydian"]).toContain(p.mode);
      expect(p.bpm).toBeGreaterThanOrEqual(80);
      expect(p.bpm).toBeLessThanOrEqual(100);
      expect(p.beats).toBe(BARS * BEATS_PER_BAR);
      for (const e of p.events) {
        expect(e.beat).toBeGreaterThanOrEqual(0);
        expect(e.beat).toBeLessThan(p.beats);
        expect(e.vel).toBeGreaterThan(0);
        expect(e.vel).toBeLessThanOrEqual(1);
        if (e.part === "bass" || e.part === "lute" || e.part === "flute") {
          expect(inMode(p.mode, e.midi)).toBe(true);
          expect(e.midi).toBeGreaterThanOrEqual(36);
          expect(e.midi).toBeLessThanOrEqual(84);
        }
      }
      expect(p.events.some((e) => e.part === "flute")).toBe(true);
      expect(p.events.some((e) => e.part === "frame")).toBe(true);
    }
  });

  it("makes the boss theme tenser: minor, faster, more drum", () => {
    const folk = createPhraseStream(5, "folk").next();
    const dark = createPhraseStream(5, "boss").next();
    expect(dark.mode).toBe("phrygian");
    expect(dark.bpm).toBeGreaterThan(100);
    const drums = (p: typeof folk): number => p.events.filter((e) => e.part === "frame" || e.part === "rim" || e.part === "jingle").length;
    expect(drums(dark)).toBeGreaterThan(drums(folk) * 1.3);
  });
});

describe("tune: planner and variants", () => {
  it("plays the bars of a phrase in order, then the next phrase", () => {
    const pl = createPlanner(1);
    const bars = Array.from({ length: 17 }, () => pl.nextBar("normal"));
    expect(bars.map((b) => b.bar)).toEqual([...Array(8).keys(), ...Array(8).keys(), 0]);
    expect(bars.map((b) => b.phrase)).toEqual([...Array(8).fill(0), ...Array(8).fill(1), 2]);
    for (const b of bars) expect(b.length).toBeGreaterThan(2.3);
  });

  it("selects the boss stream for boss, and goes back to the folk stream where it stopped", () => {
    const pl = createPlanner(1);
    for (let i = 0; i < 3; i++) pl.nextBar("normal");
    const a = pl.nextBar("boss");
    const b = pl.nextBar("boss");
    expect([a.variant, a.bar, b.bar]).toEqual(["boss", 0, 1]);
    const back = pl.nextBar("normal");
    expect([back.variant, back.phrase, back.bar]).toEqual(["normal", 0, 3]);
    // Entering the boss theme again starts at its head.
    expect(pl.nextBar("boss").bar).toBe(0);
  });

  it("is deterministic per seed", () => {
    const run = (seed: number) => {
      const pl = createPlanner(seed);
      return Array.from({ length: 20 }, (_, i) => pl.nextBar(i < 10 ? "normal" : "break"));
    };
    expect(run(4)).toEqual(run(4));
    expect(run(5)).not.toEqual(run(4));
  });

  it("break plays at most about half the notes and no tambourine", () => {
    const p = createPhraseStream(2, "folk").next();
    const thin = thinForBreak(p.events);
    expect(thin.length).toBeLessThanOrEqual(p.events.length * 0.6);
    expect(thin.length).toBeGreaterThan(p.events.length * 0.15);
    expect(thin.some((e) => e.part === "jingle" || e.part === "rim")).toBe(false);
    expect(thin.some((e) => e.part === "bass")).toBe(true);
    const count = (v: "normal" | "break"): number => {
      const pl = createPlanner(2);
      return Array.from({ length: 8 }, () => pl.nextBar(v).notes.length).reduce((a, b) => a + b, 0);
    };
    const normal = count("normal");
    const calm = count("break");
    expect(calm).toBeLessThanOrEqual(normal * 0.6);
  });
});

describe("conductor: variant by state", () => {
  it("plays the normal variant with a 4 s fade-in at the start, then follows the hall", () => {
    const c = createConductor();
    expect(c.step(frame())).toEqual({ variant: "normal", level: 1, fade: FADE_IN, sting: false });
    expect(c.step(frame({ t: 1 })).fade).toBeLessThan(FADE_IN);
    expect(c.step(frame({ t: 2, idle: true })).level).toBeLessThan(1);
  });

  it("break: the calm variant; away and offline: silence", () => {
    const c = createConductor();
    expect(c.step(frame({ pause: "break", status: "paused" })).variant).toBe("break");
    const away = c.step(frame({ pause: "away", status: "offline" }));
    expect([away.variant, away.level]).toEqual([null, 0]);
    expect(c.step(frame({ status: "offline" })).variant).toBeNull();
    // After the silence the music fades in again.
    expect(c.step(frame()).fade).toBe(FADE_IN);
  });

  it("closing: keeps the calm variant through the walk-out, fades out over 8 s afterwards", () => {
    const c = createConductor();
    c.step(frame({ t: 0 }));
    // The walk-out: gate paused, the pause not yet "closing".
    expect(c.step(frame({ t: 1, status: "paused" })).variant).toBe("break");
    const d = c.step(frame({ t: 5, status: "paused", pause: "closing" }));
    expect([d.variant, d.level, d.fade]).toEqual(["break", 0, FADE_OUT]);
    expect(c.step(frame({ t: 9, status: "paused", pause: "closing" })).variant).toBe("break");
    expect(c.step(frame({ t: 5 + FADE_OUT + 1, status: "paused", pause: "closing" })).variant).toBeNull();
  });

  it("boss: the tense variant while a demon lives, a sting once when it dies", () => {
    const c = createConductor();
    expect(c.step(frame({ bosses: [boss("arrive")] })).variant).toBe("boss");
    expect(c.step(frame({ bosses: [boss("fight")] })).variant).toBe("boss");
    const dying = c.step(frame({ bosses: [boss("die")] }));
    expect([dying.variant, dying.sting]).toEqual(["normal", true]);
    expect(c.step(frame({ bosses: [boss("die")] })).sting).toBe(false);
    expect(c.step(frame()).sting).toBe(false);
    // A new demon, a new death, a new sting.
    c.step(frame({ bosses: [boss("fight")] }));
    expect(c.step(frame({ bosses: [boss("die")] })).sting).toBe(true);
  });

  it("a pause beats the boss", () => {
    const c = createConductor();
    expect(c.step(frame({ pause: "break", status: "paused", bosses: [boss("fight")] })).variant).toBe("break");
  });
});

describe("ducking schedule", () => {
  it("goes down about 6 dB at once and is back after about 1.5 s", () => {
    expect(DUCK.depth).toBeCloseTo(10 ** (-6 / 20), 1);
    const ops = duckOps(10);
    expect(ops).toEqual([
      { kind: "cancel", t: 10 },
      { kind: "target", t: 10, value: DUCK.depth, tc: DUCK.attack },
      { kind: "target", t: 10 + DUCK.hold, value: 1, tc: DUCK.release },
    ]);
    expect(duckGainAt([10], 9.9)).toBe(1);
    expect(duckGainAt([10], 10.2)).toBeCloseTo(DUCK.depth, 2);
    expect(duckGainAt([10], 10.9)).toBeCloseTo(DUCK.depth, 2);
    expect(duckGainAt([10], 11.5)).toBeGreaterThan(0.97);
    expect(duckGainAt([10], 12)).toBeCloseTo(1, 3);
  });

  it("a second cue inside the hold extends the duck", () => {
    expect(duckGainAt([10, 10.8], 11.3)).toBeCloseTo(DUCK.depth, 2);
    expect(duckGainAt([10, 10.8], 12.8)).toBeGreaterThan(0.99);
    expect(duckGainAt([10], 11.3)).toBeGreaterThan(duckGainAt([10, 10.8], 11.3));
  });

  it("a work sound only dips it by about 2 dB", () => {
    expect(DUCK.workDepth).toBeCloseTo(10 ** (-2 / 20), 1);
    const ops = duckOps(5, DUCK.workDepth);
    expect(ops[1]).toEqual({ kind: "target", t: 5, value: DUCK.workDepth, tc: DUCK.attack });
    expect(duckGainAt([{ t: 5, depth: DUCK.workDepth }], 5.5)).toBeCloseTo(DUCK.workDepth, 2);
    expect(duckGainAt([{ t: 5, depth: DUCK.workDepth }], 5.5)).toBeGreaterThan(DUCK.depth + 0.25);
  });
});
