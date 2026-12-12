import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import type { PixelMode } from "@pixel2svg/core";

import { formatDimensions } from "../runtime/format";

const MIN_ZOOM = 0.02;
const MAX_ZOOM = 64;
const FIT_PADDING = 24;
const GRID_MIN_SCALE = 7;

interface ViewState {
  scale: number;
  offsetX: number;
  offsetY: number;
  initialized: boolean;
}

interface DragState {
  pointerId: number;
  lastX: number;
  lastY: number;
}

export interface PreviewCanvasProps {
  bitmap: ImageBitmap | null;
  width: number;
  height: number;
  sourceName: string | null;
  mode: PixelMode;
  modeLabel: string;
  grid: boolean;
  /** 加载或导出期间禁用会替换/清除图片的操作。 */
  busy: boolean;
  onGridChange: (grid: boolean) => void;
  onClear: () => void;
  onOpen: () => void;
  loading: boolean;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

/**
 * Canvas 预览。
 *
 * 性能约定（对应 PLAN 的「平移/缩放不重新生成整张位图」）：
 * - 解码得到的 ImageBitmap 只创建一次，平移/缩放只改变 Canvas 变换；
 * - 棋盘格是缓存的 CanvasPattern，不随每帧重画像素；
 * - 网格只绘制视口内可见的线，并且只在缩放足够大时出现；
 * - 重绘通过 requestAnimationFrame 合并，拖动过程中不触发 React 重渲染。
 */
export function PreviewCanvas({
  bitmap,
  width,
  height,
  sourceName,
  mode,
  modeLabel,
  grid,
  busy,
  onGridChange,
  onClear,
  onOpen,
  loading,
}: PreviewCanvasProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bitmapRef = useRef<ImageBitmap | null>(bitmap);
  const sourceNameRef = useRef<string | null>(sourceName);
  const gridRef = useRef(grid);
  const viewRef = useRef<ViewState>({
    scale: 1,
    offsetX: 0,
    offsetY: 0,
    initialized: false,
  });
  const dragRef = useRef<DragState | null>(null);
  const dprRef = useRef(1);
  const checkerRef = useRef<{ dpr: number; pattern: CanvasPattern | null }>({
    dpr: 0,
    pattern: null,
  });
  const frameRef = useRef(0);
  const [zoomPercent, setZoomPercent] = useState(100);
  const [panning, setPanning] = useState(false);

  const checkerPatternFor = useCallback(
    (context: CanvasRenderingContext2D): CanvasPattern | null => {
      const dpr = dprRef.current || 1;
      const cached = checkerRef.current;
      if (cached.dpr === dpr && cached.pattern) {
        return cached.pattern;
      }
      const tile = Math.max(6, Math.round(12 * dpr));
      const offscreen = document.createElement("canvas");
      offscreen.width = tile * 2;
      offscreen.height = tile * 2;
      const offscreenContext = offscreen.getContext("2d");
      if (!offscreenContext) {
        return null;
      }
      offscreenContext.fillStyle = "#16231f";
      offscreenContext.fillRect(0, 0, tile * 2, tile * 2);
      offscreenContext.fillStyle = "#1d2d29";
      offscreenContext.fillRect(0, 0, tile, tile);
      offscreenContext.fillRect(tile, tile, tile, tile);
      const pattern = context.createPattern(offscreen, "repeat");
      checkerRef.current = { dpr, pattern };
      return pattern;
    },
    [],
  );

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const context = canvas.getContext("2d");
    if (!context) {
      return;
    }
    const dpr = dprRef.current || 1;
    const deviceWidth = canvas.width;
    const deviceHeight = canvas.height;

    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, deviceWidth, deviceHeight);
    context.fillStyle = "#0e1a17";
    context.fillRect(0, 0, deviceWidth, deviceHeight);

    const pattern = checkerPatternFor(context);
    if (pattern) {
      context.fillStyle = pattern;
      context.fillRect(0, 0, deviceWidth, deviceHeight);
    }

    const currentBitmap = bitmapRef.current;
    if (!currentBitmap) {
      return;
    }

    const view = viewRef.current;
    const cssWidth = deviceWidth / dpr;
    const cssHeight = deviceHeight / dpr;

    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.imageSmoothingEnabled = false;
    context.save();
    context.translate(view.offsetX, view.offsetY);
    context.scale(view.scale, view.scale);
    context.drawImage(currentBitmap, 0, 0);

    if (gridRef.current && view.scale >= GRID_MIN_SCALE) {
      const startX = Math.max(1, Math.floor((0 - view.offsetX) / view.scale));
      const endX = Math.min(
        currentBitmap.width - 1,
        Math.ceil((cssWidth - view.offsetX) / view.scale),
      );
      const startY = Math.max(1, Math.floor((0 - view.offsetY) / view.scale));
      const endY = Math.min(
        currentBitmap.height - 1,
        Math.ceil((cssHeight - view.offsetY) / view.scale),
      );
      const top = Math.max(0, (0 - view.offsetY) / view.scale);
      const bottom = Math.min(
        currentBitmap.height,
        (cssHeight - view.offsetY) / view.scale,
      );
      const left = Math.max(0, (0 - view.offsetX) / view.scale);
      const right = Math.min(
        currentBitmap.width,
        (cssWidth - view.offsetX) / view.scale,
      );

      if (endX >= startX && endY >= startY) {
        context.beginPath();
        for (let x = startX; x <= endX; x += 1) {
          context.moveTo(x, top);
          context.lineTo(x, bottom);
        }
        for (let y = startY; y <= endY; y += 1) {
          context.moveTo(left, y);
          context.lineTo(right, y);
        }
        context.lineWidth = 1 / view.scale;
        context.strokeStyle = "rgba(243, 240, 232, 0.18)";
        context.stroke();
      }
    }

    context.strokeStyle = "rgba(243, 240, 232, 0.4)";
    context.lineWidth = 1 / view.scale;
    context.strokeRect(0, 0, currentBitmap.width, currentBitmap.height);
    context.restore();
  }, [checkerPatternFor]);

  const scheduleDraw = useCallback(() => {
    if (frameRef.current !== 0) {
      return;
    }
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = 0;
      draw();
    });
  }, [draw]);

  const fitToStage = useCallback(
    (target?: ImageBitmap | null) => {
      const stage = stageRef.current;
      const currentBitmap = target ?? bitmapRef.current;
      if (!stage || !currentBitmap) {
        return;
      }
      const rect = stage.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) {
        return;
      }
      const availableWidth = Math.max(1, rect.width - FIT_PADDING * 2);
      const availableHeight = Math.max(1, rect.height - FIT_PADDING * 2);
      const scale = clamp(
        Math.min(
          availableWidth / currentBitmap.width,
          availableHeight / currentBitmap.height,
        ),
        MIN_ZOOM,
        MAX_ZOOM,
      );
      viewRef.current = {
        scale,
        offsetX: (rect.width - currentBitmap.width * scale) / 2,
        offsetY: (rect.height - currentBitmap.height * scale) / 2,
        initialized: true,
      };
      setZoomPercent(Math.round(scale * 100));
      scheduleDraw();
    },
    [scheduleDraw],
  );

  const zoomAt = useCallback(
    (nextScale: number, anchorX: number, anchorY: number) => {
      const current = viewRef.current;
      const clamped = clamp(nextScale, MIN_ZOOM, MAX_ZOOM);
      const ratio = clamped / current.scale;
      viewRef.current = {
        scale: clamped,
        offsetX: anchorX - (anchorX - current.offsetX) * ratio,
        offsetY: anchorY - (anchorY - current.offsetY) * ratio,
        initialized: true,
      };
      setZoomPercent(Math.round(clamped * 100));
      scheduleDraw();
    },
    [scheduleDraw],
  );

  const zoomBy = useCallback(
    (factor: number) => {
      const stage = stageRef.current;
      if (!stage) {
        return;
      }
      const rect = stage.getBoundingClientRect();
      zoomAt(viewRef.current.scale * factor, rect.width / 2, rect.height / 2);
    },
    [zoomAt],
  );

  const showActualSize = useCallback(() => {
    const stage = stageRef.current;
    const currentBitmap = bitmapRef.current;
    if (!stage || !currentBitmap) {
      return;
    }
    const rect = stage.getBoundingClientRect();
    viewRef.current = {
      scale: 1,
      offsetX: (rect.width - currentBitmap.width) / 2,
      offsetY: (rect.height - currentBitmap.height) / 2,
      initialized: true,
    };
    setZoomPercent(100);
    scheduleDraw();
  }, [scheduleDraw]);

  useEffect(() => {
    const previousSourceName = sourceNameRef.current;
    sourceNameRef.current = sourceName;
    const previous = bitmapRef.current;
    bitmapRef.current = bitmap;
    if (previous && previous !== bitmap) {
      // 等 React 提交新位图后再关闭旧的，避免 rAF 用到已 close 的 ImageBitmap。
      previous.close();
    }
    if (!bitmap) {
      viewRef.current = {
        scale: 1,
        offsetX: 0,
        offsetY: 0,
        initialized: false,
      };
      setZoomPercent(100);
      scheduleDraw();
      return;
    }
    if (previousSourceName === sourceName) {
      // 同一来源的重新解码（例如取消导出后再次导出）：保留用户缩放/平移。
      scheduleDraw();
      return;
    }
    viewRef.current.initialized = false;
    fitToStage(bitmap);
  }, [bitmap, sourceName, fitToStage, scheduleDraw]);

  useEffect(() => {
    gridRef.current = grid;
    scheduleDraw();
  }, [grid, scheduleDraw]);

  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) {
      return;
    }

    const resize = (): void => {
      const rect = stage.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      dprRef.current = dpr;
      const deviceWidth = Math.max(1, Math.round(rect.width * dpr));
      const deviceHeight = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== deviceWidth || canvas.height !== deviceHeight) {
        canvas.width = deviceWidth;
        canvas.height = deviceHeight;
        checkerRef.current = { dpr: 0, pattern: null };
      }
      if (bitmapRef.current && !viewRef.current.initialized) {
        fitToStage();
      } else {
        scheduleDraw();
      }
    };

    const observer = new ResizeObserver(resize);
    observer.observe(stage);
    resize();
    return () => observer.disconnect();
  }, [fitToStage, scheduleDraw]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) {
      return;
    }
    const onWheel = (event: WheelEvent): void => {
      if (!bitmapRef.current) {
        return;
      }
      event.preventDefault();
      const rect = stage.getBoundingClientRect();
      const factor = Math.exp(-event.deltaY * 0.0015);
      zoomAt(
        viewRef.current.scale * factor,
        event.clientX - rect.left,
        event.clientY - rect.top,
      );
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [zoomAt]);

  useEffect(
    () => () => {
      if (frameRef.current !== 0) {
        window.cancelAnimationFrame(frameRef.current);
        frameRef.current = 0;
      }
      if (bitmapRef.current) {
        bitmapRef.current.close();
        bitmapRef.current = null;
      }
    },
    [],
  );

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (!bitmapRef.current || event.button !== 0) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      lastX: event.clientX,
      lastY: event.clientY,
    };
    setPanning(true);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    const deltaX = event.clientX - drag.lastX;
    const deltaY = event.clientY - drag.lastY;
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    viewRef.current.offsetX += deltaX;
    viewRef.current.offsetY += deltaY;
    scheduleDraw();
  };

  const endPan = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setPanning(false);
  };

  return (
    <section className="preview-card" aria-label="图片预览">
      <header className="preview-head">
        <span className="preview-head__title">预览</span>
        <span className="preview-head__sub">LIVE / CHECKERBOARD</span>
        <span key={mode} className="preview-mode-badge swap-fade" title="当前输出模式">
          {modeLabel}
        </span>

        <div className="preview-tools" role="toolbar" aria-label="预览工具">
          <button
            type="button"
            className="tool-button"
            onClick={onClear}
            disabled={!bitmap || busy || loading}
          >
            清除
          </button>
          <button
            type="button"
            className="tool-button"
            aria-pressed={grid}
            onClick={() => onGridChange(!grid)}
            disabled={!bitmap || busy}
          >
            网格
          </button>
          <button
            type="button"
            className="tool-button tool-button--icon"
            onClick={() => zoomBy(0.8)}
            disabled={!bitmap}
            aria-label="缩小"
          >
            −
          </button>
          <button
            type="button"
            className="tool-button"
            onClick={() => fitToStage()}
            disabled={!bitmap}
          >
            适合
          </button>
          <button
            type="button"
            className="tool-button tool-button--icon"
            onClick={() => zoomBy(1.25)}
            disabled={!bitmap}
            aria-label="放大"
          >
            +
          </button>
          <button
            type="button"
            className="tool-button"
            onClick={showActualSize}
            disabled={!bitmap}
          >
            1:1
          </button>
          <span className="zoom-readout" aria-live="off">
            {zoomPercent}%
          </span>
        </div>
      </header>

      <div
        ref={stageRef}
        className="preview-stage"
        data-panning={panning ? "true" : "false"}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endPan}
        onPointerCancel={endPan}
        onDoubleClick={() => fitToStage()}
      >
        <canvas
          ref={canvasRef}
          className="preview-canvas"
          role="img"
          data-testid="pixel2svg-preview"
          aria-label={
            sourceName
              ? `${sourceName} 的像素预览，${formatDimensions(width, height)}`
              : "图片预览区域"
          }
        />

        {!bitmap ? (
          <div className="preview-empty">
            <span className="preview-empty__kicker">PIXEL PREVIEW</span>
            <p className="preview-empty__title">
              {loading ? "正在解码图片…" : "把像素放进来"}
            </p>
            <p className="preview-empty__hint">
              打开、拖入或粘贴一张位图（单张上限 24 MP）。预览只在本地绘制，图片不会上传到任何服务器。
            </p>
            <button
              type="button"
              className="button button--paper"
              onClick={onOpen}
              disabled={busy || loading}
            >
              打开图片
            </button>
          </div>
        ) : null}
      </div>

      <footer className="preview-foot">
        <span>滚轮缩放 · 拖动平移 · 双击适合窗口</span>
        <span>
          {bitmap
            ? `${formatDimensions(width, height)} · ${mode === "outline" ? "轮廓" : "像素"}预览`
            : "等待图片"}
        </span>
      </footer>
    </section>
  );
}
