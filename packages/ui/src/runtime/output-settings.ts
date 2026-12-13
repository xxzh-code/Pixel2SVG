import {
  isPixelMode,
  MAX_ALPHA_THRESHOLD,
  MAX_SCALE,
  MAX_TOLERANCE,
  MIN_SCALE,
} from "@pixel2svg/core";
import type { PixelMode } from "@pixel2svg/core";

import { cropKey } from "./crop";
import type { CropRegion } from "../types";

/** Web 输出规则（持久化到 localStorage）。 */
export interface OutputSettings {
  mode: PixelMode;
  /** 0–100；strict/compact 不使用。 */
  tolerance: number;
  /** 0–254；alpha ≤ 阈值的像素视为透明。 */
  alphaThreshold: number;
  /** 1–100；只影响 SVG 根节点显示尺寸。 */
  scale: number;
  /** 是否在预览画布上绘制像素网格。 */
  grid: boolean;
}

export const DEFAULT_OUTPUT_SETTINGS: Readonly<OutputSettings> = Object.freeze({
  mode: "strict",
  tolerance: 0,
  alphaThreshold: 0,
  scale: 1,
  grid: true,
});

/** 导出选项（与 core 的 ExportOptions 对齐，可选裁剪）。 */
export interface ExportRequestOptions {
  mode: PixelMode;
  tolerance: number;
  alphaThreshold: number;
  scale: number;
  crop?: CropRegion;
}

/** Web 的预览选项：与导出相同的几何/颜色选项，但 display scale 固定为 1。 */
export type PreviewRequestOptions = Omit<ExportRequestOptions, "scale">;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clampInteger(value: unknown, minimum: number, maximum: number, fallback: number): number {
  const numeric =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value)
        : Number.NaN;
  if (!Number.isFinite(numeric)) {
    return fallback;
  }
  return Math.min(maximum, Math.max(minimum, Math.trunc(numeric)));
}

/**
 * 把 localStorage / 旧版设置里的任意值归一化为合法输出规则。
 *
 * 容错策略与 v1.5 一致：非法 mode 回到 strict，数值越界截断，
 * 缺失字段用默认值。同时兼容旧键名 `alpha_threshold`。
 */
export function normalizeOutputSettings(raw: unknown): OutputSettings {
  const record = isRecord(raw) ? raw : {};
  const mode: PixelMode =
    typeof record.mode === "string" && isPixelMode(record.mode)
      ? record.mode
      : DEFAULT_OUTPUT_SETTINGS.mode;

  return {
    mode,
    tolerance: clampInteger(
      record.tolerance,
      0,
      MAX_TOLERANCE,
      DEFAULT_OUTPUT_SETTINGS.tolerance,
    ),
    alphaThreshold: clampInteger(
      record.alphaThreshold ?? record.alpha_threshold,
      0,
      MAX_ALPHA_THRESHOLD,
      DEFAULT_OUTPUT_SETTINGS.alphaThreshold,
    ),
    scale: clampInteger(
      record.scale,
      MIN_SCALE,
      MAX_SCALE,
      DEFAULT_OUTPUT_SETTINGS.scale,
    ),
    grid:
      typeof record.grid === "boolean" ? record.grid : DEFAULT_OUTPUT_SETTINGS.grid,
  };
}

/** 写回 localStorage 的纯数据（键名与 legacy settings.json 保持接近）。 */
export function toSettingsRecord(settings: OutputSettings): Record<string, unknown> {
  return {
    mode: settings.mode,
    tolerance: settings.tolerance,
    alphaThreshold: settings.alphaThreshold,
    scale: settings.scale,
    grid: settings.grid,
  };
}

/**
 * 把界面设置转换为 core 导出选项。
 *
 * 与 v1.5 一致：strict/compact 不使用容差，导出时强制为 0，避免把界面上的
 * 残留容差误传给核心；merged/outline 才携带容差。
 */
export function buildExportOptions(
  settings: OutputSettings,
  crop: CropRegion | null = null,
): ExportRequestOptions {
  const usesTolerance = settings.mode === "merged" || settings.mode === "outline";
  return {
    mode: settings.mode,
    tolerance: usesTolerance ? settings.tolerance : 0,
    alphaThreshold: settings.alphaThreshold,
    scale: settings.scale,
    ...(crop ? { crop } : {}),
  };
}

/** 判断设置中的容差是否对当前模式生效。 */
export function modeUsesTolerance(mode: PixelMode): boolean {
  return mode === "merged" || mode === "outline";
}

/**
 * 预览请求选项。
 *
 * 与导出共用同一份 mode/tolerance/alphaThreshold/crop；只去掉 scale，
 * Worker 内固定以 scale=1 生成 SVG，几何与导出完全一致。
 */
export function buildPreviewOptions(
  settings: OutputSettings,
  crop: CropRegion | null = null,
): PreviewRequestOptions {
  const options = buildExportOptions(settings, crop);
  return {
    mode: options.mode,
    tolerance: options.tolerance,
    alphaThreshold: options.alphaThreshold,
    ...(options.crop ? { crop: options.crop } : {}),
  };
}

/**
 * 统计结果的缓存键。
 *
 * 包含真正影响统计的字段（模式、有效容差、Alpha 阈值、裁剪选区）；
 * 缩放和网格只影响显示，不触发重新统计。
 */
export function measureRequestKey(
  settings: OutputSettings,
  crop: CropRegion | null = null,
): string {
  const options = buildExportOptions(settings, crop);
  return `${options.mode}|${options.tolerance}|${options.alphaThreshold}|${cropKey(crop)}`;
}
