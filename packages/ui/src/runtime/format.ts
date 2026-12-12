/** 界面数字格式化：与 legacy 的 `human_size` / 千分位统计保持一致。 */

/** 整数千分位；非法值显示破折号。 */
export function formatInteger(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  return Math.trunc(value).toLocaleString("en-US");
}

/**
 * 字节数展示，逐项对齐 legacy `human_size`。
 *
 * B 用整数，KB/MB/GB 保留一位小数，1024 进制。
 */
export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) {
    return "—";
  }
  let value = bytes;
  const units = ["B", "KB", "MB", "GB"] as const;
  for (const unit of units) {
    if (value < 1024 || unit === "GB") {
      if (unit === "B") {
        return `${Math.trunc(value)} B`;
      }
      return `${value.toFixed(1)} ${unit}`;
    }
    value /= 1024;
  }
  return `${value.toFixed(1)} GB`;
}

/**
 * 透明/半透明像素占比。
 *
 * 与 v1.5 相同的展示规则：0 显示 `0%`，≥10% 四舍五入为整数，其余保留一位小数。
 */
export function formatAlphaPercent(
  fullyOpaqueCount: number,
  totalPixels: number,
): string {
  if (!Number.isFinite(totalPixels) || totalPixels <= 0) {
    return "—";
  }
  const visible = Math.max(0, Math.min(totalPixels, fullyOpaqueCount));
  const ratio = ((totalPixels - visible) / totalPixels) * 100;
  if (ratio === 0) {
    return "0%";
  }
  if (ratio >= 10) {
    return `${Math.round(ratio)}%`;
  }
  return `${ratio.toFixed(1)}%`;
}

/** 图片 / SVG 尺寸。 */
export function formatDimensions(width: number, height: number): string {
  return `${formatInteger(width)} × ${formatInteger(height)}`;
}

/** 耗时展示：不到 1 秒保留 2 位，其余保留 1 位。 */
export function formatElapsed(milliseconds: number | null | undefined): string {
  if (milliseconds === null || milliseconds === undefined || !Number.isFinite(milliseconds)) {
    return "—";
  }
  const seconds = milliseconds / 1000;
  return seconds < 1 ? `${seconds.toFixed(2)} s` : `${seconds.toFixed(1)} s`;
}
