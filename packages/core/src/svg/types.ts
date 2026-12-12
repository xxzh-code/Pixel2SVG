import type { PixelMode } from "../types";

/**
 * Phase 1A 已实现的 SVG 输出模式。
 *
 * 后续实现 merged / outline 时只需扩展这个联合类型，
 * `exportSvg` 中的渲染分派会由 TypeScript 强制补全。
 */
export type SvgExportMode = Extract<PixelMode, "strict" | "compact">;

/** 当前已实现的输出模式，顺序与 UI 展示顺序一致。 */
export const SVG_EXPORT_MODES = ["strict", "compact"] as const satisfies readonly SvgExportMode[];

/** 判断某个输出模式是否已经实现。 */
export function isSvgExportMode(mode: PixelMode): mode is SvgExportMode {
  return (SVG_EXPORT_MODES as readonly string[]).includes(mode);
}
