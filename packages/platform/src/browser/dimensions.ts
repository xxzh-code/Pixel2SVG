/**
 * 在 `createImageBitmap` 之前尽量读出图片尺寸。
 *
 * 浏览器解码会立刻分配整张位图，先读文件头可以在超大图进入解码前就拒绝。
 * 支持 Web MVP 的 PNG / JPEG / WebP / GIF / BMP；无法解析时返回 null，
 * 由解码后的兜底检查处理。
 */

export interface ImageDimensions {
  width: number;
  height: number;
}

function normalizeBytes(
  bytes: ArrayBuffer | Uint8Array | null | undefined,
): Uint8Array | null {
  if (!bytes) {
    return null;
  }
  return bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
}

function readUint16BE(view: Uint8Array, offset: number): number {
  return (view[offset]! << 8) | view[offset + 1]!;
}

function readUint16LE(view: Uint8Array, offset: number): number {
  return view[offset]! | (view[offset + 1]! << 8);
}

function readUint32BE(view: Uint8Array, offset: number): number {
  return (
    (view[offset]! * 0x1000000) +
    (view[offset + 1]! << 16) +
    (view[offset + 2]! << 8) +
    view[offset + 3]!
  );
}

function readUint32LE(view: Uint8Array, offset: number): number {
  return (
    view[offset]! +
    view[offset + 1]! * 0x100 +
    view[offset + 2]! * 0x10000 +
    view[offset + 3]! * 0x1000000
  );
}

function readInt32LE(view: Uint8Array, offset: number): number {
  const value =
    view[offset]! |
    (view[offset + 1]! << 8) |
    (view[offset + 2]! << 16) |
    (view[offset + 3]! << 24);
  return value;
}

function readUint24LE(view: Uint8Array, offset: number): number {
  return view[offset]! | (view[offset + 1]! << 8) | (view[offset + 2]! << 16);
}

function ascii(view: Uint8Array, offset: number, length: number): string {
  let text = "";
  for (let index = 0; index < length; index += 1) {
    text += String.fromCharCode(view[offset + index]!);
  }
  return text;
}

function validDimensions(width: number, height: number): ImageDimensions | null {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    return null;
  }
  return { width, height };
}

function pngDimensions(view: Uint8Array): ImageDimensions | null {
  if (view.length < 24 || ascii(view, 12, 4) !== "IHDR") {
    return null;
  }
  return validDimensions(readUint32BE(view, 16), readUint32BE(view, 20));
}

function gifDimensions(view: Uint8Array): ImageDimensions | null {
  if (view.length < 10) {
    return null;
  }
  return validDimensions(readUint16LE(view, 6), readUint16LE(view, 8));
}

const BMP_SUPPORTED_BITS = new Set([1, 4, 8, 16, 24, 32]);

function bmpDimensions(view: Uint8Array): ImageDimensions | null {
  if (view.length < 26) {
    return null;
  }
  const headerSize = readUint32LE(view, 14);

  // BITMAPCOREHEADER（OS/2 v1）：12 字节，宽高是 16 位，bpp 在偏移 24。
  if (headerSize === 12) {
    if (view.length < 26) {
      return null;
    }
    const width = readUint16LE(view, 18);
    const height = readUint16LE(view, 20);
    const bits = readUint16LE(view, 24);
    if (!BMP_SUPPORTED_BITS.has(bits)) {
      return null;
    }
    return validDimensions(width, height);
  }

  // BITMAPINFOHEADER / V4 / V5：宽高是 32 位，bpp 在偏移 28。
  if (headerSize < 40) {
    return null;
  }
  if (view.length < 30) {
    return null;
  }
  const width = readInt32LE(view, 18);
  const height = Math.abs(readInt32LE(view, 22));
  const bits = readUint16LE(view, 28);
  if (!BMP_SUPPORTED_BITS.has(bits)) {
    return null;
  }
  return validDimensions(width, height);
}

function webpDimensions(view: Uint8Array): ImageDimensions | null {
  if (view.length < 30) {
    return null;
  }
  const chunk = ascii(view, 12, 4);
  if (chunk === "VP8X") {
    return validDimensions(readUint24LE(view, 24) + 1, readUint24LE(view, 27) + 1);
  }
  if (chunk === "VP8 ") {
    // 帧头 3 字节 + 起始码 3 字节后，是 14 位宽高。
    if (view[23] !== 0x9d || view[24] !== 0x01 || view[25] !== 0x2a) {
      return null;
    }
    return validDimensions(
      readUint16LE(view, 26) & 0x3fff,
      readUint16LE(view, 28) & 0x3fff,
    );
  }
  if (chunk === "VP8L") {
    if (view[20] !== 0x2f) {
      return null;
    }
    const b1 = view[21]!;
    const b2 = view[22]!;
    const b3 = view[23]!;
    const b4 = view[24]!;
    const width = (b1 | ((b2 & 0x3f) << 8)) + 1;
    const height = ((b2 >> 6) | (b3 << 2) | ((b4 & 0x0f) << 10)) + 1;
    return validDimensions(width, height);
  }
  return null;
}

function jpegDimensions(view: Uint8Array): ImageDimensions | null {
  let offset = 2;
  while (offset + 4 <= view.length) {
    if (view[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    let marker = view[offset + 1]!;
    offset += 2;
    // 跳过填充的 0xFF。
    while (marker === 0xff && offset < view.length) {
      marker = view[offset]!;
      offset += 1;
    }
    if (marker === 0xd8 || marker === 0xd9) {
      continue;
    }
    if (marker === 0xda) {
      break;
    }
    if (offset + 2 > view.length) {
      break;
    }
    const length = readUint16BE(view, offset);
    if (length < 2) {
      break;
    }
    const isStartOfFrame =
      marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isStartOfFrame) {
      if (offset + 7 > view.length) {
        return null;
      }
      return validDimensions(readUint16BE(view, offset + 5), readUint16BE(view, offset + 3));
    }
    offset += length;
  }
  return null;
}

/** 读取图片尺寸；不支持或数据不足时返回 null。 */
export function readImageDimensions(
  bytes: ArrayBuffer | Uint8Array | null | undefined,
): ImageDimensions | null {
  const view = normalizeBytes(bytes);
  if (!view || view.length < 10) {
    return null;
  }

  if (
    view[0] === 0x89 &&
    view[1] === 0x50 &&
    view[2] === 0x4e &&
    view[3] === 0x47
  ) {
    return pngDimensions(view);
  }
  if (view[0] === 0x47 && view[1] === 0x49 && view[2] === 0x46 && view[3] === 0x38) {
    return gifDimensions(view);
  }
  if (view[0] === 0x42 && view[1] === 0x4d) {
    return bmpDimensions(view);
  }
  if (view[0] === 0xff && view[1] === 0xd8 && view[2] === 0xff) {
    return jpegDimensions(view);
  }
  if (
    view[0] === 0x52 &&
    view[1] === 0x49 &&
    view[2] === 0x46 &&
    view[3] === 0x46 &&
    view[8] === 0x57 &&
    view[9] === 0x45 &&
    view[10] === 0x42 &&
    view[11] === 0x50
  ) {
    return webpDimensions(view);
  }
  return null;
}
