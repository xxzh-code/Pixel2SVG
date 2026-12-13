import type { CropRegion } from "../types";

/** 预览的视图变换（CSS 像素坐标系）。 */
export interface ViewTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
}

export interface ImagePoint {
  x: number;
  y: number;
}

/**
 * 把预览舞台内的 CSS 坐标映射到原图像素坐标。
 *
 * 返回浮点坐标且不做 clamp；hover 用它判断是否在图像内，裁剪用它取边界后归一化。
 */
export function screenPointToImagePoint(
  stageX: number,
  stageY: number,
  view: ViewTransform,
): ImagePoint {
  if (!Number.isFinite(view.scale) || view.scale <= 0) {
    return { x: Number.NaN, y: Number.NaN };
  }
  return {
    x: (stageX - view.offsetX) / view.scale,
    y: (stageY - view.offsetY) / view.scale,
  };
}

/** 把原图像素矩形映射回预览舞台的 CSS 矩形。 */
export function imageRectToScreen(
  rect: CropRegion,
  view: ViewTransform,
): { left: number; top: number; width: number; height: number } {
  return {
    left: view.offsetX + rect.x * view.scale,
    top: view.offsetY + rect.y * view.scale,
    width: rect.width * view.scale,
    height: rect.height * view.scale,
  };
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

/**
 * 归一化一次拖拽得到的裁剪选区。
 *
 * - 输入是原图浮点坐标，输出是整数像素、半开区间；
 * - 自动处理从右往左/从下往上的拖拽；
 * - clamp 到图像内；四舍五入后宽或高小于 1（点击而非拖拽）返回 null。
 */
export function normalizeCropRegion(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  imageWidth: number,
  imageHeight: number,
): CropRegion | null {
  if (
    !Number.isFinite(startX) ||
    !Number.isFinite(startY) ||
    !Number.isFinite(endX) ||
    !Number.isFinite(endY) ||
    !Number.isInteger(imageWidth) ||
    !Number.isInteger(imageHeight) ||
    imageWidth <= 0 ||
    imageHeight <= 0
  ) {
    return null;
  }

  const x1 = clamp(Math.round(startX), 0, imageWidth);
  const y1 = clamp(Math.round(startY), 0, imageHeight);
  const x2 = clamp(Math.round(endX), 0, imageWidth);
  const y2 = clamp(Math.round(endY), 0, imageHeight);

  const width = Math.abs(x2 - x1);
  const height = Math.abs(y2 - y1);
  if (width < 1 || height < 1) {
    return null;
  }
  return {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    width,
    height,
  };
}

/** 统计/导出缓存的裁剪 key；无裁剪时返回 "full"。 */
export function cropKey(crop: CropRegion | null | undefined): string {
  if (!crop) {
    return "full";
  }
  return `${crop.x},${crop.y},${crop.width},${crop.height}`;
}

/** 选区尺寸文案，例如 "48 × 36 px"。 */
export function cropSizeLabel(crop: CropRegion): string {
  return `${crop.width} × ${crop.height} px`;
}

/** 当前输出的有效图像尺寸（裁剪后，未乘显示倍数）。 */
export function effectiveImageSize(
  sourceWidth: number,
  sourceHeight: number,
  crop: CropRegion | null,
): { width: number; height: number } {
  if (!crop) {
    return { width: sourceWidth, height: sourceHeight };
  }
  return { width: crop.width, height: crop.height };
}

/**
 * 预览输出位图在“原图坐标空间”中的绘制矩形。
 *
 * 无裁剪时覆盖整图；有裁剪时放在 crop 的 x/y，尺寸为输出位图尺寸。
 */
export function previewOutputRect(
  crop: CropRegion | null,
  imageWidth: number,
  imageHeight: number,
): CropRegion {
  if (!crop) {
    return { x: 0, y: 0, width: imageWidth, height: imageHeight };
  }
  return { ...crop };
}
