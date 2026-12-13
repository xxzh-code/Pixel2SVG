import type {
  DecodedImageInfo,
  ExportRequestOptions,
  ExportStats,
  PreviewRequestOptions,
  PreviewStats,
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

/** 单飞调度下，尚未开始的预览被更新的设置/导出取代。 */
export class PreviewSupersededError extends Error {
  constructor(message = "预览请求已被更新的设置或导出取代。") {
    super(message);
    this.name = "PreviewSupersededError";
  }
}

export interface ExportOutcome {
  stats: ExportStats;
  svgBytes: ArrayBuffer;
  elapsedMs: number;
}

/** 实际输出预览：完整路径带 Worker 位图；快路径只带统计，复用源图。 */
export interface PreviewOutcome {
  bitmap: ImageBitmap | null;
  /** true 表示视觉预览直接使用源 ImageBitmap（strict/compact 快路径）。 */
  fastPath: boolean;
  width: number;
  height: number;
  elapsedMs: number;
  stats: PreviewStats;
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

interface PreviewJob {
  options: PreviewRequestOptions;
  resolve: (outcome: PreviewOutcome) => void;
  reject: (error: unknown) => void;
  requestId?: number;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return typeof error === "string" ? error : "未知错误。";
}

/**
 * 受控的主线程 SVG 回退。
 *
 * 只在 Worker 无法解码 SVG、回传 svgBytes 时调用；客户端单飞槽位保证同一时刻
 * 最多一个回退。先 createImageBitmap(Blob)，失败再 <img> + Canvas 一次绘制，
 * 不做逐像素循环。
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
    // 继续 <img> 路径。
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
    if (width !== expectedWidth || height !== expectedHeight) {
      throw new Error(
        `主线程 SVG 尺寸不匹配（${width}×${height}，期望 ` +
          `${expectedWidth}×${expectedHeight}）。`,
      );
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
  /** 单飞：最多一个 preview 请求在 Worker 中执行。 */
  private activePreview: PreviewJob | null = null;
  /** 等待中的最新 preview；只保留最后一个，旧 job 会被 supersede。 */
  private queuedPreview: PreviewJob | null = null;
  /** 防御性单槽：同一时刻只允许一个主线程 SVG 回退。 */
  private fallbackInFlight = false;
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
      case "previewed": {
        if (!pending) {
          response.bitmap?.close();
          return;
        }

        if (response.bitmap) {
          this.pending.delete(response.requestId);
          pending.resolve({
            bitmap: response.bitmap,
            fastPath: response.fastPath === true,
            width: response.width,
            height: response.height,
            elapsedMs: response.elapsedMs,
            stats: response.stats,
            ...(response.crop ? { crop: response.crop } : {}),
          } satisfies PreviewOutcome);
          break;
        }

        if (response.fastPath === true) {
          this.pending.delete(response.requestId);
          pending.resolve({
            bitmap: null,
            fastPath: true,
            width: response.width,
            height: response.height,
            elapsedMs: response.elapsedMs,
            stats: response.stats,
            ...(response.crop ? { crop: response.crop } : {}),
          } satisfies PreviewOutcome);
          break;
        }

        if (!response.svgBytes) {
          this.pending.delete(response.requestId);
          pending.reject(
            new WorkerRequestError(
              "PreviewRasterizeError",
              "Worker 未返回预览位图、快路径标记或 SVG 回退数据。",
            ),
          );
          break;
        }

        if (this.fallbackInFlight) {
          this.pending.delete(response.requestId);
          pending.reject(
            new WorkerRequestError(
              "PreviewRasterizeError",
              "已有一个主线程 SVG 光栅化在进行。",
            ),
          );
          break;
        }

        // Worker 不支持 SVG 解码时的受控单次回退。active preview 在 fallback
        // 完成前不结束，client 的单飞队列因此不会并发启动第二个回退。
        this.fallbackInFlight = true;
        try {
          const blob = new Blob([response.svgBytes], {
            type: "image/svg+xml",
          });
          const bitmap = await rasterizeSvgBlob(
            blob,
            response.width,
            response.height,
          );
          if (!this.pending.has(response.requestId)) {
            bitmap.close();
            return;
          }
          this.pending.delete(response.requestId);
          pending.resolve({
            bitmap,
            fastPath: false,
            width: response.width,
            height: response.height,
            elapsedMs: response.elapsedMs,
            stats: response.stats,
            ...(response.crop ? { crop: response.crop } : {}),
          } satisfies PreviewOutcome);
        } catch (error) {
          if (!this.pending.has(response.requestId)) {
            return;
          }
          this.pending.delete(response.requestId);
          pending.reject(
            new WorkerRequestError(
              "PreviewRasterizeError",
              error instanceof Error
                ? `输出预览光栅化失败：${error.message}`
                : "输出预览光栅化失败。",
            ),
          );
        } finally {
          this.fallbackInFlight = false;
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
    const queued = this.queuedPreview;
    this.queuedPreview = null;
    this.activePreview = null;
    this.pending.clear();
    this.loadToken += 1;
    this.activeDecode = null;
    this.decodedInfo = null;
    this.worker?.terminate();
    this.worker = null;
    for (const pending of entries) {
      pending.reject(error);
    }
    queued?.reject(error);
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
    this.rejectQueuedPreview(
      new PreviewSupersededError("已开始载入新图片，旧预览请求被取代。"),
    );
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

  /**
   * 生成“实际输出”预览（单飞）。
   *
   * - 同一时刻最多 1 个 preview 在 Worker 中；
   * - 已有请求时只保留最新一个 pending，旧 pending 立即以
   *   `PreviewSupersededError` 拒绝，不再向 Worker 排队；
   * - 当前请求结束后只启动最新 pending。
   */
  async preview(options: PreviewRequestOptions): Promise<PreviewOutcome> {
    this.ensureUsable();
    await this.ensureDecoded();
    return new Promise<PreviewOutcome>((resolve, reject) => {
      const job: PreviewJob = { options, resolve, reject };
      if (this.activePreview) {
        this.rejectQueuedPreview(
          new PreviewSupersededError("预览设置已更新，旧请求被取代。"),
        );
        this.queuedPreview = job;
        return;
      }
      this.startPreview(job);
    });
  }

  /** 丢弃尚未开始的 preview；正在 Worker 中执行的请求无法抢占。 */
  cancelPendingPreview(): void {
    this.rejectQueuedPreview(new PreviewSupersededError("预览已被取消。"));
  }

  private rejectQueuedPreview(error: Error): void {
    const queued = this.queuedPreview;
    this.queuedPreview = null;
    queued?.reject(error);
  }

  private startPreview(job: PreviewJob): void {
    if (this.disposed) {
      job.reject(new Error("转换 Worker 已关闭。"));
      return;
    }
    let worker: Worker;
    try {
      worker = this.spawnWorker();
    } catch (error) {
      job.reject(error);
      return;
    }
    const requestId = this.nextRequestId();
    job.requestId = requestId;
    this.activePreview = job;
    this.pending.set(requestId, {
      resolve: (value) => this.finishPreview(job, null, value as PreviewOutcome),
      reject: (error) => this.finishPreview(job, error),
    });
    const request: WorkerRequest = {
      type: "preview",
      requestId,
      options: job.options,
    };
    try {
      worker.postMessage(request);
    } catch (error) {
      this.pending.delete(requestId);
      this.finishPreview(job, error);
    }
  }

  private finishPreview(
    job: PreviewJob,
    error: unknown,
    outcome?: PreviewOutcome,
  ): void {
    if (this.activePreview?.requestId === job.requestId) {
      this.activePreview = null;
    }
    if (error) {
      job.reject(error);
    } else if (outcome) {
      job.resolve(outcome);
    }

    const next = this.queuedPreview;
    this.queuedPreview = null;
    if (!next) {
      return;
    }
    if (this.disposed || !this.worker) {
      next.reject(new PreviewSupersededError("预览 Worker 已关闭。"));
      return;
    }
    this.startPreview(next);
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
    const queued = this.queuedPreview;
    this.queuedPreview = null;
    this.activePreview = null;
    this.pending.clear();
    this.loadToken += 1;
    this.worker.terminate();
    this.worker = null;
    this.decodedInfo = null;
    this.activeDecode = null;
    for (const pending of entries) {
      pending.reject(error);
    }
    queued?.reject(error);
  }

  /** 释放 Worker 中的位图，但保留当前 File，之后可重新解码。 */
  resetSource(): void {
    this.loadToken += 1;
    this.rejectQueuedPreview(
      new PreviewSupersededError("源图已清除，预览请求被取消。"),
    );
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
    const queued = this.queuedPreview;
    this.queuedPreview = null;
    this.activePreview = null;
    this.pending.clear();
    this.worker?.terminate();
    this.worker = null;
    this.decodedInfo = null;
    this.activeDecode = null;
    this.file = null;
    for (const pending of entries) {
      pending.reject(error);
    }
    queued?.reject(error);
  }
}

/** 把任意错误转成界面可展示的文案。 */
export function describeWorkerError(error: unknown): string {
  if (error instanceof WorkerRequestError) {
    return error.message;
  }
  return errorMessage(error);
}
