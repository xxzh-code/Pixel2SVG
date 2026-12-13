import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { DragEvent as ReactDragEvent } from "react";

import {
  AppHeader,
  buildExportOptions,
  buildPreviewOptions,
  canUseFastPreview,
  countsFromStats,
  cropKey,
  ExportCard,
  formatBytes,
  formatDimensions,
  formatInteger,
  MODE_META,
  statsRequestKey,
  normalizeOutputSettings,
  OutputRules,
  PreviewCanvas,
  SourceCard,
  toSettingsRecord,
} from "@pixel2svg/ui";
import type { CropRegion, OutputStats, PreviewStatus } from "@pixel2svg/ui";
import {
  createBrowserPlatformAdapter,
  IMAGE_FILE_ACCEPT,
  imageFileFromClipboardData,
  imageFileFromDataTransfer,
  pickSvgSaveTarget,
  saveSvgToTargetOrDownload,
  suggestSvgFileName,
  supportsFileSystemAccess,
} from "@pixel2svg/platform/browser";
import type { SvgSaveTarget } from "@pixel2svg/platform/browser";
import { appReducer, createInitialAppState } from "./state/app-state";
import { PreviewRequestGate } from "./preview-gate";
import {
  ConversionWorkerClient,
  describeWorkerError,
  ExportCancelledError,
  PreviewSupersededError,
} from "../worker/client";
import type { DecodedImageInfo } from "../worker/protocol";

const LARGE_EXPORT_SHAPE_LIMIT = 250_000;
const PREVIEW_SETTLE_MS = 300;
const SETTINGS_SAVE_DEBOUNCE_MS = 300;

interface OutputPreviewState {
  /** 完整预览为 Worker 位图；strict/compact 快路径为 null。 */
  bitmap: ImageBitmap | null;
  fastPath: boolean;
  crop: CropRegion | null;
  width: number;
  height: number;
  stats: OutputStats;
  key: string;
}

/**
 * Web MVP 主界面。
 *
 * 数据流：
 * 文件/拖拽/粘贴 -> Worker 解码（RGBA 与 BitmapImage 留在 Worker）
 * -> 主线程只拿 ImageBitmap 与元数据 -> Canvas 预览
 * -> 设置变化时 Worker 生成输出预览与统计 -> 导出时 Worker 调 core.exportSvg -> Blob 保存。
 */
export function App() {
  const adapter = useMemo(() => createBrowserPlatformAdapter(), []);
  const [state, dispatch] = useReducer(appReducer, undefined, () =>
    createInitialAppState(),
  );
  const [preview, setPreview] = useState<ImageBitmap | null>(null);
  const [outputPreview, setOutputPreview] = useState<OutputPreviewState | null>(null);
  const [previewStatus, setPreviewStatus] = useState<PreviewStatus>("idle");
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [exportIntent, setExportIntent] = useState(false);
  const [settleSignal, setSettleSignal] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [settingsReady, setSettingsReady] = useState(false);
  const [fileSystemAccess] = useState(() => supportsFileSystemAccess());

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const clientRef = useRef<ConversionWorkerClient | null>(null);
  const loadSequenceRef = useRef(0);
  const exportTokenRef = useRef(0);
  const dragDepthRef = useRef(0);
  const outputPreviewRef = useRef<OutputPreviewState | null>(null);
  const previewGateRef = useRef<PreviewRequestGate | null>(null);
  const previewCompletedKeyRef = useRef<string | null>(null);
  const previewTimerRef = useRef(0);
  const previewSentKeyRef = useRef<string | null>(null);
  const lastSettleSignalRef = useRef(0);

  const replaceOutputPreview = useCallback((next: OutputPreviewState | null) => {
    outputPreviewRef.current = next;
    setOutputPreview(next);
  }, []);

  const clearPreviewTimer = useCallback(() => {
    if (previewTimerRef.current !== 0) {
      window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = 0;
    }
  }, []);

  const replacePreview = useCallback((next: ImageBitmap | null) => {
    // ImageBitmap 的关闭由 PreviewCanvas 在采纳新位图后负责，避免 rAF 访问已关闭对象。
    setPreview(next);
  }, []);

  const ensureClient = useCallback((): ConversionWorkerClient => {
    if (!clientRef.current) {
      clientRef.current = new ConversionWorkerClient({
        onDecoded: (_info: DecodedImageInfo, bitmap: ImageBitmap) => {
          replacePreview(bitmap);
        },
        onFatal: (message: string) => {
          dispatch({ type: "error/set", message });
        },
      });
    }
    return clientRef.current;
  }, [replacePreview]);

  const statsKey = statsRequestKey(state.settings, state.crop);

  useEffect(() => {
    let active = true;
    adapter
      .loadSettings()
      .then((values) => {
        if (!active) {
          return;
        }
        dispatch({
          type: "settings/replace",
          settings: normalizeOutputSettings(values),
        });
      })
      .catch(() => {
        // 设置读不到就使用默认值，不打断主流程。
      })
      .finally(() => {
        if (active) {
          setSettingsReady(true);
        }
      });
    return () => {
      active = false;
    };
  }, [adapter]);

  useEffect(() => {
    if (!settingsReady) {
      return;
    }
    const timer = window.setTimeout(() => {
      void adapter.saveSettings(toSettingsRecord(state.settings)).catch(() => {
        // 设置保存失败不影响导出。
      });
    }, SETTINGS_SAVE_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [adapter, settingsReady, state.settings]);

  useEffect(
    () => () => {
      previewGateRef.current?.invalidate();
      clientRef.current?.dispose();
      clientRef.current = null;
    },
    [],
  );

  const loading = state.loadPhase === "loading";
  const exporting = state.exportState.phase === "running";
  const previewPaused = exporting || exportIntent;
  const canOpen = !loading && !exporting && !exportIntent;
  const canExport = Boolean(state.source) && !loading && !exporting && !exportIntent;

  const openFilePicker = useCallback(() => {
    if (!canOpen) {
      return;
    }
    fileInputRef.current?.click();
  }, [canOpen]);

  const handleFile = useCallback(
    async (file: File) => {
      if (!canOpen) {
        return;
      }
      const client = ensureClient();
      client.cancelPendingPreview();
      previewGateRef.current?.invalidate();
      clearPreviewTimer();
      previewSentKeyRef.current = null;
      const sequence = loadSequenceRef.current + 1;
      loadSequenceRef.current = sequence;
      dispatch({ type: "source/loading" });
      try {
        const info = await client.loadFile(file);
        if (sequence !== loadSequenceRef.current) {
          return;
        }
        previewGateRef.current?.invalidate();
        clearPreviewTimer();
        previewSentKeyRef.current = null;
        previewCompletedKeyRef.current = null;
        replaceOutputPreview(null);
        setPreviewStatus("idle");
        setPreviewError(null);
        dispatch({ type: "source/loaded", source: info });
      } catch (error) {
        if (sequence !== loadSequenceRef.current) {
          return;
        }
        if (error instanceof ExportCancelledError) {
          dispatch({ type: "export/cancelled" });
          return;
        }
        dispatch({ type: "source/load-error", message: describeWorkerError(error) });
      }
    },
    [canOpen, clearPreviewTimer, ensureClient, replaceOutputPreview],
  );

  const handleClear = useCallback(() => {
    if (loading || exporting) {
      return;
    }
    loadSequenceRef.current += 1;
    clientRef.current?.cancelPendingPreview();
    previewGateRef.current?.invalidate();
    clearPreviewTimer();
    previewSentKeyRef.current = null;
    previewCompletedKeyRef.current = null;
    clientRef.current?.resetSource();
    replacePreview(null);
    replaceOutputPreview(null);
    setPreviewStatus("idle");
    setPreviewError(null);
    dispatch({ type: "source/cleared" });
  }, [
    clearPreviewTimer,
    exporting,
    loading,
    replaceOutputPreview,
    replacePreview,
  ]);

  const handleCropChange = useCallback((crop: CropRegion | null) => {
    if (!crop) {
      return;
    }
    dispatch({ type: "crop/set", crop });
  }, []);

  const handleCropModeChange = useCallback((active: boolean) => {
    dispatch({ type: "crop/mode", active });
  }, []);

  const handleCropClear = useCallback(() => {
    dispatch({ type: "crop/clear", exitMode: false });
  }, []);

  const handleSettingsSettled = useCallback(() => {
    setSettleSignal((value) => value + 1);
  }, []);

  useEffect(() => {
    const gate = previewGateRef.current ?? new PreviewRequestGate();
    previewGateRef.current = gate;
    const immediate = settleSignal !== lastSettleSignalRef.current;
    lastSettleSignalRef.current = settleSignal;

    if (!state.source) {
      gate.invalidate();
      clearPreviewTimer();
      previewSentKeyRef.current = null;
      clientRef.current?.cancelPendingPreview();
      previewCompletedKeyRef.current = null;
      replaceOutputPreview(null);
      setPreviewStatus("idle");
      setPreviewError(null);
      return;
    }

    if (loading || previewPaused) {
      // 加载/导出/保存选择优先：丢弃未开始的预览，保留与当前 key 匹配的输出。
      gate.invalidate();
      clearPreviewTimer();
      previewSentKeyRef.current = null;
      clientRef.current?.cancelPendingPreview();
      setPreviewStatus((current) =>
        outputPreviewRef.current ? "idle" : current === "error" ? "error" : "idle",
      );
      return;
    }

    if (
      previewCompletedKeyRef.current === statsKey &&
      outputPreviewRef.current !== null
    ) {
      // 设置改回已有输出时，仍要撤销为其他 key 发出/排队的预览，避免旧响应回来
      // 覆盖当前已有结果。
      if (
        previewSentKeyRef.current !== null &&
        previewSentKeyRef.current !== statsKey
      ) {
        gate.next();
        clientRef.current?.cancelPendingPreview();
        previewSentKeyRef.current = null;
      }
      setPreviewStatus("idle");
      setPreviewError(null);
      return;
    }

    if (previewSentKeyRef.current === statsKey) {
      // 单飞请求已交给 Worker/正在排队；同一 key 的 pointerup 不再发第二次，
      // 也不能刷新 gate，否则会丢弃正在执行的响应。
      return;
    }

    const token = gate.next();
    clearPreviewTimer();
    // 新的 key 立即丢弃尚未开始的旧 pending，避免它在当前请求结束后又启动一次；
    // 正在执行的 preview 无法抢占。
    clientRef.current?.cancelPendingPreview();
    previewSentKeyRef.current = null;
    const client = ensureClient();
    const options = buildPreviewOptions(state.settings, state.crop);
    const fastPath = canUseFastPreview(
      options.mode,
      options.crop ?? null,
      options.alphaThreshold,
    );
    const existing = outputPreviewRef.current;
    if (existing) {
      const cropChanged = cropKey(existing.crop) !== cropKey(state.crop);
      // 容差/Alpha 变化时保留旧预览；裁剪变化或快路径必须撤掉旧位图，
      // 避免把旧几何当新输出。统计始终只认当前 key。
      if (fastPath || cropChanged) {
        replaceOutputPreview(null);
      }
    }
    setPreviewStatus("settling");
    setPreviewError(null);

    const timer = window.setTimeout(
      () => {
        previewTimerRef.current = 0;
        previewSentKeyRef.current = statsKey;
        setPreviewStatus("updating");
        client
          .preview(options)
          .then((outcome) => {
            if (!gate.accept(token, outcome)) {
              return;
            }
            previewSentKeyRef.current = null;
            previewCompletedKeyRef.current = statsKey;
            replaceOutputPreview({
              bitmap: outcome.bitmap,
              fastPath: outcome.fastPath,
              crop: outcome.crop ?? state.crop,
              width: outcome.width,
              height: outcome.height,
              stats: outcome.stats,
              key: statsKey,
            });
            setPreviewStatus("idle");
            setPreviewError(null);
          })
          .catch((error: unknown) => {
            if (!gate.isCurrent(token)) {
              return;
            }
            if (error instanceof PreviewSupersededError) {
              if (previewSentKeyRef.current === statsKey) {
                previewSentKeyRef.current = null;
              }
              return;
            }
            if (error instanceof ExportCancelledError) {
              setPreviewStatus("idle");
              return;
            }
            previewSentKeyRef.current = null;
            previewCompletedKeyRef.current = null;
            replaceOutputPreview(null);
            setPreviewStatus("error");
            setPreviewError(describeWorkerError(error));
          });
      },
      immediate ? 0 : PREVIEW_SETTLE_MS,
    );
    previewTimerRef.current = timer;

    return () => {
      if (previewTimerRef.current === timer) {
        window.clearTimeout(timer);
        previewTimerRef.current = 0;
      }
    };
  }, [
    clearPreviewTimer,
    ensureClient,
    loading,
    previewPaused,
    replaceOutputPreview,
    settleSignal,
    state.crop,
    state.source,
    statsKey,
  ]);

  const handleCancelExport = useCallback(() => {
    exportTokenRef.current += 1;
    clientRef.current?.cancelExport();
    dispatch({ type: "export/cancelled" });
    dispatch({ type: "error/clear" });
  }, []);
  const handleExport = useCallback(async () => {
    if (!state.source || loading || exporting || exportIntent) {
      return;
    }
    // 导出优先：撤销尚未开始的预览；已经在执行的预览无法抢占，其响应会因 token
    // 过期被丢弃。保存位置选择期间也不启动新的预览。
    previewGateRef.current?.invalidate();
    if (previewTimerRef.current !== 0) {
      window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = 0;
    }
    clientRef.current?.cancelPendingPreview();
    previewSentKeyRef.current = null;
    if (
      outputPreviewRef.current &&
      outputPreviewRef.current.key !== statsKey
    ) {
      // 导出使用新设置时不要继续展示旧 key 的输出；统计随后由导出优先后的预览补齐。
      replaceOutputPreview(null);
    }
    setExportIntent(true);
    try {
      dispatch({ type: "error/clear" });
      const client = ensureClient();
      const options = buildExportOptions(state.settings, state.crop);
      // 导出确认只使用当前输出预览同一次生成的 stats。
      const stats =
        outputPreviewRef.current?.key === statsKey
          ? outputPreviewRef.current.stats
          : null;

      if (stats && stats.shapeCount > LARGE_EXPORT_SHAPE_LIMIT) {
        const confirmed = window.confirm(
          `本次最多生成 ${formatInteger(stats.shapeCount)} 个图形，` +
            `预览体积 ${formatBytes(stats.byteSize)}。\n` +
            "大图导出可能需要较长时间，SVG 文件也会很大。继续导出？",
        );
        if (!confirmed) {
          return;
        }
      }

    const suggestedName = suggestSvgFileName(state.source.sourceName);
    let target: SvgSaveTarget;
    try {
      target = await pickSvgSaveTarget(suggestedName);
    } catch {
      target = { kind: "download" };
    }
    if (target.kind === "cancelled") {
      dispatch({ type: "export/cancelled" });
      return;
    }

    const token = exportTokenRef.current + 1;
    exportTokenRef.current = token;
    dispatch({ type: "crop/mode", active: false });
    dispatch({ type: "export/start" });

    try {
      const outcome = await client.exportSvg(options, (done, total) => {
        if (exportTokenRef.current !== token) {
          return;
        }
        dispatch({
          type: "export/progress",
          progress: total > 0 ? done / total : 0,
        });
      });
      if (exportTokenRef.current !== token) {
        return;
      }

      const blob = new Blob([outcome.svgBytes], { type: "image/svg+xml" });
      let saveResult;
      try {
        saveResult = await saveSvgToTargetOrDownload(target, blob, suggestedName);
      } catch {
        throw new Error("SVG 已生成，但保存/下载失败；请重试。");
      }
      if (exportTokenRef.current !== token) {
        return;
      }
      if (saveResult.status === "cancelled") {
        dispatch({ type: "export/cancelled" });
        return;
      }
      const message =
        saveResult.status === "saved"
          ? "已保存到所选文件"
          : target.kind === "file"
            ? "写入所选位置失败，已改走浏览器下载"
            : "浏览器已开始下载 SVG";
      dispatch({
        type: "export/done",
        message,
        byteLength: outcome.stats.byteLength,
        elapsedMs: outcome.elapsedMs,
      });
    } catch (error) {
      if (exportTokenRef.current !== token) {
        return;
      }
      if (error instanceof ExportCancelledError) {
        dispatch({ type: "export/cancelled" });
        return;
      }
      dispatch({ type: "export/error", message: describeWorkerError(error) });
    }
    } finally {
      setExportIntent(false);
    }
  }, [ensureClient, exportIntent, exporting, loading, state, statsKey]);

  useEffect(() => {
    const onPaste = (event: ClipboardEvent): void => {
      const file = imageFileFromClipboardData(event.clipboardData);
      if (!file) {
        return;
      }
      event.preventDefault();
      if (!canOpen) {
        dispatch({
          type: "error/set",
          message: "正在加载或导出，完成后才能打开新图片。",
        });
        return;
      }
      void handleFile(file);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [canOpen, handleFile]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const command = event.ctrlKey || event.metaKey;
      if (command && event.key.toLowerCase() === "o") {
        event.preventDefault();
        openFilePicker();
        return;
      }
      if (command && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void handleExport();
        return;
      }
      if (event.key === "Escape") {
        if (exporting) {
          event.preventDefault();
          handleCancelExport();
          return;
        }
        if (state.cropMode || state.crop) {
          if (loading) {
            return;
          }
          event.preventDefault();
          dispatch({ type: "crop/clear", exitMode: true });
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    exporting,
    handleCancelExport,
    handleExport,
    loading,
    openFilePicker,
    state.crop,
    state.cropMode,
  ]);

  const handleDragEnter = (event: ReactDragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    if (!canOpen) {
      // 加载/导出期间不显示“松手打开”的遮罩，避免看起来可以操作。
      return;
    }
    dragDepthRef.current += 1;
    setDragging(true);
  };

  const handleDragOver = (event: ReactDragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    if (!event.dataTransfer) {
      return;
    }
    if (!canOpen) {
      // busy 时不显示可放下状态，避免“看起来能打开”的误导。
      event.dataTransfer.dropEffect = "none";
      return;
    }
    event.dataTransfer.dropEffect = "copy";
  };

  const handleDragLeave = (event: ReactDragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setDragging(false);
    }
  };

  const handleDrop = (event: ReactDragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    dragDepthRef.current = 0;
    setDragging(false);
    if (!canOpen) {
      dispatch({
        type: "error/set",
        message: "正在加载或导出，完成后才能打开新图片。",
      });
      return;
    }
    const file = imageFileFromDataTransfer(event.dataTransfer);
    if (file) {
      void handleFile(file);
      return;
    }
    dispatch({
      type: "source/load-error",
      message:
        "拖入的内容里没有可读取的图片。支持 PNG / JPEG / WebP / GIF / BMP；" +
        "TIFF 和 ICO 暂不支持。",
    });
  };

  const source = state.source;
  // 视觉上保留同类裁剪的旧输出（容差/Alpha 拖动时可见），统计只认当前 key。
  const displayedOutput =
    outputPreview && cropKey(outputPreview.crop) === cropKey(state.crop)
      ? outputPreview
      : null;
  const currentStats =
    outputPreview && outputPreview.key === statsKey
      ? outputPreview.stats
      : null;
  const counts = countsFromStats(currentStats);
  const statsPending =
    Boolean(source) && currentStats === null && previewStatus !== "error";
  const statsError = previewStatus === "error" ? previewError : null;
  const suggestedName = useMemo(
    () => (source ? suggestSvgFileName(source.sourceName) : "pixel2svg.svg"),
    [source],
  );
  const modeMeta = MODE_META[state.settings.mode];

  const statusText = (() => {
    if (state.error) {
      return state.error;
    }
    if (loading) {
      return "正在读取并解码图片…";
    }
    if (!source) {
      return "就绪 · 打开一张位图开始翻译";
    }
    if (state.exportState.phase === "running") {
      return `正在生成 SVG · ${Math.round(state.exportState.progress * 100)}%`;
    }
    if (state.exportState.phase === "done" && state.exportState.message) {
      return state.exportState.message;
    }
    const alphaSuffix =
      state.settings.alphaThreshold > 0 ? "（Alpha 阈值后）" : "";
    const cropSuffix = state.crop
      ? ` · 裁剪 ${formatDimensions(state.crop.width, state.crop.height)}`
      : "";
    if (statsError) {
      return `统计失败：${statsError}`;
    }
    if (counts) {
      return `已载入 ${formatDimensions(source.width, source.height)} · ${formatInteger(
        counts.opaqueCount,
      )} 个待翻译像素${alphaSuffix}${cropSuffix}`;
    }
    return `已载入 ${formatDimensions(source.width, source.height)}${cropSuffix} · 统计中…`;
  })();

  const statusTone = state.error
    ? "error"
    : loading || exporting
      ? "busy"
      : "ready";

  return (
    <div
      className="app-shell"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <AppHeader
        onOpen={openFilePicker}
        onExport={() => {
          void handleExport();
        }}
        canOpen={canOpen}
        canExport={canExport && !exporting}
        exporting={exporting}
      />

      <main className="app-main">
        <div className="workspace">
          <aside className="sidebar" aria-label="输入与输出设置">
            <SourceCard
              source={source}
              crop={state.crop}
              counts={counts}
              countsPending={statsPending}
              countsFailed={statsError !== null}
              loading={loading}
              busy={loading || previewPaused}
              error={state.error}
              onOpen={openFilePicker}
              onClear={handleClear}
              onDismissError={() => dispatch({ type: "error/clear" })}
            />
            <OutputRules
              settings={state.settings}
              onChange={(patch) => dispatch({ type: "settings/patch", patch })}
              source={source}
              crop={state.crop}
              stats={currentStats}
              statsPending={statsPending}
              statsError={statsError}
              disabled={previewPaused}
              onSettled={handleSettingsSettled}
            />
            <ExportCard
              suggestedName={suggestedName}
              hasSource={Boolean(source)}
              exportState={state.exportState}
              canExport={canExport}
              onExport={() => {
                void handleExport();
              }}
              onCancel={handleCancelExport}
              supportsFileSystemAccess={fileSystemAccess}
              outputBytes={currentStats?.byteSize ?? null}
            />
          </aside>

          <PreviewCanvas
            bitmap={preview}
            outputBitmap={displayedOutput?.bitmap ?? null}
            outputFastPath={displayedOutput?.fastPath ?? false}
            outputCrop={displayedOutput?.crop ?? null}
            previewStatus={previewStatus}
            previewError={previewError}
            width={source?.width ?? 0}
            height={source?.height ?? 0}
            sourceName={source?.sourceName ?? null}
            mode={state.settings.mode}
            modeLabel={modeMeta.label}
            grid={state.settings.grid}
            crop={state.crop}
            cropMode={state.cropMode}
            alphaThreshold={state.settings.alphaThreshold}
            busy={loading || previewPaused}
            onGridChange={(grid) => dispatch({ type: "settings/patch", patch: { grid } })}
            onCropChange={handleCropChange}
            onCropModeChange={handleCropModeChange}
            onCropClear={handleCropClear}
            onClear={handleClear}
            onOpen={openFilePicker}
            loading={loading}
          />
        </div>
      </main>

      <footer className="app-footer">
        <span className="app-footer__status" data-tone={statusTone}>
          {statusText}
        </span>
        <span>纯本地处理 · 不上传图片 · Phase 3 Web</span>
      </footer>

      <input
        ref={fileInputRef}
        type="file"
        accept={IMAGE_FILE_ACCEPT}
        className="visually-hidden"
        tabIndex={-1}
        aria-hidden="true"
        data-testid="pixel2svg-file-input"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) {
            void handleFile(file);
          }
        }}
      />

      {dragging ? (
        <div className="drop-overlay" aria-hidden="true">
          <div className="drop-overlay__box">松手打开图片</div>
        </div>
      ) : null}
    </div>
  );
}
