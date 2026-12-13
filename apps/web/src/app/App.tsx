import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { DragEvent as ReactDragEvent } from "react";

import {
  AppHeader,
  buildExportOptions,
  buildPreviewOptions,
  effectiveCountsFor,
  ExportCard,
  formatBytes,
  formatDimensions,
  formatInteger,
  MODE_META,
  measureRequestKey,
  normalizeOutputSettings,
  OutputRules,
  PreviewCanvas,
  SourceCard,
  toSettingsRecord,
} from "@pixel2svg/ui";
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
import type { CropRegion } from "@pixel2svg/ui";

import { appReducer, createInitialAppState } from "./state/app-state";
import { PreviewRequestGate } from "./preview-gate";
import {
  ConversionWorkerClient,
  describeWorkerError,
  ExportCancelledError,
} from "../worker/client";
import type { DecodedImageInfo } from "../worker/protocol";

const LARGE_EXPORT_SHAPE_LIMIT = 250_000;
const MEASURE_DEBOUNCE_MS = 180;
const PREVIEW_DEBOUNCE_MS = 220;
const SETTINGS_SAVE_DEBOUNCE_MS = 300;

interface OutputPreviewState {
  bitmap: ImageBitmap;
  crop: CropRegion | null;
  width: number;
  height: number;
  key: string;
}

type PreviewStatus = "idle" | "loading" | "error";

/**
 * Web MVP 主界面。
 *
 * 数据流：
 * 文件/拖拽/粘贴 -> Worker 解码（RGBA 与 BitmapImage 留在 Worker）
 * -> 主线程只拿 ImageBitmap 与元数据 -> Canvas 预览
 * -> 设置变化时 Worker 统计 -> 导出时 Worker 调 core.exportSvg -> Blob 保存。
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
  const [dragging, setDragging] = useState(false);
  const [settingsReady, setSettingsReady] = useState(false);
  const [fileSystemAccess] = useState(() => supportsFileSystemAccess());

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const clientRef = useRef<ConversionWorkerClient | null>(null);
  const loadSequenceRef = useRef(0);
  const measureSequenceRef = useRef(0);
  const exportTokenRef = useRef(0);
  const dragDepthRef = useRef(0);
  const outputPreviewRef = useRef<OutputPreviewState | null>(null);
  const previewGateRef = useRef<PreviewRequestGate | null>(null);
  const previewCompletedKeyRef = useRef<string | null>(null);

  const replaceOutputPreview = useCallback((next: OutputPreviewState | null) => {
    outputPreviewRef.current = next;
    setOutputPreview(next);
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

  const measureKey = measureRequestKey(state.settings, state.crop);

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
  const canOpen = !loading && !exporting;
  const canExport = Boolean(state.source) && !loading && !exporting;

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
      const sequence = loadSequenceRef.current + 1;
      loadSequenceRef.current = sequence;
      dispatch({ type: "source/loading" });
      try {
        const info = await client.loadFile(file);
        if (sequence !== loadSequenceRef.current) {
          return;
        }
        previewGateRef.current?.invalidate();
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
    [canOpen, ensureClient, replaceOutputPreview],
  );

  const handleClear = useCallback(() => {
    if (loading || exporting) {
      return;
    }
    loadSequenceRef.current += 1;
    measureSequenceRef.current += 1;
    previewGateRef.current?.invalidate();
    previewCompletedKeyRef.current = null;
    clientRef.current?.resetSource();
    replacePreview(null);
    replaceOutputPreview(null);
    setPreviewStatus("idle");
    setPreviewError(null);
    dispatch({ type: "source/cleared" });
  }, [exporting, loading, replaceOutputPreview, replacePreview]);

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

  useEffect(() => {
    if (!state.source) {
      return;
    }
    const client = ensureClient();
    const options = buildExportOptions(state.settings, state.crop);
    const requestKey = measureKey;
    const sequence = measureSequenceRef.current + 1;
    measureSequenceRef.current = sequence;
    dispatch({ type: "measure/pending", requestKey });

    const timer = window.setTimeout(() => {
      client
        .measure(options)
        .then((result) => {
          if (sequence !== measureSequenceRef.current) {
            return;
          }
          dispatch({ type: "measure/ready", result, requestKey });
        })
        .catch((error: unknown) => {
          if (sequence !== measureSequenceRef.current) {
            return;
          }
          if (error instanceof ExportCancelledError) {
            return;
          }
          dispatch({
            type: "measure/error",
            message: describeWorkerError(error),
          });
        });
    }, MEASURE_DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [
    ensureClient,
    measureKey,
    state.source,
    state.crop,
    state.settings.mode,
    state.settings.tolerance,
    state.settings.alphaThreshold,
  ]);

  useEffect(() => {
    const gate = previewGateRef.current ?? new PreviewRequestGate();
    previewGateRef.current = gate;
    const token = gate.next();

    if (!state.source) {
      previewCompletedKeyRef.current = null;
      replaceOutputPreview(null);
      setPreviewStatus("idle");
      setPreviewError(null);
      return;
    }

    if (loading || exporting) {
      // 不在加载/导出期间生成预览；保留最近的输出位图。
      setPreviewStatus((current) =>
        outputPreviewRef.current ? "idle" : current === "error" ? "error" : "idle",
      );
      return;
    }

    if (
      previewCompletedKeyRef.current === measureKey &&
      outputPreviewRef.current !== null
    ) {
      setPreviewStatus("idle");
      setPreviewError(null);
      return;
    }

    // 设置/裁剪已变化：先撤掉旧输出，避免用旧位图展示新设置。
    replaceOutputPreview(null);
    setPreviewStatus("loading");
    setPreviewError(null);

    const client = ensureClient();
    const options = buildPreviewOptions(state.settings, state.crop);
    const timer = window.setTimeout(() => {
      client
        .preview(options)
        .then((outcome) => {
          if (!gate.isCurrent(token)) {
            // 过期响应：位图没有所有者，必须显式释放。
            outcome.bitmap.close();
            return;
          }
          previewCompletedKeyRef.current = measureKey;
          replaceOutputPreview({
            bitmap: outcome.bitmap,
            crop: outcome.crop ?? state.crop,
            width: outcome.width,
            height: outcome.height,
            key: measureKey,
          });
          setPreviewStatus("idle");
          setPreviewError(null);
        })
        .catch((error: unknown) => {
          if (!gate.isCurrent(token)) {
            return;
          }
          if (error instanceof ExportCancelledError) {
            setPreviewStatus("idle");
            return;
          }
          previewCompletedKeyRef.current = null;
          replaceOutputPreview(null);
          setPreviewStatus("error");
          setPreviewError(describeWorkerError(error));
        });
    }, PREVIEW_DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [
    ensureClient,
    exporting,
    loading,
    measureKey,
    replaceOutputPreview,
    state.crop,
    state.source,
  ]);

  const handleCancelExport = useCallback(() => {
    exportTokenRef.current += 1;
    // 取消后当前统计请求会被 Worker 终止；结束 pending，且只保留与当前设置一致的旧结果。
    measureSequenceRef.current += 1;
    clientRef.current?.cancelExport();
    dispatch({ type: "measure/reset", currentKey: measureKey });
    dispatch({ type: "export/cancelled" });
    dispatch({ type: "error/clear" });
  }, [measureKey]);
  const handleExport = useCallback(async () => {
    if (!state.source || loading || exporting) {
      return;
    }
    dispatch({ type: "error/clear" });
    const client = ensureClient();
    let options = buildExportOptions(state.settings, state.crop);
    // 只有与当前设置完全匹配的统计才能用于“颜色过多/大图”确认，避免用过期的估算误导。
    const measure =
      state.measure.resultKey === measureKey ? state.measure.result : null;

    if (
      options.mode === "compact" &&
      measure !== null &&
      !measure.exceedsMeasureLimit &&
      measure.colorCount === null
    ) {
      const switchToStrict = window.confirm(
        "这张图的颜色超过 2048 种，紧凑路径不一定更小。\n是否改用严格 rect 模式导出？",
      );
      if (!switchToStrict) {
        return;
      }
      options = { ...options, mode: "strict", tolerance: 0 };
    }

    const itemCount = measure?.shapeCount ?? state.source.opaqueCount;
    if (itemCount > LARGE_EXPORT_SHAPE_LIMIT) {
      const estimate = measure?.estimatedBytes;
      const estimatedText =
        estimate === null || estimate === undefined ? "" : `，预计约 ${formatBytes(estimate)}`;
      const confirmed = window.confirm(
        `本次最多生成 ${formatInteger(itemCount)} 个图形${estimatedText}。\n` +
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
  }, [ensureClient, exporting, loading, state]);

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
  const measure = state.measure.result;
  const counts = effectiveCountsFor(
    source,
    measure,
    state.settings.alphaThreshold,
    state.crop !== null,
  );
  const measurePending = state.measure.status === "pending";
  const measureError =
    state.measure.status === "error" ? state.measure.message : null;
  // 统计面板只使用与当前统计键一致的结果，避免同屏出现阈值/模式不匹配的旧数字。
  const statsMeasure =
    measure && state.measure.resultKey === measureKey ? measure : null;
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
    if (measureError) {
      return `统计失败：${measureError}`;
    }
    if (counts) {
      return `已载入 ${formatDimensions(source.width, source.height)} · ${formatInteger(
        counts.opaqueCount,
      )} 个待翻译像素${alphaSuffix}${cropSuffix}`;
    }
    return measurePending
      ? `已载入 ${formatDimensions(source.width, source.height)}${cropSuffix} · 正在按 Alpha 阈值统计…`
      : `已载入 ${formatDimensions(source.width, source.height)}${cropSuffix} · 统计待更新`;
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
              countsPending={measurePending}
              countsFailed={measureError !== null}
              loading={loading}
              busy={loading || exporting}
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
              measure={statsMeasure}
              counts={counts}
              measurePending={measurePending}
              measureError={measureError}
              disabled={exporting}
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
              estimatedBytes={statsMeasure?.estimatedBytes ?? null}
            />
          </aside>

          <PreviewCanvas
            bitmap={preview}
            outputBitmap={outputPreview?.bitmap ?? null}
            outputCrop={outputPreview?.crop ?? null}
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
            busy={loading || exporting}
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
        <span>纯本地处理 · 不上传图片 · Phase 2 Web MVP</span>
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
