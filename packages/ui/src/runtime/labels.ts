/** 界面按钮文案的纯函数，便于测试。 */

/**
 * 导出按钮文案。
 *
 * 支持 File System Access 时先选保存位置；不支持时直接走浏览器下载，
 * 按钮不能承诺“选择位置”。
 */
export function exportButtonLabel(
  hasSource: boolean,
  supportsFileSystemAccess: boolean,
): string {
  if (!hasSource) {
    return "打开图片后可导出";
  }
  return supportsFileSystemAccess ? "选择位置并导出 SVG" : "下载 SVG";
}
