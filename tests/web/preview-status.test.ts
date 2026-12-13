import { describe, expect, it } from "vitest";

import { previewStatusLabel } from "@pixel2svg/ui";

describe("preview status label", () => {
  it("marks settling and updating separately", () => {
    expect(previewStatusLabel("settling", null)).toBe("预览待更新…");
    expect(previewStatusLabel("updating", null)).toBe("正在更新预览…");
  });

  it("surfaces Worker errors and hides idle status", () => {
    expect(previewStatusLabel("idle", null)).toBeNull();
    expect(previewStatusLabel("error", "createImageBitmap failed")).toBe(
      "输出预览失败：createImageBitmap failed",
    );
    expect(previewStatusLabel("error", null)).toBe("输出预览失败：未知错误");
  });
});
