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
import { throwIfCancelled } from "./progress";
import { renderCompactSvg } from "./svg/compact";
import { renderMergedSvg } from "./svg/merged";
import { renderOutlineSvg } from "./svg/outline";
import { renderStrictSvg } from "./svg/strict";
import { isSvgExportMode } from "./svg/types";
import type { SvgExportMode, SvgRenderContext, SvgRenderResult } from "./svg/types";
import type {
  BitmapImage,
  ExportHooks,
  ExportOptions,
  SvgExportResult,
} from "./types";

/**
 * 已实现模式的渲染函数表。
 *
 * 后续增加新模式时必须同时扩展 `SvgExportMode` 与这个 Record，
 * TypeScript 会强制补全，不会出现“新模式被当成其他模式处理”的静默错误。
 */
const RENDERERS: Record<SvgExportMode, (context: SvgRenderContext) => SvgRenderResult> = {
  strict: renderStrictSvg,
  compact: renderCompactSvg,
  merged: renderMergedSvg,
  outline: renderOutlineSvg,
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
 * `hooks` 提供纯函数形式的进度与取消能力：
 * - `onProgress(done, total)` 的 total 随模式变化（strict/merged 为行数，
 *   compact 为 `height + opaqueCount`，outline 为可见像素数）；
 * - `shouldCancel()` 返回 true 时抛 `ExportCancelled`，不会返回部分结果。
 *
 * 不依赖 DOM `AbortSignal`，Phase 3 的 Worker 可以在平台层把消息转成这两个函数。
 */
export function exportSvg(
  image: BitmapImage,
  options: ExportOptions,
  hooks: ExportHooks = {},
): SvgExportResult {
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

  throwIfCancelled(hooks);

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

  const rendered = RENDERERS[options.mode]({
    image: working,
    scale: options.scale,
    tolerance: options.tolerance,
    hooks,
  });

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
