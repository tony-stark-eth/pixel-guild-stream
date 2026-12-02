import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { NO_LIGATURE_SPACING, noLigatures } from "../../web/src/hud/ligatures.ts";

describe("no ligatures in canvas text", () => {
  it("noLigatures sets a letter spacing other than zero and the speed text rendering, and returns the same context", () => {
    const ctx: { letterSpacing?: string; textRendering?: string } = {};
    expect(noLigatures(ctx)).toBe(ctx);
    expect(ctx.letterSpacing).toBe(NO_LIGATURE_SPACING);
    expect(parseFloat(NO_LIGATURE_SPACING)).toBeGreaterThan(0); // a spacing of zero would keep the "fi" ligature
    expect(parseFloat(NO_LIGATURE_SPACING)).toBeLessThan(0.1); // and this is far too small to show
    expect(ctx.textRendering).toBe("optimizeSpeed");
  });

  it("every compositor that draws text gets its 2D contexts through noLigatures (the pixel font draws \"fi\" wrong)", () => {
    for (const file of ["main.ts", "hall-preview.ts", "clip.ts"]) {
      const src = fs.readFileSync(new URL(`../../web/src/${file}`, import.meta.url), "utf8");
      const body = /function ctx2d\([^)]*\): Ctx \{[\s\S]*?\n\}/.exec(src)?.[0] ?? "";
      expect(body, file).toContain("noLigatures(");
    }
  });
});
