import { afterEach, describe, expect, it } from "vitest";
import { figureStyle, setFigureStyle, styleFromSearch } from "../../web/src/art/style.ts";
import { demoSource } from "../../web/src/source/demo.ts";
import { createDirector } from "../../web/src/stage/director.ts";

afterEach(() => setFigureStyle("pixel"));

describe("?style=anime is only a way to paint", () => {
  it("only the exact value anime switches the trial on", () => {
    expect(styleFromSearch("")).toBe("pixel");
    expect(styleFromSearch("?seed=3")).toBe("pixel");
    expect(styleFromSearch("?style=pixel")).toBe("pixel");
    expect(styleFromSearch("?style=ANIME")).toBe("pixel");
    expect(styleFromSearch("?source=demo&style=anime")).toBe("anime");
    expect(figureStyle()).toBe("pixel"); // the default
  });

  it("the stage output is the same with and without the flag, frame by frame", () => {
    const frames = (style: "pixel" | "anime"): string[] => {
      setFigureStyle(style);
      const d = createDirector({ seed: 16 });
      d.setLink("live");
      const src = demoSource(16);
      src.start((e) => d.apply(e), () => undefined);
      const out: string[] = [];
      for (let i = 0; i < 200 * 30; i++) {
        src.advance?.(1 / 30);
        d.step(1 / 30);
        if (i % 150 === 0) out.push(JSON.stringify(d.view()));
      }
      return out;
    };
    const plain = frames("pixel");
    const anime = frames("anime");
    expect(anime).toEqual(plain);
    expect(plain.length).toBeGreaterThan(20);
    expect(plain.some((f) => f.includes('"lead":true'))).toBe(true); // a guild master was in those frames
  });
});
