import type { PlatformAdapter } from "../types";

function notImplemented(method: string): never {
  throw new Error(
    `[pixel2svg/platform] Browser adapter is a Phase 0 stub: ${method}() is not implemented yet.`,
  );
}

/**
 * Phase 0 的浏览器平台占位实现。
 *
 * 只用于固定接口形状和让 workspace 可编译；所有 I/O 方法都会抛出未实现错误。
 * 真正的文件选择、下载、剪贴板和 localStorage 实现属于 Phase 2/3。
 */
export function createBrowserPlatformAdapter(): PlatformAdapter {
  return {
    kind: "web",
    openImage: async () => notImplemented("openImage"),
    saveSvg: async () => notImplemented("saveSvg"),
    readClipboardImage: async () => notImplemented("readClipboardImage"),
    writeClipboardText: async () => notImplemented("writeClipboardText"),
    loadSettings: async () => notImplemented("loadSettings"),
    saveSettings: async () => notImplemented("saveSettings"),
    canUseNativeTitlebar: () => false,
  };
}
