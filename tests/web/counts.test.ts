import { describe, expect, it } from "vitest";

import { effectiveCountsFor } from "@pixel2svg/ui";
import type { MeasureSummary } from "@pixel2svg/ui";

const source = {
  width: 100,
  height: 50,
  opaqueCount: 4000,
  translucentCount: 100,
};

const measure: MeasureSummary = {
  pixelCount: 5000,
  opaqueCount: 3000,
  translucentCount: 20,
  alphaThreshold: 10,
  shapeCount: 3000,
  colorCount: null,
  pathChars: 0,
  estimatedBytes: 200000,
  exceedsMeasureLimit: false,
};

describe("effective counts", () => {
  it("uses thresholded worker counts when the threshold matches", () => {
    expect(effectiveCountsFor(source, measure, 10)).toEqual({
      pixelCount: 5000,
      opaqueCount: 3000,
      translucentCount: 20,
    });
  });

  it("ignores a measure from a different alpha threshold", () => {
    expect(effectiveCountsFor(source, measure, 20)).toBeNull();
  });

  it("uses source counts for threshold 0 before the first measure", () => {
    expect(effectiveCountsFor(source, null, 0)).toEqual({
      pixelCount: 5000,
      opaqueCount: 4000,
      translucentCount: 100,
    });
  });

  it("returns null while a non-zero threshold is still being measured", () => {
    expect(effectiveCountsFor(source, null, 10)).toBeNull();
  });

  it("does not fall back to full-image counts when a crop is active", () => {
    expect(effectiveCountsFor(source, null, 0, true)).toBeNull();
    expect(effectiveCountsFor(source, measure, 10, true)).toEqual({
      pixelCount: 5000,
      opaqueCount: 3000,
      translucentCount: 20,
    });
  });

  it("returns null without a source", () => {
    expect(effectiveCountsFor(null, measure, 10)).toBeNull();
  });
});
