import { describe, expect, it } from "vitest";

import {
  buildExportOptions,
  buildPreviewOptions,
  DEFAULT_OUTPUT_SETTINGS,
  formatAlphaPercent,
  formatBytes,
  formatDimensions,
  formatElapsed,
  formatInteger,
  measureRequestKey,
  modeUsesTolerance,
  normalizeOutputSettings,
  toSettingsRecord,
} from "@pixel2svg/ui";

describe("output settings", () => {
  it("defaults to strict / zero tolerance / scale 1 / grid on", () => {
    expect(normalizeOutputSettings(undefined)).toEqual(DEFAULT_OUTPUT_SETTINGS);
    expect(normalizeOutputSettings(null)).toEqual(DEFAULT_OUTPUT_SETTINGS);
    expect(normalizeOutputSettings("nonsense")).toEqual(DEFAULT_OUTPUT_SETTINGS);
  });

  it("accepts legacy and current keys, clamps ranges", () => {
    expect(
      normalizeOutputSettings({
        mode: "outline",
        tolerance: "42",
        alpha_threshold: "300",
        scale: "0",
        grid: false,
      }),
    ).toEqual({
      mode: "outline",
      tolerance: 42,
      alphaThreshold: 254,
      scale: 1,
      grid: false,
    });

    expect(
      normalizeOutputSettings({
        tolerance: -5,
        alphaThreshold: 999,
        scale: 999,
        grid: "yes",
      }),
    ).toEqual({
      mode: "strict",
      tolerance: 0,
      alphaThreshold: 254,
      scale: 100,
      grid: true,
    });
  });

  it("rejects unknown modes and truncates fractional values", () => {
    const settings = normalizeOutputSettings({
      mode: "smooth",
      tolerance: 12.9,
      alphaThreshold: 9.9,
      scale: 3.8,
    });

    expect(settings.mode).toBe("strict");
    expect(settings.tolerance).toBe(12);
    expect(settings.alphaThreshold).toBe(9);
    expect(settings.scale).toBe(3);
  });

  it("only sends tolerance for merged and outline", () => {
    const strict = buildExportOptions({
      mode: "strict",
      tolerance: 55,
      alphaThreshold: 10,
      scale: 2,
      grid: true,
    });
    expect(strict).toEqual({
      mode: "strict",
      tolerance: 0,
      alphaThreshold: 10,
      scale: 2,
    });

    const merged = buildExportOptions({
      mode: "merged",
      tolerance: 55,
      alphaThreshold: 10,
      scale: 2,
      grid: true,
    });
    expect(merged.tolerance).toBe(55);
    expect(modeUsesTolerance("outline")).toBe(true);
    expect(modeUsesTolerance("compact")).toBe(false);
  });

  it("serializes a stable record", () => {
    expect(
      toSettingsRecord({
        mode: "merged",
        tolerance: 8,
        alphaThreshold: 3,
        scale: 4,
        grid: false,
      }),
    ).toEqual({
      mode: "merged",
      tolerance: 8,
      alphaThreshold: 3,
      scale: 4,
      grid: false,
    });
  });

  it("keys stats only by fields that affect measurement", () => {
    const base = {
      mode: "merged" as const,
      tolerance: 8,
      alphaThreshold: 3,
      scale: 1,
      grid: true,
    };
    expect(measureRequestKey(base)).toBe("merged|8|3|full");
    expect(measureRequestKey({ ...base, scale: 4, grid: false })).toBe(
      "merged|8|3|full",
    );
    expect(measureRequestKey({ ...base, mode: "strict" })).toBe("strict|0|3|full");
    expect(
      measureRequestKey(base, { x: 10, y: 20, width: 30, height: 40 }),
    ).toBe("merged|8|3|10,20,30,40");
  });

  it("passes crop through to export options", () => {
    const settings = {
      mode: "strict" as const,
      tolerance: 0,
      alphaThreshold: 0,
      scale: 1,
      grid: true,
    };
    expect(
      buildExportOptions(settings, { x: 1, y: 2, width: 3, height: 4 }),
    ).toMatchObject({
      mode: "strict",
      crop: { x: 1, y: 2, width: 3, height: 4 },
    });
    expect(buildExportOptions(settings)).not.toHaveProperty("crop");
  });

  it("builds preview options with exactly the export geometry (scale omitted)", () => {
    const settings = {
      mode: "outline" as const,
      tolerance: 24,
      alphaThreshold: 40,
      scale: 7,
      grid: false,
    };
    const crop = { x: 2, y: 3, width: 10, height: 11 };
    const exportOptions = buildExportOptions(settings, crop);
    const previewOptions = buildPreviewOptions(settings, crop);

    expect(previewOptions).toEqual({
      mode: exportOptions.mode,
      tolerance: exportOptions.tolerance,
      alphaThreshold: exportOptions.alphaThreshold,
      crop,
    });
    expect(previewOptions).not.toHaveProperty("scale");

    const strict = buildPreviewOptions({
      mode: "strict",
      tolerance: 90,
      alphaThreshold: 10,
      scale: 5,
      grid: true,
    });
    expect(strict.tolerance).toBe(0);
    expect(strict).not.toHaveProperty("crop");
  });
});

describe("display formatting", () => {
  it("formats integers and sizes like v1.5", () => {
    expect(formatInteger(1716)).toBe("1,716");
    expect(formatInteger(0)).toBe("0");
    expect(formatInteger(null)).toBe("—");
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1023)).toBe("1023 B");
    expect(formatBytes(1024)).toBe("1.0 KB");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(1024 * 1024)).toBe("1.0 MB");
    expect(formatBytes(-1)).toBe("—");
  });

  it("formats transparency ratios and dimensions", () => {
    expect(formatAlphaPercent(100, 100)).toBe("0%");
    expect(formatAlphaPercent(99, 100)).toBe("1.0%");
    expect(formatAlphaPercent(90, 100)).toBe("10%");
    expect(formatAlphaPercent(0, 100)).toBe("100%");
    expect(formatAlphaPercent(0, 0)).toBe("—");
    expect(formatDimensions(48, 36)).toBe("48 × 36");
    expect(formatElapsed(400)).toBe("0.40 s");
    expect(formatElapsed(1500)).toBe("1.5 s");
    expect(formatElapsed(null)).toBe("—");
  });
});
