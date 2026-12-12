import { describe, expect, it } from "vitest";

import {
  baseNameWithoutExtension,
  ensureSvgExtension,
  sanitizeFileBaseName,
  suggestSvgFileName,
} from "@pixel2svg/platform/browser";

describe("SVG file names", () => {
  it("strips directories and the last extension", () => {
    expect(baseNameWithoutExtension("C:\\pics\\demo.png")).toBe("demo");
    expect(baseNameWithoutExtension("/home/user/demo.jpeg")).toBe("demo");
    expect(baseNameWithoutExtension("archive.tar.gz")).toBe("archive.tar");
    expect(baseNameWithoutExtension(".hidden")).toBe(".hidden");
    expect(baseNameWithoutExtension("photo.")).toBe("photo");
    expect(baseNameWithoutExtension("   ")).toBe("");
  });

  it("sanitizes platform-hostile characters", () => {
    const sanitized = sanitizeFileBaseName('bad<>:"|?*name.png');
    // eslint-disable-next-line no-control-regex
    expect(sanitized).not.toMatch(/[<>:"/\\|?*\u0000-\u001f]/);
    expect(sanitized.startsWith("bad")).toBe(true);
    expect(sanitized.endsWith("name")).toBe(true);
    expect(sanitizeFileBaseName("  trailing dots... ")).toBe("trailing dots");
  });

  it("falls back to pixel2svg for empty names and reserves", () => {
    expect(sanitizeFileBaseName("")).toBe("pixel2svg");
    expect(sanitizeFileBaseName("   ")).toBe("pixel2svg");
    expect(sanitizeFileBaseName("CON.png")).toBe("CON-image");
    expect(sanitizeFileBaseName("com1.bmp")).toBe("com1-image");
  });

  it("suggests the source stem plus .svg", () => {
    expect(suggestSvgFileName("C:\\pics\\demo.PNG")).toBe("demo.svg");
    expect(suggestSvgFileName("archive.tar.gz")).toBe("archive.tar.svg");
    expect(suggestSvgFileName("")).toBe("pixel2svg.svg");
    expect(suggestSvgFileName(null)).toBe("pixel2svg.svg");
  });

  it("ensures a .svg extension exactly once", () => {
    expect(ensureSvgExtension("demo")).toBe("demo.svg");
    expect(ensureSvgExtension("demo.SVG")).toBe("demo.SVG");
    expect(ensureSvgExtension("C:\\out\\demo.svg")).toBe("demo.svg");
    expect(ensureSvgExtension("")).toBe("pixel2svg.svg");
    expect(ensureSvgExtension('bad<>name')).toBe("bad__name.svg");
  });

  it("limits very long file names", () => {
    const longName = `${"a".repeat(300)}.png`;
    const suggested = suggestSvgFileName(longName);
    expect(suggested.length).toBe(124);
    expect(suggested.endsWith(".svg")).toBe(true);
  });
});
