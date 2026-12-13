import type { OutputStats } from "../types";

/** 当前输出（裁剪 + Alpha 阈值后）的有效计数。 */
export interface EffectiveCounts {
  pixelCount: number;
  opaqueCount: number;
  translucentCount: number;
}

/**
 * 统计口径只来自输出预览的同一次 SVG 生成。
 *
 * 没有完成统计时返回 null，界面显示“统计中…”，不使用原图计数或不完整的旧值。
 */
export function countsFromStats(stats: OutputStats | null): EffectiveCounts | null {
  if (!stats) {
    return null;
  }
  return {
    pixelCount: stats.pixelCount,
    opaqueCount: stats.opaqueCount,
    translucentCount: stats.translucentCount,
  };
}
