import { assertValidBitmap } from "./bitmap";
import { MAX_COMPACT_COLORS } from "./constants";
import { CompactColorLimitError } from "./errors";
import { reportProgress, throwIfCancelled } from "./progress";
import type { BitmapImage, ExportHooks } from "./types";

/** 一种可见 RGBA 颜色。 */
export interface RgbaColor {
  red: number;
  green: number;
  blue: number;
  alpha: number;
}

/** 紧凑模式中一种颜色及其全部像素位置（y * width + x，按扫描顺序）。 */
export interface CompactColorGroup extends RgbaColor {
  /** 打包后的 RGBA 键，等于 `red << 24 | green << 16 | blue << 8 | alpha` 的无符号值。 */
  key: number;
  positions: Uint32Array;
}

const RED_WEIGHT = 16_777_216; // 1 << 24
const GREEN_WEIGHT = 65_536; // 1 << 16
const BLUE_WEIGHT = 256; // 1 << 8

/**
 * 把 RGBA 打包成 0..2^32-1 的整数键。
 *
 * 使用算术而不是位运算，避免 JavaScript 32 位有符号整数让 `red >= 128` 的颜色变负，
 * 从而保证颜色键的排序与旧版 Python 的 `(r << 24) | ...` 无符号值一致。
 */
export function rgbaToColorKey(red: number, green: number, blue: number, alpha: number): number {
  return red * RED_WEIGHT + green * GREEN_WEIGHT + blue * BLUE_WEIGHT + alpha;
}

/** 把颜色键拆回 RGBA。 */
export function colorKeyToRgba(key: number): RgbaColor {
  const red = Math.floor(key / RED_WEIGHT);
  const green = Math.floor((key % RED_WEIGHT) / GREEN_WEIGHT);
  const blue = Math.floor((key % GREEN_WEIGHT) / BLUE_WEIGHT);
  const alpha = key % BLUE_WEIGHT;
  return { red, green, blue, alpha };
}

function normalizeColorLimit(limit: number, fallback: number): number {
  if (!Number.isFinite(limit)) {
    return fallback;
  }
  return Math.max(1, Math.trunc(limit));
}

/**
 * 统计非透明像素的颜色数（RGBA 完全相同算一种）。
 *
 * 超过 `limit` 时返回 `null`，等价于旧版 `count_visible_colors` 的纯 Python 分支。
 * 默认上限是 `MAX_COMPACT_COLORS + 1`：恰好 2048 色仍然可用，2049 色返回 null。
 */
export function countVisibleColors(
  image: BitmapImage,
  limit: number = MAX_COMPACT_COLORS + 1,
): number | null {
  assertValidBitmap(image);

  const maximum = normalizeColorLimit(limit, MAX_COMPACT_COLORS + 1);
  const seen = new Set<number>();
  const rgba = image.rgba;

  for (let offset = 0; offset < rgba.length; offset += 4) {
    const alpha = rgba[offset + 3]!;
    if (alpha === 0) {
      continue;
    }
    const key = rgbaToColorKey(rgba[offset]!, rgba[offset + 1]!, rgba[offset + 2]!, alpha);
    seen.add(key);
    if (seen.size > maximum) {
      return null;
    }
  }

  return seen.size;
}

/**
 * 按 RGBA 分组收集全部可见像素位置，供 compact 模式生成 path。
 *
 * 第一遍统计颜色数并在超过 `limit` 时立即抛 `CompactColorLimitError`（与旧版
 * `_collect_compact_positions` 一致）；第二遍按扫描顺序填充 `Uint32Array` 位置。
 * 返回的组按颜色键升序排列，保证 path 顺序稳定且与旧版一致。
 *
 * 传入 `hooks` 时，第一遍按 legacy 节奏（每 8 行或最后一行）报告
 * `(y + 1, height + opaqueCount)` 进度，并在每行检查取消。
 */
export function collectCompactColorGroups(
  image: BitmapImage,
  limit: number = MAX_COMPACT_COLORS,
  hooks: ExportHooks = {},
): CompactColorGroup[] {
  assertValidBitmap(image);

  const maximum = normalizeColorLimit(limit, MAX_COMPACT_COLORS);
  const rgba = image.rgba;
  const width = image.width;
  const height = image.height;
  const total = height + image.opaqueCount;
  const counts = new Map<number, number>();

  throwIfCancelled(hooks);

  for (let y = 0; y < height; y += 1) {
    throwIfCancelled(hooks);
    const rowStart = y * width * 4;

    for (let x = 0; x < width; x += 1) {
      const offset = rowStart + x * 4;
      const alpha = rgba[offset + 3]!;
      if (alpha === 0) {
        continue;
      }
      const key = rgbaToColorKey(rgba[offset]!, rgba[offset + 1]!, rgba[offset + 2]!, alpha);
      const nextCount = (counts.get(key) ?? 0) + 1;
      if (nextCount === 1 && counts.size >= maximum) {
        throw new CompactColorLimitError(maximum + 1, maximum);
      }
      counts.set(key, nextCount);
    }

    if (y % 8 === 0 || y + 1 === height) {
      reportProgress(hooks, y + 1, total);
    }
  }

  const keys = [...counts.keys()].sort((first, second) => first - second);
  const groups = keys.map((key) => ({
    key,
    ...colorKeyToRgba(key),
    positions: new Uint32Array(counts.get(key)!),
  }));
  const groupsByKey = new Map(groups.map((group) => [group.key, group]));
  const cursors = new Map<number, number>();

  for (let y = 0; y < height; y += 1) {
    throwIfCancelled(hooks);
    const rowStart = y * width * 4;

    for (let x = 0; x < width; x += 1) {
      const offset = rowStart + x * 4;
      const alpha = rgba[offset + 3]!;
      if (alpha === 0) {
        continue;
      }
      const key = rgbaToColorKey(rgba[offset]!, rgba[offset + 1]!, rgba[offset + 2]!, alpha);
      const group = groupsByKey.get(key)!;
      const cursor = cursors.get(key) ?? 0;
      group.positions[cursor] = y * width + x;
      cursors.set(key, cursor + 1);
    }
  }

  return groups;
}
