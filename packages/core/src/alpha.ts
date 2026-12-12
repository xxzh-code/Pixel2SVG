import { assertValidBitmap } from "./bitmap";
import { InvalidExportOptionsError } from "./errors";
import type { BitmapImage } from "./types";

/**
 * 把阈值归一化到 0–255（截断小数）。
 *
 * 旧版 `apply_alpha_threshold` 接受任意数值并 clamp 到 0–255；
 * 这里保留同样的宽松行为，`exportSvg` 的选项校验则限制在 0–254。
 */
export function normalizeAlphaThreshold(threshold: number): number {
  if (!Number.isFinite(threshold)) {
    throw new InvalidExportOptionsError("Alpha 阈值必须是有限数字。");
  }
  return Math.max(0, Math.min(255, Math.trunc(threshold)));
}

/**
 * 把 alpha ≤ threshold 的像素设为完全透明。
 *
 * 行为对齐旧版 `apply_alpha_threshold`：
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
