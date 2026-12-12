import { reportProgress, throwIfCancelled } from "../progress";
import { toHexColor } from "./color";
import { buildSvgHeader, SVG_DOCUMENT_FOOTER } from "./document";
import { formatOpacity } from "./opacity";
import type { SvgRenderContext, SvgRenderResult } from "./types";

/**
 * 严格逐像素模式：每个 alpha > 0 的像素生成一个独立的 1×1 `<rect>`。
 *
 * - `alpha === 255` 不写 `fill-opacity`；
 * - `0 < alpha < 255` 写 `fill-opacity`；
 * - `alpha === 0` 不生成图形；
 * - 每行矩形拼成一行文本，与旧版 `export_svg` 的行结构保持一致。
 * - 进度按 legacy 节奏：每 8 行或最后一行报告 `(y + 1, height)`。
 */
export function renderStrictSvg(context: SvgRenderContext): SvgRenderResult {
  const { image, scale, hooks } = context;
  const lines: string[] = [buildSvgHeader(image, "strict", scale, context.tolerance)];
  const { width, height, rgba } = image;
  let rectCount = 0;

  for (let y = 0; y < height; y += 1) {
    throwIfCancelled(hooks);
    const rowStart = y * width * 4;
    const parts: string[] = [];

    for (let x = 0; x < width; x += 1) {
      const offset = rowStart + x * 4;
      const alpha = rgba[offset + 3]!;
      if (alpha === 0) {
        continue;
      }

      const color = toHexColor(rgba[offset]!, rgba[offset + 1]!, rgba[offset + 2]!);
      if (alpha === 255) {
        parts.push(`<rect x="${x}" y="${y}" width="1" height="1" fill="${color}"/>`);
      } else {
        parts.push(
          `<rect x="${x}" y="${y}" width="1" height="1" fill="${color}" ` +
            `fill-opacity="${formatOpacity(alpha)}"/>`,
        );
      }
      rectCount += 1;
    }

    if (parts.length > 0) {
      lines.push(`    ${parts.join("")}\n`);
    }
    if (y % 8 === 0 || y + 1 === height) {
      reportProgress(hooks, y + 1, height);
    }
  }

  lines.push(SVG_DOCUMENT_FOOTER);
  return { svg: lines.join(""), rectCount, colorPaths: 0 };
}
