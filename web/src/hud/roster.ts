/**
 * Layout of the project strip in the shared hall (rule 26). Pure: it takes
 * the width of text from a function, so it runs in Node tests.
 */
import type { RosterEntry } from "../view.ts";

export const ROSTER = { swatch: 6, gap: 3, pips: 11, between: 7, pad: 6, minLabel: 14 } as const;

export interface RosterItem {
  entry: RosterEntry;
  /** Left edge, relative to the strip's inner left edge. */
  x: number;
  /** Fitted label; empty when there is no room for text. */
  label: string;
  labelW: number;
  countW: number;
  w: number;
}

export interface RosterLayout {
  items: RosterItem[];
  /** Inner width of all items. */
  width: number;
}

/** Largest cap with sum(min(want, cap)) <= room. */
function waterFill(want: number[], room: number): number[] {
  if (want.reduce((a, b) => a + b, 0) <= room) return want;
  let lo = 0;
  let hi = Math.max(...want);
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (want.reduce((a, b) => a + Math.min(b, mid), 0) <= room) lo = mid;
    else hi = mid;
  }
  return want.map((w) => Math.min(w, lo));
}

/**
 * Fits the entries into `avail` logical pixels. Labels shrink evenly (cut with
 * "…" by `fit`); a label with less than `minLabel` pixels is dropped; if the
 * swatches alone do not fit, the last projects are left out.
 */
export function layoutRoster(
  entries: readonly RosterEntry[],
  avail: number,
  measure: (text: string) => number,
  fit: (text: string, width: number) => string,
): RosterLayout {
  const { swatch, gap, pips, between, minLabel } = ROSTER;
  const countW = entries.map((e) => measure(String(e.agents)));
  const base = (i: number): number => swatch + gap + pips + gap + (countW[i] as number);
  let n = entries.length;
  const total = (k: number): number => {
    let sum = between * Math.max(0, k - 1);
    for (let i = 0; i < k; i++) sum += base(i);
    return sum;
  };
  while (n > 0 && total(n) > avail) n--;
  const shown = entries.slice(0, n);
  const nameOf = (e: RosterEntry): string => e.short ?? e.label; // rule 30
  const want = shown.map((e) => measure(nameOf(e)));
  const room = avail - total(n) - gap * n;
  const allowed = waterFill(want, Math.max(0, room));
  const items: RosterItem[] = [];
  let x = 0;
  shown.forEach((entry, i) => {
    const room_i = allowed[i] as number;
    const keep = room_i >= minLabel || room_i >= (want[i] as number);
    const label = keep && (want[i] as number) > 0 ? fit(nameOf(entry), room_i) : "";
    const labelW = label === "" ? 0 : Math.min(room_i, measure(label));
    const w = base(i) + (label === "" ? 0 : gap + labelW);
    items.push({ entry, x, label, labelW, countW: countW[i] as number, w });
    x += w + between;
  });
  return { items, width: items.length === 0 ? 0 : x - between };
}
