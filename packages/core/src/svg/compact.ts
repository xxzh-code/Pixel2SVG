import { collectCompactColorGroups } from "../colors";
import { MAX_COMPACT_COLORS } from "../constants";
import { reportProgress, throwIfCancelled } from "../progress";
import { toHexColor } from "./color";
import { buildSvgHeader, SVG_DOCUMENT_FOOTER } from "./document";
import { formatOpacity } from "./opacity";
import type { SvgRenderContext, SvgRenderResult } from "./types";

/**
 * 紧凑模式：每种 RGBA 颜色生成一条 `<path>`，每个像素是 1×1 子路径。
 *
 * 视觉结果与 strict 完全一致，但颜色少的图片文件更小。颜色组按打包键升序排列，
 * 组内位置按扫描顺序排列，因此输出顺序与旧版 `export_svg(mode="compact")` 一致。
 * 颜色超过 `MAX_COMPACT_COLORS` 时由 `collectCompactColorGroups` 抛出
 * `CompactColorLimitError`，不会生成不完整的 SVG。
 *
 * 进度总量为 `height + opaqueCount`：分组阶段按行报告，写 path 阶段每 4096
 * 个子路径或每条 path 结束时报告。
 */
export function renderCompactSvg(context: SvgRenderContext): SvgRenderResult {
  const { image, scale, hooks } = context;
  const groups = collectCompactColorGroups(image, MAX_COMPACT_COLORS, hooks);
  const lines: string[] = [buildSvgHeader(image, "compact", scale, context.tolerance)];
  const width = image.width;
  const total = image.height + image.opaqueCount;
  let rectCount = 0;

  throwIfCancelled(hooks);

  for (const group of groups) {
    throwIfCancelled(hooks);
    const color = toHexColor(group.red, group.green, group.blue);
    const opacity =
      group.alpha === 255 ? "" : ` fill-opacity="${formatOpacity(group.alpha)}"`;
    // 与旧版一样按 4096 个子路径分块，避免超大单色图生成巨型字符串数组。
    const chunks: string[] = [];
    let chunk = "";
    let chunkParts = 0;

    for (let index = 0; index < group.positions.length; index += 1) {
      const position = group.positions[index]!;
      const x = position % width;
      const y = Math.floor(position / width);
      chunk += `M${x} ${y}h1v1h-1z`;
      chunkParts += 1;
      rectCount += 1;

      if (chunkParts >= 4096) {
        chunks.push(chunk);
        chunk = "";
        chunkParts = 0;
        reportProgress(hooks, image.height + rectCount, total);
        throwIfCancelled(hooks);
      }
    }

    if (chunk.length > 0) {
      chunks.push(chunk);
    }

    lines.push(`    <path fill="${color}"${opacity} d="${chunks.join("")}"/>\n`);
    reportProgress(hooks, image.height + rectCount, total);
  }

  lines.push(SVG_DOCUMENT_FOOTER);
  return { svg: lines.join(""), rectCount, colorPaths: groups.length };
}
