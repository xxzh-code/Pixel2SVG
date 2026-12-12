import { PIXEL_MODES, isPixelMode } from "../types";
import type { BitmapImage, ExportHooks, PixelMode } from "../types";

/**
 * 已实现的 SVG 输出模式。
 *
 * 四种模式均已实现；保留这个别名是为了让渲染分派 (`RENDERERS`) 与 UI 的
 * `PixelMode` 解耦，后续若拆分模式可以在这一层收窄。
 */
export type SvgExportMode = PixelMode;

/** 当前已实现的输出模式，顺序与 UI 展示顺序一致。 */
export const SVG_EXPORT_MODES = PIXEL_MODES;

/** 判断某个输出模式是否已经实现。 */
export function isSvgExportMode(mode: PixelMode): mode is SvgExportMode {
  return isPixelMode(mode);
}

/** strict / compact / merged / outline 渲染器的统一返回值。 */
export interface SvgRenderResult {
  svg: string;
  /** merged 为矩形数、outline 为区域数、strict 为 1×1 rect 数、compact 为子路径数。 */
  rectCount: number;
  /** compact 的颜色 path 数；其他模式为 0。 */
  colorPaths: number;
}

/** 渲染器共享上下文。 */
export interface SvgRenderContext {
  image: BitmapImage;
  scale: number;
  tolerance: number;
  hooks: ExportHooks;
}
