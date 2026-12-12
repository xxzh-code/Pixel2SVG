import { readImageDimensions } from "./dimensions";
import {
  buildUnsupportedFormatMessage,
  detectImageFormat,
  ImageDecodeError,
  isSupportedImageFormat,
  UnsupportedImageFormatError,
  type ImageFormatInfo,
} from "./format";
import { imageTooLargeMessage } from "./limits";

/** 解码时需要的文件信息。 */
export interface DecodeImageMeta {
  name: string;
  mime: string;
}

export interface DecodeImageOptions {
  /** 最大像素数；由调用方传入（Web 端使用 24 MP，避免浏览器 OOM）。 */
  maxPixels: number;
}

/** 浏览器解码结果：RGBA 数据 + 可直接用于 Canvas 预览的 ImageBitmap。 */
export interface DecodedImage {
  width: number;
  height: number;
  rgba: Uint8Array;
  bitmap: ImageBitmap;
  format: ImageFormatInfo;
}

function createBitmapOptions(): ImageBitmapOptions {
  return {
    // Chromium 会按 EXIF Orientation 旋转/翻转；这是 Web MVP 的方向处理策略。
    imageOrientation: "from-image",
    // 取非预乘 RGBA，和 core 的 BitmapImage 约定一致。
    premultiplyAlpha: "none",
    colorSpaceConversion: "none",
  };
}

async function createImageBitmapFromBytes(blob: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(blob, createBitmapOptions());
  } catch {
    // 某些浏览器/旧版本不接受全部选项；退回默认解码，方向仍由浏览器处理。
    try {
      return await createImageBitmap(blob);
    } catch {
      throw new ImageDecodeError(
        "浏览器无法解码这张图片。文件可能已损坏，或当前浏览器内核不支持该格式；" +
          "可以尝试另存为 PNG 后再打开。",
      );
    }
  }
}

/**
 * 避免为 Blob 复制一份完整字节：Worker 传入的 `Uint8Array` 通常覆盖整个
 * ArrayBuffer；只有子视图才需要切片。Blob 自身仍会持有数据，但至少不再多一份
 * 与文件等大的 ArrayBuffer 副本。
 */
function toBlobPart(bytes: Uint8Array): ArrayBuffer {
  if (
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength &&
    bytes.buffer instanceof ArrayBuffer
  ) {
    return bytes.buffer;
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

/**
 * 用 `createImageBitmap` + `OffscreenCanvas` 取 RGBA。
 *
 * - 先按文件头探测尺寸，超过 Web 上限时在分配位图前直接拒绝；
 * - `imageOrientation: "from-image"` 保留 EXIF 方向；
 * - `premultiplyAlpha: "none"` 保留非预乘 alpha（Canvas 读取时仍可能因浏览器
 *   内部预乘产生极小的半透明颜色误差，这是 Web 解码的平台限制）。
 */
export async function decodeImageBytes(
  bytes: Uint8Array,
  meta: DecodeImageMeta,
  options: DecodeImageOptions,
): Promise<DecodedImage> {
  const detected = detectImageFormat({ bytes, name: meta.name, mime: meta.mime });
  if (!detected) {
    throw new UnsupportedImageFormatError(buildUnsupportedFormatMessage(null, meta.name));
  }
  if (!isSupportedImageFormat(detected)) {
    throw new UnsupportedImageFormatError(
      buildUnsupportedFormatMessage(detected, meta.name),
      detected.id,
    );
  }

  // 解码前先读文件头；浏览器解码会立刻分配整张位图，超大图必须尽早拒绝。
  const probed = readImageDimensions(bytes);
  if (probed && probed.width * probed.height > options.maxPixels) {
    throw new ImageDecodeError(
      imageTooLargeMessage(probed.width, probed.height, options.maxPixels),
    );
  }

  if (typeof OffscreenCanvas === "undefined") {
    throw new ImageDecodeError(
      "当前浏览器不支持 OffscreenCanvas，无法读取像素数据；请使用最新版 Chrome / Edge。",
    );
  }

  const blob = new Blob([toBlobPart(bytes)], { type: detected.mime });
  const bitmap = await createImageBitmapFromBytes(blob);

  const width = bitmap.width;
  const height = bitmap.height;

  if (width <= 0 || height <= 0) {
    bitmap.close();
    throw new ImageDecodeError("图片尺寸无效。");
  }
  if (width * height > options.maxPixels) {
    bitmap.close();
    throw new ImageDecodeError(imageTooLargeMessage(width, height, options.maxPixels));
  }

  try {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) {
      throw new ImageDecodeError("无法创建 OffscreenCanvas 2D 上下文。");
    }
    context.imageSmoothingEnabled = false;
    context.drawImage(bitmap, 0, 0);
    const imageData = context.getImageData(0, 0, width, height);
    if (imageData.data.length !== width * height * 4) {
      throw new ImageDecodeError("读取到的像素数据长度与图片尺寸不一致。");
    }

    return {
      width,
      height,
      rgba: new Uint8Array(
        imageData.data.buffer,
        imageData.data.byteOffset,
        imageData.data.byteLength,
      ),
      bitmap,
      format: detected,
    };
  } catch (error) {
    bitmap.close();
    if (error instanceof ImageDecodeError) {
      throw error;
    }
    throw new ImageDecodeError(
      "读取图片像素失败：图片可能过大，或当前浏览器限制了 Canvas 尺寸。",
    );
  }
}
