import type { PixelMode } from "@pixel2svg/core";

import type { CropRegion } from "../types";

/**
 * strict/compact 在无裁剪、无 Alpha 阈值时输出像素与源图完全一致，可直接把
 * 源 ImageBitmap 当作视觉预览；统计仍由 Worker 用实际输出 SVG 计算。
 *
 * 其他模式/裁剪/阈值必须生成完整输出 SVG 并在 Worker 内光栅化。
 */
export function canUseFastPreview(
  mode: PixelMode,
  crop: CropRegion | null,
  alphaThreshold: number,
): boolean {
  return (
    (mode === "strict" || mode === "compact") &&
    crop === null &&
    alphaThreshold === 0
  );
}
