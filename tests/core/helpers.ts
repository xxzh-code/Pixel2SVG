import { Buffer } from "node:buffer";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { bitmapFromRgba } from "@pixel2svg/core";
import type { BitmapImage, BitmapRegion, PixelMode } from "@pixel2svg/core";

export type Pixel = readonly [red: number, green: number, blue: number, alpha: number];

export interface MakeImageOptions {
  sourceName?: string;
  format?: string;
  frames?: number;
  region?: BitmapRegion;
}

/** 用逐像素函数构造一个测试位图。 */
export function makeImage(
  width: number,
  height: number,
  pixel: (x: number, y: number) => Pixel,
  options: MakeImageOptions = {},
): BitmapImage {
  const rgba = new Uint8Array(width * height * 4);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [red, green, blue, alpha] = pixel(x, y);
      const offset = (y * width + x) * 4;
      rgba[offset] = red;
      rgba[offset + 1] = green;
      rgba[offset + 2] = blue;
      rgba[offset + 3] = alpha;
    }
  }

  return bitmapFromRgba(width, height, rgba, {
    sourceName: options.sourceName ?? "test.png",
    format: options.format ?? "PNG",
    frames: options.frames,
    region: options.region,
  });
}

/** 解码 golden fixture 中的 base64 RGBA。 */
export function decodeBase64(base64: string): Uint8Array {
  return new Uint8Array(Buffer.from(base64, "base64"));
}

/** 读取 tests/golden 下的文本文件，并把换行统一成 LF。 */
export function readGolden(fileName: string): string {
  const url = new URL(`../golden/${fileName}`, import.meta.url);
  return readFileSync(fileURLToPath(url), "utf8").replace(/\r\n/g, "\n");
}

export interface ParsedRect {
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  opacity: string | null;
}

export interface ParsedPath {
  color: string;
  opacity: string | null;
  fillRule: string | null;
  d: string;
  positions: Array<{ x: number; y: number }>;
}

export interface ParsedSvg {
  width: number;
  height: number;
  viewBox: string;
  mode: string;
  tolerance: string | null;
  shapeRendering: string;
  rects: ParsedRect[];
  paths: ParsedPath[];
}

function rootAttribute(attributes: string, name: string): string | null {
  const match = new RegExp(`${name}="([^"]*)"`).exec(attributes);
  return match?.[1] ?? null;
}

/**
 * 够用的 SVG 解析器：识别 strict/compact/merged/outline 生成的结构。
 * 用正则而不是 DOM，保证测试本身也不依赖浏览器环境。
 */
export function parseSvg(svg: string): ParsedSvg {
  const root = /<svg\s([^>]*)>/.exec(svg);
  if (!root) {
    throw new Error("SVG root not found");
  }
  const attributes = root[1]!;
  const width = Number(rootAttribute(attributes, "width"));
  const height = Number(rootAttribute(attributes, "height"));
  const viewBox = rootAttribute(attributes, "viewBox") ?? "";
  const mode = rootAttribute(attributes, "data-pixel-mode") ?? "";
  const tolerance = rootAttribute(attributes, "data-tolerance");
  const shapeRendering = rootAttribute(attributes, "shape-rendering") ?? "";

  const rects: ParsedRect[] = [];
  const rectPattern =
    /<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)" fill="#([0-9a-f]{6})"(?: fill-opacity="([^"]*)")?\/>/g;
  for (const match of svg.matchAll(rectPattern)) {
    rects.push({
      x: Number(match[1]),
      y: Number(match[2]),
      width: Number(match[3]),
      height: Number(match[4]),
      color: match[5]!,
      opacity: match[6] ?? null,
    });
  }

  const paths: ParsedPath[] = [];
  const pathPattern = /<path\s([^>]*?)\/>/g;
  for (const match of svg.matchAll(pathPattern)) {
    const pathAttributes = match[1]!;
    const fill = rootAttribute(pathAttributes, "fill");
    const d = rootAttribute(pathAttributes, "d");
    if (fill === null || d === null || !fill.startsWith("#")) {
      continue;
    }

    const positions: Array<{ x: number; y: number }> = [];
    for (const position of d.matchAll(/M(\d+) (\d+)h1v1h-1z/g)) {
      positions.push({ x: Number(position[1]), y: Number(position[2]) });
    }

    paths.push({
      color: fill.slice(1),
      opacity: rootAttribute(pathAttributes, "fill-opacity"),
      fillRule: rootAttribute(pathAttributes, "fill-rule"),
      d,
      positions,
    });
  }

  return { width, height, viewBox, mode, tolerance, shapeRendering, rects, paths };
}

function opacityToAlpha(opacity: string | null): number {
  return opacity === null ? 255 : Math.round(Number(opacity) * 255);
}

function setPixel(
  target: Uint8Array,
  imageWidth: number,
  imageHeight: number,
  x: number,
  y: number,
  color: string,
  alpha: number,
): void {
  if (x < 0 || y < 0 || x >= imageWidth || y >= imageHeight) {
    return;
  }
  const offset = (y * imageWidth + x) * 4;
  target[offset] = Number.parseInt(color.slice(0, 2), 16);
  target[offset + 1] = Number.parseInt(color.slice(2, 4), 16);
  target[offset + 2] = Number.parseInt(color.slice(4, 6), 16);
  target[offset + 3] = alpha;
}

interface Point {
  x: number;
  y: number;
}

interface VerticalEdge {
  x: number;
  y1: number;
  y2: number;
}

function parseAxisAlignedSubpaths(d: string): Point[][] {
  const subpaths: Point[][] = [];

  for (const match of d.matchAll(/M(\d+) (\d+)((?:[hv]-?\d+)*)z/g)) {
    let x = Number(match[1]);
    let y = Number(match[2]);
    const points: Point[] = [{ x, y }];

    for (const command of match[3]!.matchAll(/([hv])(-?\d+)/g)) {
      const value = Number(command[2]);
      if (command[1] === "h") {
        x += value;
      } else {
        y += value;
      }
      points.push({ x, y });
    }

    subpaths.push(points);
  }

  return subpaths;
}

/** 用 evenodd 规则填充轮廓 path；仅支持本 core 产生的轴向线段。 */
function fillPathEvenOdd(
  target: Uint8Array,
  imageWidth: number,
  imageHeight: number,
  d: string,
  color: string,
  alpha: number,
): void {
  const edges: VerticalEdge[] = [];

  for (const points of parseAxisAlignedSubpaths(d)) {
    for (let index = 0; index < points.length; index += 1) {
      const start = points[index]!;
      const end = points[(index + 1) % points.length]!;
      if (start.x === end.x && start.y !== end.y) {
        edges.push({
          x: start.x,
          y1: Math.min(start.y, end.y),
          y2: Math.max(start.y, end.y),
        });
      }
    }
  }

  if (edges.length === 0) {
    return;
  }

  let minY = imageHeight;
  let maxY = 0;
  for (const edge of edges) {
    minY = Math.min(minY, edge.y1);
    maxY = Math.max(maxY, edge.y2);
  }
  minY = Math.max(0, minY);
  maxY = Math.min(imageHeight, maxY);

  for (let y = minY; y < maxY; y += 1) {
    const centerY = y + 0.5;
    const crossings: number[] = [];
    for (const edge of edges) {
      if (edge.y1 <= centerY && centerY < edge.y2) {
        crossings.push(edge.x);
      }
    }
    crossings.sort((first, second) => first - second);

    for (let index = 0; index + 1 < crossings.length; index += 2) {
      const startX = Math.max(0, crossings[index]!);
      const endX = Math.min(imageWidth, crossings[index + 1]!);
      for (let x = startX; x < endX; x += 1) {
        setPixel(target, imageWidth, imageHeight, x, y, color, alpha);
      }
    }
  }
}

/** 把 strict/compact/merged/outline SVG 重新栅格化为 RGBA。 */
export function rasterizeSvg(svg: string): Uint8Array {
  const parsed = parseSvg(svg);
  const [viewX, viewY, viewWidth, viewHeight] = parsed.viewBox.split(/\s+/).map(Number);
  const width = viewWidth ?? parsed.width;
  const height = viewHeight ?? parsed.height;

  if (
    viewX === undefined ||
    viewY === undefined ||
    !Number.isFinite(width) ||
    !Number.isFinite(height)
  ) {
    throw new Error(`Invalid viewBox: ${parsed.viewBox}`);
  }

  const rebuilt = new Uint8Array(width * height * 4);

  for (const rect of parsed.rects) {
    const alpha = opacityToAlpha(rect.opacity);
    for (let y = rect.y; y < rect.y + rect.height; y += 1) {
      for (let x = rect.x; x < rect.x + rect.width; x += 1) {
        setPixel(rebuilt, width, height, x, y, rect.color, alpha);
      }
    }
  }

  for (const path of parsed.paths) {
    const alpha = opacityToAlpha(path.opacity);
    if (/^(?:M\d+ \d+h1v1h-1z)+$/.test(path.d)) {
      for (const position of path.positions) {
        setPixel(rebuilt, width, height, position.x, position.y, path.color, alpha);
      }
    } else {
      fillPathEvenOdd(rebuilt, width, height, path.d, path.color, alpha);
    }
  }

  return rebuilt;
}

/**
 * 比较重建结果与源 RGBA。
 *
 * 完全透明的像素在 SVG 中没有图形，无法保留其 RGB，因此只要求重建后的 alpha 也是 0；
 * 可见像素（alpha > 0）必须 RGBA 完全一致。
 */
export function collectVisiblePixelMismatches(
  actual: Uint8Array,
  expected: Uint8Array,
  limit = 5,
): string[] {
  const mismatches: string[] = [];

  if (actual.length !== expected.length) {
    mismatches.push(
      `buffer length: expected ${expected.length} bytes, got ${actual.length} bytes`,
    );
  }

  const pixelCount = Math.min(actual.length, expected.length) / 4;

  for (let index = 0; index < pixelCount; index += 1) {
    const offset = index * 4;
    const expectedAlpha = expected[offset + 3]!;
    const actualAlpha = actual[offset + 3]!;

    if (expectedAlpha === 0) {
      if (actualAlpha !== 0) {
        mismatches.push(`pixel ${index}: expected transparent, got alpha ${actualAlpha}`);
      }
    } else if (
      actual[offset] !== expected[offset] ||
      actual[offset + 1] !== expected[offset + 1] ||
      actual[offset + 2] !== expected[offset + 2] ||
      actualAlpha !== expectedAlpha
    ) {
      mismatches.push(
        `pixel ${index}: expected [${expected[offset]}, ${expected[offset + 1]}, ${
          expected[offset + 2]
        }, ${expectedAlpha}], got [${actual[offset]}, ${actual[offset + 1]}, ${
          actual[offset + 2]
        }, ${actualAlpha}]`,
      );
    }

    if (mismatches.length >= limit) {
      break;
    }
  }

  return mismatches;
}

export interface GoldenRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GoldenExportSpec {
  id: string;
  mode: PixelMode;
  scale: number;
  tolerance: number;
  alphaThreshold: number;
  crop: GoldenRegion | null;
  rectCount?: number;
  colorPaths?: number;
  width?: number;
  height?: number;
  displayWidth?: number;
  displayHeight?: number;
  region?: GoldenRegion | null;
  svgFile?: string;
  processedRgbaBase64?: string;
  expectError?: "compact-color-limit";
}

export interface GoldenColorCheck {
  limit: number;
  expected: number | null;
}

export interface GoldenCase {
  name: string;
  sourceName: string;
  format: string;
  frames: number;
  width: number;
  height: number;
  rgbaBase64: string;
  opaqueCount: number;
  translucentCount: number;
  exports: GoldenExportSpec[];
  colorChecks: GoldenColorCheck[];
}

export interface GoldenManifest {
  generatedBy: string;
  cases: GoldenCase[];
}

export function loadGoldenManifest(): GoldenManifest {
  return JSON.parse(readGolden("manifest.json")) as GoldenManifest;
}
