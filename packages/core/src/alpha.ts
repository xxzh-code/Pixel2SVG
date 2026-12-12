import { assertValidBitmap } from "./bitmap";
import { MAX_ALPHA_THRESHOLD } from "./constants";
import { InvalidExportOptionsError } from "./errors";
import type { BitmapImage } from "./types";

/**
 * 把阈值归一化到产品范围 0–254（截断小数）。
 *
 * 254 是产品允许的最大阈值：alpha=254 视为透明，alpha=255 仍然可见。
 * legacy `apply_alpha_threshold` 允许 255（会把所有像素变透明），v2 产品
 * 范围与 `exportSvg` 的选项校验保持一致，不再暴露 255。
 */
export function normalizeAlphaThreshold(threshold: number): number {
  if (!Number.isFinite(threshold)) {
    throw new InvalidExportOptionsError("Alpha 阈值必须是有限数字。");
  }
  return Math.max(0, Math.min(MAX_ALPHA_THRESHOLD, Math.trunc(threshold)));
}

/**
 * 把 alpha ≤ threshold 的像素设为完全透明。
 *
 * 行为对齐旧版 `apply_alpha_threshold`（阈值范围收紧到产品 0–254）：
 * - threshold ≤ 0 时直接返回原对象（alpha=0 本来就不输出）；
 * - 否则复制一份 RGBA，逐个检查 alpha，并重新统计透明/半透明像素；
 * - 尺寸、来源、格式、帧数与裁剪选区信息保持不变。
 */
export function applyAlphaThreshold(image: BitmapImage, threshold: number): BitmapImage {
  const normalized = normalizeAlphaThreshold(threshold);
  if (normalized <= 0) {
    return image;
  }

  assertValidBitmap(image);

  const data = image.rgba.slice();
  let opaqueCount = 0;
  let translucentCount = 0;

  for (let offset = 3; offset < data.length; offset += 4) {
    const alpha = data[offset]!;
    if (alpha <= normalized) {
      data[offset] = 0;
      continue;
    }
    opaqueCount += 1;
    if (alpha < 255) {
      translucentCount += 1;
    }
  }

  return {
    ...image,
    rgba: data,
    opaqueCount,
    translucentCount,
  };
}
