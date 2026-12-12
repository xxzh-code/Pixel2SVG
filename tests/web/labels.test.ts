import { describe, expect, it } from "vitest";

import { exportButtonLabel } from "@pixel2svg/ui";

describe("export button label", () => {
  it("promises file picking only when File System Access exists", () => {
    expect(exportButtonLabel(true, true)).toBe("选择位置并导出 SVG");
    expect(exportButtonLabel(true, false)).toBe("下载 SVG");
  });

  it("explains the disabled state without a source", () => {
    expect(exportButtonLabel(false, true)).toBe("打开图片后可导出");
    expect(exportButtonLabel(false, false)).toBe("打开图片后可导出");
  });
});
