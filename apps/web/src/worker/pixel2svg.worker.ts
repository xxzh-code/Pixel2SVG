import {
  applyAlphaThreshold,
  countAlpha,
  countMergedRectangles,
  countVisibleColors,
  exportSvg,
  MAX_COMPACT_COLORS,
  measureOutlineRegions,
} from "@pixel2svg/core";
import type { BitmapImage, ExportOptions } from "@pixel2svg/core";
import { decodeImageBytes, WEB_MAX_PIXELS } from "@pixel2svg/platform/browser";
import type { DecodedImage } from "@pixel2svg/platform/browser";
import { estimateSvgBytes } from "@pixel2svg/ui/runtime/estimate";
import {
  createFailedResponse,
  isWorkerRequest,
  type DecodedImageInfo,
  type ExportRequestOptions,
  type ExportStats,
  type MeasureResult,
  type WorkerDecodeRequest,
  type WorkerExportRequest,
  type WorkerMeasureRequest,
  type WorkerResponse,
} from "./protocol";

/** 与 v1.5 一致：超过 250 万像素时 merged/outline 不在界面预统计，导出时再算。 */
const MEASURE_PIXEL_LIMIT = 2_500_000;

/** 进度回包的最小间隔，避免大量 postMessage 拖慢导出。 */
const PROGRESS_INTERVAL_MS = 60;

interface WorkerScopeLike {
  addEventListener(
    type: "message",
    listener: (event: MessageEvent<unknown>) => void,
  ): void;
  postMessage(message: unknown, transfer?: Transferable[]): void;
}

const scope = self as unknown as WorkerScopeLike;

/** 当前解码后的完整位图；RGBA 只留在这个 Worker 里。 */
let sourceBitmap: BitmapImage | null = null;
let sourceInfo: DecodedImageInfo | null = null;
/** alpha 阈值处理后的缓存，避免同一阈值反复复制 4 MP 数据。 */
let thresholdCache: { threshold: number; image: BitmapImage } | null = null;

function post(response: WorkerResponse, transfer?: Transferable[]): void {
  if (transfer && transfer.length > 0) {
    scope.postMessage(response, transfer);
    return;
  }
  scope.postMessage(response);
}

function clearSource(): void {
  sourceBitmap = null;
  sourceInfo = null;
  thresholdCache = null;
}

function effectiveImage(image: BitmapImage, alphaThreshold: number): BitmapImage {
  if (alphaThreshold <= 0) {
    return image;
  }
  if (thresholdCache && thresholdCache.threshold === alphaThreshold) {
    return thresholdCache.image;
  }
  const filtered = applyAlphaThreshold(image, alphaThreshold);
  thresholdCache = { threshold: alphaThreshold, image: filtered };
  return filtered;
}

function buildExportStats(
  result: {
    rectCount: number;
    colorPaths: number;
    width: number;
    height: number;
    displayWidth: number;
    displayHeight: number;
  },
  byteLength: number,
): ExportStats {
  return {
    rectCount: result.rectCount,
    colorPaths: result.colorPaths,
    width: result.width,
    height: result.height,
    displayWidth: result.displayWidth,
    displayHeight: result.displayHeight,
    byteLength,
  };
}

async function handleDecode(request: WorkerDecodeRequest): Promise<void> {
  const previousBitmap = sourceBitmap;
  const previousInfo = sourceInfo;
  const previousThresholdCache = thresholdCache;
  let decoded: DecodedImage | null = null;
  let bitmapTransferred = false;
  try {
    const bytes = new Uint8Array(request.bytes);
    decoded = await decodeImageBytes(
      bytes,
      { name: request.file.name, mime: request.file.mime },
      { maxPixels: WEB_MAX_PIXELS },
    );

    // 不调用 bitmapFromRgba：它会再复制一份整张 RGBA。这里直接接管解码结果，
    // 只做一次 alpha 统计（O(n) 扫描），避免 24 MP 图片多出 ~96 MB 副本。
    const { opaqueCount, translucentCount } = countAlpha(decoded.rgba);
    const image: BitmapImage = {
      width: decoded.width,
      height: decoded.height,
      rgba: decoded.rgba,
      sourceName: request.file.name || "clipboard.png",
      format: decoded.format.id,
      frames: 1,
      opaqueCount,
      translucentCount,
    };
    sourceBitmap = image;
    thresholdCache = null;
    sourceInfo = {
      width: image.width,
      height: image.height,
      format: image.format,
      formatLabel: decoded.format.label,
      mime: decoded.format.mime,
      frames: image.frames,
      opaqueCount: image.opaqueCount,
      translucentCount: image.translucentCount,
      sourceName: image.sourceName,
      fileSize: request.file.size,
    };

    post(
      {
        type: "decoded",
        requestId: request.requestId,
        bitmap: decoded.bitmap,
        info: sourceInfo,
      },
      [decoded.bitmap],
    );
    bitmapTransferred = true;
  } catch (error) {
    // 解码/计数/发送失败时，位图尚未转交主线程，必须显式释放。
    if (decoded && !bitmapTransferred) {
      decoded.bitmap.close();
    }
    // 失败时恢复上一张成功解码的位图（包括 postMessage 失败的情况）。
    sourceBitmap = previousBitmap;
    sourceInfo = previousInfo;
    thresholdCache = previousThresholdCache;
    post(createFailedResponse(request.requestId, error));
  }
}

function handleExport(request: WorkerExportRequest): void {
  const start = performance.now();
  try {
    if (!sourceBitmap || !sourceInfo) {
      throw new Error("尚未载入图片，无法导出。");
    }
    const options: ExportOptions = { ...request.options };
    let lastProgressAt = 0;

    const result = exportSvg(sourceBitmap, options, {
      onProgress(done, total) {
        const now = performance.now();
        if (now - lastProgressAt < PROGRESS_INTERVAL_MS && done < total) {
          return;
        }
        lastProgressAt = now;
        post({
          type: "export-progress",
          requestId: request.requestId,
          done,
          total,
        });
      },
    });

    const svgBytes = new TextEncoder().encode(result.svg).buffer;
    const stats = buildExportStats(result, svgBytes.byteLength);
    post(
      {
        type: "exported",
        requestId: request.requestId,
        svgBytes,
        stats,
        elapsedMs: performance.now() - start,
      },
      [svgBytes],
    );
  } catch (error) {
    post(createFailedResponse(request.requestId, error));
  }
}

function measureShape(
  image: BitmapImage,
  options: ExportRequestOptions,
): MeasureResult {
  const pixelCount = image.width * image.height;
  const result: MeasureResult = {
    pixelCount,
    opaqueCount: image.opaqueCount,
    translucentCount: image.translucentCount,
    alphaThreshold: options.alphaThreshold,
    shapeCount: null,
    colorCount: null,
    pathChars: 0,
    estimatedBytes: null,
    exceedsMeasureLimit: false,
  };

  if (
    (options.mode === "merged" || options.mode === "outline") &&
    pixelCount > MEASURE_PIXEL_LIMIT
  ) {
    result.exceedsMeasureLimit = true;
    return result;
  }

  if (options.mode === "compact") {
    const colorCount = countVisibleColors(image, MAX_COMPACT_COLORS + 1);
    result.colorCount =
      colorCount !== null && colorCount <= MAX_COMPACT_COLORS ? colorCount : null;
    result.shapeCount = image.opaqueCount;
    if (result.colorCount !== null) {
      result.estimatedBytes = estimateSvgBytes({
        mode: "compact",
        opaqueCount: image.opaqueCount,
        translucentCount: image.translucentCount,
        colorCount: result.colorCount,
      });
    }
    return result;
  }

  if (options.mode === "merged") {
    const count = countMergedRectangles(image, options.tolerance);
    result.shapeCount = count;
    result.estimatedBytes = estimateSvgBytes({
      mode: "merged",
      opaqueCount: image.opaqueCount,
      translucentCount: image.translucentCount,
      shapeCount: count,
    });
    return result;
  }

  if (options.mode === "outline") {
    const measured = measureOutlineRegions(image, options.tolerance);
    result.shapeCount = measured.regionCount;
    result.pathChars = measured.pathChars;
    result.estimatedBytes = estimateSvgBytes({
      mode: "outline",
      opaqueCount: image.opaqueCount,
      translucentCount: image.translucentCount,
      shapeCount: measured.regionCount,
      pathChars: measured.pathChars,
    });
    return result;
  }

  result.shapeCount = image.opaqueCount;
  result.estimatedBytes = estimateSvgBytes({
    mode: "strict",
    opaqueCount: image.opaqueCount,
    translucentCount: image.translucentCount,
  });
  return result;
}

function handleMeasure(request: WorkerMeasureRequest): void {
  try {
    if (!sourceBitmap) {
      throw new Error("尚未载入图片，无法统计。");
    }
    if (!sourceInfo) {
      throw new Error("图片信息缺失，无法统计。");
    }
    const image = effectiveImage(sourceBitmap, request.options.alphaThreshold);
    post({
      type: "measured",
      requestId: request.requestId,
      result: measureShape(image, request.options),
    });
  } catch (error) {
    post(createFailedResponse(request.requestId, error));
  }
}

scope.addEventListener("message", (event) => {
  const request: unknown = event.data;
  if (!isWorkerRequest(request)) {
    return;
  }

  switch (request.type) {
    case "decode":
      void handleDecode(request);
      break;
    case "export":
      handleExport(request);
      break;
    case "measure":
      handleMeasure(request);
      break;
    case "reset":
      clearSource();
      break;
    default:
      break;
  }
});
