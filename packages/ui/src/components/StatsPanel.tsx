import type { PixelMode } from "@pixel2svg/core";

import type { MeasureSummary, SourceImageSummary } from "../types";
import type { EffectiveCounts } from "../runtime/counts";
import type { OutputSettings } from "../runtime/output-settings";
import { formatAlphaPercent, formatBytes, formatInteger } from "../runtime/format";
import { MODE_META } from "../runtime/modes";

export interface StatsPanelProps {
  mode: PixelMode;
  settings: OutputSettings;
  source: Pick<
    SourceImageSummary,
    "width" | "height" | "opaqueCount" | "translucentCount"
  > | null;
  measure: MeasureSummary | null;
  /** 与当前 Alpha 阈值一致的有效计数；null 表示仍在统计。 */
  counts: EffectiveCounts | null;
  pending: boolean;
  error?: string | null;
}

interface StatsValues {
  shapeText: string;
  alphaText: string;
  sizeText: string;
  note: string;
}

function buildValues(
  mode: PixelMode,
  settings: OutputSettings,
  source: StatsPanelProps["source"],
  measure: MeasureSummary | null,
  counts: EffectiveCounts | null,
  pending: boolean,
): StatsValues {
  if (!source) {
    return {
      shapeText: "—",
      alphaText: "—",
      sizeText: "—",
      note: MODE_META[mode].note(settings.tolerance),
    };
  }

  const alphaText = counts
    ? formatAlphaPercent(
        Math.max(0, counts.opaqueCount - counts.translucentCount),
        counts.pixelCount,
      )
    : pending
      ? "…"
      : "—";

  const effective = measure ?? {
    pixelCount: source.width * source.height,
    opaqueCount: source.opaqueCount,
    translucentCount: source.translucentCount,
    alphaThreshold: settings.alphaThreshold,
    shapeCount: null,
    colorCount: null,
    pathChars: 0,
    estimatedBytes: null,
    exceedsMeasureLimit: false,
  };

  let shapeText: string;
  let sizeText: string;
  const meta = MODE_META[mode];

  if (effective.exceedsMeasureLimit) {
    shapeText = "导出时算";
    sizeText = "导出时算";
  } else if (measure === null) {
    shapeText = pending ? "…" : "—";
    sizeText = pending ? "…" : "—";
  } else {
    shapeText =
      effective.shapeCount === null ? "—" : formatInteger(effective.shapeCount);
    if (mode === "compact" && effective.colorCount === null) {
      sizeText = "颜色过多";
    } else if (effective.estimatedBytes === null) {
      sizeText = "导出时算";
    } else {
      sizeText = formatBytes(effective.estimatedBytes);
    }
  }

  let note = meta.note(settings.tolerance);
  if (measure && !effective.exceedsMeasureLimit) {
    if (mode === "compact" && effective.colorCount !== null) {
      note = `每色一条 path · 共 ${formatInteger(effective.colorCount)} 种颜色 · 像素仍为 1×1 方格`;
    } else if (mode === "compact") {
      note = "颜色超过 2048 种，紧凑路径不划算，建议改用严格 rect";
    } else if (mode === "merged" && effective.shapeCount !== null) {
      note =
        settings.tolerance === 0
          ? `仅合并完全相同的颜色 · 共 ${formatInteger(effective.shapeCount)} 个矩形`
          : `相邻色差 ≤ ${settings.tolerance} 合并为矩形 · 共 ${formatInteger(effective.shapeCount)} 个`;
    } else if (mode === "outline" && effective.shapeCount !== null) {
      note =
        settings.tolerance === 0
          ? `仅连通完全相同的颜色 · 共 ${formatInteger(effective.shapeCount)} 个区域`
          : `相邻色差 ≤ ${settings.tolerance} 连通为轮廓 · 共 ${formatInteger(effective.shapeCount)} 个区域`;
    }
  }

  return { shapeText, alphaText, sizeText, note };
}

/**
 * 输出统计。
 *
 * 数字来自 Worker 的统计请求（与导出使用同一份 core 代码）；模式切换时整块
 * 重新挂载，触发一次短促的淡入，作为克制的 crossfade 反馈。
 */
export function StatsPanel({
  mode,
  settings,
  source,
  measure,
  counts,
  pending,
  error = null,
}: StatsPanelProps) {
  const values = buildValues(mode, settings, source, measure, counts, pending);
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
          <span className="stats__label">预计体积</span>
        </div>
      </div>
      <p className="stats__note">{values.note}</p>
      {pending || error ? (
        <p
          className={error ? "stats__error" : "stats__pending"}
          role="status"
          aria-live="polite"
          data-testid="pixel2svg-stats-status"
        >
          {error ?? "正在统计当前设置…"}
        </p>
      ) : null}
    </div>
  );
}
