import { assertValidBitmap } from "../bitmap";
import { reportProgress, throwIfCancelled } from "../progress";
import { normalizeTolerance, withinRgbaTolerance } from "../tolerance";
import type { BitmapImage, ExportHooks } from "../types";
import { toHexColor } from "./color";
import { buildSvgHeader, SVG_DOCUMENT_FOOTER } from "./document";
import { formatOpacity } from "./opacity";
import type { SvgRenderContext, SvgRenderResult } from "./types";

/** 一个合并后的矩形（宽高可以大于 1）。 */
export interface MergedRectangle {
  x: number;
  y: number;
  width: number;
  height: number;
  red: number;
  green: number;
  blue: number;
  alpha: number;
  /** 矩形底边（y + height），对齐 legacy 的进度语义。 */
  yEnd: number;
}

interface ActiveRectangle {
  start: number;
  end: number;
  yStart: number;
  red: number;
  green: number;
  blue: number;
  alpha: number;
}

interface Run {
  start: number;
  end: number;
  red: number;
  green: number;
  blue: number;
  alpha: number;
}

/**
 * 按行合并相邻近似色像素，生成更大的矩形。
 *
 * 行为对齐 legacy `iter_merged_rectangles`：
 * - 容差对 RGBA 四个通道分别生效，0 表示只合并完全同色像素；
 * - 每行先做水平游程，再与上一行 x 范围相同的矩形纵向合并；
 * - 透明像素不进入矩形，并会切断水平游程；
 * - 返回顺序与 legacy 的 dict 插入顺序一致（用 Map 保持插入顺序）。
 */
export function* iterMergedRectangles(
  image: BitmapImage,
  tolerance = 0,
  hooks: ExportHooks = {},
): Generator<MergedRectangle> {
  assertValidBitmap(image);

  const normalizedTolerance = normalizeTolerance(tolerance);
  const width = image.width;
  const height = image.height;
  const rgba = image.rgba;
  let active = new Map<string, ActiveRectangle>();

  throwIfCancelled(hooks);

  for (let y = 0; y < height; y += 1) {
    throwIfCancelled(hooks);
    const rowStart = y * width * 4;
    const runs: Run[] = [];

    let x = 0;
    while (x < width) {
      let offset = rowStart + x * 4;
      const alpha = rgba[offset + 3]!;
      if (alpha === 0) {
        x += 1;
        continue;
      }

      const red = rgba[offset]!;
      const green = rgba[offset + 1]!;
      const blue = rgba[offset + 2]!;
      const start = x;
      x += 1;

      while (x < width) {
        offset = rowStart + x * 4;
        const nextAlpha = rgba[offset + 3]!;
        if (nextAlpha === 0) {
          break;
        }
        if (
          withinRgbaTolerance(
            red,
            green,
            blue,
            alpha,
            rgba[offset]!,
            rgba[offset + 1]!,
            rgba[offset + 2]!,
            nextAlpha,
            normalizedTolerance,
          )
        ) {
          x += 1;
        } else {
          break;
        }
      }

      runs.push({ start, end: x, red, green, blue, alpha });
    }

    const nextActive = new Map<string, ActiveRectangle>();

    for (const run of runs) {
      const key = `${run.start},${run.end}`;
      const previous = active.get(key);
      active.delete(key);

      if (
        previous !== undefined &&
        withinRgbaTolerance(
          run.red,
          run.green,
          run.blue,
          run.alpha,
          previous.red,
          previous.green,
          previous.blue,
          previous.alpha,
          normalizedTolerance,
        )
      ) {
        nextActive.set(key, previous);
        continue;
      }

      if (previous !== undefined) {
        yield {
          x: previous.start,
          y: previous.yStart,
          width: previous.end - previous.start,
          height: y - previous.yStart,
          red: previous.red,
          green: previous.green,
          blue: previous.blue,
          alpha: previous.alpha,
          yEnd: y,
        };
      }

      nextActive.set(key, {
        start: run.start,
        end: run.end,
        yStart: y,
        red: run.red,
        green: run.green,
        blue: run.blue,
        alpha: run.alpha,
      });
    }

    // 上一行存在、但这一行没有同 x 范围的矩形：在这里收尾。
    for (const previous of active.values()) {
      yield {
        x: previous.start,
        y: previous.yStart,
        width: previous.end - previous.start,
        height: y - previous.yStart,
        red: previous.red,
        green: previous.green,
        blue: previous.blue,
        alpha: previous.alpha,
        yEnd: y,
      };
    }

    active = nextActive;
  }

  for (const previous of active.values()) {
    yield {
      x: previous.start,
      y: previous.yStart,
      width: previous.end - previous.start,
      height: height - previous.yStart,
      red: previous.red,
      green: previous.green,
      blue: previous.blue,
      alpha: previous.alpha,
      yEnd: height,
    };
  }
}

/** 统计合并后的矩形数量（界面估算用）。 */
export function countMergedRectangles(image: BitmapImage, tolerance = 0): number {
  let count = 0;
  for (const _rectangle of iterMergedRectangles(image, tolerance)) {
    count += 1;
  }
  return count;
}

/**
 * 合并块模式：相邻近似色合并为矩形，输出 width/height 可能大于 1 的 `<rect>`。
 *
 * 进度按 legacy 的 `yEnd`：每覆盖到新的行就报告 `(yEnd, height)`，最后补齐到
 * `(height, height)`。每 256 个矩形检查一次取消。
 */
export function renderMergedSvg(context: SvgRenderContext): SvgRenderResult {
  const { image, scale, tolerance, hooks } = context;
  const lines: string[] = [buildSvgHeader(image, "merged", scale, tolerance)];
  const height = image.height;
  let rectCount = 0;
  let lastProgress = 0;
  let sinceCancelCheck = 0;

  throwIfCancelled(hooks);

  for (const rectangle of iterMergedRectangles(image, tolerance, hooks)) {
    sinceCancelCheck += 1;
    if (sinceCancelCheck >= 256) {
      sinceCancelCheck = 0;
      throwIfCancelled(hooks);
    }

    const color = toHexColor(rectangle.red, rectangle.green, rectangle.blue);
    if (rectangle.alpha === 255) {
      lines.push(
        `    <rect x="${rectangle.x}" y="${rectangle.y}" ` +
          `width="${rectangle.width}" height="${rectangle.height}" fill="${color}"/>\n`,
      );
    } else {
      lines.push(
        `    <rect x="${rectangle.x}" y="${rectangle.y}" ` +
          `width="${rectangle.width}" height="${rectangle.height}" fill="${color}" ` +
          `fill-opacity="${formatOpacity(rectangle.alpha)}"/>\n`,
      );
    }
    rectCount += 1;

    if (rectangle.yEnd > lastProgress) {
      lastProgress = rectangle.yEnd;
      reportProgress(hooks, rectangle.yEnd, height);
    }
  }

  if (lastProgress < height) {
    reportProgress(hooks, height, height);
  }

  lines.push(SVG_DOCUMENT_FOOTER);
  return { svg: lines.join(""), rectCount, colorPaths: 0 };
}
