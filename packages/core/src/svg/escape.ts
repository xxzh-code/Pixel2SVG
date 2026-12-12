/**
 * 转义 XML 文本 / 属性值。
 *
 * 行为对齐 Python `html.escape(value, quote=True)`：
 * `&`、`<`、`>`、`"`、`'` 分别替换为实体，避免文件名或描述里的特殊字符破坏 SVG。
 * 单引号使用 `&#x27;`，与 Python 输出保持一致。
 */
export function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      case "'":
        return "&#x27;";
      default:
        return character;
    }
  });
}
