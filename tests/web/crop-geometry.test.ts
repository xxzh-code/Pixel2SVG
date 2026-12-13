import { describe, expect, it } from "vitest";

import {
  cropKey,
  cropSizeLabel,
  effectiveImageSize,
  imageRectToScreen,
  normalizeCropRegion,
  previewOutputRect,
  screenPointToImagePoint,
} from "@pixel2svg/ui";

const view = { scale: 2, offsetX: 100, offsetY: 50 };

describe("crop geometry", () => {
  it("maps screen points to image coordinates after zoom and pan", () => {
    expect(screenPointToImagePoint(100, 50, view)).toEqual({ x: 0, y: 0 });
    expect(screenPointToImagePoint(120, 70, view)).toEqual({ x: 10, y: 10 });
    expect(
      screenPointToImagePoint(110, 55, { scale: 1, offsetX: 10, offsetY: 5 }),
    ).toEqual({ x: 100, y: 50 });
    expect(screenPointToImagePoint(10, 10, { scale: 0, offsetX: 0, offsetY: 0 }).x).toBeNaN();
  });

  it("maps image rectangles back to screen rectangles", () => {
    expect(
      imageRectToScreen({ x: 10, y: 5, width: 20, height: 15 }, view),
    ).toEqual({ left: 120, top: 60, width: 40, height: 30 });
  });

  it("normalizes drags in any direction and clamps to the image", () => {
    expect(normalizeCropRegion(10.4, 20.6, 30.7, 40.2, 100, 100)).toEqual({
      x: 10,
      y: 21,
      width: 21,
      height: 19,
    });
    expect(normalizeCropRegion(80, 90, 20, 30, 100, 100)).toEqual({
      x: 20,
      y: 30,
      width: 60,
      height: 60,
    });
    expect(normalizeCropRegion(-20, -10, 200, 300, 100, 100)).toEqual({
      x: 0,
      y: 0,
      width: 100,
      height: 100,
    });
  });

  it("treats a click or invalid drag as no selection", () => {
    expect(normalizeCropRegion(10, 10, 10.4, 10.4, 100, 100)).toBeNull();
    expect(normalizeCropRegion(Number.NaN, 0, 10, 10, 100, 100)).toBeNull();
    expect(normalizeCropRegion(0, 0, 10, 10, 0, 100)).toBeNull();
  });

  it("builds stable keys and labels", () => {
    expect(cropKey(null)).toBe("full");
    expect(cropKey({ x: 1, y: 2, width: 3, height: 4 })).toBe("1,2,3,4");
    expect(cropSizeLabel({ x: 0, y: 0, width: 48, height: 36 })).toBe("48 × 36 px");
  });

  it("uses the cropped size for SVG display dimensions", () => {
    expect(effectiveImageSize(100, 50, null)).toEqual({ width: 100, height: 50 });
    expect(
      effectiveImageSize(100, 50, { x: 10, y: 10, width: 30, height: 20 }),
    ).toEqual({ width: 30, height: 20 });
  });

  it("places the output preview full-image or at the crop origin", () => {
    expect(previewOutputRect(null, 100, 50)).toEqual({
      x: 0,
      y: 0,
      width: 100,
      height: 50,
    });
    expect(
      previewOutputRect({ x: 12, y: 8, width: 30, height: 20 }, 100, 50),
    ).toEqual({ x: 12, y: 8, width: 30, height: 20 });
  });
});
