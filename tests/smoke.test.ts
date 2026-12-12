import { describe, expect, it } from "vitest";

import { PIXEL_MODES, isPixelMode } from "@pixel2svg/core";
import { createBrowserPlatformAdapter } from "@pixel2svg/platform/browser";

describe("Pixel2SVG v2 scaffold", () => {
  it("exposes exactly the four planned pixel modes", () => {
    expect(PIXEL_MODES).toEqual(["strict", "compact", "merged", "outline"]);
    expect(PIXEL_MODES.every((mode) => isPixelMode(mode))).toBe(true);
    expect(isPixelMode("outline")).toBe(true);
    expect(isPixelMode("smooth")).toBe(false);
  });

  it("provides a browser platform adapter", async () => {
    const adapter = createBrowserPlatformAdapter();

    expect(adapter.kind).toBe("web");
    expect(adapter.canUseNativeTitlebar()).toBe(false);
    expect(typeof adapter.openImage).toBe("function");
    expect(typeof adapter.saveSvg).toBe("function");
    // Node 测试环境没有 localStorage；适配器应静默回退为空设置。
    await expect(adapter.loadSettings()).resolves.toEqual({});
  });
});
