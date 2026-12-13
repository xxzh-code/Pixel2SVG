/** 像素 hover 的纯格式化函数，便于单元测试。 */

export interface PixelSample {
  red: number;
  green: number;
  blue: number;
  alpha: number;
}

function clampByte(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(255, Math.max(0, Math.round(value)));
}

function hexComponent(value: number): string {
  return clampByte(value).toString(16).padStart(2, "0").toUpperCase();
}

/** `#RRGGBB`（统一大写，便于和 SVG 输出对照）。 */
export function formatPixelHex(red: number, green: number, blue: number): string {
  return `#${hexComponent(red)}${hexComponent(green)}${hexComponent(blue)}`;
}

/** `A 255` 形式。 */
export function formatPixelAlpha(alpha: number): string {
  return `A ${clampByte(alpha)}`;
}

/** `12, 34` 形式。 */
export function formatPixelCoordinate(x: number, y: number): string {
  return `${Math.trunc(x)}, ${Math.trunc(y)}`;
}

/**
 * 该像素是否会被 Alpha 阈值忽略。
 *
 * 阈值 0 时只有 alpha=0 的像素本来就不可见，但不算“被阈值忽略”；
 * 阈值 >0 且 alpha ≤ 阈值时，core 会把它们变成完全透明。
 */
export function isAlphaIgnored(alpha: number, alphaThreshold: number): boolean {
  return alphaThreshold > 0 && alpha <= alphaThreshold;
}

export interface PixelDescription {
  hex: string;
  alphaText: string;
  coordinateText: string;
  ignored: boolean;
  transparent: boolean;
}

/** 组合 hover 展示字段。 */
export function describePixel(
  sample: PixelSample,
  x: number,
  y: number,
  alphaThreshold: number,
): PixelDescription {
  const alpha = clampByte(sample.alpha);
  return {
    hex: formatPixelHex(sample.red, sample.green, sample.blue),
    alphaText: formatPixelAlpha(alpha),
    coordinateText: formatPixelCoordinate(x, y),
    ignored: isAlphaIgnored(alpha, alphaThreshold),
    transparent: alpha === 0,
  };
}
