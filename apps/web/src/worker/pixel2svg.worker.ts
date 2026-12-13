import {
  applyAlphaThreshold,
  countAlpha,
  cropBitmap,
  exportSvg,
} from "@pixel2svg/core";
import type { BitmapImage, ExportOptions } from "@pixel2svg/core";
import { decodeImageBytes, WEB_MAX_PIXELS } from "@pixel2svg/platform/browser";
import type { DecodedImage } from "@pixel2svg/platform/browser";
import { cropKey } from "@pixel2svg/ui/runtime/crop";
import { canUseFastPreview } from "@pixel2svg/ui/runtime/preview-policy";
import { outputShapeCount } from "@pixel2svg/ui/runtime/stats";
import {
  createFailedResponse,
  isWorkerRequest,
  type DecodedImageInfo,
  type ExportStats,
  type PreviewRequestOptions,
  type PreviewStats,
  type WorkerDecodeRequest,
  type WorkerExportRequest,
  type WorkerPreviewRequest,
  type WorkerResponse,
} from "./protocol";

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
/** 裁剪 + alpha 阈值后的统计缓存；key 同时包含两者，避免跨选区复用。 */
let statsImageCache: { key: string; image: BitmapImage } | null = null;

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
  statsImageCache = null;
}

/**
 * 统计使用的有效图像：先裁剪，再应用 Alpha 阈值，顺序与 core `exportSvg` 一致。
 * 缓存 key 同时包含 crop 和阈值，切换选区不会拿到旧图像。
 */
function effectiveImageForStats(
  image: BitmapImage,
  options: PreviewRequestOptions,
): BitmapImage {
  const key = `${cropKey(options.crop)}|${options.alphaThreshold}`;
  if (statsImageCache && statsImageCache.key === key) {
    return statsImageCache.image;
  }

  let working = image;
  if (options.crop) {
    working = cropBitmap(
      working,
      options.crop.x,
      options.crop.y,
      options.crop.width,
      options.crop.height,
    );
  }
  if (options.alphaThreshold > 0) {
    working = applyAlphaThreshold(working, options.alphaThreshold);
  }
  statsImageCache = { key, image: working };
  return working;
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
  const previousStatsImageCache = statsImageCache;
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
    statsImageCache = null;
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
    statsImageCache = previousStatsImageCache;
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

/**
 * 用与导出相同的 geometry/颜色选项生成 SVG 与统计，再尽量在 Worker 内光栅化。
 *
 * stats 与 SVG 来自同一次 exportSvg：
 * - shapeCount：strict/merged=rectCount，compact=colorPaths，outline=区域数；
 * - opaque/translucent：裁剪 + Alpha 阈值后的有效图像计数；
 * - byteSize：SVG 的实际 UTF-8 字节数。
 *
 * scale 固定为 1；完整预览的位图必须由 Worker 提供。若 Worker 无法光栅化，
 * 直接返回明确错误，主线程不会用 `<img>`/Canvas 重算。
 */
async function handlePreview(request: WorkerPreviewRequest): Promise<void> {
  const start = performance.now();
  try {
    if (!sourceBitmap) {
      throw new Error("尚未载入图片，无法生成预览。");
    }

    const effective = effectiveImageForStats(sourceBitmap, request.options);
    // 直接用裁剪 + Alpha 阈值后的有效图像生成 SVG：统计计数与 SVG 出自同一张
    // 图像，避免再走一次 crop/threshold 造成口径或内存开销不一致。
    const result = exportSvg(effective, {
      mode: request.options.mode,
      tolerance: request.options.tolerance,
      alphaThreshold: 0,
      scale: 1,
    });
    const svgBytes = new TextEncoder().encode(result.svg);
    const stats: PreviewStats = {
      width: effective.width,
      height: effective.height,
      pixelCount: effective.width * effective.height,
      opaqueCount: effective.opaqueCount,
      translucentCount: effective.translucentCount,
      shapeCount: outputShapeCount(request.options.mode, result),
      byteSize: svgBytes.byteLength,
    };
    const elapsedMs = performance.now() - start;

    // 快路径：strict/compact 且无裁剪、Alpha=0 时输出像素与源图一致，视觉上
    // 直接复用源 ImageBitmap；统计仍来自上面的实际 SVG。
    if (
      canUseFastPreview(
        request.options.mode,
        request.options.crop ?? null,
        request.options.alphaThreshold,
      )
    ) {
      post({
        type: "previewed",
        requestId: request.requestId,
        fastPath: true,
        width: effective.width,
        height: effective.height,
        stats,
        elapsedMs,
      });
      return;
    }

    const svgBuffer = svgBytes.buffer as ArrayBuffer;
    let bitmap: ImageBitmap | null = null;
    if (typeof createImageBitmap === "function") {
      try {
        const svgBlob = new Blob([svgBuffer], { type: "image/svg+xml" });
        const candidate = await createImageBitmap(svgBlob);
        if (
          candidate.width === result.width &&
          candidate.height === result.height
        ) {
          bitmap = candidate;
        } else {
          candidate.close();
        }
      } catch {
        // Worker 不支持 SVG 解码（Edge 实测常见）：回传 SVG 字节，由客户端
        // 在受控的单飞槽位里做主线程回退。
      }
    }

    if (bitmap) {
      post(
        {
          type: "previewed",
          requestId: request.requestId,
          bitmap,
          width: result.width,
          height: result.height,
          stats,
          elapsedMs,
          ...(request.options.crop ? { crop: request.options.crop } : {}),
        },
        [bitmap],
      );
      return;
    }

    post(
      {
        type: "previewed",
        requestId: request.requestId,
        svgBytes: svgBuffer,
        width: result.width,
        height: result.height,
        stats,
        elapsedMs,
        ...(request.options.crop ? { crop: request.options.crop } : {}),
      },
      [svgBuffer],
    );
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
    case "preview":
      void handlePreview(request);
      break;
    case "reset":
      clearSource();
      break;
    default:
      break;
  }
});
