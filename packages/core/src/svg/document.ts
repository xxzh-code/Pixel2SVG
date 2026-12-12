import { basename } from "../path-name";
import type { BitmapImage } from "../types";
import { escapeXml } from "./escape";
import type { SvgExportMode } from "./types";

/** SVG 文档结尾（与旧版逐字节一致）。 */
export const SVG_DOCUMENT_FOOTER = "  </g>\n</svg>\n";

function buildDescription(image: BitmapImage, mode: SvgExportMode, tolerance: number): string {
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

  if (mode === "merged") {
    return (
      `Pixel2SVG 合并块转换：${regionText}` +
      `相邻像素的 RGBA 每通道差不超过 ${tolerance} 时合并为矩形；` +
      "透明像素保持透明。合并会改变逐像素结构，请按需要选用。"
    );
  }

  if (mode === "outline") {
    return (
      `Pixel2SVG 轮廓合并转换：${regionText}` +
      `相邻像素的 RGBA 每通道差不超过 ${tolerance} 时连通，` +
      "沿像素边追踪任意正交轮廓（evenodd 填充，含孔洞）；" +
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
 * merged / outline 额外写 `data-tolerance`；strict / compact 不写。
 */
export function buildSvgHeader(
  image: BitmapImage,
  mode: SvgExportMode,
  scale: number,
  tolerance: number,
): string {
  const displayWidth = image.width * scale;
  const displayHeight = image.height * scale;
  const attributes = [
    'xmlns="http://www.w3.org/2000/svg"',
    `width="${displayWidth}"`,
    `height="${displayHeight}"`,
    `viewBox="0 0 ${image.width} ${image.height}"`,
    'version="1.1"',
    `data-pixel-mode="${mode}"`,
  ];

  if (mode === "merged" || mode === "outline") {
    attributes.push(`data-tolerance="${tolerance}"`);
  }
  attributes.push('shape-rendering="crispEdges"');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg ${attributes.join(" ")}>`,
    `  <title>${escapeXml(`${basename(image.sourceName)} · 像素矢量`)}</title>`,
    `  <desc>${escapeXml(buildDescription(image, mode, tolerance))}</desc>`,
    '  <g id="pixels">',
    "",
  ].join("\n");
}
