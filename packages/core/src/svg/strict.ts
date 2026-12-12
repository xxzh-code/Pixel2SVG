import type { BitmapImage } from "../types";
import { toHexColor } from "./color";
import { buildSvgHeader, SVG_DOCUMENT_FOOTER } from "./document";
import { formatOpacity } from "./opacity";

/** strict / compact 渲染器的统一返回值。 */
export interface SvgRenderResult {
  svg: string;
  /** 写入的 1×1 图形数量（strict 为 rect 数，compact 为子路径数）。 */
  rectCount: number;
  /** compact 的颜色 path 数；strict 为 0。 */
  colorPaths: number;
}

/**
 * 严格逐像素模式：每个 alpha > 0 的像素生成一个独立的 1×1 `<rect>`。
 *
 * - `alpha === 255` 不写 `fill-opacity`；
 * - `0 < alpha < 255` 写 `fill-opacity`；
 * - `alpha === 0` 不生成图形；
 * - 每行矩形拼成一行文本，与旧版 `export_svg` 的行结构保持一致。
 */
export function renderStrictSvg(image: BitmapImage, scale: number): SvgRenderResult {
  const lines: string[] = [buildSvgHeader(image, "strict", scale)];
  const { width, height, rgba } = image;
  let rectCount = 0;

  for (let y = 0; y < height; y += 1) {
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
  }

  lines.push(SVG_DOCUMENT_FOOTER);
  return { svg: lines.join(""), rectCount, colorPaths: 0 };
}
