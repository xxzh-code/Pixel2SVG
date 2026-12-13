import {
  isPixelMode,
  MAX_ALPHA_THRESHOLD,
  MAX_SCALE,
  MAX_TOLERANCE,
  MIN_SCALE,
} from "@pixel2svg/core";
import type { ExportOptions, PixelMode } from "@pixel2svg/core";
import type { CropRegion, PreviewRequestOptions } from "@pixel2svg/ui";

export type { PreviewRequestOptions } from "@pixel2svg/ui";

/** 解码时从主线程传给 Worker 的文件信息。 */
export interface SourceFileMeta {
  name: string;
  mime: string;
  size: number;
}

/** 解码成功后主线程需要的元数据（RGBA 留在 Worker 内，避免大块复制）。 */
export interface DecodedImageInfo {
  width: number;
  height: number;
  /** 格式 id，例如 "PNG" / "WEBP"。 */
  format: string;
  /** 格式展示名，例如 "WebP"。 */
  formatLabel: string;
  /** Blob/导出时使用的 MIME。 */
  mime: string;
  frames: number;
  opaqueCount: number;
  translucentCount: number;
  sourceName: string;
  fileSize: number;
}

/** Web 的导出选项；裁剪为原图像素坐标。 */
export type ExportRequestOptions = Pick<
  ExportOptions,
  "mode" | "tolerance" | "alphaThreshold" | "scale"
> & {
  crop?: CropRegion;
};

/** 预览请求一次性返回的实际输出统计；全部来自同一次 exportSvg。 */
export interface PreviewStats {
  /** 裁剪 + Alpha 阈值后的有效图像尺寸。 */
  width: number;
  height: number;
  pixelCount: number;
  opaqueCount: number;
  translucentCount: number;
  /** strict/merged 为 rectCount，compact 为 colorPaths，outline 为区域数。 */
  shapeCount: number;
  /** 预览 SVG 的实际 UTF-8 字节数。 */
  byteSize: number;
}

/** 导出完成后返回的实际统计。 */
export interface ExportStats {
  rectCount: number;
  colorPaths: number;
  width: number;
  height: number;
  displayWidth: number;
  displayHeight: number;
  byteLength: number;
}

export interface WorkerDecodeRequest {
  type: "decode";
  requestId: number;
  bytes: ArrayBuffer;
  file: SourceFileMeta;
}

export interface WorkerExportRequest {
  type: "export";
  requestId: number;
  options: ExportRequestOptions;
}

export interface WorkerPreviewRequest {
  type: "preview";
  requestId: number;
  options: PreviewRequestOptions;
}

/** 释放 Worker 内保存的位图；没有 requestId，也不回包。 */
export interface WorkerResetRequest {
  type: "reset";
}

export type WorkerRequest =
  | WorkerDecodeRequest
  | WorkerExportRequest
  | WorkerPreviewRequest
  | WorkerResetRequest;

export interface WorkerDecodedResponse {
  type: "decoded";
  requestId: number;
  bitmap: ImageBitmap;
  info: DecodedImageInfo;
}

export interface WorkerExportProgressResponse {
  type: "export-progress";
  requestId: number;
  done: number;
  total: number;
}

export interface WorkerExportedResponse {
  type: "exported";
  requestId: number;
  /** UTF-8 编码后的 SVG；可转移，避免复制大字符串。 */
  svgBytes: ArrayBuffer;
  stats: ExportStats;
  elapsedMs: number;
}

/**
 * 预览生成结果。
 *
 * 完整预览：Worker 内把 SVG 光栅化为 ImageBitmap 并转移；不接受主线程重算。
 * 快速路径：strict/compact + 无裁剪 + Alpha=0 时像素与源图一致，只返回统计，
 * 由主线程直接使用源 ImageBitmap。
 */
export interface WorkerPreviewedResponse {
  type: "previewed";
  requestId: number;
  /** Worker 光栅化成功时的位图；快速路径没有。 */
  bitmap?: ImageBitmap;
  /** Worker 无法光栅化 SVG 时的受控主线程回退输入。 */
  svgBytes?: ArrayBuffer;
  /** true 表示视觉预览复用源图，仅统计来自 Worker。 */
  fastPath?: boolean;
  width: number;
  height: number;
  /** 同一次 exportSvg 的统计（形状/透明计数/实际字节数）。 */
  stats: PreviewStats;
  elapsedMs: number;
  crop?: CropRegion;
}

export interface WorkerFailedResponse {
  type: "failed";
  requestId: number;
  message: string;
  errorName: string;
}

/** 保留给将来基于 SharedArrayBuffer 的协作式取消；当前取消靠 terminate。 */
export interface WorkerCancelledResponse {
  type: "cancelled";
  requestId: number;
  message?: string;
}

export type WorkerResponse =
  | WorkerDecodedResponse
  | WorkerExportProgressResponse
  | WorkerExportedResponse
  | WorkerPreviewedResponse
  | WorkerFailedResponse
  | WorkerCancelledResponse;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isRequestId(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

function isNonNegativeFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

/** 校验导出选项；范围与 core 的 `exportSvg` 保持一致。 */
export function isExportRequestOptions(value: unknown): value is ExportRequestOptions {
  if (!isRecord(value)) {
    return false;
  }
  const { mode, tolerance, alphaThreshold, scale, crop } = value;
  return (
    typeof mode === "string" &&
    isPixelMode(mode) &&
    isNonNegativeInteger(tolerance) &&
    tolerance <= MAX_TOLERANCE &&
    isNonNegativeInteger(alphaThreshold) &&
    alphaThreshold <= MAX_ALPHA_THRESHOLD &&
    isPositiveInteger(scale) &&
    scale >= MIN_SCALE &&
    scale <= MAX_SCALE &&
    (crop === undefined || isCropRegion(crop))
  );
}

/** 校验预览选项：与导出相同，但没有 scale。 */
export function isPreviewRequestOptions(
  value: unknown,
): value is PreviewRequestOptions {
  if (!isRecord(value)) {
    return false;
  }
  const { mode, tolerance, alphaThreshold, crop } = value;
  return (
    typeof mode === "string" &&
    isPixelMode(mode) &&
    isNonNegativeInteger(tolerance) &&
    tolerance <= MAX_TOLERANCE &&
    isNonNegativeInteger(alphaThreshold) &&
    alphaThreshold <= MAX_ALPHA_THRESHOLD &&
    (crop === undefined || isCropRegion(crop))
  );
}

function isSourceFileMeta(value: unknown): value is SourceFileMeta {
  return (
    isRecord(value) &&
    typeof value.name === "string" &&
    typeof value.mime === "string" &&
    isNonNegativeInteger(value.size)
  );
}

function isCropRegion(value: unknown): value is CropRegion {
  return (
    isRecord(value) &&
    isNonNegativeInteger(value.x) &&
    isNonNegativeInteger(value.y) &&
    isPositiveInteger(value.width) &&
    isPositiveInteger(value.height)
  );
}

export function isWorkerRequest(value: unknown): value is WorkerRequest {
  if (!isRecord(value)) {
    return false;
  }
  switch (value.type) {
    case "decode":
      return (
        isRequestId(value.requestId) &&
        value.bytes instanceof ArrayBuffer &&
        isSourceFileMeta(value.file)
      );
    case "export":
      return isRequestId(value.requestId) && isExportRequestOptions(value.options);
    case "preview":
      return isRequestId(value.requestId) && isPreviewRequestOptions(value.options);
    case "reset":
      return true;
    default:
      return false;
  }
}

function isDecodedImageInfo(value: unknown): value is DecodedImageInfo {
  return (
    isRecord(value) &&
    isPositiveInteger(value.width) &&
    isPositiveInteger(value.height) &&
    typeof value.format === "string" &&
    typeof value.formatLabel === "string" &&
    typeof value.mime === "string" &&
    isPositiveInteger(value.frames) &&
    isNonNegativeInteger(value.opaqueCount) &&
    isNonNegativeInteger(value.translucentCount) &&
    typeof value.sourceName === "string" &&
    isNonNegativeInteger(value.fileSize)
  );
}

function isExportStats(value: unknown): value is ExportStats {
  return (
    isRecord(value) &&
    isNonNegativeInteger(value.rectCount) &&
    isNonNegativeInteger(value.colorPaths) &&
    isPositiveInteger(value.width) &&
    isPositiveInteger(value.height) &&
    isPositiveInteger(value.displayWidth) &&
    isPositiveInteger(value.displayHeight) &&
    isPositiveInteger(value.byteLength)
  );
}

function isPreviewStats(value: unknown): value is PreviewStats {
  return (
    isRecord(value) &&
    isPositiveInteger(value.width) &&
    isPositiveInteger(value.height) &&
    isPositiveInteger(value.pixelCount) &&
    isNonNegativeInteger(value.opaqueCount) &&
    isNonNegativeInteger(value.translucentCount) &&
    isNonNegativeInteger(value.shapeCount) &&
    isPositiveInteger(value.byteSize)
  );
}

export function isWorkerResponse(value: unknown): value is WorkerResponse {
  if (!isRecord(value) || !isRequestId(value.requestId)) {
    return false;
  }
  switch (value.type) {
    case "decoded":
      return isRecord(value.bitmap) && isDecodedImageInfo(value.info);
    case "export-progress":
      return isNonNegativeInteger(value.done) && isNonNegativeInteger(value.total);
    case "exported":
      return value.svgBytes instanceof ArrayBuffer && isExportStats(value.stats);
    case "previewed": {
      const hasBitmap = isRecord(value.bitmap);
      const fastPath = value.fastPath === true;
      const hasSvgFallback = value.svgBytes instanceof ArrayBuffer;
      return (
        (hasBitmap || fastPath || hasSvgFallback) &&
        (value.fastPath === undefined || typeof value.fastPath === "boolean") &&
        (value.svgBytes === undefined || value.svgBytes instanceof ArrayBuffer) &&
        isPositiveInteger(value.width) &&
        isPositiveInteger(value.height) &&
        isPreviewStats(value.stats) &&
        isNonNegativeFiniteNumber(value.elapsedMs) &&
        (value.crop === undefined || isCropRegion(value.crop))
      );
    }
    case "failed":
      return typeof value.message === "string" && typeof value.errorName === "string";
    case "cancelled":
      return true;
    default:
      return false;
  }
}

/** 把错误转成统一回包，保证 Worker 不会静默失败。 */
export function createFailedResponse(
  requestId: number,
  error: unknown,
): WorkerFailedResponse {
  if (error instanceof Error) {
    return {
      type: "failed",
      requestId,
      message: error.message || "未知错误。",
      errorName: error.name || "Error",
    };
  }
  return {
    type: "failed",
    requestId,
    message: typeof error === "string" ? error : "未知错误。",
    errorName: "Error",
  };
}

/** 把 `(done, total)` 转成 0–1 的进度；total 非法时返回 0。 */
export function progressRatio(done: number, total: number): number {
  if (!Number.isFinite(done) || !Number.isFinite(total) || total <= 0) {
    return 0;
  }
  return Math.min(1, Math.max(0, done / total));
}

/** 界面上的模式展示顺序（从 core 的类型推导，避免协议层重复定义）。 */
export type ProtocolMode = PixelMode;
