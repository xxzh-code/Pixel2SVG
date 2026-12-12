/**
 * 从路径或文件名字符串中取最后一段。
 *
 * 不依赖 Node 的 `path`，同时识别 `/` 与 `\`，用于把平台适配器可能传入的
 * 完整路径规范成 legacy `Path(source).name` 的 basename 语义。
 */
export function basename(value: string): string {
  const normalized = value.replace(/\\/g, "/");
  const trimmed = normalized.replace(/\/+$/, "");
  const index = trimmed.lastIndexOf("/");
  return index >= 0 ? trimmed.slice(index + 1) : trimmed;
}
