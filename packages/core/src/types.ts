/**
 * 解码后的位图模型。
 *
 * 约定：
 * - RGBA，非预乘 alpha，sRGB 数值；
 * - 坐标原点在左上角；
 * - `rgba.length === width * height * 4`；
 * - `alpha === 0` 的像素不生成图形，`0 < alpha < 255` 使用 `fill-opacity` 保留透明度。
 */
export interface BitmapImage {
  width: number;
  height: number;
  rgba: Uint8Array;
  sourceName: string;
  /** 原始格式，例如 "PNG" / "JPEG"。 */
  format: string;
  /** 动图帧数；静态图为 1。 */
  frames: number;
  opaqueCount: number;
  translucentCount: number;
}

/** 四种 SVG 输出模式。 */
export type PixelMode = "strict" | "compact" | "merged" | "outline";

/** 全部输出模式，顺序与 UI 中的展示顺序一致。 */
export const PIXEL_MODES = [
  "strict",
  "compact",
  "merged",
  "outline",
] as const satisfies readonly PixelMode[];

/** 判断任意字符串是否为合法的输出模式。 */
export function isPixelMode(value: string): value is PixelMode {
  return (PIXEL_MODES as readonly string[]).includes(value);
}

/**
 * 一次导出的选项。
 *
 * 取值范围来自 v1.5 行为：`tolerance` 为 0–100，`alphaThreshold` 为 0–254，
 * `scale` 只改变 SVG 根节点的显示尺寸，不改变 1:1 像素坐标。
 */
export interface ExportOptions {
  mode: PixelMode;
  tolerance: number;
  alphaThreshold: number;
  scale: number;
  crop?: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}
