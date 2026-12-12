/**
 * 浏览器端图片格式识别。
 *
 * 这一层不依赖 DOM：Worker、主线程和测试可以共用同一套格式判断。
 * 识别优先级为「文件签名 -> 扩展名 -> MIME」，这样剪贴板里没有文件名、
 * 或者浏览器给了通用 MIME 时仍然能识别出真正的格式。
 */

/** Web MVP 承诺支持的位图格式。 */
export type ImageFormatId = "PNG" | "JPEG" | "WEBP" | "GIF" | "BMP";

/** 一种受支持的图片格式。 */
export interface ImageFormatInfo {
  id: ImageFormatId;
  /** 展示名，例如 "PNG"。 */
  label: string;
  /** 写进 Blob/File 时使用的标准 MIME。 */
  mime: string;
  /** 小写扩展名，不含点。 */
  extensions: readonly string[];
  /** 面向用户的说明。 */
  description: string;
}

/** 能识别但 Web MVP 明确不支持的格式（用于给出准确提示）。 */
export interface UnsupportedImageFormatInfo {
  id: string;
  label: string;
  mime: string;
  extensions: readonly string[];
}

export const SUPPORTED_IMAGE_FORMATS: readonly ImageFormatInfo[] = [
  {
    id: "PNG",
    label: "PNG",
    mime: "image/png",
    extensions: ["png"],
    description: "PNG · 支持 alpha 透明",
  },
  {
    id: "JPEG",
    label: "JPEG",
    mime: "image/jpeg",
    extensions: ["jpg", "jpeg", "jpe", "jfif"],
    description: "JPEG · 不支持透明",
  },
  {
    id: "WEBP",
    label: "WebP",
    mime: "image/webp",
    extensions: ["webp"],
    description: "WebP · 支持 alpha 透明",
  },
  {
    id: "GIF",
    label: "GIF",
    mime: "image/gif",
    extensions: ["gif"],
    description: "GIF · 只取第一帧",
  },
  {
    id: "BMP",
    label: "BMP",
    mime: "image/bmp",
    extensions: ["bmp", "dib"],
    description: "BMP · 以桌面 Chromium 解码为准",
  },
];

export const UNSUPPORTED_IMAGE_FORMATS: readonly UnsupportedImageFormatInfo[] = [
  {
    id: "TIFF",
    label: "TIFF",
    mime: "image/tiff",
    extensions: ["tif", "tiff"],
  },
  {
    id: "ICO",
    label: "ICO",
    mime: "image/x-icon",
    extensions: ["ico"],
  },
];

/** 支持格式的 MIME 别名；浏览器和剪贴板给的值并不统一。 */
const MIME_ALIASES: Readonly<Record<string, ImageFormatId>> = {
  "image/png": "PNG",
  "image/x-png": "PNG",
  "image/apng": "PNG",
  "image/jpeg": "JPEG",
  "image/jpg": "JPEG",
  "image/pjpeg": "JPEG",
  "image/webp": "WEBP",
  "image/gif": "GIF",
  "image/bmp": "BMP",
  "image/x-bmp": "BMP",
  "image/x-ms-bmp": "BMP",
  "image/ms-bmp": "BMP",
};

const UNSUPPORTED_MIME_ALIASES: Readonly<Record<string, string>> = {
  "image/tiff": "TIFF",
  "image/x-tiff": "TIFF",
  "image/x-icon": "ICO",
  "image/vnd.microsoft.icon": "ICO",
  "image/ico": "ICO",
};

const FORMAT_BY_ID = new Map<string, ImageFormatInfo>(
  SUPPORTED_IMAGE_FORMATS.map((format) => [format.id, format]),
);

const FORMAT_BY_EXTENSION = new Map<string, ImageFormatInfo>();
for (const format of SUPPORTED_IMAGE_FORMATS) {
  for (const extension of format.extensions) {
    FORMAT_BY_EXTENSION.set(extension, format);
  }
}

const UNSUPPORTED_BY_ID = new Map<string, UnsupportedImageFormatInfo>(
  UNSUPPORTED_IMAGE_FORMATS.map((format) => [format.id, format]),
);

const UNSUPPORTED_BY_EXTENSION = new Map<string, UnsupportedImageFormatInfo>();
for (const format of UNSUPPORTED_IMAGE_FORMATS) {
  for (const extension of format.extensions) {
    UNSUPPORTED_BY_EXTENSION.set(extension, format);
  }
}

/** `<input type="file">` 的 accept 字符串。 */
export const IMAGE_FILE_ACCEPT = [
  ...SUPPORTED_IMAGE_FORMATS.map((format) => format.mime),
  ...SUPPORTED_IMAGE_FORMATS.flatMap((format) =>
    format.extensions.map((extension) => `.${extension}`),
  ),
].join(",");

/** 界面中展示的支持格式文案。 */
export const SUPPORTED_FORMATS_LABEL = SUPPORTED_IMAGE_FORMATS.map((format) => format.label)
  .join(" / ");

/** 不支持的已知格式名，用于错误提示。 */
export const UNSUPPORTED_FORMATS_LABEL = UNSUPPORTED_IMAGE_FORMATS.map(
  (format) => format.label,
).join(" / ");

function lastPathSegment(value: string): string {
  const normalized = value.replace(/\\/g, "/");
  const index = normalized.lastIndexOf("/");
  return index >= 0 ? normalized.slice(index + 1) : normalized;
}

/** 取小写扩展名（不含点）；没有扩展名时返回空串。 */
export function extensionOfFileName(fileName: string): string {
  const base = lastPathSegment(fileName);
  const dot = base.lastIndexOf(".");
  if (dot <= 0 || dot === base.length - 1) {
    return "";
  }
  return base.slice(dot + 1).toLowerCase();
}

function startsWithBytes(bytes: Uint8Array, signature: readonly number[], offset = 0): boolean {
  if (bytes.length < offset + signature.length) {
    return false;
  }
  for (let index = 0; index < signature.length; index += 1) {
    if (bytes[offset + index] !== signature[index]) {
      return false;
    }
  }
  return true;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff] as const;
const GIF_SIGNATURE = [0x47, 0x49, 0x46, 0x38] as const;
const BMP_SIGNATURE = [0x42, 0x4d] as const;
const RIFF_SIGNATURE = [0x52, 0x49, 0x46, 0x46] as const;
const WEBP_SIGNATURE = [0x57, 0x45, 0x42, 0x50] as const;
const TIFF_LE_SIGNATURE = [0x49, 0x49, 0x2a, 0x00] as const;
const TIFF_BE_SIGNATURE = [0x4d, 0x4d, 0x00, 0x2a] as const;
const ICO_SIGNATURE = [0x00, 0x00, 0x01, 0x00] as const;

function normalizeBytes(
  bytes: ArrayBuffer | Uint8Array | null | undefined,
): Uint8Array | null {
  if (!bytes) {
    return null;
  }
  if (bytes instanceof Uint8Array) {
    return bytes;
  }
  if (bytes instanceof ArrayBuffer) {
    return new Uint8Array(bytes);
  }
  return null;
}

/**
 * 按文件签名识别格式；无法识别时返回 null。
 *
 * 返回类型包含 TIFF/ICO，调用方用 `isSupportedImageFormat` 区分。
 */
export function sniffImageFormat(
  bytes: ArrayBuffer | Uint8Array | null | undefined,
): ImageFormatInfo | UnsupportedImageFormatInfo | null {
  const view = normalizeBytes(bytes);
  if (!view || view.length < 4) {
    return null;
  }

  if (startsWithBytes(view, PNG_SIGNATURE)) {
    return FORMAT_BY_ID.get("PNG")!;
  }
  if (startsWithBytes(view, JPEG_SIGNATURE)) {
    return FORMAT_BY_ID.get("JPEG")!;
  }
  if (startsWithBytes(view, GIF_SIGNATURE)) {
    return FORMAT_BY_ID.get("GIF")!;
  }
  if (
    startsWithBytes(view, RIFF_SIGNATURE) &&
    startsWithBytes(view, WEBP_SIGNATURE, 8)
  ) {
    return FORMAT_BY_ID.get("WEBP")!;
  }
  if (startsWithBytes(view, BMP_SIGNATURE)) {
    return FORMAT_BY_ID.get("BMP")!;
  }
  if (
    startsWithBytes(view, TIFF_LE_SIGNATURE) ||
    startsWithBytes(view, TIFF_BE_SIGNATURE)
  ) {
    return UNSUPPORTED_BY_ID.get("TIFF")!;
  }
  if (startsWithBytes(view, ICO_SIGNATURE)) {
    return UNSUPPORTED_BY_ID.get("ICO")!;
  }

  return null;
}

export interface DetectImageFormatInput {
  /** 原始文件名，可包含路径。 */
  name?: string | null;
  /** 浏览器给出的 MIME，可能是空串或通用值。 */
  mime?: string | null;
  /** 已经读取到的文件字节；提供时优先按签名判断。 */
  bytes?: ArrayBuffer | Uint8Array | null;
}

/**
 * 按「签名 -> 扩展名 -> MIME」识别格式。
 *
 * 返回已知但不受支持的格式时，调用方应给出明确提示而不是静默失败。
 */
export function detectImageFormat(
  input: DetectImageFormatInput,
): ImageFormatInfo | UnsupportedImageFormatInfo | null {
  const sniffed = sniffImageFormat(input.bytes);
  if (sniffed) {
    return sniffed;
  }

  const extension = input.name ? extensionOfFileName(input.name) : "";
  if (extension) {
    const supported = FORMAT_BY_EXTENSION.get(extension);
    if (supported) {
      return supported;
    }
    const unsupported = UNSUPPORTED_BY_EXTENSION.get(extension);
    if (unsupported) {
      return unsupported;
    }
  }

  const mime = input.mime?.trim().toLowerCase() ?? "";
  if (mime) {
    const supportedId = MIME_ALIASES[mime];
    if (supportedId) {
      return FORMAT_BY_ID.get(supportedId)!;
    }
    const unsupportedId = UNSUPPORTED_MIME_ALIASES[mime];
    if (unsupportedId) {
      return UNSUPPORTED_BY_ID.get(unsupportedId)!;
    }
  }

  return null;
}

/** 判断识别结果是否是 Web MVP 支持的格式。 */
export function isSupportedImageFormat(
  format: ImageFormatInfo | UnsupportedImageFormatInfo | null,
): format is ImageFormatInfo {
  return format !== null && FORMAT_BY_ID.has(format.id);
}

/** 把识别结果归一化为受支持的格式；不支持时返回 null。 */
export function toSupportedImageFormat(
  format: ImageFormatInfo | UnsupportedImageFormatInfo | null,
): ImageFormatInfo | null {
  if (!format || !isSupportedImageFormat(format)) {
    return null;
  }
  return FORMAT_BY_ID.get(format.id) ?? null;
}

/** 不支持格式时给用户看的完整提示。 */
export function buildUnsupportedFormatMessage(
  format: UnsupportedImageFormatInfo | null,
  fileName?: string | null,
): string {
  const prefix = fileName ? `无法打开「${fileName}」：` : "无法打开这张图片：";
  if (format) {
    return (
      `${prefix}当前不支持 ${format.label} 格式。` +
      `Web 版支持 ${SUPPORTED_FORMATS_LABEL}；请先另存为 PNG 后再试。`
    );
  }
  return (
    `${prefix}无法识别图片格式。` +
    `Web 版支持 ${SUPPORTED_FORMATS_LABEL}；不支持 ${UNSUPPORTED_FORMATS_LABEL} 等格式。`
  );
}

/** 无法识别或不支持格式时抛出的错误。 */
export class UnsupportedImageFormatError extends Error {
  readonly formatId: string | null;

  constructor(message: string, formatId: string | null = null) {
    super(message);
    this.name = "UnsupportedImageFormatError";
    this.formatId = formatId;
  }
}

/** 浏览器解码失败（文件损坏、尺寸过大、当前浏览器不支持该格式）。 */
export class ImageDecodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImageDecodeError";
  }
}
