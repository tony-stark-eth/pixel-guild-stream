/**
 * The look of the figures. "pixel" is the guild as it always was; "anime" (`?style=anime`) is a trial of
 * the guild master as a chibi in an anime style, painted at the output resolution. The stage knows
 * nothing of it: it only decides how a FrameView is painted.
 */
export type FigureStyle = "pixel" | "anime";

let current: FigureStyle = "pixel";

/** `?style=anime` gives the trial; anything else is the pixel look. */
export function styleFromSearch(search: string): FigureStyle {
  return new URLSearchParams(search).get("style") === "anime" ? "anime" : "pixel";
}

export function setFigureStyle(style: FigureStyle): void {
  current = style;
}

export function figureStyle(): FigureStyle {
  return current;
}
