import { describe, expect, it } from "vitest";

import {
  decodeImageBytes,
  ImageDecodeError,
  imageTooLargeMessage,
  readImageDimensions,
  WEB_MAX_MEGAPIXELS,
  WEB_MAX_PIXELS,
} from "@pixel2svg/platform/browser";

function pngBytes(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(24);
  const view = new DataView(bytes.buffer);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  view.setUint32(8, 13);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

function gifBytes(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(10);
  const view = new DataView(bytes.buffer);
  bytes.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 0);
  view.setUint16(6, width, true);
  view.setUint16(8, height, true);
  return bytes;
}

function bmpBytes(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(30);
  const view = new DataView(bytes.buffer);
  bytes.set([0x42, 0x4d], 0);
  view.setUint32(14, 40, true); // BITMAPINFOHEADER
  view.setInt32(18, width, true);
  view.setInt32(22, height, true);
  view.setUint16(28, 24, true);
  return bytes;
}

function bmpCoreBytes(
  width: number,
  height: number,
  bitsPerPixel: number,
): Uint8Array {
  const bytes = new Uint8Array(26);
  const view = new DataView(bytes.buffer);
  bytes.set([0x42, 0x4d], 0);
  view.setUint32(14, 12, true); // BITMAPCOREHEADER
  view.setUint16(18, width, true);
  view.setUint16(20, height, true);
  view.setUint16(22, 1, true); // planes
  view.setUint16(24, bitsPerPixel, true);
  return bytes;
}

function jpegBytes(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(20);
  const view = new DataView(bytes.buffer);
  bytes.set([0xff, 0xd8, 0xff, 0xc0], 0);
  view.setUint16(4, 17);
  bytes[6] = 8;
  view.setUint16(7, height);
  view.setUint16(9, width);
  return bytes;
}

function writeUint24LE(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >> 8) & 0xff;
  bytes[offset + 2] = (value >> 16) & 0xff;
}

function webpBytes(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(30);
  bytes.set([0x52, 0x49, 0x46, 0x46], 0);
  bytes.set([0x57, 0x45, 0x42, 0x50], 8);
  bytes.set([0x56, 0x50, 0x38, 0x58], 12);
  writeUint24LE(bytes, 24, width - 1);
  writeUint24LE(bytes, 27, height - 1);
  return bytes;
}

describe("pre-decode dimension probing", () => {
  it("reads dimensions from PNG / JPEG / GIF / BMP / WebP headers", () => {
    expect(readImageDimensions(pngBytes(48, 36))).toEqual({ width: 48, height: 36 });
    expect(readImageDimensions(jpegBytes(640, 480))).toEqual({ width: 640, height: 480 });
    expect(readImageDimensions(gifBytes(32, 24))).toEqual({ width: 32, height: 24 });
    expect(readImageDimensions(bmpBytes(100, 200))).toEqual({ width: 100, height: 200 });
    expect(readImageDimensions(webpBytes(300, 200))).toEqual({ width: 300, height: 200 });
  });

  it("parses 12-byte BITMAPCOREHEADER without misreading it as a huge image", () => {
    for (const bits of [16, 24, 32]) {
      expect(readImageDimensions(bmpCoreBytes(320, 200, bits))).toEqual({
        width: 320,
        height: 200,
      });
    }
  });

  it("rejects malformed BMP headers instead of guessing", () => {
    const bad = bmpCoreBytes(320, 200, 24);
    bad[14] = 0; // header size 0
    expect(readImageDimensions(bad)).toBeNull();
  });

  it("returns null for truncated or unsupported data", () => {
    expect(readImageDimensions(null)).toBeNull();
    expect(readImageDimensions(new Uint8Array([1, 2, 3, 4]))).toBeNull();
    expect(readImageDimensions(pngBytes(1, 1).slice(0, 12))).toBeNull();
  });

  it("rejects oversized images before allocating an ImageBitmap", async () => {
    const huge = pngBytes(10000, 3000); // 30 MP > 24 MP
    await expect(
      decodeImageBytes(huge, { name: "huge.png", mime: "image/png" }, {
        maxPixels: WEB_MAX_PIXELS,
      }),
    ).rejects.toBeInstanceOf(ImageDecodeError);
    await expect(
      decodeImageBytes(huge, { name: "huge.png", mime: "image/png" }, {
        maxPixels: WEB_MAX_PIXELS,
      }),
    ).rejects.toThrow(/24 MP/);
  });

  it("lets a within-limit image reach the browser decode step", async () => {
    // Node 没有 OffscreenCanvas：说明尺寸预检已通过，错误发生在能力检查。
    await expect(
      decodeImageBytes(pngBytes(1000, 1000), { name: "ok.png", mime: "image/png" }, {
        maxPixels: WEB_MAX_PIXELS,
      }),
    ).rejects.toThrow(/OffscreenCanvas/);
  });

  it("exposes the centralized limit and message", () => {
    expect(WEB_MAX_PIXELS).toBe(24_000_000);
    expect(WEB_MAX_MEGAPIXELS).toBe(24);
    expect(imageTooLargeMessage(10000, 3000)).toContain("24 MP");
    expect(imageTooLargeMessage(10000, 3000)).toContain("30.0 MP");
  });
});
