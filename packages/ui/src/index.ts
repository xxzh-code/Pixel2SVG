export { AppHeader } from "./components/AppHeader";
export type { AppHeaderProps } from "./components/AppHeader";
export { Card } from "./components/Card";
export type { CardProps } from "./components/Card";
export { ExportCard } from "./components/ExportCard";
export type { ExportCardProps } from "./components/ExportCard";
export { ModeSelector } from "./components/ModeSelector";
export type { ModeSelectorProps } from "./components/ModeSelector";
export { OutputRules } from "./components/OutputRules";
export type { OutputRulesProps } from "./components/OutputRules";
export { PreviewCanvas } from "./components/PreviewCanvas";
export type { PreviewCanvasProps } from "./components/PreviewCanvas";
export { SourceCard } from "./components/SourceCard";
export type { SourceCardProps } from "./components/SourceCard";
export { StatsPanel } from "./components/StatsPanel";
export type { StatsPanelProps } from "./components/StatsPanel";

export type {
  CropRegion,
  ExportSummary,
  OutputStats,
  SourceImageSummary,
} from "./types";
export {
  cropKey,
  cropSizeLabel,
  effectiveImageSize,
  imageRectToScreen,
  normalizeCropRegion,
  previewOutputRect,
  screenPointToImagePoint,
} from "./runtime/crop";
export type { ImagePoint, ViewTransform } from "./runtime/crop";
export {
  describePixel,
  formatPixelAlpha,
  formatPixelCoordinate,
  formatPixelHex,
  isAlphaIgnored,
} from "./runtime/pixels";
export type { PixelDescription, PixelSample } from "./runtime/pixels";
export { countsFromStats } from "./runtime/counts";
export type { EffectiveCounts } from "./runtime/counts";

export { exportButtonLabel } from "./runtime/labels";
export { canUseFastPreview } from "./runtime/preview-policy";
export { previewStatusLabel } from "./runtime/preview-status";
export type { PreviewStatus } from "./runtime/preview-status";
export { outputShapeCount } from "./runtime/stats";
export type { SvgShapeCounts } from "./runtime/stats";
export { formatAlphaPercent, formatBytes, formatDimensions, formatElapsed, formatInteger } from "./runtime/format";
export { MODE_META, describeMode } from "./runtime/modes";
export type { ModeMeta } from "./runtime/modes";
export {
  buildExportOptions,
  buildPreviewOptions,
  DEFAULT_OUTPUT_SETTINGS,
  statsRequestKey,
  modeUsesTolerance,
  normalizeOutputSettings,
  toSettingsRecord,
} from "./runtime/output-settings";
export type {
  ExportRequestOptions,
  OutputSettings,
  PreviewRequestOptions,
} from "./runtime/output-settings";
