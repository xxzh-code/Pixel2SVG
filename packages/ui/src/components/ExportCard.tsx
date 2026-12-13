import type { ExportSummary } from "../types";
import { formatBytes, formatElapsed } from "../runtime/format";
import { exportButtonLabel } from "../runtime/labels";
import { Card } from "./Card";

export interface ExportCardProps {
  suggestedName: string;
  hasSource: boolean;
  exportState: ExportSummary;
  canExport: boolean;
  onExport: () => void;
  onCancel: () => void;
  supportsFileSystemAccess: boolean;
  /** 输出预览 SVG 的实际字节数；null 表示统计尚未完成。 */
  outputBytes: number | null;
}

function toneForPhase(phase: ExportSummary["phase"]): string {
  if (phase === "error") {
    return "error";
  }
  if (phase === "done") {
    return "success";
  }
  if (phase === "cancelled") {
    return "muted";
  }
  return "info";
}

/** 导出卡片：目标文件名、导出按钮、进度/取消与结果状态。 */
export function ExportCard({
  suggestedName,
  hasSource,
  exportState,
  canExport,
  onExport,
  onCancel,
  supportsFileSystemAccess,
  outputBytes,
}: ExportCardProps) {
  const running = exportState.phase === "running";
  const percent = Math.round(exportState.progress * 100);

  return (
    <Card index="03" title="导出 SVG" badge="OUTPUT" accent>
      <p className="export-card__label">目标文件</p>
      <p className="export-target" title={suggestedName}>
        {hasSource ? suggestedName : "打开图片后自动命名"}
      </p>
      <p className="export-card__method">
        {supportsFileSystemAccess
          ? "导出时先选择保存位置；写入失败会退回浏览器下载。"
          : "当前浏览器不支持文件选择，将使用浏览器下载保存。"}
      </p>

      {running ? (
        <div className="export-progress">
          <div
            className="progress"
            role="progressbar"
            aria-label="SVG 导出进度"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          >
            <div className="progress__fill" style={{ width: `${percent}%` }} />
          </div>
          <div className="export-progress__row">
            <span className="export-progress__percent">{percent}%</span>
            <span className="export-progress__hint">正在 Worker 中生成 SVG…</span>
            <button type="button" className="button button--quiet button--small" onClick={onCancel}>
              取消
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="button button--export"
          onClick={onExport}
          disabled={!canExport}
          data-testid="pixel2svg-export"
        >
          {exportButtonLabel(hasSource, supportsFileSystemAccess)}
        </button>
      )}

      {exportState.phase !== "idle" && !running && exportState.message ? (
        <p className="export-status" data-tone={toneForPhase(exportState.phase)} role="status">
          {exportState.message}
          {exportState.byteLength !== null ? ` · ${formatBytes(exportState.byteLength)}` : ""}
          {exportState.elapsedMs !== null ? ` · ${formatElapsed(exportState.elapsedMs)}` : ""}
        </p>
      ) : null}

      {hasSource && outputBytes !== null && outputBytes >= 20 * 1024 * 1024 ? (
        <p className="export-warning">
          当前预览体积 {formatBytes(outputBytes)}
          {outputBytes >= 1024 * 1024 * 1024
            ? "，浏览器可能无法一次生成这么大的字符串；建议改用合并块或轮廓。"
            : "，生成和保存会花一些时间。"}
        </p>
      ) : null}

      <p className="export-note">
        {hasSource
          ? "纯本地生成 · 不上传图片 · 预览体积为当前输出的实际 SVG 字节数"
          : "纯本地生成 · 不上传图片 · 支持 PNG / JPEG / WebP / GIF / BMP"}
      </p>
    </Card>
  );
}
