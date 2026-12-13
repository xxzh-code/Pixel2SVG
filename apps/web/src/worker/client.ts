import type {
  DecodedImageInfo,
  ExportRequestOptions,
  ExportStats,
  MeasureResult,
  PreviewRequestOptions,
  WorkerRequest,
  WorkerResponse,
} from "./protocol";
import { isWorkerResponse } from "./protocol";
import type { CropRegion } from "@pixel2svg/ui";

/** 用户在导出过程中点了取消。 */
export class ExportCancelledError extends Error {
  constructor(message = "导出已取消。") {
    super(message);
    this.name = "ExportCancelledError";
  }
}

/** Worker 或解码/导出过程抛出的可展示错误。 */
export class WorkerRequestError extends Error {
  readonly workerErrorName: string;

  constructor(workerErrorName: string, message: string) {
    super(message);
    this.name = workerErrorName || "WorkerRequestError";
    this.workerErrorName = workerErrorName || "WorkerRequestError";
  }
}

export interface ExportOutcome {
  stats: ExportStats;
  svgBytes: ArrayBuffer;
  elapsedMs: number;
}

/** 实际输出预览：光栅化后的位图 + 它对应的裁剪位置。 */
export interface PreviewOutcome {
  bitmap: ImageBitmap;
  width: number;
  height: number;
  elapsedMs: number;
  crop?: CropRegion;
}

export interface ConversionWorkerHandlers {
  /** 每次成功解码后调用；同一张原图重解码时不会重复调用（预览保持原样）。 */
  onDecoded?: (info: DecodedImageInfo, bitmap: ImageBitmap) => void;
  /** Worker 自身崩溃等无法归属到单个请求的故障。 */
  onFatal?: (message: string) => void;
}

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  onProgress?: (done: number, total: number) => void;
  /** 解码请求对应的 load token；用于忽略被新加载覆盖的旧解码。 */
  fileToken?: number;
}

interface ActiveDecode {
  file: File;
  token: number;
  promise: Promise<DecodedImageInfo>;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return typeof error === "string" ? error : "未知错误。";
}

/**
 * 把 SVG Blob 光栅化为 ImageBitmap。
 *
 * Worker 内已优先尝试 createImageBitmap；浏览器对 SVG 的支持并不完全一致，
 * 因此主线程再走一次：createImageBitmap(Blob) → <img> + Canvas → ImageData。
 * 全部失败才抛错，由 App 显示明确的“输出预览失败”状态，不静默回退原图。
 */
async function rasterizeSvgBlob(
  blob: Blob,
  expectedWidth: number,
  expectedHeight: number,
): Promise<ImageBitmap> {
  try {
    const bitmap = await createImageBitmap(blob);
    if (
      bitmap.width === expectedWidth &&
      bitmap.height === expectedHeight
    ) {
      return bitmap;
    }
    bitmap.close();
  } catch {
    // 继续尝试 <img> 路径。
  }

  if (typeof document === "undefined" || typeof Image === "undefined") {
    throw new Error("当前环境无法光栅化 SVG 预览。");
  }

  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("SVG 图像加载失败。"));
      image.src = url;
    });

    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    if (width <= 0 || height <= 0) {
      throw new Error("SVG 图像尺寸无效。");
    }

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("无法创建 SVG 光栅化 Canvas。");
    }
    context.imageSmoothingEnabled = false;
    context.drawImage(image, 0, 0);

    try {
      return await createImageBitmap(canvas);
    } catch {
      return await createImageBitmap(
        context.getImageData(0, 0, width, height),
      );
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * 转换 Worker 的主线程客户端。
 *
 * 设计要点：
 * - RGBA 与 `BitmapImage` 只保存在 Worker 里，主线程只拿到元数据和预览用 ImageBitmap；
 * - 取消导出使用 `Worker.terminate()`，立即停止同步计算，然后重建 Worker；
 *   下次导出会按需从原始 File 重新解码；
 * - 同一张原图重解码后不再次交付预览位图，避免取消导出后预览重新 fit；
 * - `loadFile` 可重入：新的加载会递增 token，旧解码结果只 resolve 自己的 promise，
 *   不会覆盖新来源的状态或预览。
 */
export class ConversionWorkerClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, PendingRequest>();
  private file: File | null = null;
  private decodedInfo: DecodedImageInfo | null = null;
  private activeDecode: ActiveDecode | null = null;
  /** 每次新载入/取消/清空都会递增；旧请求返回时用它判断是否还属于当前来源。 */
  private loadToken = 0;
  /** 当前原图的预览是否已交付给主线程；重解码时复用已有预览。 */
  private previewDelivered = false;
  private disposed = false;

  constructor(private readonly handlers: ConversionWorkerHandlers = {}) {}

  private ensureUsable(): void {
    if (this.disposed) {
      throw new Error("转换 Worker 已关闭。");
    }
  }

  private spawnWorker(): Worker {
    this.ensureUsable();
    if (this.worker) {
      return this.worker;
    }
    const worker = new Worker(new URL("./pixel2svg.worker.ts", import.meta.url), {
      type: "module",
      name: "pixel2svg-conversion",
    });
    worker.onmessage = (event: MessageEvent<unknown>) => {
      void this.handleMessage(event.data);
    };
    worker.onerror = (event: ErrorEvent) => {
      event.preventDefault();
      const message = event.message || "转换 Worker 发生错误。";
      this.failAll(new WorkerRequestError("WorkerError", message));
      this.handlers.onFatal?.(message);
    };
    worker.onmessageerror = () => {
      const message = "无法读取转换 Worker 的消息。";
      this.failAll(new WorkerRequestError("WorkerMessageError", message));
      this.handlers.onFatal?.(message);
    };
    this.worker = worker;
    return worker;
  }

  private async handleMessage(payload: unknown): Promise<void> {
    if (!isWorkerResponse(payload)) {
      return;
    }
    const response: WorkerResponse = payload;
    const pending = this.pending.get(response.requestId);

    switch (response.type) {
      case "decoded": {
        if (!pending) {
          // 请求已被取消/清理，位图没有所有者，显式释放。
          response.bitmap.close();
          return;
        }
        this.pending.delete(response.requestId);
        const isCurrent =
          pending.fileToken !== undefined && pending.fileToken === this.loadToken;
        if (isCurrent) {
          this.decodedInfo = response.info;
          if (this.previewDelivered) {
            // 同一来源的重解码（例如取消导出后再次导出）：主线程已有预览，
            // 关闭新位图，避免替换 ImageBitmap 导致 PreviewCanvas 重新 fit。
            response.bitmap.close();
          } else {
            this.previewDelivered = true;
            pending.resolve(response.info);
            this.handlers.onDecoded?.(response.info, response.bitmap);
            return;
          }
        } else {
          // 旧加载已被新加载覆盖：只完成它自己的 promise，不碰当前状态。
          response.bitmap.close();
        }
        pending.resolve(response.info);
        break;
      }
      case "export-progress": {
        pending?.onProgress?.(response.done, response.total);
        break;
      }
      case "exported": {
        this.pending.delete(response.requestId);
        pending?.resolve({
          stats: response.stats,
          svgBytes: response.svgBytes,
          elapsedMs: response.elapsedMs,
        });
        break;
      }
      case "measured": {
        this.pending.delete(response.requestId);
        pending?.resolve(response.result);
        break;
      }
      case "previewed": {
        this.pending.delete(response.requestId);
        if (!pending) {
          response.bitmap?.close();
          return;
        }
        try {
          let bitmap = response.bitmap ?? null;
          if (!bitmap && response.svgBytes) {
            // Worker 无法光栅化 SVG 时的显式回退：主线程尝试 createImageBitmap/Canvas。
            const blob = new Blob([response.svgBytes], { type: "image/svg+xml" });
            bitmap = await rasterizeSvgBlob(
              blob,
              response.width,
              response.height,
            );
          }
          if (!bitmap) {
            throw new Error("输出预览 SVG 光栅化失败。");
          }
          pending.resolve({
            bitmap,
            width: response.width,
            height: response.height,
            elapsedMs: response.elapsedMs,
            ...(response.crop ? { crop: response.crop } : {}),
          } satisfies PreviewOutcome);
        } catch (error) {
          pending.reject(
            new WorkerRequestError(
              "PreviewRasterizeError",
              error instanceof Error
                ? `输出预览光栅化失败：${error.message}`
                : "输出预览光栅化失败。",
            ),
          );
        }
        break;
      }
      case "failed": {
        this.pending.delete(response.requestId);
        pending?.reject(new WorkerRequestError(response.errorName, response.message));
        break;
      }
      case "cancelled": {
        this.pending.delete(response.requestId);
        pending?.reject(new ExportCancelledError(response.message ?? "导出已取消。"));
        break;
      }
      default:
        break;
    }
  }

  private failAll(error: Error): void {
    const entries = [...this.pending.values()];
    this.pending.clear();
    this.loadToken += 1;
    this.activeDecode = null;
    this.decodedInfo = null;
    this.worker?.terminate();
    this.worker = null;
    for (const pending of entries) {
      pending.reject(error);
    }
  }

  private nextRequestId(): number {
    const id = this.nextId;
    this.nextId += 1;
    return id;
  }

  private startDecode(file: File, token: number): Promise<DecodedImageInfo> {
    const worker = this.spawnWorker();
    const promise = (async (): Promise<DecodedImageInfo> => {
      const bytes = await file.arrayBuffer();
      // 读取字节期间可能已经开始更新的加载；旧请求仍发送，但 token 会把它隔离。
      const requestId = this.nextRequestId();
      return new Promise<DecodedImageInfo>((resolve, reject) => {
        this.pending.set(requestId, {
          resolve: (value) => resolve(value as DecodedImageInfo),
          reject,
          fileToken: token,
        });
        const request: WorkerRequest = {
          type: "decode",
          requestId,
          bytes,
          file: {
            name: file.name || "clipboard.png",
            mime: file.type || "",
            size: file.size,
          },
        };
        worker.postMessage(request, [bytes]);
      });
    })();

    const active: ActiveDecode = { file, token, promise };
    this.activeDecode = active;
    promise.then(
      () => {
        if (this.activeDecode === active) {
          this.activeDecode = null;
        }
      },
      () => {
        if (this.activeDecode === active) {
          this.activeDecode = null;
        }
      },
    );
    return promise;
  }

  /** 载入一张图片；解码完成后通过 `onDecoded` 交付预览位图。 */
  loadFile(file: File): Promise<DecodedImageInfo> {
    this.ensureUsable();
    const previousFile = this.file;
    const previousInfo = this.decodedInfo;
    const previousPreviewDelivered = this.previewDelivered;
    const token = this.loadToken + 1;
    this.loadToken = token;
    this.file = file;
    this.decodedInfo = null;
    this.previewDelivered = false;

    const promise = this.startDecode(file, token);
    return promise.catch((error: unknown) => {
      // 如果这次加载仍是当前文件（没有更新的加载/清空），退回上一张可导出的文件。
      // Worker 崩溃（failAll）后旧位图已不可用，此时只能恢复 File，让下次操作重新解码。
      if (this.file === file) {
        this.file = previousFile;
        this.decodedInfo = this.worker ? previousInfo : null;
        this.previewDelivered = previousPreviewDelivered;
        if (this.activeDecode?.token === token) {
          this.activeDecode = null;
        }
      }
      throw error;
    });
  }

  private async ensureDecoded(): Promise<void> {
    if (this.decodedInfo && this.worker) {
      return;
    }
    const file = this.file;
    if (!file) {
      throw new Error("尚未选择图片。");
    }
    if (
      this.activeDecode &&
      this.activeDecode.file === file &&
      this.activeDecode.token === this.loadToken
    ) {
      await this.activeDecode.promise;
      return;
    }
    await this.startDecode(file, this.loadToken);
  }

  /** 在 Worker 中调用 core `exportSvg`；进度通过回调上报。 */
  async exportSvg(
    options: ExportRequestOptions,
    onProgress?: (done: number, total: number) => void,
  ): Promise<ExportOutcome> {
    this.ensureUsable();
    await this.ensureDecoded();
    const worker = this.spawnWorker();
    const requestId = this.nextRequestId();
    return new Promise<ExportOutcome>((resolve, reject) => {
      this.pending.set(requestId, {
        resolve: (value) => resolve(value as ExportOutcome),
        reject,
        onProgress,
      });
      const request: WorkerRequest = { type: "export", requestId, options };
      worker.postMessage(request);
    });
  }

  /** 统计形状数量/预计体积；大图在 Worker 内会跳过 merged/outline 统计。 */
  async measure(options: ExportRequestOptions): Promise<MeasureResult> {
    this.ensureUsable();
    await this.ensureDecoded();
    const worker = this.spawnWorker();
    const requestId = this.nextRequestId();
    return new Promise<MeasureResult>((resolve, reject) => {
      this.pending.set(requestId, {
        resolve: (value) => resolve(value as MeasureResult),
        reject,
      });
      const request: WorkerRequest = { type: "measure", requestId, options };
      worker.postMessage(request);
    });
  }

  /**
   * 生成“实际输出”预览。
   *
   * Worker 用与导出相同的 mode/tolerance/alpha/crop 调 core exportSvg（scale=1），
   * 再把 SVG 光栅化为 ImageBitmap；失败时由主线程 rasterize 或抛错。
   */
  async preview(options: PreviewRequestOptions): Promise<PreviewOutcome> {
    this.ensureUsable();
    await this.ensureDecoded();
    const worker = this.spawnWorker();
    const requestId = this.nextRequestId();
    return new Promise<PreviewOutcome>((resolve, reject) => {
      this.pending.set(requestId, {
        resolve: (value) => resolve(value as PreviewOutcome),
        reject,
      });
      const request: WorkerRequest = { type: "preview", requestId, options };
      worker.postMessage(request);
    });
  }

  /**
   * 立即取消当前导出。
   *
   * 同步的 SVG 生成无法在 Worker 内部响应消息，所以直接 terminate；
   * 下一轮操作会重建 Worker 并按需重新解码。预览与已交付的 ImageBitmap 保留，
   * 同一来源重解码时不再交给主线程，用户缩放/平移不会被重置。
   */
  cancelExport(): void {
    if (!this.worker) {
      return;
    }
    const error = new ExportCancelledError();
    const entries = [...this.pending.values()];
    this.pending.clear();
    this.loadToken += 1;
    this.worker.terminate();
    this.worker = null;
    this.decodedInfo = null;
    this.activeDecode = null;
    for (const pending of entries) {
      pending.reject(error);
    }
  }

  /** 释放 Worker 中的位图，但保留当前 File，之后可重新解码。 */
  resetSource(): void {
    this.loadToken += 1;
    this.file = null;
    this.decodedInfo = null;
    this.activeDecode = null;
    this.previewDelivered = false;
    if (this.worker) {
      const request: WorkerRequest = { type: "reset" };
      this.worker.postMessage(request);
    }
  }

  /** 彻底关闭；组件卸载时调用。 */
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.loadToken += 1;
    const error = new Error("转换 Worker 已关闭。");
    const entries = [...this.pending.values()];
    this.pending.clear();
    this.worker?.terminate();
    this.worker = null;
    this.decodedInfo = null;
    this.activeDecode = null;
    this.file = null;
    for (const pending of entries) {
      pending.reject(error);
    }
  }
}

/** 把任意错误转成界面可展示的文案。 */
export function describeWorkerError(error: unknown): string {
  if (error instanceof WorkerRequestError) {
    return error.message;
  }
  return errorMessage(error);
}
