import type { SaveSvgResult } from "../types";
import { ensureSvgExtension } from "./filename";

/** File System Access API 的保存选择框选项（TS DOM 目前未内置）。 */
export interface SaveFilePickerOptions {
  suggestedName?: string;
  types?: Array<{
    description?: string;
    accept: Record<string, string[]>;
  }>;
  excludeAcceptAllOption?: boolean;
}

declare global {
  interface Window {
    showSaveFilePicker?: (
      options?: SaveFilePickerOptions,
    ) => Promise<FileSystemFileHandle>;
  }
}

/** 保存目标：真正的文件句柄、浏览器下载，或用户取消。 */
export type SvgSaveTarget =
  | { kind: "file"; handle: FileSystemFileHandle; name: string }
  | { kind: "download" }
  | { kind: "cancelled" };

export function supportsFileSystemAccess(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.showSaveFilePicker === "function" &&
    window.isSecureContext
  );
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error as { name?: unknown }).name === "AbortError"
  );
}

/**
 * 在用户手势内先选好保存位置。
 *
 * 把选择框放在导出之前，可以避免 Worker 生成耗时较长时丢失 transient user
 * activation（Chrome 的 File System Access API 对激活状态要求很严）。
 * 不支持该 API 时返回 `download`，由调用方在生成完成后走 Blob 下载。
 */
export async function pickSvgSaveTarget(suggestedName: string): Promise<SvgSaveTarget> {
  const fileName = ensureSvgExtension(suggestedName);
  if (!supportsFileSystemAccess()) {
    return { kind: "download" };
  }

  try {
    const handle = await window.showSaveFilePicker!({
      suggestedName: fileName,
      types: [
        {
          description: "SVG 矢量图",
          accept: { "image/svg+xml": [".svg"] },
        },
      ],
      excludeAcceptAllOption: false,
    });
    return { kind: "file", handle, name: handle.name || fileName };
  } catch (error) {
    if (isAbortError(error)) {
      return { kind: "cancelled" };
    }
    // 权限策略、无用户激活、浏览器实现差异等：降级为下载，不阻断导出。
    return { kind: "download" };
  }
}

/** 写入用户选定的文件。 */
export async function writeSvgToTarget(
  target: Extract<SvgSaveTarget, { kind: "file" }>,
  content: Blob,
): Promise<SaveSvgResult> {
  const writable = await target.handle.createWritable();
  try {
    await writable.write(content);
  } finally {
    await writable.close();
  }
  return { status: "saved" };
}

/** 触发浏览器下载；返回 `downloaded` 供 UI 显示。 */
export function downloadBlob(content: Blob, fileName: string): SaveSvgResult {
  const url = URL.createObjectURL(content);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = ensureSvgExtension(fileName);
  anchor.rel = "noopener";
  anchor.style.display = "none";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  // 给浏览器留出开始下载的时间再释放 URL。
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return { status: "downloaded" };
}

export type SvgDownloader = (content: Blob, fileName: string) => SaveSvgResult;

/**
 * 按已选目标保存；写入失败（非用户取消）时回退为浏览器下载。
 *
 * 这是 UI 和平台适配器共用的兜底逻辑，单独抽出来便于测试：
 * - `cancelled` 原样返回，不触发下载；
 * - 文件句柄写入失败时调用 downloader，避免“导出完成但用户拿不到文件”；
 * - 目标本来就是 download 时直接下载。
 */
export async function saveSvgToTargetOrDownload(
  target: SvgSaveTarget,
  content: Blob,
  fileName: string,
  downloader: SvgDownloader = downloadBlob,
): Promise<SaveSvgResult> {
  if (target.kind === "cancelled") {
    return { status: "cancelled" };
  }
  if (target.kind === "download") {
    return downloader(content, fileName);
  }
  try {
    return await writeSvgToTarget(target, content);
  } catch {
    // 权限被撤销、磁盘写入失败、句柄失效：退回下载，保证用户拿到 SVG。
    return downloader(content, fileName);
  }
}

/**
 * 保存 SVG 内容：支持 File System Access 时弹出保存框，否则下载。
 *
 * 返回 `cancelled` 时调用方不应把导出当成失败。
 */
export async function saveSvgBlob(
  fileName: string,
  content: Blob,
): Promise<SaveSvgResult> {
  const target = await pickSvgSaveTarget(fileName);
  return saveSvgToTargetOrDownload(target, content, fileName);
}
