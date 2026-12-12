import { InvalidExportOptionsError } from "../errors";

/**
 * 把 0–255 的 alpha 写成 `fill-opacity` 文本。
 *
 * 行为对齐旧版 `_opacity_text`：保留 6 位小数后去掉末尾 0 和多余的小数点，
 * 例如 128 -> "0.501961"，51 -> "0.2"，255 -> "1"。
 */
export function formatOpacity(alpha: number): string {
  if (!Number.isFinite(alpha)) {
    throw new InvalidExportOptionsError("Alpha 值必须是有限数字。");
  }

  const normalized = Math.max(0, Math.min(255, Math.trunc(alpha)));
  const text = (normalized / 255)
    .toFixed(6)
    .replace(/0+$/, "")
    .replace(/\.$/, "");

  return text.length > 0 ? text : "0";
}
