import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ConversionWorkerClient,
  ExportCancelledError,
  WorkerRequestError,
} from "../../apps/web/src/worker/client";
import type {
  DecodedImageInfo,
  ExportRequestOptions,
  ExportStats,
  WorkerRequest,
} from "../../apps/web/src/worker/protocol";

const info: DecodedImageInfo = {
  width: 48,
  height: 36,
  format: "PNG",
  formatLabel: "PNG",
  mime: "image/png",
  frames: 1,
  opaqueCount: 1716,
  translucentCount: 0,
  sourceName: "demo.png",
  fileSize: 1234,
};

const stats: ExportStats = {
  rectCount: 1716,
  colorPaths: 0,
  width: 48,
  height: 36,
  displayWidth: 48,
  displayHeight: 36,
  byteLength: 4096,
};

const previewStats = {
  width: 20,
  height: 10,
  pixelCount: 200,
  opaqueCount: 150,
  translucentCount: 2,
  shapeCount: 12,
  byteSize: 777,
};

const options: ExportRequestOptions = {
  mode: "strict",
  tolerance: 0,
  alphaThreshold: 0,
  scale: 1,
};

class FakeWorker {
  static instances: FakeWorker[] = [];

  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  readonly posted: WorkerRequest[] = [];
  terminated = false;

  constructor(
    readonly url: URL,
    readonly workerOptions?: WorkerOptions,
  ) {
    FakeWorker.instances.push(this);
  }

  postMessage(message: WorkerRequest): void {
    this.posted.push(message);
  }

  terminate(): void {
    this.terminated = true;
  }

  emit(payload: unknown): void {
    this.onmessage?.({ data: payload } as MessageEvent<unknown>);
  }

  lastRequest(): WorkerRequest {
    const request = this.posted.at(-1);
    if (!request) {
      throw new Error("fake worker received no requests");
    }
    return request;
  }
}

function decodeRequest(): Extract<WorkerRequest, { type: "decode" }> {
  const request = FakeWorker.instances.at(-1)?.lastRequest();
  if (!request || request.type !== "decode") {
    throw new Error("expected a decode request");
  }
  return request;
}

async function waitForRequest(worker: FakeWorker, type: WorkerRequest["type"]): Promise<void> {
  await vi.waitFor(() => {
    expect(worker.posted.some((request) => request.type === type)).toBe(true);
  });
}

function fakeBitmap(): { bitmap: ImageBitmap; close: ReturnType<typeof vi.fn> } {
  const close = vi.fn();
  return {
    bitmap: { width: 48, height: 36, close } as unknown as ImageBitmap,
    close,
  };
}

async function waitForFirstWorkerDecode(): Promise<FakeWorker> {
  await vi.waitFor(() => {
    const worker = FakeWorker.instances[0];
    expect(worker?.posted.some((request) => request.type === "decode")).toBe(true);
  });
  return FakeWorker.instances[0]!;
}

describe("ConversionWorkerClient", () => {
  beforeEach(() => {
    FakeWorker.instances = [];
    vi.stubGlobal("Worker", FakeWorker);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("decodes a file and delivers the preview bitmap", async () => {
    const onDecoded = vi.fn();
    const client = new ConversionWorkerClient({ onDecoded });
    const file = new File([new Uint8Array([1, 2, 3, 4])], "demo.png", {
      type: "image/png",
    });

    const loadPromise = client.loadFile(file);
    await vi.waitFor(() => {
      expect(FakeWorker.instances).toHaveLength(1);
      expect(FakeWorker.instances[0]!.posted).toHaveLength(1);
    });

    const worker = FakeWorker.instances[0]!;
    const request = decodeRequest();
    expect(request.file).toEqual({ name: "demo.png", mime: "image/png", size: 4 });
    expect(request.bytes).toBeInstanceOf(ArrayBuffer);

    const { bitmap } = fakeBitmap();
    worker.emit({ type: "decoded", requestId: request.requestId, bitmap, info });

    await expect(loadPromise).resolves.toEqual(info);
    expect(onDecoded).toHaveBeenCalledWith(info, bitmap);
    client.dispose();
  });

  it("ignores a stale decode when a new load starts before it finishes", async () => {
    const onDecoded = vi.fn();
    const client = new ConversionWorkerClient({ onDecoded });
    const fileA = new File([new Uint8Array([1])], "a.png", { type: "image/png" });
    const fileB = new File([new Uint8Array([2])], "b.png", { type: "image/png" });

    const promiseA = client.loadFile(fileA);
    const promiseB = client.loadFile(fileB);
    await vi.waitFor(() => {
      const worker = FakeWorker.instances[0];
      expect(worker?.posted.filter((request) => request.type === "decode")).toHaveLength(2);
    });
    const worker = FakeWorker.instances[0]!;
    const requests = worker.posted.filter(
      (request): request is Extract<WorkerRequest, { type: "decode" }> =>
        request.type === "decode",
    );
    const requestA = requests.find((request) => request.file.name === "a.png");
    const requestB = requests.find((request) => request.file.name === "b.png");
    expect(requestA).toBeDefined();
    expect(requestB).toBeDefined();

    const stale = fakeBitmap();
    worker.emit({
      type: "decoded",
      requestId: requestA!.requestId,
      bitmap: stale.bitmap,
      info,
    });
    // 旧解码只完成自己的 promise，不交付预览、不覆盖当前来源。
    await expect(promiseA).resolves.toEqual(info);
    expect(stale.close).toHaveBeenCalledTimes(1);
    expect(onDecoded).not.toHaveBeenCalled();

    const current = fakeBitmap();
    worker.emit({
      type: "decoded",
      requestId: requestB!.requestId,
      bitmap: current.bitmap,
      info: { ...info, sourceName: "b.png" },
    });
    await expect(promiseB).resolves.toEqual({ ...info, sourceName: "b.png" });
    expect(onDecoded).toHaveBeenCalledTimes(1);
    expect(onDecoded).toHaveBeenCalledWith(
      { ...info, sourceName: "b.png" },
      current.bitmap,
    );
    expect(current.close).not.toHaveBeenCalled();
    client.dispose();
  });

  it("streams export progress and returns SVG bytes", async () => {
    const client = new ConversionWorkerClient();
    const file = new File([new Uint8Array([1])], "demo.png", { type: "image/png" });

    const loadPromise = client.loadFile(file);
    const worker = await waitForFirstWorkerDecode();
    worker.emit({
      type: "decoded",
      requestId: decodeRequest().requestId,
      bitmap: fakeBitmap().bitmap,
      info,
    });
    await loadPromise;

    const progress: Array<[number, number]> = [];
    const exportPromise = client.exportSvg(options, (done, total) => {
      progress.push([done, total]);
    });
    await waitForRequest(worker, "export");
    const request = worker.lastRequest();
    if (request.type !== "export") {
      throw new Error("expected export request");
    }
    expect(request.options).toEqual(options);

    worker.emit({
      type: "export-progress",
      requestId: request.requestId,
      done: 5,
      total: 10,
    });
    expect(progress).toEqual([[5, 10]]);

    const svgBytes = new TextEncoder().encode("<svg/>").buffer;
    worker.emit({
      type: "exported",
      requestId: request.requestId,
      svgBytes,
      stats,
      elapsedMs: 12,
    });
    await expect(exportPromise).resolves.toEqual({ stats, svgBytes, elapsedMs: 12 });
    client.dispose();
  });

  it("rejects a failed request with the worker error name", async () => {
    const client = new ConversionWorkerClient();
    const file = new File([new Uint8Array([1])], "demo.png", { type: "image/png" });
    const loadPromise = client.loadFile(file);
    const worker = await waitForFirstWorkerDecode();
    const request = decodeRequest();

    worker.emit({
      type: "failed",
      requestId: request.requestId,
      errorName: "UnsupportedImageFormatError",
      message: "TIFF 暂不支持",
    });

    await expect(loadPromise).rejects.toBeInstanceOf(WorkerRequestError);
    await expect(loadPromise).rejects.toMatchObject({
      name: "UnsupportedImageFormatError",
      message: "TIFF 暂不支持",
    });
    client.dispose();
  });

  it("cancels by terminating the worker and re-decoding on the next operation", async () => {
    const client = new ConversionWorkerClient();
    const file = new File([new Uint8Array([1])], "demo.png", { type: "image/png" });

    const loadPromise = client.loadFile(file);
    await waitForFirstWorkerDecode();
    const firstWorker = FakeWorker.instances[0]!;
    const { bitmap } = fakeBitmap();
    firstWorker.emit({
      type: "decoded",
      requestId: decodeRequest().requestId,
      bitmap,
      info,
    });
    await loadPromise;

    const exportPromise = client.exportSvg(options);
    await waitForRequest(firstWorker, "export");
    client.cancelExport();

    await expect(exportPromise).rejects.toBeInstanceOf(ExportCancelledError);
    expect(firstWorker.terminated).toBe(true);

    // 取消后重新导出会创建新 Worker，并先重新解码原始 File。
    const nextExport = client.exportSvg(options);
    await vi.waitFor(() => {
      const worker = FakeWorker.instances[1];
      expect(worker?.posted.some((request) => request.type === "decode")).toBe(true);
    });
    const secondWorker = FakeWorker.instances[1]!;
    const decode = decodeRequest();
    const { bitmap: secondBitmap, close: closeSecondBitmap } = fakeBitmap();
    secondWorker.emit({
      type: "decoded",
      requestId: decode.requestId,
      bitmap: secondBitmap,
      info,
    });
    // 同一来源重解码不再交付预览：新位图应被关闭，预览保持用户缩放/平移。
    expect(closeSecondBitmap).toHaveBeenCalledTimes(1);
    await waitForRequest(secondWorker, "export");
    const request = secondWorker.lastRequest();
    if (request.type !== "export") {
      throw new Error("expected export request");
    }
    secondWorker.emit({
      type: "exported",
      requestId: request.requestId,
      svgBytes: new ArrayBuffer(8),
      stats,
      elapsedMs: 1,
    });
    await expect(nextExport).resolves.toBeTruthy();
    client.dispose();
  });

  it("generates an output preview with the export geometry", async () => {
    const client = new ConversionWorkerClient();
    const file = new File([new Uint8Array([1])], "demo.png", { type: "image/png" });
    const loadPromise = client.loadFile(file);
    const worker = await waitForFirstWorkerDecode();
    worker.emit({
      type: "decoded",
      requestId: decodeRequest().requestId,
      bitmap: fakeBitmap().bitmap,
      info,
    });
    await loadPromise;

    const previewOptions = {
      mode: "merged" as const,
      tolerance: 8,
      alphaThreshold: 0,
      crop: { x: 2, y: 3, width: 20, height: 10 },
    };
    const previewPromise = client.preview(previewOptions);
    await waitForRequest(worker, "preview");
    const request = worker.lastRequest();
    if (request.type !== "preview") {
      throw new Error("expected preview request");
    }
    expect(request.options).toEqual(previewOptions);

    const output = fakeBitmap();
    worker.emit({
      type: "previewed",
      requestId: request.requestId,
      bitmap: output.bitmap,
      width: 20,
      height: 10,
      stats: previewStats,
      elapsedMs: 7,
      crop: previewOptions.crop,
    });

    await expect(previewPromise).resolves.toEqual({
      bitmap: output.bitmap,
      width: 20,
      height: 10,
      elapsedMs: 7,
      stats: previewStats,
      crop: previewOptions.crop,
    });
    client.dispose();
  });

  it("rasterizes SVG bytes on the main thread when the worker cannot", async () => {
    const client = new ConversionWorkerClient();
    const file = new File([new Uint8Array([1])], "demo.png", { type: "image/png" });
    const loadPromise = client.loadFile(file);
    const worker = await waitForFirstWorkerDecode();
    worker.emit({
      type: "decoded",
      requestId: decodeRequest().requestId,
      bitmap: fakeBitmap().bitmap,
      info,
    });
    await loadPromise;

    const output = fakeBitmap();
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => output.bitmap),
    );
    const previewPromise = client.preview({
      mode: "strict",
      tolerance: 0,
      alphaThreshold: 0,
    });
    await waitForRequest(worker, "preview");
    const request = worker.lastRequest();
    if (request.type !== "preview") {
      throw new Error("expected preview request");
    }
    worker.emit({
      type: "previewed",
      requestId: request.requestId,
      svgBytes: new TextEncoder().encode("<svg/>").buffer,
      width: 48,
      height: 36,
      stats: { ...previewStats, width: 48, height: 36, pixelCount: 1728 },
      elapsedMs: 3,
    });

    await expect(previewPromise).resolves.toEqual({
      bitmap: output.bitmap,
      width: 48,
      height: 36,
      elapsedMs: 3,
      stats: { ...previewStats, width: 48, height: 36, pixelCount: 1728 },
    });
    client.dispose();
  });
});
