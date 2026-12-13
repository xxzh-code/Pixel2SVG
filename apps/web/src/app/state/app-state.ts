import type { DecodedImageInfo } from "../../worker/protocol";
import { DEFAULT_OUTPUT_SETTINGS } from "@pixel2svg/ui";
import type { CropRegion, OutputSettings } from "@pixel2svg/ui";

export type LoadPhase = "empty" | "loading" | "ready" | "error";

export interface ExportViewState {
  phase: "idle" | "running" | "done" | "cancelled" | "error";
  /** 0–1。 */
  progress: number;
  message: string | null;
  byteLength: number | null;
  elapsedMs: number | null;
}

export interface AppState {
  /** 原图元数据；RGBA 与 ImageBitmap 分别保存在 Worker 和预览层。 */
  source: DecodedImageInfo | null;
  settings: OutputSettings;
  /** 原图像素坐标的裁剪选区；null 表示整图。 */
  crop: CropRegion | null;
  /** 是否处于“拖拽框选”模式；退出后选区仍保留。 */
  cropMode: boolean;
  loadPhase: LoadPhase;
  /** 加载或 Worker 级错误；显示后不自动消失，下一次成功操作时清除。 */
  error: string | null;
  exportState: ExportViewState;
}

export type AppAction =
  | { type: "settings/patch"; patch: Partial<OutputSettings> }
  | { type: "settings/replace"; settings: OutputSettings }
  | { type: "crop/set"; crop: CropRegion }
  | { type: "crop/mode"; active: boolean }
  | { type: "crop/clear"; exitMode: boolean }
  | { type: "source/loading" }
  | { type: "source/loaded"; source: DecodedImageInfo }
  | { type: "source/load-error"; message: string }
  | { type: "source/cleared" }
  | { type: "export/start" }
  | { type: "export/progress"; progress: number }
  | {
      type: "export/done";
      message: string;
      byteLength: number;
      elapsedMs: number;
    }
  | { type: "export/cancelled" }
  | { type: "export/error"; message: string }
  | { type: "error/set"; message: string }
  | { type: "error/clear" };

const IDLE_EXPORT: ExportViewState = {
  phase: "idle",
  progress: 0,
  message: null,
  byteLength: null,
  elapsedMs: null,
};

export function createInitialAppState(
  settings: OutputSettings = { ...DEFAULT_OUTPUT_SETTINGS },
): AppState {
  return {
    source: null,
    settings,
    crop: null,
    cropMode: false,
    loadPhase: "empty",
    error: null,
    exportState: { ...IDLE_EXPORT },
  };
}

function clampProgress(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

/** 应用状态 reducer；保持纯函数，方便以后直接接 Context 或测试。 */
export function appReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case "settings/patch": {
      const settings = { ...state.settings, ...action.patch };
      return {
        ...state,
        settings,
        // 旧的“已导出”提示对新设置不再成立，回到 idle。
        exportState:
          state.exportState.phase === "running"
            ? state.exportState
            : { ...IDLE_EXPORT },
      };
    }
    case "settings/replace":
      return { ...state, settings: action.settings };

    case "crop/set":
      return {
        ...state,
        crop: action.crop,
        cropMode: true,
        exportState: { ...IDLE_EXPORT },
      };

    case "crop/mode":
      return { ...state, cropMode: action.active };

    case "crop/clear": {
      if (!state.crop && (!action.exitMode || !state.cropMode)) {
        return state;
      }
      const cropChanged = state.crop !== null;
      return {
        ...state,
        crop: null,
        cropMode: action.exitMode ? false : state.cropMode,
        exportState: cropChanged ? { ...IDLE_EXPORT } : state.exportState,
      };
    }

    case "source/loading":
      return {
        ...state,
        loadPhase: "loading",
        error: null,
      };

    case "source/loaded":
      return {
        ...state,
        source: action.source,
        crop: null,
        cropMode: false,
        loadPhase: "ready",
        error: null,
        exportState: { ...IDLE_EXPORT },
      };

    case "source/load-error":
      return {
        ...state,
        loadPhase: state.source ? "ready" : "error",
        error: action.message,
      };

    case "source/cleared":
      return {
        ...state,
        source: null,
        crop: null,
        cropMode: false,
        loadPhase: "empty",
        error: null,
        exportState: { ...IDLE_EXPORT },
      };

    case "export/start":
      return {
        ...state,
        exportState: {
          phase: "running",
          progress: 0,
          message: null,
          byteLength: null,
          elapsedMs: null,
        },
      };

    case "export/progress":
      return {
        ...state,
        exportState: {
          ...state.exportState,
          phase: "running",
          progress: clampProgress(action.progress),
        },
      };

    case "export/done":
      return {
        ...state,
        exportState: {
          phase: "done",
          progress: 1,
          message: action.message,
          byteLength: action.byteLength,
          elapsedMs: action.elapsedMs,
        },
      };

    case "export/cancelled":
      return {
        ...state,
        exportState: {
          phase: "cancelled",
          progress: 0,
          message: "导出已取消。",
          byteLength: null,
          elapsedMs: null,
        },
      };

    case "export/error":
      return {
        ...state,
        exportState: {
          phase: "error",
          progress: 0,
          message: action.message,
          byteLength: null,
          elapsedMs: null,
        },
      };

    case "error/set":
      return { ...state, error: action.message };

    case "error/clear":
      return { ...state, error: null };

    default:
      return state;
  }
}
