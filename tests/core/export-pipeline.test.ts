import { describe, expect, it } from "vitest";

import {
  ExportCancelled,
  SVG_EXPORT_MODES,
  bitmapFromRgba,
  cropBitmap,
  exportSvg,
  isSvgExportMode,
} from "@pixel2svg/core";
import type { ExportOptions, PixelMode } from "@pixel2svg/core";

import {
  collectVisiblePixelMismatches,
  makeImage,
  parseSvg,
  rasterizeSvg,
} from "./helpers";

function options(mode: PixelMode, overrides: Partial<ExportOptions> = {}): ExportOptions {
  return {
    mode,
    tolerance: 0,
    alphaThreshold: 0,
    scale: 1,
    ...overrides,
  };
}

describe("导出管线边界", () => {
  it("fractional crop 按 legacy box 语义截断", () => {
    const image = makeImage(6, 5, (x, y) => [x * 30, y * 40, (x + y) * 10, 255 - x * 10]);
    const result = exportSvg(
      image,
      options("strict", { crop: { x: 1.9, y: 1.2, width: 3.7, height: 2.6 } }),
    );
    const parsed = parseSvg(result.svg);

    expect(result.width).toBe(4);
    expect(result.height).toBe(2);
    expect(result.region).toEqual({ x: 1, y: 1, width: 4, height: 2 });
    expect(parsed.viewBox).toBe("0 0 4 2");

    const expectedCrop = cropBitmap(image, 1, 1, 4, 2);
    expect(collectVisiblePixelMismatches(rasterizeSvg(result.svg), expectedCrop.rgba)).toEqual(
      [],
    );
  });

  it("crop + alphaThreshold 组合先裁剪再隐藏低 alpha", () => {
    const alphas = [0, 50, 101, 200];
    const image = makeImage(4, 3, (x) => [x * 10, 0, 0, alphas[x]!]);
    const result = exportSvg(
      image,
      options("strict", {
        crop: { x: 1, y: 0, width: 3, height: 3 },
        alphaThreshold: 100,
      }),
    );
    const parsed = parseSvg(result.svg);

    expect(result.width).toBe(3);
    expect(result.height).toBe(3);
    expect(result.region).toEqual({ x: 1, y: 0, width: 3, height: 3 });
    expect(result.rectCount).toBe(6);
    expect(parsed.rects.map((rect) => [rect.x, rect.y])).toEqual([
      [1, 0],
      [2, 0],
      [1, 1],
      [2, 1],
      [1, 2],
      [2, 2],
    ]);
  });

  it("sourceName 规范化为 basename，format 统一大写", () => {
    const rgba = new Uint8Array([1, 2, 3, 255]);
    const image = bitmapFromRgba(1, 1, rgba, {
      sourceName: String.raw`C:\tmp\folder\basename demo.png`,
      format: "png",
    });

    expect(image.sourceName).toBe("basename demo.png");
    expect(image.format).toBe("PNG");

    const result = exportSvg(image, options("strict"));
    expect(result.svg).toContain("<title>basename demo.png · 像素矢量</title>");

    const forwardSlash = bitmapFromRgba(1, 1, rgba, {
      sourceName: "/tmp/folder/other.png",
      format: "jpeg",
    });
    expect(forwardSlash.sourceName).toBe("other.png");
    expect(forwardSlash.format).toBe("JPEG");

    const defaults = bitmapFromRgba(1, 1, rgba);
    expect(defaults.sourceName).toBe("clipboard.png");
    expect(defaults.format).toBe("CLIPBOARD");

    const directoryLike = bitmapFromRgba(1, 1, rgba, { sourceName: "dir/" });
    expect(directoryLike.sourceName).toBe("dir");
  });

  it("tolerance 对 strict / compact 输出没有影响", () => {
    const image = makeImage(4, 3, (x, y) => [x * 40, y * 50, 30, (x + y) % 2 ? 255 : 128]);

    expect(exportSvg(image, options("strict", { tolerance: 0 })).svg).toBe(
      exportSvg(image, options("strict", { tolerance: 100 })).svg,
    );
    expect(exportSvg(image, options("compact", { tolerance: 0 })).svg).toBe(
      exportSvg(image, options("compact", { tolerance: 100 })).svg,
    );
  });

  it("strict 进度每 8 行或最后一行推进，最后一次达到 height", () => {
    const image = makeImage(4, 10, () => [1, 2, 3, 255]);
    const events: Array<[number, number]> = [];

    exportSvg(image, options("strict"), {
      onProgress: (done, total) => events.push([done, total]),
    });

    expect(events).toEqual([
      [1, 10],
      [9, 10],
      [10, 10],
    ]);
  });

  it("compact 进度总量为 height + opaqueCount", () => {
    const alphas = [0, 40, 128, 255];
    const image = makeImage(3, 2, (x, y) => {
      if (x === 2 && y === 1) {
        return [0, 255, 0, alphas[(x + y) % 4]!];
      }
      return [255, 0, 0, 255];
    });
    const events: Array<[number, number]> = [];

    exportSvg(image, options("compact"), {
      onProgress: (done, total) => events.push([done, total]),
    });

    expect(events.at(-1)).toEqual([image.height + image.opaqueCount, image.height + image.opaqueCount]);
    expect(events.every(([, total]) => total === image.height + image.opaqueCount)).toBe(true);
  });

  it("所有模式在 shouldCancel 为 true 时抛 ExportCancelled", () => {
    const image = makeImage(4, 4, () => [1, 2, 3, 255]);

    for (const mode of SVG_EXPORT_MODES) {
      expect(() => exportSvg(image, options(mode), { shouldCancel: () => true })).toThrow(
        ExportCancelled,
      );
    }
  });

  it("四种模式均视为已实现", () => {
    expect(SVG_EXPORT_MODES).toEqual(["strict", "compact", "merged", "outline"]);
    for (const mode of SVG_EXPORT_MODES) {
      expect(isSvgExportMode(mode)).toBe(true);
    }
    expect(isSvgExportMode("smooth" as PixelMode)).toBe(false);
  });
});
