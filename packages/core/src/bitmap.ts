import { MAX_PIXELS } from "./constants";
import { BitmapValidationError } from "./errors";
import { basename } from "./path-name";
import { countAlpha } from "./stats";
import type { BitmapImage, BitmapRegion } from "./types";

/** 从内存 RGBA 构造位图时可以附带的信息。 */
export interface BitmapFromRgbaOptions {
  /** 用于 SVG `<title>` 的原始文件名或路径；保存时规范化为 basename。 */
  sourceName?: string;
  /** 原始格式，例如 "PNG"；保存时统一大写。 */
  format?: string;
  /** 动图帧数；默认 1。 */
  frames?: number;
  /** 如果数据来自裁剪区域，可以在这里记录原图坐标。 */
  region?: BitmapRegion;
}

/** 校验位图尺寸与 RGBA 缓冲区是否自洽。 */
export function assertValidBitmap(image: BitmapImage): void {
  if (!Number.isInteger(image.width) || image.width <= 0) {
    throw new BitmapValidationError("图像宽度必须是大于 0 的整数。");
  }
  if (!Number.isInteger(image.height) || image.height <= 0) {
    throw new BitmapValidationError("图像高度必须是大于 0 的整数。");
  }
  if (image.width * image.height > MAX_PIXELS) {
    throw new BitmapValidationError(
      `图像过大（${image.width} × ${image.height}），超出可处理范围。`,
    );
  }
  if (image.rgba.length !== image.width * image.height * 4) {
    throw new BitmapValidationError("RGBA 数据长度与图像尺寸不匹配。");
  }
}

/**
 * 从内存中的 RGBA 数据构造 `BitmapImage`（剪贴板、平台解码器、测试都走这里）。
 *
 * 行为对齐旧版 `bitmap_from_rgba`：校验尺寸与长度、复制一份 RGBA、
 * 并立即统计 alpha。复制可以保证后续调用方修改原始缓冲区不会破坏位图计数。
 */
export function bitmapFromRgba(
  width: number,
  height: number,
  rgba: Uint8Array,
  options: BitmapFromRgbaOptions = {},
): BitmapImage {
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
    throw new BitmapValidationError("图像尺寸无效。");
  }
  if (width * height > MAX_PIXELS) {
    throw new BitmapValidationError(`图像过大（${width} × ${height}），超出可处理范围。`);
  }
  if (rgba.length !== width * height * 4) {
    throw new BitmapValidationError("RGBA 数据长度与图像尺寸不匹配。");
  }

  const data = new Uint8Array(rgba);
  const { opaqueCount, translucentCount } = countAlpha(data);
  const frames =
    options.frames !== undefined && Number.isFinite(options.frames) && options.frames > 0
      ? Math.max(1, Math.trunc(options.frames))
      : 1;

  return {
    width,
    height,
    rgba: data,
    // 对齐 legacy bitmap_from_rgba：source 取 basename，format 统一大写。
    sourceName: basename(options.sourceName ?? "clipboard.png"),
    format: (options.format ?? "CLIPBOARD").toUpperCase(),
    frames,
    opaqueCount,
    translucentCount,
    ...(options.region ? { region: options.region } : {}),
  };
}
