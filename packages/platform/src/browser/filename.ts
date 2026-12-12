/**
 * SVG 文件名工具。
 *
 * 规则尽量贴近旧版 `Path(source).stem + ".svg"`，同时避免把用户文件名
 * 直接拼进下载链接时出现路径分隔符、Windows 非法字符或空文件名。
 */

/** 生成文件名的默认回退值（与 v1.5 一致）。 */
export const DEFAULT_SVG_BASE_NAME = "pixel2svg";

/** Windows/macOS 都不适合出现的文件名片段（含控制字符）。 */
// eslint-disable-next-line no-control-regex
const INVALID_FILE_NAME_CHARACTERS = /[<>:"/\\|?*\u0000-\u001f]/g;

/** Windows 保留设备名；作为文件名会失败。 */
const WINDOWS_RESERVED_NAMES = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;

/** 文件名主体最大长度，给 ".svg" 和目录留出空间。 */
const MAX_BASE_NAME_LENGTH = 120;

function lastPathSegment(value: string): string {
  const normalized = value.replace(/\\/g, "/");
  const index = normalized.lastIndexOf("/");
  return index >= 0 ? normalized.slice(index + 1) : normalized;
}

/**
 * 取源文件名的主体（去掉目录与最后一个扩展名）。
 *
 * 隐藏文件 `.env` 会被视为没有扩展名；`archive.tar.gz` 只去掉 `.gz`。
 */
export function baseNameWithoutExtension(sourceName: string): string {
  const base = lastPathSegment(sourceName.trim());
  if (!base) {
    return "";
  }
  const dot = base.lastIndexOf(".");
  if (dot <= 0) {
    return base;
  }
  return base.slice(0, dot);
}

/**
 * 清洗文件名主体。
 *
 * - 去掉路径、非法字符和首尾空白/点；
 * - 空名字回退到 `pixel2svg`；
 * - Windows 保留名追加 `-image`；
 * - 最多保留 120 个字符。
 */
export function sanitizeFileBaseName(value: string): string {
  const base = baseNameWithoutExtension(value)
    .replace(INVALID_FILE_NAME_CHARACTERS, "_")
    .replace(/[\s.]+$/g, "")
    .trim();

  const candidate = base.length > 0 ? base : DEFAULT_SVG_BASE_NAME;
  const limited = candidate.slice(0, MAX_BASE_NAME_LENGTH);
  if (WINDOWS_RESERVED_NAMES.test(limited)) {
    return `${limited}-image`;
  }
  return limited;
}

/** 根据源图片名生成建议的 SVG 文件名，例如 `demo_pixel_art.png -> demo_pixel_art.svg`。 */
export function suggestSvgFileName(sourceName: string | null | undefined): string {
  return `${sanitizeFileBaseName(sourceName ?? "")}.svg`;
}

/**
 * 确保文件名以 `.svg` 结尾。
 *
 * 已经以 `.svg` 结尾时保留原名（只清洗非法字符）；否则按源文件名规则生成。
 */
export function ensureSvgExtension(name: string | null | undefined): string {
  const trimmed = (name ?? "").trim();
  if (!trimmed) {
    return `${DEFAULT_SVG_BASE_NAME}.svg`;
  }
  if (/\.svg$/i.test(trimmed)) {
    return lastPathSegment(trimmed).replace(INVALID_FILE_NAME_CHARACTERS, "_");
  }
  return suggestSvgFileName(trimmed);
}
