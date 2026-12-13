import type { MeasureResult } from "../../worker/protocol";
import type { DecodedImageInfo } from "../../worker/protocol";
import { DEFAULT_OUTPUT_SETTINGS, measureRequestKey } from "@pixel2svg/ui";
import type { CropRegion, OutputSettings } from "@pixel2svg/ui";

export type LoadPhase = "empty" | "loading" | "ready" | "error";

export interface MeasureViewState {
  status: "idle" | "pending" | "ready" | "error";
  result: MeasureResult | null;
  message: string | null;
  /** 最近一次请求对应的模式/容差/阈值，界面可据此判断是否过期。 */
  requestKey: string | null;
  /** 当前 result 对应的请求 key；与 settings 不一致时说明统计结果已过期。 */
  resultKey: string | null;
}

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
  measure: MeasureViewState;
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
  | { type: "measure/pending"; requestKey: string }
  | { type: "measure/ready"; result: MeasureResult; requestKey: string }
  | { type: "measure/error"; message: string }
  | { type: "measure/reset"; currentKey: string }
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

const IDLE_MEASURE: MeasureViewState = {
  status: "idle",
  result: null,
  message: null,
  requestKey: null,
  resultKey: null,
};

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
    measure: { ...IDLE_MEASURE },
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
      const measureAffected =
        measureRequestKey(settings) !== measureRequestKey(state.settings);
      return {
        ...state,
        settings,
        // 模式/有效容差/Alpha 变化后旧统计不再可信，立即清空，避免一帧旧数字。
        measure: measureAffected
          ? {
              status: "pending",
              result: null,
              message: null,
              requestKey: null,
              resultKey: null,
            }
          : state.measure,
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
        measure: {
          status: "pending",
          result: null,
          message: null,
          requestKey: null,
          resultKey: null,
        },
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
        measure: cropChanged
          ? {
              status: "pending",
              result: null,
              message: null,
              requestKey: null,
              resultKey: null,
            }
          : state.measure,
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
        measure: { ...IDLE_MEASURE },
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
        measure: { ...IDLE_MEASURE },
        exportState: { ...IDLE_EXPORT },
      };

    case "measure/pending": {
      // 新 key 的统计开始时，不保留不匹配的旧结果。
      const keepResult =
        state.measure.result !== null && state.measure.resultKey === action.requestKey;
      return {
        ...state,
        measure: {
          status: "pending",
          result: keepResult ? state.measure.result : null,
          message: null,
          requestKey: action.requestKey,
          resultKey: keepResult ? state.measure.resultKey : null,
        },
      };
    }

    case "measure/ready":
      return {
        ...state,
        measure: {
          status: "ready",
          result: action.result,
          message: null,
          requestKey: action.requestKey,
          resultKey: action.requestKey,
        },
      };

    case "measure/error":
      return {
        ...state,
        measure: {
          ...state.measure,
          status: "error",
          message: action.message,
        },
      };

    case "measure/reset": {
      const keepResult =
        state.measure.result !== null && state.measure.resultKey === action.currentKey;
      return {
        ...state,
        measure: {
          status: "idle",
          result: keepResult ? state.measure.result : null,
          message: null,
          requestKey: null,
          resultKey: keepResult ? state.measure.resultKey : null,
        },
      };
    }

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
