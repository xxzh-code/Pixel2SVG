export { PIXEL_MODES, isPixelMode } from "./types";
export type {
  BitmapImage,
  BitmapRegion,
  ExportHooks,
  ExportOptions,
  PixelMode,
  SvgExportResult,
} from "./types";

export {
  MAX_ALPHA_THRESHOLD,
  MAX_COMPACT_COLORS,
  MAX_PIXELS,
  MAX_SCALE,
  MAX_TOLERANCE,
  MIN_SCALE,
} from "./constants";

export {
  BitmapValidationError,
  CompactColorLimitError,
  CropError,
  ExportCancelled,
  InvalidExportOptionsError,
  Pixel2SvgError,
  UnsupportedModeError,
} from "./errors";

export { assertValidBitmap, bitmapFromRgba } from "./bitmap";
export type { BitmapFromRgbaOptions } from "./bitmap";

export { countAlpha, getAlphaStats } from "./stats";
export type { AlphaCounts, AlphaStats } from "./stats";

export { applyAlphaThreshold, normalizeAlphaThreshold } from "./alpha";
export { cropBitmap } from "./crop";
export {
  collectCompactColorGroups,
  colorKeyToRgba,
  countVisibleColors,
  rgbaToColorKey,
} from "./colors";
export type { CompactColorGroup, RgbaColor } from "./colors";

export { exportSvg } from "./export";

export {
  countMergedRectangles,
  iterMergedRectangles,
} from "./svg/merged";
export type { MergedRectangle } from "./svg/merged";

export {
  iterOutlineRegions,
  measureOutlineRegions,
} from "./svg/outline";
export type { OutlineMeasure, OutlineRegion } from "./svg/outline";

export { escapeXml } from "./svg/escape";
export { formatOpacity } from "./svg/opacity";
export { SVG_EXPORT_MODES, isSvgExportMode } from "./svg/types";
export type { SvgExportMode } from "./svg/types";
