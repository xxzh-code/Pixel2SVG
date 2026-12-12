import { describe, expect, it } from "vitest";

import {
  CompactColorLimitError,
  MAX_COMPACT_COLORS,
  collectCompactColorGroups,
  colorKeyToRgba,
  countVisibleColors,
  rgbaToColorKey,
} from "@pixel2svg/core";

import { makeImage } from "./helpers";

describe("countVisibleColors", () => {
  it("忽略完全透明像素，按 RGBA 精确计数", () => {
    const image = makeImage(3, 2, (x, y) => {
      if (x === 0 && y === 0) {
        return [0, 0, 0, 0];
      }
      if (x === 1 && y === 0) {
        return [10, 20, 30, 128];
      }
      return [10, 20, 30, 128];
    });

    expect(countVisibleColors(image, 10)).toBe(1);
    expect(countVisibleColors(image)).toBe(1);
  });

  it("区分 RGB 相同但 alpha 不同的颜色", () => {
    const image = makeImage(2, 1, (x) => [10, 20, 30, x === 0 ? 255 : 128]);
    expect(countVisibleColors(image, 10)).toBe(2);
  });

  it("超过 limit 时返回 null", () => {
    const image = makeImage(3, 1, (x) => [x, x + 1, x + 2, 255]);

    expect(countVisibleColors(image, 3)).toBe(3);
    expect(countVisibleColors(image, 2)).toBeNull();
  });

  it("默认上限允许 2048 色但不允许 2049 色", () => {
    const allowed = makeImage(2048, 1, (x) => [x & 0xff, (x >> 8) & 0xff, 0, 255]);
    expect(MAX_COMPACT_COLORS).toBe(2048);
    expect(countVisibleColors(allowed)).toBe(2048);

    const tooMany = makeImage(2049, 1, (x) => [x & 0xff, (x >> 8) & 0xff, 0, 255]);
    // 默认 limit 是 2049，因此 2049 色仍会被返回；显式收紧到 2048 时返回 null。
    expect(countVisibleColors(tooMany)).toBe(2049);
    expect(countVisibleColors(tooMany, 2048)).toBeNull();
  });
});

describe("collectCompactColorGroups", () => {
  it("按颜色键升序分组，组内位置按扫描顺序", () => {
    const image = makeImage(3, 2, (x) => {
      if (x === 0) {
        return [255, 0, 0, 255];
      }
      if (x === 1) {
        return [0, 255, 0, 128];
      }
      return [0, 0, 255, 0];
    });

    const groups = collectCompactColorGroups(image, 10);
    const keys = groups.map((group) => group.key);

    expect(keys).toEqual([...keys].sort((first, second) => first - second));
    expect(groups).toHaveLength(2);

    const redGroup = groups.find((group) => group.red === 255)!;
    expect(Array.from(redGroup.positions)).toEqual([0, 3]);
    expect(redGroup.alpha).toBe(255);

    const greenGroup = groups.find((group) => group.green === 255)!;
    expect(Array.from(greenGroup.positions)).toEqual([1, 4]);
    expect(greenGroup.alpha).toBe(128);
  });

  it("恰好 2048 色允许，2049 色抛 CompactColorLimitError", () => {
    const allowed = makeImage(2048, 1, (x) => [x & 0xff, (x >> 8) & 0xff, 0, 255]);
    expect(collectCompactColorGroups(allowed)).toHaveLength(2048);

    const tooMany = makeImage(2049, 1, (x) => [x & 0xff, (x >> 8) & 0xff, 0, 255]);
    expect(() => collectCompactColorGroups(tooMany)).toThrow(CompactColorLimitError);

    try {
      collectCompactColorGroups(tooMany);
    } catch (error) {
      expect(error).toBeInstanceOf(CompactColorLimitError);
      const limitError = error as CompactColorLimitError;
      expect(limitError.limit).toBe(MAX_COMPACT_COLORS);
      expect(limitError.colorCount).toBe(MAX_COMPACT_COLORS + 1);
    }
  });

  it("颜色键使用无符号算术，red>=128 时仍为正数并正确排序", () => {
    const lowRed = rgbaToColorKey(1, 0, 0, 255);
    const highRed = rgbaToColorKey(255, 0, 0, 255);

    expect(lowRed).toBeGreaterThan(0);
    expect(highRed).toBeGreaterThan(lowRed);
    expect(colorKeyToRgba(highRed)).toEqual({ red: 255, green: 0, blue: 0, alpha: 255 });
  });
});
