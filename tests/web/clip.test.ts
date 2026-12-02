import { describe, expect, it } from "vitest";
import type { StreamEvent } from "../../src/events.ts";
import { CIRCLE_SIDE, OUTCOME_SIDE, RITUAL_CENTRE, clampCrop, clipFrames, clipTexts, clipTimeOf, createClipCamera, createReplay, focusView, ritualStatus } from "../../web/src/clip/timeline.ts";
import { createDirector } from "../../web/src/stage/director.ts";
import type { FrameView } from "../../web/src/view.ts";

const T0 = 1_796_000_000_000;
const s = (sec: number): number => T0 + sec * 1000;

const events: { at: number; event: StreamEvent }[] = [
  {
    at: s(0),
    event: { type: "snapshot", ts: s(0), paused: false, projects: [{ id: "news", label: "News", theme: "newsroom", goals: [] }], sessions: [{ session: "s1", project: "news", state: "active", agents: [{ agent: "lead", model: "opus", kind: "lead", depth: 0 }] }] },
  },
  { at: s(20), event: { type: "ci.started", ts: s(20), project: "news", total: 4 } },
  { at: s(60), event: { type: "ci.progress", ts: s(60), project: "news", done: 2, total: 4 } },
  { at: s(100), event: { type: "ci.finished", ts: s(100), project: "news", ok: true } },
];
const segments = [
  { from: s(17), to: s(27), speed: 1 },
  { from: s(27), to: s(95), speed: 12 },
  { from: s(95), to: s(105), speed: 1 },
];

describe("clip timeline", () => {
  it("lands each segment's last frame on its end, at 30 fps", () => {
    const f = clipFrames(segments);
    expect(f.length).toBe(300 + Math.round(68_000 / (1000 / 30) / 12) + 300);
    expect(f[299]!.at).toBe(s(27));
    expect(f.at(-301)!.at).toBe(s(95));
    expect(f.at(-1)!.at).toBe(s(105));
    expect(new Set(f.map((x) => x.speed))).toEqual(new Set([1, 12]));
  });

  it("maps screen time to clip time", () => {
    expect(clipTimeOf(segments, s(17))).toBe(0);
    expect(clipTimeOf(segments, s(27))).toBe(10);
    expect(clipTimeOf(segments, s(100))).toBeCloseTo(10 + 170 / 30 + 5, 5);
    expect(clipTimeOf(segments, s(200))).toBeNull();
  });

  it("replays on the real stage: the ritual runs, then wins at the outcome frame", () => {
    const r = createReplay({ from: s(0), segments, events }, createDirector({ seed: 1 }));
    r.preroll();
    const states: { t: number; state: string }[] = [];
    let prev = "";
    for (let i = 0; ; i++) {
      const v = r.next();
      if (!v) break;
      const st = v.ritual?.state ?? "none";
      if (st !== prev) states.push({ t: i / 30, state: st });
      prev = st;
    }
    expect(states[0]).toEqual({ t: 0, state: "none" });
    expect(states[1]!.state).toBe("run");
    expect(states[1]!.t).toBeCloseTo(3, 1);
    const win = states.find((x) => x.state === "win")!;
    expect(win.t).toBeCloseTo(clipTimeOf(segments, s(100)) as number, 1);
  });

  it("gives the same views for the same plan", () => {
    const run = (): string => {
      const r = createReplay({ from: s(0), segments, events }, createDirector({ seed: 3 }));
      r.preroll();
      const out: string[] = [];
      for (let v = r.next(); v; v = r.next()) out.push(JSON.stringify([v.actors.map((a) => [a.x, a.y]), v.ritual]));
      return out.join("|");
    };
    expect(run()).toBe(run());
  });
});

describe("clip camera and texts", () => {
  it("keeps the crop inside the hall above the HUD", () => {
    expect(clampCrop({ x: 0, y: 0, side: 999 })).toEqual({ x: 156, y: 156, side: 312 });
    expect(clampCrop({ x: 640, y: 360, side: 200 })).toEqual({ x: 540, y: 212, side: 200 });
  });

  it("stays on the rune circle in a ritual clip, also before it lights up, and pulls back only around the outcome", () => {
    const cam = createClipCamera({ kind: "ritual", outcomeAt: 20 });
    const empty = { ritual: undefined, camera: { x: 580, y: 220, zoom: 1.5 } } as unknown as FrameView;
    const first = cam.step(empty, 1 / 30, 0);
    expect(first.side).toBe(CIRCLE_SIDE);
    expect(first.x).toBe(RITUAL_CENTRE.x);
    let c = first;
    for (let i = 1; i < 30 * 19; i++) c = cam.step(empty, 1 / 30, i / 30);
    expect(c.side).toBeCloseTo(CIRCLE_SIDE, 5);
    for (let i = 0; i < 60; i++) c = cam.step(empty, 1 / 30, 20 + i / 30);
    expect(c.side).toBeGreaterThan(OUTCOME_SIDE - 15);
    for (let i = 0; i < 150; i++) c = cam.step(empty, 1 / 30, 25 + i / 30);
    expect(c.side).toBeLessThan(CIRCLE_SIDE + 5);
  });

  it("follows the stage's camera in a moment clip and rests on the whole height", () => {
    const cam = createClipCamera({ kind: "moment", outcomeAt: null, focusX: 320 });
    expect(cam.step({ camera: undefined } as unknown as FrameView, 1 / 30, 0).side).toBe(312);
    let c = cam.step({ camera: { x: 580, y: 220, zoom: 1.5 } } as unknown as FrameView, 1 / 30, 0.03);
    for (let i = 0; i < 90; i++) c = cam.step({ camera: { x: 580, y: 220, zoom: 1.5 } } as unknown as FrameView, 1 / 30, i / 30);
    expect(c.side).toBeCloseTo(208, 0);
  });

  it("has fixed lines per kind and the label only from the config", () => {
    expect(clipTexts("ritual", true, "News").hook).toBe("Will the spell hold?");
    expect(clipTexts("ritual", false, "News").result?.tone).toBe("bad");
    expect(clipTexts("demon", true, undefined).kicker).toBe("The guild · bug demon");
    expect(clipTexts("moment", undefined, "X").result).toBeUndefined();
    expect(ritualStatus({ ritual: { state: "run", done: 2, total: 5 } } as unknown as FrameView)).toBe("Trials 2 / 5");
  });

  it("keeps only the cards of the CI in a ritual clip", () => {
    const merged = { card: { kind: "merged" } } as unknown as FrameView;
    const failed = { card: { kind: "failed" } } as unknown as FrameView;
    expect(focusView(merged, "ritual").card).toBeNull();
    expect(focusView(failed, "ritual").card).not.toBeNull();
    expect(focusView(merged, "raid").card).not.toBeNull();
  });
});
