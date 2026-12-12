import { describe, expect, it } from "vitest";

import {
  ExportCancelled,
  InvalidExportOptionsError,
  exportSvg,
  iterOutlineRegions,
  measureOutlineRegions,
} from "@pixel2svg/core";

import {
  collectVisiblePixelMismatches,
  makeImage,
  parseSvg,
  rasterizeSvg,
} from "./helpers";

const OUTLINE_OPTIONS = {
  mode: "outline" as const,
  tolerance: 0,
  alphaThreshold: 0,
  scale: 1,
};

describe("exportSvg outline", () => {
  it("实心块生成一条 evenodd path", () => {
    const image = makeImage(5, 4, () => [20, 80, 160, 255]);
    const result = exportSvg(image, OUTLINE_OPTIONS);
    const parsed = parseSvg(result.svg);

    expect(result.mode).toBe("outline");
    expect(result.rectCount).toBe(1);
    expect(result.colorPaths).toBe(0);
    expect(parsed.mode).toBe("outline");
    expect(parsed.tolerance).toBe("0");
    expect(parsed.paths).toHaveLength(1);
    expect(parsed.paths[0]).toMatchObject({
      color: "1450a0",
      opacity: null,
      fillRule: "evenodd",
      d: "M0 0h5v4h-5z",
    });
    expect(result.svg).toContain("轮廓合并转换");
    expect(result.svg).toContain('data-tolerance="0"');
    expect(collectVisiblePixelMismatches(rasterizeSvg(result.svg), image.rgba)).toEqual([]);
  });

  it("环形区域生成外轮廓 + 孔洞两个子路径", () => {
    const image = makeImage(5, 5, (x, y) => {
      if (1 <= x && x <= 3 && 1 <= y && y <= 3) {
        return [0, 0, 0, 0];
      }
      return [200, 50, 40, 255];
    });
    const result = exportSvg(image, OUTLINE_OPTIONS);
    const parsed = parseSvg(result.svg);

    expect(result.rectCount).toBe(1);
    expect(parsed.paths).toHaveLength(1);
    expect(parsed.paths[0]!.d.match(/M/g)).toHaveLength(2);
    expect(parsed.paths[0]!.d).toContain("z");
    expect(parsed.paths[0]!.fillRule).toBe("evenodd");
    expect(collectVisiblePixelMismatches(rasterizeSvg(result.svg), image.rgba)).toEqual([]);
  });

  it("不连通区域生成多条 path", () => {
    const image = makeImage(6, 4, (x, y) => {
      if (0 <= x && x < 2 && 0 <= y && y < 2) {
        return [255, 0, 0, 255];
      }
      if (4 <= x && x < 6 && 2 <= y && y < 4) {
        return [255, 0, 0, 255];
      }
      return [0, 0, 0, 0];
    });
    const result = exportSvg(image, OUTLINE_OPTIONS);
    const parsed = parseSvg(result.svg);

    expect(measureOutlineRegions(image, 0).regionCount).toBe(2);
    expect(result.rectCount).toBe(2);
    expect(parsed.paths).toHaveLength(2);
    expect(collectVisiblePixelMismatches(rasterizeSvg(result.svg), image.rgba)).toEqual([]);
  });

  it("容差把相邻近似色连通成一个区域", () => {
    const image = makeImage(6, 2, (x) => [100 + x * 2, 50, 60, 255]);

    expect(measureOutlineRegions(image, 0).regionCount).toBe(6);
    expect(measureOutlineRegions(image, 1).regionCount).toBe(6);
    expect(measureOutlineRegions(image, 4).regionCount).toBe(1);

    const result = exportSvg(image, { ...OUTLINE_OPTIONS, tolerance: 4 });
    const parsed = parseSvg(result.svg);
    expect(result.rectCount).toBe(1);
    expect(parsed.paths).toHaveLength(1);
    expect(parsed.paths[0]!.d).toBe("M0 0h6v2h-6z");
  });

  it("随机小图的轮廓填充与源像素一致", () => {
    const image = makeImage(10, 8, (x, y) => {
      if ((x * 5 + y * 7) % 13 === 0) {
        return [0, 0, 0, 0];
      }
      return [
        (x * 41 + y * 7) % 256,
        (y * 53 + x * 3) % 256,
        (x * 11 + y * 19) % 256,
        255,
      ];
    });
    const result = exportSvg(image, OUTLINE_OPTIONS);

    expect(result.rectCount).toBeGreaterThan(0);
    expect(collectVisiblePixelMismatches(rasterizeSvg(result.svg), image.rgba)).toEqual([]);
  });

  it("半透明区域写 fill-opacity", () => {
    const image = makeImage(3, 1, () => [10, 20, 30, 128]);
    const result = exportSvg(image, OUTLINE_OPTIONS);
    const parsed = parseSvg(result.svg);

    expect(parsed.paths).toHaveLength(1);
    expect(parsed.paths[0]!.opacity).toBe("0.501961");
    expect(parsed.paths[0]!.fillRule).toBe("evenodd");
  });

  it("进度按已处理像素数推进", () => {
    const image = makeImage(6, 4, (x, y) => {
      if (0 <= x && x < 2 && 0 <= y && y < 2) {
        return [255, 0, 0, 255];
      }
      if (4 <= x && x < 6 && 2 <= y && y < 4) {
        return [255, 0, 0, 255];
      }
      return [0, 0, 0, 0];
    });
    const events: Array<[number, number]> = [];

    exportSvg(image, OUTLINE_OPTIONS, {
      onProgress: (done, total) => events.push([done, total]),
    });

    expect(events).toEqual([
      [4, 8],
      [8, 8],
    ]);
  });

  it("完全透明的图像报告 1/1 进度", () => {
    const image = makeImage(3, 2, () => [0, 0, 0, 0]);
    const events: Array<[number, number]> = [];

    const result = exportSvg(image, OUTLINE_OPTIONS, {
      onProgress: (done, total) => events.push([done, total]),
    });

    expect(result.rectCount).toBe(0);
    expect(events).toEqual([[1, 1]]);
  });

  it("shouldCancel 抛出 ExportCancelled", () => {
    const image = makeImage(4, 4, () => [1, 2, 3, 255]);
    expect(() =>
      exportSvg(image, OUTLINE_OPTIONS, { shouldCancel: () => true }),
    ).toThrow(ExportCancelled);
  });

  it("容差上限为 100，iterator 汇总像素数等于可见像素数", () => {
    const image = makeImage(6, 4, (x, y) => [x * 20, y * 30, 0, (x + y) % 2 ? 255 : 128]);

    expect(() => exportSvg(image, { ...OUTLINE_OPTIONS, tolerance: 101 })).toThrow(
      InvalidExportOptionsError,
    );

    let pixels = 0;
    for (const region of iterOutlineRegions(image, 0)) {
      pixels += region.pixelCount;
    }
    expect(pixels).toBe(image.opaqueCount);
    expect(measureOutlineRegions(image, 0).pathChars).toBeGreaterThan(0);
  });
});
