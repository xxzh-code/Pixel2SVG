import { describe, expect, it } from "vitest";

import { firstImageFile } from "@pixel2svg/platform/browser";

describe("file list handling", () => {
  it("works when the FileList global does not exist (Worker / Node)", () => {
    expect(typeof FileList).toBe("undefined");
    const image = new File([new Uint8Array([1])], "demo.png", { type: "image/png" });
    expect(firstImageFile([image])).toBe(image);
  });

  it("picks the first supported image and skips other files", () => {
    const text = new File([new Uint8Array([1])], "notes.txt", { type: "text/plain" });
    const png = new File([new Uint8Array([2])], "photo.PNG", { type: "" });
    const jpeg = new File([new Uint8Array([3])], "photo.jpg", { type: "image/jpeg" });

    expect(firstImageFile([text, png, jpeg])).toBe(png);
    expect(firstImageFile([text])).toBeNull();
    expect(firstImageFile(null)).toBeNull();
  });
});
