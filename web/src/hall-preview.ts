/**
 * Preview of hall, effects and HUD with fixed FrameViews.
 *
 *   hall.html?case=boss-variants[&pose=walk|roar|hit]   three demon looks side by side (rule 33)
 *   hall.html?case=boss-arrive|boss-fight|boss-slain|demon-30|demon-60|demon-180|rank-up|camera-zoom                 (etappe 2, rules 33 to 35)
 *   hall.html?case=crowd-order|ticker-idle|doors-open|chronicle   (etappe 1, rules 30 to 32)
 *   hall.html?case=busy|idle|paused|offline|fanfare|alarm|chest|cart|order|courier|crowd|empty
 *                 |night|residents|critters|card-merged|card-merged-team|card-failed|card-recap
 *            &night=<0..1>     how deep the night is (case=night defaults to 1)
 *            &card=merged|failed|recap   put a card on any case
 *            &critters=off     hide the house residents
 *            &t=<seconds>      freeze the ambient clock (omit: runs live)
 *            &age=<seconds>    age of the effect of the case
 *            &scale=<n>        output scale, default 2
 *            &view=x,y,w,h     zoom into a logical region (for detail shots)
 *            &figures=off      hide the figures
 *
 * Sets document.title to "ready" after the first painted frame.
 */
import { setFigureStyle, styleFromSearch } from "./art/style.ts";
import { drawBoss } from "./art/boss.ts";
import { createZoomRender } from "./camera.ts";
import { drawCritter } from "./art/critters.ts";
import { SKIN, TUNIC } from "./art/palette.ts";
import { BOSS_HIT_DY, BOSS_SPOTS, CRITTERS, DEFAULT_SCALE, H, LEAD_HOMES, PROPS, REST, STATIONS, W } from "./layout.ts";
import { ATTACK_FLIGHT, BOSS_DIE_SECONDS } from "./view.ts";
import type { ActorView, BossView, CardView, CritterPose, CritterView, Ctx, DrawFigure, EffectView, FrameView, HallView, HudView, ItemId, Pose, StationId } from "./view.ts";
import { drawCard } from "./hud/cards.ts";
import { drawEffectLabels, drawEffects } from "./hall/effects.ts";
import { drawHallBack, drawHallFront } from "./hall/hall.ts";
import { drawRitualBack, drawRitualFront } from "./hall/ritual.ts";
import { drawQuestBoard } from "./hall/quests.ts";
import { drawQuestTitles } from "./hud/quests.ts";
import { drawApprentice } from "./art/apprentice.ts";
import { fontsReady } from "./hud/fonts.ts";
import { drawBossBars, drawDamagePops } from "./hud/boss.ts";
import { drawHud } from "./hud/hud.ts";
import { drawOverlays } from "./hud/overlays.ts";

const params = new URLSearchParams(location.search);
setFigureStyle(styleFromSearch(location.search));
const num = (key: string, fallback: number): number => {
  const v = Number(params.get(key));
  return params.has(key) && Number.isFinite(v) ? v : fallback;
};

/** Stand-in until web/src/art/figures.ts exists; the integration drops it. */
const drawFigurePlaceholder: DrawFigure = (ctx, a) => {
  const [base, dark] = TUNIC[a.look.model];
  const tall = a.lead ? 36 : 30;
  const sit = a.pose === "sit" ? 5 : 0;
  ctx.save();
  ctx.globalAlpha = a.alpha;
  ctx.fillStyle = "rgba(18,13,22,0.35)";
  ctx.fillRect(a.x - 7, a.y - 1, 14, 3);
  ctx.fillStyle = "#33241b";
  ctx.fillRect(a.x - 5, a.y - 7 + sit, 4, 7 - sit);
  ctx.fillRect(a.x + 1, a.y - 7 + sit, 4, 7 - sit);
  ctx.fillStyle = base;
  ctx.fillRect(a.x - 6, a.y - tall + 9 + sit, 12, tall - 16);
  ctx.fillStyle = dark;
  ctx.fillRect(a.x - 6, a.y - 11 + sit, 12, 2);
  ctx.fillStyle = SKIN[a.look.variant % SKIN.length] as string;
  ctx.fillRect(a.x - 5, a.y - tall + sit, 10, 9);
  ctx.fillStyle = "#2a1c14";
  ctx.fillRect(a.x - 2 + a.facing, a.y - tall + 4 + sit, 1, 2);
  ctx.fillRect(a.x + 2 + a.facing, a.y - tall + 4 + sit, 1, 2);
  if (a.lead) {
    ctx.fillStyle = base;
    ctx.fillRect(a.x - 6, a.y - tall - 3, 12, 3);
    ctx.fillRect(a.x - 3, a.y - tall - 8, 6, 5);
  }
  if (a.item) {
    ctx.fillStyle = "#f0c040";
    ctx.fillRect(a.x + a.facing * 7 - 1, a.y - 20 + sit - Math.round(Math.sin(a.phase * Math.PI * 2) * 2), 3, 6);
  }
  ctx.restore();
};

async function loadFigures(): Promise<DrawFigure> {
  if (params.get("figures") === "placeholder") return drawFigurePlaceholder;
  const found = import.meta.glob("./art/figures.ts");
  const load = found["./art/figures.ts"];
  if (!load) return drawFigurePlaceholder;
  try {
    const mod = (await load()) as { drawFigure?: DrawFigure };
    return mod.drawFigure ?? drawFigurePlaceholder;
  } catch {
    return drawFigurePlaceholder;
  }
}

// ── fixed views ─────────────────────────────────────────────────────────────

const STATION_IDS = Object.keys(STATIONS) as StationId[];

function emptyHall(): HallView {
  const stations = {} as HallView["stations"];
  for (const id of STATION_IDS) stations[id] = { active: 0, overflow: 0 };
  return { theme: "forge", stations, trophies: 3, notes: 2, idle: false, night: 0 };
}

let serial = 0;
function actor(station: StationId, slot: number, model: ActorView["look"]["model"], pose: Pose, item: ItemId | null, extra: Partial<ActorView> = {}): ActorView {
  const p = STATIONS[station].slots[slot] ?? { x: 320, y: 262 };
  serial++;
  const lead = extra.lead ?? false;
  return {
    id: `s1/a${serial}`,
    label: lead ? "Fable" : `${model}-${serial}`,
    lead,
    look: { model, kind: lead ? "lead" : (["general", "explore", "custom", "fetch", "plan", "fork"] as const)[serial % 6] ?? "general", variant: serial % 8 },
    x: p.x,
    y: p.y,
    facing: 1,
    pose,
    phase: 0,
    item,
    bubble: null,
    alpha: 1,
    ...extra,
  };
}

const HUD: HudView = {
  title: "PoE2 Build Planner",
  goals: [{ text: "Passive tree import", due: "2026-12-11" }],
  status: "demo",
  ticker: [
    { time: "19:04", text: "CI green on main", tone: "good" },
    { time: "19:03", text: "PR #128 merged: Import passive tree data", tone: "plain" },
    { time: "19:01", text: "sonnet-4 joined the guild", tone: "plain" },
  ],
  counters: [
    { label: "Deeds", value: 312 },
    { label: "Agents", value: 9 },
    { label: "Commits", value: 14 },
    { label: "PRs", value: 3 },
  ],
  crowd: 0,
};

function busy(): FrameView {
  serial = 0;
  const hall = emptyHall();
  const actors: ActorView[] = [
    actor("desk", 0, "fable", "stand", "scroll", { lead: true, bubble: { kind: "think" } }),
    actor("library", 0, "sonnet", "work", "book"),
    actor("library", 2, "haiku", "work", "lens", { facing: -1 }),
    actor("forge", 0, "sonnet", "work", "hammer", { bubble: { kind: "file", text: "src/import/passive-tree.ts" } }),
    actor("forge", 2, "sonnet", "work", "hammer", { facing: -1 }),
    actor("kitchen", 0, "sonnet", "work", "flask"),
    actor("kitchen", 1, "haiku", "work", "flask", { facing: -1, bubble: { kind: "fail" } }),
    actor("kitchen", 2, "sonnet", "work", "wrench"),
    actor("yard", 0, "sonnet", "work", "sword"),
    actor("tower", 0, "haiku", "work", "spyglass"),
    actor("gate", 0, "sonnet", "work", "parcel", { bubble: { kind: "ok" } }),
    actor("table", 1, "opus", "sit", null),
    actor("table", 2, "sonnet", "sit", null),
    actor("desk", 1, "sonnet", "carry", "scroll", { facing: -1 }),
    { ...actor("door", 0, "sonnet", "walk", null), alpha: 0.6 },
  ];
  hall.stations.library.active = 2;
  hall.stations.forge.active = 2;
  hall.stations.kitchen.active = 3;
  hall.stations.kitchen.overflow = 5;
  hall.stations.yard.active = 1;
  hall.stations.tower.active = 1;
  hall.stations.gate.active = 1;
  hall.trophies = 5;
  hall.notes = 4;
  return { t: 0, hall, actors, critters: [], effects: [], card: null, hud: { ...HUD, crowd: 12 } };
}

function idle(): FrameView {
  serial = 0;
  const hall = emptyHall();
  hall.idle = true;
  hall.notes = 1;
  return {
    t: 0,
    hall,
    actors: [actor("desk", 0, "fable", "stand", null, { lead: true }), actor("table", 0, "sonnet", "sit", null), actor("table", 3, "haiku", "sit", null, { facing: -1 })],
    critters: [],
    effects: [],
    card: null,
    hud: { ...HUD, status: "live", ticker: HUD.ticker.slice(1) },
  };
}

function withEffect(effect: EffectView, patch: Partial<HudView> = {}): FrameView {
  const view = busy();
  view.hud = { ...view.hud, crowd: 0, ...patch };
  view.hall.stations.kitchen.overflow = 0;
  view.effects = [effect];
  if (effect.kind === "fanfare" || effect.kind === "chest") for (const a of view.actors) (a.pose = "cheer"), (a.bubble = null);
  return view;
}

function critter(kind: CritterView["kind"], x: number, y: number, pose: CritterPose, facing: -1 | 1 = 1): CritterView {
  return { id: `${kind}-${x}-${pose}`, kind, x, y, facing, pose, phase: 0, alpha: 1 };
}

const CAT_NAP = critter("cat", CRITTERS.catNap.x, CRITTERS.catNap.y, "sleep", -1);

function cardOf(kind: string, age: number): CardView | null {
  switch (kind) {
    case "merged":
      return {
        kind: "merged",
        age,
        seconds: 8,
        heading: "Quest complete",
        title: "#128 Fits run one after another, and the gear row stays…",
        stats: [
          { label: "added", value: "+216" },
          { label: "removed", value: "-27" },
          { label: "files", value: "9" },
        ],
      };
    case "failed":
      return { kind: "failed", age, seconds: 6, heading: "Trial failed", title: "PR #128", stats: [] };
    case "recap":
      return { kind: "recap", age, seconds: 10, heading: "The story so far", stats: HUD.counters.map((c) => ({ label: c.label, value: String(c.value) })) };
    default:
      return null;
  }
}

/** Rule 30: five leads at the guild table, idle figures spread over the hall, tags faded on the quiet ones. */
function crowdOrder(): FrameView {
  serial = 0;
  const hall = emptyHall();
  hall.idle = true;
  const labels = ["kern", "tcg-scanner", "pixel-guild", "mana", "pause"];
  const actors: ActorView[] = LEAD_HOMES.slice(0, 5).map((p, i) => ({
    ...actor("desk", 0, "fable", "stand", null, { lead: true, team: i }),
    label: labels[i] as string,
    x: p.x,
    y: p.y,
  }));
  const spread = [0, 3, 6, 8, 10, 12, 14, 16].map((i) => REST[i]!);
  spread.forEach((p, i) => {
    actors.push({ ...actor("table", 0, i % 2 ? "haiku" : "sonnet", "stand", null, { team: i % 5 }), x: p.x, y: p.y, tagAlpha: i % 3 === 0 ? 1 : 0 });
  });
  return {
    t: 0,
    hall,
    actors,
    critters: [],
    effects: [],
    card: null,
    hud: {
      ...HUD,
      status: "live",
      roster: labels.map((l, i) => ({ team: i, label: l === "tcg-scanner" ? "TCG Scanner Pro" : l, ...(l === "tcg-scanner" ? { short: "TCG" } : {}), level: (i % 4) as 0 | 1 | 2 | 3, agents: 2 + i })),
    },
  };
}

function pauseScene(pause: "break" | "away" | "closing", status: "paused" | "offline"): FrameView {
  const b = busy();
  return {
    ...b,
    actors: [],
    critters: [critter("cat", 224, 292, "sit", 1), critter("wisp", 470, 278, "sweep", -1), critter("owl", 90, 60, "look", -1)],
    hall: { ...b.hall, stations: emptyHall().stations, idle: true, night: 0, pause },
    hud: { ...HUD, status, ticker: [{ time: "12:00", text: "The guild is on a short break", tone: "plain" }] },
  };
}

// ── etappe 2: boss, ranks, camera (rules 33 to 35) ──────────────────────────

const ease = (u: number): number => {
  const c = Math.min(1, Math.max(0, u));
  return c * c * (3 - 2 * c);
};

function bossAt(spot: number, patch: Partial<BossView> = {}): BossView {
  const at = BOSS_SPOTS[spot] as { x: number; y: number };
  return { id: `demo-${spot}`, team: 0, label: "kern", x: at.x, y: at.y, facing: -1, state: "fight", age: 3, shake: 0, sinceHit: 99, hp: 1, phase: 0, ...patch };
}

/** Rule 33: the demon breaks in through the door and walks to its place; the alarm rings. */
function bossArrive(age: number): FrameView {
  const view = withEffect({ kind: "alarm", age: Math.min(age, 3.9) });
  const p = Math.min(1, age / 3.4);
  const at = BOSS_SPOTS[0] as { x: number; y: number };
  view.hud.status = "live";
  view.actors = view.actors.map((a) => ({ ...a, team: a.lead ? 0 : 1 }));
  view.bosses = [bossAt(0, { state: p < 1 ? "arrive" : "fight", x: 24 + (at.x - 24) * p, y: 260 + (at.y - 260) * p, facing: 1, age: age, hp: 1, phase: (age / 0.8) % 1 })];
  view.card = cardOf("failed", age);
  view.hud = { ...view.hud, ticker: [{ time: "19:06", text: "Bug demon in kern's hall! !attack to help", tone: "bad", team: 0, icon: "demon" }, ...HUD.ticker.slice(0, 2)] };
  return view;
}

/** Rule 33: an agent's small hit and a viewer's bolt in flight at the same time. */
function bossFight(age: number): FrameView {
  const view = busy();
  view.hud = { ...view.hud, crowd: 0, status: "live" };
  view.hall.stations.kitchen.overflow = 0;
  const demon = bossAt(0);
  const flight = ATTACK_FLIGHT.big;
  const a = age % 1.6;
  const landed = a - flight;
  const forge = view.actors.find((x) => x.item === "hammer") as ActorView;
  view.effects = [
    { kind: "attack", age: a, fromX: CRITTERS.owl.x, fromY: CRITTERS.owl.y - 14, toX: demon.x - 20 + ((a * 40) % 80), toY: demon.y - BOSS_HIT_DY, amount: 11, big: true },
    { kind: "attack", age: (a + 0.8) % 1.3, fromX: forge.x, fromY: forge.y - 16, toX: demon.x, toY: demon.y - BOSS_HIT_DY, amount: 3, big: false },
  ];
  // it is roaming: it walks (and turns) while the bolt homes in on it
  const walk = a / 0.6;
  view.bosses = [{ ...demon, x: demon.x - 20 + ((a * 40) % 80), facing: 1, walking: true, hp: 0.55 - (landed > 0 ? 0.11 : 0), sinceHit: landed > 0 ? landed : 99, shake: landed > 0 ? Math.max(0, 1 - landed / 0.4) : 0, phase: walk % 1 }];
  return view;
}

/** Rule 33, "the demon grows": the same demon after 30, 60 and 180 minutes of red CI. */
function demonGrown(stage: 1 | 2 | 3): FrameView {
  const view = busy();
  view.hud = { ...view.hud, crowd: 0, status: "live" };
  const demon = bossAt(0);
  view.bosses = [{ ...demon, state: "fight", age: 30, grow: 1.25, aura: [0, 0.4, 0.7, 1][stage] as number }];
  if (stage >= 2) view.hall.gloom = { x: demon.x, candles: stage === 2 ? 3 : 5, hearth: stage === 3 ? 0.85 : 0, dim: stage === 3 ? 0.25 : 0 };
  return view;
}

/** Rule 33: the demon dies, the guild cheers, the loot card drops, the fanfare plays. */
function bossSlain(age: number): FrameView {
  const view = withEffect({ kind: "fanfare", age });
  view.hud.status = "live";
  view.actors = view.actors.map((a) => ({ ...a, pose: "cheer" as const, bubble: null }));
  const dying = Math.min(age, BOSS_DIE_SECONDS + 0.5);
  view.bosses = dying > BOSS_DIE_SECONDS ? [] : [bossAt(0, { state: "die", age: dying, hp: 0 })];
  view.card = {
    kind: "loot",
    age,
    seconds: 6,
    heading: "Bug demon slain",
    stats: [{ label: "gold", value: "+47" }],
    lines: ["kern"],
    team: 0,
  };
  return view;
}

/** Rule 35: the four ranks in a row, and a figure that has just ranked up. */
function rankUp(age: number): FrameView {
  const view = idle();
  view.hall.idle = false;
  view.actors = [actor("desk", 0, "fable", "stand", null, { lead: true })];
  const xs = [118, 166, 214, 262, 310];
  const models = ["sonnet", "haiku", "opus", "sonnet", "haiku"] as const;
  xs.forEach((x, i) => {
    const a = actor("table", 0, models[i] as ActorView["look"]["model"], "stand", null, { x, y: 262 });
    if (i > 0) a.rank = i as 1 | 2 | 3 | 4;
    view.actors.push(a);
  });
  const hero = actor("forge", 0, "sonnet", "work", "hammer", { rank: 3, bubble: { kind: "say", text: "Rank up: Veteran" } });
  view.actors.push(hero);
  view.effects = [{ kind: "rankup", age: Math.min(age, 1.3), x: hero.x, y: hero.y }];
  return view;
}

/** Rule 34: the camera looks at the chest at the gate while a merge card hangs on top. */
function cameraZoom(age: number): FrameView {
  const view = withEffect({ kind: "chest", age: 1 + age * 0.2, label: "PR #128" });
  view.hud.status = "live";
  view.card = cardOf("merged", Math.max(age, 0.6));
  const e = age < 0.8 ? ease(age / 0.8) : age < 3.8 ? 1 : 1 - ease((age - 3.8) / 0.8);
  const zoom = 1 + 0.5 * e;
  const hw = W / zoom / 2;
  const hh = H / zoom / 2;
  const fx = PROPS.chest.x;
  const fy = PROPS.chest.y - 14;
  view.camera = { x: Math.min(W - hw, Math.max(hw, W / 2 + (fx - W / 2) * e)), y: Math.min(H - hh, Math.max(hh, H / 2 + (fy - H / 2) * e)), zoom };
  return view;
}

/** Rule 33: the three looks side by side on the front floor. `pose=walk|roar|hit` shows another pose. */
function bossVariants(age: number): FrameView {
  const view = idle();
  view.hall.idle = false;
  view.hud.status = "live";
  const pose = params.get("pose");
  const looks = [
    { variant: "imp", label: "A Imp", x: 130 },
    { variant: "bug", label: "B Bug", x: 320 },
    { variant: "golem", label: "C Golem", x: 510 },
  ] as const;
  view.actors = [view.actors[0] as ActorView, { ...(view.actors[1] as ActorView), x: 40, y: 290 }];
  view.bosses = looks.map((l, i) =>
    bossAt(0, {
      id: `v${i}`,
      variant: l.variant,
      label: l.label,
      team: i === 0 ? 0 : i === 1 ? 3 : 1,
      x: l.x,
      y: 300,
      facing: 1,
      hp: [0.8, 0.55, 0.9][i] as number,
      phase: ((pose === "walk" ? age / 0.6 : age / 1.2) + i * 0.3) % 1,
      ...(pose === "walk" ? { walking: true } : {}),
      ...(pose === "roar" ? { roaring: true } : {}),
      ...(pose === "hit" ? { sinceHit: 0.1, shake: 0.7 } : {}),
    }),
  );
  return view;
}

function build(name: string, age: number): FrameView {
  switch (name) {
    case "boss-variants":
      return bossVariants(age);
    case "boss-arrive":
      return bossArrive(age);
    case "boss-fight":
      return bossFight(age);
    case "boss-slain":
      return bossSlain(age);
    case "anime-lead": {
      // the guild master in every frame worth a look: idle, walking, working, thinking, cheering, meditating, asleep
      const view = idle();
      const poses: [Pose, number][] = [["stand", 150], ["walk", 190], ["work", 230], ["think", 270], ["cheer", 310], ["meditate", 350], ["sleep", 390], ["sit", 430]];
      view.actors = poses.map(([pose, x], i) => ({ ...actor("desk", 0, "fable", pose, null, { lead: true, x, y: 262, phase: (i * 0.17 + 0.2) % 1 }) }));
      return view;
    }
    case "demon-30":
      return demonGrown(1);
    case "demon-60":
      return demonGrown(2);
    case "demon-180":
      return demonGrown(3);
    case "rank-up":
      return rankUp(age);
    case "camera-zoom":
      return cameraZoom(age);
    case "night": {
      const view = idle();
      view.hall.night = 1;
      view.critters = [
        critter("cat", 300, 296, "look", -1),
        critter("wisp", 430, 296, "sweep", 1),
        critter("owl", CRITTERS.owl.x, CRITTERS.owl.y, "look", -1),
      ];
      return view;
    }
    case "residents": {
      // an idle afternoon: the cat is out for a walk, the broom spirit sweeps
      const view = idle();
      view.critters = [critter("cat", 236, 290, "walk", 1), critter("wisp", 452, 296, "sweep", 1)];
      return view;
    }
    case "critters": {
      // every pose in a row, for the detail shot
      const view = idle();
      view.actors = [];
      const poses: CritterPose[] = ["walk", "sit", "look", "sleep"];
      view.critters = [
        ...poses.map((p, i) => critter("cat", 150 + i * 34, 262, p, 1)),
        ...poses.map((p, i) => critter("cat", 150 + i * 34, 290, p, -1)),
        critter("wisp", 320, 262, "sweep", 1),
        critter("wisp", 356, 262, "walk", 1),
        critter("wisp", 320, 292, "sweep", -1),
        critter("wisp", 356, 292, "walk", -1),
        critter("owl", 410, 270, "look", 1),
        critter("owl", 440, 270, "sit", -1),
        critter("owl", CRITTERS.owl.x, CRITTERS.owl.y, "look", -1),
      ];
      return view;
    }
    case "card-merged": {
      const view = withEffect({ kind: "chest", age, label: "PR #128" });
      view.card = cardOf("merged", age);
      view.critters = [CAT_NAP];
      return view;
    }
    case "card-merged-team": {
      const view = withEffect({ kind: "chest", age, label: "PR #128" });
      const card = cardOf("merged", age);
      if (card) view.card = { ...card, heading: "Quest complete · kern", team: 1 };
      view.critters = [CAT_NAP];
      return view;
    }
    case "card-failed": {
      const view = withEffect({ kind: "alarm", age });
      view.card = cardOf("failed", age);
      view.critters = [CAT_NAP];
      return view;
    }
    case "card-recap": {
      const view = idle();
      view.card = cardOf("recap", age);
      view.critters = [critter("cat", 224, 292, "sit", 1), critter("wisp", 470, 278, "sweep", -1)];
      return view;
    }
    case "empty": {
      const hall = emptyHall();
      hall.trophies = 12;
      hall.notes = 6;
      return { t: 0, hall, actors: [], critters: [], effects: [], card: null, hud: { ...HUD, ticker: [] } };
    }
    case "idle":
      return idle();
    case "paused":
    case "pause":
      return pauseScene("break", "paused");
    case "offline":
      return pauseScene("away", "offline");
    case "fanfare":
      return withEffect({ kind: "fanfare", age });
    case "alarm":
      return withEffect({ kind: "alarm", age }, { ticker: [{ time: "19:06", text: "CI failed on feature/import", tone: "bad" }, ...HUD.ticker.slice(0, 2)] });
    case "chest":
      return withEffect({ kind: "chest", age, label: "PR #128" });
    case "cart":
      return withEffect({ kind: "cart", age, label: "3 commits" });
    case "order":
      return withEffect({ kind: "order", age });
    case "courier": {
      const view = withEffect({ kind: "courier", age, fromX: 178, fromY: 246, toX: 424, toY: 242 });
      view.effects.push({ kind: "poof", age: Math.min(age, 0.59) * 0.5, x: 24, y: 240 });
      return view;
    }
    case "crowd-order":
      return crowdOrder();
    case "ticker-idle": {
      const view = idle();
      view.actors = view.actors.map((a) => ({ ...a, tagAlpha: a.lead ? 1 : 0.0 }));
      view.hud = {
        ...view.hud,
        status: "live",
        ticker: [
          { time: "19:04", text: "Chat tip: try !cheer", tone: "plain" },
          { time: "19:01", text: "Scout Mira (Sonnet) joined the guild", tone: "plain" },
        ],
      };
      return view;
    }
    case "doors-open": {
      const view = idle();
      view.actors = [
        actor("desk", 0, "fable", "walk", null, { lead: true, x: 120, y: 244 }),
        actor("table", 0, "sonnet", "walk", null, { x: 70, y: 242 }),
        actor("table", 1, "haiku", "walk", null, { x: 40, y: 240 }),
        { ...actor("door", 0, "sonnet", "walk", null), alpha: 0.5 },
      ];
      view.effects = [{ kind: "doors", age: Math.min(age, 2.4) }];
      view.hud = { ...view.hud, ticker: [{ time: "19:05", text: "The doors swing open", tone: "good" }, ...view.hud.ticker.slice(1)] };
      return view;
    }
    case "closing-walkout": {
      const view = idle();
      view.hall.idle = false;
      const walk = (x: number, y: number, model: ActorView["look"]["model"], extra: Partial<ActorView> = {}): ActorView => ({
        ...actor("table", 0, model, "walk", null, { facing: -1, ...extra }),
        x,
        y,
      });
      view.actors = [
        walk(150, 262, "fable", { lead: true, label: "kern", team: 0 }),
        walk(104, 248, "sonnet"),
        walk(70, 242, "haiku", { alpha: 0.8 }),
        walk(32, 240, "sonnet", { alpha: 0.4 }),
      ];
      view.hud = { ...view.hud, status: "paused", ticker: [{ time: "22:00", text: "The guild closes its doors for today", tone: "plain" }] };
      return view;
    }
    case "chronicle": {
      const view = pauseScene("closing", "paused");
      view.hall.dim = 1;
      view.hud.ticker = [{ time: "22:00", text: "The guild closes its doors for today", tone: "plain" }];
      view.card = {
        kind: "chronicle",
        age: Math.max(age, 1),
        seconds: 1e9,
        heading: "Chronicle of the day",
        stats: [
          { label: "PRs merged", value: "3" },
          { label: "Deeds", value: "312" },
          { label: "Commits", value: "14" },
        ],
        lines: ["Busiest hall: kern", "Hero of the day: Scout Mira"],
      };
      return view;
    }
    case "crowd": {
      const view = busy();
      const extra: ActorView[] = [];
      for (const id of ["library", "forge", "kitchen", "yard", "tower", "gate", "table"] as const) {
        STATIONS[id].slots.forEach((_, i) => extra.push(actor(id, i, i % 2 ? "haiku" : "sonnet", id === "table" ? "sit" : "work", id === "table" ? null : "flask")));
      }
      view.actors = [view.actors[0] as ActorView, ...extra].slice(0, 16);
      for (const id of STATION_IDS) view.hall.stations[id].overflow = id === "kitchen" ? 23 : id === "library" ? 4 : 0;
      view.hud = { ...view.hud, crowd: 41 };
      return view;
    }
    default:
      return busy();
  }
}

// ── compositor, as main.ts will do it ───────────────────────────────────────

function ctx2d(canvas: HTMLCanvasElement): Ctx {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no 2d context");
  return ctx;
}

async function main(): Promise<void> {
  const scale = Math.max(1, Math.round(num("scale", DEFAULT_SCALE)));
  const region = (params.get("view") ?? "").split(",").map(Number);
  const zoomed = region.length === 4 && region.every(Number.isFinite);
  const out = zoomed ? Math.max(scale, Math.round((W * DEFAULT_SCALE) / (region[2] as number))) : scale;

  const world = document.getElementById("world") as HTMLCanvasElement;
  const text = document.getElementById("text") as HTMLCanvasElement;
  world.width = W;
  world.height = H;
  world.style.width = `${W * out}px`;
  world.style.height = `${H * out}px`;
  text.width = W * out;
  text.height = H * out;
  if (zoomed) {
    const stage = document.getElementById("stage") as HTMLElement;
    stage.style.transform = `translate(${-(region[0] as number) * out}px, ${-(region[1] as number) * out}px)`;
  }
  const wctx = ctx2d(world);
  const tctx = ctx2d(text);
  wctx.imageSmoothingEnabled = false;
  const zoomer = createZoomRender(world, wctx, out);

  const [drawFigure] = await Promise.all([loadFigures(), fontsReady()]);
  const name = params.get("case") ?? "busy";
  const showFigures = params.get("figures") !== "off";
  const frozen = params.has("t");
  const start = performance.now();

  const paint = (): void => {
    const now = frozen ? num("t", 0) : (performance.now() - start) / 1000;
    const age = params.has("age") ? num("age", 1) : frozen ? 1 : now % 6;
    const view = build(name, age);
    view.t = now;
    for (const a of view.actors) a.phase = (now * 1.2 + a.x * 0.013) % 1;
    if (view.critters.length === 0 && view.hud.status !== "paused" && view.hud.status !== "offline") view.critters = [CAT_NAP];
    if (params.get("critters") === "off") view.critters = [];
    for (const c of view.critters) c.phase = (now / (c.pose === "walk" ? 0.6 : c.pose === "sweep" ? 0.8 : c.pose === "sleep" ? 3 : c.pose === "sit" ? 2 : 2.5) + c.x * 0.01) % 1;
    if (params.has("night")) view.hall.night = Math.max(0, Math.min(1, num("night", 0)));
    if (params.has("card")) view.card = cardOf(params.get("card") ?? "", age);

    const zoomed = zoomer.render(view.camera, (ctx) => {
      ctx.clearRect(0, 0, W, H);
      drawHallBack(ctx, view.hall, view.t);
      if (view.ritual) drawRitualBack(ctx, view.ritual, view.t);
      const sorted = [
        ...(showFigures ? view.actors.map((a) => ({ y: a.y, actor: a, critter: null, boss: null })) : []),
        ...view.critters.map((c) => ({ y: c.y, actor: null, critter: c, boss: null })),
        ...(view.bosses ?? []).map((b) => ({ y: b.y, actor: null, critter: null, boss: b })),
      ].sort((p, q) => p.y - q.y);
      for (const e of sorted) {
        if (e.actor) drawFigure(ctx, e.actor);
        else if (e.critter) drawCritter(ctx, e.critter);
        else if (e.boss) drawBoss(ctx, e.boss, view.t);
      }
      for (const a of view.apprentices ?? []) drawApprentice(ctx, a, view.t);
      drawHallFront(ctx, view.hall, view.t);
      if (view.ritual) drawRitualFront(ctx, view.ritual, view.t);
      if (view.hall.quests) drawQuestBoard(ctx, view.hall.quests, view.t);
      drawEffects(ctx, view.effects, view.hall, view.t);
    });

    tctx.clearRect(0, 0, text.width, text.height);
    tctx.save();
    if (zoomed) tctx.setTransform(zoomed.a, 0, 0, zoomed.a, zoomed.e, zoomed.f);
    drawOverlays(tctx, showFigures ? view.actors : [], view.hall, out);
    drawEffectLabels(tctx, view.effects, out);
    if (view.bosses) drawBossBars(tctx, view.bosses, out);
    if (view.hall.quests) drawQuestTitles(tctx, view.hall.quests, out);
    drawDamagePops(tctx, view.effects, out);
    tctx.restore();
    if (view.card) drawCard(tctx, view.card, view.t, out);
    drawHud(tctx, view.hud, view.t, out);
    document.title = "ready";
    if (!frozen) requestAnimationFrame(paint);
  };
  paint();
}

void main();
