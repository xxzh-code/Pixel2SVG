import type { BitmapImage } from "../types";
import { escapeXml } from "./escape";
import type { SvgExportMode } from "./types";

/** SVG 文档结尾（与旧版逐字节一致）。 */
export const SVG_DOCUMENT_FOOTER = "  </g>\n</svg>\n";

function buildDescription(image: BitmapImage, mode: SvgExportMode): string {
  const regionText = image.region
    ? `选区 ${image.region.x},${image.region.y} 起，${image.region.width}×${image.region.height} 像素；`
    : "";

  if (mode === "compact") {
    return (
      `Pixel2SVG 紧凑逐像素转换：${regionText}` +
      `${image.opaqueCount} 个不透明或半透明像素，每种 RGBA 颜色` +
      "生成一条 path，路径由多个 1×1 正方形子路径组成；" +
      "透明像素保持透明。"
    );
  }

  return (
    `Pixel2SVG 严格逐像素转换：${regionText}` +
    `${image.opaqueCount} 个不透明或半透明像素，每个对应一个 ` +
    "1×1 矢量正方形；透明像素保持透明。"
  );
}

/**
 * 生成 SVG 开头到 `<g id="pixels">` 的部分。
 *
 * 格式对齐旧版 `export_svg`：XML 声明、根节点、`<title>`、`<desc>`、
 * `<g id="pixels">`，每一行都以 `\n` 结尾，便于 golden 逐字节比对。
 */
export function buildSvgHeader(image: BitmapImage, mode: SvgExportMode, scale: number): string {
  const displayWidth = image.width * scale;
  const displayHeight = image.height * scale;

  // strict / compact 不写 data-tolerance；后续 merged / outline 再在这里追加。
  const toleranceAttribute = "";
  const openTag =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${displayWidth}" ` +
    `height="${displayHeight}" viewBox="0 0 ${image.width} ${image.height}" ` +
    `version="1.1" data-pixel-mode="${mode}" ${toleranceAttribute}` +
    `shape-rendering="crispEdges">`;

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    openTag,
    `  <title>${escapeXml(`${image.sourceName} · 像素矢量`)}</title>`,
    `  <desc>${escapeXml(buildDescription(image, mode))}</desc>`,
    '  <g id="pixels">',
    "",
  ].join("\n");
}
