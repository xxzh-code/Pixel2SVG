import { describe, expect, it } from "vitest";

import {
  CompactColorLimitError,
  countVisibleColors,
  exportSvg,
} from "@pixel2svg/core";

import {
  collectVisiblePixelMismatches,
  makeImage,
  parseSvg,
  rasterizeSvg,
} from "./helpers";

const BASE_OPTIONS = {
  mode: "compact" as const,
  tolerance: 0,
  alphaThreshold: 0,
  scale: 1,
};

function mixedImage() {
  return makeImage(9, 6, (x, y) => {
    if ((x * 3 + y) % 11 === 0) {
      return [0, 0, 0, 0];
    }
    return [
      (x * 71 + 7) % 256,
      (y * 53 + 19) % 256,
      (x * 13 + y * 29) % 256,
      (x * 37 + y * 61 + 1) % 256,
    ];
  });
}

describe("exportSvg compact", () => {
  it("每种 RGBA 颜色一条 path，像素重建完全一致", () => {
    const image = mixedImage();
    const result = exportSvg(image, BASE_OPTIONS);
    const parsed = parseSvg(result.svg);

    expect(result.mode).toBe("compact");
    expect(result.rectCount).toBe(image.opaqueCount);
    expect(parsed.mode).toBe("compact");
    expect(parsed.paths).toHaveLength(result.colorPaths);
    expect(result.colorPaths).toBe(countVisibleColors(image));
    expect(collectVisiblePixelMismatches(rasterizeSvg(result.svg), image.rgba)).toEqual([]);
  });

  it("每个像素使用 1×1 子路径语法", () => {
    const image = makeImage(2, 1, (x) => (x === 0 ? [255, 0, 0, 255] : [0, 255, 0, 255]));
    const result = exportSvg(image, BASE_OPTIONS);
    const parsed = parseSvg(result.svg);

    expect(parsed.paths).toHaveLength(2);
    // path 按颜色键升序：绿色 (0,255,0) 的键小于红色 (255,0,0)。
    expect(parsed.paths[0]!.d).toBe("M1 0h1v1h-1z");
    expect(parsed.paths[1]!.d).toBe("M0 0h1v1h-1z");
  });

  it("半透明颜色写 fill-opacity，不透明颜色不写", () => {
    const image = makeImage(2, 1, (x) =>
      x === 0 ? [255, 0, 0, 255] : [0, 255, 0, 128],
    );
    const result = exportSvg(image, BASE_OPTIONS);
    const parsed = parseSvg(result.svg);

    expect(parsed.paths.find((path) => path.color === "ff0000")!.opacity).toBeNull();
    expect(parsed.paths.find((path) => path.color === "00ff00")!.opacity).toBe("0.501961");
  });

  it("颜色超过 2048 种时拒绝导出", () => {
    const image = makeImage(2049, 1, (x) => [x & 0xff, (x >> 8) & 0xff, 0, 255]);
    expect(() => exportSvg(image, BASE_OPTIONS)).toThrow(CompactColorLimitError);
  });

  it("完全透明的图像生成 0 条 path", () => {
    const image = makeImage(3, 2, () => [0, 0, 0, 0]);
    const result = exportSvg(image, BASE_OPTIONS);
    const parsed = parseSvg(result.svg);

    expect(result.rectCount).toBe(0);
    expect(result.colorPaths).toBe(0);
    expect(parsed.paths).toEqual([]);
    expect(result.svg).toContain("0 个不透明或半透明像素");
  });

  it("scale 与 crop 只影响根节点尺寸和 viewBox", () => {
    const image = makeImage(5, 4, (x, y) => [x * 30, y * 40, (x + y) * 10, 255]);
    const result = exportSvg(image, {
      ...BASE_OPTIONS,
      scale: 2,
      crop: { x: 1, y: 1, width: 3, height: 2 },
    });
    const parsed = parseSvg(result.svg);

    expect(parsed.width).toBe(6);
    expect(parsed.height).toBe(4);
    expect(parsed.viewBox).toBe("0 0 3 2");
    expect(result.region).toEqual({ x: 1, y: 1, width: 3, height: 2 });
    expect(result.svg).toContain("紧凑逐像素转换");
    expect(result.svg).toContain("选区 1,1 起，3×2 像素；");
  });

  it("颜色 path 按无符号颜色键升序排列", () => {
    const colors: Array<[number, number, number, number]> = [
      [255, 0, 0, 255],
      [1, 0, 0, 255],
      [128, 0, 0, 255],
    ];
    const image = makeImage(3, 1, (x) => colors[x]!);
    const result = exportSvg(image, BASE_OPTIONS);
    const parsed = parseSvg(result.svg);

    expect(parsed.paths.map((path) => path.color)).toEqual(["010000", "800000", "ff0000"]);
  });
});
