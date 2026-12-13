import type { MeasureSummary, SourceImageSummary } from "../types";

/** 应用 Alpha 阈值后的有效计数。 */
export interface EffectiveCounts {
  pixelCount: number;
  opaqueCount: number;
  translucentCount: number;
}

/**
 * 统一 SourceCard / 状态栏 / StatsPanel 的统计口径。
 *
 * - 有与当前阈值匹配的 Worker 统计时，使用阈值后的有效计数；
 * - 阈值为 0 且没有裁剪时，原图计数就是有效计数，可以在首次统计完成前直接使用；
 * - 有裁剪或阈值 > 0 且统计尚未返回时返回 null，界面显示“统计中”，避免把
 *   整图计数误当成选区计数。
 */
export function effectiveCountsFor(
  source: Pick<SourceImageSummary, "width" | "height" | "opaqueCount" | "translucentCount"> | null,
  measure: MeasureSummary | null,
  alphaThreshold: number,
  hasCrop = false,
): EffectiveCounts | null {
  if (!source) {
    return null;
  }
  if (measure && measure.alphaThreshold === alphaThreshold) {
    return {
      pixelCount: measure.pixelCount,
      opaqueCount: measure.opaqueCount,
      translucentCount: measure.translucentCount,
    };
  }
  if (alphaThreshold === 0 && !hasCrop) {
    return {
      pixelCount: source.width * source.height,
      opaqueCount: source.opaqueCount,
      translucentCount: source.translucentCount,
    };
  }
  return null;
}
