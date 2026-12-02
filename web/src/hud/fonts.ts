/**
 * Fonts are bundled from @fontsource (OFL). Nothing is fetched from the
 * network at runtime. Canvas text only uses a font once it is loaded, so the
 * compositor awaits fontsReady() before the first frame.
 */
import "@fontsource/pixelify-sans/latin-400.css";
import "@fontsource/pixelify-sans/latin-700.css";
import "@fontsource/pixelify-sans/latin-ext-400.css";
import "@fontsource/pixelify-sans/latin-ext-700.css";
import "@fontsource/alegreya/latin-400.css";
import "@fontsource/alegreya/latin-700.css";
import "@fontsource/alegreya/latin-ext-400.css";
import "@fontsource/alegreya/latin-ext-700.css";

/** Labels, signs, ticker, counters. */
export const FONT_PIXEL = '"Pixelify Sans", ui-monospace, monospace';
/** Title plate and the pause plaque. */
export const FONT_SERIF = '"Alegreya", Georgia, serif';

let ready: Promise<void> | null = null;

/** Resolves when all faces are usable; resolves anyway after 3 s. */
export function fontsReady(): Promise<void> {
  if (!ready) {
    const faces = ['400 16px "Pixelify Sans"', '700 16px "Pixelify Sans"', '400 16px "Alegreya"', '700 16px "Alegreya"'];
    const load = Promise.all(faces.map((f) => document.fonts.load(f, "Aaäé0"))).then(() => undefined);
    const timeout = new Promise<void>((resolve) => setTimeout(resolve, 3000));
    ready = Promise.race([load, timeout]).catch(() => undefined);
  }
  return ready;
}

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
