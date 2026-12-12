/** 通过平台适配器读取到的原始图片数据。 */
export interface OpenImageResult {
  name: string;
  mime: string;
  bytes: Uint8Array;
}

/** 保存 SVG 的三种结果：写入成功、走浏览器下载、用户取消。 */
export type SaveSvgStatus = "saved" | "downloaded" | "cancelled";

export interface SaveSvgResult {
  status: SaveSvgStatus;
  path?: string;
}

/**
 * Web / Electron 之间唯一的平台能力边界。
 *
 * 业务代码只依赖这个接口，不在 UI 或 core 中散落 `isElectron` 判断。
 * 类型本身不引用 DOM 或 Node 类型，方便在任意运行时复用。
 */
export interface PlatformAdapter {
  kind: "web" | "electron";
  openImage(): Promise<OpenImageResult | null>;
  saveSvg(name: string, content: string): Promise<SaveSvgResult>;
  /**
   * 以 Blob 保存 SVG。
   *
   * Web 的 Worker 直接返回 UTF-8 字节，用 Blob 保存可以避免把超大 SVG 字符串
   * 再复制到主线程。实现方可以省略；调用方需要回退到 `saveSvg`。
   */
  saveSvgBlob?(name: string, content: Blob): Promise<SaveSvgResult>;
  readClipboardImage(): Promise<OpenImageResult | null>;
  writeClipboardText(text: string): Promise<void>;
  loadSettings(): Promise<Record<string, unknown>>;
  saveSettings(values: Record<string, unknown>): Promise<void>;
  canUseNativeTitlebar(): boolean;
}
