import { describe, expect, it } from "vitest";

import {
  BitmapValidationError,
  MAX_PIXELS,
  bitmapFromRgba,
  countAlpha,
  getAlphaStats,
} from "@pixel2svg/core";

import { makeImage } from "./helpers";

describe("bitmap 构造与 alpha 统计", () => {
  it("统计不透明、半透明与完全透明像素", () => {
    const image = makeImage(3, 2, (x, y) => {
      if (x === 0 && y === 0) {
        return [255, 0, 0, 255];
      }
      if (x === 1 && y === 0) {
        return [0, 255, 0, 128];
      }
      if (x === 2 && y === 0) {
        return [0, 0, 255, 0];
      }
      return [255, 255, 255, 255];
    });

    expect(image.opaqueCount).toBe(5);
    expect(image.translucentCount).toBe(1);

    const stats = getAlphaStats(image);
    expect(stats).toEqual({
      totalPixels: 6,
      opaqueCount: 5,
      translucentCount: 1,
      fullyOpaqueCount: 4,
      transparentCount: 1,
      nonOpaqueCount: 2,
      hasTransparency: true,
    });
  });

  it("countAlpha 只扫描 alpha 通道", () => {
    const rgba = new Uint8Array([
      1, 2, 3, 0, 4, 5, 6, 1, 7, 8, 9, 254, 10, 11, 12, 255,
    ]);

    expect(countAlpha(rgba)).toEqual({ opaqueCount: 3, translucentCount: 2 });
  });

  it("完全不透明确认 hasTransparency=false", () => {
    const image = makeImage(2, 2, () => [1, 2, 3, 255]);
    expect(getAlphaStats(image).hasTransparency).toBe(false);
    expect(getAlphaStats(image).transparentCount).toBe(0);
    expect(getAlphaStats(image).nonOpaqueCount).toBe(0);
  });

  it("复制输入 RGBA，避免外部修改破坏计数", () => {
    const rgba = new Uint8Array([1, 2, 3, 255]);
    const image = bitmapFromRgba(1, 1, rgba);

    rgba[0] = 9;
    rgba[3] = 0;

    expect(image.rgba[0]).toBe(1);
    expect(image.rgba[3]).toBe(255);
    expect(image.opaqueCount).toBe(1);
  });

  it("校验尺寸与 RGBA 长度", () => {
    expect(() => bitmapFromRgba(0, 1, new Uint8Array(0))).toThrow(BitmapValidationError);
    expect(() => bitmapFromRgba(2, 2, new Uint8Array(3))).toThrow(/RGBA 数据长度/);
    expect(() => bitmapFromRgba(1, 1, new Uint8Array(3))).toThrow(/RGBA 数据长度/);
  });

  it("拒绝超过 MAX_PIXELS 的尺寸", () => {
    expect(MAX_PIXELS).toBe(180_000_000);
    expect(() => bitmapFromRgba(20_000, 10_000, new Uint8Array(0))).toThrow(/图像过大/);
  });

  it("保留来源、格式、帧数与选区信息", () => {
    const image = bitmapFromRgba(1, 1, new Uint8Array([1, 2, 3, 255]), {
      sourceName: "demo.png",
      format: "PNG",
      frames: 3,
      region: { x: 4, y: 5, width: 1, height: 1 },
    });

    expect(image.sourceName).toBe("demo.png");
    expect(image.format).toBe("PNG");
    expect(image.frames).toBe(3);
    expect(image.region).toEqual({ x: 4, y: 5, width: 1, height: 1 });
  });
});
