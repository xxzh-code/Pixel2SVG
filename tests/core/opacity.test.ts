import { describe, expect, it } from "vitest";

import { InvalidExportOptionsError, formatOpacity } from "@pixel2svg/core";

import { readGolden } from "./helpers";

const GOLDEN_OPACITY = JSON.parse(readGolden("opacity.json")) as string[];

describe("formatOpacity", () => {
  it("与 legacy Python 的 256 个 alpha 文本逐项一致", () => {
    expect(GOLDEN_OPACITY).toHaveLength(256);

    const actual = Array.from({ length: 256 }, (_, alpha) => formatOpacity(alpha));
    expect(actual).toEqual(GOLDEN_OPACITY);
  });

  it("每个 8 位 alpha 都能从文本精确还原", () => {
    for (let alpha = 1; alpha < 255; alpha += 1) {
      const restored = Math.round(Number(formatOpacity(alpha)) * 255);
      expect(restored, `alpha=${alpha}`).toBe(alpha);
    }
  });

  it("使用去尾零的 6 位小数格式", () => {
    expect(formatOpacity(128)).toBe("0.501961");
    expect(formatOpacity(51)).toBe("0.2");
    expect(formatOpacity(254)).toBe("0.996078");
    expect(formatOpacity(255)).toBe("1");
    expect(formatOpacity(0)).toBe("0");
  });

  it("拒绝非有限值", () => {
    expect(() => formatOpacity(Number.NaN)).toThrow(InvalidExportOptionsError);
    expect(() => formatOpacity(Number.POSITIVE_INFINITY)).toThrow(InvalidExportOptionsError);
  });
});
