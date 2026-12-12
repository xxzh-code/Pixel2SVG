import { describe, expect, it } from "vitest";

import {
  buildUnsupportedFormatMessage,
  detectImageFormat,
  extensionOfFileName,
  IMAGE_FILE_ACCEPT,
  isSupportedImageFormat,
  sniffImageFormat,
  SUPPORTED_FORMATS_LABEL,
  SUPPORTED_IMAGE_FORMATS,
  toSupportedImageFormat,
} from "@pixel2svg/platform/browser";

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const GIF_BYTES = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0]);
const BMP_BYTES = new Uint8Array([0x42, 0x4d, 0x36, 0x00, 0x00, 0x00]);
const WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);
const TIFF_BYTES = new Uint8Array([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00]);
const ICO_BYTES = new Uint8Array([0x00, 0x00, 0x01, 0x00, 0x01, 0x00]);

describe("image format detection", () => {
  it("supports exactly the Web MVP formats", () => {
    expect(SUPPORTED_IMAGE_FORMATS.map((format) => format.id)).toEqual([
      "PNG",
      "JPEG",
      "WEBP",
      "GIF",
      "BMP",
    ]);
    expect(SUPPORTED_FORMATS_LABEL).toBe("PNG / JPEG / WebP / GIF / BMP");
    expect(IMAGE_FILE_ACCEPT).toContain("image/webp");
    expect(IMAGE_FILE_ACCEPT).toContain(".bmp");
  });

  it("prefers file signatures over misleading names and MIME values", () => {
    expect(detectImageFormat({ bytes: PNG_BYTES, name: "actually.jpg", mime: "image/jpeg" })?.id).toBe(
      "PNG",
    );
    expect(detectImageFormat({ bytes: JPEG_BYTES, name: "x.png" })?.id).toBe("JPEG");
    expect(detectImageFormat({ bytes: GIF_BYTES, name: "x.png" })?.id).toBe("GIF");
    expect(detectImageFormat({ bytes: BMP_BYTES, name: "x.png" })?.id).toBe("BMP");
    expect(detectImageFormat({ bytes: WEBP_BYTES, name: "x.png" })?.id).toBe("WEBP");
  });

  it("falls back to extension and then MIME", () => {
    expect(detectImageFormat({ name: "photo.JPG" })?.id).toBe("JPEG");
    expect(detectImageFormat({ name: "scan.dib" })?.id).toBe("BMP");
    expect(detectImageFormat({ name: "clipboard", mime: "image/webp" })?.id).toBe("WEBP");
    expect(detectImageFormat({ name: "clipboard", mime: "IMAGE/PNG" })?.id).toBe("PNG");
    expect(detectImageFormat({ name: "clipboard", mime: "image/jpg" })?.id).toBe("JPEG");
  });

  it("identifies known but unsupported formats for a precise message", () => {
    const tiff = detectImageFormat({ bytes: TIFF_BYTES, name: "scan.tif" });
    expect(tiff?.id).toBe("TIFF");
    expect(tiff && isSupportedImageFormat(tiff)).toBe(false);

    const ico = detectImageFormat({ bytes: ICO_BYTES, name: "favicon.ico" });
    expect(ico?.id).toBe("ICO");

    const message = buildUnsupportedFormatMessage(
      tiff && !isSupportedImageFormat(tiff) ? tiff : null,
      "scan.tif",
    );
    expect(message).toContain("scan.tif");
    expect(message).toContain("TIFF");
    expect(message).toContain("PNG");
    expect(message).toContain("BMP");
  });

  it("returns null for unknown data and gives a generic message", () => {
    expect(detectImageFormat({ bytes: new Uint8Array([1, 2, 3, 4]), name: "x.bin" })).toBeNull();
    expect(sniffImageFormat(new Uint8Array([0x89]))).toBeNull();
    expect(detectImageFormat({ name: "photo.png" })?.id).toBe("PNG");
    expect(buildUnsupportedFormatMessage(null, "x.bin")).toContain("无法识别");
  });

  it("normalizes supported formats", () => {
    const png = detectImageFormat({ name: "a.png" });
    const tiff = detectImageFormat({ name: "a.tiff" });

    expect(png && isSupportedImageFormat(png)).toBe(true);
    expect(tiff && isSupportedImageFormat(tiff)).toBe(false);
    expect(toSupportedImageFormat(png)?.mime).toBe("image/png");
    expect(toSupportedImageFormat(tiff)).toBeNull();
  });

  it("extracts lower-case extensions safely", () => {
    expect(extensionOfFileName("C:\\pics\\demo.PNG")).toBe("png");
    expect(extensionOfFileName("archive.tar.gz")).toBe("gz");
    expect(extensionOfFileName(".hidden")).toBe("");
    expect(extensionOfFileName("no-extension")).toBe("");
    expect(extensionOfFileName("trailing.")).toBe("");
  });
});
