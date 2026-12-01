import { describe, expect, it } from "vitest";
import { createComposer, inScale } from "../../web/src/audio/compose.ts";
import { DEBT, EVENT_GAP, WORK_PER_SECOND, WORK_BUCKET, WORK_RULES, createCues, panOf } from "../../web/src/audio/cues.ts";
import type { Cue } from "../../web/src/audio/cues.ts";
import type { ActorView, EffectView, FrameView, ItemId, LinkStatus, StationId } from "../../web/src/view.ts";

const STATIONS: StationId[] = ["door", "library", "board", "desk", "table", "forge", "kitchen", "yard", "tower", "gate"];

function actor(id: string, over: Partial<ActorView> = {}): ActorView {
  return {
    id,
    label: id,
    lead: false,
    look: { model: "sonnet", kind: "general", variant: 0 },
    x: 320,
    y: 240,
    facing: 1,
    pose: "stand",
    phase: 0,
    item: null,
    bubble: null,
    alpha: 1,
    ...over,
  };
}

function frame(t: number, over: { actors?: ActorView[]; effects?: EffectView[]; status?: LinkStatus; idle?: boolean; kitchen?: number } = {}): FrameView {
  const stations = Object.fromEntries(STATIONS.map((s) => [s, { active: s === "kitchen" ? (over.kitchen ?? 0) : 0, overflow: 0 }])) as FrameView["hall"]["stations"];
  return {
    t,
    hall: { theme: "forge", stations, trophies: 0, notes: 0, idle: over.idle ?? false, night: 0 },
    actors: over.actors ?? [],
    critters: [],
    effects: over.effects ?? [],
    card: null,
    hud: { title: "Demo", goals: [], status: over.status ?? "live", ticker: [], counters: [], crowd: 0 },
  };
}

const STEP = 1 / 30;
const names = (cues: Cue[]): string[] => cues.map((c) => c.sound);

/** A figure working with `item`, its phase running through `cycles` work cycles of 0.9 s. */
function work(item: ItemId, seconds: number, extra: (t: number) => Partial<Parameters<typeof frame>[1]> = () => ({})): Cue[] {
  const cues = createCues(1);
  const out: Cue[] = [];
  for (let t = 0; t < seconds; t += STEP) {
    const a = actor("s1/sonnet-1", { pose: "work", item, phase: (t / 0.9) % 1, x: 480 });
    out.push(...cues.derive(frame(t, { actors: [a], ...extra(t) })).cues);
  }
  return out;
}

describe("cues: effects", () => {
  it("sounds a new effect once and not again while it ages", () => {
    const cues = createCues(1);
    expect(cues.derive(frame(0)).cues).toEqual([]);
    const first = cues.derive(frame(STEP, { effects: [{ kind: "fanfare", age: STEP }] })).cues;
    expect(names(first)).toEqual(["fanfare"]);
    for (let i = 2; i < 100; i++) {
      expect(cues.derive(frame(i * STEP, { effects: [{ kind: "fanfare", age: i * STEP }] })).cues).toEqual([]);
    }
  });

  it("also catches an effect that is first seen with age zero", () => {
    const cues = createCues(1);
    cues.derive(frame(0));
    expect(names(cues.derive(frame(STEP, { effects: [{ kind: "chest", age: 0, label: "PR #1" }] })).cues)).toEqual(["chest"]);
    expect(cues.derive(frame(2 * STEP, { effects: [{ kind: "chest", age: STEP, label: "PR #1" }] })).cues).toEqual([]);
  });

  it("ignores effects that were already running when the sound started", () => {
    const cues = createCues(1);
    expect(cues.derive(frame(140, { effects: [{ kind: "alarm", age: 2 }] })).cues).toEqual([]);
    expect(cues.derive(frame(140 + STEP, { effects: [{ kind: "alarm", age: 2 + STEP }] })).cues).toEqual([]);
  });

  it("places moving effects in the stereo image", () => {
    const cues = createCues(1);
    cues.derive(frame(0));
    const [c] = cues.derive(frame(STEP, { effects: [{ kind: "courier", age: 0, fromX: 100, fromY: 240, toX: 500, toY: 240 }] })).cues;
    expect(c?.sound).toBe("courier");
    expect(c?.pan).toBeCloseTo(panOf(100));
    expect(c?.panTo).toBeCloseTo(panOf(500));
    expect(panOf(0)).toBeLessThan(0);
    expect(panOf(640)).toBeGreaterThan(0);
  });

  it("limits a burst of the same effect", () => {
    const cues = createCues(1);
    cues.derive(frame(0));
    // Thirty agents appear within two seconds.
    let count = 0;
    const live: EffectView[] = [];
    for (let i = 1; i <= 60; i++) {
      for (const e of live) e.age += STEP;
      if (i % 2 === 0) live.push({ kind: "poof", age: 0, x: 20 + i, y: 240 });
      count += cues.derive(frame(i * STEP, { effects: live.map((e) => ({ ...e })) })).cues.length;
    }
    expect(count).toBeGreaterThan(2);
    expect(count).toBeLessThanOrEqual(Math.ceil(2 / EVENT_GAP.poof) + 1);
  });
});

describe("cues: figures", () => {
  it("lets the hammer ring once per work cycle, where the smith stands", () => {
    const cues = work("hammer", 9);
    expect(names(cues).every((n) => n === "hammer")).toBe(true);
    expect(cues.length).toBeGreaterThanOrEqual(9);
    expect(cues.length).toBeLessThanOrEqual(10);
    for (const c of cues) {
      expect(c.pan).toBeCloseTo(panOf(480));
      expect(c.gain).toBeGreaterThan(0.6);
      expect(c.gain).toBeLessThanOrEqual(1);
      expect(Math.abs(c.pitch - 1)).toBeLessThanOrEqual(0.081);
    }
  });

  it("turns a page only every second cycle and stays silent for a scroll", () => {
    // Ten cycles: at most five pages, some of them dropped by the coin.
    const pages = work("book", 9);
    expect(pages.length).toBeGreaterThanOrEqual(2);
    expect(pages.length).toBeLessThanOrEqual(5);
    expect(work("scroll", 9)).toEqual([]);
  });

  it("has a rule for every item", () => {
    for (const rule of Object.values(WORK_RULES)) {
      if (!rule) continue;
      expect(rule.at).toBeGreaterThanOrEqual(0);
      expect(rule.at).toBeLessThan(1);
      expect(rule.every).toBeGreaterThanOrEqual(1);
    }
  });

  it("does not sound for a figure that only stands or walks with an item", () => {
    const cues = createCues(1);
    const out: Cue[] = [];
    for (let t = 0; t < 5; t += STEP) {
      out.push(...cues.derive(frame(t, { actors: [actor("a", { pose: "carry", item: "hammer", phase: (t / 0.5) % 1 })] })).cues);
    }
    expect(out).toEqual([]);
  });

  it("knocks once when a call fails", () => {
    const cues = createCues(1);
    cues.derive(frame(0, { actors: [actor("a")] }));
    const hit = cues.derive(frame(STEP, { actors: [actor("a", { bubble: { kind: "fail" } })] })).cues;
    expect(names(hit)).toEqual(["fail"]);
    expect(cues.derive(frame(2 * STEP, { actors: [actor("a", { bubble: { kind: "fail" } })] })).cues).toEqual([]);
    // A thought bubble makes no sound.
    expect(cues.derive(frame(3 * STEP, { actors: [actor("a", { bubble: { kind: "think" } })] })).cues).toEqual([]);
  });

  it("keeps a crowded hall to about four work sounds a second", () => {
    const cues = createCues(1);
    const items: ItemId[] = ["hammer", "hammer", "sword", "flask", "flask", "flask", "flask", "wrench", "crate", "book", "book", "quill", "spyglass", "parcel", "lens", "flask"];
    const seconds = 20;
    const perSound = new Map<string, number[]>();
    let total = 0;
    for (let t = 0; t < seconds; t += STEP) {
      const actors = items.map((item, i) => actor(`a${i}`, { pose: "work", item, phase: (t / 0.9 + i * 0.137) % 1, x: 40 + i * 35 }));
      for (const c of cues.derive(frame(t, { actors, kitchen: 5 })).cues) {
        total++;
        perSound.set(c.sound, [...(perSound.get(c.sound) ?? []), t]);
      }
    }
    expect(total).toBeLessThanOrEqual(WORK_PER_SECOND * seconds + WORK_BUCKET + DEBT);
    expect(total).toBeGreaterThan(2 * seconds);
    // The hammer is not drowned out by the cauldron.
    expect(perSound.get("hammer")?.length ?? 0).toBeGreaterThan(seconds * 0.8);
    for (const [sound, times] of perSound) {
      const rule = Object.values(WORK_RULES).find((r) => r?.sound === sound);
      for (let i = 1; i < times.length; i++) expect((times[i] as number) - (times[i - 1] as number)).toBeGreaterThanOrEqual((rule?.gap ?? 0) - 1e-9);
    }
  });
});

describe("cues: ambience and pauses", () => {
  it("follows the hall: busy, idle, paused", () => {
    const cues = createCues(1);
    expect(cues.derive(frame(0)).ambience).toEqual({ fire: 1, bubbling: 0.12, music: 1 });
    const busy = cues.derive(frame(STEP, { kitchen: 3 })).ambience;
    expect(busy.bubbling).toBeGreaterThan(0.9);
    const idle = cues.derive(frame(2 * STEP, { idle: true })).ambience;
    expect(idle.fire).toBeLessThan(1);
    expect(idle.music).toBeLessThan(1);
    for (const status of ["paused", "offline"] as const) {
      const quiet = cues.derive(frame(3 * STEP, { status })).ambience;
      expect(quiet).toEqual({ fire: 0.12, bubbling: 0, music: 0 });
    }
  });

  it("plays nothing while the stream is paused", () => {
    const cues = work("hammer", 5, () => ({ status: "paused", effects: [{ kind: "fanfare", age: 0 }] }));
    expect(cues).toEqual([]);
  });

  it("starts over when time jumps back", () => {
    const cues = createCues(1);
    cues.derive(frame(50, { effects: [{ kind: "order", age: 0.5 }] }));
    // A new stage: the running effect is not announced, a fresh one is.
    expect(cues.derive(frame(0, { effects: [{ kind: "order", age: 1.5 }] })).cues).toEqual([]);
    expect(names(cues.derive(frame(STEP, { effects: [{ kind: "cart", age: 0, label: "PR #2" }] })).cues)).toEqual(["cart"]);
  });
});

describe("composer", () => {
  it("is the same for the same seed and different for another", () => {
    const a = createComposer(7);
    const b = createComposer(7);
    const c = createComposer(8);
    const pa = [a.next(), a.next(), a.next()];
    const pb = [b.next(), b.next(), b.next()];
    expect(pa).toEqual(pb);
    expect([c.next(), c.next(), c.next()]).not.toEqual(pa);
  });

  it("stays in D dorian, in a singable range, inside the phrase", () => {
    const c = createComposer(3);
    for (let i = 0; i < 200; i++) {
      const p = c.next();
      expect(p.notes.length).toBeGreaterThan(5);
      for (const n of p.notes) {
        expect(inScale(n.midi)).toBe(true);
        expect(n.midi).toBeGreaterThanOrEqual(36);
        expect(n.midi).toBeLessThanOrEqual(84);
        expect(n.t).toBeGreaterThanOrEqual(0);
        expect(n.t).toBeLessThan(p.length);
        expect(n.vel).toBeGreaterThan(0);
        expect(n.vel).toBeLessThanOrEqual(1);
        expect(n.dur).toBeGreaterThan(0);
      }
    }
  });

  it("is slow, breathes after every phrase and rests long now and then", () => {
    const c = createComposer(5);
    let music = 0;
    let silence = 0;
    let long = 0;
    for (let i = 0; i < 300; i++) {
      const p = c.next();
      expect(p.length).toBeGreaterThan(7);
      expect(p.length).toBeLessThan(13);
      expect(p.rest).toBeGreaterThanOrEqual(2.5);
      expect(p.rest).toBeLessThanOrEqual(16);
      if (p.rest >= 9) long++;
      music += p.length;
      silence += p.rest;
      // Never more than about four notes a second.
      expect(p.notes.length / p.length).toBeLessThan(4);
    }
    expect(long).toBeGreaterThan(40);
    expect(silence / (music + silence)).toBeGreaterThan(0.3);
  });
});
