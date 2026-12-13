import type { PixelMode } from "@pixel2svg/core";

/** core exportSvg 返回的原始形状计数。 */
export interface SvgShapeCounts {
  rectCount: number;
  colorPaths: number;
}

/**
 * 界面统计的形状数。
 *
 * strict/merged 使用 rectCount，compact 使用 colorPaths（颜色 path 数），
 * outline 的 rectCount 就是区域数。
 */
export function outputShapeCount(
  mode: PixelMode,
  counts: SvgShapeCounts,
): number {
  return mode === "compact" ? counts.colorPaths : counts.rectCount;
}
