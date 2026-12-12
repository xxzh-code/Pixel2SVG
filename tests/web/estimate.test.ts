import { describe, expect, it } from "vitest";

import { estimateSvgBytes } from "@pixel2svg/ui";

const base = { opaqueCount: 3, translucentCount: 1 };

describe("SVG size estimate", () => {
  it("matches the v1.5 formulas", () => {
    expect(estimateSvgBytes({ ...base, mode: "strict" })).toBe(900 + 3 * 57 + 1 * 26);
    expect(
      estimateSvgBytes({ ...base, mode: "strict", opaqueCount: 2, translucentCount: 5 }),
    ).toBe(900 + 2 * 57 + 2 * 26);
    expect(
      estimateSvgBytes({
        mode: "compact",
        opaqueCount: 100,
        translucentCount: 0,
        colorCount: 5,
      }),
    ).toBe(1200 + 100 * 12 + 5 * 95);
    expect(
      estimateSvgBytes({
        mode: "merged",
        opaqueCount: 4,
        translucentCount: 0,
        shapeCount: 10,
      }),
    ).toBe(1200 + 10 * 72);
    expect(
      estimateSvgBytes({
        mode: "outline",
        opaqueCount: 4,
        translucentCount: 0,
        shapeCount: 2,
        pathChars: 100,
      }),
    ).toBe(1500 + 100 + 2 * 70);
  });

  it("falls back or returns null when counts are unknown", () => {
    expect(
      estimateSvgBytes({
        mode: "merged",
        opaqueCount: 4,
        translucentCount: 0,
        shapeCount: null,
      }),
    ).toBe(1200 + 4 * 72);
    expect(
      estimateSvgBytes({
        mode: "compact",
        opaqueCount: 4,
        translucentCount: 0,
        colorCount: null,
      }),
    ).toBeNull();
    expect(
      estimateSvgBytes({
        mode: "outline",
        opaqueCount: 4,
        translucentCount: 0,
        shapeCount: null,
      }),
    ).toBeNull();
  });
});
