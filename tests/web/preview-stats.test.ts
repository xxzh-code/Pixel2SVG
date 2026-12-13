import { describe, expect, it } from "vitest";

import {
  applyAlphaThreshold,
  cropBitmap,
  exportSvg,
} from "@pixel2svg/core";

import { makeImage } from "../core/helpers";

describe("preview stats are generated from the same effective image", () => {
  it("matches the direct export SVG after crop + alpha threshold", () => {
    const source = makeImage(
      3,
      2,
      (x, y) => [x * 40, y * 80, 20, [0, 128, 255][x]!],
      { sourceName: "stats.png" },
    );
    const crop = { x: 1, y: 0, width: 2, height: 2 };
    const options = {
      mode: "strict" as const,
      tolerance: 0,
      alphaThreshold: 100,
      scale: 1,
      crop,
    };

    const effective = applyAlphaThreshold(
      cropBitmap(source, crop.x, crop.y, crop.width, crop.height),
      100,
    );
    const preview = exportSvg(effective, {
      mode: options.mode,
      tolerance: options.tolerance,
      alphaThreshold: 0,
      scale: 1,
    });
    const direct = exportSvg(source, options);

    expect(preview.svg).toBe(direct.svg);
    expect(new TextEncoder().encode(preview.svg).byteLength).toBe(
      new TextEncoder().encode(direct.svg).byteLength,
    );
    expect(preview.width).toBe(crop.width);
    expect(preview.height).toBe(crop.height);
    expect(preview.rectCount).toBe(effective.opaqueCount);
  });
});
