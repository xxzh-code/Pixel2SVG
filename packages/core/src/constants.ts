/**
 * 核心层共享常量。
 *
 * 这些值来自 v1.5 的行为约定，UI 与平台适配器可以直接引用，
 * 但 `packages/core` 不会反过来依赖任何平台代码。
 */

/** 紧凑模式最多容纳的颜色数；超过后字典与 path 头部开销会抵消收益。 */
export const MAX_COMPACT_COLORS = 2048;

/** 单张图片允许的最大像素数，避免误加载超大文件耗尽内存。 */
export const MAX_PIXELS = 180_000_000;

/** 导出倍数下限。 */
export const MIN_SCALE = 1;

/** 导出倍数上限。 */
export const MAX_SCALE = 100;

/** 容差上限（0–100，与产品选项一致）。 */
export const MAX_TOLERANCE = 100;

/** Alpha 阈值上限；255 会把所有像素变透明，因此不作为合法选项。 */
export const MAX_ALPHA_THRESHOLD = 254;
