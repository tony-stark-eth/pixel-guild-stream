/**
 * Layout of the name tags: no tag covers another by more than a pixel or so.
 * Leads are placed first; a tag that would collide moves up in steps of its
 * own height, up to three levels. Pure, so it runs in Node tests.
 */

export interface TagBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TagInput {
  id: string;
  lead: boolean;
  /** Where the tag would hang without any neighbour. */
  box: TagBox;
  /** Never left out, even when no free place is found (leads, figures with a bubble). */
  keep: boolean;
}

export interface TagPlacement {
  box: TagBox;
  /** Default position, for the line from the raised tag to its figure. */
  home: TagBox;
  /** 0 = at home, 1..levels = raised. */
  level: number;
}

export const TAG_LEVELS = 3;
/** Rule 30: lead tags may climb higher, so that they never cover each other. */
export const LEAD_TAG_LEVELS = 6;
/** Overlap in pixels that still counts as "not covering". */
export const TAG_SLACK = 1;

function overlap(a: TagBox, b: TagBox): { x: number; y: number } {
  return {
    x: Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x),
    y: Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y),
  };
}

function covers(a: TagBox, b: TagBox): boolean {
  const o = overlap(a, b);
  return o.x > TAG_SLACK && o.y > TAG_SLACK;
}

function area(a: TagBox, b: TagBox): number {
  const o = overlap(a, b);
  return o.x > 0 && o.y > 0 ? o.x * o.y : 0;
}

/**
 * `inputs` must be in drawing order (back to front). Leads go first. Returns a
 * placement for every tag that is shown; tags without room (and not `keep`)
 * are absent.
 */
export function layoutTags(inputs: readonly TagInput[], minY = 0): Map<string, TagPlacement> {
  const out = new Map<string, TagPlacement>();
  const placed: TagBox[] = [];
  const ordered = [...inputs.filter((t) => t.lead), ...inputs.filter((t) => !t.lead)];
  for (const t of ordered) {
    const step = t.box.h + 1;
    let best: { level: number; box: TagBox; cost: number } | null = null;
    let chosen: { level: number; box: TagBox } | null = null;
    const levels = t.lead ? LEAD_TAG_LEVELS : TAG_LEVELS;
    for (let level = 0; level <= levels; level++) {
      const box = { ...t.box, y: t.box.y - level * step };
      if (box.y < minY && level > 0) break;
      const hits = placed.filter((p) => covers(p, box));
      if (hits.length === 0) {
        chosen = { level, box };
        break;
      }
      const cost = hits.reduce((sum, p) => sum + area(p, box), 0) + level;
      if (!best || cost < best.cost) best = { level, box, cost };
    }
    const pick = chosen ?? (t.keep ? best : null);
    if (!pick) continue;
    placed.push(pick.box);
    out.set(t.id, { box: pick.box, home: t.box, level: pick.level });
  }
  return out;
}
