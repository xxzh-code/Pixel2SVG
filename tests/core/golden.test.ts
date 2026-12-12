import { describe, expect, it } from "vitest";

import {
  CompactColorLimitError,
  bitmapFromRgba,
  countVisibleColors,
  exportSvg,
} from "@pixel2svg/core";
import type { ExportOptions } from "@pixel2svg/core";

import {
  collectVisiblePixelMismatches,
  decodeBase64,
  loadGoldenManifest,
  parseSvg,
  rasterizeSvg,
  readGolden,
} from "./helpers";
import type { GoldenExportSpec } from "./helpers";

const MANIFEST = loadGoldenManifest();

function optionsFrom(spec: GoldenExportSpec): ExportOptions {
  return {
    mode: spec.mode,
    tolerance: spec.tolerance,
    alphaThreshold: spec.alphaThreshold,
    scale: spec.scale,
    ...(spec.crop ? { crop: spec.crop } : {}),
  };
}

describe("legacy golden fixtures", () => {
  it("fixtures 由 legacy Python 生成，测试本身不依赖 Python", () => {
    expect(MANIFEST.generatedBy).toContain("legacy/pixel2svg_core.py");
    expect(MANIFEST.cases.length).toBeGreaterThanOrEqual(10);
  });

  for (const goldenCase of MANIFEST.cases) {
    describe(goldenCase.name, () => {
      const image = bitmapFromRgba(
        goldenCase.width,
        goldenCase.height,
        decodeBase64(goldenCase.rgbaBase64),
        {
          sourceName: goldenCase.sourceName,
          format: goldenCase.format,
          frames: goldenCase.frames,
        },
      );

      it("alpha 统计与 legacy 一致", () => {
        expect(image.opaqueCount).toBe(goldenCase.opaqueCount);
        expect(image.translucentCount).toBe(goldenCase.translucentCount);
      });

      for (const check of goldenCase.colorChecks) {
        it(`countVisibleColors(limit=${check.limit}) 与 legacy 一致`, () => {
          expect(countVisibleColors(image, check.limit)).toBe(check.expected);
        });
      }

      for (const spec of goldenCase.exports) {
        it(`${spec.id} 与 legacy 输出逐字节一致`, () => {
          if (spec.expectError === "compact-color-limit") {
            expect(() => exportSvg(image, optionsFrom(spec))).toThrow(CompactColorLimitError);
            return;
          }

          const result = exportSvg(image, optionsFrom(spec));

          expect(result.mode).toBe(spec.mode);
          expect(result.rectCount).toBe(spec.rectCount);
          expect(result.colorPaths).toBe(spec.colorPaths);
          expect(result.width).toBe(spec.width);
          expect(result.height).toBe(spec.height);
          expect(result.displayWidth).toBe(spec.displayWidth);
          expect(result.displayHeight).toBe(spec.displayHeight);
          expect(result.region ?? null).toEqual(spec.region);

          const expectedSvg = readGolden(spec.svgFile!);
          expect(result.svg).toBe(expectedSvg);

          const parsed = parseSvg(result.svg);
          if (spec.mode === "strict" || spec.mode === "merged") {
            expect(parsed.rects).toHaveLength(spec.rectCount!);
            expect(parsed.paths).toHaveLength(0);
          } else if (spec.mode === "compact") {
            expect(parsed.paths).toHaveLength(spec.colorPaths!);
            expect(parsed.rects).toHaveLength(0);
          } else {
            expect(parsed.paths).toHaveLength(spec.rectCount!);
            expect(parsed.rects).toHaveLength(0);
          }

          // 容差 > 0 的 merged/outline 会有意改变像素，无法与源图逐像素相等；
          // 其正确性由上面的 legacy 逐字节 SVG 比较锁定。
          const reconstructable =
            spec.mode === "strict" || spec.mode === "compact" || spec.tolerance === 0;
          if (reconstructable) {
            const processed = spec.processedRgbaBase64
              ? decodeBase64(spec.processedRgbaBase64)
              : image.rgba;
            expect(collectVisiblePixelMismatches(rasterizeSvg(result.svg), processed)).toEqual(
              [],
            );
          }
        });
      }

      const compactSpec = goldenCase.exports.find(
        (spec) => spec.mode === "compact" && spec.expectError === undefined,
      );
      if (compactSpec) {
        it("compact colorPaths 等于 countVisibleColors", () => {
          const processedRgba = compactSpec.processedRgbaBase64
            ? decodeBase64(compactSpec.processedRgbaBase64)
            : image.rgba;
          const processedImage = bitmapFromRgba(
            compactSpec.width!,
            compactSpec.height!,
            processedRgba,
            {
              sourceName: goldenCase.sourceName,
              format: goldenCase.format,
              frames: goldenCase.frames,
            },
          );
          expect(countVisibleColors(processedImage)).toBe(compactSpec.colorPaths);
        });
      }
    });
  }
});
