import type { PlatformAdapter } from "../types";
import { readClipboardImageFile, writeClipboardText } from "./clipboard";
import { fileToOpenImageResult, pickImageFile } from "./files";
import { loadBrowserSettings, saveBrowserSettings } from "./settings";
import { saveSvgBlob } from "./save";

/**
 * 浏览器平台适配器。
 *
 * 图像解码与 SVG 生成都在 Worker 里完成；这里只承担文件、剪贴板、保存和设置
 * 这些真正与平台相关的能力。业务代码通过这个接口访问平台能力，不直接判断
 * 运行环境。
 */
export function createBrowserPlatformAdapter(): PlatformAdapter {
  return {
    kind: "web",
    openImage: async () => {
      const file = await pickImageFile();
      return file ? fileToOpenImageResult(file) : null;
    },
    saveSvg: async (name, content) => {
      const blob = new Blob([content], { type: "image/svg+xml" });
      return saveSvgBlob(name, blob);
    },
    saveSvgBlob: async (name, content) => saveSvgBlob(name, content),
    readClipboardImage: async () => {
      const file = await readClipboardImageFile();
      return file ? fileToOpenImageResult(file) : null;
    },
    writeClipboardText: async (text) => writeClipboardText(text),
    loadSettings: async () => loadBrowserSettings(),
    saveSettings: async (values) => {
      saveBrowserSettings(values);
    },
    canUseNativeTitlebar: () => false,
  };
}

export {
  buildUnsupportedFormatMessage,
  detectImageFormat,
  extensionOfFileName,
  IMAGE_FILE_ACCEPT,
  ImageDecodeError,
  isSupportedImageFormat,
  sniffImageFormat,
  SUPPORTED_FORMATS_LABEL,
  SUPPORTED_IMAGE_FORMATS,
  toSupportedImageFormat,
  UNSUPPORTED_FORMATS_LABEL,
  UNSUPPORTED_IMAGE_FORMATS,
  UnsupportedImageFormatError,
} from "./format";
export type {
  DetectImageFormatInput,
  ImageFormatId,
  ImageFormatInfo,
  UnsupportedImageFormatInfo,
} from "./format";

export {
  baseNameWithoutExtension,
  DEFAULT_SVG_BASE_NAME,
  ensureSvgExtension,
  sanitizeFileBaseName,
  suggestSvgFileName,
} from "./filename";

export {
  firstImageFile,
  imageFileFromClipboardData,
  imageFileFromDataTransfer,
  pickImageFile,
  readFileBytes,
} from "./files";

export { decodeImageBytes } from "./decode";
export type { DecodeImageMeta, DecodeImageOptions, DecodedImage } from "./decode";
export { imageTooLargeMessage, WEB_MAX_MEGAPIXELS, WEB_MAX_PIXELS } from "./limits";
export { readImageDimensions } from "./dimensions";
export type { ImageDimensions } from "./dimensions";

export {
  downloadBlob,
  pickSvgSaveTarget,
  saveSvgBlob,
  saveSvgToTargetOrDownload,
  supportsFileSystemAccess,
  writeSvgToTarget,
} from "./save";
export type { SaveFilePickerOptions, SvgDownloader, SvgSaveTarget } from "./save";

export { loadBrowserSettings, saveBrowserSettings, SETTINGS_STORAGE_KEY } from "./settings";
export { readClipboardImageFile, writeClipboardText } from "./clipboard";
