import type { CropRegion, SourceImageSummary } from "../types";
import type { EffectiveCounts } from "../runtime/counts";
import { formatAlphaPercent, formatBytes, formatDimensions, formatInteger } from "../runtime/format";
import { Card } from "./Card";

export interface SourceCardProps {
  source: SourceImageSummary | null;
  crop: CropRegion | null;
  /** 与当前 Alpha 阈值一致的有效计数；null 表示仍在统计。 */
  counts: EffectiveCounts | null;
  countsPending: boolean;
  /** true 表示统计请求失败；此时不要继续显示“正在统计…”。 */
  countsFailed: boolean;
  loading: boolean;
  /** 加载或导出期间禁用会打开/清除图片的按钮。 */
  busy: boolean;
  error: string | null;
  onOpen: () => void;
  onClear: () => void;
  onDismissError: () => void;
}

/** 源图像卡片：文件名、格式/尺寸/体积、透明度概览，以及打开/更换/清除。 */
export function SourceCard({
  source,
  crop,
  counts,
  countsPending,
  countsFailed,
  loading,
  busy,
  error,
  onOpen,
  onClear,
  onDismissError,
}: SourceCardProps) {
  const fullyOpaque = counts
    ? Math.max(0, counts.opaqueCount - counts.translucentCount)
    : 0;
  const countsPlaceholder = countsPending ? "…" : "—";

  return (
    <Card index="01" title="源图像" badge="BITMAP">
      {source ? (
        <div className="source">
          <p className="source__name" title={source.sourceName}>
            {source.sourceName}
          </p>
          <p className="source__meta">
            {source.formatLabel} · {formatDimensions(source.width, source.height)}
            {source.format === "GIF"
              ? " · 只取首帧"
              : source.frames > 1
                ? ` · ${formatInteger(source.frames)} 帧（取首帧）`
                : " · 静态"}
          </p>
          <p className="source__meta">{formatBytes(source.fileSize)} · 本地读取</p>

          {crop ? (
            <p className="source__crop">
              裁剪选区 {formatDimensions(crop.width, crop.height)} px · 起点 {crop.x},{" "}
              {crop.y}
            </p>
          ) : null}

          <dl className="source__alpha">
            <div>
              <dt>透明</dt>
              <dd>
                {counts
                  ? formatAlphaPercent(fullyOpaque, counts.pixelCount)
                  : countsPlaceholder}
              </dd>
            </div>
            <div>
              <dt>半透明</dt>
              <dd>{counts ? formatInteger(counts.translucentCount) : countsPlaceholder}</dd>
            </div>
            <div>
              <dt>待翻译像素</dt>
              <dd>{counts ? formatInteger(counts.opaqueCount) : countsPlaceholder}</dd>
            </div>
          </dl>
          <p className="source__stats-note">
            {counts
              ? "已应用当前 Alpha 阈值；与输出统计一致。"
              : countsFailed
                ? "统计失败；调整设置或重新打开图片可重试。"
                : countsPending
                  ? "正在按 Alpha 阈值统计…"
                  : "统计待更新；调整设置可重试。"}
          </p>

          <div className="source__actions">
            <button
              type="button"
              className="button button--secondary button--small"
              onClick={onOpen}
              disabled={busy}
            >
              {loading ? "读取中…" : busy ? "导出中…" : "更换图片"}
            </button>
            <button
              type="button"
              className="button button--quiet button--small"
              onClick={onClear}
              disabled={busy}
            >
              清除
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="dropzone" onClick={onOpen} disabled={busy}>
          <span className="dropzone__icon" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </span>
          <span className="dropzone__title">
            {loading ? "正在解码…" : busy ? "导出中，暂不能打开新图片" : "拖入图片，或点击打开"}
          </span>
          <span className="dropzone__hint">也可以直接按 Ctrl+V 粘贴截图</span>
          <span className="dropzone__formats">
            支持 PNG / JPEG / WebP / GIF（首帧）/ BMP · 上限 24 MP
          </span>
        </button>
      )}

      {error ? (
        <div className="alert" role="alert">
          <p>{error}</p>
          <button type="button" className="alert__dismiss" onClick={onDismissError}>
            知道了
          </button>
        </div>
      ) : null}
    </Card>
  );
}
