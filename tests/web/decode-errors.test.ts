import { describe, expect, it } from "vitest";

import {
  decodeImageBytes,
  ImageDecodeError,
  UnsupportedImageFormatError,
} from "@pixel2svg/platform/browser";

const meta = { name: "demo.png", mime: "image/png" };
const options = { maxPixels: 180_000_000 };

describe("browser decode error mapping", () => {
  it("reports unsupported formats before touching Canvas APIs", async () => {
    const tiffBytes = new Uint8Array([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00]);
    await expect(
      decodeImageBytes(tiffBytes, { name: "scan.tif", mime: "image/tiff" }, options),
    ).rejects.toBeInstanceOf(UnsupportedImageFormatError);
    await expect(
      decodeImageBytes(tiffBytes, { name: "scan.tif", mime: "image/tiff" }, options),
    ).rejects.toThrow(/TIFF/);
  });

  it("rejects unknown bytes with a precise message", async () => {
    await expect(
      decodeImageBytes(
        new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]),
        { name: "unknown.bin", mime: "" },
        options,
      ),
    ).rejects.toThrow(/无法识别/);
  });

  it("reports a missing OffscreenCanvas in non-browser runtimes", async () => {
    const pngBytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
    ]);
    await expect(decodeImageBytes(pngBytes, meta, options)).rejects.toBeInstanceOf(
      ImageDecodeError,
    );
    await expect(decodeImageBytes(pngBytes, meta, options)).rejects.toThrow(
      /OffscreenCanvas/,
    );
  });
});
