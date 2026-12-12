import { describe, expect, it } from "vitest";

import {
  InvalidExportOptionsError,
  UnsupportedModeError,
  cropBitmap,
  escapeXml,
  exportSvg,
} from "@pixel2svg/core";
import type { PixelMode } from "@pixel2svg/core";

import {
  collectVisiblePixelMismatches,
  makeImage,
  parseSvg,
  rasterizeSvg,
} from "./helpers";

const BASE_OPTIONS = {
  mode: "strict" as const,
  tolerance: 0,
  alphaThreshold: 0,
  scale: 1,
};

describe("exportSvg strict", () => {
  it("每个 alpha>0 的像素生成一个 1×1 rect", () => {
    const image = makeImage(3, 2, () => [255, 0, 0, 255]);
    const result = exportSvg(image, BASE_OPTIONS);
    const parsed = parseSvg(result.svg);

    expect(result.mode).toBe("strict");
    expect(result.rectCount).toBe(6);
    expect(result.colorPaths).toBe(0);
    expect(result.width).toBe(3);
    expect(result.height).toBe(2);
    expect(result.displayWidth).toBe(3);
    expect(result.displayHeight).toBe(2);
    expect(parsed.rects).toHaveLength(6);
    expect(parsed.rects.every((rect) => rect.width === 1 && rect.height === 1)).toBe(true);
  });

  it("写出完整的根节点属性", () => {
    const image = makeImage(2, 3, () => [1, 2, 3, 255]);
    const result = exportSvg(image, BASE_OPTIONS);
    const parsed = parseSvg(result.svg);

    expect(result.svg.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n')).toBe(true);
    expect(parsed.width).toBe(2);
    expect(parsed.height).toBe(3);
    expect(parsed.viewBox).toBe("0 0 2 3");
    expect(parsed.mode).toBe("strict");
    expect(parsed.shapeRendering).toBe("crispEdges");
    expect(result.svg).toContain('version="1.1"');
    expect(result.svg).toContain('<g id="pixels">');
    expect(result.svg.endsWith("  </g>\n</svg>\n")).toBe(true);
  });

  it("同一颜色的相邻像素不会被合并", () => {
    const image = makeImage(4, 1, () => [10, 20, 30, 255]);
    const result = exportSvg(image, BASE_OPTIONS);
    const parsed = parseSvg(result.svg);

    expect(parsed.rects).toHaveLength(4);
    expect(parsed.rects.map((rect) => [rect.x, rect.y])).toEqual([
      [0, 0],
      [1, 0],
      [2, 0],
      [3, 0],
    ]);
  });

  it("半透明像素写 fill-opacity，完全透明像素不输出", () => {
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
    const result = exportSvg(image, BASE_OPTIONS);
    const parsed = parseSvg(result.svg);

    expect(result.rectCount).toBe(5);
    expect(parsed.rects).toHaveLength(5);
    expect(parsed.rects.some((rect) => rect.opacity === "0.501961")).toBe(true);
    expect(parsed.rects.some((rect) => rect.opacity === null)).toBe(true);
    expect(parsed.rects.some((rect) => rect.color === "0000ff")).toBe(false);
    expect(collectVisiblePixelMismatches(rasterizeSvg(result.svg), image.rgba)).toEqual([]);
  });

  it("scale 只改变根节点显示尺寸，不改变像素坐标", () => {
    const image = makeImage(2, 2, () => [1, 2, 3, 255]);
    const result = exportSvg(image, { ...BASE_OPTIONS, scale: 4 });
    const parsed = parseSvg(result.svg);

    expect(parsed.width).toBe(8);
    expect(parsed.height).toBe(8);
    expect(parsed.viewBox).toBe("0 0 2 2");
    expect(result.displayWidth).toBe(8);
    expect(result.displayHeight).toBe(8);
    expect(parsed.rects.map((rect) => [rect.x, rect.y])).toEqual([
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ]);
  });

  it("crop 选项生成正确 viewBox、选区描述和 region 结果", () => {
    const image = makeImage(5, 4, (x, y) => [x * 30, y * 40, (x + y) * 10, 255]);
    const result = exportSvg(image, {
      ...BASE_OPTIONS,
      scale: 2,
      crop: { x: 1, y: 1, width: 3, height: 2 },
    });
    const parsed = parseSvg(result.svg);

    expect(result.width).toBe(3);
    expect(result.height).toBe(2);
    expect(result.displayWidth).toBe(6);
    expect(result.displayHeight).toBe(4);
    expect(result.region).toEqual({ x: 1, y: 1, width: 3, height: 2 });
    expect(parsed.viewBox).toBe("0 0 3 2");
    expect(result.svg).toContain("选区 1,1 起，3×2 像素；");
    const cropped = cropBitmap(image, 1, 1, 3, 2);
    expect(collectVisiblePixelMismatches(rasterizeSvg(result.svg), cropped.rgba)).toEqual([]);
  });

  it("alphaThreshold 选项在导出时隐藏低 alpha 像素", () => {
    const alphas = [0, 40, 128, 255];
    const image = makeImage(4, 1, (x) => [10, 20, 30, alphas[x]!]);
    const result = exportSvg(image, { ...BASE_OPTIONS, alphaThreshold: 50 });
    const parsed = parseSvg(result.svg);

    expect(result.rectCount).toBe(2);
    expect(parsed.rects).toHaveLength(2);
    expect(parsed.rects.map((rect) => rect.x)).toEqual([2, 3]);
  });

  it("对 title 做 XML 转义，避免文件名注入", () => {
    const image = makeImage(1, 1, () => [1, 2, 3, 255], {
      sourceName: `a<b>&"'.png`,
    });
    const result = exportSvg(image, BASE_OPTIONS);
    const title = /<title>([\s\S]*?)<\/title>/.exec(result.svg)?.[1];

    expect(title).toBe("a&lt;b&gt;&amp;&quot;&#x27;.png · 像素矢量");
    expect(result.svg).not.toContain("<title>a<b>");
    expect(escapeXml("&<>\"'")).toBe("&amp;&lt;&gt;&quot;&#x27;");
  });

  it("完全透明的图像生成空 g，不产生 rect", () => {
    const image = makeImage(3, 2, () => [0, 0, 0, 0]);
    const result = exportSvg(image, BASE_OPTIONS);
    const parsed = parseSvg(result.svg);

    expect(result.rectCount).toBe(0);
    expect(parsed.rects).toEqual([]);
    expect(result.svg).toContain('<g id="pixels">\n  </g>');
    expect(result.svg).toContain("0 个不透明或半透明像素");
  });

  it("未知输出模式抛 UnsupportedModeError", () => {
    const image = makeImage(1, 1, () => [1, 2, 3, 255]);

    expect(() =>
      exportSvg(image, { ...BASE_OPTIONS, mode: "smooth" as PixelMode }),
    ).toThrow(UnsupportedModeError);
    expect(() =>
      exportSvg(image, { ...BASE_OPTIONS, mode: "smooth" as PixelMode }),
    ).toThrow(/不受支持/);
  });

  it("校验 scale、tolerance 与 alphaThreshold", () => {
    const image = makeImage(1, 1, () => [1, 2, 3, 255]);

    expect(() => exportSvg(image, { ...BASE_OPTIONS, scale: 0 })).toThrow(
      InvalidExportOptionsError,
    );
    expect(() => exportSvg(image, { ...BASE_OPTIONS, scale: 101 })).toThrow(
      InvalidExportOptionsError,
    );
    expect(() => exportSvg(image, { ...BASE_OPTIONS, scale: 1.5 })).toThrow(
      InvalidExportOptionsError,
    );
    expect(() => exportSvg(image, { ...BASE_OPTIONS, tolerance: 101 })).toThrow(
      InvalidExportOptionsError,
    );
    expect(() => exportSvg(image, { ...BASE_OPTIONS, alphaThreshold: 255 })).toThrow(
      InvalidExportOptionsError,
    );
    expect(() => exportSvg(image, { ...BASE_OPTIONS, alphaThreshold: -1 })).toThrow(
      InvalidExportOptionsError,
    );
  });
});
