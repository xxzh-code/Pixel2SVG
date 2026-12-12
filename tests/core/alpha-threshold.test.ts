import { describe, expect, it } from "vitest";

import {
  InvalidExportOptionsError,
  applyAlphaThreshold,
  normalizeAlphaThreshold,
} from "@pixel2svg/core";

import { makeImage } from "./helpers";

const ALPHAS = [0, 40, 128, 255];

function thresholdImage() {
  return makeImage(4, 1, (x) => [10, 20, 30, ALPHAS[x]!], {
    sourceName: "alpha_threshold.png",
    region: { x: 2, y: 3, width: 4, height: 1 },
  });
}

function alphaValues(image: { rgba: Uint8Array }): number[] {
  const values: number[] = [];
  for (let offset = 3; offset < image.rgba.length; offset += 4) {
    values.push(image.rgba[offset]!);
  }
  return values;
}

describe("applyAlphaThreshold", () => {
  it("把 alpha ≤ 50 的像素设为完全透明并重新计数", () => {
    const image = thresholdImage();
    const filtered = applyAlphaThreshold(image, 50);

    expect(alphaValues(filtered)).toEqual([0, 0, 128, 255]);
    expect(filtered.opaqueCount).toBe(2);
    expect(filtered.translucentCount).toBe(1);
    expect(filtered.width).toBe(4);
    expect(filtered.height).toBe(1);
  });

  it("threshold=0 返回原对象", () => {
    const image = thresholdImage();
    expect(applyAlphaThreshold(image, 0)).toBe(image);
  });

  it("threshold=254 只保留完全不透明的像素", () => {
    const image = makeImage(3, 1, (x) => [1, 2, 3, [254, 255, 1][x]!]);
    const filtered = applyAlphaThreshold(image, 254);

    expect(alphaValues(filtered)).toEqual([0, 255, 0]);
    expect(filtered.opaqueCount).toBe(1);
    expect(filtered.translucentCount).toBe(0);
  });

  it("不修改原图 RGBA", () => {
    const image = thresholdImage();
    const before = Array.from(image.rgba);
    applyAlphaThreshold(image, 100);
    expect(Array.from(image.rgba)).toEqual(before);
  });

  it("保留来源、格式、帧数与选区信息", () => {
    const image = thresholdImage();
    const filtered = applyAlphaThreshold(image, 50);

    expect(filtered.sourceName).toBe("alpha_threshold.png");
    expect(filtered.format).toBe("PNG");
    expect(filtered.frames).toBe(1);
    expect(filtered.region).toEqual({ x: 2, y: 3, width: 4, height: 1 });
  });

  it("归一化阈值时截断小数并 clamp 到产品范围 0–254", () => {
    expect(normalizeAlphaThreshold(-10)).toBe(0);
    expect(normalizeAlphaThreshold(0.9)).toBe(0);
    expect(normalizeAlphaThreshold(50.9)).toBe(50);
    expect(normalizeAlphaThreshold(254.9)).toBe(254);
    expect(normalizeAlphaThreshold(255)).toBe(254);
    expect(normalizeAlphaThreshold(999)).toBe(254);
    expect(() => normalizeAlphaThreshold(Number.NaN)).toThrow(InvalidExportOptionsError);
    expect(() => normalizeAlphaThreshold(Number.POSITIVE_INFINITY)).toThrow(
      InvalidExportOptionsError,
    );
  });

  it("阈值上限 254 会隐藏 alpha≤254 并保留完全不透明的 255", () => {
    const image = thresholdImage();
    const filtered = applyAlphaThreshold(image, 255);

    expect(alphaValues(filtered)).toEqual([0, 0, 0, 255]);
    expect(filtered.opaqueCount).toBe(1);
    expect(filtered.translucentCount).toBe(0);
  });
});
