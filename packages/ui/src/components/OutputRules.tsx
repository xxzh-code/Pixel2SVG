import { useEffect, useState } from "react";
import { MAX_SCALE, MIN_SCALE } from "@pixel2svg/core";

import { formatDimensions } from "../runtime/format";
import type { EffectiveCounts } from "../runtime/counts";
import { effectiveImageSize } from "../runtime/crop";
import { modeUsesTolerance, type OutputSettings } from "../runtime/output-settings";
import { MODE_META } from "../runtime/modes";
import type { CropRegion, MeasureSummary } from "../types";
import { Card } from "./Card";
import { ModeSelector } from "./ModeSelector";
import { StatsPanel } from "./StatsPanel";

export interface OutputRulesProps {
  settings: OutputSettings;
  onChange: (patch: Partial<OutputSettings>) => void;
  source: {
    width: number;
    height: number;
    opaqueCount: number;
    translucentCount: number;
  } | null;
  crop: CropRegion | null;
  measure: MeasureSummary | null;
  counts: EffectiveCounts | null;
  measurePending: boolean;
  measureError?: string | null;
  disabled?: boolean;
}

/** 输出规则：模式、容差、Alpha 阈值、显示倍数与实时统计。 */
export function OutputRules({
  settings,
  onChange,
  source,
  crop,
  measure,
  counts,
  measurePending,
  measureError = null,
  disabled = false,
}: OutputRulesProps) {
  const [scaleDraft, setScaleDraft] = useState(String(settings.scale));

  useEffect(() => {
    setScaleDraft(String(settings.scale));
  }, [settings.scale]);

  const toleranceActive = modeUsesTolerance(settings.mode);
  const effectiveSize = source
    ? effectiveImageSize(source.width, source.height, crop)
    : null;
  const displayWidth = effectiveSize ? effectiveSize.width * settings.scale : null;
  const displayHeight = effectiveSize ? effectiveSize.height * settings.scale : null;

  const commitScale = (raw: string): void => {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) {
      setScaleDraft(String(settings.scale));
      return;
    }
    const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.trunc(parsed)));
    setScaleDraft(String(next));
    if (next !== settings.scale) {
      onChange({ scale: next });
    }
  };

  return (
    <Card index="02" title="输出规则" badge="MODE">
      <p className="rules__rule" key={settings.mode}>
        {MODE_META[settings.mode].rule}
      </p>

      <ModeSelector
        mode={settings.mode}
        onChange={(mode) => onChange({ mode })}
        disabled={disabled}
      />

      <div className="rules__row rules__row--slider">
        <label className="rules__label" htmlFor="tolerance-range">
          颜色容差
        </label>
        <output className="rules__value" htmlFor="tolerance-range">
          {settings.tolerance}
        </output>
      </div>
      <input
        id="tolerance-range"
        className="p2s-range"
        type="range"
        min={0}
        max={100}
        step={1}
        value={settings.tolerance}
        disabled={disabled || !toleranceActive}
        onChange={(event) => onChange({ tolerance: Number(event.target.value) })}
        aria-describedby="tolerance-hint"
      />
      <p id="tolerance-hint" className="rules__hint">
        {toleranceActive
          ? "RGBA 每个通道的允许差值；越大合并越激进。"
          : "仅「合并块」和「轮廓」使用容差；当前模式始终逐像素。"
        }
      </p>

      <div className="rules__row rules__row--slider">
        <label className="rules__label" htmlFor="alpha-range">
          Alpha 阈值
        </label>
        <output className="rules__value" htmlFor="alpha-range">
          {settings.alphaThreshold}
        </output>
      </div>
      <input
        id="alpha-range"
        className="p2s-range"
        type="range"
        min={0}
        max={254}
        step={1}
        value={settings.alphaThreshold}
        disabled={disabled}
        onChange={(event) => onChange({ alphaThreshold: Number(event.target.value) })}
        aria-describedby="alpha-hint"
      />
      <p id="alpha-hint" className="rules__hint">
        Alpha ≤ 阈值的像素视为完全透明；0 表示保留原图 alpha。
      </p>

      <div className="rules__row">
        <label className="rules__label" htmlFor="scale-input">
          显示倍数
        </label>
        <div className="rules__scale">
          <span className="rules__times" aria-hidden="true">
            ×
          </span>
          <input
            id="scale-input"
            className="number-input"
            type="number"
            min={MIN_SCALE}
            max={MAX_SCALE}
            step={1}
            inputMode="numeric"
            value={scaleDraft}
            disabled={disabled}
            onChange={(event) => {
              const raw = event.target.value;
              setScaleDraft(raw);
              const parsed = Number(raw);
              if (
                Number.isInteger(parsed) &&
                parsed >= MIN_SCALE &&
                parsed <= MAX_SCALE
              ) {
                onChange({ scale: parsed });
              }
            }}
            onBlur={(event) => commitScale(event.target.value)}
          />
        </div>
      </div>
      <p className="rules__hint">
        {displayWidth !== null && displayHeight !== null
          ? `SVG 显示 ${formatDimensions(displayWidth, displayHeight)} px${
              crop ? "（裁剪后）" : ""
            } · 像素坐标仍为 1:1`
          : "SVG 显示尺寸 = 图片尺寸 × 倍数；像素坐标仍为 1:1"}
      </p>

      <StatsPanel
        mode={settings.mode}
        settings={settings}
        source={source}
        measure={measure}
        counts={counts}
        pending={measurePending}
        error={measureError}
      />
      <p className="rules__footnote">
        大图生成的 SVG 会很大；导出前会再次确认。半透明像素通过 fill-opacity 保留。
      </p>
    </Card>
  );
}
