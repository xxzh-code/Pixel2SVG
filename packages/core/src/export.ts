import { applyAlphaThreshold } from "./alpha";
import { assertValidBitmap } from "./bitmap";
import {
  MAX_ALPHA_THRESHOLD,
  MAX_SCALE,
  MAX_TOLERANCE,
  MIN_SCALE,
} from "./constants";
import { cropBitmap } from "./crop";
import { InvalidExportOptionsError, UnsupportedModeError } from "./errors";
import { renderCompactSvg } from "./svg/compact";
import { renderStrictSvg } from "./svg/strict";
import type { SvgRenderResult } from "./svg/strict";
import { isSvgExportMode } from "./svg/types";
import type { SvgExportMode } from "./svg/types";
import type { BitmapImage, ExportOptions, SvgExportResult } from "./types";

/**
 * 已实现模式的渲染函数表。
 *
 * 后续增加 merged / outline 时必须同时扩展 `SvgExportMode` 与这个 Record，
 * TypeScript 会强制补全，不会出现“新模式被当成 compact 处理”的静默错误。
 */
const RENDERERS: Record<
  SvgExportMode,
  (image: BitmapImage, scale: number) => SvgRenderResult
> = {
  strict: renderStrictSvg,
  compact: renderCompactSvg,
};

function assertIntegerInRange(
  name: string,
  value: number,
  minimum: number,
  maximum: number,
): void {
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new InvalidExportOptionsError(
      `${name} 必须是 ${minimum} 到 ${maximum} 之间的整数。`,
    );
  }
}

/**
 * 把位图导出为 SVG 字符串。
 *
 * 处理顺序对齐旧版：裁剪 -> alpha 阈值 -> 按模式生成。`scale` 只改变根节点
 * 的显示宽高，不改变 1:1 像素坐标与 `viewBox`。
 *
 * Phase 1A 只实现 strict / compact；merged / outline 会抛
 * `UnsupportedModeError`，调用方可以据此提示用户。
 */
export function exportSvg(image: BitmapImage, options: ExportOptions): SvgExportResult {
  assertValidBitmap(image);

  if (!isSvgExportMode(options.mode)) {
    throw new UnsupportedModeError(options.mode);
  }
  assertIntegerInRange("scale", options.scale, MIN_SCALE, MAX_SCALE);
  assertIntegerInRange("tolerance", options.tolerance, 0, MAX_TOLERANCE);
  assertIntegerInRange("alphaThreshold", options.alphaThreshold, 0, MAX_ALPHA_THRESHOLD);

  if (options.crop) {
    const values = [options.crop.x, options.crop.y, options.crop.width, options.crop.height];
    if (!values.every(Number.isFinite)) {
      throw new InvalidExportOptionsError("裁剪参数必须是有限数字。");
    }
  }

  let working = image;
  if (options.crop) {
    working = cropBitmap(
      working,
      options.crop.x,
      options.crop.y,
      options.crop.width,
      options.crop.height,
    );
  }
  if (options.alphaThreshold > 0) {
    working = applyAlphaThreshold(working, options.alphaThreshold);
  }

  const rendered = RENDERERS[options.mode](working, options.scale);

  const result: SvgExportResult = {
    svg: rendered.svg,
    mode: options.mode,
    rectCount: rendered.rectCount,
    colorPaths: rendered.colorPaths,
    width: working.width,
    height: working.height,
    displayWidth: working.width * options.scale,
    displayHeight: working.height * options.scale,
  };

  if (working.region) {
    result.region = working.region;
  }

  return result;
}
