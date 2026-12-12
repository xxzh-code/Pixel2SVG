import type { PixelMode } from "@pixel2svg/core";

/**
 * SVG 体积估算。
 *
 * 公式逐项对齐 v1.5 `estimate_svg_size`，因此界面显示的“预计体积”与旧版一致。
 * strict/compact 使用位图计数；merged/outline 需要传入 core 统计出的形状数量；
 * outline 还可以带上 path 字符数，让估算更贴近实际。
 */
export interface SvgSizeEstimateInput {
  mode: PixelMode;
  /** alpha > 0 的像素数（已应用 alpha 阈值）。 */
  opaqueCount: number;
  /** 0 < alpha < 255 的像素数。 */
  translucentCount: number;
  /** compact 的颜色数；null 表示颜色过多、不适合紧凑模式。 */
  colorCount?: number | null;
  /** merged 的矩形数 / outline 的区域数。 */
  shapeCount?: number | null;
  /** outline 的 path 字符数。 */
  pathChars?: number;
}

/** 返回预计字节数；信息不足时返回 null（界面显示“导出时算”）。 */
export function estimateSvgBytes(input: SvgSizeEstimateInput): number | null {
  const opaque = Math.max(0, Math.trunc(input.opaqueCount));
  const translucent = Math.max(0, Math.trunc(input.translucentCount));

  if (input.mode === "compact") {
    if (input.colorCount === null || input.colorCount === undefined) {
      return null;
    }
    const colors = Math.max(1, Math.trunc(input.colorCount));
    return 1200 + opaque * 12 + colors * 95;
  }

  if (input.mode === "merged") {
    const count = input.shapeCount === null || input.shapeCount === undefined
      ? opaque
      : Math.max(0, Math.trunc(input.shapeCount));
    return 1200 + count * 72;
  }

  if (input.mode === "outline") {
    if (input.shapeCount === null || input.shapeCount === undefined) {
      return null;
    }
    const count = Math.max(0, Math.trunc(input.shapeCount));
    const chars = Math.max(0, Math.trunc(input.pathChars ?? 0));
    return 1500 + chars + count * 70;
  }

  return 900 + opaque * 57 + Math.min(translucent, opaque) * 26;
}
