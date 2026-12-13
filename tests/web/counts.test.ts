import { describe, expect, it } from "vitest";

import { countsFromStats } from "@pixel2svg/ui";
import type { OutputStats } from "@pixel2svg/ui";

const stats: OutputStats = {
  width: 100,
  height: 50,
  pixelCount: 5000,
  opaqueCount: 3000,
  translucentCount: 20,
  shapeCount: 900,
  byteSize: 123456,
};

describe("counts from output preview stats", () => {
  it("uses the cropped + thresholded counts only", () => {
    expect(countsFromStats(stats)).toEqual({
      pixelCount: 5000,
      opaqueCount: 3000,
      translucentCount: 20,
    });
  });

  it("returns null while stats have not completed", () => {
    expect(countsFromStats(null)).toBeNull();
  });
});
