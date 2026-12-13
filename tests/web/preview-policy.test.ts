import { describe, expect, it } from "vitest";

import { canUseFastPreview } from "@pixel2svg/ui";

describe("fast preview policy", () => {
  it("uses the source bitmap for strict/compact without crop and Alpha", () => {
    expect(canUseFastPreview("strict", null, 0)).toBe(true);
    expect(canUseFastPreview("compact", null, 0)).toBe(true);
  });

  it("requires a full preview for other modes or any geometry change", () => {
    expect(canUseFastPreview("merged", null, 0)).toBe(false);
    expect(canUseFastPreview("outline", null, 0)).toBe(false);
    expect(
      canUseFastPreview("strict", { x: 0, y: 0, width: 4, height: 4 }, 0),
    ).toBe(false);
    expect(canUseFastPreview("strict", null, 1)).toBe(false);
  });
});
