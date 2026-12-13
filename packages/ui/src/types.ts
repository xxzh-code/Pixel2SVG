/**
 * UI 层使用的只读视图类型。
 *
 * 这些类型与 apps/web 的 Worker 协议结构一致，但刻意不在 `packages/ui` 里
 * import Web 实现，保证 Electron 壳以后可以传入同样的数据。
 */

/** 解码后的原图摘要（RGBA 不进入 React 状态）。 */
export interface SourceImageSummary {
  width: number;
  height: number;
  /** 格式 id，例如 "PNG"。 */
  format: string;
  /** 格式展示名，例如 "WebP"。 */
  formatLabel: string;
  mime: string;
  frames: number;
  opaqueCount: number;
  translucentCount: number;
  sourceName: string;
  fileSize: number;
}

/** Worker 统计结果。 */
export interface MeasureSummary {
  pixelCount: number;
  opaqueCount: number;
  translucentCount: number;
  /** 本次统计应用的 Alpha 阈值；界面据此判断计数是否与当前设置一致。 */
  alphaThreshold: number;
  shapeCount: number | null;
  colorCount: number | null;
  pathChars: number;
  estimatedBytes: number | null;
  exceedsMeasureLimit: boolean;
}

/** 原图像素坐标中的裁剪区域（半开区间，整数）。 */
export interface CropRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 导出状态。 */
export interface ExportSummary {
  phase: "idle" | "running" | "done" | "cancelled" | "error";
  progress: number;
  message: string | null;
  byteLength: number | null;
  elapsedMs: number | null;
}
