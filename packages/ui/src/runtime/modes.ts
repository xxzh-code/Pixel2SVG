import type { PixelMode } from "@pixel2svg/core";

/** 每种输出模式在界面中的文案。 */
export interface ModeMeta {
  /** 模式选择按钮上的短标签（沿用 v1.5）。 */
  label: string;
  /** 结构规则的一句话说明。 */
  rule: string;
  /** 统计格里的单位名称。 */
  countLabel: string;
  /** 统计格第二列的标签。 */
  alphaLabel: string;
  /** 模式说明；容差只在 merged/outline 下拼进文案。 */
  note: (tolerance: number) => string;
}

export const MODE_META: Record<PixelMode, ModeMeta> = {
  strict: {
    label: "严格 rect",
    rule: "1 像素 → 1 个 1×1 矢量正方形",
    countLabel: "正方形",
    alphaLabel: "透明 / 半透明",
    note: () => "不合并同色像素 · 不做轮廓拟合 · 不使用抗锯齿",
  },
  compact: {
    label: "紧凑 path",
    rule: "1 像素 → 1 个 path 子方格",
    countLabel: "颜色 path",
    alphaLabel: "透明 / 半透明",
    note: () => "每色一条 path · 像素仍为 1×1 方格 · 文件更小",
  },
  merged: {
    label: "合并块",
    rule: "相邻近似色 → 合并为矩形",
    countLabel: "矩形",
    alphaLabel: "透明 / 半透明",
    note: (tolerance) =>
      tolerance === 0
        ? "仅合并完全相同的颜色 · 相邻同色像素合成矩形"
        : `相邻色差 ≤ ${tolerance} 合并为矩形 · 会改变逐像素结构`,
  },
  outline: {
    label: "轮廓",
    rule: "相邻近似色 → 合并为任意轮廓",
    countLabel: "区域",
    alphaLabel: "透明 / 半透明",
    note: (tolerance) =>
      tolerance === 0
        ? "仅连通完全相同的颜色 · 沿像素边追踪轮廓"
        : `相邻色差 ≤ ${tolerance} 连通为轮廓 · evenodd 填充含孔洞`,
  },
};

/** 模式 + 容差对应的说明文案。 */
export function describeMode(mode: PixelMode, tolerance: number): string {
  return MODE_META[mode].note(tolerance);
}
