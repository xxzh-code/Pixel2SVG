import { assertValidBitmap } from "./bitmap";
import { CropError } from "./errors";
import { countAlpha } from "./stats";
import type { BitmapImage } from "./types";

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}

/**
 * 从图中裁出 `(x, y, width, height)` 区域，坐标为半开区间。
 *
 * 行为对齐旧版 `crop_bitmap`：
 * - 先把区域 clamp 到位图范围内，完全越界或空区域抛 `CropError`；
 * - 完全等于整图时直接返回原对象；
 * - 返回的位图坐标从 (0, 0) 开始，并在 `region` 中记录它在原图中的位置；
 * - 如果原图已经带 `region`，新选区坐标会累加。
 *
 * 旧版接收 `(left, top, right, bottom)`，TS 版本按产品选项统一为
 * `(x, y, width, height)`。小数坐标按 legacy 的 `int(box)` 语义截断：
 * `left = trunc(x)`、`right = trunc(x + width)`，而不是分别截断 x 与 width。
 */
export function cropBitmap(
  image: BitmapImage,
  x: number,
  y: number,
  width: number,
  height: number,
): BitmapImage {
  assertValidBitmap(image);

  if (![x, y, width, height].every(Number.isFinite)) {
    throw new CropError("裁剪参数必须是有限数字。");
  }

  const left = clamp(Math.trunc(x), 0, image.width);
  const top = clamp(Math.trunc(y), 0, image.height);
  const right = clamp(Math.trunc(x + width), left, image.width);
  const bottom = clamp(Math.trunc(y + height), top, image.height);

  if (right <= left || bottom <= top) {
    throw new CropError("裁剪区域为空。");
  }
  if (left === 0 && top === 0 && right === image.width && bottom === image.height) {
    return image;
  }

  const cropWidth = right - left;
  const cropHeight = bottom - top;
  const sourceStride = image.width * 4;
  const targetStride = cropWidth * 4;
  const data = new Uint8Array(targetStride * cropHeight);

  for (let row = 0; row < cropHeight; row += 1) {
    const sourceStart = (top + row) * sourceStride + left * 4;
    const targetStart = row * targetStride;
    data.set(image.rgba.subarray(sourceStart, sourceStart + targetStride), targetStart);
  }

  const { opaqueCount, translucentCount } = countAlpha(data);
  const region = image.region
    ? {
        x: image.region.x + left,
        y: image.region.y + top,
        width: cropWidth,
        height: cropHeight,
      }
    : { x: left, y: top, width: cropWidth, height: cropHeight };

  return {
    ...image,
    width: cropWidth,
    height: cropHeight,
    rgba: data,
    opaqueCount,
    translucentCount,
    region,
  };
}
