import { ExportCancelled } from "./errors";
import type { ExportHooks } from "./types";

/** `shouldCancel()` 为 true 时立即中止导出。 */
export function throwIfCancelled(hooks: ExportHooks): void {
  if (hooks.shouldCancel?.()) {
    throw new ExportCancelled();
  }
}

/** 安全地报告进度；没有提供 `onProgress` 时无操作。 */
export function reportProgress(hooks: ExportHooks, done: number, total: number): void {
  hooks.onProgress?.(done, total);
}
