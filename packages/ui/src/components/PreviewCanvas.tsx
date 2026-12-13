import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import type { PixelMode } from "@pixel2svg/core";

import {
  imageRectToScreen,
  normalizeCropRegion,
  previewOutputRect,
  screenPointToImagePoint,
} from "../runtime/crop";
import type { ImagePoint } from "../runtime/crop";
import { formatDimensions } from "../runtime/format";
import { describePixel, isAlphaIgnored } from "../runtime/pixels";
import {
  previewStatusLabel,
  type PreviewStatus,
} from "../runtime/preview-status";
import type { CropRegion } from "../types";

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

interface PanDragState {
  pointerId: number;
  lastX: number;
  lastY: number;
}

interface CropDragState {
  pointerId: number;
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  rect: CropRegion | null;
}

interface HoverState {
  left: number;
  top: number;
  hex: string;
  alphaText: string;
  coordinateText: string;
  ignored: boolean;
  transparent: boolean;
  outsideCrop: boolean;
  sourceOnly: boolean;
}

export interface PreviewCanvasProps {
  /** 原图位图；用作裁剪外上下文和快路径的实际视觉输出。 */
  bitmap: ImageBitmap | null;
  /** Worker 光栅化的实际输出位图；快路径为 null。 */
  outputBitmap: ImageBitmap | null;
  /** strict/compact 快路径：视觉输出直接使用源图。 */
  outputFastPath: boolean;
  /** 输出位图对应的裁剪区域；null 表示无裁剪、覆盖整图。 */
  outputCrop: CropRegion | null;
  previewStatus: PreviewStatus;
  previewError: string | null;
  width: number;
  height: number;
  sourceName: string | null;
  mode: PixelMode;
  modeLabel: string;
  grid: boolean;
  /** 已应用的裁剪选区（原图像素坐标）；null 表示整图。 */
  crop: CropRegion | null;
  /** 是否处于拖拽框选模式。 */
  cropMode: boolean;
  /** 用于 hover 标记被 Alpha 阈值忽略的像素。 */
  alphaThreshold: number;
  /** 加载或导出期间禁用会替换/清除图片与选区的操作。 */
  busy: boolean;
  onGridChange: (grid: boolean) => void;
  onCropChange: (crop: CropRegion | null) => void;
  onCropModeChange: (active: boolean) => void;
  onCropClear: () => void;
  onClear: () => void;
  onOpen: () => void;
  loading: boolean;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function drawCropShade(
  context: CanvasRenderingContext2D,
  imageWidth: number,
  imageHeight: number,
  crop: CropRegion,
): void {
  const right = crop.x + crop.width;
  const bottom = crop.y + crop.height;

  context.fillStyle = "rgba(14, 26, 23, 0.58)";
  if (crop.y > 0) {
    context.fillRect(0, 0, imageWidth, crop.y);
  }
  if (bottom < imageHeight) {
    context.fillRect(0, bottom, imageWidth, imageHeight - bottom);
  }
  if (crop.x > 0) {
    context.fillRect(0, crop.y, crop.x, crop.height);
  }
  if (right < imageWidth) {
    context.fillRect(right, crop.y, imageWidth - right, crop.height);
  }
}

function drawCropBorder(
  context: CanvasRenderingContext2D,
  view: ViewState,
  crop: CropRegion,
): void {
  context.strokeStyle = "#e45c3a";
  context.lineWidth = 2 / view.scale;
  context.strokeRect(crop.x, crop.y, crop.width, crop.height);
}

function drawCropLabel(
  context: CanvasRenderingContext2D,
  view: ViewState,
  crop: CropRegion,
  cssWidth: number,
  cssHeight: number,
): void {
  const screen = imageRectToScreen(crop, view);
  if (
    screen.left + screen.width < 0 ||
    screen.top + screen.height < 0 ||
    screen.left > cssWidth ||
    screen.top > cssHeight
  ) {
    return;
  }
  const text = `${crop.width} × ${crop.height} px`;
  context.font = '600 11px Consolas, "SFMono-Regular", ui-monospace, monospace';
  context.textBaseline = "middle";
  const textWidth = context.measureText(text).width;
  const boxWidth = textWidth + 12;
  const boxHeight = 18;

  let boxX = screen.left;
  let boxY = screen.top - boxHeight - 6;
  if (boxY < 4) {
    boxY = screen.top + 4;
  }
  boxX = Math.min(Math.max(4, boxX), Math.max(4, cssWidth - boxWidth - 4));
  boxY = Math.min(Math.max(4, boxY), Math.max(4, cssHeight - boxHeight - 4));

  context.fillStyle = "rgba(19, 32, 29, 0.95)";
  context.fillRect(boxX, boxY, boxWidth, boxHeight);
  context.strokeStyle = "#e45c3a";
  context.lineWidth = 1;
  context.strokeRect(boxX + 0.5, boxY + 0.5, boxWidth - 1, boxHeight - 1);
  context.fillStyle = "#f3f0e8";
  context.fillText(text, boxX + 6, boxY + boxHeight / 2 + 0.5);
}

/**
 * Canvas 预览。
 *
 * 性能约定：
 * - ImageBitmap 只在解码/更换图片时创建，平移/缩放只改变 Canvas 变换；
 * - 棋盘格是缓存的 CanvasPattern；
 * - 网格与裁剪遮罩只绘制视口/选区，重绘由 requestAnimationFrame 合并；
 * - hover 用 1×1 Canvas 按像素采样，并缓存同一像素的结果。
 */
export function PreviewCanvas({
  bitmap,
  outputBitmap,
  outputFastPath,
  outputCrop,
  previewStatus,
  previewError,
  width,
  height,
  sourceName,
  mode,
  modeLabel,
  grid,
  crop,
  cropMode,
  alphaThreshold,
  busy,
  onGridChange,
  onCropChange,
  onCropModeChange,
  onCropClear,
  onClear,
  onOpen,
  loading,
}: PreviewCanvasProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bitmapRef = useRef<ImageBitmap | null>(bitmap);
  const outputBitmapRef = useRef<ImageBitmap | null>(outputBitmap);
  const outputCropRef = useRef<CropRegion | null>(outputCrop);
  const sourceNameRef = useRef<string | null>(sourceName);
  const gridRef = useRef(grid);
  const cropRef = useRef<CropRegion | null>(crop);
  const cropModeRef = useRef(cropMode);
  const alphaThresholdRef = useRef(alphaThreshold);
  const busyRef = useRef(busy);
  const viewRef = useRef<ViewState>({
    scale: 1,
    offsetX: 0,
    offsetY: 0,
    initialized: false,
  });
  const panDragRef = useRef<PanDragState | null>(null);
  const cropDragRef = useRef<CropDragState | null>(null);
  const dprRef = useRef(1);
  const checkerRef = useRef<{ dpr: number; pattern: CanvasPattern | null }>({
    dpr: 0,
    pattern: null,
  });
  const frameRef = useRef(0);
  const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sampleCacheRef = useRef<{
    bitmap: ImageBitmap;
    x: number;
    y: number;
    sample: { red: number; green: number; blue: number; alpha: number };
  } | null>(null);
  const hoverPixelRef = useRef<{ x: number; y: number } | null>(null);
  const hoverFrameRef = useRef(0);
  const pendingHoverRef = useRef<HoverState | null>(null);
  const [zoomPercent, setZoomPercent] = useState(100);
  const [panning, setPanning] = useState(false);
  const [hover, setHover] = useState<HoverState | null>(null);

  const clearHover = useCallback(() => {
    hoverPixelRef.current = null;
    pendingHoverRef.current = null;
    if (hoverFrameRef.current !== 0) {
      window.cancelAnimationFrame(hoverFrameRef.current);
      hoverFrameRef.current = 0;
    }
    setHover(null);
  }, []);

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

    const outputBitmap = outputBitmapRef.current;
    const appliedCrop = cropRef.current;
    const dragCrop = cropDragRef.current;
    const activeCrop = dragCrop ? dragCrop.rect : appliedCrop;

    if (outputBitmap) {
      const outputCrop = outputCropRef.current;
      const outputRect = previewOutputRect(
        outputCrop,
        currentBitmap.width,
        currentBitmap.height,
      );
      if (outputCrop) {
        // 裁剪外保留原图作为压暗上下文，输出位图严格放在 crop 的 x/y。
        // 用 evenodd clip 排除 crop 区域，避免输出透明像素下方透出原图颜色。
        context.save();
        context.beginPath();
        context.rect(0, 0, currentBitmap.width, currentBitmap.height);
        context.rect(
          outputCrop.x,
          outputCrop.y,
          outputCrop.width,
          outputCrop.height,
        );
        context.clip("evenodd");
        context.drawImage(currentBitmap, 0, 0);
        drawCropShade(
          context,
          currentBitmap.width,
          currentBitmap.height,
          outputCrop,
        );
        context.restore();
      }
      context.drawImage(
        outputBitmap,
        outputRect.x,
        outputRect.y,
        outputRect.width,
        outputRect.height,
      );
    } else {
      context.drawImage(currentBitmap, 0, 0);
      if (appliedCrop) {
        drawCropShade(
          context,
          currentBitmap.width,
          currentBitmap.height,
          appliedCrop,
        );
      }
    }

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

    // 拖拽中的新选区需要在输出位图/网格之上再压暗一次。
    if (dragCrop?.rect) {
      drawCropShade(
        context,
        currentBitmap.width,
        currentBitmap.height,
        dragCrop.rect,
      );
    }

    context.strokeStyle = "rgba(243, 240, 232, 0.4)";
    context.lineWidth = 1 / view.scale;
    context.strokeRect(0, 0, currentBitmap.width, currentBitmap.height);

    if (activeCrop) {
      drawCropBorder(context, view, activeCrop);
    }
    context.restore();

    if (activeCrop) {
      drawCropLabel(context, view, activeCrop, cssWidth, cssHeight);
    }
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
      clearHover();
      scheduleDraw();
    },
    [clearHover, scheduleDraw],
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
      clearHover();
      scheduleDraw();
    },
    [clearHover, scheduleDraw],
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
    clearHover();
    scheduleDraw();
  }, [clearHover, scheduleDraw]);

  useEffect(() => {
    const previousSourceName = sourceNameRef.current;
    sourceNameRef.current = sourceName;
    const previous = bitmapRef.current;
    bitmapRef.current = bitmap;
    if (previous && previous !== bitmap) {
      // 等 React 提交新位图后再关闭旧的，避免 rAF 用到已 close 的 ImageBitmap。
      previous.close();
    }
    sampleCacheRef.current = null;
    hoverPixelRef.current = null;
    cropDragRef.current = null;
    clearHover();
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
  }, [bitmap, sourceName, clearHover, fitToStage, scheduleDraw]);

  useEffect(() => {
    const previous = outputBitmapRef.current;
    outputBitmapRef.current = outputBitmap;
    outputCropRef.current = outputCrop;
    if (previous && previous !== outputBitmap) {
      // 新输出位图提交后关闭旧的；App 侧不再持有 close 责任。
      previous.close();
    }
    hoverPixelRef.current = null;
    clearHover();
    scheduleDraw();
  }, [outputBitmap, outputCrop, clearHover, scheduleDraw]);

  useEffect(() => {
    gridRef.current = grid;
    scheduleDraw();
  }, [grid, scheduleDraw]);

  useEffect(() => {
    cropRef.current = crop;
    scheduleDraw();
  }, [crop, scheduleDraw]);

  useEffect(() => {
    cropModeRef.current = cropMode;
    if (!cropMode) {
      cropDragRef.current = null;
    }
    scheduleDraw();
  }, [cropMode, scheduleDraw]);

  useEffect(() => {
    alphaThresholdRef.current = alphaThreshold;
    clearHover();
  }, [alphaThreshold, clearHover]);

  useEffect(() => {
    busyRef.current = busy;
    if (busy) {
      cropDragRef.current = null;
      panDragRef.current = null;
      setPanning(false);
      clearHover();
    }
  }, [busy, clearHover]);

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
      if (!bitmapRef.current || busyRef.current) {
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
      if (hoverFrameRef.current !== 0) {
        window.cancelAnimationFrame(hoverFrameRef.current);
        hoverFrameRef.current = 0;
      }
      if (bitmapRef.current) {
        bitmapRef.current.close();
        bitmapRef.current = null;
      }
      if (outputBitmapRef.current) {
        outputBitmapRef.current.close();
        outputBitmapRef.current = null;
      }
    },
    [],
  );

  const imagePointFromEvent = (
    event: ReactPointerEvent<HTMLDivElement>,
  ): ImagePoint | null => {
    const stage = stageRef.current;
    if (!stage) {
      return null;
    }
    const rect = stage.getBoundingClientRect();
    return screenPointToImagePoint(
      event.clientX - rect.left,
      event.clientY - rect.top,
      viewRef.current,
    );
  };

  const samplePixel = useCallback(
    (
      currentBitmap: ImageBitmap,
      x: number,
      y: number,
    ): { red: number; green: number; blue: number; alpha: number } | null => {
      const cached = sampleCacheRef.current;
      if (cached && cached.bitmap === currentBitmap && cached.x === x && cached.y === y) {
        return cached.sample;
      }
      let sampleCanvas = sampleCanvasRef.current;
      if (!sampleCanvas) {
        sampleCanvas = document.createElement("canvas");
        sampleCanvas.width = 1;
        sampleCanvas.height = 1;
        sampleCanvasRef.current = sampleCanvas;
      }
      const context = sampleCanvas.getContext("2d", { willReadFrequently: true });
      if (!context) {
        return null;
      }
      context.clearRect(0, 0, 1, 1);
      context.imageSmoothingEnabled = false;
      context.drawImage(currentBitmap, x, y, 1, 1, 0, 0, 1, 1);
      const data = context.getImageData(0, 0, 1, 1).data;
      const sample = {
        red: data[0] ?? 0,
        green: data[1] ?? 0,
        blue: data[2] ?? 0,
        alpha: data[3] ?? 0,
      };
      sampleCacheRef.current = { bitmap: currentBitmap, x, y, sample };
      return sample;
    },
    [],
  );

  const updateHover = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const stage = stageRef.current;
    const currentBitmap = bitmapRef.current;
    if (!stage || !currentBitmap) {
      clearHover();
      return;
    }
    const rect = stage.getBoundingClientRect();
    const point = screenPointToImagePoint(
      event.clientX - rect.left,
      event.clientY - rect.top,
      viewRef.current,
    );
    if (
      !Number.isFinite(point.x) ||
      !Number.isFinite(point.y) ||
      point.x < 0 ||
      point.y < 0 ||
      point.x >= currentBitmap.width ||
      point.y >= currentBitmap.height
    ) {
      clearHover();
      return;
    }

    const pixelX = Math.floor(point.x);
    const pixelY = Math.floor(point.y);
    const lastPixel = hoverPixelRef.current;
    if (lastPixel && lastPixel.x === pixelX && lastPixel.y === pixelY) {
      return;
    }
    hoverPixelRef.current = { x: pixelX, y: pixelY };

    const output = outputBitmapRef.current;
    const outputCrop = outputCropRef.current;
    let sampleBitmap = currentBitmap;
    let sampleX = pixelX;
    let sampleY = pixelY;
    let sourceOnly = !outputFastPath;
    let outsideCrop = false;

    if (output) {
      if (outputCrop) {
        const insideCrop =
          pixelX >= outputCrop.x &&
          pixelY >= outputCrop.y &&
          pixelX < outputCrop.x + outputCrop.width &&
          pixelY < outputCrop.y + outputCrop.height;
        if (insideCrop) {
          sampleBitmap = output;
          // 输出位图理论上与 crop 同尺寸；按比例映射可兼容浏览器光栅化缩放。
          sampleX = Math.min(
            output.width - 1,
            Math.floor(
              ((pixelX - outputCrop.x) * output.width) / outputCrop.width,
            ),
          );
          sampleY = Math.min(
            output.height - 1,
            Math.floor(
              ((pixelY - outputCrop.y) * output.height) / outputCrop.height,
            ),
          );
          sourceOnly = false;
        } else {
          outsideCrop = true;
        }
      } else {
        sampleBitmap = output;
        sampleX = Math.min(
          output.width - 1,
          Math.floor((pixelX * output.width) / currentBitmap.width),
        );
        sampleY = Math.min(
          output.height - 1,
          Math.floor((pixelY * output.height) / currentBitmap.height),
        );
        sourceOnly = false;
      }
    }

    const sample = samplePixel(sampleBitmap, sampleX, sampleY);
    if (!sample) {
      clearHover();
      return;
    }
    // 阈值标记依据原图 alpha；颜色/alpha 展示实际输出（裁剪外为原图）。
    const sourceSample = sourceOnly || outsideCrop
      ? sample
      : samplePixel(currentBitmap, pixelX, pixelY) ?? sample;
    const description = describePixel(
      sample,
      pixelX,
      pixelY,
      alphaThresholdRef.current,
    );
    const ignored = isAlphaIgnored(
      sourceSample.alpha,
      alphaThresholdRef.current,
    );
    const relativeX = event.clientX - rect.left;
    const relativeY = event.clientY - rect.top;
    pendingHoverRef.current = {
      left: Math.min(Math.max(4, relativeX + 14), Math.max(4, rect.width - 220)),
      top: Math.min(Math.max(4, relativeY + 14), Math.max(4, rect.height - 70)),
      hex: description.hex,
      alphaText: description.alphaText,
      coordinateText: description.coordinateText,
      ignored,
      transparent: description.transparent,
      outsideCrop,
      sourceOnly,
    };

    if (hoverFrameRef.current === 0) {
      hoverFrameRef.current = window.requestAnimationFrame(() => {
        hoverFrameRef.current = 0;
        setHover(pendingHoverRef.current);
      });
    }
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const currentBitmap = bitmapRef.current;
    if (!currentBitmap || busyRef.current || event.button !== 0) {
      return;
    }
    const point = imagePointFromEvent(event);
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    clearHover();

    if (cropModeRef.current) {
      cropDragRef.current = {
        pointerId: event.pointerId,
        startX: point.x,
        startY: point.y,
        currentX: point.x,
        currentY: point.y,
        rect: null,
      };
      setPanning(false);
      scheduleDraw();
      return;
    }

    panDragRef.current = {
      pointerId: event.pointerId,
      lastX: event.clientX,
      lastY: event.clientY,
    };
    setPanning(true);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const cropDrag = cropDragRef.current;
    if (cropDrag && cropDrag.pointerId === event.pointerId) {
      const point = imagePointFromEvent(event);
      const currentBitmap = bitmapRef.current;
      if (!point || !currentBitmap) {
        return;
      }
      cropDrag.currentX = point.x;
      cropDrag.currentY = point.y;
      cropDrag.rect = normalizeCropRegion(
        cropDrag.startX,
        cropDrag.startY,
        point.x,
        point.y,
        currentBitmap.width,
        currentBitmap.height,
      );
      scheduleDraw();
      return;
    }

    const panDrag = panDragRef.current;
    if (panDrag && panDrag.pointerId === event.pointerId) {
      const deltaX = event.clientX - panDrag.lastX;
      const deltaY = event.clientY - panDrag.lastY;
      panDrag.lastX = event.clientX;
      panDrag.lastY = event.clientY;
      viewRef.current.offsetX += deltaX;
      viewRef.current.offsetY += deltaY;
      scheduleDraw();
      return;
    }

    if (!busyRef.current) {
      updateHover(event);
    }
  };

  const releasePointer = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setPanning(false);
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const cropDrag = cropDragRef.current;
    if (cropDrag && cropDrag.pointerId === event.pointerId) {
      cropDragRef.current = null;
      releasePointer(event);
      const currentBitmap = bitmapRef.current;
      const point = imagePointFromEvent(event);
      const committed =
        currentBitmap && point
          ? normalizeCropRegion(
              cropDrag.startX,
              cropDrag.startY,
              point.x,
              point.y,
              currentBitmap.width,
              currentBitmap.height,
            )
          : cropDrag.rect;
      if (committed) {
        onCropChange(committed);
      }
      scheduleDraw();
      return;
    }

    const panDrag = panDragRef.current;
    if (panDrag && panDrag.pointerId === event.pointerId) {
      panDragRef.current = null;
      releasePointer(event);
    }
  };

  const handlePointerCancel = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const cropDrag = cropDragRef.current;
    if (cropDrag && cropDrag.pointerId === event.pointerId) {
      cropDragRef.current = null;
      releasePointer(event);
      scheduleDraw();
      return;
    }
    const panDrag = panDragRef.current;
    if (panDrag && panDrag.pointerId === event.pointerId) {
      panDragRef.current = null;
      releasePointer(event);
    }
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
            className="tool-button"
            aria-pressed={cropMode}
            onClick={() => onCropModeChange(!cropMode)}
            disabled={!bitmap || busy}
            data-testid="pixel2svg-crop-mode"
            title={cropMode ? "退出裁剪模式（保留选区）" : "进入裁剪：在图上拖出矩形选区"}
          >
            裁剪
          </button>
          <button
            type="button"
            className="tool-button"
            onClick={onCropClear}
            disabled={!crop || busy}
            data-testid="pixel2svg-crop-clear"
            title="清除裁剪选区"
          >
            清除选区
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
        data-testid="pixel2svg-stage"
        data-panning={panning ? "true" : "false"}
        data-cropmode={cropMode ? "true" : "false"}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onPointerLeave={clearHover}
        onDoubleClick={() => {
          if (!cropMode && !busy) {
            fitToStage();
          }
        }}
      >
        <canvas
          ref={canvasRef}
          className="preview-canvas"
          role="img"
          data-testid="pixel2svg-preview"
          aria-label={
            sourceName
              ? `${sourceName} 的${
                  outputBitmap || outputFastPath ? "输出" : "像素"
                }预览，${formatDimensions(width, height)}`
              : "图片预览区域"
          }
        />

        {hover && bitmap ? (
          <div
            className="pixel-hover"
            style={{ left: `${hover.left}px`, top: `${hover.top}px` }}
            role="status"
            aria-live="off"
            data-testid="pixel2svg-hover"
          >
            <span
              className="pixel-hover__swatch"
              style={{ backgroundColor: hover.hex }}
              aria-hidden="true"
            />
            <span className="pixel-hover__hex">{hover.hex}</span>
            <span className="pixel-hover__meta">{hover.alphaText}</span>
            <span className="pixel-hover__meta">{hover.coordinateText}</span>
            {hover.outsideCrop ? (
              <span className="pixel-hover__flag">裁剪外·原图</span>
            ) : hover.ignored ? (
              <span className="pixel-hover__flag">阈值忽略</span>
            ) : hover.transparent ? (
              <span className="pixel-hover__flag">透明</span>
            ) : hover.sourceOnly ? (
              <span className="pixel-hover__flag">原图</span>
            ) : null}
          </div>
        ) : null}

        {previewStatusLabel(previewStatus, previewError) ? (
          <div
            className={
              previewStatus === "error"
                ? "preview-output-status preview-output-status--error"
                : "preview-output-status"
            }
            role="status"
            aria-live="polite"
            data-testid="pixel2svg-preview-status"
          >
            {previewStatusLabel(previewStatus, previewError)}
            {previewStatus === "error" ? (
              <span className="preview-output-status__hint">
                当前显示原图；导出仍使用相同设置。
              </span>
            ) : null}
          </div>
        ) : null}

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
        <span>
          {cropMode
            ? "拖动框选裁剪区域 · Esc 取消裁剪"
            : "滚轮缩放 · 拖动平移 · 双击适合窗口"}
        </span>
        <span>
          {bitmap
            ? `${formatDimensions(width, height)}${
                crop ? ` · 选区 ${formatDimensions(crop.width, crop.height)}` : ""
              } · ${
                outputBitmap || outputFastPath
                  ? previewStatus === "settling" || previewStatus === "updating"
                    ? "旧预览 · 待更新"
                    : outputFastPath
                      ? "输出预览（快速）"
                      : "输出预览"
                  : previewStatus === "settling" || previewStatus === "updating"
                    ? "原图 · 待更新"
                    : previewStatus === "error"
                      ? "原图（输出预览失败）"
                      : "原图"
              }`
            : "等待图片"}
        </span>
      </footer>
    </section>
  );
}
