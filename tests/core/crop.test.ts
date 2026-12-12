import { describe, expect, it } from "vitest";

import { CropError, cropBitmap } from "@pixel2svg/core";

import { makeImage } from "./helpers";

function sourceImage() {
  return makeImage(5, 4, (x, y) => [x * 30, y * 40, (x + y) * 10, 255 - x * 10], {
    sourceName: "crop.png",
  });
}

describe("cropBitmap", () => {
  it("裁出指定区域并从 (0,0) 重新编号", () => {
    const image = sourceImage();
    const crop = cropBitmap(image, 1, 1, 3, 2);

    expect(crop.width).toBe(3);
    expect(crop.height).toBe(2);
    expect(crop.region).toEqual({ x: 1, y: 1, width: 3, height: 2 });

    const expected: number[] = [];
    for (let y = 1; y < 3; y += 1) {
      for (let x = 1; x < 4; x += 1) {
        expected.push(x * 30, y * 40, (x + y) * 10, 255 - x * 10);
      }
    }
    expect(Array.from(crop.rgba)).toEqual(expected);
    expect(crop.sourceName).toBe("crop.png");
  });

  it("重新统计裁剪后的 alpha", () => {
    const image = makeImage(4, 1, (x) => [1, 2, 3, [0, 255, 128, 0][x]!]);
    const crop = cropBitmap(image, 1, 0, 2, 1);

    expect(crop.opaqueCount).toBe(2);
    expect(crop.translucentCount).toBe(1);
  });

  it("裁剪整个图像时返回原对象", () => {
    const image = sourceImage();
    expect(cropBitmap(image, 0, 0, 5, 4)).toBe(image);
  });

  it("把越界区域 clamp 到图像范围内", () => {
    const image = sourceImage();
    const crop = cropBitmap(image, -2, -1, 5, 4);

    expect(crop.width).toBe(3);
    expect(crop.height).toBe(3);
    expect(crop.region).toEqual({ x: 0, y: 0, width: 3, height: 3 });
    expect(Array.from(crop.rgba.slice(0, 4))).toEqual([0, 0, 0, 255]);
  });

  it("连续裁剪会累加原图坐标", () => {
    const image = sourceImage();
    const first = cropBitmap(image, 1, 1, 3, 2);
    const second = cropBitmap(first, 1, 1, 2, 1);

    expect(second.region).toEqual({ x: 2, y: 2, width: 2, height: 1 });
    expect(second.width).toBe(2);
    expect(second.height).toBe(1);
    expect(Array.from(second.rgba)).toEqual([
      2 * 30,
      2 * 40,
      (2 + 2) * 10,
      255 - 2 * 10,
      3 * 30,
      2 * 40,
      (3 + 2) * 10,
      255 - 3 * 10,
    ]);
  });

  it("小数坐标按 legacy box 语义截断", () => {
    const image = sourceImage();
    const crop = cropBitmap(image, 1.9, 1.2, 3.7, 2.6);

    expect(crop.width).toBe(4);
    expect(crop.height).toBe(2);
    expect(crop.region).toEqual({ x: 1, y: 1, width: 4, height: 2 });
  });

  it("空区域或完全越界时抛 CropError", () => {
    const image = sourceImage();

    expect(() => cropBitmap(image, 2, 2, 0, 1)).toThrow(CropError);
    expect(() => cropBitmap(image, 2, 2, -3, 1)).toThrow(/裁剪区域为空/);
    expect(() => cropBitmap(image, 10, 10, 2, 2)).toThrow(CropError);
    expect(() => cropBitmap(image, 0, 0, 5, 0)).toThrow(CropError);
  });

  it("拒绝非有限裁剪参数", () => {
    const image = sourceImage();
    expect(() => cropBitmap(image, Number.NaN, 0, 1, 1)).toThrow(/有限数字/);
    expect(() => cropBitmap(image, 0, 0, Number.POSITIVE_INFINITY, 1)).toThrow(/有限数字/);
  });
});
