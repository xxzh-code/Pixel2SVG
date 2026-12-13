import type { PixelMode } from "@pixel2svg/core";

import type { OutputStats } from "../types";
import type { OutputSettings } from "../runtime/output-settings";
import { formatAlphaPercent, formatBytes, formatInteger } from "../runtime/format";
import { MODE_META } from "../runtime/modes";

export interface StatsPanelProps {
  mode: PixelMode;
  settings: OutputSettings;
  hasSource: boolean;
  stats: OutputStats | null;
  pending: boolean;
  error?: string | null;
}

export interface StatsValues {
  shapeText: string;
  alphaText: string;
  sizeText: string;
  note: string;
}

export function buildStatsValues(
  mode: PixelMode,
  settings: OutputSettings,
  hasSource: boolean,
  stats: OutputStats | null,
  pending: boolean,
): StatsValues {
  const meta = MODE_META[mode];
  if (!hasSource) {
    return {
      shapeText: "—",
      alphaText: "—",
      sizeText: "—",
      note: meta.note(settings.tolerance),
    };
  }

  if (!stats) {
    return {
      shapeText: pending ? "…" : "—",
      alphaText: pending ? "…" : "—",
      sizeText: pending ? "…" : "—",
      note: meta.note(settings.tolerance),
    };
  }

  const fullyOpaque = Math.max(
    0,
    stats.opaqueCount - stats.translucentCount,
  );
  let note = meta.note(settings.tolerance);
  if (mode === "compact") {
    note = `每色一条 path · 共 ${formatInteger(stats.shapeCount)} 种颜色 · 像素仍为 1×1 方格`;
  } else if (mode === "merged") {
    note =
      settings.tolerance === 0
        ? `仅合并完全相同的颜色 · 共 ${formatInteger(stats.shapeCount)} 个矩形`
        : `相邻色差 ≤ ${settings.tolerance} 合并为矩形 · 共 ${formatInteger(stats.shapeCount)} 个`;
  } else if (mode === "outline") {
    note =
      settings.tolerance === 0
        ? `仅连通完全相同的颜色 · 共 ${formatInteger(stats.shapeCount)} 个区域`
        : `相邻色差 ≤ ${settings.tolerance} 连通为轮廓 · 共 ${formatInteger(stats.shapeCount)} 个区域`;
  }

  return {
    shapeText: formatInteger(stats.shapeCount),
    alphaText: formatAlphaPercent(fullyOpaque, stats.pixelCount),
    sizeText: formatBytes(stats.byteSize),
    note,
  };
}

/**
 * 输出统计。全部数字来自输出预览同一次 SVG 生成；统计未完成时显示“统计中…”，
 * 不使用原图计数或旧结果。
 */
export function StatsPanel({
  mode,
  settings,
  hasSource,
  stats,
  pending,
  error = null,
}: StatsPanelProps) {
  const values = buildStatsValues(mode, settings, hasSource, stats, pending);
  return (
    <div className="stats-wrap">
      <div className="stats" key={mode} data-testid="pixel2svg-stats">
        <div className="stats__cell">
          <span className="stats__value">{values.shapeText}</span>
          <span className="stats__label">{MODE_META[mode].countLabel}</span>
        </div>
        <div className="stats__cell">
          <span className="stats__value">{values.alphaText}</span>
          <span className="stats__label">{MODE_META[mode].alphaLabel}</span>
        </div>
        <div className="stats__cell">
          <span className="stats__value">{values.sizeText}</span>
          <span className="stats__label">预览体积</span>
        </div>
      </div>
      <p className="stats__note">{values.note}</p>
      {pending ? (
        <p
          className="stats__pending"
          role="status"
          aria-live="polite"
          data-testid="pixel2svg-stats-status"
        >
          统计中…
        </p>
      ) : null}
      {error ? (
        <p
          className="stats__error"
          role="status"
          aria-live="polite"
          data-testid="pixel2svg-stats-status"
        >
          统计失败：{error}
        </p>
      ) : null}
    </div>
  );
}
