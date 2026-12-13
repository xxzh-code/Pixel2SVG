import { describe, expect, it } from "vitest";

import {
  createFailedResponse,
  isExportRequestOptions,
  isPreviewRequestOptions,
  isWorkerRequest,
  isWorkerResponse,
  progressRatio,
} from "../../apps/web/src/worker/protocol";

const options = {
  mode: "merged" as const,
  tolerance: 8,
  alphaThreshold: 0,
  scale: 2,
};

const info = {
  width: 48,
  height: 36,
  format: "PNG",
  formatLabel: "PNG",
  mime: "image/png",
  frames: 1,
  opaqueCount: 1716,
  translucentCount: 0,
  sourceName: "demo.png",
  fileSize: 1234,
};

const stats = {
  rectCount: 1716,
  colorPaths: 0,
  width: 48,
  height: 36,
  displayWidth: 96,
  displayHeight: 72,
  byteLength: 4096,
};

const previewStats = {
  width: 48,
  height: 36,
  pixelCount: 1728,
  opaqueCount: 1716,
  translucentCount: 0,
  shapeCount: 900,
  byteSize: 66000,
};

describe("worker protocol requests", () => {
  it("accepts decode / export / preview / reset", () => {
    expect(
      isWorkerRequest({
        type: "decode",
        requestId: 1,
        bytes: new ArrayBuffer(8),
        file: { name: "demo.png", mime: "image/png", size: 1234 },
      }),
    ).toBe(true);
    expect(isWorkerRequest({ type: "export", requestId: 2, options })).toBe(true);
    expect(isWorkerRequest({ type: "measure", requestId: 3, options })).toBe(false);
    expect(
      isWorkerRequest({
        type: "preview",
        requestId: 4,
        options: {
          mode: "merged",
          tolerance: 8,
          alphaThreshold: 0,
          crop: { x: 1, y: 2, width: 30, height: 40 },
        },
      }),
    ).toBe(true);
    expect(isWorkerRequest({ type: "reset" })).toBe(true);
  });

  it("rejects malformed requests", () => {
    expect(isWorkerRequest(null)).toBe(false);
    expect(isWorkerRequest({ type: "unknown" })).toBe(false);
    expect(
      isWorkerRequest({
        type: "decode",
        requestId: 0,
        bytes: new ArrayBuffer(8),
        file: { name: "a.png", mime: "image/png", size: 0 },
      }),
    ).toBe(false);
    expect(
      isWorkerRequest({
        type: "decode",
        requestId: 1,
        bytes: new Uint8Array(8),
        file: { name: "a.png", mime: "image/png", size: 0 },
      }),
    ).toBe(false);
    expect(
      isWorkerRequest({
        type: "decode",
        requestId: 1,
        bytes: new ArrayBuffer(8),
        file: { name: "a.png", mime: "image/png", size: -1 },
      }),
    ).toBe(false);
    expect(
      isWorkerRequest({
        type: "export",
        requestId: 2,
        options: { ...options, tolerance: 101 },
      }),
    ).toBe(false);
    expect(
      isWorkerRequest({
        type: "export",
        requestId: 2,
        options: { ...options, scale: 0 },
      }),
    ).toBe(false);
    expect(
      isWorkerRequest({
        type: "export",
        requestId: 2,
        options: { ...options, mode: "smooth" },
      }),
    ).toBe(false);
  });

  it("validates option ranges independently", () => {
    expect(isExportRequestOptions(options)).toBe(true);
    expect(isExportRequestOptions({ ...options, alphaThreshold: 254 })).toBe(true);
    expect(isExportRequestOptions({ ...options, alphaThreshold: 255 })).toBe(false);
    expect(isExportRequestOptions({ ...options, scale: 100 })).toBe(true);
    expect(isExportRequestOptions({ ...options, scale: 100.5 })).toBe(false);
    expect(isExportRequestOptions({ ...options, tolerance: -1 })).toBe(false);
  });

  it("accepts a valid crop and rejects malformed crops", () => {
    expect(
      isExportRequestOptions({
        ...options,
        crop: { x: 10, y: 20, width: 30, height: 40 },
      }),
    ).toBe(true);
    expect(
      isExportRequestOptions({
        ...options,
        crop: { x: 0, y: 0, width: 1, height: 1 },
      }),
    ).toBe(true);
    expect(
      isExportRequestOptions({
        ...options,
        crop: { x: -1, y: 0, width: 10, height: 10 },
      }),
    ).toBe(false);
    expect(
      isExportRequestOptions({
        ...options,
        crop: { x: 0, y: 0, width: 0, height: 10 },
      }),
    ).toBe(false);
    expect(
      isExportRequestOptions({
        ...options,
        crop: { x: 0, y: 0, width: 10, height: 10.5 },
      }),
    ).toBe(false);
  });

  it("validates preview options without scale", () => {
    const previewOptions = {
      mode: "merged" as const,
      tolerance: 8,
      alphaThreshold: 0,
      crop: { x: 1, y: 2, width: 30, height: 40 },
    };
    expect(isPreviewRequestOptions(previewOptions)).toBe(true);
    expect(isPreviewRequestOptions({ ...previewOptions, mode: "smooth" })).toBe(false);
    expect(isPreviewRequestOptions({ ...previewOptions, tolerance: 101 })).toBe(false);
    expect(isPreviewRequestOptions({ ...previewOptions, alphaThreshold: 255 })).toBe(
      false,
    );
    expect(
      isPreviewRequestOptions({
        ...previewOptions,
        crop: { x: 0, y: 0, width: 0, height: 10 },
      }),
    ).toBe(false);
  });
});

describe("worker protocol responses", () => {
  it("accepts every response shape", () => {
    expect(
      isWorkerResponse({
        type: "decoded",
        requestId: 1,
        bitmap: {},
        info,
      }),
    ).toBe(true);
    expect(
      isWorkerResponse({ type: "export-progress", requestId: 2, done: 5, total: 10 }),
    ).toBe(true);
    expect(
      isWorkerResponse({
        type: "exported",
        requestId: 3,
        svgBytes: new ArrayBuffer(16),
        stats,
        elapsedMs: 12,
      }),
    ).toBe(true);
    expect(
      isWorkerResponse({ type: "measured", requestId: 4, result: null }),
    ).toBe(false);
    expect(
      isWorkerResponse({
        type: "previewed",
        requestId: 5,
        bitmap: {},
        width: 48,
        height: 36,
        stats: previewStats,
        elapsedMs: 12.3456,
        crop: { x: 1, y: 2, width: 30, height: 20 },
      }),
    ).toBe(true);
    expect(
      isWorkerResponse({
        type: "previewed",
        requestId: 6,
        fastPath: true,
        width: 48,
        height: 36,
        stats: previewStats,
        elapsedMs: 12,
      }),
    ).toBe(true);
    expect(
      isWorkerResponse({
        type: "previewed",
        requestId: 8,
        svgBytes: new ArrayBuffer(16),
        width: 48,
        height: 36,
        stats: previewStats,
        elapsedMs: 12,
        crop: { x: 1, y: 2, width: 30, height: 20 },
      }),
    ).toBe(true);
    expect(
      isWorkerResponse({
        type: "previewed",
        requestId: 7,
        bitmap: {},
        width: 2000,
        height: 2000,
        stats: {
          ...previewStats,
          width: 2000,
          height: 2000,
          pixelCount: 4_000_000,
          shapeCount: 1_000_000,
          byteSize: 50_000_000,
        },
        elapsedMs: 900,
      }),
    ).toBe(true);
    expect(
      isWorkerResponse({
        type: "failed",
        requestId: 5,
        message: "boom",
        errorName: "Error",
      }),
    ).toBe(true);
    expect(isWorkerResponse({ type: "cancelled", requestId: 6 })).toBe(true);
  });

  it("rejects malformed responses", () => {
    expect(isWorkerResponse(null)).toBe(false);
    expect(
      isWorkerResponse({ type: "export-progress", requestId: 1, done: "5", total: 10 }),
    ).toBe(false);
    expect(
      isWorkerResponse({
        type: "decoded",
        requestId: 1,
        bitmap: {},
        info: { ...info, width: 0 },
      }),
    ).toBe(false);
    expect(
      isWorkerResponse({
        type: "exported",
        requestId: 1,
        svgBytes: "not-bytes",
        stats,
      }),
    ).toBe(false);
    expect(
      isWorkerResponse({
        type: "previewed",
        requestId: 1,
        bitmap: {},
        width: 48,
        height: 36,
        elapsedMs: 1,
      }),
    ).toBe(false);
    expect(
      isWorkerResponse({
        type: "previewed",
        requestId: 2,
        bitmap: {},
        width: 48,
        height: 36,
        stats: { ...previewStats, byteSize: 0 },
        elapsedMs: 1,
      }),
    ).toBe(false);
    expect(
      isWorkerResponse({
        type: "previewed",
        requestId: 7,
        width: 48,
        height: 36,
        stats: previewStats,
        elapsedMs: 1,
      }),
    ).toBe(false);
    expect(
      isWorkerResponse({
        type: "previewed",
        requestId: 7,
        svgBytes: "not-bytes",
        width: 48,
        height: 36,
        stats: previewStats,
        elapsedMs: 1,
      }),
    ).toBe(false);
    expect(
      isWorkerResponse({
        type: "previewed",
        requestId: 8,
        fastPath: false,
        width: 48,
        height: 36,
        stats: previewStats,
        elapsedMs: 1,
      }),
    ).toBe(false);
    expect(
      isWorkerResponse({
        type: "previewed",
        requestId: 9,
        fastPath: "yes",
        width: 48,
        height: 36,
        stats: previewStats,
        elapsedMs: 1,
      }),
    ).toBe(false);
    expect(
      isWorkerResponse({
        type: "previewed",
        requestId: 10,
        bitmap: {},
        width: 0,
        height: 36,
        stats: previewStats,
        elapsedMs: 1,
      }),
    ).toBe(false);
    expect(isWorkerResponse({ type: "exported", requestId: 1 })).toBe(false);
  });

  it("computes clamped progress", () => {
    expect(progressRatio(5, 10)).toBe(0.5);
    expect(progressRatio(20, 10)).toBe(1);
    expect(progressRatio(-1, 10)).toBe(0);
    expect(progressRatio(1, 0)).toBe(0);
    expect(progressRatio(Number.NaN, 10)).toBe(0);
  });

  it("normalizes failures into a response", () => {
    const failure = createFailedResponse(9, new TypeError("bad input"));
    expect(failure).toEqual({
      type: "failed",
      requestId: 9,
      message: "bad input",
      errorName: "TypeError",
    });
    expect(createFailedResponse(10, "plain string").message).toBe("plain string");
    expect(createFailedResponse(11, { weird: true }).message).toBe("未知错误。");
  });
});
