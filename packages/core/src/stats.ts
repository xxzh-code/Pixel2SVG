import type { BitmapImage } from "./types";

/** 一次 alpha 扫描的结果。 */
export interface AlphaCounts {
  /** alpha > 0 的像素数（不透明 + 半透明）。 */
  opaqueCount: number;
  /** 0 < alpha < 255 的像素数。 */
  translucentCount: number;
}

/** 位图 alpha 分布的完整描述，字段语义与旧版 `BitmapImage` 属性一致。 */
export interface AlphaStats extends AlphaCounts {
  totalPixels: number;
  /** alpha === 255 的像素数。 */
  fullyOpaqueCount: number;
  /** alpha === 0 的像素数。 */
  transparentCount: number;
  /** alpha < 255 的像素数。 */
  nonOpaqueCount: number;
  /** 是否存在完全透明或半透明像素。 */
  hasTransparency: boolean;
}

/**
 * 扫描 RGBA 缓冲区，统计不透明与半透明像素数。
 *
 * 等价于旧版 `_count_alpha`：alpha 非零计入 `opaqueCount`，其中 alpha < 255
 * 再计入 `translucentCount`。完全透明的像素不进入任何计数。
 */
export function countAlpha(rgba: Uint8Array): AlphaCounts {
  let opaqueCount = 0;
  let translucentCount = 0;

  for (let offset = 3; offset < rgba.length; offset += 4) {
    const alpha = rgba[offset]!;
    if (alpha === 0) {
      continue;
    }
    opaqueCount += 1;
    if (alpha < 255) {
      translucentCount += 1;
    }
  }

  return { opaqueCount, translucentCount };
}

/**
 * 从位图已缓存的计数推导完整 alpha 统计。
 *
 * 这里不重新扫描 RGBA，因此要求 `opaqueCount` / `translucentCount` 与缓冲区一致；
 * `bitmapFromRgba`、`applyAlphaThreshold`、`cropBitmap` 都会维护这两个计数。
 */
export function getAlphaStats(image: BitmapImage): AlphaStats {
  const totalPixels = image.width * image.height;
  const fullyOpaqueCount = image.opaqueCount - image.translucentCount;

  return {
    totalPixels,
    opaqueCount: image.opaqueCount,
    translucentCount: image.translucentCount,
    fullyOpaqueCount,
    transparentCount: totalPixels - image.opaqueCount,
    nonOpaqueCount: totalPixels - fullyOpaqueCount,
    hasTransparency: image.opaqueCount < totalPixels || image.translucentCount > 0,
  };
}
