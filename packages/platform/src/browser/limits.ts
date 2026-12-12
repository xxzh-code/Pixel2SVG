/**
 * Web 端产品限制。
 *
 * core 的 `MAX_PIXELS`（180M）是算法层的防误载上限；浏览器里 180M 像素约
 * 720 MB RGBA，加上 ImageBitmap / ImageData / Canvas 副本会直接 OOM。
 * Web MVP 采用更保守的 24 MP，并把文案集中在这里，避免多处硬编码。
 */

/** Web MVP 允许解码的最大像素数（24 MP）。 */
export const WEB_MAX_PIXELS = 24_000_000;

/** 上限文案使用的兆像素数。 */
export const WEB_MAX_MEGAPIXELS = WEB_MAX_PIXELS / 1_000_000;

/** 统一的大图错误文案（供解码前尺寸探测与解码后兜底共用）。 */
export function imageTooLargeMessage(
  width: number,
  height: number,
  maxPixels: number = WEB_MAX_PIXELS,
): string {
  const megapixels = ((width * height) / 1_000_000).toFixed(1);
  const limit = (maxPixels / 1_000_000).toFixed(0);
  return (
    `图片过大（${width} × ${height}，约 ${megapixels} MP），` +
    `Web 版上限为 ${limit} MP；请先缩小图片或裁剪后再试。`
  );
}
