/**
 * Kept apart from fonts.ts (which imports CSS and the DOM) so that tests and the root typecheck can use it.
 */
/** What a 2D context needs to draw text without ligatures. */
export interface TextState {
  letterSpacing?: string;
  textRendering?: string;
}

/**
 * Pixelify Sans draws the "fi" ligature as a wrong glyph ("Every Agure", "Anished"). A canvas has no
 * `font-variant-ligatures`, but a letter spacing other than zero and `textRendering = "optimizeSpeed"` both turn
 * ligatures off. Call it on every context that draws text, right after getting it (a resize of the canvas resets it).
 * The spacing is far too small to see or to change a width.
 */
export function noLigatures<T extends object>(ctx: T): T {
  const c = ctx as TextState;
  c.letterSpacing = NO_LIGATURE_SPACING;
  c.textRendering = "optimizeSpeed";
  return ctx;
}

export const NO_LIGATURE_SPACING = "0.01px";
