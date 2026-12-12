import { assertValidBitmap } from "../bitmap";
import { colorKeyToRgba, rgbaToColorKey } from "../colors";
import { reportProgress, throwIfCancelled } from "../progress";
import { normalizeTolerance, withinRgbaTolerance } from "../tolerance";
import type { BitmapImage, ExportHooks } from "../types";
import { toHexColor } from "./color";
import { buildSvgHeader, SVG_DOCUMENT_FOOTER } from "./document";
import { formatOpacity } from "./opacity";
import type { SvgRenderContext, SvgRenderResult } from "./types";

/** 一个轮廓区域；`path` 可能包含外轮廓与孔洞的多个子路径。 */
export interface OutlineRegion {
  path: string;
  red: number;
  green: number;
  blue: number;
  alpha: number;
  /** 该区域包含的可见像素数，用于进度。 */
  pixelCount: number;
}

/** 轮廓区域数量与 path 字符数（界面估算用）。 */
export interface OutlineMeasure {
  regionCount: number;
  pathChars: number;
}

const DIRECTION_POINT = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
] as const;

// index = (nextDirection - direction + 4) % 4；映射 legacy _TURN_PRIORITY。
const TURN_PRIORITY = [1, 0, 3, 2] as const;

function outlinePath(startX: number, startY: number, directions: number[]): string {
  if (directions.length === 0) {
    return "";
  }

  const runs: Array<{ direction: number; length: number }> = [];
  let index = 0;
  while (index < directions.length) {
    const direction = directions[index]!;
    let end = index + 1;
    while (end < directions.length && directions[end] === direction) {
      end += 1;
    }
    runs.push({ direction, length: end - index });
    index = end;
  }

  // 闭合环的最后一段由 z 自动完成，可以省略最后一段游程。
  if (runs.length > 0) {
    runs.pop();
  }

  let path = `M${startX} ${startY}`;
  for (const run of runs) {
    switch (run.direction) {
      case 0:
        path += `h${run.length}`;
        break;
      case 1:
        path += `v${run.length}`;
        break;
      case 2:
        path += `h-${run.length}`;
        break;
      default:
        path += `v-${run.length}`;
        break;
    }
  }
  return `${path}z`;
}

/**
 * 沿像素边追踪一个区域的所有闭合轮廓。
 *
 * 直接移植 legacy `_trace_region_paths`：`edges` 是扁平的 `[x, y, direction]`
 * 三元组，direction 0=右、1=下、2=左、3=上。每个顶点最多两条出边，
 * 按“右转优先”选择下一条，保证外轮廓与孔洞方向稳定。
 */
function traceRegionPaths(
  edges: number[],
  width: number,
  hooks: ExportHooks,
): string[] {
  const outgoing = new Map<number, number[]>();
  for (let index = 0; index < edges.length; index += 3) {
    const x = edges[index]!;
    const y = edges[index + 1]!;
    const key = y * (width + 1) + x;
    const directions = outgoing.get(key);
    if (directions === undefined) {
      outgoing.set(key, [edges[index + 2]!]);
    } else {
      directions.push(edges[index + 2]!);
    }
  }

  const used = new Set<number>();
  const subpaths: string[] = [];

  for (let index = 0; index < edges.length; index += 3) {
    const startX = edges[index]!;
    const startY = edges[index + 1]!;
    const startDirection = edges[index + 2]!;
    if (used.has((startY * (width + 1) + startX) * 4 + startDirection)) {
      continue;
    }

    let currentX = startX;
    let currentY = startY;
    let direction = startDirection;
    const directions: number[] = [];
    let steps = 0;

    while (true) {
      const positionKey = currentY * (width + 1) + currentX;
      const usedKey = positionKey * 4 + direction;
      if (used.has(usedKey)) {
        break;
      }
      used.add(usedKey);
      directions.push(direction);

      const point = DIRECTION_POINT[direction]!;
      const nextX = currentX + point[0];
      const nextY = currentY + point[1];
      if (nextX === startX && nextY === startY) {
        break;
      }

      const candidates: number[] = [];
      const outgoingDirections = outgoing.get(nextY * (width + 1) + nextX);
      if (outgoingDirections !== undefined) {
        for (const candidate of outgoingDirections) {
          if (!used.has((nextY * (width + 1) + nextX) * 4 + candidate)) {
            candidates.push(candidate);
          }
        }
      }
      if (candidates.length === 0) {
        break;
      }

      candidates.sort((first, second) => {
        const firstPriority = TURN_PRIORITY[((first - direction) % 4 + 4) % 4]!;
        const secondPriority = TURN_PRIORITY[((second - direction) % 4 + 4) % 4]!;
        return firstPriority - secondPriority;
      });

      currentX = nextX;
      currentY = nextY;
      direction = candidates[0]!;

      steps += 1;
      if (steps % 1024 === 0) {
        throwIfCancelled(hooks);
      }
    }

    if (directions.length > 0) {
      subpaths.push(outlinePath(startX, startY, directions));
    }
  }

  return subpaths;
}

/**
 * 把 4 邻接的近似色像素连通成区域，并沿像素边追踪任意正交轮廓。
 *
 * 行为对齐 legacy `iter_outline_regions`：
 * - 容差对 RGBA 四个通道分别生效，0 表示只连通完全同色像素；
 * - 一个区域可能包含外轮廓与孔洞，使用 evenodd 填充；
 * - 透明像素不参与连通；
 * - 区域顺序与 legacy 的 dict 插入顺序一致。
 */
export function* iterOutlineRegions(
  image: BitmapImage,
  tolerance = 0,
  hooks: ExportHooks = {},
): Generator<OutlineRegion> {
  assertValidBitmap(image);

  const normalizedTolerance = normalizeTolerance(tolerance);
  const width = image.width;
  const height = image.height;
  const totalPixels = width * height;
  const rgba = image.rgba;

  const parent = new Int32Array(totalPixels);
  for (let index = 0; index < totalPixels; index += 1) {
    parent[index] = index;
  }
  const sizes = new Int32Array(totalPixels);
  sizes.fill(1);

  const find = (index: number): number => {
    let root = index;
    while (parent[root]! !== root) {
      root = parent[root]!;
    }
    while (parent[index]! !== root) {
      const next = parent[index]!;
      parent[index] = root;
      index = next;
    }
    return root;
  };

  const union = (first: number, second: number): void => {
    let firstRoot = find(first);
    let secondRoot = find(second);
    if (firstRoot === secondRoot) {
      return;
    }
    if (sizes[firstRoot]! < sizes[secondRoot]!) {
      const swap = firstRoot;
      firstRoot = secondRoot;
      secondRoot = swap;
    }
    parent[secondRoot] = firstRoot;
    sizes[firstRoot] = sizes[firstRoot]! + sizes[secondRoot]!;
  };

  const visible = (index: number): boolean => rgba[index * 4 + 3] !== 0;

  throwIfCancelled(hooks);

  // 1) 4 邻接连通近似色像素。
  for (let y = 0; y < height; y += 1) {
    throwIfCancelled(hooks);
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      const index = row + x;
      if (!visible(index)) {
        continue;
      }
      const offset = index * 4;
      const red = rgba[offset]!;
      const green = rgba[offset + 1]!;
      const blue = rgba[offset + 2]!;
      const alpha = rgba[offset + 3]!;

      if (x + 1 < width) {
        const other = index + 1;
        if (visible(other)) {
          const otherOffset = other * 4;
          if (
            withinRgbaTolerance(
              red,
              green,
              blue,
              alpha,
              rgba[otherOffset]!,
              rgba[otherOffset + 1]!,
              rgba[otherOffset + 2]!,
              rgba[otherOffset + 3]!,
              normalizedTolerance,
            )
          ) {
            union(index, other);
          }
        }
      }

      if (y + 1 < height) {
        const other = index + width;
        if (visible(other)) {
          const otherOffset = other * 4;
          if (
            withinRgbaTolerance(
              red,
              green,
              blue,
              alpha,
              rgba[otherOffset]!,
              rgba[otherOffset + 1]!,
              rgba[otherOffset + 2]!,
              rgba[otherOffset + 3]!,
              normalizedTolerance,
            )
          ) {
            union(index, other);
          }
        }
      }
    }
  }

  // 2) 标记根节点，记录代表色与像素数。
  const labels = new Int32Array(totalPixels);
  labels.fill(-1);
  const representatives = new Map<number, number>();
  const counts = new Map<number, number>();

  for (let y = 0; y < height; y += 1) {
    throwIfCancelled(hooks);
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      const index = row + x;
      if (!visible(index)) {
        continue;
      }
      const root = find(index);
      labels[index] = root;
      const offset = index * 4;
      if (!representatives.has(root)) {
        representatives.set(
          root,
          rgbaToColorKey(
            rgba[offset]!,
            rgba[offset + 1]!,
            rgba[offset + 2]!,
            rgba[offset + 3]!,
          ),
        );
      }
      counts.set(root, (counts.get(root) ?? 0) + 1);
    }
  }

  // 3) 为每个区域收集边界边，按 top/right/bottom/left 顺序。
  const edgeLists = new Map<number, number[]>();

  for (let y = 0; y < height; y += 1) {
    throwIfCancelled(hooks);
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      const index = row + x;
      const label = labels[index]!;
      if (label < 0) {
        continue;
      }

      let edges = edgeLists.get(label);
      if (edges === undefined) {
        edges = [];
        edgeLists.set(label, edges);
      }

      if (y === 0 || labels[index - width] !== label) {
        edges.push(x, y, 0);
      }
      if (x === width - 1 || labels[index + 1] !== label) {
        edges.push(x + 1, y, 1);
      }
      if (y === height - 1 || labels[index + width] !== label) {
        edges.push(x + 1, y + 1, 2);
      }
      if (x === 0 || labels[index - 1] !== label) {
        edges.push(x, y + 1, 3);
      }
    }
  }

  // 4) 追踪每个区域的轮廓并输出。
  for (const [label, edges] of edgeLists) {
    throwIfCancelled(hooks);
    const subpaths = traceRegionPaths(edges, width, hooks);
    if (subpaths.length === 0) {
      continue;
    }

    const colorKey = representatives.get(label);
    const pixelCount = counts.get(label);
    if (colorKey === undefined || pixelCount === undefined) {
      continue;
    }
    const color = colorKeyToRgba(colorKey);
    yield {
      path: subpaths.join(""),
      red: color.red,
      green: color.green,
      blue: color.blue,
      alpha: color.alpha,
      pixelCount,
    };
  }
}

/** 统计轮廓区域数与 path 字符总数（界面估算用）。 */
export function measureOutlineRegions(
  image: BitmapImage,
  tolerance = 0,
): OutlineMeasure {
  let regionCount = 0;
  let pathChars = 0;
  for (const region of iterOutlineRegions(image, tolerance)) {
    regionCount += 1;
    pathChars += region.path.length;
  }
  return { regionCount, pathChars };
}

/**
 * 轮廓合并模式：一个连通区域一条 `<path>`，支持孔洞与 evenodd 填充。
 *
 * 进度按 legacy：每处理完一个区域，报告已处理像素数 / `max(1, opaqueCount)`。
 */
export function renderOutlineSvg(context: SvgRenderContext): SvgRenderResult {
  const { image, scale, tolerance, hooks } = context;
  const lines: string[] = [buildSvgHeader(image, "outline", scale, tolerance)];
  const total = Math.max(1, image.opaqueCount);
  let rectCount = 0;
  let processed = 0;
  let hadRegion = false;

  throwIfCancelled(hooks);

  for (const region of iterOutlineRegions(image, tolerance, hooks)) {
    throwIfCancelled(hooks);

    const color = toHexColor(region.red, region.green, region.blue);
    const opacity =
      region.alpha === 255 ? "" : ` fill-opacity="${formatOpacity(region.alpha)}"`;
    lines.push(
      `    <path fill="${color}" fill-rule="evenodd"${opacity} d="${region.path}"/>\n`,
    );
    rectCount += 1;
    hadRegion = true;
    processed += region.pixelCount;
    reportProgress(hooks, processed, total);
  }

  if (!hadRegion) {
    reportProgress(hooks, 1, 1);
  }

  lines.push(SVG_DOCUMENT_FOOTER);
  return { svg: lines.join(""), rectCount, colorPaths: 0 };
}
