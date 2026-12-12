import type { OpenImageResult } from "../types";
import { IMAGE_FILE_ACCEPT, detectImageFormat, isSupportedImageFormat } from "./format";

/** 读取整个文件为字节；调用方负责在 Worker 中传输。 */
export async function readFileBytes(file: Blob): Promise<Uint8Array> {
  return new Uint8Array(await file.arrayBuffer());
}

/** 包装成平台适配器的通用结果。 */
export async function fileToOpenImageResult(file: File): Promise<OpenImageResult> {
  return {
    name: file.name || "clipboard.png",
    mime: file.type || "application/octet-stream",
    bytes: await readFileBytes(file),
  };
}

function isSupportedFile(file: File): boolean {
  const detected = detectImageFormat({ name: file.name, mime: file.type });
  return isSupportedImageFormat(detected);
}

/**
 * 从文件列表里挑第一张受支持的图片。
 *
 * 选择非图片文件时返回 null，让 UI 给出明确提示，而不是静默失败。
 */
export function firstImageFile(files: FileList | readonly File[] | null | undefined): File | null {
  if (!files) {
    return null;
  }
  // 不用 `files instanceof FileList`：某些运行环境（Worker/测试）没有 FileList 全局。
  for (const file of Array.from(files)) {
    if (isSupportedFile(file)) {
      return file;
    }
  }
  return null;
}

/** 从拖拽事件里取第一张图片。 */
export function imageFileFromDataTransfer(dataTransfer: DataTransfer | null): File | null {
  if (!dataTransfer) {
    return null;
  }
  const direct = firstImageFile(dataTransfer.files);
  if (direct) {
    return direct;
  }
  const files: File[] = [];
  for (const item of dataTransfer.items) {
    if (item.kind !== "file") {
      continue;
    }
    const file = item.getAsFile();
    if (file) {
      files.push(file);
    }
  }
  return firstImageFile(files);
}

/** 从剪贴板事件里取图片文件（截图通常没有文件名）。 */
export function imageFileFromClipboardData(data: DataTransfer | null): File | null {
  if (!data) {
    return null;
  }
  const direct = imageFileFromDataTransfer(data);
  if (direct) {
    return direct;
  }
  for (const item of data.items) {
    if (item.kind !== "file" || !item.type.startsWith("image/")) {
      continue;
    }
    const file = item.getAsFile();
    if (file) {
      return file;
    }
  }
  return null;
}

/**
 * 用临时的 `<input type=file>` 打开系统选择框。
 *
 * 这是平台适配器的实现；应用内为了可访问性和自动化测试，另有自己的隐藏输入。
 * 用户取消时返回 null。
 */
export function pickImageFile(accept: string = IMAGE_FILE_ACCEPT): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.tabIndex = -1;
    input.setAttribute("aria-hidden", "true");
    input.style.position = "fixed";
    input.style.left = "-9999px";
    input.style.top = "0";
    input.style.width = "1px";
    input.style.height = "1px";
    input.style.opacity = "0";

    let settled = false;
    const finish = (file: File | null): void => {
      if (settled) {
        return;
      }
      settled = true;
      window.removeEventListener("focus", onWindowFocus);
      input.remove();
      resolve(file);
    };

    const onWindowFocus = (): void => {
      // 某些浏览器在取消文件框时不发 cancel 事件；窗口重新获得焦点后兜底。
      window.setTimeout(() => finish(input.files?.[0] ?? null), 400);
    };

    input.addEventListener("change", () => finish(input.files?.[0] ?? null));
    input.addEventListener("cancel", () => finish(null));
    window.addEventListener("focus", onWindowFocus);

    document.body.append(input);
    input.click();
  });
}
