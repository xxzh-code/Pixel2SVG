/** 浏览器端设置持久化（localStorage）。最近文件不在 Web 首版范围内。 */

export const SETTINGS_STORAGE_KEY = "pixel2svg.v2.settings";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getLocalStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    // 隐私模式或嵌入环境的 localStorage 访问可能直接抛错。
    return null;
  }
}

/** 读取设置对象；损坏或不支持时返回空对象，让调用方使用默认值。 */
export function loadBrowserSettings(): Record<string, unknown> {
  const storage = getLocalStorage();
  if (!storage) {
    return {};
  }
  try {
    const raw = storage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) {
      return {};
    }
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** 保存设置；失败时静默忽略，不影响主流程。 */
export function saveBrowserSettings(values: Record<string, unknown>): void {
  const storage = getLocalStorage();
  if (!storage) {
    return;
  }
  try {
    storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(values));
  } catch {
    // 配额不足或隐私模式：设置不持久化，但用户当前操作仍可继续。
  }
}
