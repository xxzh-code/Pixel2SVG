/**
 * 核心层可预期的错误类型。
 *
 * 所有错误都继承自 `Pixel2SvgError`，调用方可以只捕获基类，
 * 也可以按子类区分“裁剪为空”“颜色过多”“模式不受支持”“用户取消”等情况。
 */

/** 核心层所有可预期错误的基类。 */
export class Pixel2SvgError extends Error {
  override name = "Pixel2SvgError";

  constructor(message: string) {
    super(message);
  }
}

/** 位图尺寸或 RGBA 缓冲区不合法。 */
export class BitmapValidationError extends Pixel2SvgError {
  override name = "BitmapValidationError";
}

/** 裁剪区域为空或裁剪参数不合法。 */
export class CropError extends Pixel2SvgError {
  override name = "CropError";
}

/** 紧凑模式颜色数量超过上限。 */
export class CompactColorLimitError extends Pixel2SvgError {
  override name = "CompactColorLimitError";

  /** 触发上限时可见颜色的数量（上限 + 1）。 */
  readonly colorCount: number;

  /** 紧凑模式允许的颜色上限。 */
  readonly limit: number;

  constructor(colorCount: number, limit: number) {
    super(`颜色超过 ${limit} 种，紧凑路径模式不再划算（当前至少 ${colorCount} 种）。`);
    this.colorCount = colorCount;
    this.limit = limit;
  }
}

/** 未知或不支持的输出模式。 */
export class UnsupportedModeError extends Pixel2SvgError {
  override name = "UnsupportedModeError";

  readonly mode: string;

  constructor(mode: string) {
    super(
      `输出模式「${mode}」不受支持；当前支持 strict、compact、merged、outline。`,
    );
    this.mode = mode;
  }
}

/** 用户通过 `ExportHooks.shouldCancel()` 取消了导出。 */
export class ExportCancelled extends Pixel2SvgError {
  override name = "ExportCancelled";

  constructor(message = "导出已取消。") {
    super(message);
  }
}

/** 导出选项不合法。 */
export class InvalidExportOptionsError extends Pixel2SvgError {
  override name = "InvalidExportOptionsError";
}
