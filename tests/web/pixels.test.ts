import { describe, expect, it } from "vitest";

import {
  describePixel,
  formatPixelAlpha,
  formatPixelCoordinate,
  formatPixelHex,
  isAlphaIgnored,
} from "@pixel2svg/ui";

describe("pixel hover formatting", () => {
  it("formats hex, alpha and coordinates", () => {
    expect(formatPixelHex(228, 92, 58)).toBe("#E45C3A");
    expect(formatPixelHex(-5, 999, 0)).toBe("#00FF00");
    expect(formatPixelAlpha(255)).toBe("A 255");
    expect(formatPixelAlpha(300)).toBe("A 255");
    expect(formatPixelCoordinate(12.9, 34.1)).toBe("12, 34");
  });

  it("marks pixels ignored by a non-zero alpha threshold", () => {
    expect(isAlphaIgnored(0, 0)).toBe(false);
    expect(isAlphaIgnored(10, 0)).toBe(false);
    expect(isAlphaIgnored(10, 20)).toBe(true);
    expect(isAlphaIgnored(20, 20)).toBe(true);
    expect(isAlphaIgnored(21, 20)).toBe(false);
  });

  it("describes a sample in one pass", () => {
    expect(describePixel({ red: 19, green: 32, blue: 29, alpha: 10 }, 5, 6, 20)).toEqual({
      hex: "#13201D",
      alphaText: "A 10",
      coordinateText: "5, 6",
      ignored: true,
      transparent: false,
    });
    expect(describePixel({ red: 0, green: 0, blue: 0, alpha: 0 }, 0, 0, 0)).toMatchObject({
      transparent: true,
      ignored: false,
      hex: "#000000",
    });
  });
});
