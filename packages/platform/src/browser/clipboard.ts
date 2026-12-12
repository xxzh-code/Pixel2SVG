/** 剪贴板读取的浏览器实现。 */

/**
 * 读取剪贴板里的图片。
 *
 * `navigator.clipboard.read()` 会触发权限提示，只应在明确的用户操作里调用；
 * 页面内的 Ctrl+V 走 `paste` 事件，不需要这个权限。没有图片时返回 null。
 */
export async function readClipboardImageFile(): Promise<File | null> {
  if (!navigator.clipboard || typeof navigator.clipboard.read !== "function") {
    throw new Error(
      "当前浏览器不支持直接读取剪贴板图片；请在页面中按 Ctrl+V 粘贴。",
    );
  }

  const items = await navigator.clipboard.read();
  for (const item of items) {
    for (const type of item.types) {
      if (!type.startsWith("image/")) {
        continue;
      }
      const blob = await item.getType(type);
      return new File([blob], "clipboard.png", { type });
    }
  }
  return null;
}

/** 写入文本到剪贴板。 */
export async function writeClipboardText(text: string): Promise<void> {
  if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") {
    throw new Error("当前浏览器不支持写入剪贴板。");
  }
  await navigator.clipboard.writeText(text);
}
