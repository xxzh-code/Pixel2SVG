/** 位图中的一个矩形区域，坐标为原图的像素坐标（左上角 + 尺寸）。 */
export interface BitmapRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * 解码后的位图模型。
 *
 * 约定：
 * - RGBA，非预乘 alpha，sRGB 数值；
 * - 坐标原点在左上角；
 * - `rgba.length === width * height * 4`；
 * - `alpha === 0` 的像素不生成图形，`0 < alpha < 255` 使用 `fill-opacity` 保留透明度。
 */
export interface BitmapImage {
  width: number;
  height: number;
  rgba: Uint8Array;
  /** 用于 SVG `<title>` 的显示名，通常是原始文件名。 */
  sourceName: string;
  /** 原始格式，例如 "PNG" / "JPEG"。 */
  format: string;
  /** 动图帧数；静态图为 1。 */
  frames: number;
  opaqueCount: number;
  translucentCount: number;
  /**
   * 如果这张图是从原图裁出来的，记录它在原图中的位置。
   * 导出 SVG 时用于在 `<desc>` 中标注选区。
   */
  region?: BitmapRegion;
}

/** 四种 SVG 输出模式。 */
export type PixelMode = "strict" | "compact" | "merged" | "outline";

/** 全部输出模式，顺序与 UI 中的展示顺序一致。 */
export const PIXEL_MODES = [
  "strict",
  "compact",
  "merged",
  "outline",
] as const satisfies readonly PixelMode[];

/** 判断任意字符串是否为合法的输出模式。 */
export function isPixelMode(value: string): value is PixelMode {
  return (PIXEL_MODES as readonly string[]).includes(value);
}

/**
 * 一次导出的选项。
 *
 * 取值范围来自 v1.5 行为：`tolerance` 为 0–100，`alphaThreshold` 为 0–254，
 * `scale` 只改变 SVG 根节点的显示尺寸，不改变 1:1 像素坐标。
 */
export interface ExportOptions {
  mode: PixelMode;
  tolerance: number;
  alphaThreshold: number;
  scale: number;
  crop?: BitmapRegion;
}

/**
 * 导出过程的纯函数 hooks。
 *
 * 不引入 DOM 的 `AbortSignal` 或 Worker 消息类型，core 只调用普通函数：
 * - `onProgress(done, total)`：单调递增的工作量；不同模式的 total 语义见各渲染器。
 * - `shouldCancel()`：返回 true 时抛出 `ExportCancelled`，不会返回部分 SVG。
 *
 * Phase 3 接 Worker 时可以在平台层把这些函数换成消息协议，core API 无需改动。
 */
export interface ExportHooks {
  onProgress?: (done: number, total: number) => void;
  shouldCancel?: () => boolean;
}

/**
 * `exportSvg` 的返回值。
 *
 * 对应旧版 `ExportResult` 的核心字段：旧版把 SVG 写入文件，TS 版本直接返回字符串，
 * 去掉 `path` / `elapsed` / `file_size`，保留模式、矩形数、颜色路径数与尺寸信息。
 */
export interface SvgExportResult {
  svg: string;
  mode: PixelMode;
  /** strict 为 1×1 矩形数；compact 为写入的像素子路径数。 */
  rectCount: number;
  /** compact 的颜色 path 数；strict 为 0。 */
  colorPaths: number;
  /** 处理后的位图宽度（已裁剪、未乘以 scale）。 */
  width: number;
  /** 处理后的位图高度（已裁剪、未乘以 scale）。 */
  height: number;
  /** SVG 根节点显示宽度（width × scale）。 */
  displayWidth: number;
  /** SVG 根节点显示高度（height × scale）。 */
  displayHeight: number;
  /** 如果输出来自裁剪区域，记录它在原图中的位置。 */
  region?: BitmapRegion;
}
