import { describe, expect, it } from "vitest";
import { statusText } from "../../web/src/hud/status-text.ts";

describe("status plate text", () => {
  it("names the delay when it is known", () => {
    expect(statusText("live", 30)).toBe("LIVE \u00b7 30s delay");
    expect(statusText("live", 0)).toBe("LIVE \u00b7 0s delay");
  });
  it("falls back to the plain text", () => {
    expect(statusText("live")).toBe("LIVE \u00b7 delayed");
    expect(statusText("demo", 30)).toBe("DEMO");
    expect(statusText("paused", 30)).toBe("PAUSED");
  });
  it("fits the plate: at most 17 characters (the plate grows with the measured text)", () => {
    expect(statusText("live", 600).length).toBeLessThanOrEqual(17);
  });
});
