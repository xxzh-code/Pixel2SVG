import { describe, expect, it } from "vitest";

import { DEFAULT_OUTPUT_SETTINGS, formatBytes, outputShapeCount } from "@pixel2svg/ui";
import type { OutputStats } from "@pixel2svg/ui";
import { buildStatsValues } from "../../packages/ui/src/components/StatsPanel";

const stats: OutputStats = {
  width: 100,
  height: 50,
  pixelCount: 5000,
  opaqueCount: 3000,
  translucentCount: 20,
  shapeCount: 900,
  byteSize: 123456,
};

describe("output shape count", () => {
  const counts = { rectCount: 1716, colorPaths: 37 };

  it("uses rectCount for strict, merged and outline", () => {
    expect(outputShapeCount("strict", counts)).toBe(1716);
    expect(outputShapeCount("merged", counts)).toBe(1716);
    // outline 的 rectCount 就是 core 返回的区域数。
    expect(outputShapeCount("outline", counts)).toBe(1716);
  });

  it("uses colorPaths for compact", () => {
    expect(outputShapeCount("compact", counts)).toBe(37);
  });
});

describe("stats values", () => {
  it("shows placeholders and the pending note when stats are not ready", () => {
    const values = buildStatsValues(
      "merged",
      DEFAULT_OUTPUT_SETTINGS,
      true,
      null,
      true,
    );
    expect(values.shapeText).toBe("…");
    expect(values.sizeText).toBe("…");
    expect(values.note).toContain("矩形");
  });

  it("uses actual preview byteSize and shapeCount when complete", () => {
    const values = buildStatsValues(
      "merged",
      DEFAULT_OUTPUT_SETTINGS,
      true,
      stats,
      false,
    );
    expect(values.shapeText).toBe("900");
    expect(values.sizeText).toBe(formatBytes(123456));
    expect(values.note).toContain("900");
  });

  it("does not show a stale number when stats are cleared", () => {
    const values = buildStatsValues(
      "merged",
      DEFAULT_OUTPUT_SETTINGS,
      true,
      null,
      false,
    );
    expect(values.shapeText).toBe("—");
    expect(values.sizeText).toBe("—");
  });
});
