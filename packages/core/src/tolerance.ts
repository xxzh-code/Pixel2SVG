import { MAX_TOLERANCE } from "./constants";
import { InvalidExportOptionsError } from "./errors";

/**
 * 把容差归一化到产品范围 0–100（截断小数）。
 *
 * legacy 内部允许 0–255；v2 的产品选项是 0–100，merged/outline 的公开
 * iterator 也使用同一范围，避免选项校验与算法函数不一致。
 */
export function normalizeTolerance(tolerance: number): number {
  if (!Number.isFinite(tolerance)) {
    throw new InvalidExportOptionsError("容差必须是有限数字。");
  }
  return Math.max(0, Math.min(MAX_TOLERANCE, Math.trunc(tolerance)));
}

/** 判断两个 RGBA 颜色的四个通道差值是否都不超过容差。 */
export function withinRgbaTolerance(
  red: number,
  green: number,
  blue: number,
  alpha: number,
  otherRed: number,
  otherGreen: number,
  otherBlue: number,
  otherAlpha: number,
  tolerance: number,
): boolean {
  return (
    Math.abs(red - otherRed) <= tolerance &&
    Math.abs(green - otherGreen) <= tolerance &&
    Math.abs(blue - otherBlue) <= tolerance &&
    Math.abs(alpha - otherAlpha) <= tolerance
  );
}
