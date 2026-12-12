import { describe, expect, it } from "vitest";

import {
  ExportCancelled,
  InvalidExportOptionsError,
  countMergedRectangles,
  exportSvg,
  iterMergedRectangles,
} from "@pixel2svg/core";

import {
  collectVisiblePixelMismatches,
  makeImage,
  parseSvg,
  rasterizeSvg,
} from "./helpers";

const MERGED_OPTIONS = {
  mode: "merged" as const,
  tolerance: 0,
  alphaThreshold: 0,
  scale: 1,
};

describe("exportSvg merged", () => {
  it("实心块合并成一个宽高大于 1 的 rect", () => {
    const image = makeImage(5, 4, () => [20, 80, 160, 255]);
    const result = exportSvg(image, MERGED_OPTIONS);
    const parsed = parseSvg(result.svg);

    expect(result.mode).toBe("merged");
    expect(result.rectCount).toBe(1);
    expect(result.colorPaths).toBe(0);
    expect(parsed.mode).toBe("merged");
    expect(parsed.tolerance).toBe("0");
    expect(parsed.rects).toEqual([
      { x: 0, y: 0, width: 5, height: 4, color: "1450a0", opacity: null },
    ]);
    expect(result.svg).toContain("合并块转换");
    expect(result.svg).toContain('data-tolerance="0"');
    expect(collectVisiblePixelMismatches(rasterizeSvg(result.svg), image.rgba)).toEqual([]);
  });

  it("容差 0 只合并完全同色，容差增大后合并近似色", () => {
    const image = makeImage(6, 2, (x) => [100 + x * 2, 50, 60, 255]);

    expect(countMergedRectangles(image, 0)).toBe(6);
    expect(countMergedRectangles(image, 4)).toBe(2);
    expect(countMergedRectangles(image, 10)).toBe(1);

    const rectangles = [...iterMergedRectangles(image, 4)];
    expect(
      rectangles.map((rectangle) => [
        rectangle.x,
        rectangle.y,
        rectangle.width,
        rectangle.height,
      ]),
    ).toEqual([
      [0, 0, 3, 2],
      [3, 0, 3, 2],
    ]);
  });

  it("容差 0 可以逐像素重建透明/半透明混合图", () => {
    const image = makeImage(7, 5, (x, y) => {
      if ((x + y) % 3 === 0) {
        return [0, 0, 0, 0];
      }
      return [
        (x * 67 + 11) % 256,
        (y * 91 + 23) % 256,
        (x * 37 + y * 53) % 256,
        (x * 41 + y * 73 + 1) % 256,
      ];
    });
    const result = exportSvg(image, MERGED_OPTIONS);

    expect(collectVisiblePixelMismatches(rasterizeSvg(result.svg), image.rgba)).toEqual([]);
  });

  it("透明像素不进入矩形，并切断水平游程", () => {
    const image = makeImage(3, 2, (x, y) => {
      if (x === 0 && y === 0) {
        return [0, 0, 0, 0];
      }
      return [255, 0, 0, 255];
    });
    const result = exportSvg(image, MERGED_OPTIONS);

    expect(result.rectCount).toBe(2);
    expect(collectVisiblePixelMismatches(rasterizeSvg(result.svg), image.rgba)).toEqual([]);
  });

  it("半透明合并矩形写 fill-opacity", () => {
    const image = makeImage(3, 1, () => [10, 20, 30, 128]);
    const result = exportSvg(image, MERGED_OPTIONS);
    const parsed = parseSvg(result.svg);

    expect(parsed.rects).toHaveLength(1);
    expect(parsed.rects[0]!.opacity).toBe("0.501961");
  });

  it("进度按 yEnd 单调推进，最后一次达到 height", () => {
    const image = makeImage(2, 4, (_x, y) => {
      if (y === 2) {
        return [0, 0, 0, 0];
      }
      return [10, 20, 30, 255];
    });
    const events: Array<[number, number]> = [];

    exportSvg(image, MERGED_OPTIONS, {
      onProgress: (done, total) => events.push([done, total]),
    });

    expect(events).toEqual([
      [2, 4],
      [4, 4],
    ]);
  });

  it("shouldCancel 抛出 ExportCancelled", () => {
    const image = makeImage(300, 1, (x) => [(x * 37) % 256, (x * 53) % 256, 0, 255]);

    expect(() =>
      exportSvg(image, MERGED_OPTIONS, { shouldCancel: () => true }),
    ).toThrow(ExportCancelled);

    let calls = 0;
    expect(() =>
      exportSvg(image, MERGED_OPTIONS, {
        shouldCancel: () => {
          calls += 1;
          return calls >= 2;
        },
      }),
    ).toThrow(ExportCancelled);
  });

  it("导出选项容差上限为 100，iterator 会对独立调用 clamp", () => {
    const image = makeImage(3, 1, (x) => [x * 10, 0, 0, 255]);

    expect(() => exportSvg(image, { ...MERGED_OPTIONS, tolerance: 101 })).toThrow(
      InvalidExportOptionsError,
    );
    expect(countMergedRectangles(image, 101)).toBe(countMergedRectangles(image, 100));
  });
});
